import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Keyboard, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { AppStackParamList } from '../../types/navigation';
import CreateButton from '../../components/create/CreateButton';
import CreateTopBar from '../../components/create/CreateTopBar';
import DateSheet from '../../components/create/DateSheet';
import DetailsStep from '../../components/create/DetailsStep';
import GroupPickerSheet from '../../components/create/GroupPickerSheet';
import MomentStep, { MomentCard } from '../../components/create/MomentStep';
import OptionsSheet from '../../components/create/OptionsSheet';
import PeopleStep from '../../components/create/PeopleStep';
import PreviewCard from '../../components/create/PreviewCard';
import SealedView from '../../components/create/SealedView';
import StepTransition, { type Step } from '../../components/create/StepTransition';
import type { CreateDraft, FieldErrors, PatchDraft } from '../../components/create/types';
import UploadDateSheet from '../../components/create/UploadDateSheet';
import { useAfterClose } from '../../components/capsule/SheetAfterClose';
import ConfirmModal from '../../components/ConfirmModal';
import { capsuleMorph } from '../../components/CapsuleMorph';
import { useEntitlements } from '../../hooks/useEntitlements';
import { initialDraft, inviteLimit, isDirty, MOMENTS, validateDraft, withMoment } from '../../lib/createFlow';
import type { FriendProfile } from '../../lib/friends';
import { getGroup, getGroupMembers } from '../../lib/groups';
import { paletteFor } from '../../lib/homeCapsules';
import { EASE_OUT } from '../../lib/motion';
import { proGateHit } from '../../lib/proGate';
import { submitCapsule, type LostAttempt } from '../../lib/submitCapsule';
import { limitsForTier, unsyncedPlan } from '../../lib/tierLimits';
import { toast } from '../../lib/toast';
import { isLiveActivitySupported } from '../../../modules/expo-live-activity';

/** A second tap this soon after a step appears was meant for the last one. */
const TAP_GUARD_MS = 350;
const GROUP_FAILED = "Couldn't load the group. Check your connection and try again.";

type Sealed = { capsuleId: string; invited: FriendProfile[]; coverKey: string | null; draft: CreateDraft };

/** Errors that an edit makes stale. */
function clearErrors(errors: FieldErrors, patch: Partial<CreateDraft>): FieldErrors {
  const next = { ...errors };
  delete next.general;
  if ('title' in patch) delete next.title;
  if ('note' in patch) delete next.note;
  if ('votingHours' in patch) delete next.votingHours;
  // The dates are judged against each other.
  if ('unlockAt' in patch || 'unlockMode' in patch || 'startAt' in patch || 'closeAt' in patch) {
    delete next.unlockAt;
    delete next.startAt;
    delete next.closeAt;
  }
  return next;
}

