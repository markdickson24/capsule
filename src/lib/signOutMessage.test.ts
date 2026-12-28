import assert from 'node:assert/strict';
import { signOutMessage } from './signOutMessage';

// Nothing waiting: the plain question.
assert.equal(signOutMessage(0), "You'll need to sign in again to see your capsules.");
// Photos still uploading: people must know they aren't lost.
assert.match(signOutMessage(1), /1 item hasn't uploaded yet\. It stays on this phone/);
assert.match(signOutMessage(3), /3 items haven't uploaded yet\. They stay on this phone/);

console.log('signOutMessage: all assertions passed');
