// Run with: npx tsx src/lib/groupReminders.test.ts
import assert from 'node:assert/strict';
import { cronRequest, loadEdgeFunction, startPostgres, type LocalDb } from '../../test/localPostgres';

let got: any[] = [];
(globalThis as any).fetch = async (_url: string, init: { body: string }) => {
  const batch = JSON.parse(init.body);
  got.push(...batch);
  return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'x' })) }));
};

const quiet: string[] = [];
console.error = (...a: unknown[]) => { quiet.push(a.join(' ')); };
console.log = ((log) => (...a: unknown[]) => { if (!String(a[0]).startsWith('create-group-capsules:')) log(...a); })(console.log);

let db: LocalDb;

async function tick() {
  // The due-group read is the function's one direct table read.
  const from = () => {
    const chain: any = new Proxy({}, {
      get: (_t, key) => key === 'then'
        ? (ok: any) => ok({ data: JSON.parse(db.psql(`select coalesce(jsonb_agg(jsonb_build_object('id', id)), '[]') from public.groups
            where recurrence_interval <> 'manual' and recurrence_paused_at is null and next_capsule_at <= now();`)), error: null })
        : () => chain,
    });
    return chain;
  };
  const rpc: LocalDb['rpc'] = async (name, args) => {
    const res = await db.rpc(name, args);
    if (res.error) console.error(name, res.error.message);
    return res;
  };
  const { handler, unload } = await loadEdgeFunction('create-group-capsules', { rpc, from });
  const res = await handler(cronRequest());
  unload();
  assert.equal(res.status, 200);
  return (await res.json()) as { processed: number; reminded: number };
}

const one = (sql: string) => Number(db.psql(sql));

/**
 * `n` weekly groups opening in 12 hours with a 24-hour reminder, `per` members
 * each, and (unless collecting is false) a scheduled capsule taking photos.
 */
function seed(tag: string, n: number, per: number, o: { collecting?: boolean; opens?: string; paused?: boolean } = {}) {
  const opens = o.opens ?? `now() + interval '12 hours'`;
  const id = (k: string, e: string) => `md5('${tag}${k}' || (${e}))::uuid`;
  db.psql(`
    set session_replication_role = replica;
    insert into public.users (id, display_name, push_token)
      select ${id('u', `g || '-' || m`)}, 'u', 'ExponentPushToken[${tag}-' || g || '-' || m || ']'
        from generate_series(1, ${n}) g, generate_series(1, ${per}) m;
    insert into public.groups (id, name, created_by, recurrence_interval, unlock_duration_hours, next_capsule_at,
        anchor_weekday, anchor_hour, anchor_minute, reminder_lead_hours, recurrence_paused_at)
      select ${id('g', 'g')}, '${tag} name ' || g, ${id('u', `g || '-1'`)}, 'weekly', 24, ${opens}, 1, 12, 0, 24, ${o.paused ? 'now()' : 'null'}
        from generate_series(1, ${n}) g;
    insert into public.group_members (group_id, user_id)
      select ${id('g', 'g')}, ${id('u', `g || '-' || m`)} from generate_series(1, ${n}) g, generate_series(1, ${per}) m;
    ${o.collecting === false ? '' : `
    insert into public.capsules (id, owner_id, title, status, unlock_at, unlock_mode, group_id, from_schedule)
      select ${id('c', 'g')}, ${id('u', `g || '-1'`)}, 'c', 'active', ${opens}, 'time', ${id('g', 'g')}, true
        from generate_series(1, ${n}) g;`}
    analyze;
  `);
}
const wipe = () => { db.psql('truncate public.groups, public.capsules, public.users cascade;'); got = []; };
const stamped = () => one('select count(*) from public.groups where next_reminder_sent_at is not null;');
const alerts = () => one(`select count(*) from public.notifications where type = 'group_capsule_upcoming';`);

/** Runs the cron job's own command; true if it called the function. */
function fires() {
  db.psql('truncate net.calls;');
  db.psql(db.psql(`select command from cron.job where jobname = 'create-group-capsules';`));
  return one(`select count(*) from net.calls where url like '%/create-group-capsules';`) === 1;
}

async function main() {
  db = await startPostgres({ port: 55475 });
  try {
    assert.equal(fires(), false, 'nothing to do, nothing called');

    // A reminder 12 hours ahead, with no group's date due, now wakes the function.
    seed('a', 1, 3);
    assert.equal(fires(), true);
    let res = await tick();
    assert.equal(res.processed, 0);
    assert.equal(res.reminded, 3);
    assert.deepEqual(got[0], {
      to: got[0].to, title: '⏳ Group capsule opening soon', body: 'a name 1 opens soon. Add your photos before it does.',
      data: { groupId: db.psql('select id from public.groups;') }, sound: 'default',
    });
    assert.ok(!got.some((m) => m.title.includes('name')), 'a name a user wrote never goes in the title');
    assert.equal(alerts(), 3);
    assert.equal(stamped(), 1);
    assert.equal(fires(), false, 'sent once');
    assert.equal((await tick()).reminded, 0);

    // Paused, too early, or lapsed with nothing collecting: silent and not called.
    wipe();
    seed('paused', 1, 2, { paused: true });
    seed('early', 1, 2, { opens: `now() + interval '30 hours'` });
    seed('lapsed', 1, 2, { collecting: false });
    assert.equal(fires(), false);
    assert.equal((await tick()).reminded, 0);
    assert.equal(got.length + alerts() + stamped(), 0);

    // A large group: stamped, told nothing, and it does not end the drain for the others.
    wipe();
    seed('big', 101, 51);
    seed('z', 1, 2, { opens: `now() + interval '13 hours'` });
    res = await tick();
    assert.equal(got.length, 2);
    assert.equal(alerts(), 2);
    assert.equal(stamped(), 102);

    // More than PostgREST's 1,000 rows due for a reminder.
    wipe();
    seed('m', 1100, 1);
    res = await tick();
    assert.equal(res.reminded, 1100);
    assert.equal(new Set(got.map((m) => m.to)).size, 1100);
    assert.equal(got.length, 1100);
    assert.equal(stamped(), 1100);
    assert.equal(alerts(), 1100);

    // A due date still fires the cron and runs the cycle.
    wipe();
    seed('due', 1, 2, { opens: `now() - interval '1 minute'`, collecting: false });
    assert.equal(fires(), true);
    assert.equal((await tick()).processed, 1);

    // Not callable from the app; the helper by nobody.
    const can = (role: string, fn: string) => db.psql(`select has_function_privilege('${role}', 'public.${fn}', 'execute');`);
    for (const role of ['anon', 'authenticated']) {
      assert.equal(can(role, 'claim_group_reminders(int, int)'), 'f');
      assert.equal(can(role, '_groups_due_for_reminder()'), 'f');
    }
    assert.equal(can('service_role', 'claim_group_reminders(int, int)'), 't');
    assert.equal(can('service_role', '_groups_due_for_reminder()'), 'f');

    console.log('groupReminders: all assertions passed');
  } finally {
    db.stop();
  }
}
main().then(() => process.exit(0), (e) => { console.log(e); console.log(quiet.slice(0, 10)); process.exit(1); });
