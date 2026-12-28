import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationAction, usePreventRemove } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import PressableScale from '../../components/PressableScale';
import RetryPrompt from '../../components/RetryPrompt';
import SkeletonBox from '../../components/Skeleton';
import { ChevronLeft, ChevronRight, Users } from '../../components/capsule/CapsuleIcons';
import CreateButton from '../../components/create/CreateButton';
import { Calendar, Sliders } from '../../components/create/CreateIcons';
import DateSheet from '../../components/create/DateSheet';
import ModeTabs from '../../components/create/ModeTabs';
import type { FieldErrors } from '../../components/create/types';
import EditCard, { CARD_HEIGHT } from '../../components/edit/EditCard';
import OptionsSheet from '../../components/create/OptionsSheet';
import UploadDateSheet from '../../components/create/UploadDateSheet';
import { useAfterClose } from '../../components/capsule/SheetAfterClose';
import ConfirmModal from '../../components/ConfirmModal';
import FormTopBar from '../../components/group/FormTopBar';
import { useTheme } from '../../context/ThemeContext';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { cache } from '../../lib/cache';
import { validateDraft } from '../../lib/createFlow';
import {
  EditForm, EditRow, editOpensLine, editOptionsSummary, isEdited, movesFor, toDraft, toForm, toUpdate, unlockChanged,
} from '../../lib/editCapsule';
import { sessionStore } from '../../lib/sessionStore';
import { supabase } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { AppStackParamList } from '../../types/navigation';
import { isLiveActivitySupported } from '../../../modules/expo-live-activity';

type Props = NativeStackScreenProps<AppStackParamList, 'EditCapsule'>;

type Loaded = {
  form: EditForm;
  ownerId: string;
  coverKey: string | null;
  surprise: boolean;
  /** Joined members, the owner included. */
  people: number;
};

// How far down the card its note ends: kept above the keyboard.
const INPUTS_BOTTOM = 230;

