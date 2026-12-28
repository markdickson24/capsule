import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import ProBadge from '../ProBadge';
import { GearIcon } from '../OutlineIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

export default function IdentityRow({ avatar, name, bio, pro, onSettings }: {
  avatar: React.ReactNode;
  name: string;
  bio: string | null;
  pro: boolean;
  onSettings: () => void;
}) {
  return (
    <View style={styles.row}>
      {avatar}
      <View style={styles.text}>
        <View style={styles.nameRow}>
          <Text style={styles.name} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>{name}</Text>
          {pro && <ProBadge plain />}
        </View>
        {bio?.trim() ? <Text style={styles.bio} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2}>{bio.trim()}</Text> : null}
      </View>
      <TouchableOpacity
        style={styles.gear}
        onPress={onSettings}
        accessibilityRole="button"
        accessibilityLabel="Settings"
      >
        <GearIcon size={24} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  text: { flex: 1, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, fontSize: 22, fontWeight: '700', color: '#FFFFFF' },
  bio: { fontSize: 14, color: '#888888' },
  gear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
