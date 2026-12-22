import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import InfoTooltip from '../InfoTooltip';
import LoadingBrand from '../LoadingBrand';
import { supabase } from '../../lib/supabase';

// Check-ins expire after 10 minutes (mirrors the check_in RPC's window), so a
// seeded "already checked in" state only counts if it's within that window.
export const CHECKIN_WINDOW_MS = 10 * 60 * 1000;

export default function CheckInCard({ capsuleId, accentColor, dateGate, initialCheckedIn, onUnlocked }: {
  capsuleId: string;
  accentColor: string;
  dateGate: boolean;
  initialCheckedIn: boolean;
  onUnlocked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ checkedIn: number; total: number; inRange: boolean } | null>(null);
  // Whether THIS user has an active check-in. Seeded from their own row's
  // checkin_at (so it survives navigating away and back within the window) and
  // set true the moment their own check-in RPC succeeds.
  const [iCheckedIn, setICheckedIn] = useState(initialCheckedIn);
  const [error, setError] = useState('');

  async function handleCheckIn() {
    setError('');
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
      if (rpcErr || !data) { setError('Check-in failed. Please try again.'); return; }
      const r = data as { unlocked: boolean; checked_in: number; total: number; within_range: boolean };
      setProgress({ checkedIn: r.checked_in, total: r.total, inRange: r.within_range });
      // The RPC recorded this caller's location, so they're now checked in.
      setICheckedIn(true);
      if (r.unlocked) onUnlocked();
    } catch {
      setError('Could not get your location. Make sure location services are on.');
    } finally {
      setBusy(false);
    }
  }

  const allHere = progress && progress.checkedIn === progress.total;

  return (
    <View style={chk.card}>
      <Ionicons name="location-outline" size={30} color={accentColor} />
      <View style={chk.titleRow}>
        <Text style={chk.title}>Unlocks when everyone's together</Text>
        <InfoTooltip
          title="Proximity Unlock"
          body={"Everyone needs to tap 'Check In' while within about 100 meters of each other.\n\nCheck-ins expire after 10 minutes, so make sure everyone taps around the same time.\n\nThe capsule opens automatically once all joined members have checked in and are in range."}
          size={17}
          color="#555555"
        />
      </View>
      <Text style={chk.sub}>
        {progress
          ? `${progress.checkedIn} of ${progress.total} ${progress.total === 1 ? 'member' : 'members'} here`
          : iCheckedIn
            ? "You're checked in — waiting on the group."
            : 'Tap below to share your location with the group.'}
      </Text>
      {allHere && !progress!.inRange ? (
        <Text style={chk.hint}>Everyone's checked in, but you're too far apart.</Text>
      ) : null}
      {dateGate ? <Text style={chk.hint}>Also waiting on the unlock date.</Text> : null}
      {error ? <Text style={chk.error}>{error}</Text> : null}
      {/* Once checked in, the button confirms it (and still re-checks in on tap,
          since check-ins expire after 10 min and everyone must be in range at once). */}
      <TouchableOpacity
        style={[
          chk.btn,
          iCheckedIn
            ? { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: accentColor }
            : { backgroundColor: accentColor },
        ]}
        onPress={handleCheckIn}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={iCheckedIn ? "You're checked in. Tap to check in again." : "Check in"}
      >
        {busy ? (
          <LoadingBrand size="small" color={iCheckedIn ? accentColor : '#FFFFFF'} />
        ) : iCheckedIn ? (
          <View style={chk.btnDoneRow}>
            <Ionicons name="checkmark-circle" size={18} color={accentColor} />
            <Text style={[chk.btnText, { color: accentColor }]}>You're checked in</Text>
          </View>
        ) : (
          <Text style={chk.btnText}>We're here — check in</Text>
        )}
      </TouchableOpacity>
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
  btn: {
    marginTop: 8,
    alignSelf: 'stretch',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  btnDoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
