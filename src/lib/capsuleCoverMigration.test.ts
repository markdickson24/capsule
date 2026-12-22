// Run with: npx tsx src/lib/capsuleCoverMigration.test.ts
// Loads the real cover migrations into a throwaway Postgres and uses it
// as signed-in clients would: who can read, upload and set a capsule cover.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIGRATION = ['20261221130000_capsule_cover_and_my_count.sql', '20261221140000_owner_reads_own_covers.sql']
  .map(f => readFileSync(join(__dirname, '..', '..', 'supabase', 'migrations', f), 'utf8')).join('\n');

const binDir = ['', '/Library/PostgreSQL/18/bin', '/Library/PostgreSQL/17/bin', '/Library/PostgreSQL/16/bin',
  '/opt/homebrew/opt/postgresql@18/bin', '/opt/homebrew/opt/postgresql@17/bin', '/opt/homebrew/opt/postgresql/bin',
  '/usr/local/opt/postgresql/bin', '/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/16/bin',
].find(dir => {
  try { execFileSync(join(dir, 'initdb'), ['--version'], { stdio: 'pipe' }); return true; } catch { return false; }
});
if (binDir === undefined) throw new Error('No local Postgres install found (initdb).');
const bin = (name: string) => (binDir ? join(binDir, name) : name);

const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-data-'));
const sockDir = mkdtempSync('/tmp/cpgsock-cover-');
const port = '55441';
let up = false;