export default function EditCapsuleScreen({ route, navigation }: Props) {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const scroll = useRef<ScrollView>(null);
  const { capsuleId } = route.params;
  const liveSupported = isLiveActivitySupported();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [failed, setFailed] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  /** It unlocked while this screen was open, so nothing may change. */
  const [opened, setOpened] = useState(false);
  const [sheet, setSheet] = useState<'date' | 'start' | 'close' | 'options' | null>(null);
  /** The open date sheet came from More options, which returns once it's gone. */
  const fromOptions = useRef(false);
  const reopen = useAfterClose(() => setSheet(null));
  const [saved, setSaved] = useState(false);
  // The navigation the user attempted while there were unsaved changes.
  const [leaveAction, setLeaveAction] = useState<NavigationAction | null>(null);
  const savingRef = useRef(false);
  const attempt = useRef(0);

  const load = useCallback(async () => {
    const mine = ++attempt.current;
    setFailed(false);
    const session = sessionStore.get();
    if (!session) { navigation.goBack(); return; }

    const { data, error } = await supabase
      .from('capsules')
      .select('owner_id, title, description, status, unlock_at, contribution_lock_at, contribution_start_at, unlock_mode, superlative_voting_hours, live_activity_enabled, owner_preview_locked, cover_key, capsule_members(joined_at)')
      .eq('id', capsuleId)
      .single();

    // A retry may have overtaken this one, and the form may hold edits by now.
    if (mine !== attempt.current) return;
    if (error || !data) { setFailed(true); return; }
    const row = data as unknown as EditRow & {
      owner_id: string; status: string; owner_preview_locked: boolean;
      cover_key: string | null; capsule_members: { joined_at: string | null }[] | null;
    };
    if (row.owner_id !== session.user.id || row.status === 'unlocked') { navigation.goBack(); return; }

    const next = toForm(row);
    setForm(next);
    setLoaded({
      form: next,
      ownerId: row.owner_id,
      coverKey: row.cover_key,
      surprise: row.owner_preview_locked,
      people: (row.capsule_members ?? []).filter(m => m.joined_at != null).length,
    });
  }, [capsuleId, navigation]);

  const start = useCallback(() => { load().catch(() => setFailed(true)); }, [load]);
  useEffect(start, [start]);

  const { timedOut, reset } = useLoadingTimeout(!form && !failed);

  const covers = useCapsuleCovers(loaded
    ? [{ id: capsuleId, owner_id: loaded.ownerId, cover_key: loaded.coverKey, status: 'active' }]
    : null);

  const dirty = !!form && !!loaded && isEdited(form, loaded.form);

  // As on Edit profile: covers the back chevron, swipe back and hardware back.
  // An opened capsule can't be saved, so there is nothing to ask about.
  usePreventRemove(!saved && !opened && (dirty || saving), ({ data }) => {
    if (!savingRef.current) setLeaveAction(data.action);
  });

  // Declared after usePreventRemove so the guard is already off when this runs.
  useEffect(() => {
    if (saved) navigation.goBack();
  }, [saved, navigation]);

  const bar = (
    <FormTopBar
      title="Edit capsule"
      icon={<ChevronLeft size={20} color="#FFFFFF" />}
      label="Back"
      onPress={() => navigation.goBack()}
    />
  );

  if (!form || !loaded) {
    return (
      <View style={styles.screen}>
        {bar}
        {failed || timedOut ? (
          <RetryPrompt
            message={failed ? 'Couldn’t load this capsule' : undefined}
            onRetry={() => { reset(); start(); }}
          />
        ) : (
          <View style={styles.content} testID="edit-skeleton">
            <SkeletonBox height={CARD_HEIGHT} borderRadius={26} />
            <SkeletonBox height={140} borderRadius={18} />
            <SkeletonBox height={62} borderRadius={16} />
          </View>
        )}
      </View>
    );
  }

  const now = new Date();
  const patch = (next: Partial<EditForm>) => {
    setForm(f => f && { ...f, ...next });
    setErrors({});
  };
  const together = form.unlockMode === 'proximity';
  const opens = editOpensLine(form, now);
  const optionsError = errors.startAt ?? errors.closeAt ?? errors.votingHours;

  async function handleSave() {
    if (!form || !loaded || savingRef.current) return;
    Keyboard.dismiss();
    const invalid = validateDraft(toDraft(form, new Date()), new Date(), {
      unlockChanged: unlockChanged(form, loaded.form),
    });
    setErrors(invalid ?? {});
    if (invalid) return;

    savingRef.current = true;
    setSaving(true);
    // Only while still locked: it may have opened since this screen loaded.
    const { error, count } = await supabase
      .from('capsules')
      .update(toUpdate(form), { count: 'exact' })
      .eq('id', capsuleId)
      .eq('status', 'active');
    if (!error) cache.invalidate('capsules');
    if (error || count === 0) {
      savingRef.current = false;
      setSaving(false);
      if (error) toast.error("Couldn't save. Try again.");
      else setOpened(true);
      return;
    }
    setSaved(true);
  }

  const open = (next: 'date' | 'options') => () => { Keyboard.dismiss(); setSheet(next); };
  const closeDateSheet = () => {
    if (!fromOptions.current) { setSheet(null); return; }
    fromOptions.current = false;
    reopen.closeThen(() => setSheet('options'));
  };
  const draft = toDraft(form, now, loaded.surprise);

  const dateRow = (
    <>
      {together ? <Users size={20} color={accentColor} /> : <Calendar size={20} color={accentColor} />}
      <View style={styles.text}>
        <Text style={styles.dateTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}>{opens.title}</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{opens.sub}</Text>
      </View>
    </>
  );

  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      {bar}
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onLayout={e => {
          if (keyboard) scroll.current?.scrollTo({ y: Math.max(0, INPUTS_BOTTOM - e.nativeEvent.layout.height) });
        }}
      >
        <EditCard
          capsuleId={capsuleId}
          cover={covers[capsuleId]}
          title={form.title}
          note={form.note}
          onTitle={title => patch({ title })}
          onNote={note => patch({ note })}
          mode={form.unlockMode}
          unlockAt={form.unlockAt}
          surprise={loaded.surprise}
          error={errors.title ?? errors.note}
        />

        <View style={styles.opens}>
          <View style={styles.opensHead}>
            <Text style={styles.opensTitle} maxFontSizeMultiplier={1.3}>Opens</Text>
            <ModeTabs value={form.unlockMode} onChange={unlockMode => patch({ unlockMode })} size="small" />
          </View>
          {together ? (
            <View style={styles.dateRow}>{dateRow}</View>
          ) : (
            <PressableScale
              style={styles.dateRow}
              scaleTo={0.98}
              onPress={open('date')}
              accessibilityRole="button"
              accessibilityLabel={`Opens ${opens.title}, ${opens.sub}. Change date`}
            >
              {dateRow}
              <ChevronRight size={18} color="#888888" strokeWidth={2} />
            </PressableScale>
          )}
          {errors.unlockAt ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{errors.unlockAt}</Text> : null}
        </View>

        <PressableScale style={styles.more} scaleTo={0.98} onPress={open('options')} accessibilityRole="button">
          <Sliders size={20} color="#FFFFFF" />
          <View style={styles.text}>
            <Text style={styles.moreTitle} maxFontSizeMultiplier={1.3}>More options</Text>
            <Text style={optionsError ? styles.error : styles.sub} maxFontSizeMultiplier={1.3}>
              {optionsError ?? editOptionsSummary(form, liveSupported)}
            </Text>
          </View>
          <ChevronRight size={18} color="#888888" strokeWidth={2} />
        </PressableScale>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: keyboard ? 8 : Math.max(insets.bottom + 4, 16) }]}>
        <Text style={[styles.note, opened && styles.error]} maxFontSizeMultiplier={1.3} accessibilityLiveRegion="polite">
          {opened ? 'This capsule has already opened.' : 'Changes show up for everyone in the capsule.'}
        </Text>
        <CreateButton label="Save changes" onPress={handleSave} loading={saving} disabled={!dirty || opened} />
      </View>

      <DateSheet
        visible={sheet === 'date'}
        onClose={closeDateSheet}
        onClosed={reopen.flush}
        draft={draft}
        saved={loaded.form}
        note={movesFor(loaded.people)}
        onDone={({ unlockMode, unlockAt }) => { patch({ unlockMode, unlockAt }); closeDateSheet(); }}
      />
      {(['start', 'close'] as const).map(kind => (
        <UploadDateSheet
          key={kind}
          kind={kind}
          visible={sheet === kind}
          onClose={closeDateSheet}
          onClosed={reopen.flush}
          draft={draft}
          onDone={date => {
            patch(kind === 'start' ? { startAt: date } : { closeAt: date });
            closeDateSheet();
          }}
        />
      ))}
      <OptionsSheet
        visible={sheet === 'options'}
        onClose={() => setSheet(null)}
        draft={draft}
        patch={patch}
        errors={errors}
        liveSupported={liveSupported}
        created
        onOpenDate={which => { fromOptions.current = true; setSheet(which); }}
      />
      <ConfirmModal
        visible={!!leaveAction}
        title="Discard changes?"
        message="Your changes haven't been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setLeaveAction(null)}
        onConfirm={() => {
          const action = leaveAction;
          setLeaveAction(null);
          if (action) navigation.dispatch(action);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  content: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  opens: { backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 18, padding: 15, gap: 12 },
  opensHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  opensTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  dateRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60,
    backgroundColor: '#242424', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
  },
  text: { flex: 1, gap: 1 },
  dateTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  more: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62,
    borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10,
  },
  moreTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  error: { fontSize: 13, fontWeight: '500', color: '#FF6961' },
  footer: { paddingHorizontal: 16, paddingTop: 8, gap: 18 },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
});
