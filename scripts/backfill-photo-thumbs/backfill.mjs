// One-off maintenance for `media.thumbnail_key`, so the grid never loads more
// than a small JPEG (480px short side, quality 70):
//   photos     photos without a thumbnail
//   videos     videos without a thumbnail (first frame, rotation applied)
//   oversized  video thumbnails with a short side over 480px (raw first frames)
// Runs on macOS: resizes with `sips`, extracts frames with AVFoundation through
// frame.swift (needs `swiftc` from the Xcode command line tools). It never
// touches Supabase's render API, which bills per distinct origin image.
//
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/backfill-photo-thumbs/backfill.mjs [--dry-run] [--limit N] [--only photos|videos|oversized]
//
//   --dry-run  writes nothing; downloads and converts locally, then prints what
//              would change and the bytes saved. Run this first.
//   --limit N  stop after N rows that need work (rows already fine don't count)
//   --only X   one category
//
// Safe to re-run: a thumbnail that is already 480px or less is left alone.
// Service role bypasses RLS, so surprise-mode capsules are covered too.
//
// Nothing is overwritten or deleted. A replacement gets a new storage key, and
// the old object stays because installed apps hold signed URLs to it.
//
// PRIVACY: a superseded thumbnail stays in storage, and no later capsule,
// account or moderation deletion removes it, since those collect only the keys
// rows currently name. Removing it is a separate, approved step, and
// ./superseded-thumbs.log is the only record of what to remove: keep it. One
// line per replacement, tab-separated:
//   ISO time, media id, capsule id, old key, new key
// A line is written before the row is changed, so an interrupted run loses
// none, and some lines are for replacements that never happened. Before
// removing an old key, any cleanup MUST confirm that no media row names it in
// thumbnail_key, storage_key or alt_storage_key.

import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, SKIP_BYTES, categorize, isOversized, parseArgs, resizeArgs } from './plan.mjs';

const BUCKET = 'capsule-media';
const PAGE = 1000; // PostgREST's row cap

function die(message) {
  console.error(message);
  process.exit(1);
}

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (e) {
  die(e.message);
}
const { dryRun, limit, only } = opts;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) die('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');

const work = mkdtempSync(join(tmpdir(), 'capsule-thumbs-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

// Missing tools stop the run before anything is written.
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
try {
  run('sips', ['--version']);
} catch {
  die('Missing `sips`: this script runs on macOS.');
}
// Built before the first request: compiling blocks long enough for a pooled
// connection to go stale.
const frameBin = join(work, 'frame');
if (!only || only === 'videos') {
  try {
    run('swiftc', [join(dirname(fileURLToPath(import.meta.url)), 'frame.swift'), '-o', frameBin]);
  } catch (e) {
    die(`Cannot build the video frame extractor with \`swiftc\` (run \`xcode-select --install\`, or use --only photos).\n${e.stderr || e.message}`);
  }
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const storage = supabase.storage.from(BUCKET);
const logPath = resolve('superseded-thumbs.log');

/** Every row, keyed by id so rows added or deleted between pages shift nothing. */
async function readMedia() {
  const rows = [];
  for (let after = null; ; ) {
    let query = supabase
      .from('media')
      .select('id, capsule_id, storage_key, thumbnail_key, media_type, uploaded_at')
      .order('id', { ascending: true })
      .limit(PAGE);
    if (after) query = query.gt('id', after);
    const { data, error } = await query;
    if (error) die(`read media: ${error.message}`);
    if (!data.length) break;
    rows.push(...data);
    after = data[data.length - 1].id;
  }
  return rows.sort((a, b) => String(b.uploaded_at).localeCompare(String(a.uploaded_at)));
}

const folders = new Map();
/** Stored size from the folder listing, or undefined when unknown. */
async function storedSize(objectKey) {
  const folder = dirname(objectKey);
  if (!folders.has(folder)) {
    const sizes = new Map();
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await storage.list(folder, { limit: PAGE, offset });
      if (error || !data.length) break;
      for (const file of data) sizes.set(file.name, file.metadata?.size);
      if (data.length < PAGE) break;
    }
    folders.set(folder, sizes);
  }
  return folders.get(folder).get(basename(objectKey));
}

async function download(objectKey, file) {
  const { data, error } = await storage.download(objectKey);
  if (error) throw new Error(`download: ${error.message}`);
  const bytes = Buffer.from(await data.arrayBuffer());
  writeFileSync(file, bytes);
  return bytes.length;
}

function dimensions(file) {
  const out = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]);
  const w = Number(out.match(/pixelWidth: (\d+)/)?.[1]);
  const h = Number(out.match(/pixelHeight: (\d+)/)?.[1]);
  if (!w || !h) throw new Error('not a readable image');
  return [w, h];
}

