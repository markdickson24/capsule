// When a photo or video was taken (media.taken_at). No date is better than a
// wrong one: playback falls back to the upload time.

// A camera with an unset clock writes 1970 or 1980.
const OLDEST = Date.UTC(1990, 0, 1);

/** The date as ISO, or null when unreadable, in the future or absurdly old. */
export function validTakenAt(value: string | null | undefined, now = Date.now()): string | null {
  const t = value ? Date.parse(value) : NaN;
  return t >= OLDEST && t <= now ? new Date(t).toISOString() : null;
}

// EXIF "YYYY:MM:DD HH:MM:SS" plus an optional "+HH:MM". Without an offset it is
// wall time with no zone, so it is read as this device's time.
function exifIso(date: unknown, offset: unknown): string | null {
  const m = typeof date === 'string' && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(date);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const utc = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  // Date rolls impossible fields over (month 13, all zeros) instead of failing.
  if (utc.toISOString().slice(0, 19) !== `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`) return null;
  const z = typeof offset === 'string' && /^([+-])(\d\d):(\d\d)$/.exec(offset);
  const t = z
    ? utc.getTime() - (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3])) * 60_000
    : new Date(y, mo - 1, d, h, mi, s).getTime();
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/**
 * The capture time in a picker's EXIF dictionary. TIFF DateTime is ignored: it
 * is the edit time.
 */
export function takenAtFromExif(exif: Record<string, unknown> | null | undefined, now = Date.now()): string | null {
  if (!exif) return null;
  return validTakenAt(exifIso(exif.DateTimeOriginal, exif.OffsetTimeOriginal), now)
    ?? validTakenAt(exifIso(exif.DateTimeDigitized, exif.OffsetTimeDigitized), now);
}
