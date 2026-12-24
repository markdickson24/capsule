import { supabase } from './supabase';
import { sessionStore } from './sessionStore';
import { RecurrenceAnchor, RecurrenceInterval } from './recurrence';
import { deviceTimeZone } from './groupSchedule';

export type GroupRecurrence = RecurrenceInterval;

const GROUP_COLUMNS =
  'id, name, created_by, recurrence_interval, unlock_duration_hours, next_capsule_at, last_capsule_at, created_at, ' +
  'anchor_weekday, anchor_day_of_month, anchor_month, anchor_day, anchor_hour, anchor_minute, ' +
  'recurrence_paused_at, reminder_lead_hours, time_zone, invite_code, member_limit, photo_limit, owner_early_look';

export interface GroupRow {
  id: string;
  name: string;
  created_by: string;
  recurrence_interval: GroupRecurrence;
  unlock_duration_hours: number;
  next_capsule_at: string | null;
  last_capsule_at: string | null;
  created_at: string;
  memberCount: number;
  anchor_weekday: number | null;
  anchor_day_of_month: number | null;
  anchor_month: number | null;
  anchor_day: number | null;
  anchor_hour: number | null;
  anchor_minute: number | null;
  recurrence_paused_at: string | null;
  reminder_lead_hours: number | null;
  /** Null on groups made before zones: their anchors are UTC. */
  time_zone: string | null;
  invite_code: string;
  /** Raised limits for dorm groups; null follows the owner's tier. */
  member_limit: number | null;
  photo_limit: number | null;
  owner_early_look: boolean;
}

export interface GroupMemberProfile {
  user_id: string;
  joined_at: string;
  users: { display_name: string | null; avatar_url: string | null } | null;
}

function myId() { return sessionStore.get()?.user?.id ?? null; }

export async function listMyGroups(): Promise<GroupRow[]> {
  const me = myId();
  if (!me) return [];

  // One round-trip: the embedded `group_members(count)` aggregate returns the
  // member count as a scalar (no member-row payload), instead of a second query
  // that fetched every member row just to count them.
  const { data, error } = await supabase
    .from('group_members')
    .select(`group_id, groups(${GROUP_COLUMNS}, group_members(count))`)
    .eq('user_id', me);

  // Don't swallow errors silently — a transient failure returning [] used to be
  // indistinguishable from "no groups." (Kept as a warn rather than a throw:
  // useCachedFetch has no error path and this runs on Home's critical path.)
  if (error) { console.warn('listMyGroups failed:', error.message); return []; }
  if (!data || data.length === 0) return [];

  return data
    .map((r: any) => r.groups)
    .filter(Boolean)
    .map((g: any) => ({ ...g, memberCount: g.group_members?.[0]?.count ?? 1 }));
}

export async function getGroup(groupId: string): Promise<GroupRow | null> {
  // One round-trip via the embedded count aggregate (see listMyGroups).
  const { data, error } = await supabase
    .from('groups')
    .select(`${GROUP_COLUMNS}, group_members(count)`)
    .eq('id', groupId)
    .single();

  if (error) { console.warn('getGroup failed:', error.message); return null; }
  if (!data) return null;

  return {
    ...data,
    recurrence_interval: data.recurrence_interval as GroupRecurrence,
    memberCount: (data as any).group_members?.[0]?.count ?? 1,
  };
}

/** When the capsule the schedule is collecting into opens, or null. As _group_collecting_capsule picks it. */
export async function getCollectingOpening(group: Pick<GroupRow, 'id' | 'next_capsule_at'>): Promise<number | null> {
  const { data, error } = await supabase
    .from('capsules')
    .select('unlock_at')
    .eq('group_id', group.id)
    .eq('from_schedule', true)
    .eq('status', 'active')
    .eq('unlock_mode', 'time')
    .gt('unlock_at', new Date().toISOString())
    .order('unlock_at')
    .limit(1);
  // The server keeps next_capsule_at on that date while one is collecting.
  const iso = error ? group.next_capsule_at : data?.[0]?.unlock_at;
  const at = iso ? new Date(iso).getTime() : 0;
  return at > Date.now() ? at : null;
}

