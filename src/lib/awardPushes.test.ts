// Run with: npx tsx src/lib/awardPushes.test.ts
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { cronRequest, loadEdgeFunction, startPostgres, type LocalDb } from '../../test/localPostgres';

// ---- fake Expo ----
type Run = { dead: boolean; dieAfter?: number; sent: number };
const runs = new AsyncLocalStorage<Run>();
const never = () => new Promise<never>(() => {});
let got: { to: string; title: string; body: string; data: any }[] = [];
let onDead: () => void = () => {};
(globalThis as any).fetch = async (_url: string, init: { body: string }) => {
  const run = runs.getStore()!;
  if (run.dead) return never();
  const batch = JSON.parse(init.body);
  got.push(...batch);
  if (++run.sent === run.dieAfter) { run.dead = true; onDead(); return never(); }
  return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'x' })) }));
};

const quiet: string[] = [];
console.error = (...a: unknown[]) => { quiet.push(a.join(' ')); };

let db: LocalDb;

async function start(run: Run = { dead: false, sent: 0 }) {
  const rpc: LocalDb['rpc'] = async (name, args) => {
    if (run.dead) return never();
    const res = await db.rpc(name, args);
    if (res.error) console.error(name, res.error.message);
    return run.dead ? never() : res;
  };
  const { handler, unload } = await loadEdgeFunction('send-superlative-pushes', { rpc });
  const done = runs.run(run, () => handler(cronRequest())).then(async (res) => {
    unload();
    assert.equal(res.status, 200);
    return (await res.json()) as { claimed: number; pushed: number };
  });
  return { done };
}
const tick = async () => (await start()).done;

const uuid = (s: string) => `md5('${s}')::uuid`;
const one = (sql: string) => Number(db.psql(sql));
const token = (tag: string, m: number) => `ExponentPushToken[${tag}-${m}]`;

/** An unlocked capsule with `n` joined members (1 is the owner) and one invitee (0). */
function capsule(tag: string, n: number, extra: { closes?: string; unlocked?: string } = {}) {
  db.psql(`
    set session_replication_role = replica;
    insert into public.users (id, display_name, push_token)
      select md5('${tag}-' || m)::uuid, 'u', 'ExponentPushToken[${tag}-' || m || ']' from generate_series(0, ${n}) m;
    insert into public.capsules (id, owner_id, title, unlock_at, status, unlock_mode, unlocked_at, superlative_voting_closes_at)
      values (${uuid(tag)}, ${uuid(tag + '-1')}, '${tag} title', now() - interval '1 day', 'unlocked', 'time',
        ${extra.unlocked ?? `now() - interval '23 hours'`}, ${extra.closes ?? `now() + interval '1 hour'`});
    insert into public.capsule_members (capsule_id, user_id, role, joined_at)
      select ${uuid(tag)}, md5('${tag}-' || m)::uuid, 'contributor', case when m > 0 then now() end from generate_series(0, ${n}) m;
  `);
}
const wipe = () => { db.psql('truncate public.capsules, public.users cascade;'); got = []; };
/** `n` unpushed rows spread over the capsule's members. */
const waiting = (tag: string, members: number, type: string, n: number, sentAt: string) => db.psql(`
  set session_replication_role = replica; -- no foreign key checks, for speed
  insert into public.notifications (user_id, capsule_id, type, sent_at)
  select md5('${tag}-' || (1 + i % ${members}))::uuid, ${uuid(tag)}, '${type}', ${sentAt} from generate_series(1, ${n}) i;`);
const suggest = (tag: string, label: string, n = 1, status = 'pending') => `
  insert into public.superlative_categories (capsule_id, suggested_by, label, target_type, status)
  select ${uuid(tag)}, ${uuid(tag + '-1')}, '${label} ' || i, 'person', '${status}' from generate_series(1, ${n}) i;`;
const unpushed = () => one(`select count(*) from public.notifications where pushed_at is null and type like 'superlative%';`);

