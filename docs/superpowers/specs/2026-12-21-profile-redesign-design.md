# Profile redesign ("Memories")

**Source:** Figma `DGGOeDNB57FYCVdkS1Fen9`, page "Profile redesign": `6:8` Profile, `6:107` Edit profile, `6:159` Settings, `6:289` Friends (390×844).
**Goal:** the profile becomes your photo timeline, with friends and settings one tap away.
**Non-goals:** no change to what other people see (`PublicProfileScreen`), tab bar, media RLS, or the paywall.

## Approaches
- Four screens split by layer: shared pieces and pure logic first, then one agent per screen. Stacked on `feat/home-redesign`. **Chosen.**
- Same, from `main`. Rejected: duplicates Home's countdown and avatar pieces.
- Restyle only, without the timeline or friend counts. Rejected: drops the point of the design.

## Decided by Mark
- All four screens are in scope. The branch builds on Home, which merges first.
- "Show on your profile" affects only your own profile. Both default on.
- Friend rows count **opened capsules you share**: "9 capsules together", not "memories".
- The capsule/unlocked counts and member-since are dropped.
- Upgrade, Restore Purchases, custom colours and gradients, all 10 accent presets, the version footer, declining requests and finding new people all stay.
- The timeline includes capsules you archived.
- Two new columns and one read-only function on the live database. SQL below.

## Shared
Tokens stay the app's: secondary text `#888888` (Figma `#9A9A9A`), destructive `#FF3B30`, accent from `useTheme()`, system font. Everything else follows Figma. Nav bar: 52 high, 44pt back chevron, 17/600 centred title. US spelling ("Accent color").

## Profile
- Identity row (64 avatar, name 22/700, Pro badge, bio, gear), then "Edit profile" and "N friends" buttons, sealed card, timeline.
- **Sealed card:** soonest dated locked capsule, count from `capsule_media_count`, worded "N memories sealed" because it includes videos. Tap opens the capsule. If only proximity capsules are locked: "Opens when you're all together", never their placeholder date. Hidden when nothing is sealed.
- **Timeline:** one section per opened capsule, newest `unlocked_at` first. The month heads its first section; add the year when it isn't this year. Later capsules in the same month show only their title and count. Tap opens the capsule. Capsules you archived are included. Loads 10 capsules at a time.
- **Mosaic:** up to 3 newest visible items. 3 items alternate between the large-left and three-across layouts; 2 sit side by side; 1 is full width; 0 skips the section. Blocked uploaders are filtered. Uses `thumbnail_key`; older photos without one use the original (576 of 688 today); videos without one are skipped.
- **Empty timeline:** "Your opened capsules will show up here."

## Edit profile
A stack screen replaces the sheet. Existing upload, validation and error behaviour stays. Switches save with Save. No `KeyboardAvoidingView`. Leaving with unsaved changes asks first.

## Settings
Grouped cards in Figma's order. Free users see Upgrade and Restore rows; Pro users see Manage subscription; the section is hidden while entitlements load. Tapping a preset applies it at once; custom colours and gradients keep their picker below the swatches. Account holds Sign out (moved from Profile, with its confirmation) and Delete my account (existing sheet).

## Friends
Search filters your friends. The add icon opens the existing people search. Request cards get Accept plus a ✕ to decline. Rows sort by shared capsules, then name. No shared capsules: "No capsules together yet" and no photo. Blocked people are hidden from friends and requests. A failed load shows Retry instead of "No friends yet".

## Must keep working
- Sign out order: `clearPushToken` → `markIntentionalSignOut` → `signOut`. Its test moves to Settings.
- Account deletion order, `Avatar` export, `profile` cache invalidation, iCloud picker errors, pull to refresh, loading timeout/retry.

## SQL
```sql
alter table public.users
  add column if not exists show_sealed_countdown boolean not null default true,
  add column if not exists show_memories_timeline boolean not null default true;
grant select (show_sealed_countdown, show_memories_timeline) on public.users to authenticated;
grant update (show_sealed_countdown, show_memories_timeline) on public.users to authenticated;

-- SECURITY INVOKER: existing RLS decides what is visible.
create or replace function public.friend_shared_capsules()
returns table (friend_id uuid, shared_count integer, thumbnail_key text)
language sql stable security invoker set search_path = public as $$
  with me as (select auth.uid() as id),
  friends as (
    select case when f.requester_id = me.id then f.addressee_id else f.requester_id end as id
    from friendships f, me
    where f.status = 'accepted' and me.id in (f.requester_id, f.addressee_id)
  ),
  mine as (
    select c.id from capsule_members cm
    join capsules c on c.id = cm.capsule_id
    where cm.user_id = (select id from me) and cm.joined_at is not null and c.status = 'unlocked'
  ),
  shared as (
    select cm.user_id as friend_id, cm.capsule_id
    from capsule_members cm
    where cm.user_id in (select id from friends)
      and cm.capsule_id in (select id from mine)
      and cm.joined_at is not null
  )
  select s.friend_id, count(distinct s.capsule_id)::int,
    (select m.thumbnail_key from media m
     where m.capsule_id in (select s2.capsule_id from shared s2 where s2.friend_id = s.friend_id)
       and m.thumbnail_key is not null
       and not exists (select 1 from blocked_users b
                       where b.blocker_id = (select id from me) and b.blocked_id = m.uploader_id)
     order by m.uploaded_at desc limit 1)
  from shared s group by s.friend_id;
$$;
revoke all on function public.friend_shared_capsules() from public, anon;
grant execute on function public.friend_shared_capsules() to authenticated;
```
Additive, so installed builds are unaffected. A local-Postgres test covers pending invites, locked capsules, blocked uploaders and strangers before it is applied.

## Verification
Pure logic gets Tier 0 tests. Each screen is compared with Figma on the iPhone 17 simulator, plus the empty states. Full tests and typecheck must pass. Docs updated: `ui-and-theme`, `social`, `database-and-rls`, `monetization`, `project-structure`.
