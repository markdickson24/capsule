import assert from 'node:assert/strict';
import {
  awardsPhase, upvoteThreshold, votedProgress, joinNames, photoWinnersName, winnerMeta, closingSubtitle,
} from './awardsPhase';

const now = Date.parse('2026-12-28T12:00:00Z');
const later = '2026-12-29T09:00:00Z';
const earlier = '2026-12-28T09:00:00Z';
const base = { opened: true, closesAt: later, finalizedAt: null, now, loaded: true, liveCount: 3, winnerCount: 0 };

// A locked capsule has no awards button.
assert.equal(awardsPhase({ ...base, opened: false }), 'none');
// Just opened, voting window running.
assert.equal(awardsPhase(base), 'voting');
// Nothing suggested yet but the window is open: a member can still suggest.
assert.equal(awardsPhase({ ...base, liveCount: 0 }), 'voting');
// Window passed, cron not run yet.
assert.equal(awardsPhase({ ...base, closesAt: earlier }), 'counting');
// The exact closing instant is closed.
assert.equal(awardsPhase({ ...base, closesAt: new Date(now).toISOString() }), 'counting');
// Window passed with nothing to count: suggesting is over too.
assert.equal(awardsPhase({ ...base, closesAt: earlier, liveCount: 0 }), 'none');
// Still fetching after close: assume there is something to count.
assert.equal(awardsPhase({ ...base, closesAt: earlier, liveCount: 0, loaded: false }), 'counting');
// finalizedAt lands.
assert.equal(awardsPhase({ ...base, closesAt: earlier, finalizedAt: earlier }), 'winners');
// Winners arrive over realtime before the capsule row updates.
assert.equal(awardsPhase({ ...base, closesAt: earlier, winnerCount: 1 }), 'winners');
// Finalized but no suggestion ever reached the threshold.
assert.equal(awardsPhase({ ...base, finalizedAt: earlier, liveCount: 0 }), 'none');
// An opened capsule with no closing time never sits on "Counting votes".
assert.equal(awardsPhase({ ...base, closesAt: null }), 'voting');
assert.equal(awardsPhase({ ...base, closesAt: null, liveCount: 0, now: now + 1e11 }), 'voting');

// Half of joined members, rounded up, never zero.
assert.equal(upvoteThreshold(18), 9);
assert.equal(upvoteThreshold(5), 3);
assert.equal(upvoteThreshold(1), 1);
assert.equal(upvoteThreshold(0), 1);

// "You've voted on 2 of 3".
assert.equal(votedProgress([{ my_vote: {} }, { my_vote: {} }, { my_vote: null }]).text, "You've voted on 2 of 3");
assert.equal(votedProgress([]).total, 0);

// Winner and co-winner names.
assert.equal(joinNames(['Maya']), 'Maya');
assert.equal(joinNames(['Leo', 'Ana']), 'Leo & Ana');
assert.equal(joinNames(['Leo', 'Ana', 'Theo']), 'Leo, Ana & Theo');
const p = (ownerName: string | null, mine = false, isVideo = false) => ({ ownerName, mine, isVideo });
assert.equal(photoWinnersName([p('Maya')]), "Maya's photo");
assert.equal(photoWinnersName([p('Me', true, true)]), 'Your video');
// Uploader left the capsule, or the photo was deleted or its uploader blocked.
assert.equal(photoWinnersName([p(null)]), 'A photo');
// Two of one person's photos tie.
assert.equal(photoWinnersName([p('Maya'), p('Maya')]), "Maya's photos");
assert.equal(photoWinnersName([p('Maya'), p('Theo')]), "Maya's photo & Theo's photo");

assert.equal(winnerMeta(1, 9), '9 votes');
assert.equal(winnerMeta(1, 1), '1 vote');
assert.equal(winnerMeta(2, 5), 'Co-winners · 5 votes each');
assert.equal(winnerMeta(0, 0), 'No votes were cast');

// Sheet subtitles. Midday UTC keeps the date stable across timezones.
assert.match(closingSubtitle('voting', '2026-12-29T12:00:00Z')!, /^Voting closes Tue, Dec 29 at \d{1,2}:00\s[AP]M$/);
assert.equal(closingSubtitle('winners', '2026-12-29T12:00:00Z'), 'Voting closed Tue, Dec 29');
assert.equal(closingSubtitle('counting', earlier), 'Voting has closed');
assert.equal(closingSubtitle('voting', null), undefined);
assert.equal(closingSubtitle('winners', null), 'Voting closed');

console.log('awardsPhase: all assertions passed');
