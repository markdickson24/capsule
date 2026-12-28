// Run with: npx tsx src/lib/alertsList.test.ts
import assert from 'node:assert/strict';
import { dayOf, alertSections, subLine, votingClosingText, inviteSubtitle, isFromBlocked } from './alertsList';

// Built from local parts, so the assertions hold in any time zone.
const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();
const now = new Date(2026, 11, 22, 10, 0).getTime();
// Newer ICU puts a narrow no-break space before AM/PM.
const plain = (s: string) => s.replace(/\s/g, ' ');

// Days are calendar days: 11 last night is "Yesterday" though under 24h ago.
assert.equal(dayOf(local(2026, 12, 22, 0, 0), now), 'today');
assert.equal(dayOf(local(2026, 12, 21, 23, 59), now), 'yesterday');
assert.equal(dayOf(local(2026, 12, 21, 0, 0), now), 'yesterday');
assert.equal(dayOf(local(2026, 12, 20, 23, 59), now), 'earlier');
// Server clock slightly ahead of the phone.
assert.equal(dayOf(local(2026, 12, 22, 10, 1), now), 'today');
// Yesterday across a year boundary.
assert.equal(dayOf(local(2025, 12, 31, 12), new Date(2026, 0, 1, 9).getTime()), 'yesterday');

// An old invite still comes first, and empty sections are left out.
const item = (id: string, sent_at: string, answer = false) => ({ id, sent_at, answer });
const sections = alertSections(
  [
    item('old', local(2026, 12, 1)),
    item('early', local(2026, 12, 22, 8)),
    item('invite', local(2026, 11, 1), true),
    item('late', local(2026, 12, 22, 9)),
  ],
  n => n.answer,
  now,
);
assert.deepEqual(sections.map(s => s.title), ['Needs your answer', 'Today', 'Earlier']);
assert.deepEqual(sections.map(s => s.items.map(n => n.id)), [['invite'], ['late', 'early'], ['old']]);
assert.deepEqual(alertSections([], () => false, now), []);

// Sub line: a time today and yesterday, a date before, the year only if it differs.
assert.equal(plain(subLine('reaction', local(2026, 12, 22, 9), now)), '9:00 AM');
assert.equal(plain(subLine('reaction', local(2026, 12, 21, 21, 5), now)), '9:05 PM');
assert.equal(subLine('reaction', local(2026, 12, 20, 9), now), 'Sun, Dec 20');
assert.equal(subLine('reaction', local(2025, 12, 20, 9), now), 'Sat, Dec 20, 2025');
assert.equal(plain(subLine('unlock', local(2026, 12, 22, 9), now)), 'See what’s inside · 9:00 AM');

// Voting text must be true whenever it is read, not only when it was sent.
const closes = (ms: number) => votingClosingText(new Date(now + ms).toISOString(), now);
assert.equal(closes(2 * 3600_000 - 20_000), 'Voting closes in 2 hours in ');
assert.equal(closes(65 * 60_000), 'Voting closes in 1 hour in ');
assert.equal(closes(45 * 60_000), 'Voting closes in 45 minutes in ');
assert.equal(closes(10_000), 'Voting closes in 1 minute in ');
assert.equal(closes(3 * 86_400_000), 'Voting closes in 3 days in ');
// Weeks-old row (the reported bug).
assert.equal(closes(-14 * 86_400_000), 'Voting has closed in ');
assert.equal(closes(0), 'Voting has closed in ');
// Capsule embed missing: keep the old sentence.
assert.equal(votingClosingText(null, now), 'Voting closes in 2 hours in ');

assert.equal(inviteSubtitle('Jordan Lee'), 'Jordan invited you');
assert.equal(inviteSubtitle('jordan'), 'jordan invited you');
// Owner row not readable or nameless.
assert.equal(inviteSubtitle(null), 'You were invited');
assert.equal(inviteSubtitle('  '), 'You were invited');

const blocked = new Set(['bad']);
const from = (type: string, actor_id: string | null, owner?: string) =>
  isFromBlocked({ type, actor_id, capsules: owner ? { owner_id: owner } : null }, blocked);
// A blocked person's friend request and reaction.
assert.equal(from('friend_request', 'bad'), true);
assert.equal(from('reaction', 'bad', 'me'), true);
// Invite rows carry no actor: the capsule's owner is the sender.
assert.equal(from('invite', null, 'bad'), true);
assert.equal(from('invite', null, 'friend'), false);
assert.equal(from('invite', null), false);
// My own photos are in that capsule too: its unlock, reminder and award alerts stay.
assert.equal(from('unlock', null, 'bad'), false);
assert.equal(from('unlock_reminder', null, 'bad'), false);
assert.equal(from('superlative_won', null, 'bad'), false);
assert.equal(from('friend_request', 'friend'), false);

console.log('alertsList: all assertions passed');
