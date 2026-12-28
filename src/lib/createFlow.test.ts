import assert from 'node:assert/strict';
import {
  MOMENTS, eventQuestion, suggestDates, initialDraft, withMoment, withEventDay, validateDraft,
  isDirty, opensLine, shortOpens, optionsSummary, inviteLimit, votingHoursFromDays,
  uploadDateProblem, uploadSuggestions,
} from './createFlow';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const now = at(2026, 12, 22, 12);
const dates = (...a: Parameters<typeof suggestDates>) => suggestDates(...a).map(s => s.date);

// Step 1's cards, in the spec's order.
assert.deepEqual(MOMENTS.map(m => m.key), ['wedding', 'vacation', 'party', 'milestone', 'baby', 'general']);
assert.equal(MOMENTS[1].label, 'Trip');
assert.equal(MOMENTS[5].hint, 'You pick the date');
assert.equal(eventQuestion('vacation'), 'When do you get back?');
assert.equal(eventQuestion('general'), null);

// Figma's case: a wedding on Saturday Dec 26 2026.
assert.deepEqual(dates('wedding', at(2026, 12, 26), now), [
  at(2026, 12, 27, 9), at(2027, 1, 2, 19), at(2027, 1, 26, 19), at(2027, 12, 26, 19),
]);
assert.equal(suggestDates('wedding', at(2026, 12, 26), now)[0].caption, 'The morning after the wedding');
// A trip ending Jan 31: a month later is the last day of February, not March.
assert.deepEqual(suggestDates('vacation', at(2027, 1, 31), now)[2].date, at(2027, 2, 28, 19));
// A leap-day birthday: the first birthday clamps to Feb 28.
assert.deepEqual(suggestDates('baby', at(2028, 2, 29), now)[0].date, at(2029, 2, 28, 9));
// The party was two weeks ago: the next-morning and week-after dates are gone.
assert.deepEqual(dates('party', at(2026, 12, 8), now), [at(2027, 1, 8, 19), at(2027, 12, 8, 19)]);
// Something else at 11:30pm: "Tonight" rolls to tomorrow night, so it is still ahead.
const late = at(2026, 12, 22, 23, 30);
assert.deepEqual(dates('general', late, late), [
  at(2026, 12, 23, 23, 59), at(2026, 12, 23, 19), at(2026, 12, 29, 19), at(2027, 1, 22, 19),
]);

// A fresh form: wedding today, so it opens tomorrow morning.
const base = initialDraft({}, now);
assert.equal(base.occasion, 'wedding');
assert.deepEqual(base.unlockAt, at(2026, 12, 23, 9));
assert.equal(base.unlockPicked, false);
assert.deepEqual([base.votingHours, base.surprise, base.liveActivity, base.unlockMode], [48, true, true, 'time']);
// Started from a group: its unlock hours are the date, and a moment must not replace it.
const grouped = initialDraft({ title: 'Trip', group: { id: 'g', name: 'Us' }, groupUnlockHours: 24 }, now);
assert.deepEqual(grouped.unlockAt, at(2026, 12, 23, 12));
assert.equal(grouped.unlockPicked, true);
assert.equal(grouped.title, 'Trip');
assert.deepEqual(withMoment(grouped, 'baby', now).unlockAt, grouped.unlockAt);

// Changing the moment moves an untouched date, and keeps a picked one.
assert.deepEqual(withMoment(base, 'milestone', now).unlockAt, at(2027, 12, 22, 19));
const picked = { ...base, unlockAt: at(2027, 3, 3, 8), unlockPicked: true };
assert.deepEqual(withMoment(picked, 'party', now).unlockAt, at(2027, 3, 3, 8));
assert.equal(withMoment(picked, 'party', now).occasion, 'party');

