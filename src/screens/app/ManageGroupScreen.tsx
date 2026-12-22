import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView,
  ActivityIndicator, Keyboard, Platform, LayoutAnimation, UIManager,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { supabase } from '../../lib/supabase';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { haptics } from '../../lib/haptics';
import { blockStore } from '../../lib/blocks';
import { isDemoAccountId } from '../../lib/demoAccounts';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import ConfirmModal from '../../components/ConfirmModal';
import { Avatar } from './ProfileScreen';
import {
  getGroup, getGroupMembers, updateGroup, addGroupMember, removeGroupMember,
  pauseGroupRecurrence, resumeGroupRecurrence, anchorFromGroup, unlockDurationLabel,
  GroupRecurrence, GroupMemberProfile, recurrenceLabel,
} from '../../lib/groups';
import { computeUpcomingOccurrences, RecurrenceAnchor } from '../../lib/recurrence';
import RecurrenceAnchorPicker, { describeAnchor } from '../../components/RecurrenceAnchorPicker';
import ReminderLeadPicker from '../../components/ReminderLeadPicker';
import InfoTooltip from '../../components/InfoTooltip';
import { AppStackParamList } from '../../types/navigation';

// Same LayoutAnimation setup as RecurrenceAnchorPicker/CreateGroupScreen —
// idempotent to call again here.
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
const SPRING = { duration: 220, update: { type: 'easeInEaseOut' as const }, delete: { type: 'easeInEaseOut' as const } };

const REMINDER_LABELS: Record<number, string> = { 24: '1 day', 72: '3 days', 168: '1 week' };
function reminderSummary(hours: number | null): string {
  if (hours == null) return 'no reminder';
  return `remind ${REMINDER_LABELS[hours] ?? `${hours}h`} before`;
}

type NavProp = NativeStackNavigationProp<AppStackParamList>;
type RoutePropType = RouteProp<AppStackParamList, 'ManageGroup'>;

interface UserResult { id: string; display_name: string | null; avatar_url: string | null }

const RECURRENCE_OPTIONS: GroupRecurrence[] = ['manual', 'weekly', 'monthly', 'yearly'];

// Just a plain number of days — presets for the common cases, "Custom" reveals
// a plain days input for everything else. No dates, no unit toggle.
const DAY_PRESETS = [
  { label: '1 week', days: 7 },
  { label: '1 month', days: 30 },
  { label: '3 months', days: 90 },
];

// Matches the DB CHECK constraint (unlock_duration_hours between 1 and 8760).
const MIN_DURATION_DAYS = 1;
const MAX_DURATION_DAYS = 365;

