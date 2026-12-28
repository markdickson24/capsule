import React, { useMemo } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Person, ROLE_LABEL, peopleLine, sortPeople } from '../../lib/capsulePeople';
import { Avatar } from './AwardsParts';
import PressableScale from '../PressableScale';
import ProBadge from '../ProBadge';
import MainButton from '../MainButton';
import Sheet from './Sheet';
import { SheetDivider } from './SheetRow';
import { useAfterClose } from './SheetAfterClose';
import { Check, UserPlus } from './CapsuleIcons';

export type { Person };

// "Manage" is small text; this brings it to 44pt.
const MANAGE_SLOP = { top: 14, bottom: 14, left: 12, right: 12 };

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

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="People">
      <View style={styles.spots}>
        <Text style={styles.spotsText} maxFontSizeMultiplier={1.3}>{peopleLine(people, limit)}</Text>
        {isOwner ? (
          <PressableScale onPress={() => closeThen(onManage)} hitSlop={MANAGE_SLOP} accessibilityRole="button" accessibilityLabel="Manage people">
            <Text style={styles.manage} maxFontSizeMultiplier={1.3}>Manage</Text>
          </PressableScale>
        ) : null}
      </View>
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
              <Avatar member={item} size={44} fontSize={18} />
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
      <MainButton label="Add people" icon={<UserPlus size={20} color="#0A0A0A" />} onPress={() => closeThen(onAdd)} />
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
});
