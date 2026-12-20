import React, { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Animated,
  TouchableOpacity, Modal, Pressable, Switch, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import LoadingBrand from '../../components/LoadingBrand';
import { useTheme } from '../../context/ThemeContext';
import { AppStackParamList } from '../../types/navigation';
import ColorPicker from '../../components/ColorPicker';
import { useSlideUp } from '../../lib/animations';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { useEntitlements } from '../../hooks/useEntitlements';
import { presentPaywall, presentCustomerCenter, restorePurchases } from '../../lib/purchases';
import { PRIVACY_URL, TERMS_URL } from '../../lib/legalLinks';
import { ACCENT_PRESETS, ACCENT_GRADIENTS } from '../../lib/accentPresets';
import { proGateHit } from '../../lib/proGate';
import { reportError } from '../../lib/sentry';
import ProBadge from '../../components/ProBadge';
import { DISCORD_URL, INSTAGRAM_URL, TIKTOK_URL } from '../../lib/communityLinks';
import { openLink } from '../../lib/openLink';

type Props = NativeStackScreenProps<AppStackParamList, 'Settings'>;

// Published contact info, required by App Review's UGC checklist (Guideline 1.2).
const SUPPORT_EMAIL = 'mark.dickson0824@gmail.com';
const SUPPORT_URL = `mailto:${SUPPORT_EMAIL}?subject=Capsule%20Support`;

function appVersionLabel(): string {
  const v = Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? '?';
  const b = Constants.nativeBuildVersion ?? '';
  return b ? `v${v} (build ${b})` : `v${v}`;
}

export default function SettingsScreen({ navigation }: Props) {
  const { accentColor, onAccentColor, setAccentColor, accentGradient, setAccentGradient } = useTheme();
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const [pending, setPending] = useState(accentColor);
  // True while a finger is dragging in the custom colour picker; the ScrollView
  // is frozen so the drag moves the colour, not the screen.
  const [pickingColor, setPickingColor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const contentAnim = useSlideUp(0, 400);

  async function handleSaveColor() {
    // A gradient is already persisted the moment it's tapped (and sets
    // pending=g[0]). If the user hasn't since picked a different solid, "Save"
    // must NOT clear the gradient — just leave. Picking any solid preset/custom
    // color moves `pending` off accentColor, which re-enables a real solid save
    // (setAccentColor clears the gradient, as intended for a solid choice).
    if (accentGradient && pending === accentColor) {
      navigation.goBack();
      return;
    }
    setSaving(true);
    await setAccentColor(pending);
    setSaving(false);
    navigation.goBack();
  }

  // Present the RevenueCat-hosted paywall. useEntitlements' CustomerInfo
  // listener flips `isPro` automatically on a successful purchase — no refetch.
  async function handleUpgrade() {
    await presentPaywall();
  }

  async function handleRestore() {
    setRestoring(true);
    const ok = await restorePurchases();
    setRestoring(false);
    toast.show(ok ? 'Purchases restored.' : 'No purchases to restore.');
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
        <Text style={[styles.backText, { color: accentColor }]}>← Back</Text>
      </TouchableOpacity>

      <ScrollView contentContainerStyle={styles.scroll} scrollEnabled={!pickingColor}>
        <Animated.View style={[{ gap: 24 }, contentAnim]}>
          <View>
            <Text style={styles.title}>Settings</Text>
          </View>

          {/* Native-only: react-native-purchases doesn't run on web, and web
              isn't a marketed purchase surface.

              Held back entirely until the tier resolves: `isPro` is false both
              for a free account and for one we couldn't determine, so rendering
              early would pitch "Upgrade to Capsule Pro" — and open the paywall
              on tap — to someone who already subscribes. */}
          {Platform.OS !== 'web' && !entitlementsLoading && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Capsule Pro</Text>
              {isPro ? (
                <>
                  <TouchableOpacity
                    style={styles.row}
                    activeOpacity={0.75}
                    onPress={presentCustomerCenter}
                  >
                    <Ionicons name="star" size={18} color={accentColor} />
                    <Text style={styles.rowLabel}>Manage Subscription</Text>
                    <Ionicons name="chevron-forward" size={16} color="#555555" />
                  </TouchableOpacity>
                  <Text style={styles.helper}>
                    You're on Capsule Pro — thanks for the support. Change plan, restore, or cancel anytime.
                  </Text>
                </>
              ) : (
                <>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: accentColor }]}
                    onPress={handleUpgrade}
                  >
                    <Text style={[styles.primaryBtnText, { color: onAccentColor }]}>Upgrade to Capsule Pro</Text>
                  </TouchableOpacity>
                  <Text style={styles.helper}>
                    Unlimited capsules, longer videos, recurring groups, bigger capsules, and one-tap capsule export.
                  </Text>
                  <TouchableOpacity
                    style={styles.row}
                    activeOpacity={0.75}
                    onPress={handleRestore}
                    disabled={restoring}
                  >
                    <Ionicons name="refresh-outline" size={18} color="#AAAAAA" />
                    <Text style={styles.rowLabel}>Restore Purchases</Text>
                    {restoring && <LoadingBrand size="small" color="#888888" />}
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Appearance</Text>
            <Text style={styles.helper}>Choose your accent color</Text>

            {/* Preset swatches — available to everyone. */}
            <View style={styles.swatchGrid}>
              {ACCENT_PRESETS.map((hex) => {
                const selected = !accentGradient && pending.toLowerCase() === hex.toLowerCase();
                return (
                  <TouchableOpacity
                    key={hex}
                    style={[styles.swatch, { backgroundColor: hex }, selected && styles.swatchSelected]}
                    onPress={() => { setPending(hex); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Accent color ${hex}`}
                  >
                    {selected && <Ionicons name="checkmark" size={16} color="#fff" />}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Pro: custom picker + gradients. Free: a locked upsell row.
                While the tier is unresolved neither is shown — `isPro` is false
                for "not Pro" and "couldn't tell" alike, and the locked row
                asserts the user doesn't have Pro. The presets above stay
                available throughout, so nothing here is ever empty. */}
            {entitlementsLoading ? null : isPro ? (
              <>
                <Text style={styles.helper}>Custom color</Text>
                <ColorPicker
                  value={pending}
                  onChange={setPending}
                  originalValue={accentColor}
                  onDragStart={() => setPickingColor(true)}
                  onDragEnd={() => setPickingColor(false)}
                />
                <Text style={styles.helper}>Gradient themes</Text>
                <View style={styles.swatchGrid}>
                  {ACCENT_GRADIENTS.map((g) => {
                    const isSel = !!accentGradient && accentGradient[0] === g[0] && accentGradient[1] === g[1];
                    return (
                      <TouchableOpacity
                        key={g.join('')}
                        onPress={() => { setAccentGradient(g); setPending(g[0]); }}
                        accessibilityRole="button"
                        accessibilityLabel={`Gradient theme ${g[0]} to ${g[1]}`}
                        style={[styles.gradSwatchWrap, isSel && styles.swatchSelected]}
                      >
                        {/* The gradient rounds itself (borderRadius on the gradient view);
                            clipping it via overflow:hidden on the touchable rendered as an octagon on iOS. */}
                        <LinearGradient colors={g} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gradSwatch}>
                          {isSel && <Ionicons name="checkmark" size={16} color="#fff" />}
                        </LinearGradient>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : (
              <TouchableOpacity
                style={styles.lockedRow}
                activeOpacity={0.75}
                disabled={entitlementsLoading}
                onPress={() => proGateHit({
                  currentUserIsHost: true,
                  title: 'Custom colors & gradients',
                  ownerMessage: 'Upgrade to Capsule Pro for a custom color picker and gradient themes.',
                  guestMessage: '',
                })}
                accessibilityRole="button"
                accessibilityLabel="Unlock custom colors and gradients with Capsule Pro"
              >
                <Ionicons name="sparkles" size={18} color={accentColor} />
                <Text style={styles.lockedRowLabel}>Custom color & gradient themes</Text>
                <ProBadge size="sm" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: pending }]}
              onPress={handleSaveColor}
              disabled={saving}
            >
              {saving
                ? <LoadingBrand size="small" color="#fff" />
                : <Text style={styles.primaryBtnText}>Save Color</Text>
              }
            </TouchableOpacity>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Community</Text>
            <Text style={styles.helper}>Join the community, share your capsules, and get the latest.</Text>
            <SettingsRow
              icon="logo-discord"
              label="Join our Discord"
              onPress={() => openLink(DISCORD_URL)}
            />
            <SettingsRow
              icon="logo-instagram"
              label="Instagram"
              onPress={() => openLink(INSTAGRAM_URL)}
            />
            <SettingsRow
              icon="logo-tiktok"
              label="TikTok"
              onPress={() => openLink(TIKTOK_URL)}
            />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Privacy</Text>
            <TouchableOpacity style={styles.row} activeOpacity={0.75} onPress={() => navigation.navigate('BlockedUsers')}>
              <Ionicons name="shield-outline" size={18} color="#AAAAAA" />
              <Text style={styles.rowLabel}>Blocked Users</Text>
              <Ionicons name="chevron-forward" size={16} color="#555555" />
            </TouchableOpacity>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Support &amp; Legal</Text>
            <SettingsRow
              icon="mail-outline"
              label="Contact Support"
              onPress={() => openLink(SUPPORT_URL, `Email us at ${SUPPORT_EMAIL}`)}
            />
            <SettingsRow
              icon="document-text-outline"
              label="Privacy Policy"
              onPress={() => openLink(PRIVACY_URL)}
            />
            <SettingsRow
              icon="reader-outline"
              label="Terms of Service"
              onPress={() => openLink(TERMS_URL)}
            />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Account</Text>
            <TouchableOpacity
              style={styles.destructiveBtn}
              onPress={() => setShowDelete(true)}
            >
              <Ionicons name="trash-outline" size={18} color="#FF3B30" />
              <Text style={styles.destructiveText}>Delete my account</Text>
            </TouchableOpacity>
            <Text style={styles.helper}>
              Permanently deletes your account and your votes. Capsules and groups you created are handed off
              to another member if one exists (or removed if you're the only one). This can't be undone.
            </Text>
          </View>

          <Text style={styles.versionFooter}>{appVersionLabel()}</Text>
        </Animated.View>
      </ScrollView>

      <DeleteAccountModal
        visible={showDelete}
        onClose={() => setShowDelete(false)}
        onDeleted={() => {
          cache.clear();
          sessionStore.markIntentionalSignOut();
          supabase.auth.signOut();
        }}
      />
    </SafeAreaView>
  );
}

function SettingsRow({
  icon, label, onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.75}>
      <Ionicons name={icon} size={18} color="#AAAAAA" />
      <Text style={styles.rowLabel}>{label}</Text>
      <Ionicons name="open-outline" size={16} color="#555555" />
    </TouchableOpacity>
  );
}

function DeleteAccountModal({
  visible, onClose, onDeleted,
}: {
  visible: boolean;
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
      setError(e?.message ?? 'Failed to delete account. Try again.');
      reportError(e, { where: 'SettingsScreen.deleteAccount' });
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? () => {} : onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={busy ? () => {} : onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle}>Delete your account?</Text>
          <Text style={styles.sheetBody}>
            This permanently deletes your profile, your votes, and all related notifications. Any capsules or
            groups you created pass to another member if one exists (or are removed if you're the only one).
            This cannot be undone.
          </Text>

          <View style={styles.optionRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.optionTitle}>Also delete my contributions</Text>
              <Text style={styles.optionSubtitle}>
                Photos and videos you uploaded to other people's capsules will be removed.
              </Text>
            </View>
            <Switch
              value={deleteContribs}
              onValueChange={setDeleteContribs}
              disabled={busy}
              trackColor={{ false: '#444', true: '#FF3B30' }}
              thumbColor="#FFFFFF"
            />
          </View>

          {!deleteContribs && (
            <Text style={styles.altNote}>
              They'll stay in those capsules but your name will be removed.
            </Text>
          )}

          {error ? <Text style={styles.sheetError}>{error}</Text> : null}

          <TouchableOpacity style={styles.destructConfirm} onPress={confirm} disabled={busy}>
            {busy ? <LoadingBrand size="small" color="#FFFFFF" /> : (
              <Text style={styles.destructConfirmText}>Delete my account</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={busy}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  backBtn: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  backText: { fontSize: 16, fontWeight: '600' },
  scroll: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 48, gap: 24 },
  title: { fontSize: 28, fontWeight: '800', color: '#FFFFFF' },
  section: { gap: 12 },
  sectionLabel: {
    fontSize: 12, fontWeight: '700',
    color: '#888888', textTransform: 'uppercase', letterSpacing: 0.7,
  },
  helper: { color: '#888888', fontSize: 13, lineHeight: 18 },
  primaryBtn: {
    borderRadius: 14, paddingVertical: 16,
    alignItems: 'center', marginTop: 6,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#1A1A1A',
    borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  rowLabel: { flex: 1, color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginVertical: 8 },
  swatch: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  swatchSelected: { borderColor: '#FFFFFF' },
  gradSwatchWrap: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent' },
  gradSwatch: { flex: 1, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  lockedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 4 },
  lockedRowLabel: { color: '#FFFFFF', fontSize: 15, flex: 1 },
  destructiveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 14, paddingVertical: 16,
    backgroundColor: '#1A1A1A',
    borderWidth: 1, borderColor: '#3A1A1A',
  },
  destructiveText: { color: '#FF3B30', fontSize: 15, fontWeight: '700' },
  versionFooter: {
    color: '#888888',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 16,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 40, gap: 14,
  },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#444', alignSelf: 'center', marginBottom: 8 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },
  sheetBody: { color: '#AAAAAA', fontSize: 14, lineHeight: 20 },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 8,
  },
  optionTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  optionSubtitle: { color: '#888888', fontSize: 12, marginTop: 2 },
  altNote: { color: '#888888', fontSize: 12, fontStyle: 'italic' },
  sheetError: { color: '#FF3B30', fontSize: 13, textAlign: 'center' },
  destructConfirm: {
    backgroundColor: '#FF3B30',
    borderRadius: 14,
    paddingVertical: 16, alignItems: 'center',
    marginTop: 6,
  },
  destructConfirmText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  cancelBtn: { paddingVertical: 12, alignItems: 'center' },
  cancelText: { color: '#888888', fontSize: 15, fontWeight: '600' },
});
