// Decides when Home may show the "Enjoying Capsule?" pre-prompt that leads to
// the native App Store rating sheet. Pure — no react-native imports — so it is
// Tier 0 tested in reviewPrompt.test.ts. Storage + wiring live in
// reviewPromptStore.ts and HomeScreen.
//
// Rules (product decisions, 2026-11):
// - Trigger: a capsule this user has seen unlocked AND opened since it
//   unlocked, which hasn't already been "handled". Capsules that were already
//   unlocked the first time this runs (i.e. before the feature shipped) form a
//   baseline and never trigger.
// - Fire on the Home visit after viewing, never while blocked (new-user tour,
//   right after a system prompt).
// - At most one ask per REVIEW_COOLDOWN_MS, REVIEW_MAX_PROMPTS lifetime (on top
//   of iOS's own 3-per-year cap on the native sheet).
// - An unlock that happens during cooldown is consumed, so it can't fire
//   months later out of context.

export const REVIEW_COOLDOWN_MS = 120 * 24 * 60 * 60 * 1000;
export const REVIEW_MAX_PROMPTS = 3;

export interface ReviewPromptState {
  /** False until the first-run baseline has been taken. */
  seeded: boolean;
  /** Unlocked capsule ids that can no longer trigger a prompt. */
  handled: string[];
  /** Unlocked capsules the user has opened, not yet handled. */
  viewed: string[];
  lastPromptAt: number | null;
  promptCount: number;
}

export const EMPTY_REVIEW_STATE: ReviewPromptState = {
  seeded: false, handled: [], viewed: [], lastPromptAt: null, promptCount: 0,
};

export interface ReviewDecisionInput {
  state: ReviewPromptState;
  /** Ids of this user's capsules whose status is 'unlocked' right now. */
  unlockedIds: string[];
  now: number;
  /** Tour pending/active, or a system prompt just showed on this visit. */
  blocked: boolean;
}

export interface ReviewDecision {
  prompt: boolean;
  /** State to persist; same reference as input when nothing changed. */
  next: ReviewPromptState;
}

/** Record that the user opened a capsule while it was unlocked. */
export function markViewed(state: ReviewPromptState, capsuleId: string): ReviewPromptState {
  if (state.viewed.includes(capsuleId) || state.handled.includes(capsuleId)) return state;
  return { ...state, viewed: [...state.viewed, capsuleId] };
}

export function decideReviewPrompt({ state, unlockedIds, now, blocked }: ReviewDecisionInput): ReviewDecision {
  if (!state.seeded) {
    // Baseline: everything already unlocked is history, not a fresh moment.
    // A capsule viewed before seeding can only be one of these, so drop it too.
    return {
      prompt: false,
      next: { ...state, seeded: true, handled: uniq([...state.handled, ...unlockedIds]), viewed: [] },
    };
  }

  const unlocked = new Set(unlockedIds);
  const candidates = state.viewed.filter(id => unlocked.has(id) && !state.handled.includes(id));
  if (candidates.length === 0) return { prompt: false, next: state };

  // Try again on a later Home visit.
  if (blocked) return { prompt: false, next: state };

  const viewed = state.viewed.filter(id => !candidates.includes(id));
  const handled = uniq([...state.handled, ...candidates]);

  const capped = state.promptCount >= REVIEW_MAX_PROMPTS;
  const cooling = state.lastPromptAt !== null && now - state.lastPromptAt < REVIEW_COOLDOWN_MS;
  if (capped || cooling) {
    return { prompt: false, next: { ...state, viewed, handled } };
  }

  return {
    prompt: true,
    next: { ...state, viewed, handled, lastPromptAt: now, promptCount: state.promptCount + 1 },
  };
}

/** Parse persisted JSON defensively; anything malformed starts fresh. */
export function parseReviewState(raw: string | null): ReviewPromptState {
  if (!raw) return EMPTY_REVIEW_STATE;
  try {
    const v = JSON.parse(raw);
    const ids = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
    return {
      seeded: v?.seeded === true,
      handled: ids(v?.handled),
      viewed: ids(v?.viewed),
      lastPromptAt: typeof v?.lastPromptAt === 'number' ? v.lastPromptAt : null,
      promptCount: typeof v?.promptCount === 'number' ? v.promptCount : 0,
    };
  } catch {
    return EMPTY_REVIEW_STATE;
  }
}

function uniq(xs: string[]): string[] {
  return Array.from(new Set(xs));
}
