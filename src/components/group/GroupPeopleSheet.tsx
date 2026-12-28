import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import PersonAvatar from '../profile/PersonAvatar';
import { SearchIcon } from '../OutlineIcons';
import PressableScale from '../PressableScale';
import ConfirmButtons from './ConfirmButtons';
import { useGroupPeople } from '../../hooks/useGroupPeople';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { ownerFirst } from '../../lib/groupTimeline';
import { sessionStore } from '../../lib/sessionStore';
import type { GroupMemberProfile } from '../../lib/groups';

/** Who's in a group. The creator can also add and remove. */
export default function GroupPeopleSheet({ visible, onClose, groupId, creatorId, repeats, members: source, onOpenPerson }: {
  visible: boolean;
  onClose: () => void;
  groupId: string;
  creatorId: string;
  /** The group has a schedule, so a capsule may be collecting that new people join. */
  repeats: boolean;
  members: GroupMemberProfile[] | null;
  onOpenPerson: (userId: string) => void;
}) {
  const { accentColor } = useTheme();
  const myId = sessionStore.get()?.user?.id ?? null;
  const isCreator = creatorId === myId;
  const blocked = useBlockedUsers();
  const { closeThen, flush } = useAfterClose(onClose);
  const { members, search, setSearch, status, results, add, remove } = useGroupPeople(groupId, source);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const keyboard = useKeyboardHeight();
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setRemoving(null); setSearch(''); }
  }

  // The creator sees blocked members too, so they can remove them.
  const listed = ownerFirst(isCreator ? members : members.filter(m => !blocked.has(m.user_id)), creatorId);
  const searching = search.trim().length > 0;

  function renderMember({ item }: { item: GroupMemberProfile }) {
    const name = item.users?.display_name ?? 'Someone';
    const mine = item.user_id === myId;
    const owner = item.user_id === creatorId;
    const who = (
      <>
        <PersonAvatar id={item.user_id} name={name} url={item.users?.avatar_url} size={44} fontSize={18} />
        <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{mine ? `${name} (you)` : name}</Text>
      </>
    );
    return (
      <View style={styles.row}>
        {mine ? <View style={styles.who}>{who}</View> : (
          <PressableScale
            style={styles.who}
            scaleTo={0.98}
            onPress={() => closeThen(() => onOpenPerson(item.user_id))}
            accessibilityRole="button"
            accessibilityLabel={name}
          >
            {who}
          </PressableScale>
        )}
        {owner ? (
          <View style={[styles.pill, { backgroundColor: `${accentColor}29` }]}>
            <Text style={[styles.pillText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>Owner</Text>
          </View>
        ) : isCreator ? (
          <PressableScale
            style={styles.pill}
            onPress={() => { Keyboard.dismiss(); setRemoving({ id: item.user_id, name }); }}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
          >
            <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Remove</Text>
          </PressableScale>
        ) : null}
      </View>
    );
  }

  const note = search.trim().length < 2 ? 'Type at least 2 letters'
    : status === 'failed' ? 'Couldn’t search. Try again.'
    : status === 'done' && results.length === 0 ? 'No one found'
    : null;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={flush}
      tall={!removing}
      title={removing ? `Remove ${removing.name.split(' ')[0]}?` : `People · ${listed.length}`}
    >
      {removing ? (
        <ConfirmButtons
          message={`Remove ${removing.name} from this group? They won’t be added to future capsules, and can’t rejoin with the group’s code.`}
          label="Remove"
          onConfirm={() => { setRemoving(null); remove(removing.id); }}
          onCancel={() => setRemoving(null)}
        />
      ) : (
        <>
          {isCreator && (
            <View style={styles.search}>
              <SearchIcon size={18} color="#888888" />
              <TextInput
                style={styles.input}
                value={search}
                onChangeText={setSearch}
                placeholder="Add by name"
                placeholderTextColor={PLACEHOLDER_COLOR}
                autoCorrect={false}
                maxFontSizeMultiplier={1.3}
                accessibilityLabel="Add by name"
              />
            </View>
          )}
          <FlatList
            style={styles.list}
            contentContainerStyle={{ paddingBottom: keyboard }}
            keyboardShouldPersistTaps="handled"
            data={searching ? [] : listed}
            keyExtractor={m => m.user_id}
            renderItem={renderMember}
            ListHeaderComponent={searching ? (
              <View>
                {results.map(user => {
                  const name = user.display_name ?? 'Unknown';
                  return (
                    <PressableScale
                      key={user.id}
                      style={styles.row}
                      scaleTo={0.98}
                      onPress={() => add(user)}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${name}`}
                    >
                      <View style={styles.who}>
                        <PersonAvatar id={user.id} name={name} url={user.avatar_url} size={44} fontSize={18} />
                        <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{name}</Text>
                      </View>
                      <View style={styles.pill}>
                        <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Add</Text>
                      </View>
                    </PressableScale>
                  );
                })}
                {status === 'searching' && <ActivityIndicator color="#888888" style={styles.spinner} />}
                {note && <Text style={styles.note} maxFontSizeMultiplier={1.3}>{note}</Text>}
              </View>
            ) : null}
            ListFooterComponent={isCreator && !searching ? (
              <Text style={styles.note} maxFontSizeMultiplier={1.3}>
                {repeats
                  ? 'New people join the capsule collecting now and the ones after it.'
                  : 'New people join capsules made from now on.'}
              </Text>
            ) : null}
          />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    height: 48, borderRadius: 12, backgroundColor: '#242424', paddingHorizontal: 14,
  },
  input: { flex: 1, height: 48, fontSize: 15, fontWeight: '500', color: '#FFFFFF' },
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 60 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, height: 60 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  pill: { height: 32, borderRadius: 16, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: '#242424' },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  spinner: { marginTop: 24 },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center', paddingTop: 16, paddingHorizontal: 16 },
});
