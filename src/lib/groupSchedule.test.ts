import assert from 'node:assert/strict';
import {
  dayLabel, daySummary, dayValue, defaultAnchor, editableSchedule, groupPatch, lockLabel,
  pausedNote, reminderLabel, reminderSummary, scheduleChanged, scheduleLine, scheduleSentence, timeLabel,
  whatHappensNext, ScheduleDraft,
} from './groupSchedule';

// Noon UTC, so the device-local day is the UTC day in any timezone the tests run in.
const NOW = Date.UTC(2026, 11, 22, 12);
const anchor = { weekday: 0, dayOfMonth: 3, month: 1, day: 3, hour: 12, minute: 0 };
const monthly: ScheduleDraft = { recurrence: 'monthly', anchor, reminderLeadHours: 24, timeZone: 'UTC' };
const draft = (over: Partial<ScheduleDraft>): ScheduleDraft => ({ ...monthly, ...over });
const withAnchor = (over: Partial<typeof anchor>, rest: Partial<ScheduleDraft> = {}) =>
  draft({ anchor: { ...anchor, ...over }, ...rest });
const sentence = (d: ScheduleDraft) => scheduleSentence(d).map(p => (p.accent ? `[${p.text}]` : p.text)).join('');

// The sentence under the tabs, with the words that change in accent.
assert.equal(sentence(monthly), 'Every month on [the 3rd].');
assert.equal(sentence(draft({ recurrence: 'weekly' })), 'Every week on [Sunday].');
assert.equal(sentence(draft({ recurrence: 'yearly' })), 'Every year on [January 3].');
assert.equal(sentence(withAnchor({ dayOfMonth: 31 })), 'Every month on [the last day].');
assert.equal(sentence(draft({ recurrence: 'manual' })), 'Only when someone in the group starts one.');

// The Day row, including the English ordinals that don't follow the last digit.
assert.equal(dayValue(monthly), 'The 3rd');
for (const [day, words] of [[1, 'The 1st'], [2, 'The 2nd'], [11, 'The 11th'], [12, 'The 12th'], [13, 'The 13th'], [22, 'The 22nd'], [23, 'The 23rd'], [31, 'Last day']] as const) {
  assert.equal(dayValue(withAnchor({ dayOfMonth: day })), words);
}
assert.equal(dayValue(draft({ recurrence: 'weekly' })), 'Sunday');
assert.equal(dayValue(draft({ recurrence: 'yearly' })), 'January 3');

// Lock lengths read in the largest whole unit.
for (const [days, words] of [[1, '1 day'], [7, '1 week'], [10, '10 days'], [28, '4 weeks'], [30, '1 month'], [90, '3 months'], [365, '1 year']] as const) {
  assert.equal(lockLabel(days), words);
}
assert.equal(reminderLabel(null), 'Off');
assert.equal(reminderLabel(24), '1 day');
assert.equal(reminderLabel(72), '3 days');
assert.equal(reminderLabel(168), '1 week');

// The time row and the dates read "8 PM", with minutes only when there are some.
assert.equal(timeLabel(20, 0), '8 PM');
assert.equal(timeLabel(20, 30), '8:30 PM');
assert.equal(timeLabel(0, 0), '12 AM');
assert.equal(timeLabel(12, 5), '12:05 PM');

// New groups: Sunday 8 PM, or today's date at 8 PM, on the calendar of the zone.
// 03:00 UTC on the 23rd is still the evening of the 22nd in New York.
assert.deepEqual(defaultAnchor(new Date('2026-12-23T03:00:00Z'), 'America/New_York'),
  { weekday: 0, dayOfMonth: 22, month: 12, day: 22, hour: 20, minute: 0 });