// Choosing the event day keeps the selected suggestion ("a week after") selected.
const weekAfter = { ...base, unlockAt: at(2026, 12, 29, 19), unlockPicked: true };
assert.deepEqual(withEventDay(weekAfter, at(2027, 5, 1), now).unlockAt, at(2027, 5, 8, 19));
assert.deepEqual(withEventDay(weekAfter, at(2027, 5, 1), now).eventDay, at(2027, 5, 1));
// A hand-picked date stays put.
assert.deepEqual(withEventDay(picked, at(2027, 5, 1), now).unlockAt, picked.unlockAt);
// Three weeks ago: "Next morning" is past, so an untouched date takes the first
// suggestion left ("A month after").
assert.deepEqual(withEventDay(base, at(2026, 12, 1), now).unlockAt, at(2027, 1, 1, 19));

// Validation: messages, limits and order as on the old create screen.
const ok = { ...base, title: 'Wedding', unlockAt: at(2027, 1, 1) };
const v = (patch: object) => validateDraft({ ...ok, ...patch }, now);
assert.equal(v({}), null);
assert.deepEqual(v({ title: '   ' }), { title: 'Give your capsule a name.' });
assert.equal(v({ title: 'a'.repeat(100) }), null);
assert.deepEqual(v({ title: 'a'.repeat(101) }), { title: 'Name must be 100 characters or less.' });
assert.equal(v({ note: 'a'.repeat(500) }), null);
assert.deepEqual(v({ note: 'a'.repeat(501) }), { note: 'Description must be 500 characters or less.' });
assert.deepEqual(v({ unlockAt: new Date(NaN) }), { unlockAt: 'Set a valid opening date.' });
assert.deepEqual(v({ unlockAt: now }), { unlockAt: 'Opening date must be in the future.' });
assert.deepEqual(v({ startAt: at(2027, 1, 1) }), { startAt: 'Start date must be before the opening date.' });
assert.deepEqual(v({ closeAt: at(2027, 1, 1) }), { closeAt: 'Uploads deadline must be before the opening date.' });
assert.deepEqual(v({ startAt: at(2026, 12, 30), closeAt: at(2026, 12, 28) }),
  { startAt: 'Start date must be before the uploads deadline.' });
assert.deepEqual(v({ votingHours: 0 }), { votingHours: 'Voting must stay open for 1 hour to 30 days.' });
assert.deepEqual(v({ votingHours: 721 }), { votingHours: 'Voting must stay open for 1 hour to 30 days.' });
// Only the first failure, title before note before dates.
assert.deepEqual(Object.keys(v({ title: '', note: 'a'.repeat(501), unlockAt: now })!), ['title']);
assert.deepEqual(Object.keys(v({ note: 'a'.repeat(501), unlockAt: now })!), ['note']);
assert.deepEqual(Object.keys(v({ unlockAt: now, votingHours: 0 })!), ['unlockAt']);
// Together mode ignores the hidden unlock date, but still checks start vs deadline.
assert.equal(v({ unlockMode: 'proximity', unlockAt: at(2020, 1, 1) }), null);
assert.deepEqual(v({ unlockMode: 'proximity', startAt: at(2027, 2, 1), closeAt: at(2027, 1, 1) }),
  { startAt: 'Start date must be before the uploads deadline.' });

// Closing asks first only after an edit.
assert.equal(isDirty(base, base), false);
assert.equal(isDirty({ ...base, eventDay: new Date(base.eventDay) }, base), false);
assert.equal(isDirty({ ...base, title: 'x' }, base), true);
assert.equal(isDirty({ ...base, invitees: [{ id: 'u', display_name: 'U', avatar_url: null }] }, base), true);
assert.equal(isDirty({ ...base, unlockAt: at(2027, 1, 1) }, base), true);

// The Opens card: a suggestion's caption, else the distance in days.
const wed = withEventDay(base, at(2026, 12, 26), now);
assert.deepEqual(opensLine(wed, now), { title: 'Sun, Dec 27 at 9:00 AM', sub: 'The morning after the wedding' });
assert.deepEqual(opensLine({ ...wed, unlockAt: at(2026, 12, 29, 0, 5) }, now),
  { title: 'Tue, Dec 29 at 12:05 AM', sub: 'In 1 week' });
