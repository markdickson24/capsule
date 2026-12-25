import assert from 'node:assert/strict';
import { OPENING } from './brandPaths';
import { OPENING_MS } from './openingState';
import {
  C_BIG, DRAW, PIECE_COUNT, SLIDE, TRACKS, bezierAt, cutPath, drawTime, parseCubics, slice, step,
} from './openingFrames';

// The easing is pinned at both ends and symmetric when its handles are.
assert.equal(bezierAt([0.6, 0, 0.1, 1], 0), 0);
assert.equal(bezierAt([0.6, 0, 0.1, 1], 1), 1);
assert.ok(Math.abs(bezierAt([0.3, 0, 0.7, 1], 0.5) - 0.5) < 1e-6);

// Native interpolation needs ascending input over the whole 2800ms clock.
for (const t of [...Object.values(TRACKS), step(0, 1, DRAW.from)]) {
  assert.equal(t.inputRange.length, t.outputRange.length);
  assert.equal(t.inputRange[0], 0);
  assert.equal(t.inputRange[t.inputRange.length - 1], OPENING_MS);
  t.inputRange.forEach((v, i) => assert.ok(i === 0 || v >= t.inputRange[i - 1]));
}
// The C starts centred and big, and ends exactly on the wordmark's C.
assert.equal(TRACKS.slide.outputRange[0], SLIDE);
assert.equal(TRACKS.slide.outputRange.at(-1), 0);
assert.ok(Math.abs(TRACKS.cScale.outputRange.at(-1)! * C_BIG - 1) < 1e-12);
assert.equal(TRACKS.word.outputRange.at(-1), 0);
assert.ok(Math.abs(OPENING.group.x + OPENING.group.width / 2 + SLIDE - OPENING.frame.width / 2) < 0.01);

const [first] = parseCubics(OPENING.c.path);
assert.deepEqual(first[0], { x: 35.5707, y: 23.0764 });
assert.equal(parseCubics(OPENING.c.path).length, 3);
assert.deepEqual(slice(first, 0, 1), first);

const pieces = cutPath(OPENING.c.path, PIECE_COUNT, OPENING.c.stroke, C_BIG);
assert.equal(pieces.length, PIECE_COUNT);
// No gaps: each piece starts where the one before it ends.
pieces.forEach((p, i) => {
  if (i === 0) return;
  const end = pieces[i - 1].curves.at(-1)![3];
  const start = p.curves[0][0];
  assert.ok(Math.hypot(end.x - start.x, end.y - start.y) < 0.02, `gap before piece ${i}`);
});
// The ends are the path's own ends.
const whole = parseCubics(OPENING.c.path);
const last = pieces.at(-1)!.curves.at(-1)![3];
assert.ok(Math.hypot(last.x - whole[2][3].x, last.y - whole[2][3].y) < 0.02);
// Each box holds its whole stroke, on whole points, so nothing is clipped.
for (const p of pieces) {
  assert.ok(Object.values(p.box).every(Number.isInteger));
  const r = (OPENING.c.stroke / 2) * C_BIG;
  for (const pt of p.curves.flatMap(c => [c[0], c[3]])) {
    assert.ok(pt.x * C_BIG - r >= p.box.left && pt.x * C_BIG + r <= p.box.left + p.box.width);
    assert.ok(pt.y * C_BIG - r >= p.box.top && pt.y * C_BIG + r <= p.box.top + p.box.height);
  }
}
// Appear in order, within the draw window.
pieces.forEach((p, i) => assert.ok(i === 0 || p.at >= pieces[i - 1].at));
assert.equal(pieces[0].at, DRAW.from);
assert.ok(pieces.at(-1)!.at <= DRAW.to);
assert.equal(drawTime(1), DRAW.to);

console.log('openingFrames: all assertions passed');
