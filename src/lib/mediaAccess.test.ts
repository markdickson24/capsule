// Run with: npx tsx src/lib/mediaAccess.test.ts
// Tier 0: who may read and upload capsule photos, checked through both
// public.media and storage.objects on a throwaway Postgres, before and after
// 20261227100500 (preview) and 20261227100600 (uploads).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');
try {
  const [owner, guest, pending, stranger, viewer, boss, plainBoss, member] = db.users(8);
  const PAST = `now() - interval '1 day'`;
  const FUTURE = `now() + interval '1 day'`;
  const lit = (v: string | null) => (v ? `'${v}'` : 'null');

  function capsule(o: {
    owner: string; status?: 'active' | 'unlocked'; surprise?: boolean; group?: string | null;
    lock?: string; start?: string; join?: string[]; invite?: string[]; view?: string[];
  }) {
    const id = randomUUID();
    db.psql(`insert into public.capsules (id, owner_id, title, unlock_at, status, owner_preview_locked, group_id,
        contribution_lock_at, contribution_start_at)
      values ('${id}', '${o.owner}', 'C', ${FUTURE}, '${o.status ?? 'active'}', ${o.surprise ?? false}, ${lit(o.group ?? null)},
        ${o.lock ?? 'null'}, ${o.start ?? 'null'});
      insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${id}', '${o.owner}', 'owner', now());`);
    const add = (who: string[], role: string, joined: string) => who.forEach((u) =>
      db.psql(`insert into public.capsule_members (capsule_id, user_id, role, joined_at) values ('${id}', '${u}', '${role}', ${joined});`));
    add(o.join ?? [], 'contributor', 'now()');
    add(o.invite ?? [], 'contributor', 'null');
    add(o.view ?? [], 'viewer', 'now()');
    return id;
  }

  /** One photo, as both its row and its file. */
  function photo(cap: string, uploader: string) {
    const key = `${cap}/${uploader}/${randomUUID()}.jpg`;
    db.psql(`insert into public.media (capsule_id, uploader_id, storage_key, media_type, size_bytes)
        values ('${cap}', '${uploader}', '${key}', 'photo', 1);
      insert into storage.objects (bucket_id, name) values ('capsule-media', '${key}');`);
    return key;
  }

  /** [media rows, files] this user can read. */
  const reads = (uid: string, cap: string) => [
    Number(db.as(uid, `select count(*) from public.media where capsule_id = '${cap}';`)),
    Number(db.as(uid, `select count(*) from storage.objects where bucket_id = 'capsule-media' and name like '${cap}/%' and name not like '%/cover/%';`)),
  ];

  // ---- reading ----

  // Surprise mode off, still sealed: the case that leaked to guests.
  const open = capsule({ owner, join: [guest], invite: [pending] });
  photo(open, owner);
  const surprise = capsule({ owner, surprise: true, join: [guest] });
  photo(surprise, owner);
  const opened = capsule({ owner, status: 'unlocked', surprise: true, join: [guest], view: [viewer], invite: [pending] });
  photo(opened, owner);

  const group = (creator: string, earlyLook: boolean) => {
    const id = randomUUID();
    db.psql(`insert into public.groups (id, name, created_by) values ('${id}', 'G', '${creator}');
      update public.groups set owner_early_look = ${earlyLook} where id = '${id}';`);
    return id;
  };
  const lookGroup = group(boss, true);
  const noLookGroup = group(plainBoss, false);
  const early = capsule({ owner: boss, surprise: true, group: lookGroup, join: [member] });
  photo(early, member);
  const noEarly = capsule({ owner: plainBoss, surprise: true, group: noLookGroup, join: [member] });
  photo(noEarly, member);
  const theirs = capsule({ owner: member, surprise: true, group: lookGroup, join: [boss] });
  photo(theirs, boss);

  // A file in a folder that isn't a uuid.
  db.psql(`insert into storage.objects (bucket_id, name) values ('capsule-media', 'not-a-uuid/x.jpg');`);

  // The cover of a sealed surprise capsule.
  const coverKey = `${surprise}/cover/abc.jpg`;
  db.psql(`insert into storage.objects (bucket_id, name) values ('capsule-media', '${coverKey}');
    update public.capsules set cover_key = '${coverKey}' where id = '${surprise}';`);

  const others = () => {
    assert.deepEqual(reads(owner, open), [1, 1], 'owner previews with surprise off');
    assert.deepEqual(reads(pending, open), [0, 0], 'pending invitee sees nothing sealed');
    assert.deepEqual(reads(stranger, open), [0, 0], 'stranger sees nothing');
    assert.deepEqual(reads(owner, surprise), [0, 0], 'surprise mode hides from the owner');
    for (const u of [owner, guest, viewer]) assert.deepEqual(reads(u, opened), [1, 1], 'opened: every joined member sees');
    assert.deepEqual(reads(pending, opened), [0, 0], 'opened: pending invitee does not');
    assert.deepEqual(reads(boss, early), [1, 1], 'group creator with early look peeks at their sealed capsule');
    assert.deepEqual(reads(plainBoss, noEarly), [0, 0], 'no early look unless the group turns it on');
    assert.deepEqual(reads(member, theirs), [0, 0], "owning a capsule in someone else's group gives no early look");
    assert.equal(db.as(guest, `select public.capsule_media_count('${open}');`), '1', 'the guest still gets the real count');
    assert.equal(db.as(guest, `select count(*) from storage.objects where name = 'not-a-uuid/x.jpg';`), '0', 'odd folder causes no error');
    for (const u of [owner, guest]) {
      assert.equal(db.as(u, `select count(*) from storage.objects where name = '${coverKey}';`), '1', 'owner and member read the cover');
    }
  };

  // Plan: reading one file must not walk every capsule.
  db.psql(`create temp table u as select gen_random_uuid() id from generate_series(1, 500);
    insert into auth.users (id) select id from u;
    insert into public.users (id, display_name) select id, 'bulk' from u on conflict (id) do nothing;
    insert into public.capsules (owner_id, title, unlock_at, status)
      select u.id, 'bulk', now() + interval '1 day', 'active' from u, generate_series(1, 40);
    insert into public.capsule_members (capsule_id, user_id, role, joined_at)
      select id, owner_id, 'owner', now() from public.capsules where title = 'bulk';
    create index if not exists objects_name_test on storage.objects (bucket_id, name);
    analyze;`);
  const oneKey = db.psql(`select storage_key from public.media where capsule_id = '${opened}';`);
  const plan = () => db.as(owner, `explain select * from storage.objects where bucket_id = 'capsule-media' and name = '${oneKey}';`);

  // Today: the leak.
  assert.deepEqual(reads(guest, open), [1, 1], 'BUG: a guest reads a sealed capsule with surprise off');
  others();
  assert.match(plan(), /Seq Scan on capsules/, 'BUG: each file read scans every capsule');

  db.apply('20261227100500_media_preview_owner_only.sql');
  assert.deepEqual(reads(guest, open), [0, 0], 'only the owner previews');
  others();
  const after = plan();
  assert.doesNotMatch(after, /Seq Scan on capsules/, after);

  // ---- uploading ----

  /** True when the insert is accepted; anything but an RLS refusal throws. */
  function tryInsert(uid: string, sql: string) {
    try {
      db.as(uid, sql);
      return true;
    } catch (e: any) {
      assert.match(String(e.stderr), /row-level security/);
      return false;
    }
  }
  /** [media row accepted, file accepted] */
  const uploads = (uid: string, cap: string) => {
    const key = `${cap}/${uid}/${randomUUID()}.jpg`;
    return [
      tryInsert(uid, `insert into public.media (capsule_id, uploader_id, storage_key, media_type, size_bytes)
        values ('${cap}', '${uid}', '${key}', 'photo', 1);`),
      tryInsert(uid, `insert into storage.objects (bucket_id, name) values ('capsule-media', '${key}');`),
    ];
  };
  const YES = [true, true];
  const NO = [false, false];

  const plain = capsule({ owner, join: [guest], invite: [pending], view: [viewer] });
  const closed = capsule({ owner, lock: PAST, join: [guest] });
  const notYet = capsule({ owner, start: FUTURE, join: [guest] });

  const uploadRules = () => {
    assert.deepEqual(uploads(guest, plain), YES, 'ordinary member uploads');
    assert.deepEqual(uploads(owner, plain), YES, 'owner uploads');
    assert.deepEqual(uploads(stranger, plain), NO, 'stranger refused');
    assert.deepEqual(uploads(viewer, plain), NO, 'viewer refused');
    assert.deepEqual(uploads(guest, closed), NO, 'contributor refused after the deadline');
    assert.deepEqual(uploads(owner, notYet), NO, 'owner waits for the start date too');
    assert.deepEqual(uploads(guest, notYet), NO, 'contributor waits for the start date');
    for (const cap of [closed, notYet]) {
      assert.equal(tryInsert(owner, `insert into storage.objects (bucket_id, name)
        values ('capsule-media', '${cap}/cover/${randomUUID()}.jpg');`), true, 'owner can set a cover at any time');
    }
  };

  // Today.
  assert.deepEqual(uploads(pending, plain), YES, 'BUG: a pending invitee can upload');
  assert.deepEqual(uploads(owner, closed), NO, 'BUG: the owner is refused after the deadline');
  uploadRules();

  db.apply('20261227100600_upload_policies_joined_and_owner.sql');
  assert.deepEqual(uploads(pending, plain), NO, 'pending invitee refused');
  assert.deepEqual(uploads(owner, closed), YES, 'owner is exempt from the deadline');
  uploadRules();
  db.psql(`update public.capsule_members set joined_at = now() where capsule_id = '${plain}' and user_id = '${pending}';`);
  assert.deepEqual(uploads(pending, plain), YES, 'an accepted invite can upload');
} finally {
  db.close();
}

console.log('mediaAccess: all assertions passed');
