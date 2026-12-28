// Run with: npx tsx src/lib/mediaTakenAtMigration.test.ts
// Boots a throwaway Postgres (never the project DB), builds `media` with its
// live grants and policies, and loads the real migration files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'supabase', 'migrations');
const migration = (file: string) => readFileSync(join(MIGRATIONS_DIR, file), 'utf8');

const binDir = ['', '/Library/PostgreSQL/18/bin', '/opt/homebrew/opt/postgresql@18/bin', '/usr/lib/postgresql/18/bin',
  '/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin'].find(dir => {
  try { execFileSync(join(dir, 'initdb'), ['--version'], { stdio: 'pipe' }); return true; } catch { return false; }
});
if (binDir === undefined) throw new Error('No local Postgres found: this test needs initdb.');
const bin = (name: string) => join(binDir, name);

const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-data-'));
const sockDir = mkdtempSync('/tmp/cpgsock9-'); // socket paths are limited to ~103 bytes
const port = '55449';

function runSql(sql: string): string {
  return execFileSync(bin('psql'),
    ['-h', sockDir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-f', '-'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}
function refused(sql: string): string {
  try { runSql(sql); } catch (e: any) { return String(e.stderr); }
  throw new Error(`expected this to be refused: ${sql}`);
}

const ME = '11111111-1111-1111-1111-111111111111';
const CAPSULE = '44444444-4444-4444-4444-444444444444';
const as = (sql: string) => `set app.current_uid = '${ME}'; set role authenticated; ${sql}`;
const insert = (key: string, extra = '', value = '') =>
  as(`insert into media (capsule_id, uploader_id, storage_key, media_type, size_bytes${extra}) values ('${CAPSULE}', '${ME}', '${key}', 'photo', 1${value});`);

// `media` as it is in production: columns, table-wide grants (Supabase's
// default) and the uploader policies. Membership checks are left out.
const BASE = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('app.current_uid', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  grant usage on schema auth, public to anon, authenticated, service_role;
  create table public.capsule_members (joined_at timestamptz);
  create table public.media (
    id uuid primary key default gen_random_uuid(),
    capsule_id uuid not null, uploader_id uuid,
    storage_key text not null, media_type text not null, size_bytes bigint not null,
    thumbnail_key text, uploaded_at timestamptz not null default now(),
    is_flagged boolean not null default false, alt_storage_key text, caption text
  );
  grant all on public.media, public.capsule_members to anon, authenticated, service_role;
  alter table public.media enable row level security;
  create policy i on public.media for insert with check ((select auth.uid()) = uploader_id);
  create policy s on public.media for select using ((select auth.uid()) = uploader_id);
  create policy u on public.media for update using (uploader_id = (select auth.uid())) with check (uploader_id = (select auth.uid()));
`;

// The real caption-only UPDATE grant, straight from its migration.
const rls = migration('20260722120000_audit_rls_hardening.sql');
const captionGrant = rls.match(/revoke update on public\.media from authenticated;[\s\S]*?grant update \(caption\) on public\.media to authenticated;/)?.[0];
assert.ok(captionGrant, 'caption grant not found in its migration');

let up = false;
try {
  execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-U', 'postgres'], { stdio: 'pipe' });
  execFileSync(bin('pg_ctl'), ['-D', dataDir, '-o', `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${port}`,
    '-w', '-l', join(dataDir, 'server.log'), 'start'], { stdio: 'pipe' });
  up = true;
  runSql(BASE);
  runSql(captionGrant);
  runSql(insert('before.jpg')); // uploaded before the column existed

  const sql = migration('20261226120000_media_taken_at.sql');
  runSql(sql);
  runSql(sql); // applied twice (by hand, then from the file): no error

  // Existing photos are left alone: no date, still readable.
  assert.equal(runSql(as(`select coalesce(taken_at::text, 'null') from media where storage_key = 'before.jpg';`)), 'null');

  // An app build that has never heard of the column uploads exactly as before...
  runSql(insert('old-build.jpg'));
  assert.equal(runSql(as(`select coalesce(taken_at::text, 'null') from media where storage_key = 'old-build.jpg';`)), 'null');
  // ...and its column list still loads every photo.
  assert.equal(runSql(as(`select count(*) from (select id, storage_key, alt_storage_key, thumbnail_key, uploader_id, uploaded_at, media_type, caption from media) m;`)), '2');

  // A new build saves the date, and reads the same moment back, without a new grant.
  runSql(insert('new-build.jpg', ', taken_at', `, '2026-07-17T22:47:00-07:00'`));
  assert.equal(runSql(as(`select taken_at = '2026-07-18T05:47:00Z' from media where storage_key = 'new-build.jpg';`)), 't');
  // An unreadable date is sent as null.
  runSql(insert('no-date.jpg', ', taken_at', ', null'));

  // Captions can still be edited; the date can't be changed after upload.
  runSql(as(`update media set caption = 'on three!' where storage_key = 'new-build.jpg';`));
  assert.match(refused(as(`update media set taken_at = now() where storage_key = 'new-build.jpg';`)), /permission denied/);

  console.log('mediaTakenAtMigration: all assertions passed');
} finally {
  if (up) execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' });
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(sockDir, { recursive: true, force: true });
}
