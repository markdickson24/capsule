import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, RefreshControl } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import { useTheme } from '../../context/ThemeContext';
import { AppStackParamList } from '../../types/navigation';
import { SkeletonProfileCard } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import IdentityRow from '../../components/profile/IdentityRow';
import ProfileActions from '../../components/profile/ProfileActions';
import SealedCard from '../../components/profile/SealedCard';
import TimelineSectionView from '../../components/profile/TimelineSectionView';
import { capsuleMorph, type MorphOrigin } from '../../components/CapsuleMorph';
import { useProfileHeader, useProfileTimeline, useBlockedIds } from '../../hooks/useProfileTimeline';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useEntitlements } from '../../hooks/useEntitlements';
import { buildSections, visibleFriends } from '../../lib/profileTimeline';

export function Avatar({ url, name, size, accent }: { url: string | null; name: string; size: number; accent?: string }) {
  const { accentColor } = useTheme();
  const bg = accent ?? accentColor;
  if (url) {
    const src = transformAvatarUrl(url, size);
    return (
      <Image
        source={src}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#1A1A1A' }}
        transition={200}
      />
    );
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontSize: size * 0.38, fontWeight: '700' }}>
        {(name[0] ?? '?').toUpperCase()}
      </Text>
    </View>
  );
}

export default function ProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { accentColor } = useTheme();
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const header = useProfileHeader();
  const timeline = useProfileTimeline();
  const blocked = useBlockedIds();
  const [refreshing, setRefreshing] = useState(false);

  const snapshot = timeline.snapshot;
  const sections = useMemo(
    () => (snapshot ? buildSections(snapshot.opened, snapshot.media, blocked, Date.now(), timeline.covers) : []),
    [snapshot, blocked, timeline.covers],
  );

  const loading = (!header.data && !header.failed) || (!snapshot && !timeline.failed);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);

  // Blocking someone can empty every loaded section, leaving nothing to scroll.
  const { hasMore, moreFailed, loadMore } = timeline;
  useEffect(() => {
    if (sections.length === 0 && hasMore && !moreFailed) loadMore();
  }, [sections.length, hasMore, moreFailed, loadMore]);

  function retryAll() {
    resetTimeout();
    header.retry();
    timeline.retry();
  }

  if (header.failed || (loading && timedOut)) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <RetryPrompt
          message={header.failed ? "Couldn't load your profile" : undefined}
          onRetry={retryAll}
        />
      </SafeAreaView>
    );
  }
  if (loading || !header.data) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <SkeletonProfileCard />
      </SafeAreaView>
    );
  }

  const { profile, friends } = header.data;
  const showTimeline = profile.show_memories_timeline;
  const openCapsule = (capsuleId: string, origin: MorphOrigin) =>
    capsuleMorph.open(capsuleId, origin, fromCard => navigation.navigate('CapsuleDetail', { capsuleId, fromCard }));

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([header.refresh(), timeline.refresh()]);
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <FlatList
        data={showTimeline ? sections : []}
        keyExtractor={s => s.id}
        renderItem={({ item }) => <TimelineSectionView section={item} onPress={openCapsule} />}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        onEndReached={showTimeline ? loadMore : undefined}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentColor} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <IdentityRow
              avatar={<Avatar url={profile.avatar_url} name={profile.display_name} size={64} />}
              name={profile.display_name}
              bio={profile.bio}
              pro={!entitlementsLoading && isPro}
              onSettings={() => navigation.navigate('Settings')}
            />
            <ProfileActions
              friends={visibleFriends(friends, blocked)}
              onEdit={() => navigation.navigate('EditProfile')}
              onFriends={() => navigation.navigate('Friends')}
            />
            {profile.show_sealed_countdown && snapshot?.sealed ? (
              <SealedCard
                choice={snapshot.sealed}
                count={snapshot.sealedCount}
                cover={timeline.covers[snapshot.sealed.coverKey ?? '']}
                onPress={openCapsule}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showTimeline && snapshot && !hasMore
            ? <Text style={styles.empty}>Your opened capsules will show up here.</Text>
            : null
        }
        ListFooterComponent={
          !snapshot && timeline.failed ? (
            <RetryPrompt compact message="Couldn't load your capsules" onRetry={retryAll} />
          ) : showTimeline && moreFailed ? (
            <RetryPrompt compact message="Couldn't load more" onRetry={loadMore} />
          ) : showTimeline && timeline.loadingMore ? (
            <ActivityIndicator color={accentColor} />
          ) : null
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  content: { paddingTop: 8, paddingHorizontal: 20, paddingBottom: 120, gap: 20 },
  header: { gap: 20 },
  empty: { fontSize: 14, color: '#888888', textAlign: 'center', paddingVertical: 24 },
});
