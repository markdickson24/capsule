import assert from 'node:assert/strict';
import {
  atLocalNoon, clampDays, dayLabel, daySummary, dayValue, defaultAnchor, groupPatch, lockLabel, lockSummary,
  pausedNote, reminderLabel, reminderSummary, scheduleChanged, scheduleSentence, seedAnchor,
  whatHappensNext, ScheduleDraft,
} from './groupSchedule';

// Noon UTC, so the device-local day is the UTC day in any timezone the tests run in.
const NOW = Date.UTC(2026, 11, 22, 12);
const anchor = { weekday: 0, dayOfMonth: 3, month: 1, day: 3, hour: 12, minute: 0 };
const monthly: ScheduleDraft = { recurrence: 'monthly', anchor, unlockDays: 28, reminderLeadHours: 24 };
const draft = (over: Partial<ScheduleDraft>): ScheduleDraft => ({ ...monthly, ...over });
const withAnchor = (over: Partial<typeof anchor>, rest: Partial<ScheduleDraft> = {}) =>
  draft({ anchor: { ...anchor, ...over }, ...rest });
const sentence = (d: ScheduleDraft) => scheduleSentence(d).map(p => (p.accent ? `[${p.text}]` : p.text)).join('');

// The sentence under the tabs, with the words that change in accent.
assert.equal(sentence(monthly), 'Every month on [the 3rd], locked for [4 weeks].');
assert.equal(sentence(draft({ recurrence: 'weekly', unlockDays: 7 })), 'Every week on [Sunday], locked for [1 week].');
assert.equal(sentence(draft({ recurrence: 'yearly', unlockDays: 365 })), 'Every year on [January 3], locked for [1 year].');
assert.equal(sentence(withAnchor({ dayOfMonth: 31 })), 'Every month on [the last day], locked for [4 weeks].');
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

// The custom field: cleared keeps the old value, out of range is held to 1..365.
assert.equal(clampDays('', 30), 30);
assert.equal(clampDays('0', 30), 1);
assert.equal(clampDays('999', 30), 365);
assert.equal(clampDays('12', 30), 12);

// A stored group can lack the fields of intervals it never used.
assert.deepEqual(seedAnchor({ weekday: 2, hour: 5, minute: 30 }, new Date(NOW)),
  { weekday: 2, dayOfMonth: 22, month: 12, day: 22, hour: 5, minute: 30 });
assert.deepEqual(seedAnchor({}, new Date(NOW)), { weekday: 2, dayOfMonth: 22, month: 12, day: 22, hour: 9, minute: 0 });
// A new group captures the current UTC time of day.
// Made late in the evening: today's date on this device, not the UTC date that has already moved on.
const evening = defaultAnchor(new Date(2026, 11, 22, 23, 45));
assert.deepEqual([evening.weekday, evening.dayOfMonth, evening.month, evening.day], [2, 22, 12, 22]);
const first = whatHappensNext({
  draft: { recurrence: 'monthly', anchor: evening, unlockDays: 28, reminderLeadHours: null },
  people: 2, now: new Date(2026, 11, 22, 23, 45).getTime(), mode: 'new',
})[0];
assert.deepEqual([first.when, first.sub], ['Fri, Jan 22', 'Both of you are in it']);
// A new day for an old group whose stored hour is on the other side of midnight UTC.
assert.equal(atLocalNoon({ ...anchor, hour: 1, minute: 30 }, new Date(2026, 11, 22, 20)).hour, new Date(2026, 11, 22, 12).getUTCHours());

// Monthly, as in the design: reminder, start (accent), opening, the one after.
assert.deepEqual(whatHappensNext({ draft: monthly, people: 6, now: NOW, mode: 'new' }), [
  { when: 'Sat, Jan 2', title: 'Reminder', sub: 'Everyone gets a heads-up', now: false },
  { when: 'Sun, Jan 3', title: 'First capsule starts', sub: 'All 6 people are in it', now: true },
  { when: 'Sun, Jan 31', title: 'It opens', sub: 'Everyone sees it at once', now: false },
  { when: 'Wed, Feb 3', title: 'The next one starts', sub: 'And so on, every month', now: false },
]);
const titles = (d: ScheduleDraft, now = NOW) => whatHappensNext({ draft: d, people: 1, now, mode: 'manage' }).map(r => r.title);
// Manage says "Next"; alone in the group says so.
const alone = whatHappensNext({ draft: monthly, people: 1, now: NOW, mode: 'manage' })[1];
assert.equal(alone.title, 'Next capsule starts');
assert.equal(alone.sub, 'Just you for now');
// A week's notice for a start two days out has already passed.
assert.deepEqual(titles(withAnchor({ dayOfMonth: 24 }, { reminderLeadHours: 168 })),
  ['Next capsule starts', 'It opens', 'The next one starts']);
