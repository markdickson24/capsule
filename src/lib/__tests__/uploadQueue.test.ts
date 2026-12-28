// The real queue and store over a fake phone and server that survive a relaunch.
// The kill test stops the app at every single operation, before and after it took
// effect, and expects each photo to end up in its capsule exactly once.

type Row = { id: string; capsule_id: string; uploader_id: string; storage_key: string; alt_storage_key: string | null; thumbnail_key: string | null };

const mockW = {
  root: 'file:///app1/Documents/',
  disk: new Map<string, string>(),
  kv: new Map<string, string>(),
  objects: new Map<string, string>(),
  rows: new Map<string, Row>(),
  capsules: new Map<string, { contribution_start_at: string | null; contribution_lock_at: string | null }>(),
  user: 'u1' as string | null,
  cap: Infinity,
  rowsVisible: false,
  transfers: 0,
  diskFull: false,
  offline: false,
  /** Uploads wait here when set, like a background transfer without signal. */
  held: null as null | (() => void)[],
  loseNextInsertReply: false,
  resizeFails: false,
  frameFails: false,
  toasts: [] as { message: string; action?: { label: string; onPress: () => void } }[],
  savedToPhotos: [] as string[],
  // Kill switch.
  step: 0,
  killAt: -1,
  killAfterEffect: false,
  dead: false,
};

/** One operation that leaves the JS process: the app can die right before or right after it. */
async function mockOp<T>(effect: () => T | Promise<T>): Promise<T> {
  const never = () => new Promise<never>(() => {});
  if (mockW.dead) return never();
  const n = mockW.step++;
  if (n === mockW.killAt && !mockW.killAfterEffect) { mockW.dead = true; return never(); }
  const result = await effect();
  if (n === mockW.killAt) mockW.dead = true;
  // A process that died meanwhile never hears the answer.
  return mockW.dead ? never() : result;
}

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getAllKeys: () => mockOp(() => [...mockW.kv.keys()]),
    multiGet: (keys: string[]) => mockOp(() => keys.map(k => [k, mockW.kv.get(k) ?? null])),
    setItem: (k: string, v: string) => mockOp(() => { mockW.kv.set(k, v); }),
    multiSet: (pairs: [string, string][]) => mockOp(() => { for (const [k, v] of pairs) mockW.kv.set(k, v); }),
    removeItem: (k: string) => mockOp(() => { mockW.kv.delete(k); }),
    multiRemove: (keys: string[]) => mockOp(() => { for (const k of keys) mockW.kv.delete(k); }),
  },
}));

jest.mock('expo-file-system/legacy', () => ({
  get documentDirectory() { return mockW.root; },
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  getInfoAsync: (uri: string) => mockOp(() => {
    const data = mockW.disk.get(uri);
    return data === undefined ? { exists: false } : { exists: true, size: data.length };
  }),
  makeDirectoryAsync: () => mockOp(() => {}),
  // A copy is not atomic: a kill during it leaves half a file.
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    const data = mockW.disk.get(from);
    if (data === undefined) throw new Error(`missing ${from}`);
    await mockOp(() => { mockW.disk.set(to, data.slice(0, 2)); });
    if (mockW.diskFull) throw new Error(`No space left on device: ${to}`);
    await mockOp(() => { mockW.disk.set(to, data); });
  },
  moveAsync: ({ from, to }: { from: string; to: string }) => mockOp(() => {
    mockW.disk.set(to, mockW.disk.get(from)!);
    mockW.disk.delete(from);
  }),
  deleteAsync: (uri: string) => mockOp(() => {
    for (const k of [...mockW.disk.keys()]) if (k === uri || (uri.endsWith('/') && k.startsWith(uri))) mockW.disk.delete(k);
  }),
  uploadAsync: async (url: string, uri: string) => {
    mockW.transfers += 1;
    const key = url.split('/capsule-media/')[1];
    const data = mockW.disk.get(uri);
    if (mockW.held) await new Promise<void>(r => mockW.held!.push(r));
    if (mockW.offline) throw new Error('offline');
    return mockOp(() => {
      if (mockRefused(key.split('/')[0])) {
        return { status: 400, body: '{"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy"}' };
      }
      if (mockW.objects.has(key)) return { status: 400, body: '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}' };
      mockW.objects.set(key, data!);
      return { status: 200, body: '' };
    });
  },
}));

