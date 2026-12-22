# Profile Redesign Implementation Plan

**Goal:** Ship the four "Memories" screens from the spec.
**Spec:** `docs/superpowers/specs/2026-12-21-profile-redesign-design.md`
**Architecture:** the orchestrator lands shared pieces first; three agents then work in parallel on disjoint files; the orchestrator reviews, applies the SQL, checks each screen in the simulator, updates docs and commits.

## Global constraints
- Design colours/sizes per spec "Shared". Accent from `useTheme()`, text on accent `onAccentColor`. System font.
- Follow `CLAUDE.md` and `src/CLAUDE.md`. No `Alert.alert`, no `KeyboardAvoidingView`, no Supabase render API.
- iPhone 17 Pro and port 8081 belong to another session. Agents do not touch any simulator, server, production database or git index.

## Foundation (orchestrator)
- `src/components/OutlineIcons.tsx`: `ChevronLeftIcon … CameraIcon`, props `{ size?, color?, strokeWidth? }`
- `src/components/ScreenHeader.tsx`: `<ScreenHeader title onBack right? />`
- `src/components/ListCard.tsx`: `<ListCard label>`, `<ListRow icon label onPress destructive? disabled? right? />`
- Route `EditProfile: undefined`; migration `20261221120000_profile_redesign.sql`; generated types.

## Task 1: Friends + migration test
Files: `src/lib/friends.ts`, `src/lib/friendsList.ts` + test, `src/lib/friendSharedCapsules.test.ts`, `src/screens/app/FriendsScreen.tsx`
- `listFriends` / `listIncomingRequests` throw on a query error; new `sharedCapsules(): Promise<Record<friendId, { count: number; thumbnailKey: string | null }>>`.

## Task 2: Profile
Files: `src/lib/profileTimeline.ts` + test, `src/hooks/useProfileTimeline.ts`, `src/components/profile/*`, `src/screens/app/ProfileScreen.tsx`, `src/components/Skeleton.tsx` (profile card only)
- Removes sign out and `EditProfileModal`; keeps exporting `Avatar`.

## Task 3: Edit profile + Settings
Files: `src/screens/app/EditProfileScreen.tsx`, `src/lib/uploadAvatar.ts`, `src/screens/app/SettingsScreen.tsx`, `src/screens/app/__tests__/*signOut*`

## Review focus
1. A failed query must not read as "empty" (no friends, no memories).
2. Proximity placeholder dates never reach a label.
3. A capsule with only videos lacking thumbnails, or only blocked uploaders, leaves no empty gap.
4. Same month in different years gets separate headings.
5. Switching accounts never shows the previous user's timeline.
