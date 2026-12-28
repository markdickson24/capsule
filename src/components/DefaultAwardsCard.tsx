import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { ImageIcon, Close } from './capsule/CapsuleIcons';
import { Person } from './entry/EntryIcons';
import { icon } from './home/HomeIcons';
import { ChevronUpIcon, RefreshIcon } from './OutlineIcons';
import { ChevronDown } from './PeopleIcons';
import LoadingBrand from './LoadingBrand';
import MainButton from './MainButton';
import { useTheme } from '../context/ThemeContext';
import { haptics } from '../lib/haptics';
import { supabase } from '../lib/supabase';
import { OccasionKey, PresetAward, pickDefaults, pickReplacement } from '../lib/awardPool';
import { summarizeAwards } from '../lib/awardSummary';
import { toast } from '../lib/toast';
import { MAX_FONT_SCALE, TEXT_GREY } from '../lib/uiTokens';
import { reportError } from '../lib/sentry';

const MAX_AWARDS = 4;

const Shuffle = icon(24, 2, ['M16 3h5v5', 'M4 20L21 3', 'M21 16v5h-5', 'M15 15l6 6', 'M4 4l5 5']);

// Two modes, one shared presentational card:
//   'preview' — before the capsule exists. Fully controlled —
//     the parent owns the `awards` array (seeded via pickDefaults) and this
//     component just calls onChange with the next array.
//   'manage'  — CapsuleDetailScreen, pre-unlock. This component owns its own
//     state: it fetches the capsule's current `is_default` categories on
//     mount, then every shuffle/swap/remove calls the set_default_superlatives
//     RPC (which does a full-replace) and updates local state on success.
//     Drawn inside a titled sheet, so it has no title, border or collapsing.
type PreviewProps = {
  mode: 'preview';
  occasion: OccasionKey;
  awards: PresetAward[];
  onChange: (awards: PresetAward[]) => void;
};

type ManageProps = {
  mode: 'manage';
  capsuleId: string;
  occasion: OccasionKey;
};

type Props = PreviewProps | ManageProps;

