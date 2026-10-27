// Run with: npx tsx src/lib/contributionActivityVideoCount.test.ts
// Same Tier 0 shape as src/lib/capsulesUpdateColumnGrants.test.ts: boots a
// throwaway Postgres, loads the ACTUAL migration SQL (not retyped), and
// checks that the notify_contribution_activity trigger counts videos
// separately (20261026120000_contribution_activity_video_count.sql) while
// photo_count keeps counting every item — notifications.count, which
// installed app builds render, comes from it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'supabase', 'migrations');

function findPgBinDir(): string {
  const candidates = [
    '',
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
  throw new Error('No local Postgres install found (initdb not on PATH or in known install dirs).');
}

function extractBlock(sql: string, startMarker: string, endMarker: string): string {
  const start = sql.indexOf(startMarker);
  if (start === -1) throw new Error(`marker not found: ${startMarker}`);
  const end = sql.indexOf(endMarker, start);
  if (end === -1) throw new Error(`end marker not found after start: ${endMarker}`);
  return sql.slice(start, end + endMarker.length);
}

const binDir = findPgBinDir();
const bin = (name: string) => (binDir ? join(binDir, name) : name);

const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-data-'));
// Unix socket paths have a ~103 byte limit, so this lives directly under /tmp.
const sockDir = mkdtempSync('/tmp/cpgsock5-');
const port = '55435';
let dbUp = false;

function runSql(sql: string): string {
  return execFileSync(
    bin('psql'),
    ['-h', sockDir, '-p', port, '-U', 'postgres', '-d', 'capsuletest', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-f', '-'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
  );
}

const original = readFileSync(join(MIGRATIONS_DIR, '20260715120000_contribution_nudges.sql'), 'utf8');
const fix = readFileSync(join(MIGRATIONS_DIR, '20261026120000_contribution_activity_video_count.sql'), 'utf8');

const CAPSULE = '00000000-0000-0000-0000-0000000000c1';
const UPLOADER = '00000000-0000-0000-0000-0000000000a1';

try {
  execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-U', 'postgres'], { stdio: 'pipe' });
  execFileSync(
    bin('pg_ctl'),
    ['-D', dataDir, '-o', `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${port}`, '-w', '-l', join(dataDir, 'server.log'), 'start'],
    { stdio: 'pipe' }
  );
  dbUp = true;
  execFileSync(bin('createdb'), ['-h', sockDir, '-p', port, '-U', 'postgres', 'capsuletest'], { stdio: 'pipe' });

  // Minimal stand-ins for the tables the real SQL references.
  runSql(`
    create role anon nologin;
    create role authenticated nologin;
    create table public.users (id uuid primary key);
    create table public.capsules (id uuid primary key);
    create table public.media (
      id uuid primary key default gen_random_uuid(),
      capsule_id uuid not null references public.capsules(id),
      uploader_id uuid references public.users(id),
      media_type text not null
    );
    insert into public.users values ('${UPLOADER}');
    insert into public.capsules values ('${CAPSULE}');
  `);

  // The real pre-fix table, trigger function and trigger, then the real fix.
  runSql(
    extractBlock(original, 'create table public.contribution_activity_pending', ');') +
      '\n' +
      extractBlock(original, 'create or replace function public.notify_contribution_activity()', '$$;') +
      '\n' +
      extractBlock(original, 'create trigger on_media_insert_contribution_activity', ';')
  );

  // A row staged BEFORE the migration (old trigger, no video_count column)
  // must survive it and read as all photos — the old copy.
  runSql(`insert into public.media (capsule_id, uploader_id, media_type) values ('${CAPSULE}', '${UPLOADER}', 'photo');`);
  runSql(fix);
  assert.equal(
    runSql(`select photo_count || '/' || video_count from public.contribution_activity_pending;`).trim(),
    '1/0',
    'a pre-migration row keeps its count and gets video_count 0'
  );

  // The Breakaway shape after the fix: photos and videos in one batch.
  runSql(`
    insert into public.media (capsule_id, uploader_id, media_type) values
      ('${CAPSULE}', '${UPLOADER}', 'video'),
      ('${CAPSULE}', '${UPLOADER}', 'video'),
      ('${CAPSULE}', '${UPLOADER}', 'photo');
  `);
  assert.equal(
    runSql(`select photo_count || '/' || video_count from public.contribution_activity_pending;`).trim(),
    '4/2',
    'photo_count counts every item (4); video_count counts only the videos (2)'
  );

  // The fix must keep the function off-limits to clients, like the original.
  assert.equal(
    runSql(`select has_function_privilege('authenticated', 'public.notify_contribution_activity()', 'execute');`).trim(),
    'f',
    'notify_contribution_activity must stay un-executable by authenticated'
  );

  console.log('contributionActivityVideoCount: all assertions passed');
} finally {
  if (dbUp) {
    try {
      execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' });
    } catch {
      // best-effort
    }
  }
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(sockDir, { recursive: true, force: true });
}
