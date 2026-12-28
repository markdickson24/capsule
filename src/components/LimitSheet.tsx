import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Sheet from './capsule/Sheet';
import MainButton from './MainButton';
import { limitSheet, LimitSheetConfig } from '../lib/limitSheet';
import { useAfterClose } from './capsule/SheetAfterClose';
import { MAX_FONT_SCALE, TEXT_GREY } from '../lib/uiTokens';

interface LimitSheetProps {
  config: LimitSheetConfig | null;
  onDismiss: () => void;
}

/**
 * Presentational "you hit a limit" bottom sheet. Mounted once by
 * <LimitSheetHost> near the app root — see src/lib/limitSheet.ts for the
 * imperative show()/hide() API non-component code uses to trigger it.
 */
export function LimitSheet({ config, onDismiss }: LimitSheetProps) {
  // Keep the words while the sheet slides away.
  const last = useRef(config);
  if (config) last.current = config;
  const shown = last.current;

  // The action often presents native UI (the paywall), and iOS silently refuses
  // that until this Modal is really gone, so wait for its onDismiss, not a delay.
  const { closeThen, flush } = useAfterClose(onDismiss);

  return (
    <Sheet visible={!!config} onClose={onDismiss} onClosed={flush} title={shown?.title}>
      <Text style={styles.message} maxFontSizeMultiplier={MAX_FONT_SCALE}>{shown?.message}</Text>
      <View style={styles.actions}>
        {shown?.actions.map((action, i) => (
          <MainButton
            key={`${action.label}-${i}`}
            label={action.label}
            tone={action.style ?? 'plain'}
            onPress={() => closeThen(action.onPress)}
          />
        ))}
      </View>
    </Sheet>
  );
}

/** Mounted once near the app root, adjacent to <ToastHost />. */
export function LimitSheetHost() {
  const [config, setConfig] = useState<LimitSheetConfig | null>(limitSheet.get());

  useEffect(() => limitSheet.subscribe(() => setConfig(limitSheet.get())), []);

  return <LimitSheet config={config} onDismiss={limitSheet.hide} />;
}

const styles = StyleSheet.create({
  message: { fontSize: 15, color: TEXT_GREY, lineHeight: 21 },
  actions: { gap: 10 },
});