// Monthly, being made: the first starts now, then the openings.
assert.deepEqual(whatHappensNext({ draft: monthly, people: 6, now: NOW, mode: 'new' }), [
  { title: 'Today', sub: 'The first capsule starts right away', now: true },
  { title: 'Sun, Jan 3 at 12 PM', sub: 'It opens and the next one starts', now: false },
  { title: 'Wed, Feb 3 at 12 PM', sub: 'That one opens and another starts', now: false },
  { title: 'And so on', sub: '', now: false },
]);
// Weekly in Manage with a capsule collecting, as in the design, in the group's zone across the spring change.
const weeklyNY = draft({ recurrence: 'weekly', timeZone: 'America/New_York', anchor: { ...anchor, hour: 20 } });
const sunday = Date.parse('2027-03-08T01:00:00Z');
assert.deepEqual(whatHappensNext({ draft: weeklyNY, people: 142, now: Date.UTC(2027, 2, 3, 12), mode: 'manage', collecting: sunday }), [
  { title: 'Sun, Mar 7 at 8 PM', sub: 'This week opens and the next one starts', now: true },
  { title: 'Sun, Mar 14 at 8 PM', sub: 'That one opens and another starts', now: false },
  { title: 'And so on', sub: '', now: false },
]);

// Off: today only while the group is being made.
assert.deepEqual(whatHappensNext({ draft: draft({ recurrence: 'manual' }), people: 1, now: NOW, mode: 'new' }), [
  { when: 'Today', title: 'You make the group', sub: 'Just you for now', now: true },
  { when: 'Any time', title: 'Someone starts one', sub: 'Everyone joins, no invites', now: false },
  { when: 'Its date', title: 'It opens', sub: 'Everyone sees it at once', now: false },
]);
assert.deepEqual(whatHappensNext({ draft: draft({ recurrence: 'manual' }), people: 2, now: NOW, mode: 'manage' }).map(r => r.title),
  ['Someone starts one', 'It opens']);

// Short months: the last day is Feb 28, then the 31st again. A date a year off carries its year.
const dates = (d: ScheduleDraft, now: number) =>
  whatHappensNext({ draft: d, people: 2, now, mode: 'manage' }).slice(0, 2).map(r => r.title);
assert.deepEqual(dates(withAnchor({ dayOfMonth: 31 }), Date.UTC(2027, 1, 1, 12)), ['Sun, Feb 28 at 12 PM', 'Wed, Mar 31 at 12 PM']);
assert.deepEqual(dates(withAnchor({ month: 2, day: 29 }, { recurrence: 'yearly' }), Date.UTC(2027, 0, 10, 12)),
  ['Sun, Feb 28 at 12 PM', 'Tue, Feb 29, 2028 at 12 PM']);
assert.equal(dayLabel(new Date(Date.UTC(2027, 10, 22, 12)), NOW), 'Mon, Nov 22');
assert.equal(dayLabel(new Date(Date.UTC(2027, 11, 22, 12)), NOW), 'Wed, Dec 22, 2027');
// The date of that zone, not of this device.
assert.equal(dayLabel(new Date('2027-01-18T01:00:00Z'), NOW, 'America/New_York'), 'Sun, Jan 17');

// Stored schedules as the forms show them.
const stored = {
  recurrence_interval: 'weekly' as const, time_zone: 'America/New_York' as string | null, recurrence_paused_at: null as string | null,
  anchor_weekday: 0 as number | null, anchor_day_of_month: null as number | null, anchor_month: null as number | null,
  anchor_day: null as number | null, anchor_hour: 20 as number | null, anchor_minute: 0 as number | null,
};
const at = new Date(NOW);
const shown = (over: Partial<typeof stored> | object, zone = 'Europe/London') => editableSchedule({ ...stored, ...over }, zone, at);
// A group with a zone keeps it, whatever the device's is.
assert.equal(shown({}).timeZone, 'America/New_York');
assert.deepEqual([shown({}).anchor.weekday, shown({}).anchor.hour], [0, 20]);
// An old UTC group is converted to the device's zone: Monday 01:00 UTC is Sunday 8 PM in New York.
const old = shown({ time_zone: null, anchor_weekday: 1, anchor_hour: 1 }, 'America/New_York');
assert.deepEqual([old.timeZone, old.anchor.weekday, old.anchor.hour, old.anchor.minute], ['America/New_York', 0, 20, 0]);
// ...and forward across midnight: Saturday 20:00 UTC is Sunday 5 AM in Tokyo.
const tokyo = shown({ time_zone: null, anchor_weekday: 6 }, 'Asia/Tokyo');
assert.deepEqual([tokyo.anchor.weekday, tokyo.anchor.hour], [0, 5]);
// Month and year ends wrap with the day.
const month = shown({ time_zone: null, recurrence_interval: 'monthly', anchor_day_of_month: 1, anchor_hour: 1 }, 'America/New_York');
assert.equal(month.anchor.dayOfMonth, 31);
assert.equal(shown({ time_zone: null, recurrence_interval: 'monthly', anchor_day_of_month: 31 }, 'Asia/Tokyo').anchor.dayOfMonth, 1);
const year = shown({ time_zone: null, recurrence_interval: 'yearly', anchor_month: 1, anchor_day: 1, anchor_hour: 1 }, 'America/New_York');
assert.deepEqual([year.anchor.month, year.anchor.day, year.anchor.hour], [12, 31, 20]);
// An Off group holds no schedule, so picking one starts from the defaults.
const off8 = shown({ recurrence_interval: 'manual', time_zone: null, anchor_weekday: null, anchor_hour: null });
assert.deepEqual([off8.timeZone, off8.anchor.weekday, off8.anchor.hour], ['Europe/London', 0, 20]);

