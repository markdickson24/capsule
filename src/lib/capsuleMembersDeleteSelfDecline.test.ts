// Run with: npx tsx src/lib/capsuleMembersDeleteSelfDecline.test.ts
// Tier 0: deleting capsule_members rows under production's real policies. The
// delete policy and the capsules select policy read each other (42P17), which
// an earlier version of this test hid by simplifying the capsules policy.
import assert from 'node:assert/strict';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');
try {
  const [owner, invitee, member, pending, other, stranger] = db.users(6);
  const capsule = db.psql(`insert into public.capsules (owner_id, title, unlock_at, status)
    values ('${owner}', 'trip', now() + interval '1 day', 'active') returning id;`);
  db.psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at) values
    ('${capsule}', '${owner}', 'owner', now()),
    ('${capsule}', '${invitee}', 'contributor', null),
    ('${capsule}', '${member}', 'contributor', now()),
    ('${capsule}', '${pending}', 'contributor', null),
    ('${capsule}', '${other}', 'contributor', now());`);

  const del = (uid: string) => `delete from public.capsule_members where capsule_id = '${capsule}' and user_id = '${uid}'`;
  const rows = (uid: string) => db.psql(`select count(*) from public.capsule_members where capsule_id = '${capsule}' and user_id = '${uid}';`);
  const revoked = (uid: string) => db.psql(`select count(*) from public.capsule_member_revocations where capsule_id = '${capsule}' and user_id = '${uid}';`);
  const selfJoin = (uid: string) => `insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    values ('${capsule}', '${uid}', 'contributor', now());`;

  // Today: the owner cannot remove a member and an invitee cannot decline.
  db.refused(() => db.as(owner, del(member)), /infinite recursion/, 'owner removal before the fix');
  db.refused(() => db.as(invitee, del(invitee)), /infinite recursion/, 'decline before the fix');

  db.apply('20261227100000_capsule_members_delete_recursion.sql');

  // Declining: the row goes, and no revocation stops them joining by QR later.
  // The app asks for the deleted id back to tell a real delete from a no-op.
  const inviteeRow = db.psql(`select id from public.capsule_members where capsule_id = '${capsule}' and user_id = '${invitee}';`);
  assert.equal(db.as(invitee, `delete from public.capsule_members where id = '${inviteeRow}' returning id;`), inviteeRow);
  assert.equal(rows(invitee), '0');
  assert.equal(revoked(invitee), '0');

  // A joined member cannot leave, and cannot remove anyone else.
  db.as(member, del(member));
  assert.equal(rows(member), '1');
  db.as(member, del(other));
  db.as(member, del(pending));
  assert.equal(rows(other), '1');
  assert.equal(rows(pending), '1');

  // A stranger removes nobody.
  db.as(stranger, del(member));
  db.as(stranger, del(pending));
  assert.equal(rows(member), '1');
  assert.equal(rows(pending), '1');

  // Signed out: no rows, and no permission error from the policy's functions.
  db.asAnon(`delete from public.capsule_members;`);
  assert.equal(db.psql(`select count(*) from public.capsule_members where capsule_id = '${capsule}';`), '4');

  // The owner removes a joined and a pending member; neither can walk back in.
  for (const uid of [member, pending]) {
    db.as(owner, del(uid));
    assert.equal(rows(uid), '0');
    assert.equal(revoked(uid), '1');
    db.refused(() => db.as(uid, selfJoin(uid)), /row-level security/, 'removed person re-inserting');
  }

  // The owner's own row stays.
  db.as(owner, del(owner));
  assert.equal(rows(owner), '1');

  // Deleting the capsule still cascades, owner row included.
  db.as(owner, `delete from public.capsules where id = '${capsule}';`);
  assert.equal(db.psql(`select count(*) from public.capsules where id = '${capsule}';`), '0');
  assert.equal(db.psql(`select count(*) from public.capsule_members where capsule_id = '${capsule}';`), '0');
} finally {
  db.close();
}
console.log('capsuleMembersDeleteSelfDecline: all assertions passed');
