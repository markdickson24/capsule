import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, Platform, Animated, Share } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, getFreshSession } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList } from '../../types/navigation';
import { MOMENTS, GENERAL_MOMENT, Moment } from '../../lib/onboardingMoments';
import { displayTitle, momentAfterTyping } from '../../lib/onboardingFlow';
import { pickDefaults } from '../../lib/awardPool';
import { cache } from '../../lib/cache';
import { haptics } from '../../lib/haptics';
import { toast } from '../../lib/toast';
import { requestPushPermission } from '../../hooks/usePushNotifications';
import type { TablesUpdate } from '../../types/supabase';
import { proGateHit } from '../../lib/proGate';
import { setTourPending } from '../../lib/tourStorage';
import { reportError } from '../../lib/sentry';
import { pickerErrorMessage, isICloudPickerError } from '../../lib/mediaErrors';
import MomentStep from '../../components/onboarding/MomentStep';
import NameStep from '../../components/onboarding/NameStep';
import NotifyStep from '../../components/onboarding/NotifyStep';
import OnboardingBackdrop from '../../components/onboarding/OnboardingBackdrop';
import OpenDateSheet from '../../components/onboarding/OpenDateSheet';
import Progress from '../../components/onboarding/Progress';
import SealedStep from '../../components/onboarding/SealedStep';

type Props = NativeStackScreenProps<AppStackParamList, 'Onboarding'>;

type Step = 1 | 2 | 3 | 4;

// AsyncStorage flag: user said "maybe later" on the notification primer.
// A future contextual re-ask (e.g. after their first accepted invite) can
// check this to know the native prompt is still unspent.
const NOTIF_REPRIME_PREFIX = 'cap_notif_reprime:';

