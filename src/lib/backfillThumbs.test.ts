// The thumbnail backfill (scripts/backfill-photo-thumbs). Its decisions are
// tested everywhere; the real script is also run against a fake Supabase on
// 127.0.0.1 where its macOS tools (and ffmpeg, for fixtures) exist.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
// @ts-ignore: plain JS next to the script, no types
import * as plan from '../../scripts/backfill-photo-thumbs/plan.mjs';
import { GRID_THUMB_PX } from './thumbSize';

// The script's size is the app's.
assert.equal(plan.THUMB_PX, GRID_THUMB_PX);
// Only a video's existing thumbnail is revisited.
assert.equal(plan.categorize({ media_type: 'photo', thumbnail_key: null }), 'photos');
assert.equal(plan.categorize({ media_type: 'photo', thumbnail_key: 'k' }), null);
assert.equal(plan.categorize({ media_type: 'video', thumbnail_key: null }), 'videos');
assert.equal(plan.categorize({ media_type: 'video', thumbnail_key: 'k' }), 'oversized');
// Exactly 480 is done, so a rerun leaves it; nothing is ever upscaled.
assert.deepEqual(plan.resizeArgs(480, 853), []);
assert.deepEqual(plan.resizeArgs(300, 200), []);
assert.deepEqual(plan.resizeArgs(720, 1280), ['--resampleWidth', '480']);
assert.deepEqual(plan.resizeArgs(1280, 720), ['--resampleHeight', '480']);
// A mistyped --dry-run must stop, not write.
assert.throws(() => plan.parseArgs(['--dryrun']), /unknown argument/);
assert.throws(() => plan.parseArgs(['--limit']), /whole number/);
assert.throws(() => plan.parseArgs(['--only', 'video']), /one of/);
assert.deepEqual(plan.parseArgs(['--dry-run', '--limit', '3', '--only', 'videos']), { dryRun: true, limit: 3, only: 'videos' });

const SCRIPT = resolve(__dirname, '../../scripts/backfill-photo-thumbs/backfill.mjs');
const KEY = 'dummy-service-role-key';
type Row = { id: string; capsule_id: string; storage_key: string; thumbnail_key: string | null; media_type: string; uploaded_at: string };

function has(cmd: string, args: string[]) {
  try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch { return false; }
}

