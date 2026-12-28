// Run with: npx tsx src/lib/nudgeClaims.test.ts
// Upload nudges and "new photos" pushes: claimed in small batches, sent to the
// right people once, and a killed run loses only the batch it was sending.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { cronRequest, loadEdgeFunction, startPostgres, type LocalDb } from '../../test/localPostgres';

// ---- fake Expo ----
type Message = { to: string; title: string; body: string; data: { capsuleId: string } };
type Run = { sent: number; dead: boolean; dieAt?: number };
const runs = new AsyncLocalStorage<Run>();
const never = () => new Promise<never>(() => {});
let got: Message[] = [];
let died: () => void = () => {};
(globalThis as any).fetch = async (_url: string, init: { body: string }) => {
  const run = runs.getStore()!;
  if (++run.sent === run.dieAt) { run.dead = true; died(); }
  if (run.dead) return never(); // never reached Expo
  const batch: Message[] = JSON.parse(init.body);
  got.push(...batch);
  return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'x' })) }));
};

const quiet: string[] = [];
console.error = (...a: unknown[]) => { quiet.push(a.join(' ')); };

let db: LocalDb;

/** One cron tick in a fresh isolate. A killed run never settles, like the real thing. */
async function start(fn: string, run: Run = { sent: 0, dead: false }) {
  const rpc: LocalDb['rpc'] = async (name, args) => {
    if (run.dead) return never();
    const res = await db.rpc(name, args);
    if (res.error) console.error(name, res.error.message);
    return run.dead ? never() : res;
  };
  const { handler, unload } = await loadEdgeFunction(fn, { rpc });
  const done = runs.run(run, () => handler(cronRequest())).then(async (res) => {
    unload();
    assert.equal(res.status, 200);
    return (await res.json()) as Record<string, number>;
  });
  return { done };
}
const tick = async (fn: string) => (await start(fn)).done;
const NUDGES = 'contribution-nudges';
const ACTIVITY = 'dispatch-contribution-activity';

const id = (s: string) => db.psql(`select md5('${s}')::uuid;`);
const token = (s: string) => `ExponentPushToken[${s}]`;
const one = (sql: string) => Number(db.psql(sql));
const rows = (type: string) => one(`select count(*) from public.notifications where type = '${type}';`);
const pending = () => one('select count(*) from public.contribution_activity_pending;');
const wipe = () => { db.psql('truncate public.capsules, public.users cascade; truncate net.calls;'); got = []; };
/** Plain seeding: no triggers. */
const seed = (sql: string) => db.psql(`set session_replication_role = replica; ${sql}`);
const user = (name: string) => seed(`insert into public.users (id, display_name, push_token)
  values (md5('${name}')::uuid, '${name}', '${token(name)}');`);
function capsule(name: string, deadline: string, members: string[], start = 'null') {
  seed(`insert into public.capsules (id, owner_id, title, unlock_at, status, unlock_mode, contribution_start_at)
    values (md5('${name}')::uuid, md5('${members[0]}')::uuid, '${name}', now() + interval '${deadline}', 'active', 'time', ${start});`);
  for (const m of members) seed(`insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    values (md5('${name}')::uuid, md5('${m}')::uuid, 'contributor', now());`);
}
const media = (cap: string, who: string, n: number) => seed(`insert into public.media (capsule_id, uploader_id, storage_key, media_type, size_bytes)
  select md5('${cap}')::uuid, md5('${who}')::uuid, 'k' || g, 'photo', 1 from generate_series(1, ${n}) g;`);
const stage = (cap: string, who: string, photos: number, videos: number, age = '3 minutes') => seed(
  `insert into public.contribution_activity_pending (capsule_id, uploader_id, photo_count, video_count, last_upload_at)
   values (md5('${cap}')::uuid, md5('${who}')::uuid, ${photos}, ${videos}, now() - interval '${age}');`);
const stamps = (cap: string, who: string) => db.psql(`select concat_ws(',',
    case when contribution_nudge_7d_sent_at is not null then '7d' end,
    case when contribution_nudge_3d_sent_at is not null then '3d' end,
    case when contribution_nudge_1d_sent_at is not null then '1d' end)
  from public.capsule_members where capsule_id = md5('${cap}')::uuid and user_id = md5('${who}')::uuid;`);
const pushTo = (name: string) => got.filter((m) => m.to === token(name));
/** Runs the cron job's own SQL; true when it would have called the function. */
function gate() {
  const before = one('select count(*) from net.calls;');
  db.psql(db.psql(`select command from cron.job where jobname = 'contribution-nudges';`));
  return one('select count(*) from net.calls;') > before;
}

