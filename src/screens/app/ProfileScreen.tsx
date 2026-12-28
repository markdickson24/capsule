import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl } from 'react-native';
import TabSafeArea from '../../components/TabSafeArea';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { AppStackParamList } from '../../types/navigation';
import { SkeletonProfileCard } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import LoadingBrand from '../../components/LoadingBrand';
import PersonAvatar from '../../components/profile/PersonAvatar';
import IdentityRow from '../../components/profile/IdentityRow';
import ProfileActions from '../../components/profile/ProfileActions';
import SealedCard from '../../components/profile/SealedCard';
import TimelineSectionView from '../../components/profile/TimelineSectionView';
import { capsuleMorph, type MorphOrigin } from '../../components/CapsuleMorph';
import { useProfileHeader, useProfileTimeline, useBlockedIds } from '../../hooks/useProfileTimeline';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useEntitlements } from '../../hooks/useEntitlements';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { buildSections, visibleFriends } from '../../lib/profileTimeline';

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
      <TabSafeArea style={styles.container}>
        <RetryPrompt
          message={header.failed ? "Couldn't load your profile" : undefined}
          onRetry={retryAll}
        />
      </TabSafeArea>
    );
  }
  if (loading || !header.data) {
    return (
      <TabSafeArea style={styles.container}>
        <SkeletonProfileCard />
      </TabSafeArea>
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
    <TabSafeArea style={styles.container}>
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
              avatar={<PersonAvatar id={profile.id} name={profile.display_name} url={profile.avatar_url} size={64} />}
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
            ? <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>Your opened capsules will show up here.</Text>
            : null
        }
        ListFooterComponent={
          !snapshot && timeline.failed ? (
            <RetryPrompt compact message="Couldn't load your capsules" onRetry={retryAll} />
          ) : showTimeline && moreFailed ? (
            <RetryPrompt compact message="Couldn't load more" onRetry={loadMore} />
          ) : showTimeline && timeline.loadingMore ? (
            <LoadingBrand size="small" color={accentColor} />
          ) : null
        }
      />
    </TabSafeArea>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  content: { paddingTop: 8, paddingHorizontal: 20, paddingBottom: 120, gap: 20 },
  header: { gap: 20 },
  empty: { fontSize: 14, color: '#888888', textAlign: 'center', paddingVertical: 24 },
});
