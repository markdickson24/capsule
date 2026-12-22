// Run with: npx tsx src/lib/friendSharedCapsules.test.ts
// Postgres-behaviour test for supabase/migrations/20261221120000_profile_redesign.sql
// (friend_shared_capsules() and the two users.show_* columns). Same harness as
// capsulesUpdateColumnGrants.test.ts: boots a throwaway cluster and loads the
// REAL migration SQL, including the RLS policies the SECURITY INVOKER function
// depends on, then queries as `authenticated` the way PostgREST would.
//
// Two things are declared here rather than loaded: the minimal tables (their
// DDL lives in the drifted supabase-schema.sql), and the USING (true) profile
// SELECT policy, which no committed file creates.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');

function findPgBinDir(): string {
  const candidates = [
    '', // already on PATH
    '/Library/PostgreSQL/18/bin',
    '/Library/PostgreSQL/17/bin',
    '/Library/PostgreSQL/16/bin',
    '/opt/homebrew/opt/postgresql@18/bin',
    '/opt/homebrew/opt/postgresql@17/bin',
    '/opt/homebrew/opt/postgresql/bin',
    '/usr/local/opt/postgresql/bin',
    '/usr/lib/postgresql/18/bin',
    '/usr/lib/postgresql/16/bin',
  ];
  for (const dir of candidates) {
    try {
      execFileSync(dir ? join(dir, 'initdb') : 'initdb', ['--version'], { stdio: 'pipe' });
      return dir;
    } catch {
      // try next
    }
  }
  throw new Error(
    'No local Postgres install found (initdb not on PATH or in known install dirs). ' +
      'This test needs a real Postgres binary to exercise the actual RLS/grant ' +
      'interaction — see the file header for why a mock would not do.'
  );
}

function extractBlock(sql: string, startMarker: string, endMarker: string): string {
  const start = sql.indexOf(startMarker);
  if (start === -1) throw new Error(`marker not found: ${startMarker}`);
  const end = sql.indexOf(endMarker, start);
  if (end === -1) throw new Error(`end marker not found after start: ${endMarker}`);
  return sql.slice(start, end + endMarker.length);
}

const binDir = findPgBinDir();
function bin(name: string): string {
  return binDir ? join(binDir, name) : name;
}

const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-friends-'));
// Unix socket paths have a ~103 byte OS limit — os.tmpdir() plus a
// descriptive prefix can exceed that, so this one deliberately lives
// directly under /tmp with a short name rather than reusing tmpdir().
const sockDir = mkdtempSync('/tmp/cpgsockf-');
const port = '55436';
let dbUp = false;

function pgCtl(...args: string[]) {
  return execFileSync(bin('pg_ctl'), ['-D', dataDir, ...args], { stdio: 'pipe', encoding: 'utf8' });
}

function runSql(sql: string, db = 'capsuletest'): string {
  return execFileSync(
    bin('psql'),
    ['-h', sockDir, '-p', port, '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-f', '-'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
  );
}

// Like runSql, but returns { ok, output } instead of throwing — used for the
// statements whose whole point is to verify they're REJECTED.
function tryRunSql(sql: string, db = 'capsuletest'): { ok: boolean; output: string } {
  try {
    const output = runSql(sql, db);
    return { ok: true, output };
  } catch (e: any) {
    return { ok: false, output: String(e.stderr ?? e.message ?? e) };
  }
}

function setUpCluster() {
  execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-U', 'postgres'], {
    stdio: 'pipe',
  });
  pgCtl(
    '-o',
    `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${port}`,
    '-w',
    '-l',
    join(dataDir, 'server.log'),
    'start'
  );
  dbUp = true;
  execFileSync(bin('createdb'), ['-h', sockDir, '-p', port, '-U', 'postgres', 'capsuletest'], {
    stdio: 'pipe',
  });
}

function tearDownCluster() {
  if (dbUp) {
    try {
      pgCtl('-m', 'fast', 'stop');
    } catch {
      // best-effort
    }
  }
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(sockDir, { recursive: true, force: true });
}

