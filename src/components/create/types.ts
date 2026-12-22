import type { FriendProfile } from '../../lib/friends';
import type { OccasionKey } from '../../lib/awardPool';
import type { UnlockMode } from '../../types/database';

/** Everything the create flow collects before the capsule exists. */
export type CreateDraft = {
  occasion: OccasionKey;
  title: string;
  note: string;
  /** Local file, uploaded once the capsule is locked. */
  coverUri: string | null;
  unlockMode: UnlockMode;
  /** Kept while the mode is 'proximity', so switching back restores it. */
  unlockAt: Date;
  /** The user (or the group's schedule) chose unlockAt: a new moment must not replace it. */
  unlockPicked: boolean;
  /** Only drives the suggested dates. Never saved. */
  eventDay: Date;
  /** Null: uploads open now. */
  startAt: Date | null;
  /** Null: uploads close when it opens. */
  closeAt: Date | null;
  votingHours: number;
  surprise: boolean;
  liveActivity: boolean;
  invitees: FriendProfile[];
  group: { id: string; name: string | null } | null;
};

export type PatchDraft = (patch: Partial<CreateDraft>) => void;

export type FieldErrors = {
  title?: string; note?: string; unlockAt?: string; startAt?: string;
  closeAt?: string; votingHours?: string; general?: string;
};

/** Handed back by a view so the shell can measure it for the card transition. */
export type NodeRef = (node: any) => void;
