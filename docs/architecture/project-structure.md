# Project structure

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## Project structure

**Capsule** is a time-locked photo-sharing app. Users create albums that stay locked until a set date, then unlock for all invited members simultaneously.

### Stack
- **React Native + Expo ~54** (single codebase for iOS, Android, web)
- **Supabase** — auth, PostgreSQL, storage, RLS, realtime
- **React Navigation v7** — native stack + custom bottom tabs
- **expo-image** — cached image loading with native disk/memory cache
- **expo-haptics** — tactile feedback on calendar and UI interactions
- **expo-location** — foreground GPS for proximity check-in (native only)
- **expo-share-intent** — iOS Share Extension + Android intent filter for receiving photos/videos from other apps
- **TypeScript** ~5.9

### Project Structure

```
modules/
  expo-dual-camera/        # Simultaneous front+back capture (see "Dual Camera" section)
  expo-video-stitcher/     # Concatenates video segments into one MP4 (iOS: AVMutableComposition;
                           # Android: MediaExtractor+MediaMuxer). Used by CameraScreen's
                           # mid-recording flip feature. Also exports trimVideo(uri, maxSeconds) —
                           # first-N-seconds trim (iOS AVAssetExportSession timeRange; Android
                           # MediaExtractor+MediaMuxer to the cutoff), used by the Preview video-length
                           # gate. probeVideo(uri) + compressVideo(uri, maxDimension, videoBitrate)
                           # (iOS only: AVAssetReader→AVAssetWriter H.264 re-encode, HDR tone-mapped)
                           # back the uploadQueue's pre-upload video re-encode; both return null
                           # where unavailable. JS entry: modules/expo-video-stitcher/index.ts
  expo-story-share/        # iOS: hands an image to Instagram/Snapchat stories or Messages
  expo-live-activity/      # ActivityKit bridge (index.ts) and the widgets' App Group writer
                           # (widgetStore.ts); ios/ holds the two Swift files shared with the extension
targets/
  liveactivity/            # iOS widget extension: Live Activity + home/lock screen widgets
                           # (see live-activity.md)
plugins/                   # Local Expo config plugins (ios/ is generated): withSplashRootView
src/
  components/
    brand/                  # Logo.tsx (mark, wordmark, icon tile), ScriptTitle, OpeningAnimation, useOpeningHeld
    CapsuleMorph.tsx        # A capsule card grows into the capsule screen, and back
    relive/                  # Relive it: RelivePlayer (modal and paging), ReliveSlide, ReliveTitlePage, ReliveEndPage
    capsule/                 # The capsule screen's parts: CapsuleHero + HeroImage (full-bleed top), CapsuleStats,
                             # CapsuleActions, CapsuleGrid, CapsuleCountdown, CheckInCard, MediaViewer, MediaGallery,
                             # Sheet and the sheets built on it (menu, people, invite, awards), ShareMenu
    share/                   # Share to story: ShareStoryModal, StoryCard (cards and stickers), StoryPhotoPicker, ShareStoryIcons
    create/                  # The create flow's parts: CreateTopBar, CreateButton, StepTransition, MomentStep, DetailsStep,
                             # PreviewCard, PeopleStep, SealedView, and its sheets (date, upload date, options, group
                             # picker). Edit capsule uses the date and options sheets too
    edit/                    # Edit capsule's parts: EditCard
    group/                   # The group page's parts: GroupHeader, GroupTopBar, TimelineRow, TimelineCards,
                             # GroupCapsuleCard, WeekRow, GroupCodeSheet, GroupMenuSheet, GroupPeopleSheet, ConfirmButtons
                             # The group forms' parts: FormTopBar, GroupCard, RepeatTabs, ScheduleSection,
                             # NextSteps, ScheduleSheet, DayChoices, WhoStep, recurrenceGate
    camera/                  # The camera's controls: GlassButton, ZoomStops, RecordShutter, LockTrack, CameraIcons
    preview/                 # The Preview screen's parts: DestinationPill (also on the camera), CaptionPill, and its sheets
                             # (capsule picker, discard, video too long)
    entry/                   # Welcome, Log in, Sign up and Reset password: EntrySheet, EntryBackdrop, EntryField,
                             # AppleButton, and entryPhoto (the one swappable picture)
    onboarding/              # Onboarding's steps, backdrop and date sheet; the screen keeps the state and saving
    Enter.tsx               # Settle-in entrance; Late = delayed placeholders
    ColorPicker.tsx          # HSV picker (SV panel + hue slider + hex input), controlled, reusable
    ConfirmModal.tsx         # Cross-platform confirmation dialog — use instead of Alert.alert
    CapsuleCover.tsx         # A capsule's picture: its cover, else its gradient
    join/JoinCard.tsx        # What you're about to join, and its buttons; shared by the QR scanner and JoinCapsuleConfirm
    JoinCapsuleConfirm.tsx   # Global confirm sheet for capsule://join deep links (module-level pub/sub + host,
                             # same idiom as toast/limitSheet; mounted in App.tsx). The deep link NEVER writes
                             # membership on its own — see "Deep links"
    JoinGroupConfirm.tsx     # The group join sheet's store and body; shown inside JoinCapsuleConfirm's sheet
    RetryPrompt.tsx          # Inline "taking longer than expected" + Retry button, shown after useLoadingTimeout fires
    alerts/                  # Alerts tab: AlertRow (with its capsule/person pictures), NeedsAnswerCard
    PeopleIcons.tsx          # Outline icons for Alerts and profiles
    Skeleton.tsx             # Shimmer skeleton loaders (SkeletonBox, SkeletonCard, SkeletonProfileCard, etc.)
  context/
    ThemeContext.tsx         # accentColor per-user, loads from Supabase on auth
  hooks/
    useAuth.ts              # Session listener, returns { session, loading, sessionKnown }
    useCapsuleAwards.ts     # A capsule's awards: data, realtime and every write
    useDestinations.ts      # Capsules a shot can go to, with counts (camera and Preview)
    useGroupPeople.ts       # A group's members with search, add and remove
    useWeekPhotos.ts        # Counts and thumbnails for the group page's week rows
    useKeyboardHeight.ts    # How much of the screen the keyboard covers
    usePeopleSearch.ts      # Debounced search of everyone by name (no self, no demo accounts)
    useCapsuleCovers.ts     # Covers for any list of capsules, by capsule id (use this in new code)
    useCachedFetch.ts       # Cache-aware data fetching hook — show cached, refresh in background
    useLoadingTimeout.ts    # { timedOut, reset } after Nms of loading — powers the retry-button pattern
    useDeepLinks.ts         # Handles every capsule:// link (join, reset-password, capsule, create)
    useLiveActivities.ts    # Keeps lock screen Live Activities in step with open capsules
    useWidgetSync.ts        # Writes the widgets' snapshot and covers
    useAlertPushes(.native).ts  # Refreshes Alerts and its badge when a push arrives or is tapped
    usePushNotifications.native.ts  # Token registration + tap routing (iOS/Android only)
    usePushNotifications.web.ts     # No-op stub for web
    usePushNotifications.ts         # TS fallback stub
    useShareIntent.native.ts        # Consumes expo-share-intent, routes to Preview or stash
    useShareIntent.web.ts           # No-op stub for web
    useShareIntent.ts               # TS fallback stub
    useRevenueCat.ts         # App-level RevenueCat lifecycle (configure once, logIn/logOut on session). See "Monetization"
    useEntitlements.ts       # Reactive { isPro } from RevenueCat OR users.subscription_tier — UI-only, not the real gate. See "Monetization"
  lib/
    animations.ts           # Reusable animation hooks (useFadeIn, useSlideUp, useListItemEntrance)
    motion.ts               # Springs, press/entrance hooks, Reduce Motion (Home, capsule screen, tab bar)
    brandPaths.ts           # Logo, wordmark and opening-animation path data (from Figma)
    scriptLetters.ts        # The logo's handwriting, letter by letter, for screen titles
    openingState.ts         # When the cold-start animation is up, and when it may leave
    openingFrames.ts        # Its timing tables and the C cut into pieces
    editCapsule.ts          # Pure: Edit capsule's form, dirty check, summary and quick dates
    groupSchedule.ts        # Pure: the group forms' sentence, labels, "what happens next" and save patch
    groupTimeline.ts        # Pure: the group page's timeline, names and meta line
    groupWeek.ts            # Pure: wording and picks for the group page's big card and week rows
    groups.ts               # Group reads and writes
    recurrence.ts           # Pure: schedule dates, UTC and wall clock in a zone
    groupInvite.ts          # Pure: group links and parsing scanned codes
    groupJoinCopy.ts, joinGroup.ts  # The group join sheet's words; its preview and join calls
    pendingJoinStash.ts     # The join link tapped while signed out
    earlyLook.ts            # Pure: who may look into a group's week, and the words
    moderateGroup.ts        # Early look removal: files first, then the RPC
    capsuleFetch.ts         # The capsule screen's queries, started early when a card is tapped
    capsuleCover.ts         # Pick, upload, remove and sign the owner's cover photo
    sharedCovers.ts         # Copies covers into the App Group for widgets and Live Activity
    widgetSnapshot.ts       # Pure: which capsules the widgets get, and snapshot.json's shape
    liveActivityPlan.ts     # Pure: which capsules get a Live Activity and what it shows
    coverChoice.ts          # Pure: which picture a capsule shows (owner's cover, newest photo, none)
    capsuleHero.ts, capsuleScreen.ts, capsuleMosaic.ts, capsulePeople.ts, awardsPhase.ts, morphMath.ts
                            # Pure layout, wording and state decisions for the capsule screen
    relive.ts, reliveStore.ts # Relive it: order, wording and paging (pure); progress on the device
    takenAt.ts              # Pure: capture time from EXIF, and which dates to refuse
    storyShare.ts           # Pure: share-to-story wait, wording, photo choice, reminder and award
    storyDestinations.ts    # Sends the story image: Snapchat, Instagram, Messages, Save, share sheet
    cache.ts                # In-memory cache with TTL, invalidation, and pub/sub listeners
    avatarUrl.ts             # transformAvatarUrl() — pass-through (render API disabled, see Image Transforms)
    thumbSize.ts             # GRID_THUMB_PX + thumbResize() — sizing for upload-time grid thumbnails (see Image Transforms)
    videoCompression.ts      # videoCompressionPlan() + bitrate sizing for the pre-upload video re-encode (50 MB Storage limit)
    supabase.ts             # Supabase client + on-web accessToken override (see Web Auth Gotchas)
    sessionStore.ts         # Synchronous session cache (web seeds from localStorage at module load); also the
                             # per-user onboarded-flag + session-expired AsyncStorage flags
    shareIntentStash.ts     # In-memory stash for media shared while signed out — drained after login
    ShareIntentProvider.{native,web,tsx}  # Platform-split provider wrapper (real on native, passthrough on web)
    uuid.ts                 # randomUUID() — expo-crypto CSPRNG (never Math.random, see Utilities)
    googleAuth.ts           # signInWithGoogle() via expo-auth-session (PKCE code exchange)
    deepLinkRoute.ts        # parseDeepLink() — pure capsule:// router; strips the URL fragment
                            # before parsing so a token can't reach a route. Do NOT use the
                            # global URL class here (RN polyfill is http-only) — see "Deep links"
    unlockPoll.ts           # When Home refetches around an unlock
    homeTypes.ts, homeCapsules.ts  # Home screen shapes + pure rules (phases, order, labels, palettes)
    alertsList.ts, notificationGrouping.ts  # Alerts rules (day sections, copy, per-capsule collapsing)
    profileTimeline.ts, profileForm.ts, friendsList.ts  # Profile, Edit profile and Friends pure rules
    peopleSearch.ts         # People search queries and ranking
    publicProfile.ts        # Other people's profiles: shared-capsule order and wording
    joinPreview.ts          # Join card: capsule_join_preview row parsing, wording, card measurements
    joinCapsule.ts          # Preview fetch, the join write and the join-cover call
    previewDestination.ts   # Preview screen: destination wording and picker order
    cameraControls.ts       # Pure: zoom stops, a shot's destination, pill wording, recording limit
    pickMedia.ts            # Library picker → PendingMedia[] (camera and capsule screen)
    uploadAvatar.ts         # Avatar resize + upload to the avatars bucket
    navigationRef.ts        # Imperative nav ref for use outside components
    purchases.native.ts     # RevenueCat SDK wrapper (native only). See "Monetization"
    purchases.web.ts        # No-op stub for web — signatures mirror purchases.native.ts
    purchases.ts             # TS-resolution fallback (re-exports the web stub), same split as usePushNotifications
  components/profile/       # Profile parts; CircleButton, PersonAvatar, InlineError, CapsuleCoverCard,
                            # InviteToCapsuleSheet and PublicProfileMenu serve other people's profiles
                            # and Blocked users
  navigation/
    AppNavigator.tsx        # Onboarding gate + Tabs + stack screens, CustomTabBar
    TabScene.tsx            # Settles a tab into place when selected
    AuthNavigator.tsx       # Welcome, with Login and SignUp as sheets over it
  screens/
    auth/  WelcomeScreen, LoginScreen, SignUpScreen
    app/   HomeScreen, CreateScreen, CapsuleDetailScreen, CameraScreen,
           PreviewScreen, NotificationsScreen, ProfileScreen, PublicProfileScreen,
           ResetPasswordScreen, EditCapsuleScreen, ManageMembersScreen, SettingsScreen,
           EditProfileScreen, OnboardingScreen
  types/
    navigation.ts           # AuthStackParamList, AppTabParamList, AppStackParamList (includes Onboarding)
    database.ts             # Capsule, User, etc. row types — keep in sync with the DB
supabase/
  functions/
    unlock-capsules/         # Edge function: marks active capsules with unlock_at <= now() as unlocked
                             # and pushes notifications. Auth: Bearer CRON_SECRET. Triggered every minute
                             # by a pg_cron job that reads the secret from Supabase Vault.
    join-cover/              # Edge function: signs a capsule's cover for a signed-in invite
                             # holder. Decisions in _shared/joinCover.ts.
    send-invite-push/        # Edge function: sends the "you were invited" push. Reads the invitee's
                             # push_token with the service role so clients never need read access to it.
    send-superlative-pushes/ # Edge function: reads unpushed superlative_* notifications and sends Expo
                             # pushes (suggested / closing_soon / won). Called every minute by the same
                             # cron that runs close_superlative_windows. Shares CRON_SECRET with
                             # unlock-capsules.
    dispatch-capsule-start/  # Edge function: atomically claims active capsules whose contribution_start_at
                             # has arrived (contribution_start_notified_at still null), inserts a
                             # capsule_started notification per joined member, and pushes inline. Auth:
                             # Bearer CRON_SECRET. Per-minute EXISTS-gated cron. See "Capsule Start Date".
    revenuecat-webhook/      # Edge function: mirrors the Capsule Pro entitlement into users.subscription_tier.
                             # Auth: shared-secret Authorization header (REVENUECAT_WEBHOOK_SECRET), not CRON_SECRET
                             # — RevenueCat calls this directly, not via pg_cron. See "Monetization".
    create-group-capsules/   # Edge function: group reminders, then run_group_cycle per due group
    _shared/                 # cronAuth.ts, cronRun.ts (time budget, answer first), expoPush.ts (the one Expo sender),
                             # contributionText.ts, joinCover.ts, paging.ts (chunked and paged reads),
                             # groupOpenText.ts (the opening push for group capsules)
  migrations/                # Timestamped SQL migrations applied to the remote DB. supabase-schema.sql
                             # is the original schema and has drifted — the migrations are the source of truth.
netlify/
  edge-functions/            # join.ts (/join/*, invite page and share card; rendering in
                             # _shared/joinPage.ts), group.ts (/g/*, the group poster page; rendering in
                             # _shared/groupPage.ts)
```
