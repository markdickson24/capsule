// Run with: npx tsx src/lib/promoteAwardRace.test.ts
import assert from 'node:assert/strict';
import { startPostgres } from '../../test/localPostgres';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function main() {
  const db = await startPostgres({ port: 55476 });
  try {
    db.psql(`set session_replication_role = replica;
      insert into public.users (id, display_name) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' from generate_series(1, 4) g;
      insert into public.capsules (id, owner_id, title, unlock_at, status) values ('${uid(9)}', '${uid(1)}', 't', now() + interval '1 day', 'active');
      insert into public.capsule_members (capsule_id, user_id, role, joined_at) select '${uid(9)}', id, 'contributor', now() from public.users;
      insert into public.superlative_categories (id, capsule_id, suggested_by, label, target_type) values ('${uid(8)}', '${uid(9)}', '${uid(1)}', 'Best hat', 'person');`);

    // Four members, so two upvotes make it live. Both arrive in the same moment.
    const upvote = (n: number, hold: string) => db.psqlAsync(`begin;
      insert into public.superlative_upvotes (category_id, user_id) values ('${uid(8)}', '${uid(n)}'); ${hold} commit;`);
    const first = upvote(2, 'select pg_sleep(1);');
    while (db.psql(`select count(*) from pg_stat_activity where wait_event = 'PgSleep';`) === '0') await new Promise((r) => setTimeout(r, 20));
    await Promise.all([first, upvote(3, '')]);
    assert.equal(db.psql(`select status from public.superlative_categories;`), 'live');

    console.log('promoteAwardRace: all assertions passed');
  } finally {
    db.stop();
  }
}
main().catch((e) => { console.log(e); process.exit(1); });
