// The decisions of a capsule export; the platform files supply the I/O.

export const EXPORT_CANCELLED = 'export-cancelled';

export type ExportFile = { key: string; filename: string };

const BATCH = 20;

export function exportFiles(
  photos: { mediaType: string; storage_key: string; altStorageKey?: string | null }[],
): ExportFile[] {
  return photos.flatMap((p, i) => {
    const n = String(i + 1).padStart(3, '0');
    const ext = p.mediaType === 'video' ? 'mp4' : 'jpg';
    const first = { key: p.storage_key, filename: `${n}.${ext}` };
    // A dual's second shot.
    return p.altStorageKey ? [first, { key: p.altStorageKey, filename: `${n}-b.${ext}` }] : [first];
  });
}

export async function runExport(opts: {
  files: ExportFile[];
  /** A key left out of the result can't be signed; a throw means the request failed. */
  sign: (keys: string[]) => Promise<Record<string, string>>;
  /** Returns the HTTP status; throws on a connection (or disk) failure. */
  download: (url: string, file: ExportFile) => Promise<number>;
  /** Clears whatever a failed download left behind. */
  remove?: (file: ExportFile) => Promise<unknown>;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}): Promise<{ missing: number }> {
  const { files, sign, download, remove, onProgress, shouldCancel } = opts;
  const checkCancel = () => {
    if (shouldCancel?.()) throw new Error(EXPORT_CANCELLED);
  };
  const signRetrying = async (keys: string[]) => {
    checkCancel();
    try {
      return await sign(keys);
    } catch {
      checkCancel();
      return sign(keys);
    }
  };
  const attempt = async (url: string, file: ExportFile) => {
    try {
      const status = await download(url, file);
      // A native download writes the error body to the destination.
      if (status !== 200) await remove?.(file);
      return status === 200;
    } catch (e) {
      await remove?.(file);
      throw e;
    }
  };

  let missing = 0;
  let links: Record<string, string> = {};
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    checkCancel();
    // Signed just before its batch: a long export outlives one signing.
    if (i % BATCH === 0) links = await signRetrying(files.slice(i, i + BATCH).map(f => f.key));
    let ok = false;
    const url = links[file.key];
    if (url) {
      try {
        ok = await attempt(url, file);
      } catch {
        // one more go below, on a fresh link
      }
    }
    if (!ok) {
      const fresh = (await signRetrying([file.key]))[file.key];
      // Throwing twice means the connection is gone: let it end the export.
      if (fresh) ok = await attempt(fresh, file);
    }
    if (!ok) missing++;
    onProgress?.(i + 1, files.length);
  }
  if (missing === files.length) throw new Error('none of the files could be downloaded');
  return { missing };
}

export function exportLeftOut(missing: number): string | null {
  if (missing <= 0) return null;
  return missing === 1
    ? "1 item couldn't be downloaded, so it isn't in the zip."
    : `${missing} items couldn't be downloaded, so they aren't in the zip.`;
}
