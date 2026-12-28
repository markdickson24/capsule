import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Sheet from './capsule/Sheet';
import MainButton from './MainButton';
import { useTour } from '../context/TourContext';
import { useSheetRetry } from '../hooks/useSheetRetry';
import { canAskForPush, requestPushPermission } from '../hooks/usePushNotifications';
import { joinCapsuleConfirm } from './JoinCapsuleConfirm';
import { joinGroupConfirm } from './JoinGroupConfirm';
import { navigationRef } from '../lib/navigationRef';
import { openingState } from '../lib/openingState';
import { tourPending } from '../lib/tourStorage';
import { reportError } from '../lib/sentry';

const ASKED_KEY = 'cap_push_primer:';
const CHECK_MS = 1500;

/**
 * Asks about notifications, once per account and phone, when iOS has never been
 * asked: someone returning on a new phone skips Onboarding, the only other place
 * that asks. Waits for a quiet moment on Home. Mounted only while signed in.
 */
export function PushPrimerHost({ userId }: { userId: string }) {
  const { active: touring } = useTour();
  const [due, setDue] = useState(false);
  const [visible, setVisible] = useState(false);
  const [asking, setAsking] = useState(false);
  const { key, handlers } = useSheetRetry(visible);

  useEffect(() => {
    let current = true;
    (async () => {
      const asked = await AsyncStorage.getItem(ASKED_KEY + userId);
      if (!asked && (await canAskForPush()) && current) setDue(true);
    })().catch(() => {});
    return () => { current = false; };
  }, [userId]);

  useEffect(() => {
    if (!due || visible) return;
    let settled = 0; // checks in a row that found Home idle
    let current = true;
    const timer = setInterval(async () => {
      const route: string | undefined = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;
      // Onboarding asks by itself. If that went unanswered, next launch will do.
      if (route === 'Onboarding') { setDue(false); return; }
      const quiet = route === 'Home' && !touring && !openingState.isHolding() && AppState.currentState === 'active'
        && !joinCapsuleConfirm.get().visible && !joinGroupConfirm.get().code;
      settled = quiet ? settled + 1 : 0;
      if (settled < 2 || (await tourPending()) || !current) return;
      setVisible(true);
    }, CHECK_MS);
    return () => { current = false; clearInterval(timer); };
  }, [due, visible, touring]);

  function close() {
    AsyncStorage.setItem(ASKED_KEY + userId, '1').catch(() => {});
    setDue(false);
    setVisible(false);
  }

  async function yes() {
    setAsking(true);
    try {
      await requestPushPermission(userId);
    } catch (err) {
      reportError(err, { where: 'PushPrimer.request' });
    }
    setAsking(false);
    close();
  }

  return (
    <Sheet
      key={key}
      {...handlers}
      visible={visible}
      onClose={close}
      locked={asking}
      title="Know when it opens"
      subtitle="We can tell you when a capsule opens or someone invites you."
    >
      <View style={styles.buttons}>
        <MainButton label="Yes, notify me" onPress={yes} loading={asking} />
        <MainButton tone="plain" label="Not now" onPress={close} disabled={asking} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 6 },
});
