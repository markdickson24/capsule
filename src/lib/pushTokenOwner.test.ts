// Run with: npx tsx src/lib/pushTokenOwner.test.ts
// Tier 0: a throwaway Postgres replays the migrations as production has them, shows that two
// accounts can hold one phone's push token, then applies 20261227100900_push_token_one_account.sql.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');

try {
  // Made in the dashboard, so the harness lacks it; a client's update by id needs it.
  db.psql(`drop policy if exists "Authenticated users can search profiles" on public.users;
    create policy "Authenticated users can search profiles" on public.users for select to authenticated using (true);`);

  // What usePushNotifications sends at sign-in and at every launch, and at sign-out.
  const register = (me: string, token: string | null) =>
    db.as(me, `update public.users set push_token = ${token === null ? 'null' : `'${token}'`} where id = '${me}'`);
  const holders = (token: string) =>
    db.psql(`select coalesce(string_agg(id::text, ',' order by id), '') from public.users where push_token = '${token}'`);
  const sorted = (...ids: string[]) => [...ids].sort().join(',');
  const tokenOf = (id: string) => db.psql(`select coalesce(push_token, 'none') from public.users where id = '${id}'`);
  const everythingElse = () =>
    db.psql(`select md5(string_agg((to_jsonb(u) - 'push_token')::text, ',' order by u.id)) from public.users u`);
  const everything = () => db.psql(`select md5(string_agg(u::text, ',' order by u.id)) from public.users u`);

  // ── Today ─────────────────────────────────────────────────────────────────
  const [first, second, proA, proB, bystander, noToken1, noToken2] = db.users(7);
  db.psql(`update public.users set subscription_tier = 'pro' where id in ('${proA}', '${proB}', '${bystander}')`);
  register(first, 'phone-1');
  register(second, 'phone-1');
  register(proA, 'phone-2');
  register(proB, 'phone-2');
  register(bystander, 'phone-3');
  assert.equal(holders('phone-1'), sorted(first, second), 'today: both accounts hold the token');
  assert.equal(holders('phone-2'), sorted(proA, proB), 'today: a second duplicate');

  const before = everything();
  db.apply('20261227100900_push_token_one_account.sql');
  assert.equal(everything(), before, 'applies over the duplicates and changes no row');

  // ── After ─────────────────────────────────────────────────────────────────
  const rest = everythingElse();

  // The account signed in now launches the app with the same token: the other one loses it.
  register(second, 'phone-1');
  assert.equal(holders('phone-1'), second, 're-registering the same token heals the duplicate');
  assert.equal(tokenOf(first), 'none');
  assert.equal(holders('phone-2'), sorted(proA, proB), "another phone's duplicate waits for its own registration");

  register(proB, 'phone-2');
  assert.equal(holders('phone-2'), proB, 'a pro account losing a token does not trip the tier guard');

  register(first, 'phone-1');
  assert.equal(holders('phone-1'), first, 'switching back moves it again');

  assert.equal(tokenOf(bystander), 'phone-3', "other people's tokens stay");
  assert.equal(everythingElse(), rest, 'no other column of anyone changed');

  // Sign-out clears only your own; accounts with no token never match each other.
  register(first, null);
  assert.equal(tokenOf(first), 'none');
  assert.equal(tokenOf(proB), 'phone-2');
  assert.equal(tokenOf(bystander), 'phone-3');
  register(noToken1, null);
  register(noToken2, null);
  assert.equal(db.psql(`select count(*) from public.users where push_token is not null`), '2', 'nobody else was touched');

  // A client still cannot write another person's row directly.
  db.as(noToken1, `update public.users set push_token = null where id = '${bystander}'`);
  assert.equal(tokenOf(bystander), 'phone-3');

  // The webhook and functions write as service_role, on update and on insert.
  db.asService(`update public.users set push_token = 'phone-3' where id = '${noToken1}'`);
  assert.equal(holders('phone-3'), noToken1, 'a service_role write releases too');
  const fresh = randomUUID();
  db.psql(`insert into auth.users (id) values ('${fresh}') on conflict do nothing`);
  db.psql(`delete from public.users where id = '${fresh}'`);
  db.asService(`insert into public.users (id, display_name, push_token) values ('${fresh}', 'New', 'phone-3')`);
  assert.equal(holders('phone-3'), fresh, 'an insert releases too');

  assert.equal(db.psql(`select has_function_privilege('authenticated', 'public.release_push_token()', 'execute')
    or has_function_privilege('anon', 'public.release_push_token()', 'execute')`), 'f');

  // ── The lookup is indexed ─────────────────────────────────────────────────
  // on conflict: the sign-up trigger may already have made the profile row.
  db.psql(`with n as (select gen_random_uuid() id from generate_series(1, 5000)),
      a as (insert into auth.users (id) select id from n returning id)
    select count(*) from a;
    insert into public.users (id, display_name) select id, 'Bulk' from auth.users on conflict (id) do nothing;
    update public.users set push_token = 'bulk-' || id where display_name <> 'New' and push_token is null and id <> '${proB}';
    analyze public.users;`);
  assert.equal(Number(db.psql(`select count(*) from public.users where push_token is not null`)) > 5000, true, 'thousands of tokens');
  // The generic plan is what the trigger function ends up running.
  const plan = db.psql(`set plan_cache_mode = force_generic_plan;
    prepare release(text, uuid) as update public.users set push_token = null where push_token = $1 and id <> $2;
    explain (costs off) execute release('phone-3', '${fresh}');`);
  assert.match(plan, /idx_users_push_token/, 'the release uses the index');

  console.log('pushTokenOwner: all assertions passed');
} finally {
  db.close();
}