// Tables only. The default privileges mirror Supabase, where every new public
// function is executable by anon and authenticated until revoked.
const BASE_SCHEMA_SQL = `
create schema auth;
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('app.current_uid', true), '')::uuid $$;
grant usage on schema auth to public;

create role authenticated nologin;
create role anon nologin;
grant usage on schema public to authenticated, anon;
alter default privileges in schema public grant execute on functions to anon, authenticated;

create table public.users (
  id uuid primary key, display_name text, avatar_url text, auth_provider text,
  subscription_tier text, created_at timestamptz default now(), push_token text,
  bio text, accent_color text, onboarded_at timestamptz, email text, phone text
);
create table public.capsules (
  id uuid primary key, owner_id uuid references public.users(id),
  status text not null default 'active', owner_preview_locked boolean not null default false
);
create table public.capsule_members (
  capsule_id uuid references public.capsules(id), user_id uuid references public.users(id),
  role text not null default 'contributor', joined_at timestamptz,
  primary key (capsule_id, user_id)
);
create table public.media (
  id uuid primary key default gen_random_uuid(), capsule_id uuid references public.capsules(id),
  uploader_id uuid references public.users(id), thumbnail_key text,
  uploaded_at timestamptz not null default now()
);

grant select, insert, update, delete on all tables in schema public to authenticated;
alter table public.users enable row level security;
alter table public.capsules enable row level security;
alter table public.capsule_members enable row level security;
alter table public.media enable row level security;
create policy "Authenticated users can search profiles"
  on public.users for select to authenticated using (true);
`;

function migration(file: string): string {
  return readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
}

/** The statement starting at `startMarker`, up to and including its first `;`. */
function statement(sql: string, startMarker: string): string {
  return extractBlock(sql, startMarker, ';');
}

function loadRealSql() {
  const schema = readFileSync(join(ROOT, 'supabase-schema.sql'), 'utf8');
  runSql(statement(schema, 'create policy "Users can update their own profile"'));
  runSql(statement(schema, 'create policy "Members can view media in unlocked capsules"'));

  const hardening = migration('20260515232248_security_hardening.sql');
  runSql(statement(hardening, 'alter policy "Users can update their own profile"'));

  // Capsule + membership policies and their SECURITY DEFINER helpers.
  runSql(migration('20260515232500_capture_capsule_rls_and_helpers.sql'));
  // Column-scoped SELECT on users.
  runSql(migration('20260515233603_restrict_users_push_token.sql'));

  runSql(extractBlock(
    migration('20260610010000_add_friendships.sql'),
    'create table if not exists public.friendships',
    'using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);\n\n-- ----'
  ));
  const blocks = migration('20260609230500_add_reports_and_blocks.sql');
  runSql(extractBlock(blocks, 'create table if not exists public.blocked_users', ');'));
  runSql('alter table public.blocked_users enable row level security;');
  runSql(statement(blocks, 'create policy "Users can read their own blocks"'));
  runSql('grant select, insert, update, delete on public.friendships, public.blocked_users to authenticated;');

  // Latest media SELECT policy: joined members only.
  const f17 = migration('20260802120000_security_authz_fixes.sql');
  runSql(statement(f17, 'alter policy "Members can view media in unlocked capsules"'));

  // Under test.
  runSql(migration('20261221120000_profile_redesign.sql'));
}

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const ME = id(1);
const ANA = id(2);      // friend who requested me; shares opened capsules
const BEN = id(3);      // friend I requested; only a locked capsule and their pending invite
const CAT = id(4);      // friendship still pending
const STRANGER = id(5); // shares a capsule, never a friend
const DEE = id(6);      // friend with nothing shared
const BLOCKED = id(7);  // uploader I blocked
const EVE = id(8);      // friend whose only shared capsule has no thumbnail

const OPEN_1 = id(101), OPEN_2 = id(102), LOCKED = id(103), MY_INVITE = id(104),
  BEN_INVITE = id(105), OPEN_NO_THUMB = id(106);

function member(capsule: string, user: string, joined = true): string {
  return `insert into public.capsule_members (capsule_id, user_id, joined_at)
    values ('${capsule}', '${user}', ${joined ? 'now()' : 'null'});`;
}

function media(capsule: string, uploader: string, key: string | null, day: number): string {
  return `insert into public.media (capsule_id, uploader_id, thumbnail_key, uploaded_at)
    values ('${capsule}', '${uploader}', ${key ? `'${key}'` : 'null'}, '2026-01-${String(day).padStart(2, '0')}');`;
}

