// Run with: npx tsx src/lib/reactionEmoji.test.ts
// Tier 0: changing your reaction is an UPDATE of reactions.emoji
// (20261227100700), on a throwaway Postgres.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');
try {
  // The harness stubs notify_on_reaction. Put the repo's body back so a second
  // notification would show. Production's own body is not checked here.
  const schema = readFileSync(join(__dirname, '..', '..', 'supabase-schema.sql'), 'utf8');
  const notify = schema.match(/create or replace function notify_on_reaction\(\)[\s\S]*?language plpgsql security definer;/);
  assert.ok(notify, 'notify_on_reaction in supabase-schema.sql');
  db.psql(notify[0]);

  const [owner, guest, other, pending] = db.users(4);
  const cap = randomUUID();
  const photo = randomUUID();
  db.psql(`insert into public.capsules (id, owner_id, title, unlock_at, status) values ('${cap}', '${owner}', 'C', now(), 'unlocked');
    insert into public.capsule_members (capsule_id, user_id, role, joined_at) values
      ('${cap}', '${owner}', 'owner', now()), ('${cap}', '${guest}', 'contributor', now()),
      ('${cap}', '${other}', 'contributor', now()), ('${cap}', '${pending}', 'contributor', null);
    insert into public.media (id, capsule_id, uploader_id, storage_key, media_type, size_bytes)
      values ('${photo}', '${cap}', '${owner}', '${cap}/${owner}/a.jpg', 'photo', 1);`);

  const react = (uid: string, id: string, emoji: string) =>
    db.as(uid, `insert into public.reactions (id, media_id, emoji, user_id) values ('${id}', '${photo}', '${emoji}', '${uid}');`);
  // What the app sends, plus returning so the matched rows can be counted.
  const change = (uid: string, id: string, emoji: string) =>
    Number(db.as(uid, `with hit as (update public.reactions set emoji = '${emoji}' where id = '${id}' returning 1) select count(*) from hit;`));
  const emojiOf = (uid: string, id: string) => db.as(uid, `select emoji from public.reactions where id = '${id}';`);
  const notes = () => db.psql(`select count(*) from public.notifications where type = 'reaction';`);

  const mine = randomUUID();
  react(guest, mine, '❤️');
  assert.equal(notes(), '1', 'reacting notifies the uploader');

  // An invited person who never accepted can't react: the insert check reads
  // media under their own RLS, which needs an accepted membership.
  db.refused(() => react(pending, randomUUID(), '🔥'), /row-level security/, 'pending invitee cannot react');

  assert.equal(change(guest, mine, '🔥'), 0, 'BUG: changing your emoji matches no row');
  assert.equal(emojiOf(guest, mine), '❤️', 'BUG: the old emoji stays');

  db.apply('20261227100700_reactions_change_emoji.sql');

  assert.equal(change(guest, mine, '🔥'), 1, 'own emoji changes');
  assert.equal(emojiOf(guest, mine), '🔥', 'and is stored');
  assert.equal(emojiOf(owner, mine), '🔥', 'other members see it');
  assert.equal(emojiOf(other, mine), '🔥', 'every joined member sees it');
  assert.equal(notes(), '1', 'changing it does not notify again');

  assert.equal(change(other, mine, '😂'), 0, "someone else's reaction can't be changed");
  assert.equal(change(owner, mine, '😂'), 0, 'not even by the capsule owner');
  assert.equal(emojiOf(guest, mine), '🔥', 'it is untouched');

  for (const set of [`media_id = '${randomUUID()}'`, `user_id = '${other}'`]) {
    db.refused(() => db.as(guest, `update public.reactions set ${set} where id = '${mine}';`), /permission denied/, set);
  }

  const second = randomUUID();
  react(other, second, '😮');
  assert.equal(emojiOf(guest, second), '😮', 'insert still works');
  db.as(guest, `delete from public.reactions where id = '${mine}';`);
  assert.equal(emojiOf(owner, mine), '', 'delete still works');
  db.refused(() => react(pending, randomUUID(), '🔥'), /row-level security/, 'pending invitee still cannot react');
} finally {
  db.close();
}

console.log('reactionEmoji: all assertions passed');
