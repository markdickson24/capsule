import React, { useState } from 'react';
import { View } from 'react-native';
import Sheet from '../capsule/Sheet';
import SheetRow, { SheetDivider } from '../capsule/SheetRow';
import { useAfterClose } from '../capsule/SheetAfterClose';
import { Pencil, Trash } from '../capsule/CapsuleIcons';
import { LogoutIcon } from '../OutlineIcons';
import ConfirmButtons from './ConfirmButtons';

/** The ••• menu. Delete and Leave ask first in this same sheet: iOS can't stack two. */
export default function GroupMenuSheet({ visible, onClose, name, isCreator, onManage, onRemoveGroup, onGone }: {
  visible: boolean;
  onClose: () => void;
  name: string;
  isCreator: boolean;
  onManage: () => void;
  /** Deletes (creator) or leaves. False when it failed. */
  onRemoveGroup: () => Promise<boolean>;
  /** It worked and the sheet is gone. */
  onGone: () => void;
}) {
  const { closeThen, flush } = useAfterClose(onClose);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wasVisible, setWasVisible] = useState(visible);
  // Reset on the way in, so the contents never change while it is leaving.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setConfirming(false); setBusy(false); }
  }

  async function confirm() {
    setBusy(true);
    if (await onRemoveGroup()) closeThen(onGone);
    else onClose();
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={flush}
      locked={busy}
      title={confirming ? (isCreator ? 'Delete this group?' : 'Leave this group?') : name}
    >
      {confirming ? (
        <ConfirmButtons
          message={isCreator ? 'This won’t delete any existing capsules.' : 'You’ll no longer join its new capsules.'}
          label={isCreator ? 'Delete' : 'Leave'}
          busy={busy}
          onConfirm={confirm}
          onCancel={() => setConfirming(false)}
        />
      ) : isCreator ? (
        <View>
          <SheetRow Icon={Pencil} label="Manage group" sub="Name, people and schedule" onPress={() => closeThen(onManage)} />
          <SheetDivider />
          <SheetRow Icon={Trash} label="Delete group" sub="Capsules you already made stay" destructive onPress={() => setConfirming(true)} />
        </View>
      ) : (
        <SheetRow Icon={LogoutIcon} label="Leave group" sub="You stop joining its new capsules" destructive onPress={() => setConfirming(true)} />
      )}
    </Sheet>
  );
}
