import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import {
  getCollectingOpening, getGroup, getGroupMembers, updateGroup, pauseGroupRecurrence, resumeGroupRecurrence,
  GroupMemberProfile,
} from '../../lib/groups';
import { deviceTimeZone, editableSchedule, groupPatch, ScheduleDraft } from '../../lib/groupSchedule';
import { ownerFirst } from '../../lib/groupTimeline';
import { paletteFor } from '../../lib/homeCapsules';
import type { RecurrenceInterval } from '../../lib/recurrence';
import { useCachedFetch } from '../../hooks/useCachedFetch';
import { useEntitlements } from '../../hooks/useEntitlements';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useTheme } from '../../context/ThemeContext';
import { useNow } from '../../components/home/useNow';
import { ChevronLeft } from '../../components/capsule/CapsuleIcons';
import RetryPrompt from '../../components/RetryPrompt';
import PressableScale from '../../components/PressableScale';
import FormTopBar from '../../components/group/FormTopBar';
import GroupCard from '../../components/group/GroupCard';
import ScheduleSection, { ScheduleField } from '../../components/group/ScheduleSection';
import ScheduleSheet from '../../components/group/ScheduleSheet';
import GroupPeopleSheet from '../../components/group/GroupPeopleSheet';
import { recurrenceGate } from '../../components/group/recurrenceGate';
import { AppStackParamList } from '../../types/navigation';

type NavProp = NativeStackNavigationProp<AppStackParamList>;
type RoutePropType = RouteProp<AppStackParamList, 'ManageGroup'>;

interface Form { name: string; draft: ScheduleDraft }