async function endToEnd() {
  const root = mkdtempSync(join(tmpdir(), 'backfill-test-'));
  const file = (name: string) => join(root, name);
  const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
  /** Noise, so sizes behave like detailed pictures. */
  const picture = (name: string, w: number, h: number, q = 2) => {
    ffmpeg('-f', 'lavfi', '-i', `nullsrc=s=${w}x${h},geq=random(1)*255:128:128`, '-frames:v', '1', '-q:v', String(q), file(name));
    return readFileSync(file(name));
  };
  const size = (bytes: Buffer) => {
    writeFileSync(file('probe.jpg'), bytes);
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file('probe.jpg')], { encoding: 'utf8' });
    return [Number(out.match(/pixelWidth: (\d+)/)![1]), Number(out.match(/pixelHeight: (\d+)/)![1])];
  };

  const photo = picture('photo.jpg', 720, 960);
  const smallPhoto = picture('small-photo.jpg', 320, 240);
  const bigThumb = picture('big.jpg', 720, 1280);
  const fineThumb = picture('fine.jpg', 480, 853);
  const tinyThumb = picture('tiny.jpg', 96, 96);
  const leanThumb = picture('lean.jpg', 482, 900, 31); // barely over 480, very compressed
  assert.ok(fineThumb.length > plan.SKIP_BYTES && leanThumb.length > plan.SKIP_BYTES);

  // A portrait clip as an iPhone stores it: landscape frames plus a rotation.
  ffmpeg('-f', 'lavfi', '-i', 'color=red:s=640x720:d=0.3', '-f', 'lavfi', '-i', 'color=blue:s=640x720:d=0.3',
    '-filter_complex', 'hstack', '-pix_fmt', 'yuv420p', file('flat.mp4'));
  ffmpeg('-display_rotation', '90', '-i', file('flat.mp4'), '-c', 'copy', file('portrait.mov'));
  const portrait = readFileSync(file('portrait.mov'));
  /** RGB of a pixel near the top, as displayed. */
  const top = (input: string) => [...execFileSync('ffmpeg', ['-v', 'error', '-i', input, '-frames:v', '1',
    '-vf', 'crop=2:2:iw/2:ih/10,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];

  // ---- fake Supabase ----
  let rows: Row[] = [];
  let objects = new Map<string, Buffer>();
  let writes: { method: string; path: string }[] = [];
  let downloads: string[] = [];
  let onUpload: (key: string) => void = () => {};
  let loseReply = false;
  let onPatch: () => 'fail' | void = () => {};

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url!, 'http://x');
      const path = decodeURIComponent(url.pathname);
      const body = Buffer.concat(chunks);
      const send = (status: number, data: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      const isList = path === '/storage/v1/object/list/capsule-media';
      if (req.method !== 'GET' && !isList) writes.push({ method: req.method!, path });

      if (path === '/rest/v1/media') {
        let found = [...rows];
        for (const [column, filter] of url.searchParams) {
          if (['select', 'order', 'limit', 'offset'].includes(column)) continue;
          const [op, ...rest] = filter.split('.');
          const value = rest.join('.');
          found = found.filter(r => {
            const actual = (r as any)[column];
            return op === 'is' ? actual === null : op === 'gt' ? actual > value : actual === value;
          });
        }
        if (req.method === 'PATCH') {
          if (onPatch() === 'fail') return send(500, { message: 'update refused' });
          for (const r of found) Object.assign(r, JSON.parse(body.toString()));
          if (loseReply) return send(500, { message: 'gateway timeout' });
          if (res.destroyed) return;
          return send(200, found.map(r => ({ id: r.id })));
        }
        const [column, direction] = (url.searchParams.get('order') ?? 'id.asc').split('.');
        found.sort((a: any, b: any) => String(a[column]).localeCompare(String(b[column])) * (direction === 'desc' ? -1 : 1));
        return send(200, found.slice(0, Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000)));
      }

      if (isList) {
        const { prefix, limit, offset } = JSON.parse(body.toString());
        const inFolder = [...objects].filter(([k]) => k.startsWith(`${prefix}/`) && !k.slice(prefix.length + 1).includes('/'));
        return send(200, inFolder.slice(offset, offset + limit)
          .map(([k, v]) => ({ name: k.slice(prefix.length + 1), metadata: { size: v.length } })));
      }
      if (req.method === 'DELETE' && path === '/storage/v1/object/capsule-media') {
        for (const k of JSON.parse(body.toString()).prefixes) objects.delete(k);
        return send(200, []);
      }
      const key = path.replace('/storage/v1/object/capsule-media/', '');
      if (req.method === 'POST') {
        assert.ok(!objects.has(key), `overwrote ${key}`);
        objects.set(key, body);
        onUpload(key);
        return send(200, { Key: key });
      }
      const stored = objects.get(key);
      if (!stored) return send(400, { statusCode: '404', message: 'Object not found' });
      downloads.push(key);
      res.end(stored);
    });
  });
  server.keepAliveTimeout = 60_000; // the script blocks while sips and the extractor run
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const supabaseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // ---- helpers ----
  let runs = 0;
  // One temp folder for every run: xcrun caches in it, and a cold one adds ~10s.
  const temp = file('tmp');
  mkdirSync(temp);
  let seeded = new Map<string, Buffer>();
  let cwd = '';
  const seed = (list: [id: string, type: 'photo' | 'video', original: Buffer | null, thumb: Buffer | null][]) => {
    objects = new Map();
    rows = list.map(([id, type, original, thumb], i) => {
      const storage_key = `cap/${id}.${type === 'photo' ? 'jpg' : 'mov'}`;
      const thumbnail_key = thumb ? `cap/${id}_thumb.jpg` : null;
      if (original) objects.set(storage_key, original);
      if (thumb) objects.set(thumbnail_key!, thumb);
      // Listed order is newest first, the order the script works in.
      return { id, capsule_id: 'cap', storage_key, thumbnail_key, media_type: type, uploaded_at: `2026-01-01T00:00:${59 - i}` };
    });
    seeded = new Map(objects);
    cwd = file(`cwd-${++runs}`);
    mkdirSync(cwd);
    onUpload = () => {};
    loseReply = false;
    onPatch = () => {};
  };
  let child: ReturnType<typeof spawn>;
  const run = async (args: string[], path = process.env.PATH!) => {
    writes = [];
    downloads = [];
    const before = new Set(readdirSync(temp));
    child = spawn(process.execPath, [SCRIPT, ...args], {
      cwd,
      env: { PATH: path, HOME: process.env.HOME, TMPDIR: temp, SUPABASE_URL: supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: KEY } as unknown as NodeJS.ProcessEnv,
    });
    let out = '';
    child.stdout!.on('data', d => (out += d));
    child.stderr!.on('data', d => (out += d));
    const code = await new Promise<number>(done => child.on('close', c => done(c!)));
    assert.ok(!out.includes(KEY), 'the service key was printed');
    // A killed process can't clean up.
    if (child.signalCode !== 'SIGKILL') assert.deepEqual(readdirSync(temp).filter(n => n.startsWith('capsule-thumbs-') && !before.has(n)), [], 'temp files left behind');
    // No original and no old thumbnail is ever removed or changed.
    for (const [key, bytes] of seeded) assert.ok(objects.get(key)?.equals(bytes), `${key} was removed or changed`);
    return { code, out };
  };
  const row = (id: string) => rows.find(r => r.id === id)!;
  const thumbOf = (id: string) => objects.get(row(id).thumbnail_key!)!;
  const log = () => (existsSync(join(cwd, 'superseded-thumbs.log')) ? readFileSync(join(cwd, 'superseded-thumbs.log'), 'utf8') : '');

  const everything = () => seed([
    ['photo', 'photo', photo, null],
    ['photo-small', 'photo', smallPhoto, null],
    ['clip', 'video', portrait, null],
    ['big', 'video', null, bigThumb],
    ['fine', 'video', null, fineThumb],
    ['tiny', 'video', null, tinyThumb],
    ['lean', 'video', null, leanThumb],
    ['done-photo', 'photo', null, bigThumb],
  ]);

  try {
    // Dry run: all three categories reported, nothing written anywhere.
    everything();
    let result = await run(['--dry-run']);
    assert.equal(result.code, 0, result.out);
    assert.deepEqual(writes, []);
    assert.equal(objects.size, seeded.size);
    assert.ok(!existsSync(join(cwd, 'superseded-thumbs.log')));
    assert.match(result.out, /photos: 2 would be written, 0 failed; grid loads [1-9]\d* KB less/);
    assert.match(result.out, /videos: 1 would be written, 0 failed; adds [1-9]\d* KB/);
    assert.match(result.out, /oversized: 1 would be written, 0 failed; replacements are [1-9]\d* KB smaller/);

    // --limit counts rows that need work.
    result = await run(['--dry-run', '--only', 'oversized', '--limit', '1']);
    assert.match(result.out, /oversized: 1 would be written/);
    assert.doesNotMatch(result.out, /photos:/);

    // The real run.
    result = await run([]);
    assert.equal(result.code, 0, result.out);
    // Photos, exactly as before: sips q70, short side 480, never upscaled.
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '--resampleWidth', '480', file('photo.jpg'), '--out', file('expected.jpg')], { stdio: 'ignore' });
    assert.ok(thumbOf('photo').equals(readFileSync(file('expected.jpg'))));
    assert.deepEqual(size(thumbOf('photo-small')), [320, 240]);
    // The rotated clip comes out portrait, the same way up as a player shows it.
    const [w, h] = size(thumbOf('clip'));
    assert.equal(w, 480);
    assert.ok(h > w, `${w}x${h}`);
    writeFileSync(file('clip-thumb.jpg'), thumbOf('clip'));
    const [wantR, , wantB] = top(file('portrait.mov'));
    const [gotR, , gotB] = top(file('clip-thumb.jpg'));
    assert.equal(gotR > gotB, wantR > wantB, 'rotated the wrong way');
    // Oversized: a new, smaller object under a new key; the old one is logged.
    assert.notEqual(row('big').thumbnail_key, 'cap/big_thumb.jpg');
    assert.equal(size(thumbOf('big'))[0], 480);
    assert.ok(thumbOf('big').length < bigThumb.length);
    assert.ok(!downloads.includes('cap/big.mov'), 're-shrinking must not download the video');
    // Time, media, capsule, old key, new key.
    const [at, ...logged] = log().trimEnd().split('\t');
    assert.ok(!Number.isNaN(Date.parse(at)));
    assert.deepEqual(logged, ['big', 'cap', 'cap/big_thumb.jpg', row('big').thumbnail_key]);
    // Already 480, tiny, and would-get-bigger thumbnails stay.
    for (const id of ['fine', 'tiny', 'lean', 'done-photo']) assert.equal(row(id).thumbnail_key, `cap/${id}_thumb.jpg`);
    assert.ok(!downloads.includes('cap/tiny_thumb.jpg'), 'listed size should have been enough');
    assert.ok(!JSON.stringify(writes).includes('DELETE'));

    // Rerun: nothing left to do.
    result = await run([]);
    assert.equal(result.code, 0, result.out);
    assert.deepEqual(writes, []);

    // Someone else changes the row between the read and the update.
    seed([['big', 'video', null, bigThumb]]);
    onUpload = () => { row('big').thumbnail_key = 'cap/someone-else.jpg'; };
    result = await run(['--only', 'oversized']);
    assert.equal(result.code, 0, result.out);
    assert.equal(row('big').thumbnail_key, 'cap/someone-else.jpg');
    assert.deepEqual([...objects.keys()], [...seeded.keys()], 'only this run\'s upload is removed');

    // Same for a row that had no thumbnail.
    seed([['photo', 'photo', photo, null]]);
    onUpload = () => { row('photo').thumbnail_key = 'cap/someone-else.jpg'; };
    await run(['--only', 'photos']);
    assert.equal(row('photo').thumbnail_key, 'cap/someone-else.jpg');
    assert.deepEqual([...objects.keys()], [...seeded.keys()]);

    // The update lands but its reply is lost: the row's object must survive.
    seed([['photo', 'photo', photo, null]]);
    loseReply = true;
    await run(['--only', 'photos']);
    assert.ok(thumbOf('photo'), 'removed an object a row names');

    // The update fails: the key is already logged, the object and row are intact.
    seed([['big', 'video', null, bigThumb]]);
    onPatch = () => 'fail';
    result = await run(['--only', 'oversized']);
    assert.equal(result.code, 1, result.out);
    assert.match(log(), /\tbig\tcap\tcap\/big_thumb\.jpg\t/);
    assert.equal(row('big').thumbnail_key, 'cap/big_thumb.jpg');
    assert.deepEqual([...objects.keys()], [...seeded.keys()]);

    // Killed after the row changed, before the reply: the old key isn't lost.
    seed([['big', 'video', null, bigThumb]]);
    onPatch = () => {
      // Apply the write as the database would, then crash the script.
      row('big').thumbnail_key = 'cap/applied.jpg';
      child.kill('SIGKILL');
      return 'fail';
    };
    await run(['--only', 'oversized']);
    assert.match(log(), /\tbig\tcap\tcap\/big_thumb\.jpg\t/);

    // A failing row doesn't stop the rest, and earlier keys are still logged.
    seed([['big', 'video', null, bigThumb], ['gone', 'photo', null, null], ['photo', 'photo', photo, null]]);
    result = await run([]);
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /gone \(photos\): download/);
    assert.ok(row('photo').thumbnail_key);
    assert.match(log(), /\tbig\tcap\tcap\/big_thumb\.jpg\t/);

    // More rows than one PostgREST response holds.
    seed(Array.from({ length: 1005 }, (_, i) => [`p${String(i).padStart(4, '0')}`, 'photo', smallPhoto, null]));
    result = await run(['--dry-run', '--only', 'photos', '--limit', '1']);
    assert.match(result.out, /1005 media rows, 1005 to look at/);

    // No swiftc: stop before touching anything, but photos still work without it.
    const bin = file('bin');
    mkdirSync(bin);
    symlinkSync('/usr/bin/sips', join(bin, 'sips'));
    seed([['photo', 'photo', photo, null]]);
    result = await run([], bin);
    assert.equal(result.code, 1);
    assert.match(result.out, /swiftc/);
    assert.deepEqual(writes, []);
    result = await run(['--only', 'photos'], bin);
    assert.equal(result.code, 0, result.out);
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

(async () => {
  if (process.platform === 'darwin' && has('swiftc', ['--version']) && has('ffmpeg', ['-version'])) await endToEnd();
  else console.log('backfillThumbs: end-to-end run skipped (needs macOS with swiftc and ffmpeg)');
  console.log('backfillThumbs: all assertions passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