function mockRefused(capsuleId: string) {
  const c = mockW.capsules.get(capsuleId);
  if (!c) return true;
  const now = Date.now();
  return (c.contribution_start_at && Date.parse(c.contribution_start_at) > now)
    || (c.contribution_lock_at && Date.parse(c.contribution_lock_at) <= now);
}

jest.mock('../supabase', () => ({
  getFreshAccessToken: () => mockOp(() => 'token'),
  supabase: {
    from: (table: string) => ({
      // As in Postgres: limit trigger, then RLS, then the primary key.
      insert: (row: Row) => mockOp(() => {
        if (mockW.offline) return { error: { message: 'Network request failed' } };
        if ([...mockW.rows.values()].filter(r => r.capsule_id === row.capsule_id).length >= mockW.cap) {
          return { error: { message: 'PHOTO_LIMIT_REACHED', code: 'P0001' } };
        }
        if (mockRefused(row.capsule_id) || row.uploader_id !== mockW.user) {
          return { error: { message: 'new row violates row-level security policy for table "media"', code: '42501' } };
        }
        if (mockW.rows.has(row.id)) {
          return { error: { message: 'duplicate key value violates unique constraint "media_pkey"', code: '23505' } };
        }
        mockW.rows.set(row.id, row);
        if (mockW.loseNextInsertReply) {
          mockW.loseNextInsertReply = false;
          return { error: { message: 'Network request failed' } };
        }
        return { error: null };
      }),
      select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: () => mockOp(() => {
        if (table === 'media') return { data: mockW.rowsVisible && mockW.rows.has(id) ? { id } : null, error: null };
        return { data: mockW.capsules.get(id) ?? null, error: null };
      }) }) }),
    }),
    storage: { from: () => ({
      // Surprise mode: nobody can read a locked capsule's files, so no copies.
      copy: () => mockOp(() => ({ error: { message: 'Object not found' } })),
      remove: () => { throw new Error('the queue must never delete storage files'); },
    }) },
  },
}));
jest.mock('../sessionStore', () => ({ sessionStore: { get: () => (mockW.user ? { user: { id: mockW.user } } : null) } }));
jest.mock('../uuid', () => ({ randomUUID: () => require('crypto').randomUUID() }));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));
jest.mock('../toast', () => {
  const push = (message: string, action?: any) => { mockW.toasts.push({ message, action }); };
  return { toast: { show: push, error: push } };
});
jest.mock('../imageResize', () => ({
  resizeForUpload: async (uri: string) => uri,
  makeGridThumbnail: () => mockOp(() => {
    if (mockW.resizeFails) throw new Error('resize failed');
    mockW.disk.set('file:///cache/thumb.jpg', 'thumb');
    return { uri: 'file:///cache/thumb.jpg', mimeType: 'image/jpeg' };
  }),
}));
jest.mock('expo-video-thumbnails', () => ({
  getThumbnailAsync: () => mockOp(() => {
    if (mockW.frameFails) throw new Error('no frame');
    mockW.disk.set('file:///cache/frame.jpg', 'full-size frame');
    return { uri: 'file:///cache/frame.jpg' };
  }),
}));
jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: async () => ({ granted: true }),
  saveToLibraryAsync: async (uri: string) => { mockW.savedToPhotos.push(mockW.disk.get(uri)!); },
}));
jest.mock('../../../modules/expo-video-stitcher', () => ({ probeVideo: async () => null, compressVideo: async () => null }));

type Queue = typeof import('../uploadQueue').uploadQueue;
type Entry = import('../uploadQueue').UploadEntry;

let launches = 1;
/** Start the app fresh. An update may have moved its folder. */
function launchApp(moveContainer = false): Queue {
  if (moveContainer) {
    const next = `file:///app${++launches}/Documents/`;
    for (const [k, v] of [...mockW.disk]) {
      if (k.startsWith(mockW.root)) { mockW.disk.delete(k); mockW.disk.set(next + k.slice(mockW.root.length), v); }
    }
    mockW.root = next;
  }
  mockW.dead = false;
  let queue!: Queue;
  jest.isolateModules(() => {
    require('react-native').AppState.currentState = 'active'; // the time budget only runs in the foreground
    queue = require('../uploadQueue').uploadQueue;
  });
  return queue;
}

