import React, { useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Animated,
  TouchableOpacity, Switch, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import Constants from 'expo-constants';
import { FontAwesome6, Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import LoadingBrand from '../../components/LoadingBrand';
import PressableScale from '../../components/PressableScale';
import MainButton from '../../components/MainButton';
import Sheet from '../../components/capsule/Sheet';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { CapsuleWordmark } from '../../components/brand/Logo';
import { useTheme } from '../../context/ThemeContext';
import ScreenHeader from '../../components/ScreenHeader';
import ConfirmModal from '../../components/ConfirmModal';
import { ListCard, ListRow } from '../../components/ListCard';
import {
  StarIcon, ShieldIcon, MailIcon, DocIcon, LogoutIcon, TrashIcon, RefreshIcon, ChevronRightIcon,
} from '../../components/OutlineIcons';
import { signOutThisDevice } from '../../lib/signOut';
import { onAccent } from '../../lib/accentContrast';
import { AppStackParamList } from '../../types/navigation';
import ColorPicker from '../../components/ColorPicker';
import { useSlideUp } from '../../lib/animations';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { useEntitlements } from '../../hooks/useEntitlements';
import { uploadQueue } from '../../lib/uploadQueue';
import { signOutMessage } from '../../lib/signOutMessage';
import { presentPaywall, presentCustomerCenter, restorePurchases } from '../../lib/purchases';
import { PRIVACY_URL, TERMS_URL } from '../../lib/legalLinks';
import { ACCENT_PRESETS, ACCENT_GRADIENTS } from '../../lib/accentPresets';
import { proGateHit } from '../../lib/proGate';
import { reportError } from '../../lib/sentry';
import ProBadge from '../../components/ProBadge';
import { DISCORD_URL, INSTAGRAM_URL, TIKTOK_URL } from '../../lib/communityLinks';
import { openLink } from '../../lib/openLink';
import { SUPPORT_EMAIL, SUPPORT_URL } from '../../lib/support';
import type { IconProps } from '../../components/home/HomeIcons';
import { deletionBilling, type DeletionBilling } from '../../lib/deletionBilling';

type Props = NativeStackScreenProps<AppStackParamList, 'Settings'>;

// Takes the 40pt swatches to a 44pt target.
const SWATCH_HIT_SLOP = { top: 2, bottom: 2, left: 2, right: 2 };

// The apps' real logos; Figma only has generic glyphs for these rows.
const brandLogo = (name: 'logo-instagram' | 'logo-tiktok') =>
  ({ size, color }: IconProps) => <Ionicons name={name} size={size} color={color} />;
// Ionicons still ships Discord's old logo.
const DiscordLogo = ({ size = 20, color }: IconProps) => (
  <FontAwesome6 name="discord" brand size={size * 0.8} color={color} style={{ width: size, textAlign: 'center' }} />
);
const InstagramLogo = brandLogo('logo-instagram');
const TikTokLogo = brandLogo('logo-tiktok');

/** Splits into full rows, so the 10 presets always sit 5 and 5 on any width. */
function rowsOf<T>(items: T[], perRow: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += perRow) rows.push(items.slice(i, i + perRow));
  return rows;
}

function appVersionLabel(): string {
  const v = Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? '?';
  const b = Constants.nativeBuildVersion ?? '';
  return b ? `v${v} (build ${b})` : `v${v}`;
}

export default function SettingsScreen({ navigation }: Props) {
  const { accentColor, setAccentColor, accentGradient, setAccentGradient } = useTheme();
  const { isPro, loading: entitlementsLoading, customerInfo } = useEntitlements();
  // The custom picker's preview. Nothing is written until "Apply".
  const [pending, setPending] = useState(accentColor);
  // True while a finger is dragging in the custom colour picker; the ScrollView
  // is frozen so the drag moves the colour, not the screen.
  const [pickingColor, setPickingColor] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const contentAnim = useSlideUp(0, 400);

  const customChanged = pending.toLowerCase() !== accentColor.toLowerCase();

  // Present the RevenueCat-hosted paywall. useEntitlements' CustomerInfo
  // listener flips `isPro` automatically on a successful purchase — no refetch.
  async function handleUpgrade() {
    await presentPaywall();
  }

  async function handleRestore() {
    setRestoring(true);
    const ok = await restorePurchases();
    setRestoring(false);
    if (ok) toast.show('Purchases restored.');
    else toast.error('No purchases to restore.');
  }

  async function handleSignOut() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    if (!(await signOutThisDevice())) {
      signingOutRef.current = false;
      setSigningOut(false);
      setConfirmingSignOut(false);
      toast.error("Couldn't sign out. Try again.");
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Settings" onBack={() => navigation.goBack()} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        scrollEnabled={!pickingColor}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Animated.View style={[{ gap: 20 }, contentAnim]}>
          {/* Native-only: react-native-purchases doesn't run on web, and web
              isn't a marketed purchase surface.

              Held back entirely until the tier resolves: `isPro` is false both
              for a free account and for one we couldn't determine, so rendering
              early would pitch "Upgrade to Capsule Pro" — and open the paywall
              on tap — to someone who already subscribes. */}
          {Platform.OS !== 'web' && !entitlementsLoading && (
            <View style={styles.proSection}>
              <ListCard label="Capsule Pro">
                {isPro ? (
                  <ListRow icon={StarIcon} label="Manage subscription" onPress={presentCustomerCenter} />
                ) : (
                  <>
                    <ListRow icon={StarIcon} label="Upgrade to Capsule Pro" onPress={handleUpgrade} />
                    <ListRow
                      icon={RefreshIcon}
                      label="Restore purchases"
                      onPress={handleRestore}
                      disabled={restoring}
                      right={restoring ? <LoadingBrand size="small" color="#888888" /> : undefined}
                    />
                  </>
                )}
              </ListCard>
              {!isPro && (
                <Text style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Unlimited capsules, longer videos, recurring groups, bigger capsules, and one-tap capsule export.
                </Text>
              )}
            </View>
          )}

          <ListCard label="Appearance">
            <View style={styles.appearance}>
              <Text style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Accent color</Text>

              {/* Preset swatches — available to everyone, applied on tap. */}
              <View style={styles.swatchGrid}>
                {rowsOf(ACCENT_PRESETS, 5).map(row => (
                  <View key={row[0]} style={styles.swatchRow}>
                    {row.map((hex) => {
                      const selected = !accentGradient && accentColor.toLowerCase() === hex.toLowerCase();
                      return (
                        <TouchableOpacity
                          key={hex}
                          style={[styles.swatch, { backgroundColor: hex }]}
                          hitSlop={SWATCH_HIT_SLOP}
                          onPress={() => { setPending(hex); setAccentColor(hex); }}
                          accessibilityRole="button"
                          accessibilityLabel={`Accent color ${hex}`}
                          accessibilityState={{ selected }}
                        >
                          {selected && <View style={styles.swatchRing} pointerEvents="none" />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>

              {/* Pro: custom picker + gradients. Free: a locked upsell row.
                  While the tier is unresolved neither is shown — `isPro` is false
                  for "not Pro" and "couldn't tell" alike, and the locked row
                  asserts the user doesn't have Pro. The presets above stay
                  available throughout, so nothing here is ever empty. */}
              {entitlementsLoading ? null : isPro ? (
                <>
                  <TouchableOpacity
                    style={styles.customRow}
                    activeOpacity={0.7}
                    onPress={() => setShowCustom(open => !open)}
                    accessibilityRole="button"
                    accessibilityLabel="Custom color and gradients"
                    accessibilityState={{ expanded: showCustom }}
                  >
                    <Text style={styles.customLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Custom color & gradients</Text>
                    <View style={showCustom ? styles.chevronOpen : styles.chevronClosed}>
                      <ChevronRightIcon size={18} color="#888888" />
                    </View>
                  </TouchableOpacity>
                  {showCustom && (
                    <>
                      <Text style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>Custom color</Text>
                      {/* The picker seeds itself once, so remount it whenever the
                          saved color changes underneath it. */}
                      <ColorPicker
                        key={accentColor}
                        value={accentColor}
                        onChange={setPending}
                        originalValue={accentColor}
                        onDragStart={() => setPickingColor(true)}
                        onDragEnd={() => setPickingColor(false)}
                      />
                      <TouchableOpacity
                        style={[styles.applyBtn, { backgroundColor: pending }, !customChanged && styles.dimmed]}
                        onPress={() => setAccentColor(pending)}
                        disabled={!customChanged}
                        accessibilityRole="button"
                        accessibilityLabel="Apply custom color"
                        accessibilityState={{ disabled: !customChanged }}
                      >
                        <Text style={[styles.applyText, { color: onAccent(pending) }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Apply</Text>
                      </TouchableOpacity>
                      <Text style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>Gradient themes</Text>
                      <View style={styles.swatchRow}>
                        {ACCENT_GRADIENTS.map((g) => {
                          const selected = !!accentGradient && accentGradient[0] === g[0] && accentGradient[1] === g[1];
                          return (
                            <TouchableOpacity
                              key={g.join('')}
                              style={styles.swatch}
                              hitSlop={SWATCH_HIT_SLOP}
                              onPress={() => { setPending(g[0]); setAccentGradient(g); }}
                              accessibilityRole="button"
                              accessibilityLabel={`Gradient theme ${g[0]} to ${g[1]}`}
                              accessibilityState={{ selected }}
                            >
                              {/* The gradient rounds itself (borderRadius on the gradient view);
                                  clipping it via overflow:hidden on the touchable rendered as an octagon on iOS. */}
                              <LinearGradient colors={g} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gradSwatch} />
                              {selected && <View style={styles.swatchRing} pointerEvents="none" />}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </>
                  )}
                </>
              ) : (
                <TouchableOpacity
                  style={styles.lockedRow}
                  activeOpacity={0.75}
                  onPress={() => proGateHit({
                    currentUserIsHost: true,
                    title: 'Custom colors & gradients',
                    ownerMessage: 'Upgrade to Capsule Pro for a custom color picker and gradient themes.',
                    guestMessage: '',
                  })}
                  accessibilityRole="button"
                  accessibilityLabel="Get custom colors and gradients with Capsule Pro"
                >
                  <Text style={styles.lockedRowLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Custom color & gradient themes</Text>
                  <ProBadge size="sm" />
                </TouchableOpacity>
              )}
            </View>
          </ListCard>

          <ListCard label="Privacy">
            <ListRow icon={ShieldIcon} label="Blocked users" onPress={() => navigation.navigate('BlockedUsers')} />
          </ListCard>

          <ListCard label="Support and legal">
            <ListRow
              icon={MailIcon}
              label="Contact support"
              onPress={() => openLink(SUPPORT_URL, `Email us at ${SUPPORT_EMAIL}`)}
            />
            <ListRow icon={DocIcon} label="Privacy policy" onPress={() => openLink(PRIVACY_URL)} />
            <ListRow icon={DocIcon} label="Terms of service" onPress={() => openLink(TERMS_URL)} />
          </ListCard>

          <ListCard label="Community">
            <ListRow icon={DiscordLogo} label="Join our Discord" onPress={() => openLink(DISCORD_URL)} />
            <ListRow icon={InstagramLogo} label="Instagram" onPress={() => openLink(INSTAGRAM_URL)} />
            <ListRow icon={TikTokLogo} label="TikTok" onPress={() => openLink(TIKTOK_URL)} />
          </ListCard>

          <ListCard label="Account">
            <ListRow icon={LogoutIcon} label="Sign out" onPress={() => setConfirmingSignOut(true)} />
            <ListRow icon={TrashIcon} label="Delete my account" destructive onPress={() => setShowDelete(true)} />
          </ListCard>

          <CapsuleWordmark width={96} color="#888888" style={styles.versionMark} />
          <Text style={styles.versionFooter} maxFontSizeMultiplier={MAX_FONT_SCALE}>{appVersionLabel()}</Text>
        </Animated.View>
      </ScrollView>

      <ConfirmModal
        visible={confirmingSignOut}
        title="Sign out?"
        message={signOutMessage(confirmingSignOut ? uploadQueue.pendingCount() : 0)}
        confirmLabel="Sign out"
        destructive
        loading={signingOut}
        onConfirm={handleSignOut}
        onCancel={() => { if (!signingOutRef.current) setConfirmingSignOut(false); }}
      />

      <DeleteAccountModal
        visible={showDelete}
        billing={deletionBilling(customerInfo, isPro, entitlementsLoading)}
        onClose={() => setShowDelete(false)}
        onDeleted={() => {
          // Read first: signing out forgets who this was.
          const uid = sessionStore.get()?.user.id;
          if (uid) uploadQueue.forget(uid).catch(err => reportError(err, { where: 'Settings.forgetUploads' }));
          cache.clear();
          sessionStore.markIntentionalSignOut();
          supabase.auth.signOut();
        }}
      />
    </SafeAreaView>
  );
}

const BILLING_NOTICE = {
  renews: 'Deleting your account does not cancel your Capsule Pro subscription. Apple keeps charging you until you cancel it.',
  lifetime: 'Deleting your account does not refund your lifetime purchase.',
  maybe: 'If you have a Capsule Pro subscription, deleting your account does not cancel it. Apple keeps charging you until you cancel it.',
};

function DeleteAccountModal({
  visible, billing, onClose, onDeleted,
}: {
  visible: boolean;
  billing: DeletionBilling;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [deleteContribs, setDeleteContribs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    const session = sessionStore.get();
    if (!session) { setError('Not signed in.'); return; }

    setBusy(true);
    setError('');

    try {
      // Storage cleanup runs client-side and BEFORE the RPC, and both halves of
      // that are forced:
      //  - client-side, because storage.protect_delete() blocks deleting
      //    storage.objects from SQL; only the Storage API removes the blob.
      //  - before, because delete_my_account destroys the auth user, so the JWT
      //    dies with it and any later storage call 401s.
      //
      // The historical hazard with doing it client-side was picking the wrong
      // key set: a naive client query wiped storage for capsules the RPC
      // TRANSFERS to another member, whose media rows survive on purpose.
      // my_account_storage_keys() is the definer counterpart of the RPC's own
      // computation, so the two agree by construction.
      try {
        const { data: keys, error: keysErr } = await supabase.rpc('my_account_storage_keys', {
          p_delete_contributions: deleteContribs,
        });
        if (keysErr) throw new Error(keysErr.message);
        if (keys?.length) {
          await supabase.storage.from('capsule-media').remove(keys);
        }
        await supabase.storage.from('avatars').remove([`${session.user.id}/avatar.jpg`]);
      } catch (e) {
        // Never block account deletion on storage cleanup — the user asked to be
        // deleted and that must succeed. Orphaned blobs are unreachable once the
        // rows are gone (storage SELECT is membership-gated).
        reportError(e, { where: 'SettingsScreen.deleteAccount.storage' });
      }

      const { error: rpcError } = await supabase.rpc('delete_my_account', {
        p_delete_contributions: deleteContribs,
      });
      if (rpcError) throw new Error(rpcError.message);

      setBusy(false);
      onClose();
      onDeleted();
    } catch (e: any) {
      setBusy(false);
      setError(e?.message ?? "Couldn't delete your account. Try again.");
      reportError(e, { where: 'SettingsScreen.deleteAccount' });
    }
  }

  return (
    <Sheet visible={visible} title="Delete your account?" locked={busy} onClose={onClose}>
      <Text style={styles.sheetBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        This permanently deletes your profile, your votes, and all related notifications. Any capsules or
        groups you created pass to another person if there is one (or are removed if you're the only one).
        This cannot be undone.
      </Text>

      <View style={styles.optionRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.optionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Also delete my contributions</Text>
          <Text style={styles.optionSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Photos and videos you uploaded to other people's capsules will be removed.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Also delete my contributions"
          value={deleteContribs}
          onValueChange={setDeleteContribs}
          disabled={busy}
          trackColor={{ false: '#444', true: '#FF3B30' }}
          thumbColor="#FFFFFF"
        />
      </View>

      {!deleteContribs && (
        <Text style={styles.altNote} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          They'll stay in those capsules but your name will be removed.
        </Text>
      )}

      {billing && (
        <View>
          <Text style={styles.billingText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{BILLING_NOTICE[billing]}</Text>
          {billing !== 'lifetime' && (
            <PressableScale
              style={styles.billingLink}
              onPress={() => openLink('https://apps.apple.com/account/subscriptions')}
              accessibilityRole="link"
            >
              <Text style={styles.billingLinkText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Manage subscription</Text>
            </PressableScale>
          )}
        </View>
      )}

      {error ? <Text style={styles.sheetError} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}

      <View style={styles.sheetButtons}>
        <MainButton tone="destructive" label="Delete my account" loading={busy} onPress={confirm} />
        <MainButton tone="secondary" label="Cancel" disabled={busy} onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  scroll: { paddingTop: 12, paddingHorizontal: 24, paddingBottom: 40 },
  proSection: { gap: 8 },
  helper: { color: '#888888', fontSize: 13, lineHeight: 18 },
  appearance: { padding: 16, gap: 12 },
  cardTitle: { fontSize: 16, color: '#FFFFFF' },
  // Padding (cancelled by the margin) gives the swatches' hitSlop room: a
  // touch can't extend past the parent's bounds.
  swatchGrid: { gap: 14 },
  swatchRow: { flexDirection: 'row', justifyContent: 'space-between', padding: 2, margin: -2 },
  swatch: { width: 40, height: 40, borderRadius: 20 },
  // Sits outside the swatch, inside the card's 16pt padding.
  swatchRing: {
    position: 'absolute', top: -2, left: -2, right: -2, bottom: -2,
    borderRadius: 22, borderWidth: 2, borderColor: '#FFFFFF',
  },
  gradSwatch: { flex: 1, borderRadius: 20 },
  applyBtn: {
    alignSelf: 'flex-end', minHeight: 44, paddingHorizontal: 24,
    borderRadius: 12, alignItems: 'center', justifyContent: 'center',
  },
  applyText: { fontSize: 15, fontWeight: '700' },
  dimmed: { opacity: 0.4 },
  lockedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  customRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  customLabel: { flex: 1, fontSize: 16, color: '#FFFFFF' },
  chevronClosed: { transform: [{ rotate: '0deg' }] },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  lockedRowLabel: { color: '#FFFFFF', fontSize: 15, flex: 1 },
  versionMark: { alignSelf: 'center', marginBottom: 6 },
  versionFooter: {
    color: '#888888',
    fontSize: 12,
    textAlign: 'center',
  },
  sheetBody: { color: '#888888', fontSize: 14, lineHeight: 20 },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 8,
  },
  optionTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  optionSubtitle: { color: '#888888', fontSize: 12, marginTop: 2 },
  altNote: { color: '#888888', fontSize: 12 },
  billingText: { color: '#FFFFFF', fontSize: 13, lineHeight: 18 },
  billingLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  billingLinkText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  sheetError: { color: '#FF3B30', fontSize: 13, textAlign: 'center' },
  sheetButtons: { gap: 10 },
});
