// Run with: npx tsx src/lib/peopleSearchIndex.test.ts
// Tier 0: a throwaway Postgres with 20,000 users shows people search scanning the whole table,
// then applies 20261227101000_people_search_index.sql.
import assert from 'node:assert/strict';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');

try {
  // Made in the dashboard, so the harness lacks it. USING (true), as production's is.
  db.psql(`drop policy if exists "Authenticated users can search profiles" on public.users;
    create policy "Authenticated users can search profiles" on public.users for select to authenticated using (true);`);

  const me = db.user();
  db.psql(`insert into auth.users (id) select gen_random_uuid() from generate_series(1, 20000);
    insert into public.users (id, display_name)
      select id, initcap(translate(substr(md5(id::text), 1, 8), '0123456789', 'ghijklmnop')) || ' Person'
      from auth.users where id <> '${me}'
      on conflict (id) do update set display_name = excluded.display_name;
    update public.users set display_name = 'Zyxwvut Quorra'
      where id in (select id from public.users where id <> '${me}' order by id desc limit 3);
    analyze public.users;`);
  assert.equal(db.psql('select count(*) from public.users'), '20001');

  // The query FriendsScreen and usePeopleSearch send.
  const query = (q: string) => `select id, display_name, avatar_url from public.users
    where display_name ilike '%${q}%' and id <> '${me}' limit 15`;
  const plan = (q: string) => db.as(me, `explain (costs off) ${query(q)}`);
  const rows = (q: string) => db.as(me, query(q)).split('\n').filter(Boolean).sort();

  const rareBefore = rows('quorra');
  assert.equal(rareBefore.length, 3, 'the signed-in user finds the three rare names');
  assert.match(plan('quorra'), /Seq Scan on users/, 'today: a name search reads every user');

  db.apply('20261227101000_people_search_index.sql');
  db.psql('analyze public.users');

  assert.match(plan('quorra'), /idx_users_display_name_trgm/, 'a rare name uses the index, under RLS');
  assert.deepEqual(rows('quorra'), rareBefore, 'and returns the same rows');
  assert.deepEqual(rows('QuOrR'), rareBefore, 'still case blind and mid-word');
  // Two letters have no trigram: it must still answer.
  assert.equal(rows('zy').length >= 3, true, 'a 2-letter search still works');
  assert.equal(rows('on').length, 15, 'and keeps its limit on a common one');

  console.log('peopleSearchIndex: all assertions passed');
} finally {
  db.close();
}
