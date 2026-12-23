// How much of the window the keyboard covers, from the frame iOS says it is
// moving to. Its height alone misses a suggestion bar arriving later.

export function keyboardOverlap(windowHeight: number, keyboardTop: number): number {
  return Math.max(0, Math.round(windowHeight - keyboardTop));
}

/** A sheet's bottom padding: 15 above an open keyboard, else its resting padding. */
export function sheetBottomPadding(keyboard: number, closed: number): number {
  return keyboard > 0 ? keyboard + 15 : closed;
}
