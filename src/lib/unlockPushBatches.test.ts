// Run with: npx tsx src/lib/unlockPushBatches.test.ts
// Big run (prints a report): UNLOCK_SIM_CAPSULES=5000 npx tsx src/lib/unlockPushBatches.test.ts
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { cronRequest, loadEdgeFunction, startPostgres, type LocalDb } from '../../test/localPostgres';

const N = Number(process.env.UNLOCK_SIM_CAPSULES || 250);
const PER = 3; // joined members a capsule
const BIG = !!process.env.UNLOCK_SIM_CAPSULES;

// ---- fake Expo ----
type Run = { sent: number; dead: boolean; onRequest?: (n: number) => void; ms?: number; cpu?: number };
const runs = new AsyncLocalStorage<Run>();
const never = () => new Promise<never>(() => {});
let got = new Map<string, number>(); // token -> times Expo received it
let log: { at: number; n: number }[] = [];
let reply: (batch: any[]) => Response = ok;
function ok(batch: any[]) {
  return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'x' })) }));
}
(globalThis as any).fetch = async (_url: string, init: { body: string }) => {
  const run = runs.getStore()!;
  if (run.dead) return never();
  const batch = JSON.parse(init.body);
  log.push({ at: Date.now(), n: batch.length });
  for (const m of batch) got.set(m.to, (got.get(m.to) ?? 0) + 1);
  run.onRequest?.(++run.sent);
  await new Promise((r) => setTimeout(r, 100));
  return run.dead ? never() : reply(batch);
};
const reset = () => { got = new Map(); log = []; reply = ok; };

const quiet: string[] = [];
console.error = (...a: unknown[]) => { quiet.push(a.join(' ')); };

let db: LocalDb;
const claimed: string[] = []; // unlock batches as the function received them, for the CPU replay

/** One cron tick in a fresh isolate. A killed run never settles, like the real thing. */
async function start(fn = 'unlock-capsules', run: Run = { sent: 0, dead: false }) {
  const rpc: LocalDb['rpc'] = async (name, args) => {
    if (run.dead) return never();
    const res = await db.rpc(name, args);
    if (res.error) console.error(name, res.error.message);
    if (BIG && name === 'claim_unlock_pushes') claimed.push(JSON.stringify(res.data));
    return run.dead ? never() : res;
  };
  const { handler, unload } = await loadEdgeFunction(fn, { rpc });
  const t0 = Date.now();
  const cpu0 = process.cpuUsage();
  const done = runs.run(run, () => handler(cronRequest())).then(async (res) => {
    run.ms = Date.now() - t0;
    const cpu = process.cpuUsage(cpu0);
    run.cpu = (cpu.user + cpu.system) / 1000;
    unload();
    assert.equal(res.status, 200);
    return (await res.json()) as Record<string, number>;
  });
  return { run, done };
}
const tick = async (fn?: string) => (await start(fn)).done;

const uuid = (kind: string, expr: string) => `md5('${kind}' || (${expr}))::uuid`;
const token = (s: string) => `ExponentPushToken[${s}]`;

/** n capsules, each with `per` joined members and one invitee who never joined. */
function seed(tag: string, n: number, per: number, extra = `now() - interval '1 second'`, start = 'null') {
  db.psql(`
    set session_replication_role = replica;
    insert into public.users (id, display_name, push_token)
      select ${uuid(tag + 'u', `c || '-' || m`)}, 'u', 'ExponentPushToken[${tag}-' || c || '-' || m || ']'
        from generate_series(1, ${n}) c, generate_series(0, ${per}) m;
    insert into public.capsules (id, owner_id, title, unlock_at, status, unlock_mode, contribution_start_at)
      select ${uuid(tag, 'c')}, ${uuid(tag + 'u', `c || '-1'`)}, '${tag} ' || c, ${extra}, 'active', 'time', ${start}
        from generate_series(1, ${n}) c;
    insert into public.capsule_members (capsule_id, user_id, role, joined_at)
      select ${uuid(tag, 'c')}, ${uuid(tag + 'u', `c || '-' || m`)}, 'contributor', case when m > 0 then now() end
        from generate_series(1, ${n}) c, generate_series(0, ${per}) m;
    analyze;
  `);
}
const wipe = () => { db.psql('truncate public.capsules, public.users cascade;'); reset(); };
const one = (sql: string) => Number(db.psql(sql));
const rows = (type: string) => one(`select count(*) from public.notifications where type = '${type}';`);
const owed = () => one(`select count(*) from public.capsules where status = 'unlocked' and unlock_mode = 'time' and unlock_notified_at is null;`);
const leases = () => one('select count(*) from public.unlock_push_leases;');
const ageLeases = () => db.psql(`update public.unlock_push_leases set claimed_at = claimed_at - interval '6 minutes';`);
const invitees = () => [...got.keys()].filter((t) => t.endsWith('-0]')).length;
const twice = () => [...got.values()].filter((v) => v > 1).length;
const peak = () => Math.max(0, ...log.map((a) => log.filter((b) => b.at >= a.at && b.at < a.at + 1000).reduce((s, b) => s + b.n, 0)));