// Clocks go forward on Mar 14: the server keeps an old group at the same UTC time, an hour later here,
// until its schedule is changed and saved with a zone.
const march = Date.UTC(2027, 2, 5, 12);
const legacy: ScheduleDraft = {
  recurrence: 'weekly', reminderLeadHours: null,
  ...editableSchedule({ ...stored, time_zone: null, anchor_weekday: 1, anchor_hour: 1 }, 'America/New_York', new Date(march)),
};
const opens = (draft: ScheduleDraft) => whatHappensNext({ draft, people: 2, now: march, mode: 'manage' }).slice(0, 2).map(r => r.title);
assert.deepEqual(opens(legacy), ['Sun, Mar 7 at 8 PM', 'Sun, Mar 14 at 9 PM']);
assert.deepEqual(opens({ ...legacy, anchor: { ...legacy.anchor, weekday: 1 } }), ['Mon, Mar 8 at 8 PM', 'Mon, Mar 15 at 8 PM']);
// Changed and put back: nothing is saved, so it is an old group again.
assert.deepEqual(opens({ ...legacy, anchor: { ...legacy.anchor } }), opens(legacy));

// The group page's line.
const line = (over: object, zone = 'Europe/London') => scheduleLine({ ...stored, ...over }, zone, at);
assert.equal(line({}), 'Opens Sundays at 8 PM');
assert.equal(line({ time_zone: null, anchor_weekday: 1, anchor_hour: 1 }, 'America/New_York'), 'Opens Sundays at 8 PM');
assert.equal(line({ recurrence_interval: 'monthly', anchor_day_of_month: 1 }), 'Opens on the 1st at 8 PM');
assert.equal(line({ recurrence_interval: 'monthly', anchor_day_of_month: 31, anchor_minute: 30 }), 'Opens on the last day at 8:30 PM');
assert.equal(line({ recurrence_interval: 'yearly', anchor_month: 1, anchor_day: 1 }), 'Opens January 1 at 8 PM');
assert.equal(line({ recurrence_paused_at: '2026-12-01T00:00:00Z' }), 'Paused');
assert.equal(line({ recurrence_interval: 'manual' }), '');
// Missing the day its interval needs: it never fires, so promise nothing.
assert.equal(line({ anchor_weekday: null }), '');

// A changed schedule leaves the collecting capsule its date (Jan 8); the new days start after it.
const collecting = Date.UTC(2027, 0, 8, 12);
assert.deepEqual(
  whatHappensNext({ draft: monthly, people: 2, now: NOW, mode: 'manage', collecting, changed: true }).map(r => r.title),
  ['Fri, Jan 8 at 12 PM', 'Wed, Feb 3 at 12 PM', 'And so on']);