assert.equal(opensLine({ ...wed, unlockAt: at(2026, 12, 23, 15) }, now).sub, 'Tomorrow');
// Next year's date says so.
assert.equal(opensLine({ ...wed, unlockAt: at(2027, 12, 26, 19) }, now).title, 'Sun, Dec 26, 2027 at 7:00 PM');
assert.deepEqual(opensLine({ ...wed, unlockMode: 'proximity' }, now),
  { title: 'When you’re together', sub: 'Opens once everyone is in the same place' });
assert.equal(opensLine({ ...wed, unlockMode: 'both' }, now).sub, 'Then once you’re all together');

// Short form for the sealed card; it reads the real clock for the year.
const year = new Date().getFullYear();
const soon = at(year, 12, 27, 9);
assert.equal(shortOpens({ ...wed, unlockAt: soon }),
  `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][soon.getDay()]}, Dec 27 at 9:00 AM`);
assert.match(shortOpens({ ...wed, unlockAt: at(year + 5, 6, 1, 19) }), new RegExp(`Jun 1, ${year + 5} at 7:00 PM$`));
assert.equal(shortOpens({ ...wed, unlockMode: 'proximity' }), 'When you’re together');

// More options row; the countdown is only mentioned where the device can show it.
assert.equal(optionsSummary(base, true), 'Surprise · Live countdown · 2 days voting');
assert.equal(optionsSummary({ ...base, surprise: false, liveActivity: false }, true),
  'Surprise off · Live countdown off · 2 days voting');
assert.equal(optionsSummary(base, false), 'Surprise · 2 days voting');

// Free: 10 people including the owner.
assert.equal(inviteLimit(10), 9);

// A birth last month: "A month after" is gone, so an untouched date moves to
// the first suggestion left, while a hand-picked one stays.
{
  const now = new Date(2026, 11, 22, 12, 0);
  const base = initialDraft({}, now);
  const picked = new Date(2027, 2, 3, 8, 15);
  const untouched = withEventDay({ ...base, occasion: 'baby', unlockAt: new Date(2027, 0, 22, 19, 0) }, new Date(2026, 10, 1), now);
  assert.deepEqual(untouched.unlockAt, new Date(2027, 10, 1, 9, 0));
  const kept = withEventDay({ ...base, occasion: 'baby', unlockAt: picked, unlockPicked: true }, new Date(2026, 10, 1), now);
  assert.deepEqual(kept.unlockAt, picked);
}

// The custom voting field: "3" is three days; 30 is the longest.
assert.equal(votingHoursFromDays('3'), 72);
assert.equal(votingHoursFromDays('1'), 24);
assert.equal(votingHoursFromDays('30'), 720);
// Cleared, zero, too long, or a point typed on a tablet keyboard: keep the old value.
// Typing 45 used to save the 4 typed on the way and ignore the rest.
assert.equal(votingHoursFromDays('31'), 720);
assert.equal(votingHoursFromDays('45'), 720);
assert.equal(votingHoursFromDays('100'), 720);
for (const bad of ['', '0', '1.5', '-2', 'two']) assert.equal(votingHoursFromDays(bad), null);