/** A whole minute of capsules: one run is killed partway while the next is already going. */
async function killedRun() {
  seed('k', N, PER);
  const requests = Math.ceil((N * PER) / 100);
  const startSecondAt = Math.max(2, Math.round(requests * 0.2));
  const killAt = Math.max(startSecondAt + 4, Math.round(requests * 0.4));
  let startSecond!: () => void;
  let killed!: () => void;
  const secondDue = new Promise<void>((r) => { startSecond = r; });
  const firstDead = new Promise<void>((r) => { killed = r; });
  const all: Run[] = [];
  const first: Run = { sent: 0, dead: false };
  first.onRequest = (n) => {
    if (n === startSecondAt) startSecond();
    if (n === killAt) { first.dead = true; killed(); }
  };
  const t0 = Date.now();
  all.push((await start('unlock-capsules', first)).run);
  await secondDue;
  const second = await start();
  all.push(second.run);
  await firstDead;
  await second.done;
  assert.ok(first.dead, 'the first run was killed with a batch unfinished');
  // Later minutes take whatever the second had no time for.
  while (one(`select count(*) from public.capsules c where c.status <> 'unlocked' or (unlock_notified_at is null
      and not exists (select 1 from public.unlock_push_leases l where l.capsule_id = c.id));`) > 0) {
    const next = await start(); all.push(next.run); await next.done;
  }
  const stranded = leases();
  assert.ok(stranded > 0, 'the killed batch is still on its lease');
  ageLeases(); // five minutes pass
  const last = await start(); all.push(last.run); await last.done;
  const wall = Date.now() - t0;

  const missed = N * PER - got.size;
  const dupes = twice();
  const report = {
    capsules: N, members: N * PER, pushesSent: log.reduce((s, r) => s + r.n, 0), peopleMissed: missed,
    peoplePushedTwice: dupes, inAppRows: rows('unlock'), capsulesInKilledBatch: stranded,
    runs: all.length, runWallMs: all.map((r) => r.ms ?? 'killed'), totalWallMs: wall,
    expoRequests: log.length, peakMessagesPerSecond: peak(), runCpuMsWithTestHarness: all.map((r) => Math.round(r.cpu ?? -1)),
  };
  assert.equal(missed, 0, 'every member got the push although a run died');
  assert.ok(dupes <= 502, `only the killed batch is repeated (${dupes})`);
  assert.ok([...got.values()].every((v) => v <= 2), 'nobody three times');
  assert.equal(invitees(), 0, 'an invitee who never joined gets nothing');
  assert.equal(rows('unlock'), N * PER, 'exactly one Alerts row each, also for the repeated batch');
  assert.equal(one(`select count(*) from (select 1 from public.notifications group by user_id, capsule_id having count(*) > 1) d;`), 0);
  assert.equal(owed() + leases(), 0, 'all stamped, no leases left, so the cron gate goes quiet');
  return report;
}

/** CPU of the function alone: same batches, database and Expo answered from memory. */
async function cpuReplay() {
  const batches = claimed.filter((b) => b !== '[]');
  const rpc: LocalDb['rpc'] = async (name) => {
    if (name === 'claim_unlock_pushes') return { data: JSON.parse(batches.shift() ?? '[]'), error: null };
    return { data: name === 'open_due_capsules' ? 0 : name.startsWith('claim_') ? [] : null, error: null };
  };
  reset();
  const { handler, unload } = await loadEdgeFunction('unlock-capsules', { rpc });
  const cpu0 = process.cpuUsage();
  const t0 = Date.now();
  const res = await runs.run({ sent: 0, dead: false }, () => handler(cronRequest()));
  const cpu = process.cpuUsage(cpu0);
  unload();
  return { messages: (await res.json() as any).notified, wallMs: Date.now() - t0, cpuMs: Math.round((cpu.user + cpu.system) / 1000) };
}

