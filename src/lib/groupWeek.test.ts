import assert from 'node:assert/strict';
import { collectingTitle, opensLine, photoCount, stripKeys, waitingLabel } from './groupWeek';

// The big card is named after how often the group opens.
assert.equal(collectingTitle('weekly'), 'This week');
assert.equal(collectingTitle('monthly'), 'This month');
assert.equal(collectingTitle('yearly'), 'This year');

// "Opens Sunday at 8 PM" in the device's time. Dec 24 2026 is a Thursday.
const at = (y: number, m: number, d: number, h = 20, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const now = at(2026, 12, 24, 9);
const line = (t: number) => opensLine(new Date(t).toISOString(), now);
assert.equal(line(at(2026, 12, 24)), 'Opens today at 8 PM');
assert.equal(line(at(2026, 12, 27)), 'Opens Sunday at 8 PM');
assert.equal(line(at(2026, 12, 30, 20, 30)), 'Opens Wednesday at 8:30 PM');
// A week or more away, a weekday alone would be ambiguous.
assert.equal(line(at(2026, 12, 31)), 'Opens Dec 31 at 8 PM');
assert.equal(line(at(2027, 2, 1)), 'Opens Feb 1, 2027 at 8 PM');

// Counts on the card and the rows.
assert.equal(waitingLabel(0), 'No photos yet');
assert.equal(waitingLabel(1), '1 photo waiting');
assert.equal(waitingLabel(41), '41 photos waiting');
assert.equal(photoCount(0), 'No photos');
assert.equal(photoCount(1), '1 photo');
assert.equal(photoCount(212), '212 photos');

// Thumbnails: up to four, never a blocked person's, never a video without a thumbnail.
const item = (id: string, over: object = {}) =>
  ({ id, uploader_id: 'a', media_type: 'photo', storage_key: `${id}.jpg`, thumbnail_key: `${id}-t.jpg`, ...over });
assert.deepEqual(stripKeys([
  item('1'), item('2', { uploader_id: 'blocked' }), item('3', { media_type: 'video', thumbnail_key: null }),
  item('4', { thumbnail_key: null }), item('5', { media_type: 'video' }), item('6'), item('7'),
], new Set(['blocked'])), ['1-t.jpg', '4.jpg', '5-t.jpg', '6-t.jpg']);

console.log('groupWeek: all assertions passed');