export default function ManageGroupScreen() {
  const { accentColor } = useTheme();
  const navigation = useNavigation<NavProp>();
  const route = useRoute<RoutePropType>();
  const { groupId } = route.params;
  const myId = sessionStore.get()?.user?.id ?? null;

  const [loading, setLoading] = useState(true);
  const [createdBy, setCreatedBy] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [recurrence, setRecurrence] = useState<GroupRecurrence>('manual');
  const [unlockDays, setUnlockDays] = useState(30);
  const [customDaysSelected, setCustomDaysSelected] = useState(false);
  const [customDaysText, setCustomDaysText] = useState('30');
  const unlockHours = unlockDays * 24;
  const [anchor, setAnchor] = useState<RecurrenceAnchor>({ hour: 9, minute: 0 });
  const [reminderLeadHours, setReminderLeadHours] = useState<number | null>(24);
  const [paused, setPaused] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [members, setMembers] = useState<GroupMemberProfile[]>([]);
  const [saving, setSaving] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [results, setResults] = useState<UserResult[]>([]);
  const [searching, setSearching] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ userId: string; name: string } | null>(null);

  useEffect(() => {
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, []);

  // Snapshot of the schedule as loaded, so handleSave can tell whether the
  // user actually changed the recurrence/anchor — passing them unconditionally
  // makes updateGroup always re-enter its recurrence branch, which reschedules
  // next_capsule_at and clears next_reminder_sent_at even for e.g. a pure
  // rename, risking a duplicate reminder if a save lands inside the lead window.
  const originalScheduleRef = useRef<{ recurrence: GroupRecurrence; anchor: RecurrenceAnchor } | null>(null);

  function selectDayPreset(days: number) {
    setUnlockDays(days);
    setCustomDaysSelected(false);
  }

  function selectCustomDays() {
    setCustomDaysSelected(true);
    setCustomDaysText(String(unlockDays));
  }

  function handleCustomDaysChange(text: string) {
    setCustomDaysText(text.replace(/[^0-9]/g, '').slice(0, 3));
  }

  function commitCustomDays() {
    const n = parseInt(customDaysText, 10);
    const clamped = Number.isNaN(n) ? unlockDays : Math.max(MIN_DURATION_DAYS, Math.min(MAX_DURATION_DAYS, n));
    setUnlockDays(clamped);
    setCustomDaysText(String(clamped));
  }

  function toggleDetails() {
    haptics.selection();
    LayoutAnimation.configureNext(SPRING);
    setDetailsOpen(v => !v);
  }

  const load = useCallback(async () => {
    const [group, mems] = await Promise.all([getGroup(groupId), getGroupMembers(groupId)]);
    if (!group) { navigation.goBack(); return; }
    // Manage is creator-only — bounce anyone else (matches the RLS, which
    // rejects their updates anyway).
    if (group.created_by !== myId) { navigation.goBack(); return; }
    setCreatedBy(group.created_by);
    setName(group.name);
    setRecurrence(group.recurrence_interval);
    const loadedDays = Math.max(1, Math.round(group.unlock_duration_hours / 24));
    setUnlockDays(loadedDays);
    const isPreset = DAY_PRESETS.some(o => o.days === loadedDays);
    setCustomDaysSelected(!isPreset);
    setCustomDaysText(String(loadedDays));
    // Pre-existing groups only have the anchor sub-field for their ORIGINAL
    // recurrence_interval populated (20260713010000_groups_recurrence_revamp.sql
    // backfills just that one field per interval; the rest are null). Fall
    // back to today's date (UTC, to stay consistent with the UTC
    // anchor_hour/anchor_minute already on the row) for whichever field
    // wasn't populated — same approach as CreateGroupScreen.defaultAnchor()
    // — so `anchor` always has every calendar sub-field set no matter which
    // interval is currently selected. Without this, switching to a different
    // interval (before the user touches the sub-picker) throws inside
    // computeNextOccurrence, both in the upcoming-preview render and in
    // handleSave's updateGroup call.
    const anchorFromDb = anchorFromGroup(group);
    const now = new Date();
    const seededAnchor: RecurrenceAnchor = {
      ...anchorFromDb,
      weekday: anchorFromDb.weekday ?? now.getUTCDay(),
      dayOfMonth: anchorFromDb.dayOfMonth ?? now.getUTCDate(),
      month: anchorFromDb.month ?? (now.getUTCMonth() + 1),
      day: anchorFromDb.day ?? now.getUTCDate(),
    };
    setAnchor(seededAnchor);
    originalScheduleRef.current = { recurrence: group.recurrence_interval, anchor: seededAnchor };
    setReminderLeadHours(group.reminder_lead_hours);
    setPaused(group.recurrence_paused_at !== null);
    setMembers(mems);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, myId]);

  useFocusEffect(useCallback(() => { setLoading(true); load(); }, [load]));

  function invalidate() {
    cache.invalidate('groups', `group:${groupId}`, `group-members:${groupId}`);
  }

  async function handleSave() {
    if (!name.trim()) { toast.error('Group name is required.'); return; }
    setSaving(true);
    // Only pass recurrence/anchor through when the schedule actually changed
    // — updateGroup reschedules next_capsule_at and clears
    // next_reminder_sent_at whenever `recurrence` is present, so passing it
    // unconditionally would re-arm that reset on every save (e.g. a pure
    // rename), risking a duplicate reminder if the save happens to land
    // inside the group's lead window.
    const original = originalScheduleRef.current;
    const scheduleChanged = !original
      || recurrence !== original.recurrence
      || JSON.stringify(anchor) !== JSON.stringify(original.anchor);
    // Re-derive from the raw text in case the custom-days field is still
    // focused (no blur fired yet) when Save is tapped.
    let finalUnlockDays = unlockDays;
    if (customDaysSelected) {
      const typed = parseInt(customDaysText, 10);
      if (!Number.isNaN(typed)) {
        finalUnlockDays = Math.max(MIN_DURATION_DAYS, Math.min(MAX_DURATION_DAYS, typed));
      }
    }
    const { error } = await updateGroup(groupId, {
      name: name.trim(),
      recurrence: scheduleChanged ? recurrence : undefined,
      anchor: scheduleChanged && recurrence !== 'manual' ? anchor : undefined,
      unlockDurationHours: finalUnlockDays * 24,
      reminderLeadHours: recurrence !== 'manual' ? reminderLeadHours : null,
    });
    setSaving(false);
    if (error) { toast.error("Couldn't save the group — try again."); return; }
    invalidate();
    navigation.goBack();
  }

  async function handleTogglePause() {
    setPausing(true);
    const wasPaused = paused;
    setPaused(!wasPaused); // optimistic
    const { error } = wasPaused
      ? await resumeGroupRecurrence(groupId)
      : await pauseGroupRecurrence(groupId);
    setPausing(false);
    if (error) {
      setPaused(wasPaused);
      toast.error(wasPaused ? "Couldn't resume this group — try again." : "Couldn't pause this group — try again.");
      return;
    }
    invalidate();
  }

  const existingIds = new Set(members.map(m => m.user_id));

  function handleSearchChange(text: string) {
    setSearch(text);
    if (debounce.current) clearTimeout(debounce.current);
    if (text.trim().length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    debounce.current = setTimeout(async () => {
      const { data } = await supabase
        .from('users')
        .select('id, display_name, avatar_url')
        .ilike('display_name', `%${text.trim()}%`)
        .neq('id', myId ?? '')
        .limit(15);
      // Exclude current members and blocked users (block-enforcement parity).
      setResults((data ?? []).filter((u: UserResult) => !existingIds.has(u.id) && !blockStore.has(u.id) && !isDemoAccountId(u.id)));
      setSearching(false);
    }, 300);
  }

  async function addMember(user: UserResult) {
    Keyboard.dismiss();
    setSearch('');
    setResults([]);
    // Optimistic: show the row immediately; the fetch below reconciles.
    setMembers(prev => [...prev, { user_id: user.id, joined_at: new Date().toISOString(), users: { display_name: user.display_name, avatar_url: user.avatar_url } }]);
    const { error } = await addGroupMember(groupId, user.id);
    if (error) {
      setMembers(prev => prev.filter(m => m.user_id !== user.id));
      toast.error("Couldn't add that member — try again.");
      return;
    }
    invalidate();
  }

  function confirmRemove() {
    if (!pendingRemoval) return;
    const { userId } = pendingRemoval;
    const removed = members.find(m => m.user_id === userId) ?? null;
    setMembers(prev => prev.filter(m => m.user_id !== userId));
    setPendingRemoval(null);
    removeGroupMember(groupId, userId).then(({ error }) => {
      if (error) {
        if (removed) setMembers(prev => prev.some(m => m.user_id === userId) ? prev : [...prev, removed]);
        toast.error("Couldn't remove that member — try again.");
      } else {
        invalidate();
      }
    });
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Manage Group</Text>
          <View style={{ width: 50 }} />
        </View>
        <ActivityIndicator color={accentColor} style={{ marginTop: 40 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Manage Group</Text>
        <TouchableOpacity onPress={handleSave} disabled={saving || !name.trim()} hitSlop={8}>
          {saving
            ? <ActivityIndicator color={accentColor} size="small" />
            : <Text style={[styles.saveBtn, !name.trim() && styles.saveBtnDisabled, { color: accentColor }]}>Save</Text>}
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Group Name</Text>
          <TextInput
            style={styles.nameInput}
            value={name}
            onChangeText={t => setName(t.slice(0, 60))}
            placeholder="Group name"
            placeholderTextColor={PLACEHOLDER_COLOR}
            maxLength={60}
          />
        </View>

        <View style={styles.section}>
          <View style={styles.labelRow}>
            <Text style={styles.sectionLabel}>Schedule</Text>
            <InfoTooltip
              title="Schedule"
              body="Anyone in this group automatically joins every future capsule it creates — there's no invite to accept, since joining the group is the consent. Manual groups only get a new capsule when someone taps “Start New Capsule.”"
            />
          </View>
          <View style={styles.recurrenceRow}>
            {RECURRENCE_OPTIONS.map(opt => {
              const active = recurrence === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  style={[styles.recurrenceChip, active && { backgroundColor: `${accentColor}26`, borderColor: accentColor }]}
                  onPress={() => setRecurrence(opt)}
                >
                  <Text style={[styles.recurrenceChipText, active && { color: accentColor }]} numberOfLines={1}>{recurrenceLabel(opt)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {recurrence !== 'manual' && (
            <>
              <TouchableOpacity
                style={styles.detailsToggle}
                onPress={toggleDetails}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={detailsOpen ? 'Collapse schedule details' : 'Expand schedule details'}
              >
                <View style={styles.detailsToggleTextWrap}>
                  <Text style={styles.detailsToggleLabel}>Schedule details</Text>
                  {!detailsOpen && (
                    <Text style={styles.detailsSummary} numberOfLines={1}>
                      {describeAnchor(recurrence, anchor).compact} · unlocks after {unlockDurationLabel(unlockHours)} · {reminderSummary(reminderLeadHours)}{paused ? ' · Paused' : ''}
                    </Text>
                  )}
                </View>
                <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={18} color="#888888" />
              </TouchableOpacity>

              {detailsOpen && (
                <View style={styles.detailsBody}>
                  <RecurrenceAnchorPicker interval={recurrence} anchor={anchor} onChange={setAnchor} />

                  <View style={styles.section}>
                    <Text style={styles.sectionLabel}>Remind Members</Text>
                    <Text style={styles.sectionHint}>Heads-up before the next capsule is auto-created.</Text>
                    <ReminderLeadPicker value={reminderLeadHours} onChange={setReminderLeadHours} />
                  </View>

                  <View style={styles.section}>
                    <View style={styles.labelRow}>
                      <Text style={styles.sectionLabel}>Upcoming Capsules</Text>
                      <InfoTooltip
                        title="Pause & Resume"
                        body="Pausing stops new capsules from being created on schedule, but keeps your recurrence settings intact. Resuming picks the next occurrence from today — it won't create capsules for any cycles you missed while paused."
                      />
                    </View>
                    {paused ? (
                      <Text style={styles.hintText}>Paused — no capsules will be created until resumed.</Text>
                    ) : (
                      computeUpcomingOccurrences(recurrence, anchor, new Date(), 3).map((d, i) => (
                        <Text key={i} style={styles.hintText}>
                          {d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </Text>
                      ))
                    )}
                    <TouchableOpacity
                      style={[styles.pauseBtn, paused && { borderColor: accentColor }]}
                      onPress={handleTogglePause}
                      disabled={pausing}
                      accessibilityRole="button"
                      accessibilityLabel={paused ? 'Resume this group\'s schedule' : 'Pause this group\'s schedule'}
                    >
                      {pausing
                        ? <ActivityIndicator color={accentColor} size="small" />
                        : <Text style={[styles.pauseBtnText, paused && { color: accentColor }]}>{paused ? 'Resume Schedule' : 'Pause Schedule'}</Text>}
                    </TouchableOpacity>
                  </View>

                  <View style={styles.section}>
                    <View style={styles.labelRow}>
                      <Text style={styles.sectionLabel}>Default Unlock Duration</Text>
                      <InfoTooltip
                        title="Default Unlock Duration"
                        body="The default lock length for capsules this group creates. Capsules created automatically on schedule use it as-is; if you start one manually instead, you can still change the unlock date before locking it."
                      />
                    </View>
                    <Text style={styles.sectionHint}>How long each capsule stays locked after it's created.</Text>
                    <View style={styles.durationRow}>
                      {DAY_PRESETS.map(opt => {
                        const active = !customDaysSelected && unlockDays === opt.days;
                        return (
                          <TouchableOpacity
                            key={opt.days}
                            style={[styles.durationChip, active && { backgroundColor: `${accentColor}26`, borderColor: accentColor }]}
                            onPress={() => selectDayPreset(opt.days)}
                          >
                            <Text style={[styles.durationChipText, active && { color: accentColor }]} numberOfLines={1}>{opt.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                      <TouchableOpacity
                        style={[styles.durationChip, customDaysSelected && { backgroundColor: `${accentColor}26`, borderColor: accentColor }]}
                        onPress={selectCustomDays}
                      >
                        <Text style={[styles.durationChipText, customDaysSelected && { color: accentColor }]} numberOfLines={1}>Custom</Text>
                      </TouchableOpacity>
                    </View>
                    {customDaysSelected && (
                      <View style={styles.customDaysRow}>
                        <TextInput
                          style={styles.customDaysInput}
                          value={customDaysText}
                          onChangeText={handleCustomDaysChange}
                          onBlur={commitCustomDays}
                          keyboardType="number-pad"
                          maxLength={3}
                          placeholder="30"
                          placeholderTextColor={PLACEHOLDER_COLOR}
                        />
                        <Text style={styles.customDaysLabel}>days</Text>
                      </View>
                    )}
                  </View>
                </View>
              )}
            </>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Members</Text>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={16} color="#555555" />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={handleSearchChange}
              placeholder="Add by name"
              placeholderTextColor={PLACEHOLDER_COLOR}
              autoCorrect={false}
            />
            {searching && <ActivityIndicator size="small" color="#555555" />}
          </View>

          {results.length > 0 && (
            <View style={styles.searchResults}>
              {results.map(user => (
                <TouchableOpacity key={user.id} style={styles.searchResultRow} onPress={() => addMember(user)}>
                  {user.avatar_url ? (
                    <Image source={transformAvatarUrl(user.avatar_url, 36)} style={styles.resultAvatar} contentFit="cover" />
                  ) : (
                    <Avatar url={null} name={user.display_name ?? '?'} size={36} />
                  )}
                  <Text style={styles.resultName}>{user.display_name ?? 'Unknown'}</Text>
                  <Ionicons name="add-circle-outline" size={20} color={accentColor} />
                </TouchableOpacity>
              ))}
            </View>
          )}

          <View style={styles.memberList}>
            {members.map(m => {
              const isCreator = m.user_id === createdBy;
              const displayName = m.users?.display_name ?? 'Member';
              return (
                <View key={m.user_id} style={styles.memberRow}>
                  <Avatar url={m.users?.avatar_url ?? null} name={displayName} size={40} />
                  <Text style={styles.memberName}>{displayName}</Text>
                  {isCreator ? (
                    <View style={[styles.ownerBadge, { borderColor: `${accentColor}50` }]}>
                      <Text style={[styles.ownerBadgeText, { color: accentColor }]}>Owner</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.removeBtn}
                      onPress={() => setPendingRemoval({ userId: m.user_id, name: displayName })}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${displayName}`}
                    >
                      <Ionicons name="person-remove-outline" size={20} color="#FF3B30" />
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      <ConfirmModal
        visible={pendingRemoval !== null}
        title="Remove member?"
        message={pendingRemoval ? `Remove ${pendingRemoval.name} from this group? They won't be added to future capsules.` : ''}
        confirmLabel="Remove"
        destructive
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemoval(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: '#1A1A1A',
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  saveBtn: { fontSize: 16, fontWeight: '700' },
  saveBtnDisabled: { opacity: 0.4 },
  scroll: { flex: 1 },
  content: { padding: 24, gap: 28, paddingBottom: 48 },
  section: { gap: 10 },
  sectionLabel: { fontSize: 13, fontWeight: '600', color: '#888888', textTransform: 'uppercase', letterSpacing: 0.5 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionHint: { fontSize: 13, color: '#888888', marginTop: -4 },
  nameInput: {
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14,
    fontSize: 16, color: '#FFFFFF', borderWidth: 1, borderColor: '#2A2A2A',
  },
  // Distinct from optionGrid/optionChip — this row always has exactly 4 items and must fit
  // on one line, so each chip takes an equal flex share instead of sizing to
  // its own text and wrapping onto a second row.
  recurrenceRow: { flexDirection: 'row', gap: 8 },
  recurrenceChip: {
    flex: 1, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4,
    borderRadius: 20, borderWidth: 1, borderColor: '#2A2A2A', backgroundColor: '#1A1A1A',
  },
  recurrenceChipText: { fontSize: 13, fontWeight: '600', color: '#888888' },
  // Collapsed-by-default "Schedule details" disclosure — mirrors CreateGroupScreen's
  // (and CreateScreen's "More options") pattern exactly: a plain toggle row,
  // no card/border, followed by a flat gapped body. A bordered box here would
  // just nest redundantly around RecurrenceAnchorPicker's own already-boxed
  // card.
  detailsToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, marginTop: 14,
  },
  detailsToggleTextWrap: { flex: 1, gap: 2 },
  detailsToggleLabel: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  detailsSummary: { fontSize: 12, color: '#888888' },
  // Each child (RecurrenceAnchorPicker, Remind Members, Upcoming Capsules,
  // Default Unlock Duration) is its own `section`-styled group, so label →
  // hint → controls keeps the same internal rhythm as every other section.
  detailsBody: { gap: 24, marginTop: 20 },
  // Presets + Custom: always exactly 4 items (3 day-count presets + Custom),
  // single-line-via-flex like the recurrence/reminder rows.
  durationRow: { flexDirection: 'row', gap: 8 },
  durationChip: {
    flex: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4,
    borderRadius: 20, borderWidth: 1, borderColor: '#2A2A2A', backgroundColor: '#1A1A1A',
  },
  durationChipText: { fontSize: 13, fontWeight: '600', color: '#888888' },
  customDaysRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  customDaysInput: {
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12,
    color: '#FFFFFF', fontSize: 16, borderWidth: 1, borderColor: '#2A2A2A',
    width: 80, textAlign: 'center',
  },
  customDaysLabel: { color: '#888888', fontSize: 15 },
  hintText: { fontSize: 13, color: '#888888' },
  pauseBtn: {
    marginTop: 4, paddingVertical: 10, borderRadius: 12, alignItems: 'center',
    borderWidth: 1, borderColor: '#2A2A2A', backgroundColor: '#1A1A1A',
  },
  pauseBtnText: { fontSize: 14, fontWeight: '600', color: '#888888' },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  searchInput: { flex: 1, fontSize: 15, color: '#FFFFFF' },
  searchResults: { backgroundColor: '#1A1A1A', borderRadius: 12, borderWidth: 1, borderColor: '#2A2A2A', overflow: 'hidden' },
  searchResultRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#2A2A2A',
  },
  resultAvatar: { width: 36, height: 36, borderRadius: 18 },
  resultName: { flex: 1, fontSize: 15, color: '#FFFFFF', fontWeight: '500' },
  memberList: { gap: 4, marginTop: 4 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  memberName: { flex: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  ownerBadge: {
    backgroundColor: '#1A1A1A', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  ownerBadgeText: { fontSize: 11, fontWeight: '600' },
  removeBtn: { padding: 4 },
});
