import assert from 'node:assert/strict';
import { createUploadStore, type NewUpload } from './uploadStore';

// In-memory stand-ins for AsyncStorage and the file system.
const kv = new Map<string, string>();
const disk = new Map<string, string>();
const log: string[] = [];
let diskFull = false;
let failRemove = false;
let reports: unknown[] = [];
const tick = () => new Promise<void>(r => setImmediate(r));
const fakeKv = {
  getAllKeys: async () => [...kv.keys()],
  multiGet: async (keys: readonly string[]) => keys.map(k => [k, kv.get(k) ?? null] as [string, string | null]),
  setItem: async (k: string, v: string) => { await tick(); log.push(`set ${k}`); kv.set(k, v); },
  multiSet: async (pairs: [string, string][]) => { for (const [k, v] of pairs) kv.set(k, v); log.push('multiSet'); },
  removeItem: async (k: string) => { log.push(`del ${k}`); kv.delete(k); },
};
const fakeFs = {
  mkdir: async () => {},
  copy: async (from: string, to: string) => {
    log.push('copy');
    if (diskFull && disk.size > 2) { disk.set(to, 'trunc'); throw new Error(`No space left: ${from}`); }
    const data = disk.get(from);
    if (data === undefined) throw new Error('missing source');
    disk.set(to, data);
  },
  move: async (from: string, to: string) => { disk.set(to, disk.get(from)!); disk.delete(from); },
  exists: async (uri: string) => disk.has(uri),
  remove: async (uri: string) => {
    if (failRemove) throw new Error('busy');
    for (const k of [...disk.keys()]) if (k === uri || (uri.endsWith('/') && k.startsWith(uri))) disk.delete(k);
  },
};
const make = (root: string) => createUploadStore({ kv: fakeKv, fs: fakeFs, root, report: e => reports.push(e) });

const entry = (id: string, userId: string, uri: string, extra: Partial<NewUpload> = {}): NewUpload => ({
  id, userId, capsuleId: 'cap', uri, mediaType: 'photo', mimeType: 'image/jpeg', reencode: false, ...extra,
});

