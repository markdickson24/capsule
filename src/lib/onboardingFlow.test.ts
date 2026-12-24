import assert from 'node:assert/strict';
import { countdownParts, displayTitle, MOMENT_GRADIENTS, momentAfterTyping, quickDates } from './onboardingFlow';
import { GENERAL_MOMENT, MOMENTS } from './onboardingMoments';

const wedding = MOMENTS[0];

// Every moment the rail offers has a background.
for (const m of MOMENTS) assert.equal(MOMENT_GRADIENTS[m.occasion].length, 3, m.occasion);

// Typed words beat the seed, verbatim; clearing them falls back.
assert.equal(displayTitle('', wedding), 'The Wedding Capsule');
assert.equal(displayTitle('   ', wedding), 'The Wedding Capsule');
assert.equal(displayTitle("jo's 30th!!", wedding), "jo's 30th!!");

// Typing on the untouched default is free text; a tapped moment stays; focus alone changes nothing.
assert.equal(momentAfterTyping(wedding, false, 'Lake week', GENERAL_MOMENT), GENERAL_MOMENT);
assert.equal(momentAfterTyping(wedding, true, 'Lake week', GENERAL_MOMENT), wedding);
assert.equal(momentAfterTyping(wedding, false, '', GENERAL_MOMENT), wedding);
// The switch keeps the words.
assert.equal(displayTitle('Lake week', momentAfterTyping(wedding, false, 'Lake week', GENERAL_MOMENT)), 'Lake week');

// Countdown: two digits at least, three for a far date, never negative.
const now = new Date(2026, 11, 22, 9, 41);
assert.deepEqual(countdownParts(new Date(2027, 0, 12, 18, 0), now), { days: '21', hrs: '08', min: '19' });
assert.equal(countdownParts(new Date(2027, 11, 22, 9, 41), now).days, '365');
assert.deepEqual(countdownParts(new Date(2026, 0, 1), now), { days: '00', hrs: '00', min: '00' });

// Quick picks keep the chosen time of day.
const six = new Date(2030, 0, 1, 18, 5);
const picks = (today: Date) => quickDates(today, six).map(p => [p.date.getFullYear(), p.date.getMonth() + 1, p.date.getDate(), p.date.getHours(), p.date.getMinutes()]);
assert.deepEqual(picks(now), [[2026, 12, 23, 18, 5], [2026, 12, 29, 18, 5], [2027, 1, 22, 18, 5], [2027, 3, 22, 18, 5]]);
// Jan 31 + 1 month is the end of February, not March.
assert.deepEqual(picks(new Date(2027, 0, 31, 9))[2], [2027, 2, 28, 18, 5]);
// Nov 30 + 3 months, into a leap February.
assert.deepEqual(picks(new Date(2027, 10, 30, 9))[3], [2028, 2, 29, 18, 5]);

console.log('onboardingFlow: all assertions passed');
