import assert from 'node:assert/strict';
import { takenAtFromExif, validTakenAt } from './takenAt';

const now = Date.parse('2026-12-26T12:00:00.000Z');
const read = (exif: Record<string, unknown> | null | undefined) => takenAtFromExif(exif, now);

// A recent iPhone photo carries its own zone: taken in New York in summer.
assert.equal(read({ DateTimeOriginal: '2026:07:17 22:47:05', OffsetTimeOriginal: '-04:00' }), '2026-07-18T02:47:05.000Z');
// Taken east of Greenwich, with a half-hour zone.
assert.equal(read({ DateTimeOriginal: '2026:07:17 22:47:05', OffsetTimeOriginal: '+05:30' }), '2026-07-17T17:17:05.000Z');
// An older camera writes no zone: read as wall time on this device.
const local = new Date(2026, 6, 17, 22, 47, 5).toISOString();
assert.equal(read({ DateTimeOriginal: '2026:07:17 22:47:05' }), local);
// A blank offset field is the same as none.
assert.equal(read({ DateTimeOriginal: '2026:07:17 22:47:05', OffsetTimeOriginal: '   :  ' }), local);
// A scan has only the digitized time, with its own offset.
assert.equal(read({ DateTimeDigitized: '2026:07:17 22:47:05', OffsetTimeDigitized: '+00:00' }), '2026-07-17T22:47:05.000Z');
// The original wins over the digitized time.
assert.equal(
  read({ DateTimeOriginal: '2026:07:17 10:00:00', OffsetTimeOriginal: '+00:00', DateTimeDigitized: '2026:08:01 10:00:00' }),
  '2026-07-17T10:00:00.000Z',
);
// TIFF DateTime is when the photo was last edited, so it never counts.
assert.equal(read({ DateTime: '2026:07:17 22:47:05' }), null);
// A screenshot or a saved image has no EXIF date, or no EXIF at all.
assert.equal(read({}), null);
assert.equal(read(null), null);
assert.equal(read(undefined), null);
// Some apps zero the field out; others write junk or an impossible date.
assert.equal(read({ DateTimeOriginal: '0000:00:00 00:00:00' }), null);
assert.equal(read({ DateTimeOriginal: '2026-07-17 22:47:05' }), null);
assert.equal(read({ DateTimeOriginal: '2026:13:01 10:00:00' }), null);
assert.equal(read({ DateTimeOriginal: '' }), null);
assert.equal(read({ DateTimeOriginal: 1_700_000_000 }), null);
// A zeroed original still leaves a good digitized time.
assert.equal(
  read({ DateTimeOriginal: '0000:00:00 00:00:00', DateTimeDigitized: '2026:07:17 10:00:00', OffsetTimeDigitized: '+00:00' }),
  '2026-07-17T10:00:00.000Z',
);
// A camera set to next year.
assert.equal(read({ DateTimeOriginal: '2027:07:17 10:00:00' }), null);
// A camera whose clock was never set.
assert.equal(read({ DateTimeOriginal: '1980:01:01 00:00:00' }), null);

// The last check before insert: an in-app capture passes through unchanged.
assert.equal(validTakenAt('2026-12-26T11:59:00.000Z', now), '2026-12-26T11:59:00.000Z');
assert.equal(validTakenAt('2026-12-26T12:00:00.000Z', now), '2026-12-26T12:00:00.000Z');
// Anything later than now, too old, unreadable or absent is dropped.
assert.equal(validTakenAt('2026-12-26T12:00:01.000Z', now), null);
assert.equal(validTakenAt('1970-01-01T00:00:00.000Z', now), null);
assert.equal(validTakenAt('yesterday', now), null);
assert.equal(validTakenAt(undefined, now), null);

console.log('takenAt: all assertions passed');
