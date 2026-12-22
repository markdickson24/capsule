import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { awardsPickedLine } from '../../lib/capsulePeople';
import PressableScale from '../PressableScale';
import Sheet from './Sheet';
import SheetRow, { SheetDivider } from './SheetRow';
import { useAfterClose } from './SheetAfterClose';
import { Archive, ImageIcon, Pencil, Phone, Trash, Trophy, Users } from './CapsuleIcons';

/**
 * The ••• menu. It closes itself and calls the chosen action once it is gone
 * (only the countdown switch acts in place).
 */
export default function CapsuleMenuSheet({
  visible, onClose, title = 'Capsule', subtitle, isOwner, locked, awardsCount, liveActivity, onToggleLiveActivity,
  onEdit, onChangeCover, hasCover, onRemoveCover, onDefaultAwards, onManagePeople, archived = false, onArchive, onDelete,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  isOwner: boolean;
  locked: boolean;
  awardsCount: number | null;
  /** Null hides the row. */
  liveActivity: boolean | null;
  onToggleLiveActivity: (value: boolean) => void;
  onEdit: () => void;
  onChangeCover: () => void;
  hasCover: boolean;
  onRemoveCover: () => void;
  onDefaultAwards: () => void;
  onManagePeople: () => void;
  /** Already archived: the row restores it. */
  archived?: boolean;
  /** Absent hides the row (pending invitees can't archive). */
  onArchive?: () => void;
  onDelete: () => void;
}) {
  const { accentColor } = useTheme();
  const { closeThen, flush } = useAfterClose(onClose);

  const ownerRows = isOwner ? [
    locked && <SheetRow key="edit" Icon={Pencil} label="Edit capsule" chevron onPress={() => closeThen(onEdit)} />,
    <SheetRow
      key="cover"
      Icon={ImageIcon}
      label="Change cover photo"
      chevron={!hasCover}
      onPress={() => closeThen(onChangeCover)}
      accessory={hasCover ? (
        <PressableScale
          onPress={() => closeThen(onRemoveCover)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Remove cover photo"
        >
          <Text style={styles.remove} maxFontSizeMultiplier={1.3}>Remove</Text>
        </PressableScale>
      ) : null}
    />,
    locked && (
      <SheetRow key="awards" Icon={Trophy} label="Default awards" sub={awardsPickedLine(awardsCount)} chevron
        onPress={() => closeThen(onDefaultAwards)} />
    ),
    <SheetRow key="people" Icon={Users} label="Manage people" chevron onPress={() => closeThen(onManagePeople)} />,
  ].filter(Boolean) as React.ReactElement[] : [];

  const rows = [
    liveActivity !== null && (
      <SheetRow
        key="countdown"
        Icon={Phone}
        label="Lock screen countdown"
        sub="Shows time left to add photos"
        accessory={(
          <Switch
            value={liveActivity}
            onValueChange={v => { haptics.light(); onToggleLiveActivity(v); }}
            trackColor={{ false: '#2A2A2A', true: accentColor }}
            thumbColor="#FFFFFF"
            ios_backgroundColor="#2A2A2A"
            accessibilityLabel="Lock screen countdown"
            // iOS's switch otherwise pins itself to the top of the row.
            style={{ alignSelf: 'center' }}
          />
        )}
      />
    ),
    onArchive && (
      <SheetRow key="archive" Icon={Archive} label={archived ? 'Restore capsule' : 'Archive'}
        sub={archived ? 'Puts it back in your list' : 'Hides it for you only'} onPress={() => closeThen(onArchive)} />
    ),
    isOwner && (
      <SheetRow key="delete" Icon={Trash} label="Delete capsule" sub="Deletes it for everyone" destructive
        onPress={() => closeThen(onDelete)} />
    ),
  ].filter(Boolean) as React.ReactElement[];

  const list = (items: React.ReactElement[]) => (
    <View>
      {items.map((row, i) => (
        <React.Fragment key={row.key}>
          {i > 0 && <SheetDivider />}
          {row}
        </React.Fragment>
      ))}
    </View>
  );

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title={title} subtitle={subtitle}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false} showsVerticalScrollIndicator={false}>
        {ownerRows.length > 0 && list(ownerRows)}
        {ownerRows.length > 0 && rows.length > 0 && <SheetDivider />}
        {list(rows)}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 16 },
  remove: { fontSize: 13, fontWeight: '600', color: '#888888' },
});
