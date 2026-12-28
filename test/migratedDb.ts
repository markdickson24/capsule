// A throwaway Postgres with supabase-schema.sql and every migration before `until`
// replayed over small Supabase stand-ins, and the capsules / capsule_members / media
// policies production really has (test/sql/livePolicies.sql). For Tier 0 tests only.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');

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

const PG_DIRS = ['', '/Library/PostgreSQL/18/bin', '/Library/PostgreSQL/17/bin', '/opt/homebrew/opt/postgresql@17/bin',
  '/opt/homebrew/opt/postgresql/bin', '/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin'];

/** Call close() in a finally. The port is only a socket name: nothing listens on TCP. */
export function migratedDb(until: string) {
  const binDir = PG_DIRS.find((dir) => {
    try { execFileSync(dir ? join(dir, 'initdb') : 'initdb', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; }
  });
  if (binDir === undefined) throw new Error('No local Postgres install found (initdb).');
  const bin = (name: string) => (binDir ? join(binDir, name) : name);

  const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-'));
  const sockDir = mkdtempSync('/tmp/cpg-');
  const CONN = ['-h', sockDir, '-p', '55470', '-U', 'postgres'];
  const ARGS = [...CONN, '-d', 'capsuletest', '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A'];
  let up = false;

  /** Runs as the superuser. One call is one session, so identity and statement travel together. */
  const psql = (sql: string, extra: string[] = []): string =>
    execFileSync(bin('psql'), [...ARGS, ...extra, '-f', '-'], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  const session = (role: string, uid: string | null) =>
    `set app.uid = '${uid ?? ''}'; set app.role = '${role}'; set role ${role};\n`;

  function close() {
    if (up) {
      try { execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'immediate', 'stop'], { stdio: 'pipe' }); } catch { /* best effort */ }
    }
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(sockDir, { recursive: true, force: true });
  }

  const clean = (sql: string) => sql.replace(/^\s*create extension[^;]*;/gim, '');
  try {
    execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-E', 'UTF8', '-U', 'postgres'], { stdio: 'pipe' });
    execFileSync(bin('pg_ctl'), ['-D', dataDir, '-o', `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=55470 -c fsync=off`,
      '-w', '-l', join(dataDir, 'server.log'), 'start'], { stdio: 'pipe' });
    up = true;
    execFileSync(bin('createdb'), [...CONN, 'capsuletest'], { stdio: 'pipe' });
    psql(STUBS);
    psql(clean(readFileSync(join(ROOT, 'supabase-schema.sql'), 'utf8')));
    psql(OUT_OF_BAND);
    for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql') && f < until).sort()) {
      try {
        psql(clean(readFileSync(join(MIGRATIONS_DIR, file), 'utf8')));
      } catch (e: any) {
        throw new Error(`${file}: ${e.stderr}`);
      }
    }
    psql(readFileSync(join(ROOT, 'test', 'sql', 'livePolicies.sql'), 'utf8'));
  } catch (e) {
    close();
    throw e;
  }

  function users(n: number, tier: 'free' | 'pro' = 'free'): string[] {
    const ids = Array.from({ length: n }, () => randomUUID());
    psql(`insert into auth.users (id, email) select id::uuid, id || '@t.test' from unnest(array['${ids.join("','")}']) id;
      insert into public.users (id, display_name) select id::uuid, 'U ' || left(id, 6) from unnest(array['${ids.join("','")}']) id
        on conflict (id) do nothing;
      update public.users set subscription_tier = '${tier}' where id in ('${ids.join("','")}');`);
    return ids;
  }

  return {
    psql,
    close,
    /** Applies one migration the way MCP does: whole file, one transaction. */
    apply: (file: string) => { psql(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'), ['--single-transaction']); },
    /** As a signed-in user, through the authenticated role and its RLS. */
    as: (uid: string, sql: string) => psql(session('authenticated', uid) + sql),
    asAnon: (sql: string) => psql(session('anon', null) + sql),
    asService: (sql: string) => psql(session('service_role', null) + sql),
    /** The same, without waiting: for two sessions that overlap. */
    asLater: (uid: string, sql: string) => new Promise<string>((resolve, reject) => {
      const child = spawn(bin('psql'), [...ARGS, '-f', '-']);
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', (exit) => (exit === 0 ? resolve(out.trim()) : reject(new Error(err))));
      child.stdin.end(session('authenticated', uid) + sql);
    }),
    refused(run: () => unknown, pattern: RegExp, message: string) {
      try {
        run();
      } catch (e: any) {
        assert.match(String(e.stderr ?? e.message), pattern, message);
        return;
      }
      assert.fail(`${message}: the statement succeeded`);
    },
    users,
    user: (tier: 'free' | 'pro' = 'free') => users(1, tier)[0],
  };
}