export default function ManageGroupScreen() {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavProp>();
  const { groupId } = useRoute<RoutePropType>().params;
  const myId = sessionStore.get()?.user?.id ?? null;
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const blocked = useBlockedUsers();
  const now = useNow(60_000);

  const [saved, setSaved] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [paused, setPaused] = useState(false);
  const [collecting, setCollecting] = useState<number | null>(null);
  const [pausing, setPausing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [field, setField] = useState<ScheduleField | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const loaded = useRef(false);
  const toggling = useRef(false);

  const { data: members, loading: membersLoading, refresh: refreshMembers } = useCachedFetch<GroupMemberProfile[]>(
    `group-members:${groupId}`,
    () => getGroupMembers(groupId),
  );
  // A failed read comes back empty, and a group always holds its creator.
  const lastRoster = useRef<GroupMemberProfile[] | null>(null);
  if (members?.length) lastRoster.current = members;
  const roster = lastRoster.current;

  const load = useCallback(async () => {
    setFailed(false);
    const group = await getGroup(groupId);
    if (loaded.current) return;
    if (!group) { setFailed(true); return; }
    // Creator only, like the RLS that would reject anyone else's update.
    if (group.created_by !== myId) { navigation.goBack(); return; }
    const opening = await getCollectingOpening(group);
    if (loaded.current) return;
    setCollecting(opening);
    const loadedForm: Form = {
      name: group.name,
      draft: {
        recurrence: group.recurrence_interval,
        ...editableSchedule(group, deviceTimeZone(), new Date()),
        reminderLeadHours: group.reminder_lead_hours,
      },
    };
    loaded.current = true;
    setSaved(loadedForm);
    setForm(loadedForm);
    setPaused(group.recurrence_paused_at !== null);
  }, [groupId, myId, navigation]);

  // Coming back from a profile or the Pro screen must not wipe unsaved edits.
  useFocusEffect(useCallback(() => {
    if (!loaded.current) { load(); return; }
    refreshMembers(true);
    getGroup(groupId).then(group => {
      if (group && !toggling.current) setPaused(group.recurrence_paused_at !== null);
    });
  }, [load, refreshMembers, groupId]));

  const ready = !!saved && !!form && !!roster;
  const loadFailed = failed || (!ready && !!saved && !membersLoading);
  const { timedOut, reset } = useLoadingTimeout(!ready && !loadFailed);

  const patch = ready ? groupPatch(saved, form) : {};
  const canSave = Object.keys(patch).length > 0 && !!form?.name.trim();

  function invalidate() {
    cache.invalidate('groups', `group:${groupId}`, `group-members:${groupId}`);
  }

  async function handleSave() {
    setSaving(true);
    const { error } = await updateGroup(groupId, patch);
    setSaving(false);
    if (error) { toast.error("Couldn't save the group — try again."); return; }
    invalidate();
    navigation.goBack();
  }

  async function handleTogglePause() {
    const wasPaused = paused;
    toggling.current = true;
    setPausing(true);
    setPaused(!wasPaused);
    const { error } = wasPaused
      ? await resumeGroupRecurrence(groupId)
      : await pauseGroupRecurrence(groupId);
    toggling.current = false;
    setPausing(false);
    if (error) {
      setPaused(wasPaused);
      toast.error(wasPaused ? "Couldn't resume this group — try again." : "Couldn't pause this group — try again.");
      return;
    }
    invalidate();
  }

  const bar = (
    <FormTopBar
      title="Manage group"
      icon={<ChevronLeft size={20} color="#FFFFFF" />}
      label="Back"
      onPress={() => navigation.goBack()}
      right={(
        <PressableScale
          style={styles.save}
          onPress={handleSave}
          disabled={!canSave || saving}
          accessibilityRole="button"
          accessibilityLabel="Save"
          accessibilityState={{ disabled: !canSave || saving, busy: saving }}
        >
          {saving
            ? <ActivityIndicator color={accentColor} size="small" />
            : <Text style={[styles.saveText, canSave && { color: accentColor }]} maxFontSizeMultiplier={1.2}>Save</Text>}
        </PressableScale>
      )}
    />
  );

  if (!ready) {
    return (
      <View style={styles.screen}>
        {bar}
        {loadFailed || timedOut ? (
          <RetryPrompt
            message={loadFailed ? 'Couldn’t load this group' : undefined}
            onRetry={() => { reset(); load(); refreshMembers(true); }}
          />
        ) : (
          <ActivityIndicator color={accentColor} style={styles.spinner} />
        )}
      </View>
    );
  }

  const { draft } = form;
  const setDraft = (next: ScheduleDraft) => setForm({ ...form, draft: next });
  const people = ownerFirst(roster.filter(m => !blocked.has(m.user_id)), myId!)
    .map(m => ({ id: m.user_id, name: m.users?.display_name ?? 'Member', avatarUrl: m.users?.avatar_url ?? null }));

  function selectRecurrence(recurrence: RecurrenceInterval) {
    // A lapsed owner can keep, pause or turn off what's saved, not pick a new one.
    if (recurrence !== 'manual' && recurrence !== saved!.draft.recurrence && !entitlementsLoading && !isPro) {
      recurrenceGate();
      return;
    }
    const back = recurrence === saved!.draft.recurrence;
    setDraft({ ...draft, recurrence, anchor: back ? saved!.draft.anchor : draft.anchor });
  }

  return (
    <View style={styles.screen}>
      {bar}
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <GroupCard
          palette={paletteFor(groupId)}
          name={form.name}
          onChangeName={name => setForm({ ...form, name })}
          people={people}
          onPeople={() => setPeopleOpen(true)}
          pencil
        />
        <ScheduleSection
          draft={draft}
          saved={saved.draft}
          people={people.length}
          now={now}
          mode="manage"
          paused={paused}
          collecting={collecting}
          pauseRow={saved.draft.recurrence !== 'manual' ? { busy: pausing, onToggle: handleTogglePause } : undefined}
          onRecurrence={selectRecurrence}
          onEdit={setField}
        />
        <Text style={styles.note} maxFontSizeMultiplier={1.3}>
          {collecting === null
            ? 'Changes apply to capsules made from now on.'
            : 'Changes start with the next capsule. This one keeps its date.'}
        </Text>
      </ScrollView>

      <ScheduleSheet
        field={field}
        draft={draft}
        saved={saved.draft}
        mode="manage"
        now={now}
        collecting={collecting}
        onApply={setDraft}
        onClose={() => setField(null)}
      />
      <GroupPeopleSheet
        visible={peopleOpen}
        onClose={() => setPeopleOpen(false)}
        groupId={groupId}
        creatorId={myId!}
        repeats={saved.draft.recurrence !== 'manual'}
        members={roster}
        onOpenPerson={userId => navigation.navigate('PublicProfile', { userId })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  content: { paddingHorizontal: 16, paddingTop: 10, gap: 14 },
  save: { height: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  saveText: { fontSize: 17, fontWeight: '600', color: '#888888' },
  spinner: { marginTop: 40 },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center', marginTop: 8 },
});
