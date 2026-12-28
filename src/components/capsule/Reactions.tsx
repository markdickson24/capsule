import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { chunk, readAllPages } from '../../../supabase/functions/_shared/paging';
import { Close, PlusIcon } from './CapsuleIcons';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { randomUUID } from '../../lib/uuid';
import { haptics } from '../../lib/haptics';
import { toast } from '../../lib/toast';
import { blockStore } from '../../lib/blocks';

/** Emoji reactions, shared by the full-screen viewer and the Relive it player. */

const REACTION_EMOJIS = ['❤️', '😂', '😮', '🔥', '😢', '👏', '🤯'];

export type Reaction = { id: string; media_id: string; user_id: string; emoji: string };

/** The reactions on `items`. Nothing is loaded while `off`. */
export function useReactions(items: { id: string }[], off?: boolean) {
  const [reactions, setReactions] = useState<Reaction[]>([]);

  useEffect(() => {
    loadReactions();
    // items.length (not the whole `items` array) — re-run when media is
    // appended to the capsule while the viewer is open (e.g. a background
    // upload landing), without re-fetching on every parent re-render that
    // hands down a new-but-same-length `items` reference.
  }, [items.length, off]);

  async function loadReactions() {
    if (off) return;
    // In pieces: a dorm week's ids don't fit one URL, nor its reactions one response.
    const results = await Promise.all(chunk(items.map(i => i.id), 200).map(ids =>
      readAllPages((from, to) => supabase
        .from('reactions')
        .select('id, media_id, user_id, emoji')
        .in('media_id', ids)
        .order('id')
        .range(from, to))));
    if (results.some(r => r.error)) return;
    // Hide reactions from users this person has blocked.
    setReactions(results.flatMap(r => r.rows as Reaction[]).filter(r => !blockStore.has(r.user_id)));
  }

  async function addReaction(mediaId: string, emoji: string) {
    const session = sessionStore.get();
    if (!session) return;
    const userId = session.user.id;
    if (reactions.some(r => r.media_id === mediaId && r.emoji === emoji && r.user_id === userId)) return;

    // Unique constraint is (media_id, user_id) — swap if user already reacted with a different emoji
    const existing = reactions.find(r => r.media_id === mediaId && r.user_id === userId);
    if (existing) {
      setReactions(prev => prev.map(r => r.id === existing.id ? { ...r, emoji } : r));
      try {
        // A write RLS refuses changes no rows and returns no error.
        const { data, error } = await supabase.from('reactions').update({ emoji }).eq('id', existing.id).select('id');
        if (!error && data?.length) return;
      } catch {}
      setReactions(prev => prev.map(r => r.id === existing.id && r.emoji === emoji ? { ...r, emoji: existing.emoji } : r));
      toast.error("Couldn't change your reaction. Try again.");
      return;
    }

    const newId = randomUUID();
    const optimistic = { id: newId, media_id: mediaId, user_id: userId, emoji };
    setReactions(prev => [...prev, optimistic]);
    try {
      const { error } = await supabase
        .from('reactions')
        .insert({ id: newId, media_id: mediaId, emoji, user_id: userId });
      if (!error) return;
    } catch {}
    setReactions(prev => prev.filter(r => r.id !== newId));
    toast.error("Couldn't add your reaction. Try again.");
  }

  async function removeReaction(reactionId: string) {
    const removed = reactions.find(r => r.id === reactionId);
    setReactions(prev => prev.filter(r => r.id !== reactionId));
    try {
      const { error } = await supabase.from('reactions').delete().eq('id', reactionId);
      if (!error) return;
    } catch {}
    if (removed) {
      setReactions(prev => prev.some(r => r.media_id === removed.media_id && r.user_id === removed.user_id)
        ? prev
        : [...prev, removed]);
    }
    toast.error("Couldn't remove your reaction. Try again.");
  }

  return { reactions, addReaction, removeReaction };
}

/**
 * Draws where it is put. Its picker is centred on the screen assuming the row
 * starts 16 from the left edge.
 */
