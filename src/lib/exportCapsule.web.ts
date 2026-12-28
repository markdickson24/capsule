import { zipSync } from 'fflate';
import { EXPORT_CANCELLED, runExport, type ExportFile } from './exportRun';

export function isExportSupported(): boolean {
  return typeof document !== 'undefined';
}

/** Assemble a zip (store, no compression — media is already compressed). */
export function buildZipBlobParts(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const record: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const f of files) record[f.name] = [f.data, { level: 0 }];
  return zipSync(record);
}

export { EXPORT_CANCELLED, type ExportFile };

export async function exportCapsule(opts: {
  title: string;
  files: ExportFile[];
  sign: (keys: string[]) => Promise<Record<string, string>>;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}): Promise<{ missing: number }> {
  const { title, sign, onProgress, shouldCancel } = opts;
  const files: { name: string; data: Uint8Array }[] = [];
  const result = await runExport({
    files: opts.files,
    sign,
    download: async (url, file) => {
      const res = await fetch(url);
      if (res.status === 200) files.push({ name: file.filename, data: new Uint8Array(await res.arrayBuffer()) });
      return res.status;
    },
    onProgress,
    shouldCancel,
  });
  if (shouldCancel?.()) throw new Error(EXPORT_CANCELLED);
  const zip = buildZipBlobParts(files);
  // Browser download via an anchor element.
  const blob = new Blob([zip as BlobPart], { type: 'application/zip' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = `${sanitize(title)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
  return result;
}

function sanitize(name: string): string {
  return (name || 'capsule').replace(/[^\w\-. ]+/g, '_').trim() || 'capsule';
}