function formatCountdown(d: Date): string {
  const ms = d.getTime() - Date.now();
  if (ms <= 0) return 'any moment now';
  const mins = Math.floor(ms / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (days >= 2) return `in ${days} days`;
  if (days === 1) return 'in 1 day';
  if (hours >= 2) return `in ${hours} hours`;
  if (hours === 1) return 'in 1 hour';
  return `in ${Math.max(1, mins)} minute${mins === 1 ? '' : 's'}`;
}

export default function OnboardingScreen({ navigation }: Props) {
  const [step, setStep] = useState<Step>(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Screen 1
  const [displayName, setDisplayName] = useState('');
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  // Upload starts the moment a photo is picked (background), so a failure
  // isn't discovered three screens later at finish-time.
  const avatarUrlPromise = useRef<Promise<string | null> | null>(null);

  // If the user just signed in via Apple and granted the name scope for the
  // first time, signInWithApple() already wrote it to users.display_name —
  // read it back so Step 1 opens pre-filled instead of blank. No-op (stays
  // blank, required) for every other path: email signup, Google, or a
  // returning Apple user who wasn't granted the name this time.
  useEffect(() => {
    const session = sessionStore.get();
    if (!session) return;
    supabase
      .from('users')
      .select('display_name')
      .eq('id', session.user.id)
      .single()
      .then(({ data }) => {
        const fetchedName = data?.display_name;
        if (fetchedName) {
          setDisplayName(prev => prev || fetchedName);
        }
      });
  }, []);

  // Screen 2: the moment and the capsule it makes.
  const [moment, setMoment] = useState<Moment>(MOMENTS[0]);
  const [momentTapped, setMomentTapped] = useState(false);
  // The person's own words; empty means the moment's seed.
  const [title, setTitle] = useState('');
  const [unlockDate, setUnlockDate] = useState<Date>(() => MOMENTS[0].dateChips[0].resolve());
  const [selectedChip, setSelectedChip] = useState<number | 'custom'>(0);
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const creating = useRef(false);

  // Screens 3–4
  const [createdCapsuleId, setCreatedCapsuleId] = useState<string | null>(null);
  const sealAnim = useRef(new Animated.Value(0)).current;

  // Direction-aware step transition: fade + slide out toward the "leaving"
  // side, swap content, spring in from the "entering" side. Both values are
  // native-driver (opacity/transform only).
  const stepOpacity = useRef(new Animated.Value(1)).current;
  const stepTranslate = useRef(new Animated.Value(0)).current;
  const transitioningRef = useRef(false);
  const stepRef = useRef<Step>(1);
  const queuedStep = useRef<Step | null>(null);

  function transitionToStep(next: Step) {
    // Asked for mid-move: go there afterwards. Dropping it could leave a made
    // capsule on the screen that made it.
    if (transitioningRef.current) { queuedStep.current = next; return; }
    if (next === stepRef.current) return;
    transitioningRef.current = true;
    const dir = next > stepRef.current ? 1 : -1;
    Animated.parallel([
      Animated.timing(stepOpacity, { toValue: 0, duration: 110, useNativeDriver: true }),
      Animated.timing(stepTranslate, { toValue: -28 * dir, duration: 110, useNativeDriver: true }),
    ]).start(() => {
      stepRef.current = next;
      setStep(next);
      stepTranslate.setValue(28 * dir);
      Animated.parallel([
        Animated.timing(stepOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.spring(stepTranslate, { toValue: 0, friction: 9, tension: 80, useNativeDriver: true }),
      ]).start(() => {
        transitioningRef.current = false;
        const queued = queuedStep.current;
        queuedStep.current = null;
        if (queued) transitionToStep(queued);
      });
    });
  }

  const firstName = displayName.trim().split(/\s+/)[0] || '';

  // ── Screen 4: seal ceremony ───────────────────────────────────────────────
  useEffect(() => {
    if (step !== 4) return;
    haptics.success();
    Animated.spring(sealAnim, { toValue: 1, friction: 5, tension: 60, useNativeDriver: true }).start();
  }, [step]);

  // Keeps the countdowns moving.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (step !== 2 && step !== 4) return;
    const interval = setInterval(() => setTick(n => n + 1), 30_000);
    return () => clearInterval(interval);
  }, [step]);

  // ── Avatar ────────────────────────────────────────────────────────────────
  async function pickAvatar() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    }).catch((err: unknown) => {
      // iCloud-only items reject with PHPhotosErrorDomain 3164 when they can't
      // be downloaded (REACT-NATIVE-3). Tell the user; only report the rest.
      if (!isICloudPickerError(err)) reportError(err, { where: 'Onboarding.pickAvatar' });
      toast.error(pickerErrorMessage(err));
      return null;
    });
    if (!result || result.canceled || !result.assets[0]) return;
    const uri = result.assets[0].uri;
    setAvatarUri(uri);
    avatarUrlPromise.current = uploadAvatar(uri).catch(() => null);
  }

  async function uploadAvatar(uri: string): Promise<string> {
    // Path user id must equal auth.uid() (avatars RLS), so derive it from the
    // live session — never a passed-in / cached id. See ProfileScreen.uploadAvatar.
    let path: string;

    if (Platform.OS === 'web') {
      const session = sessionStore.get();
      if (!session) throw new Error('Not signed in');
      path = `${session.user.id}/avatar.jpg`;
      const resp = await fetch(uri);
      const buf = await resp.arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('avatars')
        .upload(path, buf, { contentType: 'image/jpeg', upsert: true });
      if (upErr) throw new Error(upErr.message);
    } else {
      const { accessToken, userId } = await getFreshSession();
      path = `${userId}/avatar.jpg`;
      const resized = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 400 } }],
        { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
      );
      const result = await FileSystem.uploadAsync(
        `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/avatars/${path}`,
        resized.uri,
        {
          httpMethod: 'POST',
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,
            'Content-Type': 'image/jpeg',
            'x-upsert': 'true',
          },
        }
      );
      if (result.status < 200 || result.status >= 300) {
        throw new Error(`Storage ${result.status}`);
      }
    }

    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    return `${data.publicUrl}?t=${Date.now()}`;
  }

  /** Await the background upload; retry once if it failed; never block completion. */
  async function resolveAvatarUrl(): Promise<string | null> {
    if (!avatarUri) return null;
    const fromBackground = await (avatarUrlPromise.current ?? Promise.resolve(null));
    if (fromBackground) return fromBackground;
    try {
      return await uploadAvatar(avatarUri);
    } catch {
      toast.error("Couldn't upload your photo — add it later from Profile.");
      return null;
    }
  }

  // ── Profile save (stamps onboarded_at — the exit gate) ────────────────────
  async function saveProfile(): Promise<boolean> {
    const session = sessionStore.get();
    if (!session) { setError('Session lost. Try signing out and in.'); return false; }
    const userId = session.user.id;

    const avatarUrl = await resolveAvatarUrl();
    const updates: TablesUpdate<'users'> = {
      display_name: displayName.trim(),
      onboarded_at: new Date().toISOString(),
    };
    if (avatarUrl) updates.avatar_url = avatarUrl;

    const { error: updateError } = await supabase
      .from('users')
      .update(updates)
      .eq('id', userId);

    if (updateError) {
      setError('Could not save your profile. Please try again.');
      return false;
    }
    sessionStore.markOnboarded(userId);
    // Await so the flag is durably written before we navigate to Home, whose
    // effect immediately consumes it — otherwise the very first trigger could be
    // missed (it'd fire on the next Home visit instead). Best-effort internally.
    await setTourPending(); // arm the one-time new-user tour; Home consumes it on first load
    return true;
  }

  // ── Step transitions ──────────────────────────────────────────────────────
  function goStep2() {
    if (!displayName.trim()) { setError('Please enter a display name.'); return; }
    if (displayName.trim().length > 30) { setError('Display name must be 30 characters or less.'); return; }
    setError('');
    transitionToStep(2);
  }

  // ── Screen 2: choosing ────────────────────────────────────────────────────
  function applyMoment(m: Moment) {
    setMoment(m);
    setSelectedChip(0);
    setUnlockDate(m.dateChips[0].resolve());
    setError('');
  }

  function selectMomentCard(m: Moment) {
    haptics.light();
    setMomentTapped(true);
    applyMoment(m);
  }

  function typeTitle(text: string) {
    setTitle(text);
    const next = momentAfterTyping(moment, momentTapped, text, GENERAL_MOMENT);
    if (next === moment) return;
    if (selectedChip === 'custom') setMoment(next); // their date stands
    else applyMoment(next);
  }

  function selectChip(i: number) {
    haptics.light();
    setSelectedChip(i);
    setUnlockDate(moment.dateChips[i].resolve());
  }

  async function skipToHome() {
    setError('');
    setSaving(true);
    const ok = await saveProfile();
    if (ok) {
      // Skipping bypasses the step-4 primer, so ask here instead — every new
      // user gets the native prompt. Awaited so Home doesn't mount under the
      // system alert; no-op on web or if already decided.
      const session = sessionStore.get();
      if (session) {
        try {
          await requestPushPermission(session.user.id);
        } catch (e) {
          reportError(e, { where: 'OnboardingScreen.skipToHome.requestPushPermission' });
        }
      }
    }
    setSaving(false);
    if (ok) navigation.replace('Tabs', { screen: 'Home' });
  }

  // ── Screen 2: create the capsule ──────────────────────────────────────────
  async function createCapsule() {
    setError('');
    const finalTitle = title.trim() || moment.titleSeed;
    if (finalTitle.length > 100) { setError('Name must be 100 characters or less.'); return; }
    if (!unlockDate) { setError('Pick a date for the unlock.'); return; }
    if (unlockDate <= new Date()) { setError('The unlock date must be in the future.'); return; }

    const session = sessionStore.get();
    const user = session?.user;
    if (!user) { setError('Session lost. Try signing out and in.'); return; }

    setSaving(true);

    const profileOk = await saveProfile();
    if (!profileOk) { setSaving(false); return; }

    // Capsule + owner capsule_members row inserted atomically — see
    // create_capsule_with_owner in CLAUDE.md's Database Schema section.
    const { data: capsuleId, error: capsuleError } = await supabase.rpc('create_capsule_with_owner', {
      p_title: finalTitle,
      p_description: null,
      p_unlock_at: unlockDate.toISOString(),
      p_contribution_lock_at: null,
      p_unlock_mode: 'time',
      p_superlative_voting_hours: 48,
      p_owner_preview_locked: true,
      p_occasion: moment.occasion,
      p_visibility: 'invite',
    });

    if (capsuleError || !capsuleId) {
      setSaving(false);
      // A brand-new user is virtually never at the free-tier cap, but a
      // server-side rejection (e.g. re-onboarding after hitting the cap
      // elsewhere) must still route to the paywall, not a raw error.
      if (capsuleError?.message?.includes('CAPSULE_LIMIT_REACHED')) {
        proGateHit({
          currentUserIsHost: true,
          guestMessage: '',
          title: "You've reached 3 capsules",
          ownerMessage: 'Capsule Pro unlocks unlimited active capsules.',
        });
        return;
      }
      setError('Could not create your capsule. Please try again.');
      return;
    }

    try {
      await supabase.rpc('set_default_superlatives', {
        p_capsule_id: capsuleId,
        p_awards: pickDefaults(moment.occasion),
      });
    } catch {
      // Non-fatal — defaults can be seeded from the capsule page pre-unlock.
    }

    cache.invalidate('capsules', 'profile');
    setCreatedCapsuleId(capsuleId);
    setTitle(finalTitle);
    setSaving(false);
    transitionToStep(3);
    return true;
  }

  async function onCreate() {
    if (creating.current) return;
    creating.current = true;
    // Stays set once a capsule exists: the button is still there while the step fades out.
    if (!(await createCapsule())) creating.current = false;
  }

  async function onSkip() {
    setSkipping(true);
    await skipToHome();
    setSkipping(false);
  }

  // ── Screen 3: notification primer ─────────────────────────────────────────
  async function primerYes() {
    const session = sessionStore.get();
    setSaving(true);
    if (session) {
      // The one intentional native-prompt call in the app (no-op → false on web).
      await requestPushPermission(session.user.id);
    }
    setSaving(false);
    haptics.light();
    transitionToStep(4);
  }

  function primerLater() {
    const session = sessionStore.get();
    if (session) {
      AsyncStorage.setItem(`${NOTIF_REPRIME_PREFIX}${session.user.id}`, '1').catch(() => {});
    }
    transitionToStep(4);
  }

  // ── Screen 4 actions ──────────────────────────────────────────────────────
  async function invitePeople() {
    if (!createdCapsuleId) return;
    try {
      await Share.share({
        message: `Join my Capsule "${title}" — add your photos before it locks! https://getcapsuleapp.com/join/${createdCapsuleId}`,
      });
    } catch {
      // Web (or share unavailable): land them in the capsule, where the full
      // invite UI (QR + search) lives.
      navigation.replace('Tabs', { screen: 'Home' });
      navigation.navigate('CapsuleDetail', { capsuleId: createdCapsuleId });
    }
  }

  function addFirstPhoto() {
    navigation.replace('Tabs', { screen: 'Camera' });
  }

  function goHome() {
    navigation.replace('Tabs', { screen: 'Home' });
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <OnboardingBackdrop occasion={step === 1 ? 'wedding' : moment.occasion} step={step} />
      <Animated.View style={[styles.fill, { opacity: stepOpacity, transform: [{ translateX: stepTranslate }] }]}>
        {step === 1 && (
          <NameStep
            name={displayName}
            onName={setDisplayName}
            avatarUri={avatarUri}
            onPickPhoto={pickAvatar}
            error={error}
            onNext={goStep2}
          />
        )}
        {step === 2 && (
          <MomentStep
            firstName={firstName}
            moment={moment}
            title={title}
            unlockDate={unlockDate}
            selectedChip={selectedChip}
            saving={saving}
            skipping={skipping}
            error={error}
            onBack={() => { setError(''); transitionToStep(1); }}
            onPick={selectMomentCard}
            onTitle={typeTitle}
            onChip={selectChip}
            onOwnDate={() => setCustomDateOpen(true)}
            onCreate={onCreate}
            onSkip={onSkip}
          />
        )}
        {step === 3 && (
          <NotifyStep title={title} unlockDate={unlockDate} saving={saving} onYes={primerYes} onLater={primerLater} />
        )}
        {step === 4 && (
          <SealedStep
            title={displayTitle(title, moment)}
            unlockDate={unlockDate}
            opensIn={formatCountdown(unlockDate)}
            nudge={moment.nudge}
            seal={sealAnim}
            onInvite={invitePeople}
            onAddPhoto={addFirstPhoto}
            onHome={goHome}
          />
        )}
      </Animated.View>
      {step > 1 && <Progress step={step} />}
      <OpenDateSheet
        visible={customDateOpen}
        value={unlockDate}
        onClose={() => setCustomDateOpen(false)}
        onDone={date => { setUnlockDate(date); setSelectedChip('custom'); setCustomDateOpen(false); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  fill: { flex: 1 },
});