export function ReactionsBar({
  mediaId,
  reactions,
  currentUserId,
  onAdd,
  onRemove,
  pickerOpen,
  onPickerOpen,
}: {
  mediaId: string;
  reactions: Reaction[];
  currentUserId: string;
  onAdd: (mediaId: string, emoji: string) => void;
  onRemove: (reactionId: string) => void;
  /** Set both to control the picker from outside. */
  pickerOpen?: boolean;
  onPickerOpen?: (open: boolean) => void;
}) {
  const { accentColor } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const [ownPickerOpen, setOwnPickerOpen] = useState(false);
  const showPicker = pickerOpen ?? ownPickerOpen;
  const setShowPicker = (open: boolean) => {
    setOwnPickerOpen(open);
    onPickerOpen?.(open);
  };
  // The screen moves between items under one bar; the picker doesn't follow.
  const shownMediaId = useRef(mediaId);
  useEffect(() => {
    if (shownMediaId.current === mediaId) return;
    shownMediaId.current = mediaId;
    if (showPicker) setShowPicker(false);
  }, [mediaId]);

  const groups = REACTION_EMOJIS
    .map(emoji => {
      const matching = reactions.filter(r => r.media_id === mediaId && r.emoji === emoji);
      const mine = matching.find(r => r.user_id === currentUserId);
      return { emoji, count: matching.length, myReactionId: mine?.id ?? null };
    })
    .filter(g => g.count > 0);

  const reactedEmojis = new Set(
    reactions.filter(r => r.media_id === mediaId && r.user_id === currentUserId).map(r => r.emoji)
  );

  const picker = showPicker && (
    <View style={ps.picker}>
      {REACTION_EMOJIS.filter(e => !reactedEmojis.has(e)).map(emoji => (
        <TouchableOpacity
          key={emoji}
          onPress={() => { haptics.light(); onAdd(mediaId, emoji); setShowPicker(false); }}
          hitSlop={PICKER_SLOP}
          accessibilityRole="button"
          accessibilityLabel={`React with ${emoji}`}
        >
          {/* No text scaling: all seven have to stay on one line. */}
          <Text style={ps.pickerText} maxFontSizeMultiplier={1}>{emoji}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  return (
    <View pointerEvents="box-none">
      {/* Out of the layout, so opening it never moves the row. */}
      {picker && <View style={[ps.pickerPlace, { width: screenWidth }]} pointerEvents="box-none">{picker}</View>}
      <View style={ps.bar} pointerEvents="box-none">
        {groups.map(g => (
          <TouchableOpacity
            key={g.emoji}
            style={[ps.pill, g.myReactionId && { borderColor: accentColor, backgroundColor: `${accentColor}59` }]}
            onPress={() => g.myReactionId ? onRemove(g.myReactionId) : onAdd(mediaId, g.emoji)}
            hitSlop={PILL_SLOP}
            accessibilityRole="button"
            accessibilityLabel={`${g.emoji} ${g.count}, tap to ${g.myReactionId ? 'remove yours' : 'react'}`}
          >
            <Text style={ps.pillEmoji} maxFontSizeMultiplier={1.3}>{g.emoji}</Text>
            <Text style={ps.pillCount} maxFontSizeMultiplier={1.3}>{g.count}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={ps.add}
          onPress={() => setShowPicker(!showPicker)}
          hitSlop={ADD_SLOP}
          accessibilityRole="button"
          accessibilityLabel={showPicker ? 'Close reactions' : 'Add reaction'}
        >
          {showPicker ? <Close size={18} color="#FFFFFF" strokeWidth={2.2} /> : <PlusIcon size={18} color="#FFFFFF" strokeWidth={2.2} />}
        </TouchableOpacity>
      </View>
    </View>
  );
}

// Toward 44pt, within the 8pt gaps.
const PILL_SLOP = { top: 4, bottom: 4 };
const ADD_SLOP = { top: 4, bottom: 4, left: 2, right: 2 };
const PICKER_SLOP = { top: 5, bottom: 5, left: 4, right: 4 };

const ps = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  pillCount: { color: '#fff', fontSize: 13, fontWeight: '700' },
  // 34 tall like the add button, so a first reaction doesn't move the caption above.
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: 'transparent' },
  pillEmoji: { fontSize: 16, lineHeight: 20 },
  add: { width: 40, height: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 20 },
  // -16 takes it back to the screen's left edge, to centre on the screen.
  pickerPlace: { position: 'absolute', bottom: '100%', left: -16, marginBottom: 18, alignItems: 'center' },
  picker: { flexDirection: 'row', gap: 8, backgroundColor: 'rgba(20,20,20,0.95)', borderRadius: 26, paddingHorizontal: 14, paddingVertical: 10 },
  pickerText: { fontSize: 28, lineHeight: 34 },
});