function toThumb(src, out) {
  const size = dimensions(src);
  run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', ...resizeArgs(...size), src, '--out', out]);
  return readFileSync(out);
}

/** The new thumbnail and the bytes it saves, or null when the row is fine as it is. */
async function build(category, row, dir) {
  const out = join(dir, 'thumb.jpg');
  if (category === 'oversized') {
    const stored = await storedSize(row.thumbnail_key);
    if (stored !== undefined && stored <= SKIP_BYTES) return null;
    const src = join(dir, 'old');
    const oldBytes = await download(row.thumbnail_key, src);
    if (!isOversized(...dimensions(src))) return null;
    const bytes = toThumb(src, out);
    if (bytes.length >= oldBytes) return null;
    return { bytes, saved: oldBytes - bytes.length };
  }
  if (category === 'videos') {
    // AVFoundation picks the container by extension.
    const video = join(dir, `video${extname(row.storage_key) || '.mp4'}`);
    const frame = join(dir, 'frame.png');
    await download(row.storage_key, video);
    run(frameBin, [video, frame]);
    return { bytes: toThumb(frame, out), saved: 0 };
  }
  const src = join(dir, 'src');
  const originalBytes = await download(row.storage_key, src);
  const bytes = toThumb(src, out);
  return { bytes, saved: Math.max(0, originalBytes - bytes.length) };
}

/** Uploads to a new key and points the row at it. False if the row moved on meanwhile. */
async function publish(row, bytes) {
  const old = row.thumbnail_key;
  const thumbKey = `${row.capsule_id}/${randomUUID()}_thumb.jpg`;
  // Logged before any write: afterwards, an interruption would lose the old key.
  if (old) appendFileSync(logPath, `${[new Date().toISOString(), row.id, row.capsule_id, old, thumbKey].join('\t')}\n`);
  const up = await storage.upload(thumbKey, bytes, { contentType: 'image/jpeg' });
  if (up.error) throw new Error(`upload: ${up.error.message}`);
  // Guarded on the key that was read, so a concurrent run or deletion wins.
  const update = supabase.from('media').update({ thumbnail_key: thumbKey }).eq('id', row.id);
  const { data, error } = await (old ? update.eq('thumbnail_key', old) : update.is('thumbnail_key', null)).select('id');
  if (error) {
    // The write may have landed and only the reply been lost. Keep the object
    // unless the row is known not to name it.
    const check = await supabase.from('media').select('thumbnail_key').eq('id', row.id);
    if (check.error) throw new Error(`update: ${error.message} (left ${thumbKey}; row unreadable)`);
    if (check.data[0]?.thumbnail_key !== thumbKey) {
      await storage.remove([thumbKey]);
      throw new Error(`update: ${error.message}`);
    }
  } else if (!data.length) {
    await storage.remove([thumbKey]);
    return false;
  }
  return true;
}

const rows = await readMedia();
const candidates = rows
  .map(row => ({ row, category: categorize(row) }))
  .filter(c => c.category && (!only || c.category === only));

const stats = Object.fromEntries(CATEGORIES.map(c => [c, { done: 0, failed: 0, saved: 0, added: 0 }]));
console.log(`${rows.length} media rows, ${candidates.length} to look at${dryRun ? ' (dry run: nothing will be written)' : ''}.`);

let handled = 0;
for (const { row, category } of candidates) {
  if (handled >= limit) break;
  let dir;
  try {
    // Fresh per row, so a silent tool failure can't pick up the last row's file.
    dir = mkdtempSync(join(work, 'row-'));
    const thumb = await build(category, row, dir);
    if (!thumb) continue;
    if (!dryRun && !(await publish(row, thumb.bytes))) {
      console.log(`${row.id}: changed meanwhile, left alone`);
      continue;
    }
    handled++;
    stats[category].done++;
    stats[category].saved += thumb.saved;
    stats[category].added += thumb.bytes.length;
  } catch (e) {
    handled++;
    stats[category].failed++;
    console.error(`${row.id} (${category}): ${e.message}`);
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

const kb = bytes => `${Math.round(bytes / 1024)} KB`;
for (const category of CATEGORIES.filter(c => !only || c === only)) {
  const s = stats[category];
  const saving = category === 'videos' ? `adds ${kb(s.added)}, no stored file replaced`
    : category === 'photos' ? `grid loads ${kb(s.saved)} less than the originals`
    : `replacements are ${kb(s.saved)} smaller`;
  console.log(`${category}: ${s.done} ${dryRun ? 'would be written' : 'written'}, ${s.failed} failed; ${saving}`);
}
if (existsSync(logPath)) console.log(`superseded keys are logged in ${logPath}; keep it for a later cleanup`);
const failed = CATEGORIES.reduce((n, c) => n + stats[c].failed, 0);
if (failed) process.exitCode = 1;