const SEED_SQL = [
  ...[ME, ANA, BEN, CAT, STRANGER, DEE, BLOCKED, EVE].map(u => `insert into public.users (id) values ('${u}');`),
  ...[OPEN_1, OPEN_2, MY_INVITE, BEN_INVITE, OPEN_NO_THUMB].map(
    c => `insert into public.capsules (id, owner_id, status) values ('${c}', '${ME}', 'unlocked');`),
  `insert into public.capsules (id, owner_id, status) values ('${LOCKED}', '${ME}', 'active');`,
  `insert into public.friendships (requester_id, addressee_id, status) values
    ('${ANA}', '${ME}', 'accepted'), ('${ME}', '${BEN}', 'accepted'), ('${CAT}', '${ME}', 'pending'),
    ('${ME}', '${DEE}', 'accepted'), ('${ME}', '${EVE}', 'accepted');`,
  `insert into public.blocked_users (blocker_id, blocked_id) values ('${ME}', '${BLOCKED}');`,
  member(OPEN_1, ME), member(OPEN_1, ANA), member(OPEN_1, CAT), member(OPEN_1, STRANGER), member(OPEN_1, BLOCKED),
  member(OPEN_2, ME), member(OPEN_2, ANA),
  member(LOCKED, ME), member(LOCKED, ANA), member(LOCKED, BEN),
  member(MY_INVITE, ME, false), member(MY_INVITE, ANA), member(MY_INVITE, BEN),
  member(BEN_INVITE, ME), member(BEN_INVITE, BEN, false),
  member(OPEN_NO_THUMB, ME), member(OPEN_NO_THUMB, EVE),
  media(OPEN_1, ME, 'older.jpg', 1),
  media(OPEN_2, ANA, 'newest-visible.jpg', 2),
  media(OPEN_2, ANA, null, 3),                    // newer, but has no thumbnail
  media(OPEN_1, BLOCKED, 'blocked.jpg', 4),       // newer, but I blocked the uploader
  media(LOCKED, ME, 'locked.jpg', 5),             // surprise: never before unlock
  media(MY_INVITE, ANA, 'not-joined.jpg', 6),
  media(OPEN_NO_THUMB, ME, null, 7),
].join('\n');

const asUser = (uid: string) => `select set_config('app.current_uid', '${uid}', false) \\g /dev/null
set role authenticated;
`;

/** Result rows as pipe-separated lines, without psql's SET command tags. */
function rows(sql: string): string[] {
  return runSql(sql).split('\n').filter(l => l && !/^(SET|UPDATE \d+)$/.test(l));
}

try {
  setUpCluster();
  runSql(BASE_SCHEMA_SQL);
  loadRealSql();
  runSql(SEED_SQL);

  // Ana: two opened capsules (not the locked one, not the one I haven't joined)
  // and the newest thumbnail that exists and isn't from someone I blocked.
  // Eve: a capsule whose media has no thumbnail still counts. Ben (locked
  // capsule + their own pending invite), Dee, Cat and the stranger: no row.
  assert.deepEqual(
    rows(`${asUser(ME)}select friend_id, shared_count, thumbnail_key from public.friend_shared_capsules() order by friend_id;`),
    [`${ANA}|2|newest-visible.jpg`, `${EVE}|1|`]
  );

  // A capsule where the only upload is from someone I blocked: counted, no thumbnail.
  runSql(`update public.media set uploader_id = '${BLOCKED}' where capsule_id in ('${OPEN_1}', '${OPEN_2}');`);
  assert.deepEqual(
    rows(`${asUser(ME)}select shared_count, thumbnail_key from public.friend_shared_capsules() where friend_id = '${ANA}';`),
    ['2|']
  );

  // Signed out: the RPC is not callable at all.
  const anon = tryRunSql('set role anon;\nselect * from public.friend_shared_capsules();');
  assert.equal(anon.ok, false, 'anon must not execute friend_shared_capsules');
  assert.match(anon.output, /permission denied for function friend_shared_capsules/);

  // Existing and new accounts start with both profile sections on, readable by their owner.
  const flags = `select show_sealed_countdown, show_memories_timeline from public.users where id = '${ME}';`;
  assert.deepEqual(rows(asUser(ME) + flags), ['t|t']);

  // Edit profile saves both switches.
  runSql(`${asUser(ME)}update public.users set show_sealed_countdown = false, show_memories_timeline = false where id = '${ME}';`);
  assert.deepEqual(rows(flags), ['f|f']);

  // Someone else's update matches no row.
  runSql(`${asUser(ANA)}update public.users set show_sealed_countdown = true, show_memories_timeline = true where id = '${ME}';`);
  assert.deepEqual(rows(flags), ['f|f']);

  console.log('friendSharedCapsules: all assertions passed');
} finally {
  tearDownCluster();
}
