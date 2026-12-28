// Run with: npx tsx src/lib/checkIn.test.ts
// Tier 0: who can read check-in coordinates (20261227100300) and what check_in
// accepts and unlocks (20261227100400).
import assert from 'node:assert/strict';
import { migratedDb } from '../../test/migratedDb';

async function main() {
  const db = migratedDb('20261227');
  try {
    function capsuleWith(joined: number, mode: 'proximity' | 'both' = 'proximity') {
      const ids = db.users(joined);
      const id = db.psql(`insert into public.capsules (owner_id, title, unlock_at, status, unlock_mode)
        values ('${ids[0]}', 't', now() + interval '1 day', 'active', '${mode}') returning id;`);
      db.psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ${ids
        .map((u, i) => `('${id}', '${u}', '${i ? 'contributor' : 'owner'}', now())`).join(', ')};`);
      return { id, ids };
    }
    const call = (capsule: string, lat: string, lng: string) => `select public.check_in('${capsule}', ${lat}, ${lng});`;
    const checkIn = (uid: string, capsule: string, lat = '40', lng = '-75') => JSON.parse(db.as(uid, call(capsule, lat, lng)));
    const status = (capsule: string) => db.psql(`select status from public.capsules where id = '${capsule}';`);
    const stamped = (capsule: string) => db.psql(`select count(*) from public.capsule_members
      where capsule_id = '${capsule}' and (checkin_at is not null or checkin_lat is not null);`);

    // Two last check-ins at the same moment. The first transaction stays open until
    // the second has either finished or is waiting on its lock.
    db.psql(`create table public.test_gate (n int); grant select on public.test_gate to authenticated;`);
    async function until(what: string, ready: () => boolean) {
      for (let i = 0; i < 600; i++) {
        if (ready()) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`timed out waiting for ${what}`);
    }
    const waiting = (event: string) => db.psql(`select count(*) from pg_stat_activity where ${event};`) !== '0';
    async function race() {
      const { id, ids } = capsuleWith(2);
      db.psql(`truncate public.test_gate;`);
      const first = db.asLater(ids[0], `begin; ${call(id, '40', '-75')}
        do $$ begin for i in 1..1200 loop exit when exists (select 1 from public.test_gate); perform pg_sleep(0.05); end loop; end $$;
        commit;`);
      await until('the first check-in', () => waiting(`wait_event = 'PgSleep'`));
      let done = false;
      const second = db.asLater(ids[1], call(id, '40', '-75')).finally(() => { done = true; });
      await until('the second check-in', () => done || waiting(`wait_event_type = 'Lock'`));
      db.psql(`insert into public.test_gate values (1);`);
      const [a, b] = (await Promise.all([first, second])).map((out) => JSON.parse(out.split('\n')[0]));
      return { a, b, status: status(id) };
    }

    // ── Today ──────────────────────────────────────────────────────────────
    const shared = capsuleWith(3);
    const [alice, bob] = shared.ids;
    const invitee = db.user();
    db.psql(`insert into public.capsule_members (capsule_id, user_id, role) values ('${shared.id}', '${invitee}', 'contributor');`);
    checkIn(alice, shared.id);
    const coords = `select checkin_lat || ',' || checkin_lng from public.capsule_members
      where capsule_id = '${shared.id}' and user_id = '${alice}';`;
    // Another member, and someone only invited, can read where alice was.
    assert.equal(db.as(bob, coords), '40,-75');
    assert.equal(db.as(invitee, coords), '40,-75');

    // No location at all opens the capsule.
    const nulls = capsuleWith(2);
    checkIn(nulls.ids[0], nulls.id, 'null', 'null');
    assert.equal(checkIn(nulls.ids[1], nulls.id, 'null', 'null').unlocked, true);
    // One person opens a "together" capsule alone.
    const solo = capsuleWith(1);
    assert.equal(checkIn(solo.ids[0], solo.id).unlocked, true);
    // Simultaneous check-ins miss each other.
    const before = await race();
    assert.deepEqual([before.a.checked_in, before.b.checked_in, before.status], [1, 1, 'active']);

    // ── Coordinates private ────────────────────────────────────────────────
    db.apply('20261227100300_checkin_coordinates_private.sql');

    for (const sql of [coords, `select * from public.capsule_members;`, `select checkin_lat from public.capsule_members;`,
      `select checkin_lng from public.capsule_members;`, `select 1 from public.capsule_members where checkin_lat > 0;`]) {
      db.refused(() => db.as(bob, sql), /permission denied/, sql);
      db.refused(() => db.as(alice, sql), /permission denied/, `own row: ${sql}`);
      db.refused(() => db.asAnon(sql), /permission denied/, `anon: ${sql}`);
    }

    // Every column list the current app and 1.0.1 read (embeds written as joins).
    const mine = `cm.capsule_id = '${shared.id}'`;
    for (const sql of [
      `select cm.user_id, u.display_name, u.avatar_url from public.capsule_members cm join public.users u on u.id = cm.user_id where ${mine} and cm.joined_at is not null`,
      `select capsule_id from public.capsule_members where user_id = '${bob}'`,
      `select cm.capsule_id, c.title from public.capsule_members cm join public.capsules c on c.id = cm.capsule_id where cm.user_id = '${bob}' and cm.joined_at is not null and cm.role in ('owner','contributor')`,
      `select capsule_id, archived_at, role from public.capsule_members where user_id = '${bob}' and joined_at is not null`,
      `select capsule_id from public.capsule_members where user_id = '${bob}' and joined_at is null and archived_at is null and role <> 'owner'`,
      `select live_activity_override, role from public.capsule_members where user_id = '${bob}' and joined_at is not null and archived_at is null`,
      `select user_id from public.capsule_members where capsule_id = '${shared.id}' and joined_at is not null`,
      `select count(*) from public.capsule_members where ${mine.replace('cm.', '')}`,
      `select user_id, role, joined_at, archived_at, checkin_at, live_activity_override from public.capsule_members where capsule_id = '${shared.id}'`,
      `select user_id, role, joined_at from public.capsule_members where capsule_id = '${shared.id}' order by joined_at`,
      `select id, capsule_id from public.capsule_members where user_id = '${bob}' and joined_at is null and role <> 'owner'`,
      `select id from public.capsule_members where capsule_id = '${shared.id}' and user_id <> '${bob}'`,
      `select cm.id, c.status from public.capsule_members cm join public.capsules c on c.id = cm.capsule_id where cm.user_id = '${bob}' and cm.joined_at is not null and c.status = 'unlocked'`,
      `select c.id, cm.joined_at from public.capsules c join public.capsule_members cm on cm.capsule_id = c.id where cm.user_id = '${bob}' and cm.joined_at is not null`,
    ]) db.as(bob, `${sql};`);
    // checkin_at stays readable.
    assert.equal(db.as(bob, `select count(checkin_at) from public.capsule_members where capsule_id = '${shared.id}';`), '1');

    // What reads capsule_members with the caller's own rights: the invoker
    // function and the policies on capsules, media and reactions.
    db.psql(`insert into public.friendships (requester_id, addressee_id, status) values ('${alice}', '${bob}', 'accepted');`);
    const open = capsuleWith(1);
    db.psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${open.id}', '${bob}', 'contributor', now());
      update public.capsules set status = 'unlocked' where id = '${open.id}';`);
    db.psql(`insert into public.friendships (requester_id, addressee_id, status) values ('${open.ids[0]}', '${bob}', 'accepted');`);
    assert.equal(db.as(bob, `select shared_count from public.friend_shared_capsules() where friend_id = '${open.ids[0]}';`), '1');
    assert.equal(db.as(bob, `select public.capsule_media_count('${shared.id}');`), '0');
    assert.equal(db.as(bob, `select public.my_capsule_media_count('${shared.id}');`), '0');
    assert.equal(db.as(bob, `select count(*) from public.capsules where id = '${shared.id}';`), '1');
    db.as(bob, `select count(*) from public.media; select count(*) from public.reactions;`);

    // Writes with a WHERE, and the returning forms. Deleting also needs the
    // recursion fix.
    db.apply('20261227100000_capsule_members_delete_recursion.sql');
    const newcomer = db.user();
    db.as(alice, `insert into public.capsule_members (capsule_id, user_id, role) values ('${shared.id}', '${newcomer}', 'contributor');`);
    db.as(newcomer, `update public.capsule_members set joined_at = now() where capsule_id = '${shared.id}' and user_id = '${newcomer}';`);
    db.as(newcomer, `update public.capsule_members set live_activity_override = true where capsule_id = '${shared.id}' and user_id = '${newcomer}';`);
    const inviteRow = db.psql(`select id from public.capsule_members where capsule_id = '${shared.id}' and user_id = '${invitee}';`);
    assert.equal(db.as(invitee, `delete from public.capsule_members where id = '${inviteRow}' returning id;`), inviteRow);
    db.as(alice, `delete from public.capsule_members where capsule_id = '${shared.id}' and user_id = '${newcomer}';`);
    const joiner = db.user();
    db.as(joiner, `insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${shared.id}', '${joiner}', 'contributor', now());`);
    assert.equal(db.psql(`select count(*) from public.capsule_members where capsule_id = '${shared.id}';`), '4');

    // ── check_in ───────────────────────────────────────────────────────────
    db.apply('20261227100400_check_in_guards.sql');

    const pair = capsuleWith(2);
    for (const [lat, lng] of [['null', 'null'], ['40', 'null'], [`'NaN'`, '0'], ['0', `'NaN'`], ['91', '0'], ['0', '-181'], [`'Infinity'`, '0']]) {
      db.refused(() => checkIn(pair.ids[0], pair.id, lat, lng), /Invalid location/, `${lat},${lng}`);
    }
    assert.equal(stamped(pair.id), '0');

    const lone = capsuleWith(1);
    assert.deepEqual(checkIn(lone.ids[0], lone.id), { unlocked: false, checked_in: 1, total: 1, within_range: true });
    assert.equal(status(lone.id), 'active');

    assert.equal(checkIn(pair.ids[0], pair.id).unlocked, false);
    assert.equal(checkIn(pair.ids[1], pair.id, '40.0001', '-75').unlocked, true);
    assert.equal(status(pair.id), 'unlocked');

    const far = capsuleWith(2);
    checkIn(far.ids[0], far.id);
    assert.deepEqual(checkIn(far.ids[1], far.id, '41', '-75'), { unlocked: false, checked_in: 2, total: 2, within_range: false });

    const stale = capsuleWith(2);
    checkIn(stale.ids[0], stale.id);
    db.psql(`update public.capsule_members set checkin_at = now() - interval '11 minutes' where capsule_id = '${stale.id}' and user_id = '${stale.ids[0]}';`);
    assert.deepEqual(checkIn(stale.ids[1], stale.id), { unlocked: false, checked_in: 1, total: 2, within_range: false });

    const both = capsuleWith(2, 'both');
    checkIn(both.ids[0], both.id);
    assert.equal(checkIn(both.ids[1], both.id).unlocked, false);
    db.psql(`update public.capsules set unlock_at = now() - interval '1 minute' where id = '${both.id}';`);
    assert.equal(checkIn(both.ids[1], both.id).unlocked, true);

    db.refused(() => checkIn(db.user(), far.id), /Not a member/, 'stranger');
    const asked = db.user();
    db.psql(`insert into public.capsule_members (capsule_id, user_id, role) values ('${far.id}', '${asked}', 'contributor');`);
    db.refused(() => checkIn(asked, far.id), /Not a member/, 'pending invitee');

    const after = await race();
    assert.equal(after.b.checked_in, 2);
    assert.equal(after.b.unlocked, true);
    assert.equal(after.status, 'unlocked');
  } finally {
    db.close();
  }
  console.log('checkIn: all assertions passed');
}

main().catch((e) => {
  console.error(e.stderr ?? e);
  process.exit(1);
});