const flush = async (rounds = 500) => { for (let i = 0; i < rounds; i++) await Promise.resolve(); };
const localFiles = () => [...mockW.disk.keys()].filter(k => k.includes('/pending-uploads/'));
const records = () => [...mockW.kv.keys()].filter(k => k.startsWith('upload:'));
const lastToast = () => mockW.toasts[mockW.toasts.length - 1]?.message;
const release = () => { const held = mockW.held!; mockW.held = null; held.forEach(r => r()); };
const spendBudget = async () => { jest.advanceTimersByTime(180_000); await flush(); };
const DAY = 86_400_000;

const photo = (capsuleId = 'c1', extra: Partial<Entry> = {}): Entry =>
  ({ capsuleId, uri: 'file:///cache/shot.jpg', mediaType: 'photo', ...extra });

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(mockW, {
    user: 'u1', cap: Infinity, rowsVisible: false, transfers: 0, diskFull: false, offline: false, held: null,
    loseNextInsertReply: false, resizeFails: false, frameFails: false, toasts: [], savedToPhotos: [], step: 0, killAt: -1, killAfterEffect: false, dead: false,
    disk: new Map([
      ['file:///cache/shot.jpg', 'SHOT-DATA'], ['file:///cache/alt.jpg', 'ALT-DATA'],
      ['file:///cache/two.jpg', 'TWO-DATA'], ['file:///cache/clip.mov', 'CLIP-DATA'],
    ]),
    capsules: new Map(['c1', 'c2'].map(id => [id, { contribution_start_at: null, contribution_lock_at: null }])),
  });
  mockW.kv.clear(); mockW.objects.clear(); mockW.rows.clear();
});
afterEach(() => { jest.useRealTimers(); });

describe('killed at every step', () => {
  const scenarios: Record<string, { entries: Entry[]; data: string[] }> = {
    'a photo': { entries: [photo()], data: ['SHOT-DATA'] },
    'a dual photo': { entries: [photo('c1', { altUri: 'file:///cache/alt.jpg' })], data: ['SHOT-DATA'] },
    'a video': { entries: [{ capsuleId: 'c1', uri: 'file:///cache/clip.mov', mediaType: 'video' }], data: ['CLIP-DATA'] },
    'one shot into two capsules': { entries: [photo('c1'), photo('c2')], data: ['SHOT-DATA'] },
    'two photos': { entries: [photo(), photo('c1', { uri: 'file:///cache/two.jpg' })], data: ['SHOT-DATA', 'TWO-DATA'] },
  };

  for (const [name, { entries, data }] of Object.entries(scenarios)) {
    for (const afterEffect of [false, true]) {
      test(`${name}, ${afterEffect ? 'after' : 'before'} the operation took effect`, async () => {
        const clean = new Map(mockW.disk);
        let kills = 0;
        for (let n = 0; ; n++) {
          mockW.kv.clear(); mockW.objects.clear(); mockW.rows.clear();
          mockW.disk = new Map(clean);
          Object.assign(mockW, { step: 0, killAt: n, killAfterEffect: afterEffect });
          let accepted = false;
          launchApp().enqueue(entries).then(() => { accepted = true; });
          await flush();
          const killed = mockW.dead;
          const copied = localFiles().some(f => !f.endsWith('.part'));

          // Next launch, after an app update; and once more to finish any cleanup.
          mockW.killAt = -1;
          await launchApp(true).resume('u1');
          await flush();
          await launchApp(true).resume('u1');
          await flush();

          const at = `killed at step ${n}`;
          const rows = [...mockW.rows.values()];
          // Accepted: every item. Not accepted, but on disk: finished anyway.
          if (accepted || !killed) expect([at, rows.length]).toEqual([at, entries.length]);
          if (copied) expect([at, rows.length > 0]).toEqual([at, true]);
          expect([at, rows.length <= entries.length]).toEqual([at, true]);
          for (const row of rows) {
            // Never a truncated or missing file behind a row.
            expect([at, data.includes(mockW.objects.get(row.storage_key)!)]).toEqual([at, true]);
            if (accepted && entries[0].altUri) expect([at, mockW.objects.get(row.alt_storage_key!)]).toEqual([at, 'ALT-DATA']);
            expect(row.storage_key.startsWith(`${row.capsule_id}/${row.id}.`)).toBe(true);
          }
          expect([at, records(), localFiles()]).toEqual([at, [], []]);
          if (!killed) break;
          kills += 1;
        }
        expect(kills).toBeGreaterThan(15);
      });
    }
  }
});

