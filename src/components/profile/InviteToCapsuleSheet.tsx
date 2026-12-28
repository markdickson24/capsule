import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import PressableScale from '../PressableScale';
import CapsuleCover from '../CapsuleCover';
import RetryPrompt from '../RetryPrompt';
import SkeletonBox from '../Skeleton';
import InlineError from './InlineError';
import { Check } from '../capsule/CapsuleIcons';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { reportError } from '../../lib/sentry';
import { haptics } from '../../lib/haptics';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { capsuleOrder, inviteSub, type CapsuleTiming } from '../../lib/publicProfile';
import { capsuleCap, GROUP_FULL_MESSAGE, TIER_LIMITS } from '../../lib/tierLimits';
import { proGateHit } from '../../lib/proGate';
import { toast } from '../../lib/toast';
import { useAfterClose } from '../capsule/SheetAfterClose';

type Invitable = CapsuleTiming & { title: string; owner_id: string; cover_key: string | null }
  // What capsuleCap needs.
  & NonNullable<Parameters<typeof capsuleCap>[0]>;

/** My active capsules this person isn't in yet. */
export default function InviteToCapsuleSheet({ visible, userId, name, onClose }: {
  visible: boolean;
  userId: string;
  /** Their first name. */
  name: string;
  onClose: () => void;
}) {
  const [capsules, setCapsules] = useState<Invitable[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sending, setSending] = useState<string[]>([]);
  const [invited, setInvited] = useState<string[]>([]);
  const [failedId, setFailedId] = useState<string | null>(null);
  const loading = visible && capsules === null && !loadFailed;
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);
  const covers = useCapsuleCovers(capsules);
  const { closeThen, flush } = useAfterClose(onClose);

  useEffect(() => {
    if (!visible) return;
    setCapsules(null);
    setInvited([]);
    setFailedId(null);
    load();
  }, [visible, userId]);

  async function load() {
    setLoadFailed(false);
    const session = sessionStore.get();
    if (!session) return;
    // Pending members are excluded too.
    const existing = await supabase.from('capsule_members').select('capsule_id').eq('user_id', userId);
    if (existing.error) return fail(existing.error);
    const excludeIds = (existing.data ?? []).map((r: any) => r.capsule_id);

    let query = supabase
      .from('capsules')
      .select('id, owner_id, title, status, cover_key, unlock_at, unlock_mode, from_schedule, group:groups!capsules_group_id_fkey(member_limit, photo_limit), owner:users!capsules_owner_id_fkey(subscription_tier)')
      .eq('owner_id', session.user.id)
      .eq('status', 'active');
    if (excludeIds.length > 0) query = query.not('id', 'in', `(${excludeIds.join(',')})`);

    const { data, error } = await query;
    if (error) return fail(error);
    setCapsules(capsuleOrder((data ?? []) as unknown as Invitable[], Date.now()));
  }

  function fail(error: unknown) {
    reportError(error, { where: 'InviteToCapsuleSheet.load' });
    setLoadFailed(true);
  }

  async function invite(capsuleId: string) {
    setSending(prev => [...prev, capsuleId]);
    setFailedId(null);
    const { error } = await supabase.from('capsule_members').insert({
      capsule_id: capsuleId,
      user_id: userId,
      role: 'contributor',
    });
    // 23505: already invited, e.g. a retry after a lost answer.
    if (!error || error.code === '23505') {
      haptics.success();
      setInvited(prev => [...prev, capsuleId]);
      // Best effort: the in-app notification comes from a DB trigger anyway.
      if (!error) supabase.functions.invoke('send-invite-push', { body: { capsuleId, inviteeId: userId } }).catch(() => {});
    } else {
      haptics.error();
      if (error.message?.includes('MEMBER_LIMIT_REACHED')) full(capsuleId);
      else setFailedId(capsuleId);
    }
    setSending(prev => prev.filter(id => id !== capsuleId));
  }

  // No retry can work. Every capsule listed here is mine.
  function full(capsuleId: string) {
    const capsule = capsules?.find(c => c.id === capsuleId);
    const limit = capsuleCap(capsule, 'membersPerCapsule');
    if (!limit || limit.fromGroup || capsule?.owner?.subscription_tier === 'pro') {
      toast.error(GROUP_FULL_MESSAGE);
      return;
    }
    // The limit sheet is its own Modal: this one has to leave first.
    closeThen(() => proGateHit({
      currentUserIsHost: true,
      guestMessage: 'This capsule is full. Its host is on the free plan.',
      title: 'This capsule is full',
      ownerMessage: `Capsule Pro raises the limit to ${TIER_LIMITS.pro.membersPerCapsule} people.`,
    }));
  }

  const now = Date.now();
  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="Invite to capsule" subtitle={`${name} gets an invite to the one you pick.`}>
      {loadFailed ? (
        <InlineError message="Couldn’t load your capsules." onRetry={() => { resetTimeout(); load(); }} />
      ) : capsules === null ? (
        timedOut ? (
          <RetryPrompt compact onRetry={() => { resetTimeout(); load(); }} />
        ) : (
          <View style={styles.list}>
            {[0, 1, 2].map(i => <SkeletonBox key={i} height={72} borderRadius={14} />)}
          </View>
        )
      ) : capsules.length === 0 ? (
        <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>You have no locked capsules to invite them to.</Text>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
          {capsules.map(c => (
            <View key={c.id} style={styles.row}>
              <CapsuleCover capsuleId={c.id} cover={covers[c.id]} style={styles.picture} />
              <View style={styles.text}>
                <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>{c.title}</Text>
                <Text style={styles.sub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{inviteSub(c, now)}</Text>
              </View>
              {invited.includes(c.id) ? (
                <View style={styles.done}>
                  <Check size={18} color="#30D158" />
                  <Text style={styles.doneText} maxFontSizeMultiplier={1.3}>Invited</Text>
                </View>
              ) : (
                <PressableScale
                  style={styles.button}
                  onPress={() => invite(c.id)}
                  disabled={sending.includes(c.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Invite to ${c.title}`}
                >
                  <Text style={styles.buttonText} maxFontSizeMultiplier={1.3}>{sending.includes(c.id) ? '…' : 'Invite'}</Text>
                </PressableScale>
              )}
            </View>
          ))}
        </ScrollView>
      )}
      {/* Outside the scroll area, so it is seen wherever the list is. */}
      {failedId && <InlineError message="Couldn’t send the invite." onRetry={() => invite(failedId)} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 72 },
  picture: { width: 56, height: 56, borderRadius: 14 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  button: {
    height: 44, minWidth: 72, paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  buttonText: { fontSize: 14, fontWeight: '700', color: '#0A0A0A' },
  done: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  doneText: { fontSize: 14, fontWeight: '600', color: '#30D158' },
  empty: { fontSize: 14, fontWeight: '500', color: '#888888' },
});