async function main() {
  db = await startPostgres({ port: 55474 });
  try {
    // One member pastes 2,000 suggestions into a 10-person capsule: ten alerts each, nothing refused.
    capsule('flood', 10);
    let t0 = Date.now();
    db.psql(suggest('flood', 'spam', 2000));
    const insertMs = Date.now() - t0;
    assert.equal(one(`select count(*) from public.superlative_categories;`), 2000, 'every suggestion is still saved');
    assert.equal(one(`select count(*) from public.notifications;`), 90, '9 other members x 10');
    assert.ok(insertMs < 5000, `the trigger stays cheap (${insertMs} ms)`);
    // The owner deletes and re-inserts: still the same hour.
    db.psql(`delete from public.superlative_categories;`);
    db.psql(suggest('flood', 'again', 20));
    assert.equal(one(`select count(*) from public.notifications;`), 90);
    // An hour later new suggestions alert again.
    db.psql(`update public.notifications set sent_at = sent_at - interval '61 minutes';`);
    db.psql(suggest('flood', 'later', 1));
    assert.equal(one(`select count(*) from public.notifications;`), 99);

    // A backlog of 18,000 older suggestions does not hold up another capsule's results.
    wipe();
    capsule('flood', 10);
    capsule('other', 3);
    waiting('flood', 10, 'superlative_suggested', 18000, `now() - interval '1 hour'`);
    waiting('other', 3, 'superlative_won', 3, 'now()');
    waiting('other', 3, 'superlative_closing_soon', 3, 'now()');
    let dead = new Promise<void>((r) => { onDead = r; });
    await start({ dead: false, sent: 0, dieAfter: 5 });
    await dead;
    const first = got.slice(0, 100);
    assert.deepEqual(first.slice(0, 6).map((m) => m.data.type),
      [...Array(3).fill('superlative_closing_soon'), ...Array(3).fill('superlative_won')], 'closing soon, then won, then the rest');
    assert.equal(got.length, 500);
    assert.equal(18006 - unpushed(), 500, 'a killed run loses at most the batch it claimed');

    // 3,000 waiting rows are all delivered by one run.
    wipe();
    capsule('many', 10);
    waiting('many', 10, 'superlative_suggested', 3000, 'now()');
    let res = await tick();
    assert.deepEqual(res, { claimed: 3000, pushed: 3000 });
    assert.equal(got.length, 3000);
    assert.equal(unpushed(), 0);

    // Two runs at the same moment send nothing twice.
    wipe();
    capsule('p', 1200);
    waiting('p', 1200, 'superlative_won', 1200, 'now()');
    const [a, b] = await Promise.all([start(), start()]);
    const counts = await Promise.all([a.done, b.done]);
    assert.equal(counts[0].claimed + counts[1].claimed, 1200);
    assert.equal(new Set(got.map((m) => m.to)).size, 1200);
    assert.equal(got.length, 1200);

    // Voting already closed: stamped, not sent. No token: the same. Copy unchanged.
    wipe();
    capsule('shut', 2, { closes: `now() - interval '1 minute'` });
    capsule('open', 2);
    db.psql(`update public.users set push_token = null where id = ${uuid('open-2')};`);
    waiting('shut', 2, 'superlative_closing_soon', 2, 'now()');
    waiting('open', 2, 'superlative_closing_soon', 2, 'now()');
    res = await tick();
    assert.deepEqual(res, { claimed: 4, pushed: 1 });
    assert.equal(unpushed(), 0);
    assert.deepEqual(got, [{
      to: token('open', 1), title: '⏰ 2 hours left to vote', body: 'Voting on "open title" closes in 2 hours.',
      data: { capsuleId: db.psql(`select ${uuid('open')};`), type: 'superlative_closing_soon' }, sound: 'default',
    } as any]);

    // Closing soon only where there is something to vote on and more than 2 hours to do it in.
    wipe();
    const closes = `now() + interval '1 hour'`;
    capsule('live', 2);
    capsule('nothing', 2); // only a pending suggestion
    capsule('short', 2, { unlocked: 'now()', closes });
    capsule('old', 2, { unlocked: 'null', closes });
    db.psql(`set session_replication_role = replica; ${suggest('live', 'a', 1, 'live')} ${suggest('nothing', 'b')}
      ${suggest('short', 'c', 1, 'live')} ${suggest('old', 'd', 1, 'live')}`);
    db.psql('select public.dispatch_superlative_closing_soon();');
    assert.equal(db.psql(`select string_agg(t, ',' order by t) from (select distinct split_part(c.title, ' ', 1) t
      from public.notifications n join public.capsules c on c.id = n.capsule_id) x;`), 'live,old');
    assert.equal(one(`select count(*) from public.capsules where superlative_closing_soon_sent_at is null;`), 0, 'skipped ones are stamped too');

    // The per-minute gate and the claim do not walk the other unpushed rows.
    wipe();
    capsule('r', 10);
    waiting('r', 10, 'reaction', 300000, 'now()');
    db.psql('analyze public.notifications;');
    const gate = `select 1 where exists (select 1 from public.notifications where pushed_at is null
      and type in ('superlative_suggested', 'superlative_closing_soon', 'superlative_won'))`;
    const claimOne = `select id from public.notifications where pushed_at is null and type = 'superlative_won' order by sent_at limit 500`;
    for (const sql of [gate, claimOne]) {
      assert.match(db.psql(`explain ${sql};`), /idx_notifications_award_unpushed/);
    }
    const ms = (sql: string) => Number(/Execution Time: ([\d.]+)/.exec(db.psql(`explain analyze ${sql};`))![1]);
    const after = [ms(gate), ms(`select public.claim_award_pushes()`)];
    waiting('r', 10, 'superlative_suggested', 50000, 'now()');
    db.psql('analyze public.notifications;');
    const busy = ms(`select public.claim_award_pushes()`);
    if (process.env.AWARD_TIMINGS) {
      db.psql('drop index public.idx_notifications_award_unpushed;');
      console.log({ insertMs, gateMs: after[0], idleClaimMs: after[1], claim50kMs: busy,
        withoutIndex: { gateMs: ms(gate), claim50kMs: ms(`select public.claim_award_pushes()`) } });
    }
    assert.ok(busy < 500, `claim with 50,000 waiting (${busy} ms)`);

    // Not callable from the app.
    for (const role of ['anon', 'authenticated']) {
      assert.equal(db.psql(`select has_function_privilege('${role}', 'public.claim_award_pushes(int)', 'execute');`), 'f');
    }
    assert.equal(db.psql(`select has_function_privilege('service_role', 'public.claim_award_pushes(int)', 'execute');`), 't');

    console.log('awardPushes: all assertions passed');
  } finally {
    db.stop();
  }
}
main().then(() => process.exit(0), (e) => { console.log(e); console.log(quiet.slice(0, 10)); process.exit(1); });
