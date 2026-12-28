import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, Keyboard,
} from 'react-native';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import MainButton from './MainButton';
import Sheet, { SheetClose } from './capsule/Sheet';
import { CheckCircleIcon } from './OutlineIcons';
import { MAX_FONT_SCALE } from '../lib/uiTokens';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { useTheme, PLACEHOLDER_COLOR } from '../context/ThemeContext';

export type ReportTargetType = 'media' | 'user';

const REASONS: { value: string; label: string }[] = [
  { value: 'spam', label: 'Spam or scam' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'nudity', label: 'Nudity or sexual content' },
  { value: 'violence', label: 'Violence or threats' },
  { value: 'hate', label: 'Hate speech or symbols' },
  { value: 'self_harm', label: 'Self-harm' },
  { value: 'other', label: 'Something else' },
];

interface ReportModalProps {
  visible: boolean;
  targetType: ReportTargetType;
  /** media id when targetType is 'media', user id when 'user'. */
  targetId: string;
  /** Optional capsule context recorded with the report. */
  capsuleId?: string;
  onClose: () => void;
}

/**
 * Cross-platform "Report" sheet for objectionable content or users (Apple 1.2).
 * Inserts a row into `content_reports` for out-of-band review. Reusable for both
 * media reports (from the viewer) and user reports (from a profile).
 */
export default function ReportModal({
  visible, targetType, targetId, capsuleId, onClose,
}: ReportModalProps) {
  const { accentColor } = useTheme();
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const keyboardHeight = useKeyboardHeight();
  const scrollRef = useRef<ScrollView>(null);
  const detailsFocused = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  // The details box and the error are last, so the end is where they are.
  function revealEnd() {
    if (detailsFocused.current || error) scrollRef.current?.scrollToEnd();
  }

  function reset() {
    setReason(null); setDetails(''); setSubmitting(false); setDone(false); setError('');
  }

  function handleClose() {
    if (submitting) return;
    clearTimeout(closeTimer.current);
    detailsFocused.current = false;
    onClose();
  }

  async function submit() {
    if (!reason || submitting) return;
    const uid = sessionStore.get()?.user?.id;
    if (!uid) { setError('You need to be signed in to report.'); return; }
    setSubmitting(true);
    setError('');
    const { error: err } = await supabase.from('content_reports').insert({
      reporter_id: uid,
      target_type: targetType,
      reported_media_id: targetType === 'media' ? targetId : null,
      reported_user_id: targetType === 'user' ? targetId : null,
      capsule_id: capsuleId ?? null,
      reason,
      details: details.trim() ? details.trim() : null,
    });
    if (err) {
      setSubmitting(false);
      setError("Couldn't submit your report. Try again.");
      return;
    }
    setSubmitting(false);
    setDone(true);
    closeTimer.current = setTimeout(handleClose, 1400);
  }

  const title = targetType === 'media' ? 'Report this content' : 'Report this user';

  return (
    <Sheet
      visible={visible}
      header={done ? undefined : (
        <View style={styles.header}>
          <View style={styles.titles}>
            <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">{title}</Text>
            <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Why are you reporting this?</Text>
          </View>
          <SheetClose onPress={handleClose} />
        </View>
      )}
      locked={submitting}
      // A tap outside or a drag puts the keyboard away first, keeping what was typed.
      onClose={() => { if (keyboardHeight > 0) Keyboard.dismiss(); else handleClose(); }}
      onClosed={reset}
    >
      {done ? (
        <View style={styles.doneWrap}>
          <CheckCircleIcon size={40} color="#30D158" />
          <Text style={styles.doneTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Report submitted</Text>
          <Text style={styles.doneMsg} maxFontSizeMultiplier={MAX_FONT_SCALE}>Thanks. Our team will review this.</Text>
        </View>
      ) : (
        <>
          <ScrollView
            ref={scrollRef}
            style={{ flexGrow: 0, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onLayout={revealEnd}
            onContentSizeChange={revealEnd}
          >
            {REASONS.map(r => {
              const active = reason === r.value;
              return (
                <TouchableOpacity
                  key={r.value}
                  style={[styles.reasonRow, active && { borderColor: accentColor }]}
                  onPress={() => setReason(r.value)}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                >
                  <Text style={styles.reasonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{r.label}</Text>
                  <View style={[styles.radio, active && { borderColor: accentColor }]}>
                    {active && <View style={[styles.radioDot, { backgroundColor: accentColor }]} />}
                  </View>
                </TouchableOpacity>
              );
            })}

            <TextInput
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={styles.details}
              placeholder="Add details (optional)"
              placeholderTextColor={PLACEHOLDER_COLOR}
              value={details}
              onChangeText={setDetails}
              multiline
              maxLength={500}
              onFocus={() => { detailsFocused.current = true; scrollRef.current?.scrollToEnd(); }}
              onBlur={() => { detailsFocused.current = false; }}
            />

            {error ? <Text style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}
          </ScrollView>

          <MainButton label="Submit report" onPress={submit} loading={submitting} disabled={!reason} />
          {/* Lifts the form above the keyboard; the sheet's gap makes up the 16. */}
          {keyboardHeight > 0 && <View testID="report-keyboard" style={{ height: keyboardHeight - 16 }} />}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  titles: { flex: 1, gap: 2 },
  title: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  subtitle: { fontSize: 13, fontWeight: '500', color: '#888888' },
  reasonRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    minHeight: 48, gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 12,
    borderWidth: 1, borderColor: '#2A2A2A', marginBottom: 8,
  },
  reasonText: { flex: 1, fontSize: 15, color: '#FFFFFF', fontWeight: '500' },
  radio: {
    width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#888888',
    alignItems: 'center', justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  details: {
    backgroundColor: '#0F0F0F', borderRadius: 12, borderWidth: 1, borderColor: '#2A2A2A',
    color: '#FFFFFF', fontSize: 15, padding: 12, minHeight: 64, marginTop: 4,
    textAlignVertical: 'top',
  },
  error: { color: '#FF3B30', fontSize: 13, marginTop: 10 },
  doneWrap: { alignItems: 'center', paddingVertical: 16, gap: 8 },
  doneTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF', marginTop: 4 },
  doneMsg: { fontSize: 14, color: '#888888', textAlign: 'center' },
});
