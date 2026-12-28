// Run with: npx tsx src/lib/capsuleMemberConsent.test.ts
// Tier 0: what a client may write into capsule_members
// (20261227100100) and how a group batch meets the member cap (20261227100200).
import assert from 'node:assert/strict';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');
try {
  const capsuleSql = (groupId?: string) => `select public.create_capsule_with_owner('t', null, now() + interval '1 day',
    null, 'time', 24, false, 'general', 'invite', ${groupId ? `'${groupId}'` : 'null'}, null, true);`;
  const newCapsule = (owner: string, groupId?: string) => db.as(owner, capsuleSql(groupId));
  // A group with `others` besides the owner, and a hand-started capsule for it.
  function groupCapsule(others: number, tier: 'free' | 'pro' = 'free') {
    const owner = db.user(tier);
    const people = db.users(others);
    const group = db.as(owner, `select public.create_group_with_creator('g', 'manual', 24);`);
    db.psql(`insert into public.group_members (group_id, user_id) select '${group}', unnest(array['${people.join("','")}']::uuid[]);`);
    return { owner, people, group, capsule: newCapsule(owner, group) };
  }
  // The one multi-row insert that submitCapsule.ts addGroup and 1.0.1 CreateScreen send.
  const batch = (capsule: string, ids: string[], joined = true, role = 'contributor') =>
    `insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ${ids
      .map((id) => `('${capsule}', '${id}', '${role}', ${joined ? 'now()' : 'null'})`).join(', ')};`;
  const row = (capsule: string, uid: string) => db.psql(`select role || ' ' || case when joined_at is null then 'pending'
    when joined_at > now() - interval '1 minute' then 'joined' else 'old' end
    from public.capsule_members where capsule_id = '${capsule}' and user_id = '${uid}';`);
  const count = (capsule: string) => db.psql(`select count(*) from public.capsule_members where capsule_id = '${capsule}';`);
  const invites = (capsule: string, uid: string) => db.psql(`select count(*) from public.notifications
    where capsule_id = '${capsule}' and user_id = '${uid}' and type = 'invite';`);
  const block = (blocker: string, blocked: string) =>
    db.psql(`insert into public.blocked_users (blocker_id, blocked_id) values ('${blocker}', '${blocked}');`);
  const backdate = (capsule: string, uid: string) => db.as(uid,
    `update public.capsule_members set joined_at = '2000-01-01' where capsule_id = '${capsule}' and user_id = '${uid}';`);

  // ── Today ────────────────────────────────────────────────────────────────
  {
    const [owner, victim, blocker] = db.users(3);
    const capsule = newCapsule(owner);
    block(blocker, owner);
    // Anyone can be made a member, with any role, even after blocking the owner.
    db.as(owner, batch(capsule, [victim, blocker], true, 'viewer'));
    assert.equal(row(capsule, victim), 'viewer joined');
    assert.equal(row(capsule, blocker), 'viewer joined');
    // A member can backdate their own join, and so inherit a capsule.
    backdate(capsule, victim);
    assert.equal(row(capsule, victim), 'viewer old');
  }
  // A client can write its own check-in, or someone else's, years ahead.
  const forge = (capsule: string, uid: string) => `insert into public.capsule_members
    (capsule_id, user_id, role, checkin_lat, checkin_lng, checkin_at)
    values ('${capsule}', '${uid}', 'contributor', 40, -75, '2099-01-01');`;
  const checkinFields = (capsule: string, uid: string) => db.psql(`select num_nonnulls(checkin_lat, checkin_lng, checkin_at)
    from public.capsule_members where capsule_id = '${capsule}' and user_id = '${uid}';`);
  function forgeries() {
    const [host, joiner, invited] = db.users(3);
    const capsule = newCapsule(host);
    db.as(joiner, forge(capsule, joiner));
    db.as(host, forge(capsule, invited));
    return [checkinFields(capsule, joiner), checkinFields(capsule, invited)];
  }
  assert.deepEqual(forgeries(), ['3', '3']);
  // A group over the cap loses the whole batch.
  const over = groupCapsule(15);
  db.refused(() => db.as(over.owner, batch(over.capsule, over.people)), /MEMBER_LIMIT_REACHED/, 'group over the cap, today');
  assert.equal(count(over.capsule), '1');

  // ── Fill to the cap, without the consent migration ───────────────────────
  db.apply('20261227100200_group_capsule_fills_to_cap.sql');

  db.as(over.owner, batch(over.capsule, over.people));
  assert.equal(count(over.capsule), '10');
  const pro = groupCapsule(55, 'pro');
  db.as(pro.owner, batch(pro.capsule, pro.people));
  assert.equal(count(pro.capsule), '50');
  const exact = groupCapsule(9);
  db.as(exact.owner, batch(exact.capsule, exact.people));
  assert.equal(count(exact.capsule), '10');

  // Into a full capsule, a direct invite and a self-join still say so.
  const extra = db.user();
  db.refused(() => db.as(over.owner, batch(over.capsule, [extra], false)), /MEMBER_LIMIT_REACHED/, 'direct invite when full');
  db.refused(() => db.as(over.owner, batch(over.capsule, [extra])), /MEMBER_LIMIT_REACHED/, 'non-group add when full');
  db.refused(() => db.as(extra, batch(over.capsule, [extra])), /MEMBER_LIMIT_REACHED/, 'self-join when full');
  const leftOut = over.people.find((p) => row(over.capsule, p) === '')!;
  db.refused(() => db.as(leftOut, batch(over.capsule, [leftOut])), /MEMBER_LIMIT_REACHED/, 'group member self-join when full');
  db.refused(() => db.as(over.owner, batch(over.capsule, [leftOut], false)), /MEMBER_LIMIT_REACHED/, 'pending invite of a group member when full');
  assert.equal(count(over.capsule), '10');

  // ── Consent ──────────────────────────────────────────────────────────────
  db.apply('20261227100100_capsule_member_consent.sql');

  assert.deepEqual(forgeries(), ['0', '0']);

  const [owner, victim, viewer, asOwner, iBlocked, blockedMe] = db.users(6);
  const capsule = newCapsule(owner);
  // The capsule_members row create_capsule_with_owner writes is untouched.
  assert.equal(row(capsule, owner), 'owner joined');

  // A forced add is an ordinary pending invite, with its notification.
  db.as(owner, batch(capsule, [victim]));
  assert.equal(row(capsule, victim), 'contributor pending');
  assert.equal(invites(capsule, victim), '1');

  db.as(owner, batch(capsule, [viewer], false, 'viewer'));
  assert.equal(row(capsule, viewer), 'contributor pending');
  db.as(owner, batch(capsule, [asOwner], true, 'owner'));
  assert.equal(row(capsule, asOwner), 'contributor pending');

  // Blocked in either direction: left out silently, the rest of the insert lands.
  block(owner, iBlocked);
  block(blockedMe, owner);
  const friend = db.user();
  db.as(owner, batch(capsule, [iBlocked, friend, blockedMe], false));
  assert.equal(row(capsule, iBlocked), '');
  assert.equal(row(capsule, blockedMe), '');
  assert.equal(row(capsule, friend), 'contributor pending');
  assert.equal(invites(capsule, blockedMe), '0');

  // Accepting works and is stamped by the server; it cannot be backdated after.
  backdate(capsule, victim);
  assert.equal(row(capsule, victim), 'contributor joined');
  const stamp = () => db.psql(`select joined_at from public.capsule_members where capsule_id = '${capsule}' and user_id = '${victim}';`);
  const first = stamp();
  backdate(capsule, victim);
  db.as(victim, `update public.capsule_members set joined_at = null where capsule_id = '${capsule}' and user_id = '${victim}';`);
  assert.equal(stamp(), first);

  // QR self-join, as 1.0.1 JoinCapsuleConfirm writes it.
  const scanner = db.user();
  db.as(scanner, batch(capsule, [scanner]));
  assert.equal(row(capsule, scanner), 'contributor joined');
  const backdater = db.user();
  db.as(backdater, `insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    values ('${capsule}', '${backdater}', 'contributor', '2000-01-01');`);
  assert.equal(row(capsule, backdater), 'contributor joined');

  // A removed person still cannot rejoin; the owner inviting them again works.
  db.psql(`set app.uid = '${owner}'; delete from public.capsule_members where capsule_id = '${capsule}' and user_id = '${scanner}';`);
  db.refused(() => db.as(scanner, batch(capsule, [scanner])), /row-level security/, 'removed person rejoining');
  db.as(owner, batch(capsule, [scanner], false));
  assert.equal(row(capsule, scanner), 'contributor pending');
  db.as(scanner, `update public.capsule_members set joined_at = now() where capsule_id = '${capsule}' and user_id = '${scanner}';`);
  assert.equal(row(capsule, scanner), 'contributor joined');

  // A group batch still joins people; someone outside the group is only invited.
  const group = groupCapsule(3);
  const outsider = db.user();
  db.as(group.owner, batch(group.capsule, [...group.people, outsider]));
  for (const p of group.people) assert.equal(row(group.capsule, p), 'contributor joined');
  assert.equal(row(group.capsule, outsider), 'contributor pending');

  // Over the cap with a blocked person first: their place goes to someone else.
  const full = groupCapsule(10);
  block(full.people[0], full.owner);
  db.as(full.owner, batch(full.capsule, full.people));
  assert.equal(count(full.capsule), '10');
  assert.equal(row(full.capsule, full.people[0]), '');
  for (const p of full.people.slice(1)) assert.equal(row(full.capsule, p), 'contributor joined');

  // A scheduled group is written by definer functions and stays joined: at
  // creation, when the creator adds someone, on an invite link and on the cron.
  const [host, added, linked] = db.users(3, 'pro');
  const weekly = db.as(host, `select public.create_group_with_creator('w', 'weekly', 24, p_anchor_weekday => 1,
    p_anchor_hour => 12, p_anchor_minute => 0, p_time_zone => 'UTC');`);
  const scheduled = () => db.psql(`select id from public.capsules where group_id = '${weekly}' and status = 'active';`);
  const week1 = scheduled();
  assert.equal(row(week1, host), 'owner joined');
  db.as(host, `insert into public.group_members (group_id, user_id) values ('${weekly}', '${added}');`);
  assert.equal(row(week1, added), 'contributor joined');
  const code = db.psql(`select invite_code from public.groups where id = '${weekly}';`);
  db.as(linked, `select public.join_group('${code}');`);
  assert.equal(row(week1, linked), 'contributor joined');
  db.psql(`update public.capsules set status = 'unlocked' where id = '${week1}';
    update public.groups set next_capsule_at = now() - interval '1 minute' where id = '${weekly}';`);
  db.asService(`select public.run_group_cycle('${weekly}');`);
  const week2 = scheduled();
  assert.notEqual(week2, week1);
  for (const [uid, expected] of [[host, 'owner joined'], [added, 'contributor joined'], [linked, 'contributor joined']]) {
    assert.equal(row(week2, uid), expected);
  }
} finally {
  db.close();
}
console.log('capsuleMemberConsent: all assertions passed');
