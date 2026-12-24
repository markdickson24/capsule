// Joining a group by its invite code, from a link or a scan.
import { supabase } from './supabase';
import { cache } from './cache';
import { reportError } from './sentry';
import type { GroupRecurrence } from './groups';

export interface GroupPreview {
  groupId: string;
  name: string;
  ownerName: string | null;
  memberCount: number;
  isFull: boolean;
  /** When the collecting capsule, or the next one, opens. */
  opensAt: string | null;
  recurrence: GroupRecurrence;
  /** The owner can see photos before they open. */
  earlyLook: boolean;
  alreadyMember: boolean;
  /** A capsule has opened before. */
  hasLast: boolean;
  currentCapsuleId: string | null;
}

/** Null when no group has this code. Throws when it couldn't be loaded. */
export async function fetchGroupPreview(code: string): Promise<GroupPreview | null> {
  const { data, error } = await supabase.rpc('group_join_preview', { p_code: code });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return {
    groupId: row.group_id,
    name: row.name,
    ownerName: row.owner_name,
    memberCount: row.member_count,
    isFull: row.is_full,
    opensAt: row.opens_at,
    recurrence: row.recurrence_interval as GroupRecurrence,
    earlyLook: row.early_look,
    alreadyMember: row.already_member,
    hasLast: row.has_last,
    currentCapsuleId: row.current_capsule_id,
  };
}

export type JoinGroupStatus = 'joined' | 'already' | 'full' | 'removed' | 'not_found' | 'failed';

export async function joinGroup(code: string): Promise<{ status: JoinGroupStatus; groupId?: string }> {
  try {
    const { data, error } = await supabase.rpc('join_group', { p_code: code });
    if (error) throw error;
    const row = data?.[0];
    if (!row) throw new Error('join_group returned nothing');
    const status = row.status as JoinGroupStatus;
    const groupId = row.group_id ?? undefined;
    if (status === 'joined' || status === 'already') {
      cache.invalidate(
        'groups', 'capsules', 'profile', 'home-invites',
        `group:${groupId}`, `group-members:${groupId}`, `group-capsules:${groupId}`,
      );
    }
    return groupId ? { status, groupId } : { status };
  } catch (err) {
    reportError(err, { where: 'joinGroup' });
    return { status: 'failed' };
  }
}