// Upload dates for a capsule made Tue Dec 22 at 3pm that opens in a month.
{
  const t0 = at(2026, 12, 22, 15);
  const d = { ...wed, unlockAt: at(2027, 1, 22, 19), startAt: null, closeAt: null };
  const list = (kind: 'start' | 'close', draft = d, when = t0) =>
    uploadSuggestions(kind, draft, when).map(s => [s.label, s.date]);
  const why = (kind: 'start' | 'close', value: Date | null, draft: Parameters<typeof uploadDateProblem>[2] = d) =>
    uploadDateProblem(kind, value, draft, t0);

  // Planning ahead of a trip.
  assert.deepEqual(list('start'), [
    ['Tomorrow', at(2026, 12, 23, 12)], ['This weekend', at(2026, 12, 26, 12)],
    ['In 3 days', at(2026, 12, 25, 12)], ['In a week', at(2026, 12, 29, 12)],
  ]);
  // Setting a deadline.
  assert.deepEqual(list('close'), [
    ['Tomorrow', at(2026, 12, 23, 12)], ['In 3 days', at(2026, 12, 25, 12)],
    ['In a week', at(2026, 12, 29, 12)], ['In a month', at(2027, 1, 22, 12)],
  ]);
  // On a Saturday afternoon "This weekend" has passed.
  assert.equal(list('start', d, at(2026, 12, 26, 15)).some(([label]) => label === 'This weekend'), false);
  // Opens tomorrow evening: only tomorrow noon is on offer.
  assert.deepEqual(list('close', { ...d, unlockAt: at(2026, 12, 23, 19) }), [['Tomorrow', at(2026, 12, 23, 12)]]);

  // "Right away" and "When it opens" are always allowed.
  assert.equal(why('start', null), null);
  assert.equal(why('close', null), null);
  // The same minute as the opening is too late, whatever the seconds say.
  assert.equal(why('close', new Date(d.unlockAt.getTime() + 30_000)), 'Pick a time before it opens.');
  // A start picked past the opening.
  assert.equal(why('start', at(2027, 2, 1, 12)), 'Pick a time before it opens.');
  // Opens when together: the placeholder date limits nothing.
  assert.equal(why('close', at(2027, 2, 1, 12), { ...d, unlockMode: 'proximity' }), null);
  // Uploads can't open at or after they close, nor close at or before they open.
  const noon = at(2026, 12, 25, 12);
  assert.equal(why('start', noon, { ...d, closeAt: noon }), 'Pick a time before uploads close.');
  assert.equal(why('close', noon, { ...d, startAt: noon }), 'Pick a time after uploads open.');
  // Today tapped on the calendar (noon) at 3pm.
  assert.equal(why('close', at(2026, 12, 22, 12)), 'That time has already passed.');
  // Editing a capsule whose deadline has passed: leaving it as it is stays allowed.
  assert.equal(why('close', at(2026, 12, 20, 12), { ...d, closeAt: at(2026, 12, 20, 12) }), null);
  // A start in the past only means uploads are open.
  assert.equal(why('start', at(2026, 12, 20, 12)), null);
}

// A deadline picked earlier today made a capsule nobody could ever upload to.
assert.deepEqual(v({ closeAt: at(2026, 12, 22, 9) }), { closeAt: 'Uploads deadline must be in the future.' });
assert.deepEqual(v({ closeAt: now }), { closeAt: 'Uploads deadline must be in the future.' });
assert.deepEqual(v({ unlockMode: 'proximity', closeAt: at(2026, 12, 1) }),
  { closeAt: 'Uploads deadline must be in the future.' });

// Edit: a Together + date capsule whose date has passed can still be renamed,
// and so can one whose uploads deadline has passed.
const edit = (patch: object, unlockChanged: boolean) =>
  validateDraft({ ...ok, ...patch }, now, { unlockChanged });
assert.equal(edit({ unlockMode: 'both', unlockAt: at(2026, 12, 1) }, false), null);
assert.equal(edit({ unlockAt: at(2026, 12, 1) }, false), null);
assert.equal(edit({ closeAt: at(2026, 12, 1) }, false), null);
// A new past date, or a new mode over a stale one, still needs a future date.
assert.deepEqual(edit({ unlockAt: at(2026, 12, 1) }, true), { unlockAt: 'Opening date must be in the future.' });
// The other ordering checks stay.
assert.deepEqual(edit({ unlockAt: at(2026, 12, 1), closeAt: at(2026, 12, 2) }, false),
  { closeAt: 'Uploads deadline must be before the opening date.' });
assert.deepEqual(edit({ unlockAt: at(2026, 12, 1), startAt: at(2026, 12, 2) }, false),
  { startAt: 'Start date must be before the opening date.' });

console.log('createFlow: all assertions passed');
