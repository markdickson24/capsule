// Run with: npx tsx src/lib/joinPreview.test.ts
import assert from 'node:assert/strict';
import {
  CARD, GRADIENT_SHADE, LOOKUP_ERRORS, memberLine, openingLine, parseJoinPreview, PHOTO_FADE, SCAN_CONNECTION_ERROR,
} from './joinPreview';
import { paletteFor } from './homeCapsules';

const NOW = new Date(2026, 11, 22, 12, 0).getTime();
const base = { id: 'c1', title: 'Trip', owner_name: null, owner_avatar: null, member_count: '7', already_member: false, is_pending: true };

// Today's production server sends no date fields: no opening line at all.
const old = parseJoinPreview(base, NOW);
assert.deepEqual(
  [old.ownerName, old.memberCount, old.isPending, old.opensAt, old.together, old.opened, old.hasCover],
  ['Unknown', 7, true, undefined, undefined, undefined, undefined],
);
assert.equal(openingLine(old, NOW), null);

const line = (over: object) => openingLine(parseJoinPreview({ ...base, ...over }, NOW), NOW);
const at = (...d: [number, number, number, number, number]) => new Date(...d).toISOString();
// A dated capsule, in the phone's own time; the year only when it isn't this one.
assert.equal(line({ unlock_at: at(2026, 11, 27, 9, 0), unlock_mode: 'time', is_open: false }), 'Opens Sun, Dec 27 at 9:00 AM');
assert.equal(line({ unlock_at: at(2027, 0, 1, 0, 5), unlock_mode: 'time' }), 'Opens Fri, Jan 1, 2027 at 12:05 AM');
assert.equal(line({ unlock_at: at(2026, 11, 31, 15, 30), unlock_mode: 'both' }), 'Opens Thu, Dec 31 at 3:30 PM');
// Together capsules: proximity has no date; 'both' past its date only waits for people.
assert.equal(line({ unlock_at: null, unlock_mode: 'proximity' }), 'Opens when you’re together');
assert.equal(line({ unlock_at: at(2026, 11, 1, 9, 0), unlock_mode: 'both' }), 'Opens when you’re together');
// Open already, and due but not yet flipped.
assert.equal(line({ unlock_at: null, unlock_mode: 'proximity', is_open: true }), 'Already open');
assert.equal(line({ unlock_at: at(2026, 11, 22, 11, 59), unlock_mode: 'time', is_open: false }), 'Opening…');
assert.equal(parseJoinPreview({ ...base, has_cover: true }, NOW).hasCover, true);

assert.equal(memberLine(1), '1 person');
assert.equal(memberLine(7), '7 people');

// Contrast of the card's white text (WCAG, composited in sRGB like the screen does).
type RGB = number[];
const over = (top: RGB, alpha: number, under: RGB) => under.map((u, i) => top[i] * alpha + u * (1 - alpha));
const luminance = (c: RGB) => c
  .map(v => v / 255)
  .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const textContrast = (background: RGB) =>
  (luminance(over([255, 255, 255], CARD.eyebrowAlpha, background)) + 0.05) / (luminance(background) + 0.05);

function fadeAt(y: number): number {
  const { alphas, locations } = PHOTO_FADE;
  const i = Math.max(1, locations.findIndex(l => l >= y));
  const t = (y - locations[i - 1]) / (locations[i] - locations[i - 1]);
  return alphas[i - 1] + t * (alphas[i] - alphas[i - 1]);
}

// Over a white photo, wherever the first line lands: every card shape and text size.
for (const scale of [1, CARD.maxFontScale]) {
  for (const titleLines of [1, 2]) {
    for (const withOpening of [true, false]) {
      for (const lastRow of [CARD.avatar, 20 * scale]) {
        const text = scale * (CARD.eyebrowLine + titleLines * CARD.titleLine + (withOpening ? CARD.openingLine : 0));
        const content = text + CARD.titleGap + (withOpening ? CARD.openingGap : 0) + CARD.ownerGap + lastRow;
        const height = Math.max(CARD.minHeight, CARD.padTop + content + CARD.padBottom);
        const firstLine = (height - CARD.padBottom - content) / height;
        const ratio = textContrast(over([0, 0, 0], fadeAt(firstLine), [255, 255, 255]));
        assert.ok(ratio >= 4.5, `photo: ${ratio.toFixed(2)} at ${firstLine.toFixed(3)} (x${scale})`);
      }
    }
  }
}

// Without a photo, the lightest gradient stop of any palette.
const stops = new Set(Array.from({ length: 300 }, (_, i) => paletteFor(`id-${i}`).hero).flat());
for (const hex of stops) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const ratio = textContrast(over([0, 0, 0], GRADIENT_SHADE, rgb));
  assert.ok(ratio >= 4.5, `gradient ${hex}: ${ratio.toFixed(2)}`);
}

// No signal must not read as a dead invite.
assert.deepEqual(LOOKUP_ERRORS.connection, { title: 'Couldn’t load this invite', sub: 'Check your connection and try again.' });
assert.notEqual(LOOKUP_ERRORS.connection.title, LOOKUP_ERRORS.notFound.title);
// The scanner has no button: it re-arms, so scanning is the retry.
assert.deepEqual(SCAN_CONNECTION_ERROR, { title: LOOKUP_ERRORS.connection.title, sub: 'Check your connection and scan again.' });

console.log('joinPreview: all assertions passed');
