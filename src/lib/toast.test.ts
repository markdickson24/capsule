import assert from 'node:assert/strict';
import { toast } from './toast';

// A plain confirmation ("QR code saved to camera roll") stays a success toast
toast.show('Saved');
assert.equal(toast.get()?.message, 'Saved');
assert.equal(toast.get()?.kind, 'success');

// A failed mutation ("Couldn't decline — try again.") is marked as an error
toast.error("Couldn't decline — try again.");
assert.equal(toast.get()?.message, "Couldn't decline — try again.");
assert.equal(toast.get()?.kind, 'error');

// The same failure twice gets a new id, so the host re-animates it
const firstId = toast.get()!.id;
toast.error("Couldn't decline — try again.");
assert.notEqual(toast.get()!.id, firstId);

// A success after an error doesn't inherit the error look; actions still pass through (archive Undo)
const undo = { label: 'Undo', onPress: () => {} };
toast.show('Archived', undo);
assert.equal(toast.get()?.kind, 'success');
assert.equal(toast.get()?.action, undo);

// The host is told about errors too, not just successes
let notified = 0;
const unsubscribe = toast.subscribe(() => { notified += 1; });
toast.error('Export failed. Try again.');
assert.equal(notified, 1);
unsubscribe();

console.log('toast: all assertions passed');
