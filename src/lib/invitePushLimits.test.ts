// Run with: npx tsx src/lib/invitePushLimits.test.ts
// Real send-invite-push over a throwaway Postgres: invite push limits and blocked people.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadEdgeFunction, startPostgres } from '../../test/localPostgres';

async function main() {
  const db = await startPostgres({ port: 55471 });
  let unload = () => {};
  try {
    const fn = await loadEdgeFunction('send-invite-push', db);
    unload = fn.unload;

    let pushes: { to: string; title: string; body: string; data: unknown }[] = [];
    (globalThis as any).fetch = async (_url: string, init: { body: string }) => {
      const batch = JSON.parse(init.body);
      pushes.push(...batch);
      return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'x' })) }));
    };

    const call = async (uid: string, capsuleId: string, inviteeId: string) => {
      const res = await fn.handler(new Request('http://local/', {
        method: 'POST', headers: { Authorization: `Bearer ${uid}` }, body: JSON.stringify({ capsuleId, inviteeId }),
      }));
      return [res.status, await res.json()] as [number, any];
    };
    const count = (sql: string) => Number(db.psql(sql));
    const user = (name: string, hasPhone = true) => {
      const id = randomUUID();
      db.psql(`insert into auth.users (id) values ('${id}') on conflict do nothing;
        insert into public.users (id, email, display_name, auth_provider, push_token)
        values ('${id}', '${id}@x.test', '${name}', 'email', ${hasPhone ? `'ExponentPushToken[${id}]'` : 'null'})
        on conflict (id) do update set display_name = excluded.display_name, push_token = excluded.push_token;`);
      return id;
    };
    const capsule = (owner: string, { group = null as string | null, status = 'active' } = {}) => {
      const id = randomUUID();
      db.psql(`insert into public.capsules (id, owner_id, title, unlock_at, status, group_id)
        values ('${id}', '${owner}', 'Lake trip', now() + interval '30 days', '${status}', ${group ? `'${group}'` : 'null'});
        insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${id}', '${owner}', 'owner', now());`);
      return id;
    };
    const group = (owner: string, members: string[]) => {
      const id = randomUUID();
      db.psql(`insert into public.groups (id, name, created_by, member_limit) values ('${id}', 'Dorm 4', '${owner}', 200);
        insert into public.group_members (group_id, user_id) values ${[owner, ...members].map((u) => `('${id}', '${u}')`).join(',')}
        on conflict do nothing;`);
      return id;
    };
    // The inserts the app makes, as the signed-in owner.
    const invite = (owner: string, cap: string, ids: string[], joined = false) =>
      db.as(owner, `insert into public.capsule_members (capsule_id, user_id, role, joined_at)
        values ${ids.map((u) => `('${cap}', '${u}', 'contributor', ${joined ? 'now()' : 'null'})`).join(',')};`);
    // Not as the owner: the live delete policy recurses today, and is fixed separately.
    const remove = (cap: string, id: string) =>
      db.psql(`delete from public.capsule_members where capsule_id = '${cap}' and user_id = '${id}';`);
    const stamped = (cap: string, id: string) =>
      count(`select count(invite_pushed_at) from public.capsule_members where capsule_id = '${cap}' and user_id = '${id}'`);
    const logged = (inviter: string) => count(`select count(*) from public.invite_push_log where inviter_id = '${inviter}'`);
    const inApp = (id: string, type: string) =>
      count(`select count(*) from public.notifications where user_id = '${id}' and type = '${type}'`);

    const owner = user('Olive');

    // A dorm of 50 starts a capsule: the app pushes everyone else one after another.
    const dorm = Array.from({ length: 49 }, (_, i) => user(`d${i}`));
    const dormCap = capsule(owner, { group: group(owner, dorm) });
    invite(owner, dormCap, dorm, true);
    for (const id of dorm) assert.deepEqual(await call(owner, dormCap, id), [200, { sent: true }]);
    assert.equal(pushes.length, 49);
    assert.deepEqual([pushes[0].title, pushes[0].body, pushes[0].data],
      ['New group capsule', 'A new capsule was started for Dorm 4 — add your memories!', { screen: 'Notifications' }]);

    // Remove and re-add one person 30 times: their phone buzzes once.
    const pest = user('Pest');
    const victim = user('Vic');
    const pestCap = capsule(pest);
    pushes = [];
    for (let i = 0; i < 30; i++) {
      invite(pest, pestCap, [victim]);
      assert.equal((await call(pest, pestCap, victim))[0], 200);
      remove(pestCap, victim);
    }
    assert.equal(pushes.length, 1);
    assert.deepEqual([pushes[0].title, pushes[0].body], ['You were invited to a Capsule!', 'Pest invited you to "Lake trip"']);

    // A new capsule each time instead: five a day from one person to another at most.
    const victim2 = user('Vee');
    pushes = [];
    for (let i = 0; i < 8; i++) {
      const c = capsule(pest);
      invite(pest, c, [victim2]);
      await call(pest, c, victim2);
    }
    assert.equal(pushes.length, 5);

    // A double tap (or a retry) racing itself sends once.
    const twice = user('Tess');
    const twiceCap = capsule(owner);
    invite(owner, twiceCap, [twice]);
    pushes = [];
    const both = await Promise.all([call(owner, twiceCap, twice), call(owner, twiceCap, twice)]);
    assert.deepEqual(both.map((r) => r[1].sent).sort(), [false, true]);
    assert.equal(pushes.length, 1);

    // Someone blasting invites hits 500 an hour; the row stays unsent for later.
    const filler = user('Fill');
    const seed = (inviter: string, n: number, ago: string) =>
      db.psql(`insert into public.invite_push_log (inviter_id, invitee_id, capsule_id, sent_at)
        select '${inviter}', '${filler}', gen_random_uuid(), now() - interval '${ago}' from generate_series(1, ${n});`);
    const spammer = user('Sam');
    const [a, b] = [user('A'), user('B')];
    const spamCap = capsule(spammer);
    invite(spammer, spamCap, [a, b]);
    seed(spammer, 499, '30 minutes');
    pushes = [];
    assert.deepEqual(await call(spammer, spamCap, a), [200, { sent: true }]); // the 500th
    assert.deepEqual(await call(spammer, spamCap, b), [429, { error: 'Too many invite pushes for this capsule — try again shortly' }]);
    assert.equal(stamped(spamCap, b), 0);
    assert.equal(pushes.length, 1);

    // ...and 1,000 a day, even spread out.
    const slow = user('Slow');
    const slowCap = capsule(slow);
    invite(slow, slowCap, [a]);
    seed(slow, 1000, '2 hours');
    assert.equal((await call(slow, slowCap, a))[0], 429);

    // Friends without a phone registered cost nothing against the limits.
    const host = user('Hana');
    const noPhone = user('Nia', false);
    const hostCap = capsule(host);
    invite(host, hostCap, [noPhone]);
    const noPhoneAnswer = await call(host, hostCap, noPhone);
    assert.deepEqual(noPhoneAnswer, [200, { sent: false }]);
    assert.equal(logged(host), 0);
    assert.equal(stamped(hostCap, noPhone), 1);

    // Only the owner can push an invite.
    assert.deepEqual(await call(pest, hostCap, noPhone), [403, { error: 'Forbidden' }]);

    // Accepted before the push got there: nothing to say.
    const quick = user('Quinn');
    invite(host, hostCap, [quick]);
    db.as(quick, `update public.capsule_members set joined_at = now() where capsule_id = '${hostCap}' and user_id = '${quick}';`);
    pushes = [];
    assert.deepEqual(await call(host, hostCap, quick), [200, { sent: false }]);
    assert.equal(pushes.length, 0);

    // Someone who blocked the host hears nothing, and the host cannot tell; a friend still does.
    const blocker = user('Blake');
    const friend = user('Fran');
    db.as(blocker, `insert into public.blocked_users (blocker_id, blocked_id) values ('${blocker}', '${host}');`);
    const direct = capsule(host);
    invite(host, direct, [blocker, friend]);
    pushes = [];
    assert.deepEqual(await call(host, direct, blocker), noPhoneAnswer);
    // The owner can read this stamp, so it is set too, if a row for someone who blocked them exists at all.
    assert.equal(stamped(direct, blocker), count(`select count(*) from public.capsule_members where capsule_id = '${direct}' and user_id = '${blocker}'`));
    assert.deepEqual(await call(host, direct, friend), [200, { sent: true }]);
    assert.deepEqual([inApp(blocker, 'invite'), inApp(friend, 'invite')], [0, 1]);

    const shared = capsule(host, { group: group(host, [blocker, friend]) });
    invite(host, shared, [blocker, friend], true);
    assert.deepEqual(await call(host, shared, blocker), noPhoneAnswer);
    assert.deepEqual(await call(host, shared, friend), [200, { sent: true }]);
    assert.deepEqual([inApp(blocker, 'group_capsule'), inApp(friend, 'group_capsule')], [0, 1]);
    assert.deepEqual(pushes.map((p) => p.to), [`ExponentPushToken[${friend}]`, `ExponentPushToken[${friend}]`]);

    // Reactions: the host reacts to both people's photos.
    const open = capsule(host, { status: 'unlocked' });
    db.psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at)
      select '${open}', unnest(array['${blocker}', '${friend}']::uuid[]), 'contributor', now();`);
    const photo = (uploader: string) => {
      const id = randomUUID();
      db.psql(`insert into public.media (id, capsule_id, uploader_id, storage_key, media_type, size_bytes)
        values ('${id}', '${open}', '${uploader}', '${open}/${id}', 'photo', 1);`);
      return id;
    };
    const react = (who: string, media: string) =>
      db.as(who, `insert into public.reactions (media_id, user_id, emoji) values ('${media}', '${who}', '❤️');`);
    react(host, photo(blocker));
    react(host, photo(friend));
    react(friend, photo(friend)); // your own photo: no alert
    assert.deepEqual([inApp(blocker, 'reaction'), inApp(friend, 'reaction')], [0, 1]);

    // Signed-in and signed-out clients can neither call the claim nor read the log.
    for (const role of ['anon', 'authenticated']) {
      assert.equal(db.psql(`select has_function_privilege('${role}', 'public.claim_invite_push(uuid,uuid,uuid)', 'execute')`), 'f');
      assert.throws(() => db.psql(`set role ${role}; select * from public.invite_push_log;`), /permission denied/);
    }

    console.log('invitePushLimits: all assertions passed');
  } finally {
    unload();
    db.stop();
  }
}
main().catch((e) => { console.log(e); process.exit(1); });
