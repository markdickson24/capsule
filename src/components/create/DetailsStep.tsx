import React, { useRef } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { ChevronRight, ImageIcon, Users } from '../capsule/CapsuleIcons';
import { Calendar, Sliders } from './CreateIcons';
import ModeTabs from './ModeTabs';
import PreviewCard from './PreviewCard';
import { useTheme } from '../../context/ThemeContext';
import { pickCover } from '../../lib/capsuleCover';
import { opensLine, optionsSummary } from '../../lib/createFlow';
import { toast } from '../../lib/toast';
import { isLiveActivitySupported } from '../../../modules/expo-live-activity';
import type { PendingMedia } from '../../types/navigation';
import type { CreateDraft, FieldErrors, NodeRef, PatchDraft } from './types';

export default function DetailsStep({ draft, patch, errors, pendingMedia, onOpenDate, onOpenOptions, previewRef, lifted = false }: {
  draft: CreateDraft;
  patch: PatchDraft;
  errors: FieldErrors;
  pendingMedia: PendingMedia[] | null;
  onOpenDate: () => void;
  onOpenOptions: () => void;
  previewRef: NodeRef;
  /** The preview card's copy is moving: hide the card itself. */
  lifted?: boolean;
}) {
  const { accentColor } = useTheme();
  const picking = useRef(false);
  const opens = opensLine(draft, new Date());
  const together = draft.unlockMode === 'proximity';
  // These fields live in the More options sheet, so their errors surface on its row.
  const optionsError = errors.startAt ?? errors.closeAt ?? errors.votingHours;
  const pending = pendingMedia?.length ?? 0;

  async function chooseCover() {
    if (picking.current) return;
    picking.current = true;
    Keyboard.dismiss();
    try {
      const coverUri = await pickCover();
      if (coverUri) patch({ coverUri });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      picking.current = false;
    }
  }

  const open = (show: () => void) => () => { Keyboard.dismiss(); show(); };

  const banner = (Icon: typeof ImageIcon, text: string) => (
    <View style={[styles.banner, { borderColor: `${accentColor}40`, backgroundColor: `${accentColor}10` }]}>
      <Icon size={18} color={accentColor} />
      <Text style={[styles.bannerText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>{text}</Text>
    </View>
  );

  const dateRow = (
    <>
      {together ? <Users size={20} color={accentColor} /> : <Calendar size={20} color={accentColor} />}
      <View style={styles.text}>
        <Text style={styles.dateTitle} maxFontSizeMultiplier={1.3}>{opens.title}</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{opens.sub}</Text>
      </View>
    </>
  );

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
    >
      {draft.group ? banner(Users, 'Everyone in the group is added automatically') : null}
      {pending > 0 ? banner(
        ImageIcon,
        pending === 1
          ? `Your ${pendingMedia![0].mediaType} will be added automatically`
          : `${pending} memories will be added automatically`,
      ) : null}

      <View style={lifted && styles.hidden}>
        <PreviewCard
          draft={draft}
          errors={errors}
          onTitle={title => patch({ title })}
          onNote={note => patch({ note })}
          onCover={chooseCover}
          interactive
          nodeRef={previewRef}
        />
      </View>

      <View style={styles.opens}>
        <View style={styles.opensHead}>
          <Text style={styles.opensTitle} maxFontSizeMultiplier={1.3}>Opens</Text>
          <ModeTabs value={draft.unlockMode} onChange={unlockMode => patch({ unlockMode })} size="small" />
        </View>
        {together ? (
          <View style={styles.dateRow}>{dateRow}</View>
        ) : (
          <PressableScale
            style={styles.dateRow}
            scaleTo={0.98}
            onPress={open(onOpenDate)}
            accessibilityRole="button"
            accessibilityLabel={`Opens ${opens.title}, ${opens.sub}. Change date`}
          >
            {dateRow}
            <ChevronRight size={18} color="#888888" strokeWidth={2} />
          </PressableScale>
        )}
        {errors.unlockAt ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{errors.unlockAt}</Text> : null}
      </View>

      <PressableScale style={styles.more} scaleTo={0.98} onPress={open(onOpenOptions)} accessibilityRole="button">
        <Sliders size={20} color="#FFFFFF" />
        <View style={styles.text}>
          <Text style={styles.moreTitle} maxFontSizeMultiplier={1.3}>More options</Text>
          <Text style={optionsError ? styles.error : styles.sub} maxFontSizeMultiplier={1.3}>
            {optionsError ?? optionsSummary(draft, isLiveActivitySupported())}
          </Text>
        </View>
        <ChevronRight size={18} color="#888888" strokeWidth={2} />
      </PressableScale>

      {errors.general ? <Text style={[styles.error, styles.general]} maxFontSizeMultiplier={1.3}>{errors.general}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // The bottom room clears the shell's button bar.
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 130, gap: 16 },
  hidden: { opacity: 0 },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: 12, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 16,
  },
  bannerText: { flex: 1, fontSize: 14, fontWeight: '600' },
  opens: { backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 18, padding: 14, gap: 12 },
  opensHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  opensTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#242424', borderRadius: 12, padding: 12 },
  text: { flex: 1, gap: 1 },
  dateTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  more: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12,
  },
  moreTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  error: { fontSize: 13, fontWeight: '500', color: '#FF3B30' },
  general: { textAlign: 'center' },
});
