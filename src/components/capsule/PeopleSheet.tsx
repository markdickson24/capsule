import React, { useMemo } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Person, ROLE_LABEL, peopleSummary, sortPeople, spotsLine } from '../../lib/capsulePeople';
import { Avatar } from '../../screens/app/ProfileScreen';
import PressableScale from '../PressableScale';
import ProBadge from '../ProBadge';
import Sheet from './Sheet';
import { SheetDivider } from './SheetRow';
import { useAfterClose } from './SheetAfterClose';
import { Check, UserPlus } from './CapsuleIcons';

export type { Person };

/** Who's in. It closes itself and calls the chosen action once it is gone. */
export default function PeopleSheet({ visible, onClose, people, limit, isOwner, onManage, onAdd, onOpenPerson }: {
  visible: boolean;
  onClose: () => void;
  people: Person[];
  /** Null is unlimited. */
  limit: number | null;
  isOwner: boolean;
  onManage: () => void;
  onAdd: () => void;
  onOpenPerson: (id: string) => void;
}) {
  const { closeThen, flush } = useAfterClose(onClose);
  const sorted = useMemo(() => sortPeople(people), [people]);
  const spots = spotsLine(people.length, limit);

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="People" subtitle={peopleSummary(people)}>
      {spots || isOwner ? (
        <View style={styles.spots}>
          <Text style={styles.spotsText} maxFontSizeMultiplier={1.3}>{spots}</Text>
          {isOwner ? (
            <PressableScale onPress={() => closeThen(onManage)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Manage people">
              <Text style={styles.manage} maxFontSizeMultiplier={1.3}>Manage</Text>
            </PressableScale>
          ) : null}
        </View>
      ) : null}
      <FlatList
        style={styles.list}
        data={sorted}
        keyExtractor={p => p.id}
        ItemSeparatorComponent={SheetDivider}
        renderItem={({ item }) => (
          <PressableScale
            style={styles.row}
            scaleTo={0.98}
            onPress={() => closeThen(() => onOpenPerson(item.id))}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${item.joined ? ROLE_LABEL[item.role] : 'Invited'}${item.checkedIn ? ', checked in' : ''}`}
          >
            <View style={!item.joined && styles.dimmed}>
              <Avatar url={item.avatarUrl} name={item.name} size={44} />
            </View>
            <View style={styles.text}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{item.name}</Text>
                {item.pro ? <ProBadge /> : null}
              </View>
              {!item.joined ? (
                <Text style={styles.sub} maxFontSizeMultiplier={1.3}>Invited</Text>
              ) : item.checkedIn ? (
                <View style={styles.here}>
                  <Check size={13} color="#30D158" />
                  <Text style={[styles.sub, styles.hereText]} maxFontSizeMultiplier={1.3}>Checked in</Text>
                </View>
              ) : null}
            </View>
            {item.joined ? <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{ROLE_LABEL[item.role]}</Text> : null}
          </PressableScale>
        )}
      />
      <PressableScale style={styles.add} onPress={() => closeThen(onAdd)} accessibilityRole="button" accessibilityLabel="Add people">
        <UserPlus size={20} color="#0A0A0A" />
        <Text style={styles.addText} maxFontSizeMultiplier={1.3}>Add people</Text>
      </PressableScale>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  spots: { flexDirection: 'row', justifyContent: 'space-between' },
  spotsText: { fontSize: 13, fontWeight: '500', color: '#888888' },
  manage: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  list: { flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  dimmed: { opacity: 0.45 },
  text: { flex: 1, gap: 3 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  here: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  hereText: { color: '#30D158' },
  add: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', paddingHorizontal: 18,
  },
  addText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
});