export async function getGroupMembers(groupId: string): Promise<GroupMemberProfile[]> {
  const { data, error } = await supabase
    .from('group_members')
    .select('user_id, joined_at, users(display_name, avatar_url)')
    .eq('group_id', groupId);
  if (error) { console.warn('getGroupMembers failed:', error.message); return []; }
  return (data ?? []) as GroupMemberProfile[];
}

export async function createGroup(params: {
  name: string;
  memberIds: string[];
  recurrence: GroupRecurrence;
  anchor?: RecurrenceAnchor; // required (by the caller) for any non-'manual' recurrence
  timeZone?: string; // the zone the anchor is in; the device's when omitted
  unlockDurationHours: number;
  reminderLeadHours: number | null;
}): Promise<{ groupId?: string; error?: string; memberError?: boolean }> {
  const me = myId();
  if (!me) return { error: 'Not signed in' };

  const isManual = params.recurrence === 'manual';

  // Atomic: the groups insert + creator group_members insert happen inside
  // one PL/pgSQL function so a failure partway through can't leave an
  // orphaned, permanently-invisible group behind (see GROUPS.md #3 /
  // 20260718091000_create_group_with_creator.sql — mirrors
  // create_capsule_with_owner's fix for the same class of bug on capsules).
  const { data: groupId, error } = await supabase.rpc('create_group_with_creator', {
    p_name: params.name.trim(),
    p_recurrence_interval: params.recurrence,
    p_unlock_duration_hours: params.unlockDurationHours,
    p_anchor_weekday: !isManual ? params.anchor?.weekday ?? null : null,
    p_anchor_day_of_month: !isManual ? params.anchor?.dayOfMonth ?? null : null,
    p_anchor_month: !isManual ? params.anchor?.month ?? null : null,
    p_anchor_day: !isManual ? params.anchor?.day ?? null : null,
    p_anchor_hour: !isManual ? params.anchor?.hour ?? null : null,
    p_anchor_minute: !isManual ? params.anchor?.minute ?? null : null,
    p_reminder_lead_hours: !isManual ? params.reminderLeadHours : null,
    p_time_zone: params.timeZone ?? deviceTimeZone(),
  });

  // Surface the Pro-gate error verbatim so the caller can route it to the
  // paywall (proGateHit) instead of a generic failure message — everything
  // else stays masked behind the generic copy, same as before.
  if (error || !groupId) {
    return { error: error?.message?.includes('GROUP_RECURRENCE_PRO') ? 'GROUP_RECURRENCE_PRO' : 'Could not create group.' };
  }

  // Insert other members — is_group_creator() can now resolve correctly.
  const otherIds = params.memberIds.filter(id => id !== me);
  if (otherIds.length > 0) {
    const { error: memberErr } = await supabase.from('group_members').insert(
      otherIds.map(uid => ({ group_id: groupId, user_id: uid }))
    );
    // Group + creator already exist and are usable — don't fail the whole
    // create, but don't silently drop the picked members either. The caller
    // surfaces this as a toast (the group itself is fine to land on).
    if (memberErr) return { groupId, memberError: true };
  }

  return { groupId };
}

