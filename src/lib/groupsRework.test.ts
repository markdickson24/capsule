// Run with: npx tsx src/lib/groupsRework.test.ts
// Tier 0, same idea as capsulesUpdateColumnGrants.test.ts: boots a throwaway
// Postgres and replays supabase-schema.sql plus every real migration over small
// Supabase stand-ins, then exercises 20261224120000_groups_rework.sql as the
// real roles.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeNextOccurrence, RecurrenceAnchor, RecurrenceInterval } from './recurrence';

const ROOT = join(__dirname, '..', '..');
const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');
const TARGET = '20261224120000_groups_rework.sql';

const binDir = ['', '/Library/PostgreSQL/18/bin', '/Library/PostgreSQL/17/bin', '/opt/homebrew/opt/postgresql@17/bin',
  '/opt/homebrew/opt/postgresql/bin', '/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin']
  .find((dir) => {
    try { execFileSync(dir ? join(dir, 'initdb') : 'initdb', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; }
  });
if (binDir === undefined) throw new Error('No local Postgres install found (initdb).');
const bin = (name: string) => (binDir ? join(binDir, name) : name);

const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-groups-'));
const sockDir = mkdtempSync('/tmp/cpg-grp-');
const PORT = '55461';
const CONN = ['-h', sockDir, '-p', PORT, '-U', 'postgres'];
let dbUp = false;

function psql(sql: string, extra: string[] = []): string {
  return execFileSync(bin('psql'), [...CONN, '-d', 'capsuletest', '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', ...extra, '-f', '-'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

// One psql process is one session, so identity and statement travel together.
const session = (role: string, uid: string | null) =>
  `set app.uid = '${uid ?? ''}'; set app.role = '${role}'; set role ${role};\n`;
const as = (uid: string, sql: string) => psql(session('authenticated', uid) + sql);
const asAnon = (sql: string) => psql(session('anon', null) + sql);
const asService = (sql: string) => psql(session('service_role', null) + sql);
function refused(run: () => unknown, pattern: RegExp, message: string) {
  try {
    run();
  } catch (e: any) {
    assert.match(String(e.stderr ?? e.message), pattern, message);
    return;
  }
  assert.fail(`${message}: the statement succeeded`);
}

// Stand-ins for what Supabase provides. The default privileges mirror prod:
// every new table and function is open to the API roles until revoked.
const STUBS = `
do $$ begin
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

create schema auth;
create table auth.users (id uuid primary key, email text, phone text,
  raw_user_meta_data jsonb default '{}'::jsonb, raw_app_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('app.role', true), '') $$;
grant usage on schema auth to anon, authenticated, service_role;

create schema extensions;
create function extensions.uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;
create function public.uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;

create function extensions.digest(text, text) returns bytea language sql as $$ select sha256(convert_to($1, 'UTF8')) $$;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz default now());
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;

create schema cron;
create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
create table cron.job_run_details (jobid bigint, end_time timestamptz, start_time timestamptz);
create function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;
create function cron.unschedule(text) returns boolean language sql as $$ select true $$;
create function cron.unschedule(bigint) returns boolean language sql as $$ select true $$;
create schema net;
create table net._http_response (id bigint, created timestamptz);
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create publication supabase_realtime;
`;

// Made in the dashboard, never committed; later migrations alter or replace them.
const OUT_OF_BAND = `
alter table public.users add column push_token text, add column bio text, add column accent_color text default '#FF6B35';
create policy "Contributors can upload to their capsules" on storage.objects for insert to authenticated with check (false);
create or replace function public.handle_new_user() returns trigger language plpgsql security definer as $$ begin return new; end $$;
create or replace function public.notify_on_invite() returns trigger language plpgsql security definer as $$ begin return new; end $$;
create or replace function public.notify_on_reaction() returns trigger language plpgsql security definer as $$ begin return new; end $$;
create trigger on_capsule_member_invited after insert on public.capsule_members
  for each row execute function public.notify_on_invite();
`;

function setUp() {
  execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-E', 'UTF8', '-U', 'postgres'], { stdio: 'pipe' });
  execFileSync(bin('pg_ctl'), ['-D', dataDir, '-o', `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${PORT} -c fsync=off`,
    '-w', '-l', join(dataDir, 'server.log'), 'start'], { stdio: 'pipe' });
  dbUp = true;
  execFileSync(bin('createdb'), [...CONN, 'capsuletest'], { stdio: 'pipe' });
  psql(STUBS);

  const clean = (sql: string) => sql.replace(/^\s*create extension[^;]*;/gim, '');
  psql(clean(readFileSync(join(ROOT, 'supabase-schema.sql'), 'utf8')));
  psql(OUT_OF_BAND);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql') && f < TARGET).sort()) {
    try {
      psql(clean(readFileSync(join(MIGRATIONS_DIR, file), 'utf8')));
    } catch (e: any) {
      throw new Error(`${file}: ${e.stderr}`);
    }
  }
}

function tearDown() {
  if (dbUp) {
    try { execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'immediate', 'stop'], { stdio: 'pipe' }); } catch { /* best effort */ }
  }
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(sockDir, { recursive: true, force: true });
}

// md5(prosrc) read from production on 2026-12-24: proves the replaced bodies
// started from what is live. Some were applied to production with their comment
// lines removed, so that form of the repo body counts as the same definition.
const LIVE_HASHES: Record<string, string> = {
  can_insert_capsule_member: '27fb0d801bf934a83a900b0be841d249',
  claim_contribution_nudge_tier: 'a1da9f65c2cd1726b86a8bc1f52d9180',
  create_group_with_creator: 'c82aa5012f30b662e24e0a1bcd97c55e',
  enforce_member_limit: '702981ed64a68d72c4b51289e3926844',
  enforce_photo_limit: '34e7791c01c230532b431fa7f68f310f',
  notify_contribution_activity: 'f221e3d052c9819ad3f80027db1b3331',
  notify_on_invite: 'b29416cd4e153098e09dad9fc3c30331',
};

// ── fixtures ──────────────────────────────────────────────────────────────
function users(n: number, tier: 'free' | 'pro' = 'free'): string[] {
  const ids = Array.from({ length: n }, () => randomUUID());
  psql(`insert into auth.users (id, email) select id::uuid, id || '@t.test' from unnest(array['${ids.join("','")}']) id;
    insert into public.users (id, display_name) select id::uuid, 'U ' || left(id, 6) from unnest(array['${ids.join("','")}']) id
      on conflict (id) do nothing;
    update public.users set subscription_tier = '${tier}' where id in ('${ids.join("','")}');`);
  return ids;
}
const user = (tier: 'free' | 'pro' = 'free') => users(1, tier)[0];

const OLD_WEEKLY = `'Owen Hall', 'weekly', 168, now() + interval '3 days', 0, null, null, null, 20, 0, 24`;
const weekly = (owner: string) => as(owner, `select public.create_group_with_creator(${OLD_WEEKLY}, 'America/New_York');`);
const manual = (owner: string) => as(owner, `select public.create_group_with_creator('Friends', 'manual', 720);`);
const addMembers = (owner: string, group: string, ids: string[]) =>
  as(owner, `insert into public.group_members (group_id, user_id) values ${ids.map((id) => `('${group}','${id}')`).join(',')};`);
const groupField = (group: string, field: string) => psql(`select ${field} from public.groups where id = '${group}';`);
const code = (group: string) => groupField(group, 'invite_code');
const scheduled = (group: string) =>
  psql(`select id from public.capsules where group_id = '${group}' and from_schedule and status = 'active' and unlock_at > now();`);
const capsuleCount = (group: string) => Number(psql(`select count(*) from public.capsules where group_id = '${group}';`));
const inCapsule = (capsule: string, uid: string) =>
  psql(`select count(*) from public.capsule_members where capsule_id = '${capsule}' and user_id = '${uid}' and joined_at is not null;`) === '1';
const inGroup = (group: string, uid: string) =>
  psql(`select count(*) from public.group_members where group_id = '${group}' and user_id = '${uid}';`) === '1';
const joinAs = (uid: string, inviteCode: string) =>
  as(uid, `select status from public.join_group('${inviteCode}');`);
const cycle = (group: string) => asService(`select public.run_group_cycle('${group}');`);
const due = (group: string) => psql(`update public.groups set next_capsule_at = now() - interval '1 minute' where id = '${group}';`);
function capsule(owner: string, group: string | null, opts: { status?: string; unlockAt?: string; unlockedAt?: string } = {}) {
  const id = randomUUID();
  psql(`insert into public.capsules (id, owner_id, title, unlock_at, status, group_id, unlocked_at)
    values ('${id}', '${owner}', 'Manual', ${opts.unlockAt ?? "now() + interval '5 days'"}, '${opts.status ?? 'active'}',
      ${group ? `'${group}'` : 'null'}, ${opts.unlockedAt ?? 'null'});
    insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${id}', '${owner}', 'owner', now());`);
  return id;
}
function upload(uid: string, capsuleId: string): string {
  const id = randomUUID();
  as(uid, `insert into public.media (id, capsule_id, uploader_id, storage_key, media_type, size_bytes)
    values ('${id}', '${capsuleId}', '${uid}', '${capsuleId}/${uid}/${id}.jpg', 'photo', 1);`);
  psql(`insert into storage.objects (bucket_id, name) values ('capsule-media', '${capsuleId}/${uid}/${id}.jpg');`);
  return id;
}

try {
  setUp();

  const md5 = (text: string) => createHash('md5').update(text).digest('hex');
  for (const [name, hash] of Object.entries(LIVE_HASHES)) {
    const body = Buffer.from(psql(`select encode(convert_to(prosrc, 'UTF8'), 'hex') from pg_proc
      where pronamespace = 'public'::regnamespace and proname = '${name}';`).replace(/\n/g, ''), 'hex').toString('utf8');
    const uncommented = body.split('\n').filter((l) => !l.trim().startsWith('--'))
      .map((l) => (l.includes('keep in sync') ? l : l.replace(/\s*--.*$/, ''))).join('\n');
    assert.ok([md5(body), md5(uncommented)].includes(hash), `${name}: the repo's latest definition differs from production`);
  }

  assert.ok(existsSync(join(MIGRATIONS_DIR, TARGET)), `${TARGET} is missing`);
  // A group that already exists when the migration lands keeps working.
  const veteran = user('pro');
  psql(`insert into public.groups (id, name, created_by) values ('${randomUUID()}', 'Old A', '${veteran}'), ('${randomUUID()}', 'Old B', '${veteran}');`);
  psql(readFileSync(join(MIGRATIONS_DIR, TARGET), 'utf8'), ['--single-transaction']);
  assert.equal(psql(`select count(distinct invite_code) from public.groups where invite_code ~ '^[0-9a-f]{12}$';`), '2',
    'existing groups each get their own code');

  // ── next occurrence ─────────────────────────────────────────────────────
  const planner = user('pro');
  const sunday = weekly(planner);
  const nextFrom = (g: string, from: string) =>
    asService(`select to_char(public.group_next_occurrence('${g}', '${from}') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"');`);
  assert.equal(nextFrom(sunday, '2027-01-13T17:00Z'), '2027-01-18T01:00Z', 'the first dorm Sunday, 8 PM Eastern');
  assert.equal(nextFrom(sunday, '2027-03-08T01:00Z'), '2027-03-15T00:00Z', 'after the clocks go forward');
  assert.equal(nextFrom(sunday, '2027-11-01T00:00Z'), '2027-11-08T01:00Z', 'after the clocks go back');
  // 30 minutes before the opening is too late to start a capsule for it.
  assert.equal(nextFrom(sunday, '2027-01-18T00:30Z'), '2027-01-25T01:00Z');

  // Null time_zone keeps the old UTC meaning (the app's recurrence.ts), with the one-hour margin.
  const utc = manual(planner);
  const anchors: [RecurrenceInterval, RecurrenceAnchor][] = [
    ['weekly', { weekday: 3, hour: 16, minute: 30 }],
    ['monthly', { dayOfMonth: 31, hour: 12, minute: 0 }],
    ['yearly', { month: 2, day: 29, hour: 0, minute: 15 }],
  ];
  for (const [interval, a] of anchors) {
    psql(`update public.groups set time_zone = null, recurrence_interval = '${interval}', anchor_weekday = ${a.weekday ?? 'null'},
      anchor_day_of_month = ${a.dayOfMonth ?? 'null'}, anchor_month = ${a.month ?? 'null'}, anchor_day = ${a.day ?? 'null'},
      anchor_hour = ${a.hour}, anchor_minute = ${a.minute} where id = '${utc}';`);
    for (const from of ['2027-01-01T00:00Z', '2027-01-31T11:30Z', '2027-02-10T16:00Z', '2027-12-31T23:30Z', '2028-02-28T23:30Z']) {
      const expected = computeNextOccurrence(interval, a, new Date(new Date(from).getTime() + 3_600_000))!;
      assert.equal(nextFrom(utc, from), expected.toISOString().slice(0, 16) + 'Z', `${interval} from ${from}`);
    }
  }
  psql(`update public.groups set recurrence_interval = 'monthly', anchor_day_of_month = 31, anchor_hour = 12, anchor_minute = 0 where id = '${utc}';`);
  assert.equal(nextFrom(utc, '2027-02-10T00:00Z'), '2027-02-28T12:00Z', 'the 31st clamps to the end of February');
  psql(`update public.groups set recurrence_interval = 'manual' where id = '${utc}';`);
  assert.equal(nextFrom(utc, '2027-02-10T00:00Z'), '', 'a manual group has no next occurrence');
  refused(() => psql(`update public.groups set time_zone = 'Mars/Olympus' where id = '${utc}';`), /time zone/,
    'an unknown zone would break every cron tick');

  // ── titles ──────────────────────────────────────────────────────────────
  const title = (interval: string, start: string, opens: string) =>
    psql(`select public._group_capsule_title('Owen Hall', '${interval}', 'America/New_York', '${start}', '${opens}');`);
  assert.equal(title('weekly', '2027-01-11T01:00Z', '2027-01-18T01:00Z'), 'Owen Hall — Jan 11 – 17', 'a full week, read in Eastern time');
  assert.equal(title('weekly', '2027-01-27T01:00Z', '2027-02-02T01:00Z'), 'Owen Hall — Jan 26 – Feb 1', 'across a month end');
  assert.equal(title('weekly', '2027-01-17T15:00Z', '2027-01-18T01:00Z'), 'Owen Hall — Jan 17', 'started on opening day');
  assert.equal(title('weekly', '2027-01-02T12:00Z', '2027-01-18T01:00Z'), 'Owen Hall — Jan 11 – 17', 'never more than seven days');
  assert.equal(title('monthly', '2027-01-01T17:00Z', '2027-02-01T17:00Z'), 'Owen Hall — January', 'the month it collected');
  assert.equal(title('yearly', '2027-01-01T17:00Z', '2028-01-01T17:00Z'), 'Owen Hall — 2027', 'the year it collected');

  // ── creating a group ────────────────────────────────────────────────────
  // Installed apps send the old argument list; the new app adds the zone.
  for (const args of [OLD_WEEKLY, `${OLD_WEEKLY}, 'America/New_York'`]) {
    const owner = user('pro');
    const g = as(owner, `select public.create_group_with_creator(${args});`);
    assert.equal(capsuleCount(g), 1, 'a repeating group has somewhere to post at once');
    const c = scheduled(g);
    assert.equal(groupField(g, 'next_capsule_at'), psql(`select unlock_at from public.capsules where id = '${c}';`));
    assert.equal(psql(`select unlock_at = public.group_next_occurrence('${g}', created_at) from public.capsules where id = '${c}';`), 't',
      'the client-sent next_capsule_at is ignored');
    assert.equal(psql(`select count(*) from public.superlative_categories where capsule_id = '${c}' and is_default and status = 'live';`), '4');
    assert.equal(psql(`select owner_preview_locked::text || visibility || unlock_mode from public.capsules where id = '${c}';`), 'trueinvitetime');
    const friend = user();
    addMembers(owner, g, [friend]);
    assert.ok(inCapsule(c, friend), 'members the app inserts after the group land in its first capsule');
    assert.equal(psql(`select count(*) from public.notifications where capsule_id = '${c}';`), '0', 'no new-capsule notification');
    assert.equal(psql(`select contribution_nudge_7d_sent_at is not null, contribution_nudge_3d_sent_at is null
      from public.capsule_members where capsule_id = '${c}' and user_id = '${friend}';`), 't|t', 'weekly: no 7-day nudge');
  }
  const manualOwner = user();
  assert.equal(capsuleCount(manual(manualOwner)), 0);
  refused(() => weekly(manualOwner), /GROUP_RECURRENCE_PRO/, 'repeating groups stay Pro');

  // A free owner with many friends: group creation must not fail on the capsule cap.
  const crowded = user('pro');
  const crowdedGroup = weekly(crowded);
  psql(`update public.users set subscription_tier = 'free' where id = '${crowded}';`);
  addMembers(crowded, crowdedGroup, users(11));
  assert.equal(psql(`select count(*) from public.capsule_members where capsule_id = '${scheduled(crowdedGroup)}';`), '10',
    'the capsule stops at the cap; the group insert still succeeds');

  // ── the cycle ───────────────────────────────────────────────────────────
  const host = user('pro');
  const mate = user();
  const house = weekly(host);
  addMembers(host, house, [mate]);
  const first = scheduled(house);
  due(house);
  cycle(house);
  assert.equal(capsuleCount(house), 1, 'still collecting: no second capsule');
  assert.equal(groupField(house, 'next_capsule_at'), psql(`select unlock_at from public.capsules where id = '${first}';`));
  psql(`update public.capsules set unlock_at = now() - interval '1 minute' where id = '${first}';`);
  due(house);
  const made = cycle(house);
  assert.equal(cycle(house), '', 'the second run does nothing');
  assert.equal(capsuleCount(house), 2);
  assert.ok(inCapsule(made, host) && inCapsule(made, mate));
  assert.equal(psql(`select role from public.capsule_members where capsule_id = '${made}' and user_id = '${host}';`), 'owner');
  assert.equal(psql(`select count(*) from public.notifications where capsule_id = '${made}';`), '0');
  assert.equal(psql(`select last_capsule_at is not null and next_reminder_sent_at is null from public.groups where id = '${house}';`), 't');
  refused(() => as(host, `select public.run_group_cycle('${house}');`), /permission denied/, 'the cycle is the cron\'s');

  // Lapsed Pro: nothing new, and not due again until the next occurrence.
  psql(`update public.capsules set status = 'unlocked' where group_id = '${house}';
    update public.users set subscription_tier = 'free' where id = '${host}';`);
  due(house);
  assert.equal(cycle(house), '');
  assert.equal(capsuleCount(house), 2);
  assert.equal(psql(`select next_capsule_at > now() + interval '1 hour' from public.groups where id = '${house}';`), 't');

  // A repeating group cannot lose its anchor (groups_anchor_*_check), so the null
  // branch is only reachable through a manual group, which the cycle skips.
  refused(() => psql(`update public.groups set anchor_weekday = null where id = '${house}';`), /groups_anchor_weekday_check/, 'anchor');

  // A scheduled capsule switched to proximity or both has a placeholder unlock_at: the schedule carries on.
  for (const mode of ['proximity', 'both']) {
    const owner = user('pro');
    const g = weekly(owner);
    const parked = scheduled(g);
    psql(`update public.capsules set unlock_mode = '${mode}', unlock_at = now() + interval '50 years' where id = '${parked}';`);
    as(owner, `update public.groups set anchor_hour = 19 where id = '${g}';`);
    assert.equal(psql(`select next_capsule_at <= now() from public.groups where id = '${g}';`), 't',
      `${mode}: a schedule edit does not copy the placeholder date`);
    due(g);
    assert.notEqual(cycle(g), '', `${mode}: the next capsule is still made`);
    assert.equal(capsuleCount(g), 2);
    const joiner = user();
    assert.equal(joinAs(joiner, code(g)), 'joined');
    assert.ok(inCapsule(parked, joiner), `${mode}: joining still reaches it while it is unopened`);
  }

  // ── joining ─────────────────────────────────────────────────────────────
  const dormOwner = user('pro');
  const dorm = weekly(dormOwner);
  const current = scheduled(dorm);
  const older = capsule(dormOwner, dorm, { status: 'unlocked', unlockAt: "now() - interval '14 days'", unlockedAt: "now() - interval '14 days'" });
  const last = capsule(dormOwner, dorm, { status: 'unlocked', unlockAt: "now() - interval '7 days'", unlockedAt: "now() - interval '7 days'" });
  const newcomer = user();
  const preview = (inviteCode: string, uid: string | null) => {
    const q = `select group_id, name, member_count, is_full, opens_at is not null, recurrence_interval, early_look, already_member, has_last, current_capsule_id from public.group_join_preview('${inviteCode}');`;
    return uid ? as(uid, q) : asAnon(q);
  };
  assert.equal(preview(code(dorm).toUpperCase(), null), `${dorm}|Owen Hall|1|f|t|weekly|f|f|t|${current}`, 'the signed-out web page');
  assert.equal(preview('nothing-here', null), '');
  assert.equal(as(newcomer, `select status, group_id, capsule_id from public.join_group('${code(dorm).toUpperCase()}');`), `joined|${dorm}|${current}`);
  assert.ok(inGroup(dorm, newcomer) && inCapsule(current, newcomer) && inCapsule(last, newcomer));
  assert.ok(!inCapsule(older, newcomer), 'older weeks stay with the people who were there');
  assert.equal(psql(`select count(*) from public.notifications where user_id = '${newcomer}';`), '0', 'joining notifies nobody');
  assert.equal(joinAs(newcomer, code(dorm)), 'already');
  assert.equal(joinAs(newcomer, 'no-such-code'), 'not_found');
  refused(() => asAnon(`select public.join_group('${code(dorm)}');`), /permission denied/, 'joining needs an account');
  refused(() => as(newcomer, `insert into public.group_members (group_id, user_id) values ('${manual(dormOwner)}', '${newcomer}');`),
    /row-level security/, 'the code is the only way to add yourself');

  // A pending invite to one of the group's capsules becomes joined.
  const invitee = user();
  psql(`insert into public.capsule_members (capsule_id, user_id, role) values ('${current}', '${invitee}', 'contributor');`);
  assert.equal(joinAs(invitee, code(dorm)), 'joined');
  assert.ok(inCapsule(current, invitee));

  // Removed from one capsule (not the group): joining skips it; the owner adding them by hand clears it.
  const skipped = user();
  psql(`insert into public.capsule_member_revocations (capsule_id, user_id) values ('${current}', '${skipped}');`);
  assert.equal(joinAs(skipped, code(dorm)), 'joined');
  assert.ok(!inCapsule(current, skipped) && inCapsule(last, skipped));
  as(dormOwner, `delete from public.group_members where group_id = '${dorm}' and user_id = '${skipped}';`);
  addMembers(dormOwner, dorm, [skipped]);
  assert.ok(inCapsule(current, skipped));

  // 8:00 PM on Sunday, before the cron has run: due but still 'active'.
  psql(`update public.capsules set unlock_at = now() - interval '30 seconds' where id = '${current}';`);
  due(dorm);
  const lateJoiner = user();
  assert.equal(joinAs(lateJoiner, code(dorm)), 'joined');
  const following = cycle(dorm);
  assert.ok(inCapsule(current, lateJoiner) && inCapsule(following, lateJoiner), 'in the one opening and the new one');

  // ── full groups ─────────────────────────────────────────────────────────
  const bigOwner = user('pro');
  const big = weekly(bigOwner);
  psql(`update public.groups set member_limit = 200 where id = '${big}';`);
  const crowd = users(199);
  psql(`insert into public.group_members (group_id, user_id) select '${big}', u::uuid from unnest(array['${crowd.join("','")}']) u where u <> '${crowd[198]}';`);
  assert.equal(joinAs(crowd[198], code(big)), 'joined', 'person 200');
  assert.equal(psql(`select count(*) from public.capsule_members where capsule_id = '${scheduled(big)}';`), '200');
  const person201 = user();
  assert.equal(joinAs(person201, code(big)), 'full');
  assert.ok(!inGroup(big, person201));
  assert.match(preview(code(big), person201), /\|200\|t\|/, 'the preview says full');
  assert.match(preview(code(big), crowd[0]), /\|200\|f\|.*\|t\|f\|/, 'but not to someone already in');

  const freeOwner = user();
  const small = manual(freeOwner);
  addMembers(freeOwner, small, users(8));
  assert.equal(joinAs(user(), code(small)), 'joined', 'person 10');
  assert.equal(joinAs(user(), code(small)), 'full', 'person 11 on a free owner');

  // A full older capsule is skipped; a full collecting one refuses the join.
  const tight = user('pro');
  const tightGroup = weekly(tight);
  const tightOld = capsule(tight, tightGroup, { status: 'unlocked', unlockedAt: 'now()' });
  psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    select '${tightOld}', u::uuid, 'contributor', now() from unnest(array['${users(49).join("','")}']) u;`);
  const squeezed = user();
  assert.equal(joinAs(squeezed, code(tightGroup)), 'joined');
  assert.ok(!inCapsule(tightOld, squeezed));
  psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    select '${scheduled(tightGroup)}', u::uuid, 'contributor', now() from unnest(array['${users(48).join("','")}']) u;`);
  assert.equal(joinAs(user(), code(tightGroup)), 'full');

  // ── removal ─────────────────────────────────────────────────────────────
  const warden = user('pro');
  const hall = weekly(warden);
  const hallNow = scheduled(hall);
  const removed = user();
  const leaver = user();
  assert.equal(joinAs(removed, code(hall)), 'joined');
  assert.equal(joinAs(leaver, code(hall)), 'joined');
  as(warden, `delete from public.group_members where group_id = '${hall}' and user_id = '${removed}';`);
  as(leaver, `delete from public.group_members where group_id = '${hall}' and user_id = '${leaver}';`);
  assert.equal(joinAs(removed, code(hall)), 'removed');
  assert.doesNotMatch(preview(code(hall), removed), /removed/);
  assert.equal(joinAs(leaver, code(hall)), 'joined', 'leaving by yourself is not a ban');
  // The web page shows the current capsule's id; its link must not undo the removal.
  const nextWeek = (() => {
    psql(`update public.capsules set status = 'unlocked', unlock_at = now() - interval '1 minute' where id = '${hallNow}';`);
    due(hall);
    return cycle(hall);
  })();
  const selfJoin = (uid: string, c: string) =>
    as(uid, `insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${c}', '${uid}', 'contributor', now());`);
  refused(() => selfJoin(removed, nextWeek), /row-level security/, 'removed people cannot self-join a scheduled capsule');
  selfJoin(removed, capsule(warden, hall));
  selfJoin(user(), nextWeek);
  addMembers(warden, hall, [removed]);
  assert.ok(inCapsule(nextWeek, removed), 'added back by hand');
  as(removed, `delete from public.group_members where group_id = '${hall}' and user_id = '${removed}';`);
  assert.equal(joinAs(removed, code(hall)), 'joined');

  // Deletes must not trip over the new triggers. Accounts go through delete_my_account.
  as(warden, `delete from public.group_members where group_id = '${hall}' and user_id = '${removed}';`);
  as(removed, `select public.delete_my_account();`);
  const stayer = user();
  assert.equal(joinAs(stayer, code(hall)), 'joined');
  as(stayer, `select public.delete_my_account();`);
  // A removed person with no capsules, deleted from the dashboard.
  const ghost = user();
  const spare = manual(warden);
  addMembers(warden, spare, [ghost]);
  as(warden, `delete from public.group_members where group_id = '${spare}' and user_id = '${ghost}';`);
  psql(`delete from auth.users where id = '${ghost}';`);
  assert.equal(psql(`select count(*) from public.group_removed_members where user_id in ('${removed}', '${ghost}');`), '0');
  as(warden, `delete from public.group_members where group_id = '${hall}' and user_id = '${leaver}';`);
  as(warden, `delete from public.groups where id = '${hall}';`);
  assert.equal(psql(`select count(*) from public.group_removed_members where group_id = '${hall}';`), '0');

  // A sole owner who removed someone deletes their account: group and removal cascade together.
  const solo = user();
  const exMember = user();
  const soloGroup = manual(solo);
  addMembers(solo, soloGroup, [exMember]);
  as(solo, `delete from public.group_members where group_id = '${soloGroup}' and user_id = '${exMember}';`);
  as(solo, `select public.delete_my_account();`);
  assert.equal(psql(`select count(*) from public.groups where id = '${soloGroup}';`), '0');

  // The account that did the removing deletes itself; the group passes on and the ban stays.
  const leaving = user('pro');
  const heir = user();
  const banned = user();
  const passed = manual(leaving);
  addMembers(leaving, passed, [heir, banned]);
  psql(`update public.groups set owner_early_look = true where id = '${passed}';`);
  as(leaving, `delete from public.group_members where group_id = '${passed}' and user_id = '${banned}';`);
  as(leaving, `select public.delete_my_account();`);
  assert.equal(groupField(passed, `created_by = '${heir}', owner_early_look`), 't|f', 'early look does not pass to a new owner');
  assert.equal(joinAs(banned, code(passed)), 'removed');

  // ── early look and moderation ───────────────────────────────────────────
  const mark = user('pro');
  const look = weekly(mark);
  psql(`update public.groups set owner_early_look = true where id = '${look}';`);
  const week = scheduled(look);
  const poster = user('pro');
  const pending = user();
  assert.equal(joinAs(poster, code(look)), 'joined');
  psql(`insert into public.capsule_members (capsule_id, user_id, role) values ('${week}', '${pending}', 'contributor');`);
  const photo = upload(poster, week);
  const otherOwner = user('pro');
  const otherGroup = weekly(otherOwner);
  psql(`update public.groups set owner_early_look = true where id = '${otherGroup}';`);
  // A dorm member's own capsule in the group is sealed like any other.
  const ownCapsule = capsule(poster, look);
  psql(`update public.capsules set owner_preview_locked = true where id = '${ownCapsule}';`);
  upload(poster, ownCapsule);
  psql(`insert into storage.objects (bucket_id, name) values ('capsule-media', 'not-a-uuid/x.jpg'), ('avatars', 'x/avatar.jpg');`);

  const seen = (uid: string, c: string) => {
    const media = `select count(*) from public.media where capsule_id = '${c}';`;
    const files = `select count(*) from storage.objects where name like '${c}/%';`;
    return `${as(uid, media)},${as(uid, files)}`;
  };
  assert.equal(seen(mark, week), '1,1', 'the group owner looks early');
  assert.equal(seen(poster, week), '0,0', 'a contributor does not');
  assert.equal(seen(pending, week), '0,0', 'a pending invitee does not');
  assert.equal(seen(otherOwner, week), '0,0', 'another group\'s owner does not');
  // Signed out, media is already refused by the capsules policy helper; it must not be ours that runs.
  refused(() => asAnon(`select count(*) from public.media where capsule_id = '${week}';`), /function get_my_capsule_ids/, 'signed out sees no media');
  assert.equal(asAnon(`select count(*) from storage.objects where name like '${week}/%';`), '0', 'signed out sees no files');
  assert.equal(seen(poster, ownCapsule), '0,0', 'owning a capsule is not owning the group');
  assert.equal(seen(mark, ownCapsule), '0,0', 'the group owner does not own that capsule');
  psql(`update public.groups set owner_early_look = false where id = '${look}';`);
  assert.equal(seen(mark, week), '0,0', 'switched off');
  refused(() => as(mark, `select public.remove_group_photo('${photo}');`), /NOT_ALLOWED/, 'removal needs early look');
  refused(() => as(mark, `select public.remove_group_person('${look}', '${poster}');`), /NOT_ALLOWED/, 'removal needs early look');
  psql(`update public.groups set owner_early_look = true where id = '${look}';`);
  refused(() => as(poster, `select public.remove_group_photo('${photo}');`), /NOT_ALLOWED/, 'only the group owner removes photos');
  refused(() => as(otherOwner, `select public.remove_group_photo('${photo}');`), /NOT_ALLOWED/, 'not another group\'s owner');
  refused(() => as(poster, `select public.remove_group_person('${look}', '${mark}');`), /NOT_ALLOWED/, 'only the group owner removes people');
  refused(() => as(mark, `select public.remove_group_person('${look}', '${mark}');`), /NOT_ALLOWED/, 'not yourself');
  refused(() => asAnon(`select public.remove_group_photo('${photo}');`), /permission denied/, 'signed out');
  as(mark, `select public.remove_group_photo('${photo}');`);
  assert.equal(psql(`select count(*) from public.media where id = '${photo}';`), '0');
  upload(poster, week);
  as(mark, `select public.remove_group_person('${look}', '${poster}');`);
  assert.ok(!inGroup(look, poster) && !inCapsule(week, poster));
  assert.equal(psql(`select count(*) from public.media where capsule_id = '${week}' and uploader_id = '${poster}';`), '0');
  assert.equal(psql(`select count(*) from public.media where capsule_id = '${ownCapsule}';`), '1', 'their own capsule is untouched');
  assert.equal(joinAs(poster, code(look)), 'removed');

  // Resetting the code turns the old one off.
  const oldCode = code(look);
  refused(() => as(poster, `select public.reset_group_invite_code('${look}');`), /NOT_ALLOWED/, 'owner only');
  const newCode = as(mark, `select public.reset_group_invite_code('${look}');`);
  assert.match(newCode, /^[0-9a-f]{12}$/);
  assert.notEqual(newCode, oldCode);
  assert.equal(joinAs(user(), oldCode), 'not_found');

  // ── what a client may write ─────────────────────────────────────────────
  const editor = user('pro');
  const edited = weekly(editor);
  for (const set of ['member_limit = 200', 'photo_limit = 3000', 'owner_early_look = true', `invite_code = 'owen'`,
    `created_by = '${mate}'`, 'last_capsule_at = now()']) {
    refused(() => as(editor, `update public.groups set ${set} where id = '${edited}';`), /permission denied/, set);
  }
  refused(() => asAnon(`update public.groups set name = 'x';`), /permission denied/, 'anon writes nothing');
  refused(() => as(editor, `update public.capsules set from_schedule = false where group_id = '${edited}';`), /permission denied/, 'from_schedule');
  refused(() => as(editor, `select * from public.group_removed_members;`), /permission denied/, 'removals are private');
  for (const set of [`name = 'Renamed'`, 'unlock_duration_hours = 24', 'reminder_lead_hours = 72', 'anchor_weekday = 2',
    'anchor_day_of_month = 5', 'anchor_month = 3', 'anchor_day = 4', 'anchor_hour = 19', 'anchor_minute = 30',
    'recurrence_paused_at = now()', 'recurrence_paused_at = null', 'next_reminder_sent_at = null', `time_zone = 'Europe/London'`,
    `recurrence_interval = 'monthly'`]) {
    as(editor, `update public.groups set ${set} where id = '${edited}';`);
  }

  // ── schedule edits ──────────────────────────────────────────────────────
  const collecting = psql(`select unlock_at from public.capsules where id = '${scheduled(edited)}';`);
  assert.equal(groupField(edited, 'next_capsule_at'), collecting, 'a change starts with the next capsule');
  as(editor, `update public.groups set next_capsule_at = now() where id = '${edited}';`);
  assert.equal(groupField(edited, 'next_capsule_at'), collecting, 'a client cannot move next_capsule_at');
  // Installed apps resend the unchanged schedule after a manual capsule, with their own date.
  psql(`update public.groups set next_reminder_sent_at = '2027-01-01' where id = '${edited}';`);
  as(editor, `update public.groups set recurrence_interval = recurrence_interval, anchor_weekday = 6,
    anchor_day_of_month = anchor_day_of_month, anchor_hour = anchor_hour, next_capsule_at = now() + interval '2 days',
    next_reminder_sent_at = null where id = '${edited}';`);
  assert.equal(groupField(edited, 'next_capsule_at'), collecting, 'resending the schedule changes nothing');
  assert.notEqual(groupField(edited, 'next_reminder_sent_at'), '', 'and the reminder is not sent twice');
  as(editor, `update public.groups set recurrence_interval = 'manual', next_capsule_at = now() where id = '${edited}';`);
  assert.equal(groupField(edited, 'next_capsule_at'), '');
  psql(`delete from public.capsules where group_id = '${edited}';`);
  as(editor, `update public.groups set recurrence_interval = 'weekly', anchor_weekday = 0, anchor_hour = 20, anchor_minute = 0,
    next_capsule_at = now() + interval '6 days' where id = '${edited}';`);
  assert.equal(psql(`select next_capsule_at <= now() from public.groups where id = '${edited}';`), 't', 'no capsule collecting: due now');
  assert.notEqual(cycle(edited), '');

  // ── notifications in large groups ───────────────────────────────────────
  const pendingActivity = (c: string) => psql(`select count(*) from public.contribution_activity_pending where capsule_id = '${c}';`);
  const bigWeek = scheduled(big);
  upload(crowd[0], bigWeek);
  assert.equal(pendingActivity(bigWeek), '0', 'no upload pushes in a large group');
  const smallCapsule = capsule(freeOwner, small);
  upload(freeOwner, smallCapsule);
  assert.equal(pendingActivity(smallCapsule), '1');
  assert.equal(asService(`select public.group_is_large('${big}'), public.group_is_large('${small}');`), 't|f');
  assert.equal(psql(`select count(*) from public.capsule_members where capsule_id = '${bigWeek}' and user_id <> '${bigOwner}'
    and (contribution_nudge_7d_sent_at is null or contribution_nudge_3d_sent_at is null or contribution_nudge_1d_sent_at is not null);`), '0');
  assert.equal(psql(`select unlock_reminder_1d_sent_at is not null, unlock_reminder_1h_sent_at is null, unlock_reminder_10m_sent_at is not null
    from public.capsules where id = '${bigWeek}';`), 't|t|t', 'one reminder, an hour before');

  // A manual group capsule still notifies the people its creator adds.
  const told = user();
  as(freeOwner, `insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${smallCapsule}', '${mate}', 'contributor', now());
    insert into public.capsule_members (capsule_id, user_id, role) values ('${smallCapsule}', '${told}', 'contributor');`);
  assert.equal(psql(`select string_agg(type, ',' order by type) from public.notifications where capsule_id = '${smallCapsule}';`), 'group_capsule,invite');

  // ── limits ──────────────────────────────────────────────────────────────
  // A dorm capsule takes more than the owner's plan would; other capsules do not.
  const dormant = user();
  const dormGroup = manual(dormant);
  psql(`update public.groups set member_limit = 12, photo_limit = 21 where id = '${dormGroup}';`);
  const dormCapsule = capsule(dormant, dormGroup);
  const plain = capsule(dormant, null);
  const invite = (c: string, ids: string[]) =>
    as(dormant, `insert into public.capsule_members (capsule_id, user_id, role) values ${ids.map((i) => `('${c}','${i}','contributor')`).join(',')};`);
  invite(dormCapsule, users(11));
  refused(() => invite(dormCapsule, users(1)), /MEMBER_LIMIT_REACHED/, 'the group limit');
  refused(() => invite(plain, users(10)), /MEMBER_LIMIT_REACHED/, 'the free limit');
  const fill = (c: string, n: number) => psql(`insert into public.media (capsule_id, uploader_id, storage_key, media_type, size_bytes)
    select '${c}', '${dormant}', 'k', 'photo', 1 from generate_series(1, ${n});`);
  fill(dormCapsule, 20);
  upload(dormant, dormCapsule);
  refused(() => upload(dormant, dormCapsule), /PHOTO_LIMIT_REACHED/, 'the group photo limit');
  fill(plain, 20);
  refused(() => upload(dormant, plain), /PHOTO_LIMIT_REACHED/, 'the free photo limit');

  // ── nudge claims ────────────────────────────────────────────────────────
  psql(`update public.capsule_members set contribution_nudge_1d_sent_at = now();`);
  const nudged = capsule(dormant, null, { unlockAt: "now() + interval '12 hours'" });
  psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    select '${nudged}', u::uuid, 'contributor', now() from unnest(array['${users(600).join("','")}']) u;`);
  const claim = () => Number(asService(`select count(*) from public.claim_contribution_nudge_tier('1d');`));
  assert.deepEqual([claim(), claim(), claim()], [500, 101, 0], 'at most 500 a call, so the caller can loop');
  refused(() => as(dormant, `select public.claim_contribution_nudge_tier('1d');`), /permission denied/, 'cron only');

  // ── the SQL in docs/architecture/groups.md ──────────────────────────────
  // Run by hand on production, so the text in the doc is what runs here.
  const [dormSetup, addByLink, ...extra] = [...readFileSync(join(ROOT, 'docs', 'architecture', 'groups.md'), 'utf8')
    .matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(dormSetup && addByLink && extra.length === 0, 'groups.md has the two dorm blocks');
  const fillIn = (sql: string, g: string) => sql.replace("'<group id>'", `'${g}'`).replace("'<code>'", "'owen-hall'");
  const ra = user('pro');
  const owen = weekly(ra);
  const early = user();
  addMembers(ra, owen, [early]);
  const owenWeek = scheduled(owen);
  const stamps = () => psql(`select (unlock_reminder_1d_sent_at is not null)::text || (unlock_reminder_1h_sent_at is null)::text
      || (unlock_reminder_10m_sent_at is not null)::text from public.capsules where id = '${owenWeek}';
    select count(*) from public.capsule_members where capsule_id = '${owenWeek}'
      and (contribution_nudge_7d_sent_at is null or contribution_nudge_3d_sent_at is null or contribution_nudge_1d_sent_at is not null);`);
  assert.equal(stamps(), 'falsetruefalse\n2', 'made while the group was small');
  psql(fillIn(dormSetup, owen));
  assert.equal(stamps(), 'truetruetrue\n0', 'as a large group\'s capsule is stamped');
  assert.equal(groupField(owen, 'member_limit, photo_limit, owner_early_look, invite_code'), '200|3000|t|owen-hall');
  refused(() => psql(fillIn(dormSetup, randomUUID())), /No such group/, 'a wrong id changes nothing');
  refused(() => psql(fillIn(dormSetup, manual(user()))), /not Pro/, 'the owner must be Pro');

  const [first2, second2, gone, invited] = users(4);
  psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at) values
    ('${owenWeek}', '${first2}', 'contributor', now()), ('${owenWeek}', '${second2}', 'contributor', now() + interval '1 second'),
    ('${owenWeek}', '${gone}', 'contributor', now()), ('${owenWeek}', '${invited}', 'contributor', null);
    insert into public.group_removed_members (group_id, user_id) values ('${owen}', '${gone}');`);
  const footprint = () => psql(`select (select count(*) from public.notifications where capsule_id = '${owenWeek}'),
    (select count(*) from public.capsule_members where capsule_id = '${owenWeek}');`);
  const beforeAdd = footprint();
  psql(`update public.groups set member_limit = 3 where id = '${owen}';`);
  psql(fillIn(addByLink, owen));
  assert.ok(inGroup(owen, first2) && !inGroup(owen, second2), 'stops at the group limit, earliest first');
  psql(`update public.groups set member_limit = 200 where id = '${owen}';`);
  psql(fillIn(addByLink, owen));
  psql(fillIn(addByLink, owen));
  assert.ok(inGroup(owen, second2) && !inGroup(owen, gone) && !inGroup(owen, invited), 'not the removed or the pending');
  assert.equal(footprint(), beforeAdd, 'no notification and no second capsule row');
  refused(() => psql(fillIn(addByLink, manual(ra))), /No collecting capsule/, 'nothing to add from');

  // ── grants ──────────────────────────────────────────────────────────────
  const grants = (fn: string) => psql(`select concat_ws(',',
    case when has_function_privilege('anon', oid, 'execute') then 'anon' end,
    case when has_function_privilege('authenticated', oid, 'execute') then 'authenticated' end,
    case when has_function_privilege('service_role', oid, 'execute') then 'service_role' end)
    from pg_proc where pronamespace = 'public'::regnamespace and proname = '${fn}';`);
  const EXPECTED: Record<string, string> = {
    group_next_occurrence: 'service_role', group_is_large: 'service_role', run_group_cycle: 'service_role',
    group_join_preview: 'anon,authenticated', join_group: 'authenticated', reset_group_invite_code: 'authenticated',
    remove_group_photo: 'authenticated', remove_group_person: 'authenticated', is_early_look_owner: 'authenticated',
    _group_capsule_title: '', _group_collecting_capsule: '', _capsule_member_cap: '', _capsule_has_room: '',
    _group_add_to_capsule: '', _group_is_full: '', _group_member_added: '', _group_member_removed: '',
    _group_schedule_edited: '', _group_owner_changed: '', claim_contribution_nudge_tier: 'service_role',
    enforce_member_limit: 'service_role', notify_on_invite: 'service_role',
  };
  for (const [fn, expected] of Object.entries(EXPECTED)) assert.equal(grants(fn), expected, `${fn} grants`);
  // create_group_with_creator: exactly one overload, so PostgREST cannot hit PGRST203.
  assert.equal(psql(`select count(*) from pg_proc where proname = 'create_group_with_creator';`), '1');
  assert.match(grants('create_group_with_creator'), /^authenticated(,service_role)?$/);

  console.log('groupsRework: all assertions passed');
} finally {
  tearDown();
}
