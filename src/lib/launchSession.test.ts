import assert from 'node:assert/strict';
import { fromAuthEvent, fromGetSession, LaunchAnswer } from './launchSession';

const s = { user: { id: 'me' } };
const offline = new Error('Network request failed');

// A session from any source means signed in.
assert.deepEqual(fromGetSession(s, null), { session: s });
assert.deepEqual(fromAuthEvent('INITIAL_SESSION', s), { session: s });
assert.deepEqual(fromAuthEvent('TOKEN_REFRESHED', s), { session: s });

// Nothing stored: getSession says so without an error.
assert.deepEqual(fromGetSession(null, null), { session: null });

// Offline with an expired token: the session is still stored, so this is not an answer.
assert.equal(fromGetSession(null, offline), undefined);

// A revoked or deliberate sign-out.
assert.deepEqual(fromAuthEvent('SIGNED_OUT', null), { session: null });

// INITIAL_SESSION is null for a failed refresh too.
assert.equal(fromAuthEvent('INITIAL_SESSION', null), undefined);
assert.equal(fromAuthEvent('USER_UPDATED', null), undefined);

// The stuck launch: the refresh lands, then the slower getSession reports the earlier failure.
let current: LaunchAnswer<typeof s> | undefined;
for (const answer of [
  fromAuthEvent('TOKEN_REFRESHED', s),
  fromAuthEvent('INITIAL_SESSION', s),
  fromGetSession<typeof s>(null, offline),
]) current = answer ?? current;
assert.deepEqual(current, { session: s });

console.log('launchSession: all assertions passed');
