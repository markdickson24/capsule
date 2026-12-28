// The backfill's decisions, free of I/O and macOS tools so CI can test them
// (src/lib/backfillThumbs.test.ts).

export const THUMB_PX = 480; // keep in sync with GRID_THUMB_PX in src/lib/thumbSize.ts
export const CATEGORIES = ['photos', 'videos', 'oversized'];
// A thumbnail this small in storage isn't worth downloading to measure: there
// would be next to nothing to save. A 480px q70 JPEG is typically this size.
export const SKIP_BYTES = 40 * 1024;

/** Strict, because a mistyped `--dry-run` would otherwise write. */
export function parseArgs(argv) {
  const opts = { dryRun: false, limit: Infinity, only: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') opts.dryRun = true;
    else if (argv[i] === '--limit') {
      opts.limit = Number(argv[++i]);
      if (!Number.isInteger(opts.limit) || opts.limit < 0) throw new Error('--limit needs a whole number');
    } else if (argv[i] === '--only') {
      opts.only = argv[++i];
      if (!CATEGORIES.includes(opts.only)) throw new Error(`--only needs one of: ${CATEGORIES.join(', ')}`);
    } else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return opts;
}

/** 'oversized' is only a candidate until its pixels are measured. */
export function categorize(row) {
  if (row.media_type === 'photo') return row.thumbnail_key ? null : 'photos';
  if (row.media_type === 'video') return row.thumbnail_key ? 'oversized' : 'videos';
  return null;
}

export const isOversized = (w, h) => Math.min(w, h) > THUMB_PX;

/** sips arguments taking the short side down to THUMB_PX; none if it would upscale. */
export function resizeArgs(w, h) {
  if (!isOversized(w, h)) return [];
  return [w <= h ? '--resampleWidth' : '--resampleHeight', String(THUMB_PX)];
}