function sql(text: string): string {
  return execFileSync(bin('psql'),
    ['-h', sockDir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-f', '-'],
    { input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}
/** Runs as a signed-in client, rolled back afterwards. */
const as = (uid: string, text: string) =>
  sql(`begin; set local app.uid = '${uid}'; set local role authenticated; ${text}; rollback;`);
function rejects(uid: string, text: string, pattern: RegExp, why: string) {
  let err = '';
  try { as(uid, text); } catch (e: any) { err = String(e.stderr); }
  assert.match(err, pattern, why);
}

const OWNER = '11111111-1111-1111-1111-111111111111';
const MEMBER = '22222222-2222-2222-2222-222222222222';
const INVITED = '33333333-3333-3333-3333-333333333333';
const CAP = '44444444-4444-4444-4444-444444444444';
const SOLO = '55555555-5555-5555-5555-555555555555';
const COVER = `${CAP}/cover/abc-1.jpg`;
const SOLO_COVER = `${SOLO}/cover/solo.jpg`;

try {
  execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-U', 'postgres'], { stdio: 'pipe' });
  execFileSync(bin('pg_ctl'), ['-D', dataDir, '-o',
    `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${port}`,
    '-w', '-l', join(dataDir, 'server.log'), 'start'], { stdio: 'pipe' });
  up = true;

  sql(`
    create role authenticated nologin; create role anon nologin;
    create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create function storage.foldername(name text) returns text[] language sql immutable
      as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    create table public.capsules (id uuid primary key, owner_id uuid, status text, title text);
    create table public.capsule_members (capsule_id uuid, user_id uuid, role text, joined_at timestamptz);
    create table public.media (capsule_id uuid, uploader_id uuid, storage_key text, thumbnail_key text, alt_storage_key text);
    create table storage.objects (bucket_id text, name text);
    alter table public.capsules enable row level security;
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to authenticated;
    grant select, insert on public.capsules, public.capsule_members, storage.objects to authenticated;
    create policy see on public.capsules for select using (exists (select 1 from public.capsule_members cm
      where cm.capsule_id = capsules.id and cm.user_id = (select auth.uid())));
    create policy upd on public.capsules for update using ((select auth.uid()) = owner_id);
    insert into public.capsules values ('${CAP}', '${OWNER}', 'active', 'Trip'), ('${SOLO}', '${OWNER}', 'active', 'Solo');
    insert into public.capsule_members values ('${CAP}', '${OWNER}', 'owner', now()), ('${CAP}', '${MEMBER}', 'contributor', now()),
      ('${CAP}', '${INVITED}', 'contributor', null), ('${SOLO}', '${OWNER}', 'owner', now());
    insert into public.media values ('${CAP}', '${OWNER}', '${CAP}/a.jpg', '${CAP}/a_t.jpg', null),
      ('${CAP}', '${MEMBER}', '${CAP}/b.jpg', null, null), ('${CAP}', '${MEMBER}', '${CAP}/c.jpg', null, null);
  `);
  sql(MIGRATION);
  sql(MIGRATION); // re-running it must be harmless
  sql(`insert into storage.objects values ('capsule-media', '${COVER}'), ('capsule-media', '${CAP}/cover/old.jpg'),
    ('capsule-media', '${CAP}/a.jpg'), ('capsule-media', '${SOLO_COVER}');`);

  // The owner sets a cover; a member can't change it, and can't touch other columns through the new grant.
  assert.equal(as(OWNER, `update public.capsules set cover_key = '${COVER}' where id = '${CAP}' returning cover_key`), COVER);
  assert.equal(as(MEMBER, `update public.capsules set cover_key = '${COVER}' where id = '${CAP}' returning cover_key`), '');
  rejects(OWNER, `update public.capsules set status = 'unlocked' where id = '${CAP}'`, /permission denied/, 'status stays closed');

  // Surprise mode: the owner must not expose a sealed photo, or another capsule's file, by naming it as the cover.
  for (const key of [`${CAP}/a.jpg`, SOLO_COVER, `${CAP}/cover/../a.jpg`]) {
    rejects(OWNER, `update public.capsules set cover_key = '${key}' where id = '${CAP}'`, /capsules_cover_key_path/, key);
  }

  sql(`update public.capsules set cover_key = '${COVER}' where id = '${CAP}'; update public.capsules set cover_key = '${SOLO_COVER}' where id = '${SOLO}';`);

  // While locked, joined members read the current cover and nothing else. Someone only invited reads nothing.
  assert.equal(as(MEMBER, 'select name from storage.objects'), COVER);
  assert.equal(as(INVITED, 'select name from storage.objects'), '');

  // The owner also sees a replaced cover, or Storage refuses to delete it. Never the sealed photo a.jpg.
  assert.deepEqual(as(OWNER, 'select name from storage.objects').split('\n').sort(),
    [COVER, `${CAP}/cover/old.jpg`, SOLO_COVER].sort());

  // Only the owner uploads a cover, and only into their own capsule's cover folder.
  as(OWNER, `insert into storage.objects values ('capsule-media', '${CAP}/cover/new.jpg')`);
  rejects(MEMBER, `insert into storage.objects values ('capsule-media', '${CAP}/cover/new.jpg')`, /row-level security/, 'member upload');
  rejects(OWNER, `insert into storage.objects values ('capsule-media', '${CAP}/new.jpg')`, /row-level security/, 'outside cover folder');

  // "You added N" is the caller's own count, and 0 before joining.
  assert.equal(as(OWNER, `select public.my_capsule_media_count('${CAP}')`), '1');
  assert.equal(as(MEMBER, `select public.my_capsule_media_count('${CAP}')`), '2');
  assert.equal(as(INVITED, `select public.my_capsule_media_count('${CAP}')`), '0');
  assert.equal(sql(`select has_function_privilege('anon', 'public.my_capsule_media_count(uuid)', 'execute')`), 'f');

  // Deleting the capsule cleans up the cover.
  assert.ok(as(OWNER, `select unnest(public.capsule_storage_keys('${CAP}'))`).split('\n').includes(COVER));
  // Deleting the account removes the solo capsule's cover, but keeps the one that passes to another member.
  const account = as(OWNER, 'select unnest(public.my_account_storage_keys(true))').split('\n').sort();
  assert.deepEqual(account, [`${CAP}/a.jpg`, `${CAP}/a_t.jpg`, SOLO_COVER].sort());

  console.log('capsuleCoverMigration: all assertions passed');
} finally {
  if (up) try { execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' }); } catch { /* best effort */ }
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(sockDir, { recursive: true, force: true });
}