describe('video thumbnail', () => {
  const upload = async () => {
    await launchApp().enqueue([{ capsuleId: 'c1', uri: 'file:///cache/clip.mov', mediaType: 'video' }]);
    await flush();
    const [row] = [...mockW.rows.values()];
    expect(mockW.objects.get(row.storage_key)).toBe('CLIP-DATA');
    return row.thumbnail_key && mockW.objects.get(row.thumbnail_key);
  };

  test('is the small resized frame, not the full-size one', async () => {
    expect(await upload()).toBe('thumb');
  });

  test('falls back to the full-size frame when only the resize fails', async () => {
    mockW.resizeFails = true;
    expect(await upload()).toBe('full-size frame');
  });

  test('is left out when no frame can be read', async () => {
    mockW.frameFails = true;
    expect(await upload()).toBeNull();
  });
});

test('killed again while resuming, still posts once', async () => {
  const clean = new Map(mockW.disk);
  for (let n = 0; n < 40; n++) {
    mockW.kv.clear(); mockW.objects.clear(); mockW.rows.clear(); mockW.disk = new Map(clean);
    Object.assign(mockW, { killAt: -1, offline: true });
    await launchApp().enqueue([photo()]);
    await flush();
    Object.assign(mockW, { offline: false, step: 0, killAt: n >> 1, killAfterEffect: n % 2 === 1 });
    launchApp(true).resume('u1');
    await flush();
    mockW.killAt = -1;
    await launchApp(true).resume('u1');
    await flush();
    expect([n, mockW.rows.size, records().length, localFiles().length]).toEqual([n, 1, 0, 0]);
  }
});

test('a slow upload marked failed takes its tile away when it lands, and posts once', async () => {
  const q = launchApp();
  mockW.held = [];
  await q.enqueue([photo()]);
  await flush();
  await spendBudget();
  expect(q.getTasks()[0].status).toBe('failed');
  expect(mockW.rows.size).toBe(0);

  release();
  await flush();
  expect(q.getTasks()).toHaveLength(0);
  expect(mockW.rows.size).toBe(1);
  expect(lastToast()).toBe('1 memory added');
  expect([records(), localFiles()]).toEqual([[], []]);
});

test('Retry rejoins the running transfer; a hung one is replaced after two budgets', async () => {
  const q = launchApp();
  mockW.held = [];
  await q.enqueue([photo()]);
  await flush();
  const id = q.getTasks()[0].id;
  await spendBudget();
  q.retry(id);
  await flush();
  expect(mockW.transfers).toBe(1);
  await spendBudget();
  expect(q.getTasks()[0].status).toBe('failed');

  const hung = mockW.held; mockW.held = null;
  q.retry(id);
  await flush();
  expect(mockW.rows.size).toBe(1);
  hung.forEach(r => r()); // the hung one comes back after all
  await flush();
  expect([...mockW.rows.keys()]).toEqual([id]);
  expect(q.getTasks()).toHaveLength(0);
});

test('removing a failed item while its transfer is still running posts nothing', async () => {
  const q = launchApp();
  mockW.held = [];
  await q.enqueue([photo()]);
  await flush();
  await spendBudget();
  q.dismiss(q.getTasks()[0].id);
  release();
  await flush();
  expect(mockW.rows.size).toBe(0);
  expect([records(), localFiles()]).toEqual([[], []]);
});