async function main() {
  disk.set('file:///tmp/a.jpg', 'A');
  disk.set('file:///tmp/alt.jpg', 'ALT');
  disk.set('file:///tmp/b.mov', 'B');
  const store = make('file:///c1/pending-uploads/');

  // A dual shot for two capsules, plus a second user's video.
  const added = await store.add([
    entry('t1', 'u1', 'file:///tmp/a.jpg', { altUri: 'file:///tmp/alt.jpg' }),
    entry('t2', 'u1', 'file:///tmp/a.jpg', { altUri: 'file:///tmp/alt.jpg', capsuleId: 'cap2' }),
  ]);
  await store.add([entry('t3', 'u2', 'file:///tmp/b.mov', { mediaType: 'video' })]);
  // The capture time has to outlive an app kill, or a late upload loses it.
  await store.add([entry('t4', 'u3', 'file:///tmp/a.jpg', { takenAt: '2026-12-01T10:00:00.000Z' })]);
  assert.equal((await make('file:///c1/pending-uploads/').load('u3'))[0].takenAt, '2026-12-01T10:00:00.000Z');
  await store.remove('u3', 't4');
  // Records go in before any copy, so a kill never leaves an unnamed file.
  assert.ok(log.indexOf('multiSet') < log.indexOf('copy'));
  // One shot into two capsules keeps one local file; names are relative and keep the extension.
  assert.equal(added[0].file, added[1].file);
  assert.equal(added[0].file, 'u1/t1.jpg');
  assert.equal(added[0].altFile, 'u1/t1_alt.jpg');
  assert.ok(kv.has('upload:v1:u1:t1') && kv.has('upload:v1:u2:t3'));
  assert.ok(!kv.get('upload:v1:u1:t1')!.includes('file:///'));
  assert.ok(![...disk.keys()].some(k => k.endsWith('.part')));

  // An app update moves the container: records still resolve, and each user sees only their own.
  for (const [k, v] of [...disk]) if (k.startsWith('file:///c1/')) { disk.delete(k); disk.set(k.replace('c1', 'c2'), v); }
  const moved = make('file:///c2/pending-uploads/');
  const mine = await moved.load('u1');
  assert.deepEqual(mine.map(r => r.id), ['t1', 't2']);
  assert.equal(disk.get(moved.uriOf(mine[0].file)), 'A');
  assert.deepEqual((await moved.load('u2')).map(r => r.id), ['t3']);

  // One corrupt value costs only itself: key and files stay, a count is reported.
  kv.set('upload:v1:u1:bad', '{not json');
  reports = [];
  assert.equal((await moved.load('u1')).length, 2);
  assert.ok(kv.has('upload:v1:u1:bad'));
  assert.equal(reports.length, 1);
  kv.delete('upload:v1:u1:bad');

  // A shared file survives until the last record naming it goes.
  await moved.remove('u1', 't1');
  assert.ok(disk.has(moved.uriOf('u1/t1.jpg')) && disk.has(moved.uriOf('u1/t1_alt.jpg')));
  await moved.remove('u1', 't2');
  assert.ok(!disk.has(moved.uriOf('u1/t1.jpg')) && !disk.has(moved.uriOf('u1/t1_alt.jpg')));
  assert.equal(await fakeFs.exists(moved.uriOf('u2/t3.mov')), true);

  // A removal interrupted after the done mark is finished at the next load.
  failRemove = true;
  await assert.rejects(moved.remove('u2', 't3'));
  assert.equal(JSON.parse(kv.get('upload:v1:u2:t3')!).done, true);
  failRemove = false;
  assert.deepEqual(await moved.load('u2'), []);
  assert.ok(!kv.has('upload:v1:u2:t3') && !disk.has(moved.uriOf('u2/t3.mov')));

  // A slow update queued before a removal must not bring the key back, nor one queued after it.
  disk.set('file:///tmp/c.jpg', 'C');
  await moved.add([entry('t4', 'u1', 'file:///tmp/c.jpg')]);
  const slow = moved.update('u1', 't4', r => ({ ...r, uploaded: { main: { key: 'k', size: 1 } } }));
  const gone = moved.remove('u1', 't4');
  const late = moved.update('u1', 't4', r => ({ ...r, refusal: 'full' }));
  await Promise.all([slow, gone, late]);
  assert.ok(!kv.has('upload:v1:u1:t4'));

  // A record whose main file vanished is dropped and reported; a missing alt is just left out.
  disk.set('file:///tmp/d.jpg', 'D');
  await moved.add([
    entry('t5', 'u1', 'file:///tmp/d.jpg'),
    entry('t6', 'u1', 'file:///tmp/c.jpg', { altUri: 'file:///tmp/alt.jpg' }),
  ]);
  disk.delete(moved.uriOf('u1/t5.jpg'));
  disk.delete(moved.uriOf('u1/t6_alt.jpg'));
  reports = [];
  const left = await moved.load('u1');
  assert.deepEqual(left.map(r => [r.id, r.altFile]), [['t6', undefined]]);
  assert.ok(!kv.has('upload:v1:u1:t5'));
  assert.equal(reports.length, 1);

  // Disk full half way: everything this call made is removed and it rejects.
  const keysBefore = [...kv.keys()].sort();
  const filesBefore = [...disk.keys()].sort();
  diskFull = true;
  await assert.rejects(moved.add([
    entry('t7', 'u1', 'file:///tmp/a.jpg'),
    entry('t8', 'u1', 'file:///tmp/d.jpg'),
  ]));
  diskFull = false;
  assert.deepEqual([...kv.keys()].sort(), keysBefore);
  assert.deepEqual([...disk.keys()].sort(), filesBefore);

  // A load started during an add waits for it, so it never drops a record whose copy is in flight.
  const both = Promise.all([moved.add([entry('t9', 'u3', 'file:///tmp/a.jpg')]), moved.load('u3')]);
  assert.deepEqual((await both)[1].map(r => r.id), ['t9']);

  // Account deletion takes every record and file of that user only.
  await moved.forget('u3');
  assert.ok(![...kv.keys()].some(k => k.startsWith('upload:v1:u3:')));
  assert.ok(![...disk.keys()].some(k => k.includes('/u3/')));
  assert.ok(kv.has('upload:v1:u1:t6'));

  console.log('uploadStore: all assertions passed');
}

main().catch(e => { console.error(e); process.exit(1); });
