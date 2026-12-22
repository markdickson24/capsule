import assert from 'node:assert/strict';
import { blockHeight, blockTiles, flipOrder, mosaicBlocks, mosaicLayout, mosaicSizes, MOSAIC_GAP } from './capsuleMosaic';

// Figma's 393pt frame: small 129, large 261.
assert.deepEqual(mosaicSizes(393), { small: 129, large: 261 });

// The pattern repeats every nine items.
assert.deepEqual(mosaicBlocks(12).map(b => b.kind), ['largeLeft', 'three', 'largeRight', 'largeLeft']);

// An empty capsule draws nothing; a brand-new one with 1 or 2 photos shows small tiles.
assert.deepEqual(mosaicBlocks(0), []);
assert.deepEqual(mosaicBlocks(2), [{ kind: 'rest', start: 0, count: 2 }]);

// Leftovers are small and left-aligned: 14 items end in a row of two.
const last = mosaicBlocks(14).at(-1)!;
assert.deepEqual(last, { kind: 'rest', start: 12, count: 2 });
assert.deepEqual(blockTiles(last, 393).map(t => [t.x, t.size]), [[0, 129], [132, 129]]);

// Every item appears exactly once, in order, and nothing leaves the screen, at any count and width.
for (const width of [320, 393, 430.5]) {
  for (let n = 0; n <= 40; n++) {
    const tiles = mosaicBlocks(n).flatMap(b => blockTiles(b, width));
    assert.deepEqual(tiles.map(t => t.index), Array.from({ length: n }, (_, i) => i));
    assert.ok(tiles.every(t => t.x >= 0 && t.x + t.size <= width + 0.001));
  }
}

// Offsets add up, including the header, so scrolling to a far photo lands on it.
const blocks = mosaicBlocks(9);
const rows = mosaicLayout(blocks, 393, 600);
assert.deepEqual(rows.map(r => r.offset), [600, 600 + 264, 600 + 264 + 132]);
assert.equal(rows[2].length, blockHeight(blocks[2], 393) + MOSAIC_GAP);

// The reveal flips each block's large tile first.
assert.deepEqual(flipOrder(9), [0, 1, 2, 3, 4, 5, 8, 6, 7]);

console.log('capsuleMosaic: all assertions passed');