// next_capsule_at is the server's: a trigger sets it when the schedule changes.
export async function updateGroup(groupId: string, updates: {
  name?: string;
  recurrence?: GroupRecurrence;
  anchor?: RecurrenceAnchor; // with a non-'manual' recurrence
  timeZone?: string; // the anchor's zone, sent only with a schedule change
  unlockDurationHours?: number;
  reminderLeadHours?: number | null;
}): Promise<{ error?: string }> {
  type GroupPatch = {
    name?: string;
    recurrence_interval?: string;
    next_reminder_sent_at?: null;
    unlock_duration_hours?: number;
    reminder_lead_hours?: number | null;
    time_zone?: string;
    anchor_weekday?: number | null;
    anchor_day_of_month?: number | null;
    anchor_month?: number | null;
    anchor_day?: number | null;
    anchor_hour?: number | null;
    anchor_minute?: number | null;
  };
  const patch: GroupPatch = {};
  if (updates.name) patch.name = updates.name.trim();
  if (updates.unlockDurationHours) patch.unlock_duration_hours = updates.unlockDurationHours;

  if (updates.recurrence) {
    patch.recurrence_interval = updates.recurrence;
    const { anchor } = updates;
    if (updates.recurrence === 'manual') {
      patch.anchor_weekday = null;
      patch.anchor_day_of_month = null;
      patch.anchor_month = null;
      patch.anchor_day = null;
      patch.anchor_hour = null;
      patch.anchor_minute = null;
    } else if (anchor) {
      patch.anchor_weekday = anchor.weekday ?? null;
      patch.anchor_day_of_month = anchor.dayOfMonth ?? null;
      patch.anchor_month = anchor.month ?? null;
      patch.anchor_day = anchor.day ?? null;
      patch.anchor_hour = anchor.hour;
      patch.anchor_minute = anchor.minute;
      if (updates.timeZone) patch.time_zone = updates.timeZone;
    }
  }

  // A lead-time change must clear the stamp: if the old lead already fired this
  // cycle, it would suppress the reminder the user just reconfigured.
  if (updates.reminderLeadHours !== undefined) {
    patch.reminder_lead_hours = updates.reminderLeadHours;
    patch.next_reminder_sent_at = null;
  }

  const { error } = await supabase.from('groups').update(patch).eq('id', groupId);
  return error ? { error: 'Could not update group.' } : {};
}

export async function pauseGroupRecurrence(groupId: string): Promise<{ error?: string }> {
  const { error } = await supabase
    .from('groups')
    .update({ recurrence_paused_at: new Date().toISOString() })
    .eq('id', groupId);
  return error ? { error: 'Could not pause this group.' } : {};
}

export async function resumeGroupRecurrence(groupId: string): Promise<{ error?: string }> {
  const { error } = await supabase.from('groups').update({ recurrence_paused_at: null }).eq('id', groupId);
  return error ? { error: 'Could not resume this group.' } : {};
}

export async function deleteGroup(groupId: string): Promise<{ error?: string }> {
  const { error } = await supabase.from('groups').delete().eq('id', groupId);
  return error ? { error: 'Could not delete group.' } : {};
}

export async function addGroupMember(groupId: string, userId: string): Promise<{ error?: string }> {
  const { error } = await supabase.from('group_members').insert({ group_id: groupId, user_id: userId });
  if (error && error.code !== '23505') return { error: 'Could not add member.' };
  return {};
}

export async function removeGroupMember(groupId: string, userId: string): Promise<{ error?: string }> {
  const { error } = await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId);
  return error ? { error: 'Could not remove member.' } : {};
}

export function recurrenceLabel(interval: GroupRecurrence): string {
  if (interval === 'weekly') return 'Weekly';
  if (interval === 'monthly') return 'Monthly';
  if (interval === 'yearly') return 'Yearly';
  return 'Manual';
}

export function unlockDurationLabel(hours: number): string {
  if (hours < 24) return `${hours}h`;
  if (hours === 24) return '1 day';
  if (hours % 168 === 0) return `${hours / 168} week${hours / 168 > 1 ? 's' : ''}`;
  if (hours % 720 === 0) return `${hours / 720} month${hours / 720 > 1 ? 's' : ''}`;
  if (hours % 8760 === 0) return `${hours / 8760} year${hours / 8760 > 1 ? 's' : ''}`;
  return `${Math.round(hours / 24)}d`;
}
