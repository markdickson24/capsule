import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import AvatarStack from '../home/AvatarStack';
import { friendsLabel } from '../../lib/profileTimeline';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { FriendProfile } from '../../lib/friends';

export default function ProfileActions({ friends, onEdit, onFriends }: {
  /** null = the friends query failed. */
  friends: FriendProfile[] | null;
  onEdit: () => void;
  onFriends: () => void;
}) {
  const label = friendsLabel(friends?.length ?? null);
  const faces = (friends ?? []).slice(0, 3)
    .map(f => ({ id: f.id, name: f.display_name, avatarUrl: f.avatar_url }));
  return (
    <View style={styles.row}>
      <TouchableOpacity style={styles.button} onPress={onEdit} accessibilityRole="button">
        <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>Edit profile</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.button} onPress={onFriends} accessibilityRole="button" accessibilityLabel={label}>
        <AvatarStack members={faces} size={24} max={3} ringColor="#1A1A1A" />
        <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>{label}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  button: {
    flex: 1, height: 44, borderRadius: 22, backgroundColor: '#1A1A1A',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  label: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