export default function DefaultAwardsCard(props: Props) {
  const { accentColor } = useTheme();
  const isPreview = props.mode === 'preview';
  const capsuleId = !isPreview ? props.capsuleId : undefined;
  const occasion = props.occasion;

  const [manageAwards, setManageAwards] = useState<PresetAward[]>([]);
  // Collapsed by default: pre-seeded values that are fine to leave alone, so the
  // default state costs the owner nothing. Not persisted.
  //
  // EXCEPT when there are no awards: collapsing hides "Shuffle all", which is
  // the only way to get any. Manage mode is always open: its sheet was opened
  // to see exactly this.
  const [expanded, setExpanded] = useState(isPreview && props.awards.length === 0);
  const open = !isPreview || expanded;
  const [loading, setLoading] = useState(!isPreview);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // A failed load must not look like "no awards": Shuffle would replace the real ones.
  const [loadFailed, setLoadFailed] = useState(false);
  const loadSeq = useRef(0);

  const loadManage = useCallback(async () => {
    if (isPreview || !capsuleId) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadFailed(false);
    try {
      const { data, error: loadError } = await supabase
        .from('superlative_categories')
        .select('label, target_type')
        .eq('capsule_id', capsuleId)
        .eq('is_default', true)
        .order('created_at', { ascending: true });
      if (seq !== loadSeq.current) return;
      if (loadError) throw loadError;
      setManageAwards((data ?? []) as PresetAward[]);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      reportError(err, { where: 'DefaultAwardsCard.load', extra: { capsuleId } });
      setLoadFailed(true);
    }
    setLoading(false);
  }, [isPreview, capsuleId]);

  useEffect(() => {
    loadManage();
  }, [loadManage]);

  const awards = isPreview ? props.awards : manageAwards;

  async function commit(next: PresetAward[]) {
    if (isPreview) {
      props.onChange(next);
      return;
    }
    if (!capsuleId) return;
    const prev = manageAwards;
    setManageAwards(next);
    setSaving(true);
    setError('');
    const { error: rpcError } = await supabase.rpc('set_default_superlatives', {
      p_capsule_id: capsuleId,
      p_awards: next,
    });
    setSaving(false);
    if (rpcError) {
      setManageAwards(prev);
      setError("Couldn't update the awards. Try again.");
      toast.error("Couldn't update the awards. Try again.");
    }
  }

  function toggleOpen() {
    haptics.selection();
    setExpanded(o => !o);
  }

  function shuffleAll() {
    haptics.medium();
    commit(pickDefaults(occasion, MAX_AWARDS));
  }

  function swapOne(index: number) {
    haptics.light();
    const currentLabels = awards.map(a => a.label);
    const replacement = pickReplacement(occasion, currentLabels);
    commit(awards.map((a, i) => (i === index ? replacement : a)));
  }

  function removeOne(index: number) {
    haptics.light();
    commit(awards.filter((_, i) => i !== index));
  }

  if (loading) {
    return (
      <View style={styles.loading}>
        <LoadingBrand size="small" color={accentColor} />
      </View>
    );
  }

  if (loadFailed && !isPreview) {
    return (
      <View style={styles.loading}>
        <Text style={styles.loadError} maxFontSizeMultiplier={MAX_FONT_SCALE}>Couldn't load the awards.</Text>
        <MainButton label="Try again" tone="secondary" onPress={loadManage} style={styles.retryBtn} />
      </View>
    );
  }

  return (
    <View style={isPreview ? styles.card : styles.bare}>
      {/* Whole header row is the toggle. "Shuffle all" is a nested touchable
          (inner responder wins, so it never toggles the card) and only exists
          while open — a blind tap on it would silently replace every award. */}
      <TouchableOpacity
        style={styles.header}
        onPress={toggleOpen}
        activeOpacity={0.7}
        disabled={!isPreview}
        accessible={isPreview}
        accessibilityRole="button"
        accessibilityLabel={open ? 'Collapse suggested awards' : `Expand suggested awards. ${summarizeAwards(awards)}`}
      >
        <View style={styles.headerText}>
          {isPreview && <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>Suggested awards</Text>}
          {open ? (
            <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {isPreview
                ? 'People can vote on these once the capsule opens, and suggest more.'
                : 'People can vote on these once the capsule opens. Change them any time before then.'}
            </Text>
          ) : (
            <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{summarizeAwards(awards)}</Text>
          )}
        </View>
        {open && (
          <TouchableOpacity
            style={[styles.shuffleBtn, saving && styles.disabled]}
            onPress={shuffleAll}
            disabled={saving}
            accessibilityRole="button"
          >
            <Shuffle size={16} color="#FFFFFF" />
            <Text style={styles.shuffleText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Shuffle all</Text>
          </TouchableOpacity>
        )}
        {isPreview && (
          <View style={styles.chevron}>
            {open ? <ChevronUpIcon size={18} color={TEXT_GREY} /> : <ChevronDown size={18} color={TEXT_GREY} />}
          </View>
        )}
      </TouchableOpacity>

      {open && (
        <>
          {error ? <Text style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}

          {awards.length === 0 ? (
            <Text style={styles.emptyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>No default awards. Tap Shuffle all to add some.</Text>
          ) : (
            <View style={styles.list}>
              {awards.map((a, i) => (
                <View key={`${a.label}-${i}`} style={[styles.row, i > 0 && styles.divided, saving && styles.disabled]}>
                  {a.target_type === 'person' ? <Person size={20} color="#FFFFFF" /> : <ImageIcon size={20} color="#FFFFFF" />}
                  <Text style={styles.rowLabel} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>{a.label}</Text>
                  <TouchableOpacity
                    style={styles.iconBtn}
                    onPress={() => swapOne(i)}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel={`Swap "${a.label}" for another award`}
                  >
                    <RefreshIcon size={20} color={TEXT_GREY} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.iconBtn}
                    onPress={() => removeOne(i)}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove "${a.label}" award`}
                  >
                    <Close size={20} color={TEXT_GREY} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#1A1A1A',
    borderRadius: 16,
    paddingHorizontal: 16, paddingVertical: 14,
    gap: 12,
  },
  bare: { gap: 12, paddingBottom: 8 },
  // About as tall as four awards, so the sheet barely moves when they arrive.
  loading: { height: 270, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadError: { color: '#888888', fontSize: 13 },
  retryBtn: { minWidth: 160 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  headerText: { flex: 1 },
  title: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  // Also the collapsed one-liner, the only content then, so it has to be readable.
  subtitle: { fontSize: 13, color: '#888888', marginTop: 3, lineHeight: 17 },
  chevron: { marginTop: 1 },
  shuffleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    minHeight: 44, borderRadius: 22, paddingHorizontal: 14, backgroundColor: '#2A2A2A',
  },
  shuffleText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  disabled: { opacity: 0.5 },
  error: { color: '#FF3B30', fontSize: 13 },
  emptyText: { color: '#888888', fontSize: 13 },
  list: { backgroundColor: '#242424', borderRadius: 16, paddingLeft: 14, paddingRight: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  divided: { borderTopWidth: 1, borderTopColor: '#333333' },
  rowLabel: { flex: 1, marginLeft: 12, color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
