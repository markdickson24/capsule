import { proGateHit } from '../../lib/proGate';

/** The upgrade sheet for a repeating schedule. */
export function recurrenceGate() {
  proGateHit({
    currentUserIsHost: true,
    guestMessage: '',
    title: 'Repeating groups come with Capsule Pro',
    ownerMessage: 'With Capsule Pro a group can start its own capsules on a schedule.',
  });
}
