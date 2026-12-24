import { proGateHit } from '../../lib/proGate';

/** The upgrade sheet for a repeating schedule. */
export function recurrenceGate() {
  proGateHit({
    currentUserIsHost: true,
    guestMessage: '',
    title: 'Recurring groups are a Pro feature',
    ownerMessage: 'Capsule Pro unlocks auto-scheduled group capsules.',
  });
}
