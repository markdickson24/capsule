// Pure decision layer for the iOS Live Activity countdown. No React, no
// react-native, no network — so it runs under plain `npx tsx` in the test file
// next to it. Everything here works in absolute instants (Date objects /
// ISO strings), never local calendar fields, so it's timezone-independent.
import type { LiveActivityState, StartConfig } from '../../modules/expo-live-activity';
import { paletteFor } from './homeCapsules';
import { openModeFor, roleCanContribute, type OpenMode } from './widgetSnapshot';

export type LiveActivityCapsuleRow = {
  id: string;
  title: string;
  status: string;
  created_at: string | null;
  contribution_start_at: string | null;
  contribution_lock_at: string | null;
  unlock_at: string | null;
  live_activity_enabled: boolean;
  /** The viewing member's own capsule_members.live_activity_override. null = inherit. */
  live_activity_override: boolean | null;
  unlock_mode: string | null;
  owner_id: string;
  cover_key: string | null;
  /** The viewing member's capsule_members.role. */
  role: string;
};

export type DesiredActivity = {
  capsuleId: string;
  title: string;
  /** Lower bound of the progress bar. */
  windowStart: Date;
  /** When adding closes: what the countdown counts to (not when the capsule opens). */
  deadline: Date;
  openMode: OpenMode;
  /** null for together (placeholder date) and when unparseable. */
  opensAt: Date | null;
  canAdd: boolean;
  /** Drawn when there is no cover. */
  gradient: string[];
  /** The owner's cover; the caller drops it when the owner is blocked. */
  coverKey: string | null;
  ownerId: string;
};

export type Reconciliation = {
  /** Desired but not currently running — call start() for these. */
  toStart: DesiredActivity[];
  /** Running but no longer desired — call end() for these capsule ids. */
  toEnd: string[];
  /** Desired and already running — candidates for an update(). */
  alreadyRunning: DesiredActivity[];
};

/** A member's own override beats the capsule default, in both directions. */
export function effectiveLiveActivityEnabled(row: LiveActivityCapsuleRow): boolean {
  return row.live_activity_override ?? row.live_activity_enabled;
}

function parseDate(raw: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  // An Invalid Date would otherwise flow into the native layer and render a
  // nonsense countdown, so treat unparseable input as "no date".
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * What the countdown counts down to: the uploads deadline. Falls back to
 * unlock_at when the capsule has no separate contribution deadline (the
 * common case — uploads then close at the moment of reveal). A proximity
 * capsule's unlock_at is a placeholder, so without a lock date it has none.
 */
export function liveActivityDeadline(row: LiveActivityCapsuleRow): Date | null {
  // If contribution_lock_at is provided (non-null), use it (or null if invalid).
  // Only fall back to unlock_at if contribution_lock_at is explicitly null.
  if (row.contribution_lock_at !== null) {
    return parseDate(row.contribution_lock_at);
  }
  if (openModeFor(row.unlock_mode) === 'together') return null;
  return parseDate(row.unlock_at);
}

/**
 * Lower bound of the progress bar: when the capsule opened for photos. Falls
 * back to created_at only when contribution_start_at is explicitly null.
 * If contribution_start_at is provided but invalid, returns null to prevent
 * garbage data from extending the window earlier than intended.
 */
export function liveActivityWindowStart(row: LiveActivityCapsuleRow): Date | null {
  // If contribution_start_at is provided (non-null), use it (or null if invalid).
  // Only fall back to created_at if contribution_start_at is explicitly null.
  if (row.contribution_start_at !== null) {
    return parseDate(row.contribution_start_at);
  }
  return parseDate(row.created_at);
}

/**
 * What this capsule's activity would show if it has one, whatever the toggle
 * says: still active and inside its contribution window, else null.
 */
export function planActivity(row: LiveActivityCapsuleRow, now: Date): DesiredActivity | null {
  if (row.status === 'unlocked') return null;

  const deadline = liveActivityDeadline(row);
  // At-or-past the deadline the countdown reads zero — nothing to start.
  if (!deadline || deadline.getTime() <= now.getTime()) return null;

  const windowStart = liveActivityWindowStart(row);
  // Pre-start capsules accept no uploads from anyone, owner included, so a
  // camera button would be a lie.
  if (!windowStart || windowStart.getTime() > now.getTime()) return null;

  const openMode = openModeFor(row.unlock_mode);
  return {
    capsuleId: row.id,
    title: row.title,
    windowStart,
    deadline,
    openMode,
    opensAt: openMode === 'together' ? null : parseDate(row.unlock_at),
    canAdd: roleCanContribute(row.role),
    gradient: paletteFor(row.id).hero,
    coverKey: row.cover_key,
    ownerId: row.owner_id,
  };
}

/** What the caller looks up for a card; null = the lookup failed. */
export type LiveActivityExtras = {
  photoCount: number | null;
  memberCount: number | null;
  coverFile: string | null;
};

/** The part of a card that update() can change. */
export function liveActivityState(d: DesiredActivity, extras: LiveActivityExtras): LiveActivityState {
  return {
    ...extras,
    openMode: d.openMode,
    opensAtMs: d.opensAt?.getTime() ?? null,
    canAdd: d.canAdd,
    deadlineMs: d.deadline.getTime(),
  };
}

export function liveActivityStartConfig(
  d: DesiredActivity,
  extras: LiveActivityExtras,
  accentHex: string,
): StartConfig {
  return {
    ...liveActivityState(d, extras),
    capsuleId: d.capsuleId,
    title: d.title,
    accentHex,
    windowStartMs: d.windowStart.getTime(),
    gradient: d.gradient,
  };
}

/** The capsules that should have a Live Activity running right now: opted in and plannable. */
export function desiredActivities(
  rows: LiveActivityCapsuleRow[],
  now: Date
): DesiredActivity[] {
  const out: DesiredActivity[] = [];

  for (const row of rows) {
    if (!effectiveLiveActivityEnabled(row)) continue;
    const activity = planActivity(row, now);
    if (activity) out.push(activity);
  }

  return out;
}

/**
 * Diff desired state against what the OS reports as actually running.
 *
 * `activeCapsuleIds` must come from the native Activity.activities list, not
 * from a JS-side mirror: iOS can dismiss an activity on its own (user swipe,
 * 12h expiry, force-quit) and a mirror would drift, then try to update
 * something that no longer exists.
 */
export function reconcileActivities(
  desired: DesiredActivity[],
  activeCapsuleIds: string[]
): Reconciliation {
  const active = new Set(activeCapsuleIds);
  const desiredIds = new Set(desired.map(d => d.capsuleId));

  return {
    toStart: desired.filter(d => !active.has(d.capsuleId)),
    // Set iteration dedupes, so a duplicate active id can't produce two end()s.
    toEnd: [...active].filter(id => !desiredIds.has(id)),
    alreadyRunning: desired.filter(d => active.has(d.capsuleId)),
  };
}