async function main() {
  db = await startPostgres({ port: 55470 });
  try {
    const report = await killedRun();
    if (BIG) console.log('simulation:', JSON.stringify(report), '\nfunction only, one run:', JSON.stringify(await cpuReplay()));

    // Two ticks at the same moment share the work and nobody hears twice.
    wipe();
    seed('p', 300, PER);
    const [a, b] = await Promise.all([start(), start()]);
    await Promise.all([a.done, b.done]);
    assert.equal(got.size, 900);
    assert.equal(twice(), 0);
    assert.equal(rows('unlock'), 900);

    // More than PostgREST's 1,000 rows due in one minute.
    wipe();
    seed('m', 1100, 1);
    let res = await tick();
    assert.equal(res.unlocked, 1100);
    assert.equal(got.size, 1100, 'every one of 1,100 capsules was pushed');
    assert.equal(owed(), 0);

    // Expo refuses one capsule's request: that one waits, the other is done.
    wipe();
    seed('big', 1, 100, `now() - interval '1 hour'`);
    db.psql(`update public.users u set subscription_tier = 'pro';`);
    seed('small', 1, 2);
    reply = (batch) => (batch[0].to.includes('[big-') ? new Response('{}', { status: 503 }) : ok(batch));
    await tick();
    assert.equal(leases(), 1);
    assert.equal(owed(), 1, 'the refused capsule is still owed');
    await tick();
    assert.equal(got.get(token('big-1-1')), 3, 'one run, three attempts: not tried again within 5 minutes');
    reply = () => { throw Object.assign(new Error('slow'), { name: 'TimeoutError' }); };
    for (let attempt = 2; attempt <= 3; attempt++) { ageLeases(); await tick(); }
    assert.equal(got.get(token('big-1-1')), 5, 'two more tries');
    ageLeases();
    await tick();
    assert.equal(got.get(token('big-1-1')), 5, 'given up after the third');
    assert.equal(owed() + leases(), 0, 'and the cron gate goes quiet');
    assert.equal(got.get(token('small-1-1')), 1);
    assert.equal(rows('unlock'), 102, 'the Alerts row is there even when the push never was');

    // A second run that looked before the first one's claim was committed: the
    // row lock is free again by then, so only the lease stops it.
    wipe();
    seed('r', 1, PER, `now() - interval '1 second'`);
    db.psql(`update public.capsules set status = 'unlocked';`);
    const holder = db.psqlAsync(`begin; insert into public.unlock_push_leases select id, now() from public.capsules; select pg_sleep(1.5); commit;`);
    while (one(`select count(*) from pg_stat_activity where query like '%pg_sleep(1.5)%' and wait_event = 'PgSleep';`) === 0) await new Promise((r) => setTimeout(r, 20));
    const t0 = Date.now();
    const raced = await db.rpc('claim_unlock_pushes');
    assert.ok(Date.now() - t0 > 500, 'it got as far as the lease and waited there');
    assert.deepEqual(raced.data, []);
    assert.equal(rows('unlock'), 0);
    await holder;

    // Created 30 minutes before opening: one reminder, not the 1-day and the 1-hour.
    wipe();
    seed('soon', 1, PER, `now() + interval '30 minutes'`);
    res = await tick();
    assert.equal(res.reminded, 3);
    assert.equal(got.size, 3);
    assert.equal(twice(), 0);
    assert.equal(invitees(), 0);
    assert.equal((await tick()).reminded, 0);
    db.psql(`update public.capsules set unlock_at = now() + interval '9 minutes';`);
    assert.equal((await tick()).reminded, 3, 'the 10-minute one still comes');
    assert.equal(rows('unlock_reminder'), 6);
    assert.equal((await tick()).reminded, 0);

    // Photos open: joined members once, in batches, even with two ticks at once.
    wipe();
    seed('s', 250, PER, `now() + interval '3 days'`, `now() - interval '1 second'`);
    const [c, d] = await Promise.all([start('dispatch-capsule-start'), start('dispatch-capsule-start')]);
    const counts = await Promise.all([c.done, d.done]);
    assert.equal(counts[0].claimed + counts[1].claimed, 250);
    assert.equal(got.size, 750);
    assert.equal(twice(), 0);
    assert.equal(invitees(), 0);
    assert.equal(rows('capsule_started'), 750);
    assert.equal((await tick('dispatch-capsule-start')).claimed, 0);

    // A dead token is forgotten only while it is still that user's token.
    const uid = db.psql('select id from public.users where push_token is not null limit 1;');
    const mine = db.psql(`select push_token from public.users where id = '${uid}';`);
    await db.rpc('clear_push_tokens', { p_user_ids: [uid], p_tokens: ['ExponentPushToken[older]'] });
    assert.equal(db.psql(`select push_token from public.users where id = '${uid}';`), mine);
    await db.rpc('clear_push_tokens', { p_user_ids: [uid], p_tokens: [mine] });
    assert.equal(db.psql(`select push_token is null from public.users where id = '${uid}';`), 't');

    // None of it can be called from the app, and the payload helper (tokens!) by nobody.
    const fns = ['clear_push_tokens', 'open_due_capsules', '_capsule_push_payload', 'claim_unlock_pushes', 'finish_unlock_pushes',
      'claim_unlock_reminders', 'claim_capsule_starts'];
    const can = (role: string) => db.psql(`select coalesce(string_agg(proname, ',' order by proname), '') from pg_proc
      where pronamespace = 'public'::regnamespace and proname in (${fns.map((f) => `'${f}'`)}) and has_function_privilege('${role}', oid, 'execute');`);
    assert.equal(can('anon'), '');
    assert.equal(can('authenticated'), '');
    assert.equal(can('service_role').split(',').length, 6);
    assert.ok(!can('service_role').includes('_capsule_push_payload'));
    assert.throws(() => db.as(uid, 'select * from public.unlock_push_leases;'), /permission denied/);

    console.log('unlockPushBatches: all assertions passed');
  } finally {
    db.stop();
  }
}
main().then(() => process.exit(0), (e) => { console.log(e); console.log(quiet.slice(0, 10)); process.exit(1); });