assert.deepEqual(titles(draft({ reminderLeadHours: null })), ['Next capsule starts', 'It opens', 'The next one starts']);
// A year's lock opens long after the next capsule has started.
assert.deepEqual(titles(draft({ unlockDays: 365, reminderLeadHours: null })),
  ['Next capsule starts', 'The next one starts', 'It opens']);

// Off: today only while the group is being made.
assert.deepEqual(whatHappensNext({ draft: draft({ recurrence: 'manual' }), people: 1, now: NOW, mode: 'new' }), [
  { when: 'Today', title: 'You make the group', sub: 'Just you for now', now: true },
  { when: 'Any time', title: 'Someone starts one', sub: 'Everyone joins, no invites', now: false },
  { when: 'Its date', title: 'It opens', sub: 'Everyone sees it at once', now: false },
]);
assert.deepEqual(titles(draft({ recurrence: 'manual' })), ['Someone starts one', 'It opens']);

// Short months: the last day is Feb 28, then the 31st again.
const last = withAnchor({ dayOfMonth: 31 }, { reminderLeadHours: null, unlockDays: 1 });
assert.deepEqual(whatHappensNext({ draft: last, people: 2, now: Date.UTC(2027, 1, 1, 12), mode: 'new' }).map(r => r.when),
  ['Sun, Feb 28', 'Mon, Mar 1', 'Wed, Mar 31']);
// February 29 falls back to the 28th outside leap years, and a date a year off carries its year.
const leap = withAnchor({ month: 2, day: 29 }, { recurrence: 'yearly', reminderLeadHours: null, unlockDays: 1 });
assert.deepEqual(whatHappensNext({ draft: leap, people: 2, now: Date.UTC(2027, 0, 10, 12), mode: 'new' }).map(r => r.when),
  ['Sun, Feb 28', 'Mon, Mar 1', 'Tue, Feb 29, 2028']);
assert.equal(dayLabel(new Date(Date.UTC(2027, 10, 22, 12)), NOW), 'Mon, Nov 22');
assert.equal(dayLabel(new Date(Date.UTC(2027, 11, 22, 12)), NOW), 'Wed, Dec 22, 2027');

// The summaries under the sheets' choices.
assert.deepEqual(daySummary(monthly, NOW, 'new'), { title: 'First one starts Sun, Jan 3', sub: 'It opens Sun, Jan 31' });
assert.equal(daySummary(monthly, NOW, 'manage').title, 'Next one starts Sun, Jan 3');
assert.deepEqual(lockSummary(monthly, NOW, 'new'), { title: 'The first one opens Sun, Jan 31', sub: '4 weeks after it starts' });
assert.deepEqual(reminderSummary(monthly, NOW), { title: 'Reminder goes out Sat, Jan 2', sub: '1 day before each capsule starts' });
assert.deepEqual(reminderSummary(draft({ reminderLeadHours: null }), NOW),
  { title: 'No reminder', sub: 'Capsules start without a heads-up' });
// Too late to warn about the next one: show the following one's date.
assert.equal(reminderSummary(withAnchor({ dayOfMonth: 24 }, { reminderLeadHours: 168 }), NOW).title, 'Reminder goes out Sun, Jan 17');
assert.match(pausedNote(monthly, NOW), /next one is Sun, Jan 3\. Missed months aren’t made up\./);
assert.match(pausedNote(draft({ recurrence: 'weekly' }), NOW), /Missed weeks/);

// What Save sends. A rename must not carry the schedule or the reminder.
const saved = { name: 'Hikers', draft: monthly };
const patch = (d: ScheduleDraft, name = 'Hikers', from = saved) => groupPatch(from, { name, draft: d });
assert.deepEqual(patch(monthly), {});
assert.deepEqual(patch(monthly, 'Sunday Hikers '), { name: 'Sunday Hikers' });
assert.deepEqual(patch(draft({ unlockDays: 30 })), { unlockDurationHours: 720 });
assert.deepEqual(patch(draft({ reminderLeadHours: null })), { reminderLeadHours: null });
assert.deepEqual(patch(withAnchor({ dayOfMonth: 4 })), { recurrence: 'monthly', anchor: { ...anchor, dayOfMonth: 4 } });
// A weekday picked while trying Weekly, then back to Monthly, changes nothing.
assert.equal(scheduleChanged(monthly, withAnchor({ weekday: 5 })), false);
// Turning it off drops the reminder, keeps the hidden lock length and sends no anchor.
assert.deepEqual(patch(draft({ recurrence: 'manual', unlockDays: 90 })), { recurrence: 'manual', reminderLeadHours: null });
const off = { name: 'Hikers', draft: draft({ recurrence: 'manual', reminderLeadHours: null }) };
assert.deepEqual(patch(withAnchor({ dayOfMonth: 9 }, { recurrence: 'manual' }), 'Hikers', off), {});

console.log('groupSchedule: all assertions passed');
