// The upload queue's copy on disk: one record and one local file per pending
// item, so an app kill or a sign-out never costs the only copy of a photo.
// Dependencies are injected (no react-native import): Tier 0 tested.
import type { UploadRefusal } from './mediaErrors';

export type UploadedFile = { key: string; size: number };
export type Uploaded = { main?: UploadedFile; alt?: UploadedFile; thumb?: UploadedFile };

export type StoredUpload = {
  v: 1;
  id: string;
  userId: string;
  capsuleId: string;
  /** Relative to root: iOS moves the app container on every update. */
  file: string;
  altFile?: string;
  mediaType: 'photo' | 'video';
  caption?: string;
  /** When it was shot, as the picker or camera reported it. */
  takenAt?: string;
  mimeType: string;
  reencode: boolean;
  notBefore?: number;
  refusal?: UploadRefusal;
  uploaded?: Uploaded;
  done?: true;
  createdAt: number;
  seq: number;
};

export type NewUpload =
  Pick<StoredUpload, 'id' | 'userId' | 'capsuleId' | 'mediaType' | 'caption' | 'takenAt' | 'mimeType' | 'reencode' | 'notBefore'>
  & { uri: string; altUri?: string };

type Deps = {
  kv: {
    getAllKeys(): Promise<readonly string[]>;
    multiGet(keys: string[]): Promise<readonly (readonly [string, string | null])[]>;
    setItem(key: string, value: string): Promise<unknown>;
    multiSet(pairs: [string, string][]): Promise<unknown>;
    removeItem(key: string): Promise<unknown>;
  };
  fs: {
    copy(from: string, to: string): Promise<unknown>;
    move(from: string, to: string): Promise<unknown>;
    exists(uri: string): Promise<boolean>;
    remove(uri: string): Promise<unknown>;
    mkdir(dir: string): Promise<unknown>;
  };
  root: string;
  report?: (err: Error, extra?: Record<string, unknown>) => void;
};

const prefix = (userId: string) => `upload:v1:${userId}:`;
const keyOf = (userId: string, id: string) => prefix(userId) + id;

/** Keep the source extension: AVFoundation picks a video's parser from it. */
function extensionOf(uri: string, mimeType: string): string {
  const fromUri = /\.([a-zA-Z0-9]{1,5})(?:\?.*)?$/.exec(uri)?.[1];
  if (fromUri) return fromUri.toLowerCase();
  const sub = mimeType.split('/').pop() ?? 'bin';
  return sub === 'jpeg' ? 'jpg' : sub === 'quicktime' ? 'mov' : sub;
}

function parse(value: string | null, userId: string): StoredUpload | null {
  try {
    const r = JSON.parse(value ?? '') as StoredUpload;
    const ok = r?.v === 1 && r.userId === userId
      && [r.id, r.capsuleId, r.file, r.mimeType].every(s => typeof s === 'string' && s !== '')
      && (r.mediaType === 'photo' || r.mediaType === 'video');
    return ok ? r : null;
  } catch {
    return null;
  }
}