/** n capsules, each with an uploader, one member (token `<tag>-n`) and one invitee. */
function bulk(tag: string, n: number, staged: boolean) {
  const u = (kind: string) => `md5('${tag}${kind}' || g)::uuid`;
  seed(`
    insert into public.users (id, display_name, push_token)
      select ${u('o')}, 'Up', null from generate_series(1, ${n}) g
      union all select ${u('m')}, 'm', 'ExponentPushToken[${tag}-' || g || ']' from generate_series(1, ${n}) g
      union all select ${u('i')}, 'i', 'ExponentPushToken[invitee' || g || ']' from generate_series(1, ${n}) g;
    insert into public.capsules (id, owner_id, title, unlock_at, status, unlock_mode)
      select ${u('c')}, ${u('o')}, 'T', now() + interval '2 days', 'active', 'time' from generate_series(1, ${n}) g;
    insert into public.capsule_members (capsule_id, user_id, role, joined_at)
      select ${u('c')}, ${u('m')}, 'contributor', now() from generate_series(1, ${n}) g
      union all select ${u('c')}, ${u('i')}, 'contributor', null from generate_series(1, ${n}) g;
    ${staged ? `insert into public.contribution_activity_pending (capsule_id, uploader_id, photo_count, last_upload_at)
      select ${u('c')}, ${u('o')}, 1, now() - interval '3 minutes' from generate_series(1, ${n}) g;` : ''}
    analyze;
  `);
}
const distinct = () => new Set(got.map((m) => m.to)).size;

/** Kills a run as it makes its `dieAt`th Expo request, then lets the next minute run. */
async function killed(fn: string, dieAt: number) {
  const run: Run = { sent: 0, dead: false, dieAt };
  const dead = new Promise<void>((r) => { died = r; });
  await start(fn, run);
  await dead;
  await tick(fn);
}

