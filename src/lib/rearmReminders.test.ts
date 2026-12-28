// Run with: npx tsx src/lib/rearmReminders.test.ts
// Moving a capsule's date must re-arm the reminders for the new date, without
// undoing the stamps the groups rework sets on purpose.
import assert from 'node:assert/strict';
import { startPostgres, type LocalDb } from '../../test/localPostgres';

const uid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const OWNER = uid(1);
const MEMBER = uid(2);
const ALL = 'r1d,r1h,r10m,start,n7,n3,n1';

async function main(db: LocalDb) {
  db.psql(`
    insert into auth.users (id) values ('${OWNER}'), ('${MEMBER}');
    insert into public.users (id, display_name) values ('${OWNER}', 'Ola'), ('${MEMBER}', 'Mo')
      on conflict (id) do nothing;
    insert into public.groups (id, name, created_by, recurrence_interval, member_limit,
        anchor_weekday, anchor_hour, anchor_minute, time_zone)
      values ('${uid(100)}', 'Dorm', '${OWNER}', 'manual', 200, null, null, null, null),
             ('${uid(101)}', 'Weekly', '${OWNER}', 'weekly', 20, 1, 18, 0, 'America/New_York');
  `);

  let n = 1000;
  /** A capsule whose every reminder has been sent. */
  function capsule(unlockIn: string, extra: Record<string, string> = {}) {
    const id = uid(n++);
    const row = {
      id: `'${id}'`, owner_id: `'${OWNER}'`, title: `'Trip'`, status: `'active'`, visibility: `'invite'`,
      unlock_at: `now() + interval '${unlockIn}'`, unlock_mode: `'time'`,
      unlock_reminder_1d_sent_at: 'now()', unlock_reminder_1h_sent_at: 'now()', unlock_reminder_10m_sent_at: 'now()',
      contribution_start_notified_at: 'now()', ...extra,
    };
    db.psql(`
      insert into public.capsules (${Object.keys(row)}) values (${Object.values(row)});
      insert into public.capsule_members (capsule_id, user_id, role, joined_at, contribution_nudge_7d_sent_at,
        contribution_nudge_3d_sent_at, contribution_nudge_1d_sent_at)
      values ('${id}', '${OWNER}', 'owner', now(), now(), now(), now()),
             ('${id}', '${MEMBER}', 'contributor', now(), now(), now(), now());
    `);
    return id;
  }
  /** The stamps still set, on the capsule and on both members. */
  const stamps = (id: string) => db.psql(`
    select concat_ws(',',
      case when c.unlock_reminder_1d_sent_at is not null then 'r1d' end,
      case when c.unlock_reminder_1h_sent_at is not null then 'r1h' end,
      case when c.unlock_reminder_10m_sent_at is not null then 'r10m' end,
      case when c.contribution_start_notified_at is not null then 'start' end,
      case when bool_or(m.contribution_nudge_7d_sent_at is not null) then 'n7' end,
      case when bool_or(m.contribution_nudge_3d_sent_at is not null) then 'n3' end,
      case when bool_or(m.contribution_nudge_1d_sent_at is not null) then 'n1' end)
    from public.capsules c join public.capsule_members m on m.capsule_id = c.id
    where c.id = '${id}' group by c.id;`);
  // Exactly what the owner's Edit screen may do, with column grants and RLS.
  const edit = (id: string, set: string) => db.as(OWNER, `update public.capsules set ${set} where id = '${id}';`);
  const moveTo = (id: string, unlockIn: string) => edit(id, `unlock_at = now() + interval '${unlockIn}'`);

  // Postponed from tonight to next week: every reminder is due again.
  let id = capsule('5 hours');
  moveTo(id, '9 days');
  assert.equal(stamps(id), 'start');

  // Pulled in from 5 h to 3 h: the day-before reminders are still in the past.
  id = capsule('5 hours');
  moveTo(id, '3 hours');
  assert.equal(stamps(id), 'r1d,start,n7,n3,n1');

  // Pushed to tomorrow evening (26 h): 1d windows open again, 3d and 7d do not.
  id = capsule('5 hours');
  moveTo(id, '26 hours');
  assert.equal(stamps(id), 'start,n7,n3');

  // Installed apps send every date on every save: an unchanged one clears nothing.
  id = capsule('9 days');
  edit(id, `title = 'Trip 2', unlock_at = unlock_at, contribution_lock_at = contribution_lock_at,
    contribution_start_at = contribution_start_at, unlock_mode = unlock_mode`);
  assert.equal(stamps(id), ALL);
  // Renaming only.
  edit(id, `title = 'Trip 3'`);
  assert.equal(stamps(id), ALL);

  // Large group: the 1d/10m reminders and 7d/3d nudges stay off.
  id = capsule('5 hours', { group_id: `'${uid(100)}'` });
  moveTo(id, '9 days');
  assert.equal(stamps(id), 'r1d,r10m,start,n7,n3');

  // Weekly scheduled capsule: no 7d nudge, the rest re-arm.
  id = capsule('5 hours', { group_id: `'${uid(101)}'`, from_schedule: 'true' });
  moveTo(id, '9 days');
  assert.equal(stamps(id), 'start,n7');
  // A capsule made by hand in the same weekly group gets all three.
  id = capsule('5 hours', { group_id: `'${uid(101)}'` });
  moveTo(id, '9 days');
  assert.equal(stamps(id), 'start');

  // Uploads now open later: announce it again. A past start date is not announced.
  id = capsule('9 days');
  edit(id, `contribution_start_at = now() - interval '1 hour'`);
  assert.equal(stamps(id), ALL);
  edit(id, `contribution_start_at = now() + interval '1 day'`);
  assert.equal(stamps(id), 'r1d,r1h,r10m,n7,n3,n1');

  // The upload deadline is what nudges count down to; unlock reminders stay.
  id = capsule('30 days', { contribution_lock_at: `now() + interval '5 hours'` });
  edit(id, `contribution_lock_at = now() + interval '5 days'`);
  assert.equal(stamps(id), 'r1d,r1h,r10m,start,n7');
  // With a deadline set, moving the unlock date leaves the nudges alone.
  id = capsule('30 days', { contribution_lock_at: `now() + interval '5 hours'` });
  moveTo(id, '40 days');
  assert.equal(stamps(id), 'start,n7,n3,n1');
  // Removing the deadline makes the unlock date the deadline.
  id = capsule('30 days', { contribution_lock_at: `now() + interval '5 hours'` });
  edit(id, `contribution_lock_at = null`);
  assert.equal(stamps(id), 'r1d,r1h,r10m,start');

  // Already opened: nothing is re-armed.
  id = capsule('-1 hour', { status: `'unlocked'` });
  moveTo(id, '9 days');
  assert.equal(stamps(id), ALL);

  console.log('rearmReminders: all assertions passed');
}

(async () => {
  const db = await startPostgres({ port: 55472 });
  try {
    await main(db);
  } finally {
    db.stop();
  }
})().catch((e) => { console.log(e); process.exit(1); });
