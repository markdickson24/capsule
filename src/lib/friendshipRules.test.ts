// Run with: npx tsx src/lib/friendshipRules.test.ts
// Tier 0: a throwaway Postgres replays the migrations as production has them, shows the
// friendship bugs, then applies 20261227100800_friendships_rules_and_alerts.sql.
import assert from 'node:assert/strict';
import { migratedDb } from '../../test/migratedDb';

const db = migratedDb('20261227');

try {
  // Made in the dashboard, so the harness lacks it; client updates and deletes need it.
  db.psql(`drop policy if exists "Authenticated users can search profiles" on public.users;
    create policy "Authenticated users can search profiles" on public.users for select to authenticated using (true);`);

  // The statements src/lib/friends.ts sends (1.0.1 sends the same ones).
  const request = (me: string, other: string, status = 'pending') =>
    db.as(me, `insert into public.friendships (requester_id, addressee_id, status) values ('${me}', '${other}', '${status}')`);
  const accept = (me: string, other: string) =>
    db.as(me, `with u as (update public.friendships set status = 'accepted'
      where requester_id = '${other}' and addressee_id = '${me}' and status = 'pending' returning 1) select count(*) from u`);
  const remove = (me: string, other: string) =>
    db.as(me, `with d as (delete from public.friendships
      where (requester_id = '${me}' and addressee_id = '${other}') or (requester_id = '${other}' and addressee_id = '${me}')
      returning 1) select count(*) from d`);

  const row = (a: string, b: string) => db.psql(`select requester_id || '|' || status || '|' || (responded_at is not null)
    from public.friendships where least(requester_id, addressee_id) = least('${a}'::uuid, '${b}')
      and greatest(requester_id, addressee_id) = greatest('${a}'::uuid, '${b}')`);
  const alerts = (user: string, actor: string, type = 'friend_request', unreadOnly = true) =>
    Number(db.psql(`select count(*) from public.notifications where user_id = '${user}' and actor_id = '${actor}'
      and type = '${type}' ${unreadOnly ? 'and read_at is null' : ''}`));

  // ── Today ─────────────────────────────────────────────────────────────────
  const [mallory, victim, other, bystander, carol, blocker, blocked] = db.users(7);

  // Someone makes themselves a stranger's friend without the stranger doing anything.
  request(mallory, victim, 'accepted');
  assert.equal(row(mallory, victim), `${mallory}|accepted|false`, 'today: a friendship can be inserted accepted');

  // Mallory gets a request from anyone and rewrites it into one "from" the victim.
  request(other, carol);
  db.as(carol, `update public.friendships set status = 'accepted', requester_id = '${bystander}'
    where requester_id = '${other}' and addressee_id = '${carol}'`);
  assert.equal(row(bystander, carol), `${bystander}|accepted|true`, 'today: the addressee can rewrite requester_id');

  // A cancelled request leaves its alert unread.
  const [oldFrom, oldTo] = db.users(2);
  request(oldFrom, oldTo);
  remove(oldFrom, oldTo);
  assert.equal(alerts(oldTo, oldFrom), 1, 'today: a cancelled request leaves an unread alert');

  db.as(blocker, `insert into public.blocked_users (blocker_id, blocked_id) values ('${blocker}', '${blocked}')`);
  request(blocked, blocker);
  assert.equal(alerts(blocker, blocked), 1, 'today: a blocked person can put an alert in your list');
  remove(blocker, blocked);

  const snapshot = () => db.psql(`select md5(string_agg(t::text, ',' order by t::text)) from (
    select f::text t from public.friendships f union all select n::text from public.notifications n) x`);
  const before = snapshot();
  db.apply('20261227100800_friendships_rules_and_alerts.sql');
  assert.equal(snapshot(), before, 'the migration changes no existing row');

  // ── Attacks ───────────────────────────────────────────────────────────────
  const [m2, v2, x2, c2, b2] = db.users(5);
  db.refused(() => request(m2, v2, 'accepted'), /row-level security/, 'an accepted insert is refused');
  assert.equal(row(m2, v2), '', 'and no row exists');
  db.refused(() => request(v2, m2).length === 0 && db.as(m2, `insert into public.friendships (requester_id, addressee_id) values ('${x2}', '${m2}')`),
    /row-level security/, 'nobody can send a request as someone else');
  remove(v2, m2);

  request(x2, c2);
  db.refused(() => db.as(c2, `update public.friendships set status = 'accepted', requester_id = '${b2}'
    where requester_id = '${x2}' and addressee_id = '${c2}'`), /permission denied/, 'requester_id cannot be rewritten');
  db.refused(() => db.as(c2, `update public.friendships set addressee_id = '${b2}' where addressee_id = '${c2}'`),
    /permission denied/, 'nor addressee_id');
  db.refused(() => db.asAnon(`update public.friendships set status = 'accepted'`), /permission denied/, 'anon cannot update');
  assert.equal(row(x2, c2), `${x2}|pending|false`, 'the request is untouched');
  assert.equal(alerts(c2, x2), 1, 'and its alert still unread');

  // ── The real client flows ─────────────────────────────────────────────────
  const [ann, ben, cat, dee, eve] = db.users(5);
  // Other people's requests to Ben, and Ann's request to Eve, must stay unread throughout.
  request(eve, ben);
  request(ann, eve);

  request(ann, ben);
  assert.equal(row(ann, ben), `${ann}|pending|false`, 'request');
  assert.equal(alerts(ben, ann), 1, 'request alerts the addressee');

  assert.equal(accept(ann, ben), '0', 'the requester cannot accept their own request');
  assert.equal(db.as(ann, `with u as (update public.friendships set status = 'accepted'
    where requester_id = '${ann}' and addressee_id = '${ben}' returning 1) select count(*) from u`), '0', 'not even without the client filters');
  assert.equal(alerts(ben, ann), 1, 'a refused accept leaves the alert');

  assert.equal(accept(ben, ann), '1', 'accept');
  assert.equal(row(ann, ben), `${ann}|accepted|true`, 'accepted and responded_at stamped');
  assert.equal(alerts(ann, ben, 'friend_accept'), 1, 'the requester hears about it');
  assert.equal(alerts(ben, ann), 0, 'accept closes the request alert');
  assert.equal(alerts(ben, ann, 'friend_request', false), 1, 'the row is kept, only read');

  const stamped = db.psql(`select responded_at from public.friendships where requester_id = '${ann}' and addressee_id = '${ben}'`);
  assert.equal(accept(ben, ann), '0', 'a second tap matches nothing');
  db.as(ben, `update public.friendships set status = 'accepted' where requester_id = '${ann}'`);
  assert.equal(db.psql(`select responded_at from public.friendships where requester_id = '${ann}' and addressee_id = '${ben}'`), stamped, 'no re-stamp');
  assert.equal(alerts(ann, ben, 'friend_accept', false), 1, 'and no second friend_accept alert');

  assert.equal(remove(ben, ann), '1', 'unfriend');
  assert.equal(row(ann, ben), '', 'gone');

  request(cat, ben);
  assert.equal(remove(cat, ben), '1', 'cancel');
  assert.equal(alerts(ben, cat), 0, 'cancel closes the alert');

  request(dee, ben);
  assert.equal(remove(ben, dee), '1', 'decline');
  assert.equal(alerts(ben, dee), 0, 'decline closes the alert');

  assert.equal(alerts(ben, eve), 1, "another person's request stays unread");
  assert.equal(alerts(eve, ann), 1, "the same requester's request to someone else stays unread");

  // Request and cancel in a loop must not fill the victim's Alerts.
  const [spam, target] = db.users(2);
  db.as(spam, Array.from({ length: 200 }, () => `
    insert into public.friendships (requester_id, addressee_id, status) values ('${spam}', '${target}', 'pending');
    delete from public.friendships where requester_id = '${spam}' and addressee_id = '${target}';`).join(''));
  request(spam, target);
  assert.equal(alerts(target, spam), 1, '200 cycles then one live request: one unread alert');

  // ── Blocked ───────────────────────────────────────────────────────────────
  const [b, bad, fine] = db.users(3);
  db.as(b, `insert into public.blocked_users (blocker_id, blocked_id) values ('${b}', '${bad}')`);
  request(bad, b);
  assert.equal(row(bad, b), `${bad}|pending|false`, 'the blocked sender sees an ordinary pending request');
  assert.equal(alerts(b, bad, 'friend_request', false), 0, 'and no alert is written');
  request(fine, b);
  assert.equal(alerts(b, fine), 1, 'someone not blocked still alerts');
  // The block is one way: the blocker asking the person they blocked still alerts them.
  remove(b, bad);
  request(b, bad);
  assert.equal(alerts(bad, b), 1, 'only the addressee having blocked the requester suppresses');

  assert.equal(db.psql(`select has_function_privilege('authenticated', 'public.close_friend_request_alert()', 'execute')
    or has_function_privilege('anon', 'public.notify_on_friend_request()', 'execute')`), 'f', 'trigger functions are not callable');

  // ── Account deletion with a pending request and its unread alert ──────────
  for (const [who, keep] of [['requester', true], ['requester', false], ['addressee', true], ['addressee', false]] as const) {
    const [from, to] = db.users(2);
    request(from, to);
    assert.equal(alerts(to, from), 1);
    const gone = who === 'requester' ? from : to;
    db.as(gone, `select public.delete_my_account(${keep})`);
    assert.equal(db.psql(`select count(*) from auth.users where id = '${gone}'`), '0', `${who} can delete their account`);
    assert.equal(row(from, to), '', 'the friendship went with it');
    assert.equal(db.psql(`select count(*) from public.notifications where '${gone}' in (user_id, actor_id)`), '0', 'and its alerts');
  }

  console.log('friendshipRules: all assertions passed');
} finally {
  db.close();
}