// Nothing collecting and the schedule changed (Off turned to repeating): the server starts one within a minute.
assert.deepEqual(whatHappensNext({ draft: monthly, people: 2, now: NOW, mode: 'manage', changed: true }).slice(0, 2), [
  { title: 'Within a minute of saving', sub: 'A capsule starts', now: true },
  { title: 'Sun, Jan 3 at 12 PM', sub: 'It opens and the next one starts', now: false },
]);
// Running but with nothing collecting: there is no "this month" to open.
assert.equal(whatHappensNext({ draft: monthly, people: 2, now: NOW, mode: 'manage' })[0].sub, 'The next capsule starts');

// The summaries under the sheets' choices.
assert.deepEqual(daySummary(monthly, NOW, 'new'), { title: 'First one starts right away', sub: 'It opens Sun, Jan 3 at 12 PM' });
assert.deepEqual(daySummary(monthly, NOW, 'manage'), { title: 'Next one opens Sun, Jan 3 at 12 PM', sub: 'Changes start with the next capsule' });
assert.deepEqual(daySummary(monthly, NOW, 'manage', collecting, true),
  { title: 'After this one, opens Wed, Feb 3 at 12 PM', sub: 'Changes start with the next capsule' });
assert.deepEqual(daySummary(monthly, NOW, 'manage', null, true),
  { title: 'A capsule starts within a minute of saving', sub: 'It opens Sun, Jan 3 at 12 PM' });
assert.deepEqual(reminderSummary(monthly, NOW), { title: 'Reminder goes out Sat, Jan 2', sub: '1 day before it opens' });
assert.equal(reminderSummary(monthly, NOW, collecting).title, 'Reminder goes out Thu, Jan 7');
assert.deepEqual(reminderSummary(draft({ reminderLeadHours: null }), NOW),
  { title: 'No reminder', sub: 'Capsules open without a heads-up' });
// Too late to warn about the next one: show the following one's date.
assert.equal(reminderSummary(withAnchor({ dayOfMonth: 24 }, { reminderLeadHours: 168 }), NOW).title, 'Reminder goes out Sun, Jan 17');
// Paused: turning it back on starts one at once, unless one is still collecting.
assert.equal(pausedNote(monthly, NOW),
  'No capsules start by themselves. Turn it back on today and one starts right away, opening Sun, Jan 3. Missed months aren’t made up.');
assert.match(pausedNote(draft({ recurrence: 'weekly' }), NOW), /Missed weeks/);
assert.equal(pausedNote(monthly, NOW, collecting), 'No new capsules start. The one collecting now still opens Fri, Jan 8.');

// What Save sends. A rename must not carry the schedule or the reminder.
const saved = { name: 'Hikers', draft: monthly };
const patch = (d: ScheduleDraft, name = 'Hikers', from = saved) => groupPatch(from, { name, draft: d });
assert.deepEqual(patch(monthly), {});
assert.deepEqual(patch(monthly, 'Sunday Hikers '), { name: 'Sunday Hikers' });
assert.deepEqual(patch(draft({ reminderLeadHours: null })), { reminderLeadHours: null });
// The zone goes with a schedule change and never without one.
assert.deepEqual(patch(withAnchor({ dayOfMonth: 4 })), { recurrence: 'monthly', anchor: { ...anchor, dayOfMonth: 4 }, timeZone: 'UTC' });
assert.deepEqual(patch(withAnchor({ hour: 21 })), { recurrence: 'monthly', anchor: { ...anchor, hour: 21 }, timeZone: 'UTC' });
// A weekday picked while trying Weekly, then back to Monthly, changes nothing.
assert.equal(scheduleChanged(monthly, withAnchor({ weekday: 5 })), false);
// Turning it off drops the reminder and sends no anchor.
assert.deepEqual(patch(draft({ recurrence: 'manual' })), { recurrence: 'manual', reminderLeadHours: null });
const off = { name: 'Hikers', draft: draft({ recurrence: 'manual', reminderLeadHours: null }) };
assert.deepEqual(patch(withAnchor({ dayOfMonth: 9 }, { recurrence: 'manual' }), 'Hikers', off), {});

console.log('groupSchedule: all assertions passed');
