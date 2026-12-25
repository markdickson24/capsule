import assert from 'node:assert/strict';
import { layoutScript } from './scriptLetters';
import { WORDMARK } from './brandPaths';

// Every title the app sets in the script has all its letters.
for (const title of [
  'Capsules', 'Alerts', 'Settings', 'Friends', 'Members', 'Edit profile', 'Edit capsule',
  'Manage group', 'New group', 'Blocked users',
]) {
  const laid = layoutScript(title);
  assert.ok(laid, `missing a letter for "${title}"`);
  assert.ok(laid.width > 0 && Number.isFinite(laid.left));
}

// A letter nobody has drawn falls back to plain text, not a gap in the word.
assert.equal(layoutScript('Quiz'), null);
assert.equal(layoutScript(''), null);

// "Capsule" set letter by letter is the logo's wordmark: same strokes, same places.
const starts = (d: string, x: number) => {
  const [, sx, sy] = /^M(-?[\d.]+) (-?[\d.]+)/.exec(d)!;
  return [Math.round((Number(sx) + x) * 10), Math.round(Number(sy) * 10)];
};
assert.deepEqual(
  layoutScript('Capsule')!.strokes.map(s => starts(s.d, s.x)),
  WORDMARK.paths.map(d => starts(d, 0)),
);

// A space separates words.
assert.ok(layoutScript('a a')!.width > layoutScript('aa')!.width);

console.log('scriptLetters: all assertions passed');