export function createUploadStore({ kv, fs, root, report = () => {} }: Deps) {
  // Every operation runs alone and in call order. Without this a slow update
  // could resurrect a removed key, and a load could drop a record whose file
  // an add is still copying.
  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(job: () => Promise<T>): Promise<T> {
    const result = chain.then(job);
    chain = result.catch(() => {});
    return result;
  }

  const uriOf = (file: string) => root + file;

  async function readUser(userId: string) {
    const keys = (await kv.getAllKeys()).filter(k => k.startsWith(prefix(userId)));
    const pairs = keys.length ? await kv.multiGet(keys) : [];
    const records: StoredUpload[] = [];
    let corrupt = 0;
    for (const [, value] of pairs) {
      const record = parse(value, userId);
      if (record) records.push(record);
      else corrupt += 1;
    }
    records.sort((a, b) => a.createdAt - b.createdAt || a.seq - b.seq);
    return { records, corrupt };
  }

  async function finishRemoval(record: StoredUpload) {
    const { records } = await readUser(record.userId);
    const named = new Set(
      records.filter(r => !r.done && r.id !== record.id).flatMap(r => [r.file, r.altFile]),
    );
    for (const file of [record.file, record.altFile]) {
      if (!file || named.has(file)) continue;
      await fs.remove(uriOf(file));
      await fs.remove(`${uriOf(file)}.part`);
    }
    await kv.removeItem(keyOf(record.userId, record.id));
  }

  return {
    uriOf,

    add(entries: NewUpload[]): Promise<StoredUpload[]> {
      return serial(async () => {
        const createdAt = Date.now();
        const names = new Map<string, string>(); // source uri -> local file
        const nameFor = (uri: string, userId: string, stem: string, mimeType: string) => {
          let name = names.get(uri);
          if (!name) names.set(uri, (name = `${userId}/${stem}.${extensionOf(uri, mimeType)}`));
          return name;
        };
        const records = entries.map((e, seq): StoredUpload => ({
          v: 1,
          id: e.id,
          userId: e.userId,
          capsuleId: e.capsuleId,
          file: nameFor(e.uri, e.userId, e.id, e.mimeType),
          altFile: e.altUri ? nameFor(e.altUri, e.userId, `${e.id}_alt`, 'image/jpeg') : undefined,
          mediaType: e.mediaType,
          caption: e.caption,
          takenAt: e.takenAt,
          mimeType: e.mimeType,
          reencode: e.reencode,
          notBefore: e.notBefore,
          createdAt,
          seq,
        }));
        try {
          // Records first: a kill from here on leaves no file that nothing names.
          await kv.multiSet(records.map(r => [keyOf(r.userId, r.id), JSON.stringify(r)]));
          for (const userId of new Set(records.map(r => r.userId))) await fs.mkdir(`${root}${userId}/`);
          // Main before alt (insertion order), each renamed into place only
          // once complete, so a kill never leaves a truncated final file.
          for (const [source, file] of names) {
            await fs.copy(source, `${uriOf(file)}.part`);
            await fs.move(`${uriOf(file)}.part`, uriOf(file));
          }
        } catch (err) {
          for (const file of names.values()) {
            await fs.remove(`${uriOf(file)}.part`).catch(() => {});
            await fs.remove(uriOf(file)).catch(() => {});
          }
          for (const r of records) await kv.removeItem(keyOf(r.userId, r.id)).catch(() => {});
          throw err;
        }
        return records;
      });
    },

    /** No-op once the record is removed, so a late write can't resurrect it. */
    update(userId: string, id: string, change: (r: StoredUpload) => StoredUpload): Promise<void> {
      return serial(async () => {
        const [pair] = await kv.multiGet([keyOf(userId, id)]);
        const record = parse(pair?.[1] ?? null, userId);
        if (!record || record.done) return;
        await kv.setItem(keyOf(userId, id), JSON.stringify(change(record)));
      });
    },

    /** Call only once the row is confirmed, or the user dismissed the item. */
    remove(userId: string, id: string): Promise<void> {
      return serial(async () => {
        const [pair] = await kv.multiGet([keyOf(userId, id)]);
        const record = parse(pair?.[1] ?? null, userId);
        if (!record) return;
        // Marked first: an interrupted removal is finished by load().
        if (!record.done) await kv.setItem(keyOf(userId, id), JSON.stringify({ ...record, done: true }));
        await finishRemoval(record);
      });
    },

    load(userId: string): Promise<StoredUpload[]> {
      return serial(async () => {
        const { records, corrupt } = await readUser(userId);
        // Left in place, key and files: a later build may be able to read it.
        if (corrupt) report(new Error('Unreadable upload records'), { count: corrupt });
        const pending: StoredUpload[] = [];
        for (const record of records) {
          try {
            if (record.done) {
              await finishRemoval(record);
            } else if (!(await fs.exists(uriOf(record.file)))) {
              // The kill came before the copy finished; .part files are never complete.
              report(new Error('Upload record without its file'), { capsuleId: record.capsuleId });
              await fs.remove(`${uriOf(record.file)}.part`);
              if (record.altFile) await fs.remove(`${uriOf(record.altFile)}.part`);
              await kv.removeItem(keyOf(userId, record.id));
            } else if (record.altFile && !(await fs.exists(uriOf(record.altFile)))) {
              pending.push({ ...record, altFile: undefined });
            } else {
              pending.push(record);
            }
          } catch (err) {
            report(err as Error, { capsuleId: record.capsuleId });
          }
        }
        return pending;
      });
    },

    /** Everything of one user, for account deletion. */
    forget(userId: string): Promise<void> {
      return serial(async () => {
        await fs.remove(`${root}${userId}/`);
        for (const key of await kv.getAllKeys()) {
          if (key.startsWith(prefix(userId))) await kv.removeItem(key);
        }
      });
    },
  };
}
