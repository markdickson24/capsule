import React, { useState } from 'react';
import { Clipboard, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import QRCode from 'react-native-qrcode-svg';
import Sheet from '../capsule/Sheet';
import PressableScale from '../PressableScale';
import ConfirmButtons from './ConfirmButtons';
import { CapsuleWordmark } from '../brand/Logo';
import { Share as ShareIcon } from '../capsule/CapsuleIcons';
import { supabase } from '../../lib/supabase';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { haptics } from '../../lib/haptics';
import { reportError } from '../../lib/sentry';
import { groupInviteUrl } from '../../lib/groupInvite';
import { paletteFor } from '../../lib/homeCapsules';

/** The group's poster code and link. Anyone in the group can share it; only the owner can reset it. */
export default function GroupCodeSheet({ visible, onClose, groupId, name, code, schedule, isOwner }: {
  visible: boolean;
  onClose: () => void;
  groupId: string;
  name: string;
  code: string;
  /** "Opens Sundays at 8 PM", or empty. */
  schedule: string;
  isOwner: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // The new code, until the refreshed group brings it.
  const [fresh, setFresh] = useState<{ old: string; code: string } | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setConfirming(false); setBusy(false); }
  }

  const url = groupInviteUrl(fresh?.old === code ? fresh.code : code);
  const shortUrl = url.replace('https://', '');
  // Small enough that the buttons stay on a short screen.
  const size = Math.min(200, width - 128, Math.round(height * 0.26));

  function copy() {
    Clipboard.setString(url);
    haptics.success();
    toast.show('Link copied');
  }

  async function share() {
    try {
      await Share.share({ message: `Join ${name} on Capsule: ${url}` });
    } catch (err) {
      reportError(err, { where: 'GroupCodeSheet.share' });
      toast.error('Couldn’t open sharing. Try again.');
    }
  }

  async function reset() {
    setBusy(true);
    const { data, error } = await supabase.rpc('reset_group_invite_code', { p_group_id: groupId });
    setBusy(false);
    if (error || !data) {
      reportError(error ?? new Error('No code returned'), { where: 'GroupCodeSheet.reset' });
      toast.error('Couldn’t reset the code. Try again.');
      return;
    }
    setFresh({ old: code, code: data });
    setConfirming(false);
    cache.invalidate(`group:${groupId}`, 'groups');
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      locked={busy}
      title={confirming ? 'Reset the code?' : 'Bring people in'}
    >
      {confirming ? (
        <ConfirmButtons
          message="This turns off every code and poster you’ve shared."
          label="Reset code"
          busy={busy}
          onConfirm={reset}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} bounces={false}>
          <LinearGradient colors={paletteFor(groupId).hero} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={styles.card}>
            <View style={styles.qr} accessible accessibilityLabel="QR code to join this group">
              <QRCode value={url} size={size} color="#0A0A0A" backgroundColor="#FFFFFF" />
            </View>
            <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={1.3}>{name}</Text>
            {!!schedule && <Text style={styles.schedule} maxFontSizeMultiplier={1.3}>{schedule}</Text>}
            <CapsuleWordmark width={88} style={styles.mark} />
          </LinearGradient>
          <PressableScale style={styles.link} onPress={copy} accessibilityRole="button" accessibilityLabel="Copy link">
            <Text style={styles.linkText} numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.3}>{shortUrl}</Text>
            <Text style={styles.copy} maxFontSizeMultiplier={1.3}>Copy</Text>
          </PressableScale>
          <PressableScale style={styles.share} onPress={share} accessibilityRole="button" accessibilityLabel="Share">
            <ShareIcon size={20} color="#0A0A0A" />
            <Text style={styles.shareText} maxFontSizeMultiplier={1.3}>Share</Text>
          </PressableScale>
          {isOwner && (
            <View>
              <PressableScale style={styles.reset} onPress={() => setConfirming(true)} accessibilityRole="button" accessibilityLabel="Reset code">
                <Text style={styles.resetText} maxFontSizeMultiplier={1.3}>Reset code</Text>
              </PressableScale>
              <Text style={styles.note} maxFontSizeMultiplier={1.3}>Resetting stops the old code, including printed posters.</Text>
            </View>
          )}
        </ScrollView>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 12 },
  card: { alignSelf: 'center', alignItems: 'center', borderRadius: 24, padding: 20, gap: 8, minWidth: 260 },
  qr: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 4 },
  name: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  schedule: { fontSize: 14, fontWeight: '600', color: 'rgba(255,255,255,0.82)', textAlign: 'center' },
  mark: { marginTop: 4 },
  link: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderRadius: 16,
    backgroundColor: '#242424', paddingHorizontal: 16,
  },
  linkText: { flex: 1, fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  copy: { fontSize: 14, fontWeight: '600', color: '#888888' },
  share: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 52, borderRadius: 26, backgroundColor: '#FFFFFF',
  },
  shareText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
  reset: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  resetText: { fontSize: 15, fontWeight: '600', color: '#888888' },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
});
