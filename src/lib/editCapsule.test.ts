import assert from 'node:assert/strict';
import {
  EditRow, editOpensLine, editOptionsSummary, isEdited, movesFor, quickDates, toForm, toUpdate, votingLabel, whenLabel,
} from './editCapsule';

process.env.TZ = 'America/New_York';

const now = new Date(2026, 11, 22, 10, 0);
const row: EditRow = {
  title: 'Sam & Jo’s Wedding', description: null, unlock_mode: 'time',
  unlock_at: new Date(2026, 11, 27, 9, 0, 30).toISOString(),
  contribution_start_at: null, contribution_lock_at: new Date(2026, 11, 26, 9, 0).toISOString(),
  superlative_voting_hours: null, live_activity_enabled: null,
};
const form = toForm(row);

// Columns an old capsule never set fall back as the screen always has.
assert.equal(form.votingHours, 48);
assert.equal(form.liveActivity, true);
assert.equal(form.note, '');

// Saving an untouched form writes back what was loaded, and never surprise mode.
assert.deepEqual(toUpdate(form), { ...row, superlative_voting_hours: 48, live_activity_enabled: true });
assert.ok(!('owner_preview_locked' in toUpdate(form)));
// Text is trimmed, and an empty note is stored as null.
assert.equal(toUpdate({ ...form, title: ' Trip ', note: '   ' }).title, 'Trip');
assert.equal(toUpdate({ ...form, note: '   ' }).description, null);
// Together mode keeps a placeholder unlock_at.
assert.equal(toUpdate({ ...form, unlockMode: 'proximity' }).unlock_at, row.unlock_at);

// Nothing changed: stray spaces, or the same minute picked again.
assert.equal(isEdited({ ...form, title: `${form.title} ` }, form), false);
assert.equal(isEdited({ ...form, unlockAt: new Date(2026, 11, 27, 9, 0) }, form), false);
assert.equal(isEdited({ ...form, unlockAt: new Date(2026, 11, 27, 9, 1) }, form), true);
assert.equal(isEdited({ ...form, closeAt: null }, form), true);
assert.equal(isEdited({ ...form, liveActivity: false }, form), true);

// A date that happens to match one of Create's suggestions still counts the days.
assert.equal(editOpensLine({ ...form, unlockAt: new Date(2026, 11, 29, 19, 0) }, now).sub, 'In 7 days');
assert.equal(editOpensLine({ ...form, unlockAt: new Date(2026, 11, 23, 19, 0) }, now).sub, 'Tomorrow');
assert.equal(editOpensLine({ ...form, unlockAt: new Date(2026, 11, 22, 23, 59) }, now).sub, 'Today');
// A past date (a Together capsule's old placeholder) doesn't read as "Today".
assert.equal(editOpensLine({ ...form, unlockAt: new Date(2026, 10, 1) }, now).sub, 'That time has passed');
assert.equal(editOpensLine({ ...form, unlockMode: 'proximity' }, now).title, 'When you’re together');

// The full weekday and a year together wrapped "PM" onto a second line.
assert.equal(editOpensLine({ ...form, unlockAt: new Date(2027, 8, 29, 12, 59) }, now).title, 'Wed, Sep 29, 2027 · 12:59 PM');
assert.equal(editOpensLine({ ...form, unlockMode: 'both', unlockAt: new Date(2027, 0, 21, 19, 54) }, now).title, 'Thu, Jan 21, 2027 · 7:54 PM');
assert.equal(editOpensLine({ ...form, unlockAt: new Date(2026, 11, 30, 12, 59) }, now).title, 'Wednesday, Dec 30 · 12:59 PM');

assert.equal(movesFor(1), null);
assert.equal(movesFor(2), 'This moves the countdown for both of you.');
assert.equal(movesFor(7), 'This moves the countdown for all 7 people.');

assert.equal(votingLabel(24), '1 day');
assert.equal(votingLabel(168), '7 days');
assert.equal(votingLabel(36), '36 hours');
assert.equal(votingLabel(1), '1 hour');
assert.equal(editOptionsSummary(form, true), 'Uploads · Countdown · 2 days voting');
assert.equal(editOptionsSummary({ ...form, liveActivity: false }, true), 'Uploads · Countdown off · 2 days voting');
// No countdown to mention where the platform has none.
assert.equal(editOptionsSummary(form, false), 'Uploads · 2 days voting');

const ymdhm = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
const nine = new Date(2026, 0, 1, 9, 30);
// Jan 31: a month later is the last day of February, three months later April 30.
const fromJan = quickDates(new Date(2027, 0, 31, 12), nine);
assert.deepEqual(ymdhm(fromJan[2].date), [2027, 2, 28, 9, 30]);
assert.deepEqual(ymdhm(fromJan[3].date), [2027, 4, 30, 9, 30]);
// Across the March clock change the chosen time stays put.
const overDst = quickDates(new Date(2027, 2, 13, 12), nine);
assert.deepEqual(ymdhm(overDst[0].date), [2027, 3, 14, 9, 30]);
assert.deepEqual(ymdhm(overDst[1].date), [2027, 3, 20, 9, 30]);
// Across New Year.
assert.deepEqual(ymdhm(quickDates(now, nine)[1].date), [2026, 12, 29, 9, 30]);
assert.deepEqual(ymdhm(quickDates(now, nine)[3].date), [2027, 3, 22, 9, 30]);

assert.equal(whenLabel(new Date(2027, 0, 2, 9, 0), now), 'Sat, Jan 2 · 9:00 AM');
assert.match(whenLabel(new Date(2028, 0, 2, 9, 0), now), /2028/);

console.log('editCapsule: all assertions passed');
