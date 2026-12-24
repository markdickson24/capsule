import React, { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { haptics } from '../../lib/haptics';
import { createGroup } from '../../lib/groups';
import { defaultAnchor, deviceTimeZone, ScheduleDraft } from '../../lib/groupSchedule';
import { NEW_GROUP_PALETTE } from '../../lib/homeCapsules';
import { TIER_LIMITS } from '../../lib/tierLimits';
import { useCachedFetch } from '../../hooks/useCachedFetch';
import { useEntitlements } from '../../hooks/useEntitlements';
import { useTheme } from '../../context/ThemeContext';
import { useNow } from '../../components/home/useNow';
import { icon } from '../../components/home/HomeIcons';
import { Close } from '../../components/capsule/CapsuleIcons';
import PressableScale from '../../components/PressableScale';
import FormTopBar from '../../components/group/FormTopBar';
import GroupCard, { CardPerson } from '../../components/group/GroupCard';
import ScheduleSection, { ScheduleField } from '../../components/group/ScheduleSection';
import ScheduleSheet from '../../components/group/ScheduleSheet';
import WhoStep from '../../components/group/WhoStep';
import { recurrenceGate } from '../../components/group/recurrenceGate';
import { AppStackParamList } from '../../types/navigation';

type NavProp = NativeStackNavigationProp<AppStackParamList>;

const Repeat = icon(24, 2, ['M17 2l4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'M7 22l-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3']);

export default function CreateGroupScreen() {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavProp>();
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const myId = sessionStore.get()?.user?.id ?? '';
  const now = useNow(60_000);

  const [name, setName] = useState('');
  const [draft, setDraft] = useState<ScheduleDraft>(() => ({
    recurrence: 'manual', anchor: defaultAnchor(), timeZone: deviceTimeZone(), reminderLeadHours: 24,
  }));
  const [added, setAdded] = useState<CardPerson[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [field, setField] = useState<ScheduleField | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [footer, setFooter] = useState(120);

  const { data: me } = useCachedFetch<CardPerson | null>(`card-face:${myId}`, async () => {
    const { data } = await supabase.from('users').select('display_name, avatar_url').eq('id', myId).maybeSingle();
    return data ? { id: myId, name: data.display_name ?? '', avatarUrl: data.avatar_url } : null;
  });

  // "Who's in?" is a step of this screen: back returns to the form, not out of it.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !choosing });
    if (!choosing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setChoosing(false); return true; });
    return () => sub.remove();
  }, [choosing, navigation]);

  const free = !entitlementsLoading && !isPro;
  const ready = name.trim().length > 0;

  async function handleCreate() {
    const repeats = draft.recurrence !== 'manual';
    // While entitlements load, let it through: the server's GROUP_RECURRENCE_PRO decides.
    if (repeats && free) { recurrenceGate(); return; }
    setError(null);
    setCreating(true);
    const { groupId, error: err, memberError } = await createGroup({
      name: name.trim(),
      memberIds: added.map(p => p.id),
      recurrence: draft.recurrence,
      anchor: repeats ? draft.anchor : undefined,
      timeZone: draft.timeZone,
      // For capsules someone starts by hand; scheduled ones open on the schedule.
      unlockDurationHours: 30 * 24,
      reminderLeadHours: repeats ? draft.reminderLeadHours : null,
    });
    setCreating(false);
    if (err || !groupId) {
      if (err === 'GROUP_RECURRENCE_PRO') recurrenceGate();
      else setError(err ?? 'Could not create group.');
      return;
    }
    if (memberError) toast.error("Couldn't add some members — add them from the group page.");
    haptics.success();
    cache.invalidate('groups');
    navigation.replace('GroupDetail', { groupId, justCreated: true });
  }

  if (choosing) return <WhoStep added={added} onChange={setAdded} onBack={() => setChoosing(false)} />;

  const people = [me ?? { id: myId, name: '', avatarUrl: null }, ...added];

  return (
    <View style={styles.screen}>
      <FormTopBar
        title="New group"
        icon={<Close size={20} color="#FFFFFF" />}
        label="Close"
        onPress={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: footer }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <GroupCard
          palette={NEW_GROUP_PALETTE}
          name={name}
          onChangeName={setName}
          people={people}
          onPeople={() => setChoosing(true)}
        />
        <ScheduleSection
          draft={draft}
          people={people.length}
          now={now}
          mode="new"
          onRecurrence={recurrence => {
            if (recurrence !== 'manual' && free) { recurrenceGate(); return; }
            setDraft({ ...draft, recurrence });
          }}
          onEdit={setField}
        />
      </ScrollView>

      <View style={styles.footer} onLayout={e => setFooter(e.nativeEvent.layout.height)} pointerEvents="box-none">
        <LinearGradient colors={['rgba(10,10,10,0)', '#0A0A0A']} style={styles.fade} pointerEvents="none" />
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          {free && (
            <>
              <PressableScale
                style={styles.offer}
                scaleTo={0.98}
                onPress={recurrenceGate}
                accessibilityRole="button"
                accessibilityLabel="Want it to repeat? Comes with Capsule Pro"
              >
                <Repeat size={20} color="#FFFFFF" />
                <View style={styles.offerText}>
                  <Text style={styles.offerTitle} maxFontSizeMultiplier={1.3}>Want it to repeat?</Text>
                  <Text style={styles.offerSub} maxFontSizeMultiplier={1.3}>Comes with Capsule Pro</Text>
                </View>
                <View style={[styles.pro, { backgroundColor: `${accentColor}29` }]}>
                  <Text style={[styles.proText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>Pro</Text>
                </View>
              </PressableScale>
              <Text style={styles.cap} maxFontSizeMultiplier={1.3}>
                Free capsules hold up to {TIER_LIMITS.free.membersPerCapsule} people, you included.
              </Text>
            </>
          )}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <PressableScale
            style={[styles.create, { backgroundColor: accentColor }, !ready && styles.disabled]}
            onPress={handleCreate}
            disabled={!ready || creating}
            accessibilityRole="button"
            accessibilityLabel="Create group"
            accessibilityState={{ disabled: !ready || creating, busy: creating }}
          >
            {creating
              ? <ActivityIndicator color={onAccentColor} />
              : <Text style={[styles.createText, { color: onAccentColor }]} maxFontSizeMultiplier={1.3}>Create group</Text>}
          </PressableScale>
        </View>
      </View>

      <ScheduleSheet field={field} draft={draft} mode="new" now={now} onApply={setDraft} onClose={() => setField(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  content: { paddingHorizontal: 16, paddingTop: 10, gap: 14 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  fade: { height: 32 },
  bottom: { backgroundColor: '#0A0A0A', paddingHorizontal: 16, gap: 12 },
  offer: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 68, borderRadius: 18, backgroundColor: '#1A1A1A', paddingHorizontal: 14 },
  offerText: { flex: 1, gap: 2 },
  offerTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  offerSub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  pro: { height: 30, borderRadius: 15, paddingHorizontal: 12, justifyContent: 'center' },
  proText: { fontSize: 13, fontWeight: '600' },
  cap: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
  error: { fontSize: 14, color: '#FF3B30', textAlign: 'center' },
  create: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  createText: { fontSize: 17, fontWeight: '700' },
});