test('a full capsule keeps the shot, and a retry after an upgrade does not send it again', async () => {
  mockW.cap = 0;
  await launchApp().enqueue([photo()]);
  await flush();
  expect(lastToast()).toMatch(/kept on your phone/);
  expect(localFiles()).toHaveLength(1);

  const q = launchApp(true);
  await q.resume('u1');
  await flush();
  expect(q.getTasks()[0]).toMatchObject({ status: 'failed', refusal: 'full' });
  mockW.cap = 1000;
  const sent = mockW.transfers;
  q.retry(q.getTasks()[0].id);
  await flush();
  expect(mockW.rows.size).toBe(1);
  expect(mockW.transfers).toBe(sent);
  expect(localFiles()).toHaveLength(0);
});

test('a lost reply on the last free place is not taken for a full capsule', async () => {
  Object.assign(mockW, { cap: 1, rowsVisible: true, loseNextInsertReply: true });
  const q = launchApp();
  await q.enqueue([photo()]);
  await flush();
  expect(q.getTasks()[0].status).toBe('failed');
  q.retry(q.getTasks()[0].id);
  await flush();
  expect(q.getTasks()).toHaveLength(0);
  expect(mockW.rows.size).toBe(1);
});

test('a capsule closed while the app was dead keeps the shot', async () => {
  mockW.offline = true;
  await launchApp().enqueue([photo()]);
  await flush();
  mockW.offline = false;
  mockW.capsules.set('c1', { contribution_start_at: null, contribution_lock_at: new Date(Date.now() - DAY).toISOString() });
  const q = launchApp(true);
  await q.resume('u1');
  await flush();
  expect(q.getTasks()[0]).toMatchObject({ status: 'failed', refusal: 'closed' });
  expect(localFiles()).toHaveLength(1);
});

test('a deleted capsule offers to save the shot to Photos', async () => {
  mockW.capsules.delete('c1');
  const q = launchApp();
  await q.enqueue([photo()]);
  await flush();
  expect(q.getTasks()[0].refusal).toBe('gone');
  mockW.toasts[mockW.toasts.length - 1].action!.onPress();
  await flush();
  expect(mockW.savedToPhotos).toEqual(['SHOT-DATA']);
  expect([q.getTasks().length, records().length, localFiles().length]).toEqual([0, 0, 0]);
});

test('a capsule that has not started waits, then posts by itself', async () => {
  const start = Date.now() + DAY;
  mockW.capsules.set('c1', { contribution_start_at: new Date(start).toISOString(), contribution_lock_at: null });
  const q = launchApp();
  await q.enqueue([photo()]);
  await flush();
  expect(q.getTasks()[0]).toMatchObject({ status: 'uploading', notBefore: start });
  jest.advanceTimersByTime(DAY + 1);
  await flush();
  expect(mockW.rows.size).toBe(1);
});

test('another user never sees or sends the items; they go once the first user is back', async () => {
  const q = launchApp();
  mockW.held = [];
  await q.enqueue([photo()]);
  await flush();
  mockW.user = null;
  q.reset();
  expect(q.getTasks()).toHaveLength(0);
  mockW.user = 'u2';
  await q.resume('u2');
  release(); // the first user's transfer ends under the second user
  await flush();
  expect(q.getTasks()).toHaveLength(0);
  expect(mockW.rows.size).toBe(0);
  expect(records()).toHaveLength(1);

  q.reset();
  mockW.user = 'u1';
  await q.resume('u1');
  await flush();
  expect([...mockW.rows.values()].map(r => r.uploader_id)).toEqual(['u1']);
  expect(records()).toHaveLength(0);
});

test('a full phone refuses the item and leaves nothing behind; orMemory still sends it', async () => {
  mockW.diskFull = true;
  const q = launchApp();
  await expect(q.enqueue([photo()])).rejects.toThrow(/Free up some space/);
  expect([q.getTasks().length, records().length, localFiles().length]).toEqual([0, 0, 0]);
  expect(await q.enqueue([photo()], { orMemory: true })).toBe('memory');
  await flush();
  expect(mockW.rows.size).toBe(1);
});

test('one unreadable record does not cost the others, and is left alone', async () => {
  mockW.offline = true;
  await launchApp().enqueue([photo()]);
  await flush();
  mockW.offline = false;
  mockW.kv.set('upload:v1:u1:broken', '{"v":1,');
  await launchApp().resume('u1');
  await flush();
  expect(mockW.rows.size).toBe(1);
  expect(records()).toEqual(['upload:v1:u1:broken']);
});
