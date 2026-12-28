import assert from 'node:assert/strict';
import {
  isPhotoLimitError,
  isICloudPickerError,
  pickerErrorMessage,
  uploadBatchToast,
  isRlsError,
  isStorageDuplicateError,
  isMediaDuplicateError,
  refusalForCapsule,
  ICLOUD_PICKER_MESSAGE,
  PICKER_FAILED_MESSAGE,
} from './mediaErrors';

// runTask rethrows the Supabase insert error as `new Error(error.message)` (REACT-NATIVE-F)
assert.equal(isPhotoLimitError(new Error('PHOTO_LIMIT_REACHED')), true);
// A raw PostgrestError object also counts
assert.equal(isPhotoLimitError({ message: 'PHOTO_LIMIT_REACHED', code: 'P0001' }), true);
// Ordinary network/storage failures stay retryable
assert.equal(isPhotoLimitError(new Error('Upload timed out')), false);
assert.equal(isPhotoLimitError(null), false);

// The exact expo CodedError text from REACT-NATIVE-3
const icloud = new Error('The operation couldn’t be completed. (PHPhotosErrorDomain error 3164.)');
assert.equal(isICloudPickerError(icloud), true);
assert.equal(pickerErrorMessage(icloud), ICLOUD_PICKER_MESSAGE);
// Any other picker rejection gets the generic copy
assert.equal(isICloudPickerError(new Error('PHPhotosErrorDomain error 3300')), false);
assert.equal(pickerErrorMessage(new Error('boom')), PICKER_FAILED_MESSAGE);

// A clean batch is a success toast
assert.deepEqual(uploadBatchToast(1, 0, 0), { message: '1 memory added', failed: false });
// Any failure makes it an error toast, even when some items made it
assert.deepEqual(uploadBatchToast(3, 1, 0), { message: '3 memories added · 1 failed', failed: true });
assert.deepEqual(uploadBatchToast(0, 2, 0), { message: 'Upload failed. Tap it to try again.', failed: true });
// Nothing happened → no toast
assert.equal(uploadBatchToast(0, 0, 0), null);
// Whole batch bounced off the cap: the items are kept, never "lost"
assert.deepEqual(uploadBatchToast(0, 0, 2), { message: 'This capsule is full. 2 memories are kept on your phone', failed: true });
assert.deepEqual(uploadBatchToast(0, 0, 1), { message: 'This capsule is full. 1 memory is kept on your phone', failed: true });
// Some fit before the capsule filled up
assert.deepEqual(uploadBatchToast(4, 0, 1), { message: '4 memories added · 1 kept on your phone. The capsule is full', failed: true });
// The capsule stopped taking new photos while these were queued
assert.deepEqual(uploadBatchToast(0, 0, 0, 3), { message: 'This capsule is closed to new photos. 3 memories are kept on your phone', failed: true });
assert.deepEqual(uploadBatchToast(1, 0, 0, 1), { message: '1 memory added · 1 kept on your phone. The capsule is closed', failed: true });

// Storage and PostgREST both word an RLS refusal the same way
assert.equal(isRlsError(new Error('Storage 400: {"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy"}')), true);
assert.equal(isRlsError({ code: '42501', message: 'new row violates row-level security policy for table "media"' }), true);
assert.equal(isRlsError(new Error('Upload timed out')), false);

// A resumed upload whose first try landed: native body, then supabase-js error shape
assert.equal(isStorageDuplicateError('{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}'), true);
assert.equal(isStorageDuplicateError({ statusCode: '409', message: 'x' }), true);
assert.equal(isStorageDuplicateError({ message: 'The resource already exists' }), true);
assert.equal(isStorageDuplicateError('{"statusCode":"403","error":"Unauthorized","message":"jwt expired"}'), false);

// Only a primary key clash means this very item is saved
assert.equal(isMediaDuplicateError({ code: '23505', message: 'duplicate key value violates unique constraint "media_pkey"' }), true);
assert.equal(isMediaDuplicateError({ code: '23505', message: 'duplicate key value violates unique constraint "other_key"' }), false);

const now = Date.parse('2026-12-27T12:00:00Z');
const open = { contribution_start_at: null, contribution_lock_at: null };
// Deleted capsule, or the user left: no row comes back
assert.deepEqual(refusalForCapsule(null, now), { refusal: 'gone' });
// Not started yet: wait, don't fail
assert.deepEqual(refusalForCapsule({ ...open, contribution_start_at: '2026-12-28T00:00:00Z' }, now), { notBefore: Date.parse('2026-12-28T00:00:00Z') });
// Closed to new photos
assert.deepEqual(refusalForCapsule({ ...open, contribution_lock_at: '2026-12-27T11:00:00Z' }, now), { refusal: 'closed' });
// Open capsule that still refused: an ordinary, retryable failure
assert.equal(refusalForCapsule(open, now), null);

console.log('mediaErrors: all assertions passed');
