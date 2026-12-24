// Pure layer behind the home screen and lock screen widgets (see
// docs/superpowers/specs/2026-12-23-live-activity-widgets-design.md): which
// capsules go in snapshot.json and what each one says. No react-native,
// supabase or native imports: tested by widgetSnapshot.test.ts under plain tsx.
import { paletteFor } from './homeCapsules';

const DATED_MAX = 6;
const TOGETHER_MAX = 2;
const OPENED_MAX = 2;

/** `capsules.unlock_mode`, with proximity called `together`. */
export type OpenMode = 'time' | 'together' | 'both';

/** Keys are read by Swift (CapsuleWidgetData.swift): always all present, null when unknown. */
export type WidgetCapsule = {
  id: string;
  title: string;
  state: 'locked' | 'opened';
  openMode: OpenMode;
  /** null for together, always. */
  opensAtMs: number | null;
  /** contribution_start_at ?? created_at */
  progressFromMs: number;
  /** Opened only; null when unknown. */
  openedAtMs: number | null;
  mediaCount: number | null;
  /** Role is owner or contributor. */
  canContribute: boolean;
  addFromMs: number | null;
  addUntilMs: number | null;
  gradient: [string, string, string];
  coverFile: string | null;
};

export type WidgetSnapshot = { version: 1; capsules: WidgetCapsule[] };

/** A capsule with my member row's `role` and `archived_at`. */
export type WidgetRow = {
  id: string;
  title: string;
  owner_id: string;
  status: string;
  unlock_at: string | null;
  unlock_mode: string | null;
  contribution_start_at: string | null;
  contribution_lock_at: string | null;
  created_at: string | null;
  unlocked_at: string | null;
  cover_key: string | null;
  archived_at: string | null;
  role: string;
};

export function openModeFor(unlockMode: string | null): OpenMode {
  if (unlockMode === 'proximity') return 'together';
  return unlockMode === 'both' ? 'both' : 'time';
}

export function roleCanContribute(role: string): boolean {
  return role === 'owner' || role === 'contributor';
}

/** Named after the storage key, so a replaced cover never reuses the old file. */
export function coverFileName(capsuleId: string, storageKey: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < storageKey.length; i++) {
    h = Math.imul(h ^ storageKey.charCodeAt(i), 0x01000193) >>> 0;
  }
  // Swift refuses other characters and a leading dot.
  const safeId = capsuleId.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\./, '_');
  return `${safeId}-${h.toString(16).padStart(8, '0')}.jpg`;
}

/** Epoch ms, or null for null / unparseable. */
function ms(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

/** A proximity unlock_at is a placeholder, so it never stands in for unlocked_at. */
function openedAt(row: WidgetRow): number | null {
  return ms(row.unlocked_at) ?? (openModeFor(row.unlock_mode) === 'together' ? null : ms(row.unlock_at));
}

export function pickWidgetRows<T extends WidgetRow>(rows: T[], nowMs: number): T[] {
  const dated: { row: T; at: number }[] = [];
  const together: T[] = [];
  const opened: { row: T; at: number }[] = [];

  for (const row of rows) {
    if (row.archived_at) continue;
    if (row.status === 'unlocked') {
      opened.push({ row, at: openedAt(row) ?? 0 });
      continue;
    }
    const mode = openModeFor(row.unlock_mode);
    if (mode === 'together') {
      together.push(row);
      continue;
    }
    const at = ms(row.unlock_at);
    // Without a date the widget would read it as "together", which is wrong.
    if (at === null) continue;
    // A passed `time` row the cron hasn't flipped yet stays dated, and sorts first.
    if (mode === 'both' && at <= nowMs) together.push(row);
    else dated.push({ row, at });
  }

  const byId = (a: T, b: T) => a.id.localeCompare(b.id);
  return [
    ...dated.sort((a, b) => (a.at - b.at) || byId(a.row, b.row)).slice(0, DATED_MAX).map(d => d.row),
    ...together.sort(byId).slice(0, TOGETHER_MAX),
    ...opened.sort((a, b) => (b.at - a.at) || byId(a.row, b.row)).slice(0, OPENED_MAX).map(o => o.row),
  ];
}

export function buildWidgetSnapshot(
  rows: WidgetRow[],
  /** Both by capsule id. A blocked owner's cover is left out by the caller. */
  extras: { counts: Record<string, number>; coverFiles: Record<string, string> },
  nowMs: number,
): WidgetSnapshot {
  const capsules = pickWidgetRows(rows, nowMs).map((row): WidgetCapsule => {
    const opened = row.status === 'unlocked';
    const openMode = openModeFor(row.unlock_mode);
    const [from, mid, to] = paletteFor(row.id).hero;
    return {
      id: row.id,
      title: row.title,
      state: opened ? 'opened' : 'locked',
      openMode,
      // The placeholder date must never leave JS.
      opensAtMs: openMode === 'together' ? null : ms(row.unlock_at),
      progressFromMs: ms(row.contribution_start_at) ?? ms(row.created_at) ?? Math.floor(nowMs),
      openedAtMs: opened ? openedAt(row) : null,
      mediaCount: extras.counts[row.id] ?? null,
      canContribute: roleCanContribute(row.role),
      addFromMs: ms(row.contribution_start_at),
      addUntilMs: ms(row.contribution_lock_at),
      gradient: [from, mid, to],
      coverFile: extras.coverFiles[row.id] ?? null,
    };
  });
  return { version: 1, capsules };
}