async function main() {
  for (const name of ['Ann', 'Bea', 'Cal', 'Dee', 'Eve']) user(name);

  // ── New photos ──
  capsule('Party', '9 days', ['Ann', 'Bea', 'Cal', 'Dee']);
  seed(`update public.capsule_members set joined_at = null where user_id = md5('Dee')::uuid;
    insert into public.blocked_users (blocker_id, blocked_id) values (md5('Cal')::uuid, md5('Ann')::uuid);`);
  capsule('Solo', '9 days', ['Eve']);
  stage('Solo', 'Eve', 1, 0, '10 minutes');
  stage('Party', 'Ann', 5, 2);
  // Still uploading: the two-minute pause has not passed.
  stage('Party', 'Bea', 1, 0, '30 seconds');
  // A row nobody hears about still counts, or the loop would stop in front of the rest.
  let res = await db.rpc('claim_contribution_activity', { p_limit: 1 });
  assert.deepEqual(res.data.map((a: any) => [a.title, a.members]), [['Solo', []]]);
  assert.deepEqual(await tick(ACTIVITY), { claimed: 1, notified: 1 });
  // Bea only: not Ann (uploader), Cal (blocked Ann) or Dee (never joined).
  assert.deepEqual(got.map((m) => [m.to, m.title, m.body]),
    [[token('Bea'), '📸 New photos and videos', 'Ann added 3 photos and 2 videos to "Party"']]);
  assert.equal(db.psql(`select string_agg(concat_ws(' ', u.display_name, a.display_name, n.count, (n.pushed_at is not null)), ';')
    from public.notifications n join public.users u on u.id = n.user_id join public.users a on a.id = n.actor_id;`), 'Bea Ann 5 t');
  assert.equal(pending(), 1);

  // A busy evening: more pending rows than PostgREST returns in one go.
  wipe();
  bulk('a', 1200, true);
  assert.deepEqual(await tick(ACTIVITY), { claimed: 1200, notified: 1200 });
  assert.equal(distinct(), 1200);
  assert.equal(got.length, 1200);
  assert.equal(rows('contribution_activity'), 1200);
  assert.equal(pending(), 0);

  // Killed while sending the second batch: only that batch is lost.
  wipe();
  bulk('k', 350, true);
  await killed(ACTIVITY, 2);
  assert.equal(got.length, 250);
  assert.equal(distinct(), 250, 'nobody twice');
  assert.equal(pending(), 0, 'the next run did the rest');
  assert.equal(rows('contribution_activity'), 350, 'the Alerts rows are there for everyone');

  // ── Upload nudges ──
  wipe();
  for (const name of ['Ann', 'Bea', 'Cal', 'Dee', 'Eve', 'Fay']) user(name);
  capsule('Trip', '20 hours', ['Cal', 'Ann', 'Bea', 'Dee', 'Eve', 'Fay']);
  media('Trip', 'Ann', 3);
  media('Trip', 'Bea', 1);
  seed(`
    update public.capsule_members set joined_at = null where user_id = md5('Eve')::uuid;
    update public.capsule_members set role = 'viewer' where user_id = md5('Fay')::uuid;
    insert into public.blocked_users (blocker_id, blocked_id) values (md5('Dee')::uuid, md5('Ann')::uuid);`);
  capsule('Empty', '5 days', ['Eve']);
  // Uploads open tomorrow: nothing to nag about yet.
  capsule('Later', '2 days', ['Fay'], `now() + interval '1 day'`);
  assert.ok(gate());
  // Cal and Dee on Trip, Eve on Empty. Not the uploaders, the invitee or the viewer.
  assert.deepEqual(await tick(NUDGES), { reminded: 3 });
  assert.equal(got.length, 3);
  assert.equal(pushTo('Cal')[0].title, "⏰ Don't be left out");
  assert.equal(pushTo('Cal')[0].body, 'Ann added 3 photos to "Trip" — you haven\'t added any yet. Locks tomorrow.');
  // Dee blocked the top contributor: the next one is named.
  assert.equal(pushTo('Dee')[0].body, 'Bea added 1 photo to "Trip" — you haven\'t added any yet. Locks tomorrow.');
  assert.equal(pushTo('Eve')[0].title, '⏰ Add your photos');
  assert.equal(pushTo('Eve')[0].body, 'Nobody\'s added photos to "Empty" yet — don\'t be the one holding it up! Locks in 5 days.');
  assert.equal(db.psql(`select string_agg(concat_ws(' ', u.display_name, a.display_name, n.count), ';' order by u.display_name)
    from public.notifications n join public.users u on u.id = n.user_id left join public.users a on a.id = n.actor_id;`),
    'Cal Ann 3;Dee Bea 1;Eve');
  // Due for all three tiers at once: one nudge, all three stamped.
  assert.equal(stamps('Trip', 'Cal'), '7d,3d,1d');
  assert.equal(stamps('Empty', 'Eve'), '7d');
  // Eve is waiting for the 3-day tier and Fay for the start date: the cron stays quiet.
  assert.ok(!gate());
  assert.deepEqual(await tick(NUDGES), { reminded: 0 });
  // The still-deployed function's claim holds back before the start date too.
  for (const p_tier of ['7d', '3d', '1d']) assert.deepEqual((await db.rpc('claim_contribution_nudge_tier', { p_tier })).data, []);
  assert.equal(stamps('Later', 'Fay'), '');
  // Three days out, Eve is due again.
  db.psql(`update public.capsules set unlock_at = now() + interval '3 days' - interval '1 minute' where title = 'Empty';`);
  assert.ok(gate());
  assert.deepEqual(await tick(NUDGES), { reminded: 1 });
  // Uploads open: Fay (owner of the capsule, listed as contributor) is nudged.
  db.psql(`update public.capsules set contribution_start_at = now() - interval '1 second' where title = 'Later';`);
  assert.ok(gate());
  assert.deepEqual(await tick(NUDGES), { reminded: 1 });
  assert.ok(!gate());

  // Two ticks at once share the work and nobody is nudged twice.
  wipe();
  bulk('p', 1200, false);
  const [a, b] = await Promise.all([start(NUDGES), start(NUDGES)]);
  const [ra, rb] = await Promise.all([a.done, b.done]);
  assert.equal(ra.reminded + rb.reminded, 1200);
  assert.equal(got.length, 1200);
  assert.equal(distinct(), 1200);
  assert.equal(rows('contribution_nudge'), 1200);

  // Killed in the middle of the second batch of 500.
  wipe();
  bulk('n', 1200, false);
  await killed(NUDGES, 7);
  assert.equal(distinct(), got.length, 'nobody twice');
  assert.ok(got.length >= 700 && got.length < 1200, `at most the batch in flight is lost (${1200 - got.length})`);
  assert.equal(rows('contribution_nudge'), 1200);
  assert.ok(!gate(), 'nothing left over');

  // None of it can be called from the app.
  const fns = `('claim_contribution_nudge_tier', 'claim_contribution_nudges', 'claim_contribution_activity')`;
  const can = (role: string) => one(`select count(*) from pg_proc
    where pronamespace = 'public'::regnamespace and proname in ${fns} and has_function_privilege('${role}', oid, 'execute');`);
  assert.equal(can('anon'), 0);
  assert.equal(can('authenticated'), 0);
  assert.equal(can('service_role'), 3);
  assert.deepEqual(quiet, []);

  console.log('nudgeClaims: all assertions passed');
}

(async () => {
  db = await startPostgres({ port: 55473 });
  try {
    await main();
  } finally {
    db.stop();
  }
})().then(() => process.exit(0), (e) => { console.log(e); console.log(quiet.slice(0, 10)); process.exit(1); });
