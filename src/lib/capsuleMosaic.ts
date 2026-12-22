// The capsule screen's photo grid, shared by the locked and opened states so
// tiles sit in the same place in both. Size comes only from position. Pure.
//
// It repeats every nine: large left + two small, three small, two small +
// large right. Whatever doesn't fill a block of three becomes small tiles,
// left-aligned. One block is one FlatList row.

export const MOSAIC_GAP = 3;

export type MosaicKind = 'largeLeft' | 'three' | 'largeRight' | 'rest';
export type MosaicBlock = { kind: MosaicKind; start: number; count: number };

const CYCLE: MosaicKind[] = ['largeLeft', 'three', 'largeRight'];

export function mosaicBlocks(total: number): MosaicBlock[] {
  const full = Math.floor(Math.max(0, total) / 3);
  const blocks: MosaicBlock[] = Array.from({ length: full }, (_, i) => ({ kind: CYCLE[i % 3], start: i * 3, count: 3 }));
  const rest = Math.max(0, total) - full * 3;
  if (rest > 0) blocks.push({ kind: 'rest', start: full * 3, count: rest });
  return blocks;
}

export function mosaicSizes(width: number) {
  const small = (width - MOSAIC_GAP * 2) / 3;
  return { small, large: small * 2 + MOSAIC_GAP };
}

export type TileFrame = { index: number; x: number; y: number; size: number };

/** Frames inside one block, in item order. */
export function blockTiles(block: MosaicBlock, width: number): TileFrame[] {
  const { small, large } = mosaicSizes(width);
  const step = small + MOSAIC_GAP;
  const s = block.start;
  if (block.kind === 'largeLeft') {
    return [
      { index: s, x: 0, y: 0, size: large },
      { index: s + 1, x: large + MOSAIC_GAP, y: 0, size: small },
      { index: s + 2, x: large + MOSAIC_GAP, y: step, size: small },
    ];
  }
  if (block.kind === 'largeRight') {
    return [
      { index: s, x: 0, y: 0, size: small },
      { index: s + 1, x: 0, y: step, size: small },
      { index: s + 2, x: step, y: 0, size: large },
    ];
  }
  return Array.from({ length: block.count }, (_, i) => ({ index: s + i, x: i * step, y: 0, size: small }));
}

export function blockHeight(block: MosaicBlock, width: number): number {
  const { small, large } = mosaicSizes(width);
  return block.kind === 'largeLeft' || block.kind === 'largeRight' ? large : small;
}

/** FlatList getItemLayout data: every block with its gap, under a header. */
export function mosaicLayout(blocks: MosaicBlock[], width: number, headerHeight = 0) {
  let offset = headerHeight;
  return blocks.map((block, index) => {
    const length = blockHeight(block, width) + MOSAIC_GAP;
    const row = { index, length, offset };
    offset += length;
    return row;
  });
}

/** Order the reveal flips tiles in: a block's large one first. */
export function flipOrder(total: number): number[] {
  return mosaicBlocks(total).flatMap(b =>
    b.kind === 'largeRight' ? [b.start + 2, b.start, b.start + 1] : Array.from({ length: b.count }, (_, i) => b.start + i));
}
