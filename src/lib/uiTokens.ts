/** Darkest grey for readable text; anything darker is decoration only. */
export const TEXT_GREY = '#888888';

export const MAX_FONT_SCALE = 1.3;

const MIN_TARGET = 44;

/** hitSlop that grows a control of this size to 44x44. */
export function hitSlopFor(width: number, height = width) {
  const x = Math.max(0, (MIN_TARGET - width) / 2);
  const y = Math.max(0, (MIN_TARGET - height) / 2);
  return { top: y, bottom: y, left: x, right: x };
}
