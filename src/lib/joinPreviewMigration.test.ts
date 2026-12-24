// Run with: npx tsx src/lib/joinPreviewMigration.test.ts
// Loads the old capsule_join_preview and its grants, then the new one, into a
// throwaway Postgres and calls it as each kind of caller.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const load = (f: string) => readFileSync(join(__dirname, '..', '..', 'supabase', 'migrations', f), 'utf8');
const PREVIOUS = ['20260724220000_join_preview_pending_state.sql', '20260805030000_grant_join_preview_anon_execute.sql']
  .map(load).join('\n');
const MIGRATION = load('20261223120000_join_preview_cover_and_date.sql');

const binDir = ['', '/Library/PostgreSQL/18/bin', '/Library/PostgreSQL/17/bin', '/Library/PostgreSQL/16/bin',
  '/opt/homebrew/opt/postgresql@18/bin', '/opt/homebrew/opt/postgresql@17/bin', '/opt/homebrew/opt/postgresql/bin',
  '/usr/local/opt/postgresql/bin', '/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/16/bin',
].find(dir => {
  try { execFileSync(join(dir, 'initdb'), ['--version'], { stdio: 'pipe' }); return true; } catch { return false; }
});
if (binDir === undefined) throw new Error('No local Postgres install found (initdb).');
const bin = (name: string) => (binDir ? join(binDir, name) : name);

const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-data-'));
const sockDir = mkdtempSync('/tmp/cpgsock-joinpreview-');
const port = '55447';
let up = false;

function sql(text: string): string {
  return execFileSync(bin('psql'),
    ['-h', sockDir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-f', '-'],
    { input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

const OWNER = '11111111-1111-1111-1111-111111111111';
const MEMBER = '22222222-2222-2222-2222-222222222222';
const INVITED = '33333333-3333-3333-3333-333333333333';
const STRANGER = '99999999-9999-9999-9999-999999999999';
const CAP = '44444444-4444-4444-4444-444444444444';
const NEAR = '55555555-5555-5555-5555-555555555555';

// An installed build asks for these by name.
const OLD = 'id, title, owner_name, owner_avatar, member_count, already_member, is_pending';
const call = (uid: string | null, columns: string, capsule = CAP) => sql(
  `begin; set local app.uid = '${uid ?? ''}'; set local role ${uid ? 'authenticated' : 'anon'};
   select ${columns} from public.capsule_join_preview('${capsule}'); rollback;`);
const callers = [STRANGER, INVITED, MEMBER, OWNER, null];

try {
  execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-U', 'postgres'], { stdio: 'pipe' });
  execFileSync(bin('pg_ctl'), ['-D', dataDir, '-o',
    `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${port}`,
    '-w', '-l', join(dataDir, 'server.log'), 'start'], { stdio: 'pipe' });
  up = true;

  sql(`
    create role authenticated nologin; create role anon nologin; create role service_role nologin;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
    create table public.users (id uuid primary key, display_name text, avatar_url text);
    create table public.capsules (id uuid primary key, owner_id uuid, title text, status text,
      unlock_at timestamptz, unlock_mode text, cover_key text);
    create table public.capsule_members (capsule_id uuid, user_id uuid, joined_at timestamptz);
    insert into public.users values ('${OWNER}', 'Maya', 'https://a/x.jpg');
    insert into public.capsules values
      ('${CAP}', '${OWNER}', 'Trip', 'active', '2026-12-27 09:00+00', 'time', '${CAP}/cover/secret.jpg'),
      ('${NEAR}', '${OWNER}', 'Party', 'active', '2099-01-01 00:00+00', 'proximity', null);
    insert into public.capsule_members values ('${CAP}', '${OWNER}', now()), ('${CAP}', '${MEMBER}', now()),
      ('${CAP}', '${INVITED}', null);
  `);
  sql(PREVIOUS);
  const before = callers.map(c => call(c, OLD));
  sql(MIGRATION);

  // Old columns keep their names, order and values for every kind of caller.
  assert.deepEqual(callers.map(c => call(c, OLD)), before);
  assert.deepEqual(callers.map(c => call(c, 'already_member, is_pending')), ['f|f', 'f|t', 't|f', 't|f', 'f|f']);
  assert.equal(
    sql(`select string_agg(n, ', ' order by i) from unnest((select proargnames from pg_proc where proname = 'capsule_join_preview'))
      with ordinality as a(n, i)`),
    `p_capsule_id, ${OLD}, unlock_at, unlock_mode, is_open, has_cover`,
  );

  // The drop reset the ACL: the app, the signed-out /join page and the server, not PUBLIC.
  const acl = sql(`select proacl::text from pg_proc where proname = 'capsule_join_preview'`);
  for (const role of ['anon', 'authenticated', 'service_role']) assert.match(acl, new RegExp(`${role}=X`));
  assert.doesNotMatch(acl, /[{,]=X/, 'no PUBLIC grant');

  assert.equal(call(null, `unlock_at = '2026-12-27 09:00+00', unlock_mode, is_open, has_cover`), 't|time|f|t');
  // A proximity date is a placeholder, so it is not handed out.
  assert.equal(call(STRANGER, `unlock_at is null, unlock_mode, is_open, has_cover`, NEAR), 't|proximity|f|f');
  sql(`update public.capsules set status = 'unlocked' where id = '${NEAR}'`);
  assert.equal(call(STRANGER, 'is_open', NEAR), 't');
  // No column carries the cover's path.
  assert.doesNotMatch(call(OWNER, '*'), /cover\/|secret/);
  // Unknown id: no row.
  assert.equal(call(STRANGER, '*', STRANGER), '');

  console.log('joinPreviewMigration: all assertions passed');
} finally {
  if (up) try { execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' }); } catch { /* best effort */ }
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(sockDir, { recursive: true, force: true });
}