export default function CreateScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const params = useRoute<RouteProp<AppStackParamList, 'CreateCapsule'>>().params;
  const pendingMedia = params?.pendingMedia?.length ? params.pendingMedia : null;
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const insets = useSafeAreaInsets();

  const [initial] = useState(() => initialDraft({
    title: params?.presetTitle,
    note: params?.presetDescription,
    group: params?.groupId ? { id: params.groupId, name: null } : null,
    groupUnlockHours: params?.groupUnlockHours,
  }, new Date()));
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<Step>('moment');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sheet, setSheet] = useState<'date' | 'start' | 'close' | 'options' | 'group' | null>(null);
  /** The open date sheet came from More options, which returns once it's gone. */
  const fromOptions = useRef(false);
  const reopen = useAfterClose(() => setSheet(null));
  const [confirmClose, setConfirmClose] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sealed, setSealed] = useState<Sealed | null>(null);
  const [typing, setTyping] = useState(false);

  // Refs, because a second tap lands before the next render.
  const busy = useRef(false);
  const leaving = useRef(false);
  /** A create whose reply never came, so a retry doesn't make a second one. */
  const lost = useRef<LostAttempt | null>(null);
  const steppedAt = useRef(0);
  /** The date a group's schedule set, so removing the group can take it back. */
  const groupDate = useRef(params?.groupUnlockHours ? initial.unlockAt : null);
  const momentCards = useRef<Partial<Record<CreateDraft['occasion'], any>>>({});
  const previewNode = useRef<any>(null);
  const reveal = useRef(new Animated.Value(0)).current;

  const patch: PatchDraft = useCallback(change => {
    setDraft(d => ({ ...d, ...change }));
    setErrors(e => clearErrors(e, change));
  }, []);

  // A route from a group carries no name.
  useEffect(() => {
    const id = params?.groupId;
    if (!id) return;
    getGroup(id).catch(() => null).then(group => {
      if (!group) {
        toast.error(GROUP_FAILED);
        setErrors(e => ({ ...e, general: GROUP_FAILED }));
        return;
      }
      setDraft(d => (d.group?.id === id ? { ...d, group: { id, name: group.name } } : d));
    });
  }, []);

  // iOS lays the keyboard over the button. Elsewhere the screen can shrink,
  // which would lift the button onto the field being typed in.
  useEffect(() => {
    if (Platform.OS === 'ios') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const onFree = !entitlementsLoading && !isPro;
  // While loading, treat them as Pro: never paywall a paying user on a guess.
  const limit = inviteLimit(limitsForTier(onFree ? 'free' : 'pro').membersPerCapsule);

  function onPeopleLimit() {
    if (!onFree) {
      toast.error(`A capsule holds up to ${limit + 1} people.`);
      return;
    }
    proGateHit({
      currentUserIsHost: true,
      guestMessage: '',
      title: 'This capsule is full',
      ownerMessage: 'With Capsule Pro a capsule holds up to 50 people.',
    });
  }

  function go(next: Step) {
    Keyboard.dismiss();
    steppedAt.current = Date.now();
    setStep(next);
  }

  /** Shows what is wrong with the draft, if anything is. */
  function invalid(d: CreateDraft): boolean {
    const found = validateDraft(d, new Date());
    setErrors(found ?? {});
    if (found && step !== 'details') go('details');
    return !!found;
  }

  function fail(message: string) {
    busy.current = false;
    setSaving(false);
    setErrors({ general: message });
    toast.error(message);
    if (step !== 'details') go('details');
  }

  async function lock(d: CreateDraft) {
    if (busy.current || invalid(d)) return;
    // Picked while the tier was still unknown.
    if (!d.group && d.invitees.length > limit) { onPeopleLimit(); return; }
    busy.current = true;
    setSaving(true);
    Keyboard.dismiss();
    if (d.group) {
      const members = await getGroupMembers(d.group.id).catch(() => []);
      if (!members.length) { fail(GROUP_FAILED); return; }
    }
    const result = await submitCapsule(d, { isPro, entitlementsLoading, pendingMedia, lost });
    if (!result.ok) {
      if (result.reason === 'error') { fail(result.message); return; }
      busy.current = false;
      setSaving(false);
      proGateHit({
        currentUserIsHost: true,
        guestMessage: '',
        title: "You've reached 3 capsules",
        ownerMessage: 'With Capsule Pro you can have as many active capsules as you like.',
        // The server refused, so its record of this person says free.
        plan: unsyncedPlan('free', true, isPro, entitlementsLoading),
      });
      return;
    }
    // `busy` stays set: nothing may create a second capsule.
    steppedAt.current = Date.now();
    setSealed({
      capsuleId: result.capsuleId,
      invited: result.invited,
      coverKey: result.coverKey,
      // A cover that didn't save isn't shown as if it had.
      draft: { ...d, coverUri: result.coverKey ? d.coverUri : null },
    });
    Animated.timing(reveal, { toValue: 1, duration: 220, easing: EASE_OUT, useNativeDriver: true }).start();
  }

  const tooSoon = () => Date.now() - steppedAt.current < TAP_GUARD_MS;

  function onMain() {
    if (busy.current || tooSoon()) return;
    if (step === 'moment') go('details');
    else if (step === 'details' && !draft.group) { if (!invalid(draft)) go('people'); }
    else lock(draft);
  }

  function onLeading() {
    if (busy.current) return;
    if (step === 'people') go('details');
    else if (step === 'details') go('moment');
    else if (pendingMedia || isDirty(draft, initial)) setConfirmClose(true);
    else navigation.goBack();
  }

  const back = useRef(onLeading);
  back.current = onLeading;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false;
      back.current();
      return true;
    });
    return () => sub.remove();
  }, [navigation]);

  function pickGroup(g: { id: string; name: string | null; unlockHours: number | null }) {
    const unlockAt = g.unlockHours ? new Date(Date.now() + g.unlockHours * 3_600_000) : null;
    groupDate.current = unlockAt;
    patch({ group: { id: g.id, name: g.name }, ...(unlockAt && { unlockAt, unlockPicked: true }) });
  }

  function clearGroup() {
    const fromGroup = groupDate.current?.getTime() === draft.unlockAt.getTime();
    groupDate.current = null;
    setDraft(d => (fromGroup
      ? withMoment({ ...d, group: null, unlockPicked: false }, d.occasion, new Date())
      : { ...d, group: null }));
    setErrors({});
  }

  function closeDateSheet() {
    if (!fromOptions.current) { setSheet(null); return; }
    fromOptions.current = false;
    reopen.closeThen(() => setSheet('options'));
  }

  function openSealed(card: any, face: React.ReactNode) {
    // A tap that lands as Sealed appears was meant for the step before.
    if (!sealed || leaving.current || tooSoon()) return;
    leaving.current = true;
    const { capsuleId, coverKey, draft: d } = sealed;
    const colors = paletteFor(capsuleId).hero;
    capsuleMorph.open(
      capsuleId,
      {
        node: card,
        radius: 26,
        colors,
        cover: d.coverUri && coverKey ? { url: d.coverUri, cacheKey: coverKey } : undefined,
        icon: d.unlockMode === 'proximity' ? 'together' : 'lock',
        veil: (
          <View style={StyleSheet.absoluteFill}>
            {!d.coverUri && (
              <LinearGradient colors={colors} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={StyleSheet.absoluteFill} />
            )}
            <LinearGradient
              colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.88)']}
              locations={[0, 0.35, 1]}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ),
        face: <View style={StyleSheet.absoluteFill}>{face}</View>,
        pushed: true,
      },
      fromCard => navigation.replace('CapsuleDetail', { capsuleId, justCreated: true, fromCard }),
    );
  }

  function addPhoto() {
    if (!sealed || leaving.current || tooSoon()) return;
    leaving.current = true;
    navigation.popTo('Tabs', { screen: 'Camera', params: { targetCapsuleId: sealed.capsuleId } });
  }

  const steps = draft.group ? 2 : 3;
  const count = draft.invitees.length;
  const moment = MOMENTS.find(m => m.key === draft.occasion)!;
  const locks = step === 'people' || (step === 'details' && !!draft.group);
  const label = step === 'moment'
    ? (draft.occasion === 'general' ? 'Continue' : `Continue with ${moment.label}`)
    : !locks ? 'Next: invite people'
    : step === 'people' && count ? `Lock & invite ${count}` : 'Lock capsule';

  function renderStep(which: Step, lifted: boolean) {
    if (which === 'moment') {
      return (
        <MomentStep
          value={draft.occasion}
          onChange={occasion => { setDraft(d => withMoment(d, occasion, new Date())); setErrors({}); }}
          group={draft.group}
          onGroupPress={() => setSheet('group')}
          onClearGroup={clearGroup}
          cardRef={key => node => { momentCards.current[key] = node; }}
          lifted={lifted}
        />
      );
    }
    if (which === 'details') {
      return (
        <DetailsStep
          draft={draft}
          patch={patch}
          errors={errors}
          pendingMedia={pendingMedia}
          onOpenDate={() => setSheet('date')}
          onOpenOptions={() => setSheet('options')}
          previewRef={node => { previewNode.current = node; }}
          lifted={lifted}
        />
      );
    }
    return (
      <PeopleStep draft={draft} patch={patch} limit={limit} onFree={onFree} onLimit={onPeopleLimit} />
    );
  }

  return (
    <View style={styles.screen}>
      <Animated.View
        style={[styles.fill, { opacity: reveal.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
        pointerEvents={sealed ? 'none' : 'auto'}
        accessibilityElementsHidden={!!sealed}
        importantForAccessibility={sealed ? 'no-hide-descendants' : 'auto'}
      >
        <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
          <CreateTopBar
            step={STEP_NUMBER[step]}
            steps={steps}
            leading={step === 'moment' ? 'close' : 'back'}
            onLeading={onLeading}
          />
          {/* No edits or sheets while saving: a sheet would collide with the paywall. */}
          <View style={styles.fill} pointerEvents={saving ? 'none' : 'auto'}>
            <StepTransition
              step={step}
              render={renderStep}
              cardNode={() => momentCards.current[draft.occasion]}
              previewNode={() => previewNode.current}
              renderCard={rect => (
                <View style={{ width: rect.width, height: rect.height }}>
                  <MomentCard index={0} moment={moment} selected onPress={noop} still />
                </View>
              )}
              renderPreview={() => (
                <PreviewCard draft={draft} errors={errors} onTitle={noop} onNote={noop} onCover={noop} interactive={false} />
              )}
            />
          </View>
        </SafeAreaView>
        {!typing && (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom + 2, 16) }]} pointerEvents="box-none">
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(10,10,10,0)', '#0A0A0A']}
              locations={[0, 0.4]}
              style={StyleSheet.absoluteFill}
            />
            <CreateButton label={label} icon={locks ? 'lock' : undefined} onPress={onMain} loading={saving} />
          </View>
        )}
      </Animated.View>

      {sealed && (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: reveal }]}>
          <SealedView
            draft={sealed.draft}
            capsuleId={sealed.capsuleId}
            invited={sealed.invited}
            hasPending={!!pendingMedia}
            onDone={openSealed}
            onAddPhoto={addPhoto}
            onOpenCapsule={openSealed}
          />
        </Animated.View>
      )}

      <DateSheet
        visible={sheet === 'date'}
        onClose={closeDateSheet}
        onClosed={reopen.flush}
        draft={draft}
        onDone={({ unlockMode, unlockAt, unlockPicked, eventDay }) => {
          patch({ unlockMode, unlockAt, unlockPicked, eventDay });
          closeDateSheet();
        }}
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
        liveSupported={isLiveActivitySupported()}
        onOpenDate={which => { fromOptions.current = true; setSheet(which); }}
      />
      <GroupPickerSheet visible={sheet === 'group'} onClose={() => setSheet(null)} onPick={pickGroup} />
      <ConfirmModal
        visible={confirmClose}
        title="Discard this capsule?"
        message="What you’ve added so far will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setConfirmClose(false)}
        onConfirm={() => { setConfirmClose(false); navigation.goBack(); }}
      />
    </View>
  );
}

const STEP_NUMBER: Record<Step, number> = { moment: 1, details: 2, people: 3 };
const noop = () => {};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  fill: { flex: 1 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 32 },
});
