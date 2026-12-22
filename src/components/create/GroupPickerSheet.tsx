import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import SheetRow, { SheetDivider } from '../capsule/SheetRow';
import { Users } from '../capsule/CapsuleIcons';
import RetryPrompt from '../RetryPrompt';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { reportError } from '../../lib/sentry';
import { unlockDurationLabel } from '../../lib/groups';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';

type Group = { id: string; name: string | null; unlockHours: number | null; members: number };

// Not listMyGroups: it answers [] on failure, which would read as "no groups".
async function fetchGroups(): Promise<Group[]> {
  const me = sessionStore.get()?.user?.id;
  if (!me) throw new Error('Not signed in');
  const { data, error } = await supabase
    .from('group_members')
    .select('group_id, groups(id, name, unlock_duration_hours, group_members(count))')
    .eq('user_id', me);
  if (error) throw error;
  return (data ?? [])
    .map((r: any) => r.groups)
    .filter(Boolean)
    .map((g: any) => ({
      id: g.id,
      name: g.name,
      unlockHours: g.unlock_duration_hours,
      members: g.group_members?.[0]?.count ?? 1,
    }));
}

export default function GroupPickerSheet({ visible, onClose, onPick }: {
  visible: boolean;
  onClose: () => void;
  onPick: (g: { id: string; name: string | null; unlockHours: number | null }) => void;
}) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const loading = visible && !groups && !failed;
  const { timedOut, reset } = useLoadingTimeout(loading);

  const load = useCallback(() => {
    const request = ++latest.current;
    setFailed(false);
    fetchGroups().then(
      list => { if (request === latest.current) setGroups(list); },
      err => {
        if (request !== latest.current) return;
        setFailed(true);
        reportError(err, { where: 'GroupPickerSheet.load' });
      },
    );
  }, []);

  // Fresh on every opening; the last list stays up meanwhile.
  useEffect(() => { if (visible) load(); }, [visible, load]);

  const retry = () => { reset(); load(); };

  let body: React.ReactNode;
  if (groups && groups.length > 0) {
    body = (
      <FlatList
        style={styles.list}
        data={groups}
        keyExtractor={g => g.id}
        ItemSeparatorComponent={SheetDivider}
        renderItem={({ item }) => {
          const members = `${item.members} ${item.members === 1 ? 'member' : 'members'}`;
          return (
            <SheetRow
              Icon={Users}
              label={item.name || 'Unnamed group'}
              sub={item.unlockHours ? `${members} · Opens after ${unlockDurationLabel(item.unlockHours)}` : members}
              chevron
              onPress={() => {
                onPick({ id: item.id, name: item.name, unlockHours: item.unlockHours });
                onClose();
              }}
            />
          );
        }}
      />
    );
  } else if (failed || timedOut) {
    body = <RetryPrompt compact message={failed ? "Couldn't load your groups" : undefined} onRetry={retry} />;
  } else if (groups) {
    body = (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle} maxFontSizeMultiplier={1.3}>No groups yet</Text>
        <Text style={styles.emptyText} maxFontSizeMultiplier={1.3}>Groups you create or join show up here.</Text>
      </View>
    );
  } else {
    body = <ActivityIndicator style={styles.spinner} color="#888888" />;
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Your groups">
      {body}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, flexShrink: 1 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  emptyText: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
  spinner: { paddingVertical: 32 },
});
