// Shared shapes for the Home screen: `homeCapsules.ts` builds them, the
// presentational components in `src/components/home/` render them.

export type HomeMember = { id: string; name: string; avatarUrl: string | null };

/** `hero` is the 3-stop card gradient, `tile` the 2-stop ring/list-tile one. */
export type CapsulePalette = {
  hero: [string, string, string];
  tile: [string, string];
};

export type HomePhase =
  | 'upcoming'  // contributions haven't started; counts down to the start date
  | 'countdown' // locked with a real unlock date (time / both)
  | 'together'  // locked, proximity only: its unlock_at is a placeholder
  | 'opened';

export type HomeCapsule = {
  id: string;
  title: string;
  phase: HomePhase;
  /** ISO date the live countdown runs to. null for together / opened. */
  targetAt: string | null;
  /** ISO start of the progress ring (contribution_start_at ?? created_at). */
  progressFrom: string;
  /** Joined members only. */
  members: HomeMember[];
  palette: CapsulePalette;
  surpriseMode: boolean;
  /** Contributions are open right now. */
  canAdd: boolean;
  ownerIsPro: boolean;
  /**
   * Signed URL + stable cache key: the owner's cover, else (opened only) the
   * newest thumbnail.
   */
  cover: { url: string; cacheKey: string } | null;
  /** null = not loaded. Locked capsules only, from capsule_media_count. */
  mediaCount: number | null;
  /** ISO, for "Opened Nov 23". */
  openedAt: string | null;
};

export type HomeInvite = { capsuleId: string; title: string; ownerName: string };
