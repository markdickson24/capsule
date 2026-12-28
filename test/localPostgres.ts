// Test-only. A throwaway local Postgres holding supabase-schema.sql plus every
// migration, and a way to run a real edge function against it under node. The
// function may only use supabase.rpc() (and auth.getUser), unless `from` is given.
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');
const FUNCTIONS_DIR = join(ROOT, 'supabase', 'functions');

// Stand-ins for what Supabase provides; the default privileges mirror prod.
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
create extension pg_trgm schema extensions;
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
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
  delete from cron.job where jobname = n; insert into cron.job (jobname, schedule, command) values (n, s, c) returning jobid $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n; select true $$;
create function cron.unschedule(bigint) returns boolean language sql as $$ select true $$;
create schema net;
create table net._http_response (id bigint, created timestamptz);
create table net.calls (url text);
create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$
  insert into net.calls values (url) returning 1::bigint $$;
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
create trigger on_capsule_member_invited after insert on public.capsule_members
  for each row execute function public.notify_on_invite();
`;

export type LocalDb = Awaited<ReturnType<typeof startPostgres>>;

/** `upTo`: apply only migrations whose name sorts before this. Always call stop(). */
export async function startPostgres({ upTo, port }: { upTo?: string; port: number }) {
  const binDir = ['', '/Library/PostgreSQL/18/bin', '/Library/PostgreSQL/17/bin', '/opt/homebrew/opt/postgresql@17/bin',
    '/opt/homebrew/opt/postgresql/bin', '/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin']
    .find((dir) => {
      try { execFileSync(join(dir, 'initdb'), ['--version'], { stdio: 'pipe' }); return true; } catch { return false; }
    });
  if (binDir === undefined) throw new Error('No local Postgres install found (initdb).');
  const bin = (name: string) => join(binDir, name);

  const dataDir = mkdtempSync(join(tmpdir(), 'capsule-pgtest-'));
  const sockDir = mkdtempSync('/tmp/cpg-');
  const conn = ['-h', sockDir, '-p', String(port), '-U', 'postgres'];
  const args = [...conn, '-d', 'capsuletest', '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-f', '-'];
  let up = false;

  /** Runs as the superuser, one session a call. */
  const psql = (sql: string): string =>
    execFileSync(bin('psql'), args, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).trim();
  const psqlAsync = (sql: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const child = execFile(bin('psql'), args, { encoding: 'utf8', maxBuffer: 1 << 28 }, (e, out, err) =>
        e ? reject(new Error(err || e.message)) : resolve(out.trim()));
      child.stdin!.end(sql);
    });
  const session = (role: string, uid: string | null) =>
    `set app.uid = '${uid ?? ''}'; set app.role = '${role}'; set role ${role};\n`;

  const applyMigration = (file: string) => {
    try {
      psql(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').replace(/^\s*create extension[^;]*;/gim, ''));
    } catch (e: any) {
      throw new Error(`${file}: ${e.stderr ?? e.message}`);
    }
  };

  function stop() {
    if (up) {
      try { execFileSync(bin('pg_ctl'), ['-D', dataDir, '-m', 'immediate', 'stop'], { stdio: 'pipe' }); } catch { /* best effort */ }
    }
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(sockDir, { recursive: true, force: true });
  }

  try {
    execFileSync(bin('initdb'), ['-D', dataDir, '--auth=trust', '--no-locale', '-E', 'UTF8', '-U', 'postgres'], { stdio: 'pipe' });
    execFileSync(bin('pg_ctl'), ['-D', dataDir, '-o', `-c unix_socket_directories=${sockDir} -c listen_addresses='' -c port=${port} -c fsync=off`,
      '-w', '-l', join(dataDir, 'server.log'), 'start'], { stdio: 'pipe' });
    up = true;
    execFileSync(bin('createdb'), [...conn, 'capsuletest'], { stdio: 'pipe' });
    psql(STUBS);
    psql(readFileSync(join(ROOT, 'supabase-schema.sql'), 'utf8').replace(/^\s*create extension[^;]*;/gim, ''));
    psql(OUT_OF_BAND);
    for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql') && (!upTo || f < upTo)).sort()) applyMigration(file);
  } catch (e) {
    stop();
    throw e;
  }

  const literal = (v: unknown): string => {
    if (v === null || v === undefined) return 'null';
    const text = Array.isArray(v)
      ? `{${v.map((x) => `"${String(x).replace(/(["\\])/g, '\\$1')}"`).join(',')}}`
      : String(v);
    return `'${text.replace(/'/g, "''")}'`;
  };
  const returnsSet = new Map<string, boolean>();

  /** supabase.rpc() as service_role: 8 s statement timeout, at most 1,000 rows from a set-returning function. */
  async function rpc(name: string, params: Record<string, unknown> = {}): Promise<{ data: any; error: { message: string } | null }> {
    try {
      if (!returnsSet.has(name)) {
        returnsSet.set(name, (await psqlAsync(`select proretset from pg_proc where proname = '${name}' and pronamespace = 'public'::regnamespace;`)) === 't');
      }
      const call = `public.${name}(${Object.entries(params).map(([k, v]) => `${k} => ${literal(v)}`).join(', ')})`;
      const sql = returnsSet.get(name)
        ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (select * from ${call} limit 1000) t;`
        : `select to_jsonb(v) from (select ${call} as v) s;`;
      const out = await psqlAsync(`${session('service_role', null)}set statement_timeout = '8s';\n${sql}`);
      return { data: out === '' ? null : JSON.parse(out), error: null };
    } catch (e: any) {
      return { data: null, error: { message: e.message } };
    }
  }

  return {
    psql,
    psqlAsync,
    as: (uid: string, sql: string) => psql(session('authenticated', uid) + sql),
    asService: (sql: string) => psql(session('service_role', null) + sql),
    applyMigration,
    rpc,
    stop,
  };
}

const CRON_SECRET = 'test-secret';
export const cronRequest = () =>
  new Request('http://local/', { method: 'POST', headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: '{}' });

/**
 * Loads the real index.ts and returns its handler. Each call is a fresh isolate.
 * Requests are answered when the work is done.
 * A JWT is the user id itself. Stub globalThis.fetch for Expo.
 */
export function loadEdgeFunction(name: string, client: Client): Promise<Loaded> {
  // One at a time: a function finds Deno and createClient on globalThis while it loads.
  const loaded = loading.then(() => load(name, client));
  loading = loaded.catch(() => {});
  return loaded;
}
type Client = { rpc: LocalDb['rpc']; from?: (table: string) => unknown };
type Loaded = { handler: (req: Request) => Promise<Response>; unload: () => void };
let loading: Promise<unknown> = Promise.resolve();

async function load(name: string, client: Client): Promise<Loaded> {
  const dir = mkdtempSync(join(tmpdir(), 'capsule-fn-'));
  cpSync(join(FUNCTIONS_DIR, '_shared'), join(dir, '_shared'), { recursive: true });
  cpSync(join(FUNCTIONS_DIR, name), join(dir, name), { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"type":"commonjs"}');
  const entry = join(dir, name, 'index.ts');
  writeFileSync(entry, readFileSync(entry, 'utf8')
    .replace(/^import \{ createClient \} from 'https:[^']*';/m, 'const createClient = (globalThis as any).__createClient;'));
  let handler: ((req: Request) => Promise<Response>) | undefined;
  const g = globalThis as any;
  g.__createClient = () => ({
    ...client,
    auth: { getUser: async (jwt?: string) => ({ data: { user: jwt ? { id: jwt } : null }, error: null }) },
  });
  g.Deno = {
    env: { get: (k: string) => (k === 'CRON_SECRET' ? CRON_SECRET : `test-${k}`) },
    serve: (h: typeof handler) => { handler = h; },
  };
  await import(entry);
  if (!handler) throw new Error(`${name} never called Deno.serve`);
  return { handler, unload: () => rmSync(dir, { recursive: true, force: true }) };
}
