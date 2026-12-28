import assert from 'node:assert/strict';
import { EXPORT_CANCELLED, exportFiles, exportLeftOut, runExport, type ExportFile } from './exportRun';

/** A fake store. `answers[key]` is what each download of it does, in turn; 'drop' throws. */
function world(files: ExportFile[], answers: Record<string, (number | 'drop')[]> = {}, unsignable: string[] = []) {
  const log = { signs: [] as string[][], got: [] as string[], removed: [] as string[], events: [] as string[] };
  let n = 0;
  return {
    log,
    files,
    sign: async (keys: string[]) => {
      log.signs.push(keys);
      log.events.push(`sign ${keys.length}`);
      n++;
      return Object.fromEntries(keys.filter(k => !unsignable.includes(k)).map(k => [k, `${k}?v${n}`]));
    },
    download: async (url: string, file: ExportFile) => {
      log.got.push(url);
      log.events.push('get');
      const answer = answers[file.key]?.shift() ?? 200;
      if (answer === 'drop') throw new Error('connection lost');
      return answer;
    },
    remove: async (file: ExportFile) => { log.removed.push(file.filename); },
    onProgress: (_done: number, _total: number) => {},
    shouldCancel: () => false,
  };
}

const many = (n: number): ExportFile[] =>
  exportFiles(Array.from({ length: n }, (_, i) => ({ mediaType: 'photo', storage_key: `k${i + 1}` })));

async function main() {
  // A dual photo's second shot is part of the capsule; it sorts beside its first.
  assert.deepEqual(exportFiles([
    { mediaType: 'photo', storage_key: 'a', altStorageKey: 'a2' },
    { mediaType: 'video', storage_key: 'v', altStorageKey: null },
    { mediaType: 'photo', storage_key: 'c' },
  ]), [
    { key: 'a', filename: '001.jpg' },
    { key: 'a2', filename: '001-b.jpg' },
    { key: 'v', filename: '002.mp4' },
    { key: 'c', filename: '003.jpg' },
  ]);

  // Links are signed per batch, right before it downloads, so none goes stale in a long export.
  let w = world(many(45));
  const progress: string[] = [];
  assert.deepEqual(await runExport({ ...w, onProgress: (d, t) => progress.push(`${d}/${t}`) }), { missing: 0 });
  assert.deepEqual(w.log.signs.map(s => s.length), [20, 20, 5]);
  assert.equal(w.log.events.indexOf('sign 20', 1), 21);
  assert.equal(progress.length, 45);
  assert.equal(progress[44], '45/45');

  // An item storage won't sign is counted and said, not silently dropped or fatal.
  w = world(many(3), {}, ['k2']);
  let done = 0;
  assert.deepEqual(await runExport({ ...w, onProgress: d => { done = d; } }), { missing: 1 });
  assert.equal(done, 3);
  assert.equal(w.log.got.length, 2);

  // An expired link: one fresh one, then fine. The error body is removed first.
  w = world(many(2), { k1: [403] });
  assert.deepEqual(await runExport(w), { missing: 0 });
  assert.deepEqual(w.log.signs, [['k1', 'k2'], ['k1']]);
  assert.deepEqual(w.log.got, ['k1?v1', 'k1?v2', 'k2?v1']);
  assert.deepEqual(w.log.removed, ['001.jpg']);

  // A file that's really gone: missing, its error body not zipped, the rest carry on.
  w = world(many(3), { k2: [404, 404] });
  assert.deepEqual(await runExport(w), { missing: 1 });
  assert.deepEqual(w.log.removed, ['002.jpg', '002.jpg']);
  assert.equal(w.log.got.length, 4);

  // One dropped request recovers.
  w = world(many(2), { k1: ['drop'] });
  assert.deepEqual(await runExport(w), { missing: 0 });

  // The connection is gone: stop, rather than hand over a nearly empty zip.
  w = world(many(30), { k2: ['drop', 'drop'] });
  await assert.rejects(runExport(w), /connection lost/);
  assert.equal(w.log.got.length, 3);
  assert.deepEqual(w.log.removed, ['002.jpg', '002.jpg']);

  // A signing request that fails once is retried; twice is fatal.
  w = world(many(2));
  let fails = 1;
  const real = w.sign;
  assert.deepEqual(await runExport({ ...w, sign: k => (fails-- > 0 ? Promise.reject(new Error('sign down')) : real(k)) }), { missing: 0 });
  let calls = 0;
  await assert.rejects(runExport({ ...world(many(2)), sign: async () => { calls++; throw new Error('sign down'); } }), /sign down/);
  assert.equal(calls, 2);

  // Cancel stops before the next file.
  w = world(many(5));
  await assert.rejects(runExport({ ...w, shouldCancel: () => w.log.got.length >= 2 }), { message: EXPORT_CANCELLED });
  assert.equal(w.log.got.length, 2);
  // ...and before signing anything at all.
  w = world(many(5));
  await assert.rejects(runExport({ ...w, shouldCancel: () => true }), { message: EXPORT_CANCELLED });
  assert.equal(w.log.signs.length, 0);

  // Nothing came down: an error, not an empty zip.
  w = world(many(3), {}, ['k1', 'k2', 'k3']);
  await assert.rejects(runExport(w), { message: 'none of the files could be downloaded' });

  assert.equal(exportLeftOut(0), null);
  assert.equal(exportLeftOut(1), "1 item couldn't be downloaded, so it isn't in the zip.");
  assert.equal(exportLeftOut(3), "3 items couldn't be downloaded, so they aren't in the zip.");

  console.log('exportRun: all assertions passed');
}

main().catch(e => { console.error(e); process.exit(1); });
