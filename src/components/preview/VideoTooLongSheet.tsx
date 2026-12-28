import React from 'react';
import { StyleSheet, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import MainButton from '../MainButton';
import { skipLabel } from '../../lib/previewDestination';

export type TooLong = {
  overCap: number;
  seconds: number;
  /** Only when upgrading would lift this cap. */
  onUpgrade?: () => void;
  onTrim: () => void;
  /** Only when skipping would leave something to post. */
  onSkip?: () => void;
};

export default function VideoTooLongSheet({ visible, info, onClose }: {
  visible: boolean;
  /** Kept after `visible` drops, so the sheet keeps its text while leaving. */
  info: TooLong | null;
  onClose: () => void;
}) {
  // Actions wait for the sheet to go: the paywall is a Modal of its own.
  const { closeThen, flush } = useAfterClose(onClose);
  const subtitle = !info ? undefined : info.overCap > 1
    ? `${info.overCap} of these clips are longer than the ${info.seconds} second limit for this capsule.`
    : `This clip is longer than the ${info.seconds} second limit for this capsule.`;
  const upgrade = info?.onUpgrade;
  const skip = info?.onSkip;

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="Video too long" subtitle={subtitle}>
      {info ? (
        <View style={styles.buttons}>
          <MainButton label={`Trim to first ${info.seconds} seconds and post`} onPress={() => closeThen(info.onTrim)} />
          {upgrade ? <MainButton tone="secondary" label="Upgrade to post full" onPress={() => closeThen(upgrade)} /> : null}
          {skip ? <MainButton tone="secondary" label={skipLabel(info.overCap)} onPress={() => closeThen(skip)} /> : null}
          <MainButton label="Cancel" tone="plain" onPress={onClose} />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 12 },
});
