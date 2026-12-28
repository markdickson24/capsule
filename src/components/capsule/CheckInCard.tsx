import React, { useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import InfoTooltip from '../InfoTooltip';
import MainButton from '../MainButton';
import { CheckCircleIcon } from '../OutlineIcons';
import { MapPin } from './CapsuleIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { supabase } from '../../lib/supabase';

// Check-ins expire after 10 minutes (mirrors the check_in RPC's window), so a
// seeded "already checked in" state only counts if it's within that window.
export const CHECKIN_WINDOW_MS = 10 * 60 * 1000;

// With iOS Precise Location off the fix is kilometres wide.
const APPROXIMATE_M = 500;

export default function CheckInCard({ capsuleId, accentColor, dateGate, alone, initialCheckedIn, onCheckedIn }: {
  capsuleId: string;
  accentColor: string;
  dateGate: boolean;
  /** Nobody else has joined: check_in needs at least two members to open it. */
  alone: boolean;
  initialCheckedIn: boolean;
  onCheckedIn: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ checkedIn: number; total: number; inRange: boolean } | null>(null);
  // Whether THIS user has an active check-in. Seeded from their own row's
  // checkin_at (so it survives navigating away and back within the window) and
  // set true the moment their own check-in RPC succeeds.
  const [iCheckedIn, setICheckedIn] = useState(initialCheckedIn);
  const [error, setError] = useState('');
  const [approximate, setApproximate] = useState(false);

  async function handleCheckIn() {
    setError('');
    setApproximate(false);
    setBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission is needed to check in.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { data, error: rpcErr } = await supabase.rpc('check_in', {
        p_capsule_id: capsuleId,
        p_lat: pos.coords.latitude,
        p_lng: pos.coords.longitude,
      });
      if (rpcErr || !data) { setError("Couldn't check you in. Try again."); return; }
      const r = data as { unlocked: boolean; checked_in: number; total: number; within_range: boolean };
      setProgress({ checkedIn: r.checked_in, total: r.total, inRange: r.within_range });
      // The RPC recorded this caller's location, so they're now checked in.
      setICheckedIn(true);
      setApproximate(!r.unlocked && (pos.coords.accuracy ?? 0) > APPROXIMATE_M);
      // Even when this call didn't unlock: it may already be open and the live
      // update missed.
      onCheckedIn();
    } catch {
      setError('Could not get your location. Make sure location services are on.');
    } finally {
      setBusy(false);
    }
  }

  // Our own check-in may have counted someone who joined since the last load.
  const waitingForOthers = alone && !(progress && progress.total > 1);
  const allHere = progress && !waitingForOthers && progress.checkedIn === progress.total;

  return (
    <View style={chk.card}>
      <MapPin size={30} color={accentColor} />
      <View style={chk.titleRow}>
        <Text style={chk.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>Opens when everyone's together</Text>
        <InfoTooltip
          title="Opening together"
          body={"Everyone needs to tap 'Check in' while within about 100 meters of each other.\n\nCheck-ins expire after 10 minutes, so make sure everyone taps around the same time.\n\nThe capsule opens automatically once everyone has checked in and are in range."}
          size={17}
          color="#888888"
        />
      </View>
      <Text style={chk.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {waitingForOthers
          ? "You're the only one here so far. Someone else has to join before it can open."
          : progress
            ? `${progress.checkedIn} of ${progress.total} ${progress.total === 1 ? 'person' : 'people'} here`
            : iCheckedIn
              ? "You're checked in. Waiting for the others."
              : 'Tap below to share your location with the group.'}
      </Text>
      {approximate ? (
        <>
          <Text style={chk.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>Your phone only shared an approximate location, so this may not work. Turn on Precise Location for Capsule in Settings, then check in again.</Text>
          {Platform.OS !== 'web' ? (
            <MainButton label="Open Settings" tone="plain" onPress={() => Linking.openSettings()} />
          ) : null}
        </>
      ) : allHere && !progress!.inRange ? (
        <>
          <Text style={chk.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>Everyone's checked in, but you're too far apart.</Text>
          <Text style={chk.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>If you're all together, make sure Precise Location is on for Capsule on everyone's phone.</Text>
        </>
      ) : null}
      {dateGate ? <Text style={chk.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>Also waiting for the opening date.</Text> : null}
      {error ? <Text style={chk.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}
      {/* Once checked in, the button confirms it (and still re-checks in on tap,
          since check-ins expire after 10 min and everyone must be in range at once). */}
      <MainButton
        label={iCheckedIn ? "You're checked in" : 'Check in'}
        tone={iCheckedIn ? 'secondary' : 'primary'}
        icon={iCheckedIn ? <CheckCircleIcon size={18} color="#FFFFFF" /> : undefined}
        loading={busy}
        onPress={handleCheckIn}
        accessibilityLabel={iCheckedIn ? "You're checked in. Tap to check in again." : 'Check in'}
        style={chk.btn}
      />
    </View>
  );
}

const chk = StyleSheet.create({
  card: {
    backgroundColor: '#1A1A1A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
  sub: { fontSize: 14, color: '#888888', textAlign: 'center' },
  hint: { fontSize: 13, color: '#888888', textAlign: 'center' },
  error: { fontSize: 13, color: '#FF3B30', textAlign: 'center' },
  btn: { marginTop: 8, alignSelf: 'stretch' },
});
