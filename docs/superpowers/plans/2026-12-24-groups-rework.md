# Groups Rework, Release 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A group becomes a folder that always has a capsule collecting, and anyone can join it by scanning a code.

**Architecture:** Each week stays its own capsule. The cycle, joining, limits and removal are Postgres functions, so each runs in one transaction and is tested against the real migration SQL. The edge functions and the app call them.

**Tech Stack:** Supabase (Postgres, RLS, edge functions), React Native + Expo, Netlify edge functions.

**Spec:** `docs/superpowers/specs/2026-12-23-groups-rework-design.md` · **Screens:** Figma file `Jl4dbSimCVnKKjfuKHb5zl` (Join sheet `5:64`, Group code `5:127`, Group page `5:167`, Early look `5:276`, Manage group `5:334`, Web page `5:21`).

## Global Constraints

- Read `CLAUDE.md`, `src/CLAUDE.md` and the matching `docs/architecture/*.md` before touching a subsystem. Their rules apply to every task.
- Every installed app version must keep working against the new server.
- Live functions and policies win over the repo's migrations when they differ. Start each `create or replace` from the live definition.
- New SQL functions: `set search_path = ''`, revoke from `public` and `anon`, then grant only what is named here.
- Normal limits stay 10 free / 50 Pro. Dorm groups: 200 people, 3,000 items a week. The dorm limits are never shown or sold in the app.
- Release 2 work (labels, "Start a capsule" without a name, hiding empty weeks) is out of scope.
- Pure logic goes in `src/lib/*.ts` with a Tier 0 test. Commit after each task.

## Review Focus

- More than 1,000 people across dorms opening at the same minute: PostgREST returns at most 1,000 rows, so everyone past that would miss the push (Task 2).
- A dorm week with over 1,000 photos: the capsule must list all of them (Task 6).
- Joining in the minute between 8:00 PM and the cron run: the person must be in both the capsule that opened and the new one (Task 1).
- A group renamed after its capsules were made: rows must still show just the dates (Task 3).
- Deleting a group or an account that has members or removals: must not fail on the new triggers (Task 1).

---

### Task 1: Database

**Files:** Create `supabase/migrations/20261224120000_groups_rework.sql`, `src/lib/groupsRework.test.ts` (boots Postgres, copying the pattern in `src/lib/capsulesUpdateColumnGrants.test.ts`). Modify `src/types/supabase.ts`.

**Produces (later tasks use these exact names):**

- `groups`: `time_zone text`, `invite_code text not null unique` (default: first 12 hex characters of a random UUID; check `^[a-z0-9-]{3,32}$`), `member_limit int`, `photo_limit int`, `owner_early_look boolean not null default false`.
- `capsules.from_schedule boolean not null default false`: made by the schedule. Not client-writable.
- `group_removed_members (group_id, user_id, removed_by, removed_at)`, primary key on the first two, cascading FKs, RLS on with no policies.
- `group_next_occurrence(p_group_id uuid, p_from timestamptz) returns timestamptz`: anchors read as wall-clock time in `time_zone`, or UTC when null. First occurrence more than one hour after `p_from`. Days past the month's end clamp to its last day. Null when the interval's anchor is missing or the group is `manual`.
- `group_is_large(p_group_id uuid) returns boolean`: `member_limit > 50` or more than 50 members.
- `run_group_cycle(p_group_id uuid) returns uuid`: `service_role` only.
- `group_join_preview(p_code text)` returns one row: `group_id, name, owner_name, member_count, is_full, opens_at, recurrence_interval, early_look, already_member, has_last, current_capsule_id`. Granted to `anon` and `authenticated`. Never says that someone was removed.
- `join_group(p_code text)` returns `status text, group_id uuid, capsule_id uuid`; status is `joined | already | full | removed | not_found`. `authenticated` only.
- `reset_group_invite_code(p_group_id uuid) returns text`, `remove_group_photo(p_media_id uuid)`, `remove_group_person(p_group_id uuid, p_user_id uuid)`: group owner only, `authenticated` only.
- `is_early_look_owner(p_capsule_id uuid) returns boolean`: `authenticated`, because policies call it.

**Rules the code must follow:**

- **Grants.** `groups` has a table-wide UPDATE grant today. Revoke it from `anon` and `authenticated`, then grant back only what current and older apps write (check every `groups` update in `src/lib/groups.ts` and its git history), plus `time_zone`.
- **Cycle.** `run_group_cycle` locks the group row. It does nothing if the group is manual, paused or not due. If a `from_schedule` capsule is still collecting (`active`, `unlock_at > now()`), it moves `next_capsule_at` to that `unlock_at` and stops. If the owner isn't Pro, it moves `next_capsule_at` to the next occurrence and stops. Otherwise it creates the capsule with `unlock_at` = next occurrence, sets `next_capsule_at` to the same moment, adds every group member and inserts the default awards (move the pool from the edge function).
- **Titles.** `<group> — <dates>`, in the group's time zone. Weekly: from the later of the start day and six days before opening, through opening day: `Jan 11 – 17`, `Jan 26 – Feb 1`, or `Jan 17` if both are the same day. Monthly: the month 15 days before opening. Yearly: the year 182 days before opening.
- **New groups.** Recreate `create_group_with_creator` with a trailing `p_time_zone text default null`, dropping the old overload and re-granting. A repeating group runs its first cycle inside the call.
- **Schedule edits.** When a signed-in client changes the interval, an anchor, the time zone or the pause, a trigger sets `next_capsule_at` to the collecting scheduled capsule's `unlock_at`, or `now()` if there is none; null for manual. A client's own `next_capsule_at` is always ignored.
- **Adding a member** (trigger on `group_members` insert): clears their removal record, and adds them to the collecting scheduled capsule. This is what puts people into a new group's first capsule, since the app inserts them after the group.
- **Removing a member** (trigger on delete): if someone else removed them, record it. Skip when the group or user is itself being deleted.
- **Joining** adds the person to the group, to every capsule in it that hasn't opened (including one due but not yet flipped), and to the most recently opened one. Skip capsules they were removed from. A pending invite becomes joined. A full older capsule is skipped; a full group returns `full`. The cap is `member_limit`, else 10/50 by the owner's plan. The same lock as the cycle.
- **Notifications.** `notify_on_invite` adds no row for `from_schedule` capsules or for rows added by `join_group`. `notify_contribution_activity` queues nothing for large groups. When adding someone to a weekly scheduled capsule, stamp the 7-day nudge as sent; for large groups stamp 7-day and 3-day. For large groups stamp the 1-day and 10-minute unlock reminders on the capsule. What is left for a dorm member: at most one nudge, one reminder an hour before, one opening.
- **Limits.** `enforce_member_limit` and `enforce_photo_limit` use the group's limit when set.
- **Early look.** The `media` SELECT policy and the `capsule-media` storage SELECT policy gain `or is_early_look_owner(...)`: the caller owns the capsule and its group has `owner_early_look`. Nobody else gains anything.
- **Removal.** `remove_group_photo` and `remove_group_person` only work in groups with `owner_early_look`. The second removes the person from the group, from the collecting capsule, and their media in it.
- **Claiming nudges.** `claim_contribution_nudge_tier` returns at most 500 rows a call, so the caller can loop.

- [ ] **Step 1: Write the failing tests**, one assertion block per case:
  - Weekly, Sunday 20:00, `America/New_York`: from `2027-01-13T17:00Z` gives `2027-01-18T01:00Z`; from `2027-03-08T01:00Z` gives `2027-03-15T00:00Z` (after the clocks change); from `2027-11-01T00:00Z` gives `2027-11-08T01:00Z`.
  - Null `time_zone` matches `computeNextOccurrence` in `src/lib/recurrence.ts`. Monthly on the 31st in February gives the 28th.
  - 30 minutes before the opening gives the following week.
  - Titles for each case in the rule above.
  - Running the cycle twice makes one capsule. A free owner makes none and is not due again until the next occurrence.
  - Creating a weekly group with the old argument list and with the new one makes one capsule; members inserted afterwards are in it.
  - Joining adds exactly the current and last-opened capsules, not an older one. Joining with a capsule past `unlock_at` but still `active`, then running the cycle, puts the person in both.
  - Person 201 gets `full` with `member_limit = 200`; person 11 gets `full` on a free owner's group. An unknown code gets `not_found`.
  - A removed person gets `removed`; after being added by hand they can join. Someone who left by themselves can rejoin.
  - Deleting a group with members and removals works. Deleting a user who was removed works.
  - Early look: the owner sees media in a locked capsule of that group. A contributor, a pending invitee, the owner of another group and a signed-out caller see none. With the switch off the owner sees none.
  - A signed-in owner's update of `member_limit`, `photo_limit`, `owner_early_look`, `invite_code` or `created_by` is refused; `name` and each schedule column still work.
  - A client writing `next_capsule_at` alone doesn't move it.
  - `remove_group_photo` by a non-owner is refused.
  - An upload in a large group queues no activity; in a small one it does.
- [ ] **Step 2: Run** `npx tsx src/lib/groupsRework.test.ts`. Expected: fails because the migration is missing.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run it again, then** `npm run test:lib`. Expected: all pass.
- [ ] **Step 5: Update `src/types/supabase.ts` by hand and commit.**

### Task 2: Edge functions

**Files:** Modify `supabase/functions/create-group-capsules/index.ts`, `unlock-capsules/index.ts`, `contribution-nudges/index.ts`. Create `supabase/functions/_shared/groupOpenText.ts` and its test `src/lib/groupOpenText.test.ts` (follow how `contributionText.ts` is tested).

**Consumes:** `run_group_cycle`, the 500-row nudge claim.

**Produces:** `openedPush(capsule: { title: string }, groupName: string | null): { title: string; body: string }`.

- [ ] **Step 1: Test `openedPush`.** `('Owen Hall — Jan 11 – 17', 'Owen Hall')` gives title `🔓 Just opened` and body `Owen Hall just opened: Jan 11 – 17. See what's inside.` With no group it returns today's copy unchanged. User text never goes in a title.
- [ ] **Step 2: Implement it.** `create-group-capsules` keeps `requireCronSecret` and the reminder pass, and calls `run_group_cycle` per due group inside its own try/catch. Delete its schedule math, awards and "new capsule" push. Its reminder body becomes `Opens soon. Add your photos before it does.`
- [ ] **Step 3: Page member reads.** In `unlock-capsules`, read members with `.range()` in pages of 1,000, ordered by `capsule_id, user_id`, until a short page. Insert notifications in chunks of 500. In `contribution-nudges`, loop each tier's claim until it returns nothing.
- [ ] **Step 4: Run** `npm run test:lib`; commit.

### Task 3: App logic

**Files:** Modify `src/lib/groups.ts`, `groupTimeline.ts`, `groupSchedule.ts`, `recurrence.ts`, `deepLinkRoute.ts`, `tierLimits.ts` and their tests. Create `src/lib/groupInvite.ts` + test, `src/lib/joinGroup.ts`.

**Consumes:** Task 1's columns and functions.

**Produces:**

- `parseDeepLink('capsule://group/<code>')` gives `{ kind: 'group', code }`. Same strictness as `join`; code matches `^[a-z0-9-]{3,32}$` after lowercasing.
- `groupInvite.ts`: `groupInviteUrl(code: string): string` (`https://getcapsuleapp.com/g/<code>`), `parseScannedCode(data: string): { kind: 'capsule'; id: string } | { kind: 'group'; code: string } | null`. The whole string must match, so `https://evil.com/?x=https://getcapsuleapp.com/g/a` is null.
- `joinGroup.ts`: `fetchGroupPreview(code): Promise<GroupPreview | null>`, `joinGroup(code): Promise<{ status: 'joined' | 'already' | 'full' | 'removed' | 'not_found' | 'failed'; groupId?: string }>`; success clears the `groups`, `capsules`, `profile` and `home-invites` caches.
- `limitsForCapsule(tier, group?: { member_limit: number | null; photo_limit: number | null } | null): TierLimits`.
- `GroupRow` gains the new columns; `createGroup` and `updateGroup` send `time_zone`.
- `nextOccurrenceInZone(interval, anchor, timeZone: string | null, from: Date): Date | null`, agreeing with Task 1's SQL cases.
- `scheduleLine(group): string` gives `Opens Sundays at 8 PM`, `Opens on the 1st at 8 PM`, `Paused`; empty for manual.
- `timelineItems` gives: the collecting capsule first, then opened ones newest first, then `{ kind: 'joinedLater', label }` when the viewer joined over a day after the group was made and older capsules exist, otherwise today's "Group made". No "Next" row for repeating groups that have a capsule collecting. When the owner has lost Pro and nothing is collecting, the owner gets a `lapsed` item.
- `capsuleName` drops everything up to the first ` — ` for `from_schedule` capsules, whatever the group is called now.

- [ ] **Step 1: Write the failing tests** for each line above, including both clock changes, and the scan cases for old capsule links.
- [ ] **Step 2: Implement; run** `npm run test:lib && npm run typecheck`; commit.

### Task 4: Joining

**Files:** Create `src/components/JoinGroupConfirm.tsx` and a component test. Modify `src/hooks/useDeepLinks.ts`, `src/lib/pendingJoinStash.ts`, `src/screens/app/QRScannerScreen.tsx`, and wherever `JoinCapsuleConfirm` is mounted.

**Consumes:** `parseDeepLink`, `parseScannedCode`, `fetchGroupPreview`, `joinGroup`.

- [ ] **Step 1: Write the failing test.** The sheet shows the name, people and opening time; joins only on tap; shows `The owner can see photos early` only when `early_look`; `full` shows `<name> is full right now.`; `removed` shows `You can't join this group.`; `already` goes straight to the group.
- [ ] **Step 2: Build the sheet from Figma `5:64`** with the existing `Sheet`. A link while signed out is stashed, then opens the sheet after sign-in. The stash is cleared on sign-out. After joining, go to `GroupDetail`.
- [ ] **Step 3: Run** `npm run test:components && npm run typecheck`; commit.

### Task 5: Group page, code, and schedule

**Files:** Modify `GroupDetailScreen.tsx`, `CreateGroupScreen.tsx`, `ManageGroupScreen.tsx`, `src/components/group/*`. Create `src/components/group/GroupCodeSheet.tsx`, `src/components/group/WeekRow.tsx`. Update their tests.

**Consumes:** Task 3's helpers, `reset_group_invite_code`.

- [ ] **Step 1: Write the failing tests.** Repeating groups show **Add photos**, which opens the camera with the collecting capsule chosen; manual groups show **Start a capsule** as today. Only the owner sees Reset code, and it asks first: `This turns off every code and poster you've shared.`
- [ ] **Step 2: Build** the group page from `5:167` (big card for the collecting capsule, `WeekRow` with up to four thumbnails for opened ones, QR button, `142 people · Opens Sundays at 8 PM`) and the code sheet from `5:127`. Load row thumbnails in one query for the visible rows, using `thumbnail_key`.
- [ ] **Step 3: Rework the schedule forms** from `5:334`: day and time, in the device's time zone for new groups and the group's own zone when editing. Remove "Stays locked" for repeating groups. New groups default to Sunday, 8 PM. Say that a change starts with the next capsule.
- [ ] **Step 4: Run the component tests and typecheck; commit.**

### Task 6: Early look, removal, and limits in the app

**Files:** Modify `CapsuleDetailScreen.tsx`, `MediaViewer.tsx`, `PreviewScreen.tsx`, `NotificationsScreen.tsx`, `InviteSheet.tsx`, `src/lib/capsuleFetch.ts`. Create `src/lib/moderateGroup.ts` + tests.

**Consumes:** `limitsForCapsule`, `remove_group_photo`, `remove_group_person`.

**Produces:** `removeGroupPhoto(media)`, `removeGroupPerson(groupId, capsuleId, userId)`: delete the files through the Storage API (`storage_key`, `alt_storage_key`, `thumbnail_key`), then call the function. If the files fail, the row stays and the user sees an error.

- [ ] **Step 1: Write the failing tests.** Early look shows photos with `Only you can see these` to the owner; a member of the same capsule sees the locked view. Remove is offered only in early look groups, and asks first. `media` in `capsuleFetch.ts` returns all 2,300 of 2,300 rows from a paged mock.
- [ ] **Step 2: Implement** from `5:276`. Page the media query by 1,000 ordered by `uploaded_at, id`, and sign URLs in chunks. Every limit check that has a capsule uses `limitsForCapsule`.
- [ ] **Step 3: Run all tests and typecheck; commit.**

### Task 7: Web page

**Files:** Create `netlify/edge-functions/group.ts`, `src/lib/groupPage.test.ts`. Modify `netlify.toml`. Move helpers shared with `join.ts` to `netlify/edge-functions/_shared/` only if `join.ts` behaves the same.

**Consumes:** `group_join_preview` as `anon`.

- [ ] **Step 1: Write the failing test.** A name with HTML in it is escaped in text, attributes and script; an unknown code is a 404; a lookup failure still shows the page with a working button; nothing opens the app without a tap.
- [ ] **Step 2: Build** from `5:21`: name, people, opening time, step 1 get the app, step 2 come back and tap Join; the early look line when it applies. Join opens `capsule://group/<code>` when the env var `GROUP_LINKS_LIVE` is `true`, otherwise `capsule://join/<current_capsule_id>`.
- [ ] **Step 3: Run the tests; commit. Do not deploy the website.** Mark does that.

### Task 8: Docs and whole-branch check

- [ ] Update `docs/architecture/groups.md`, `crons-and-notifications.md`, `database-and-rls.md`, `auth-and-navigation.md`, and the group limit note in `tierLimits.ts`. Add the SQL for setting up a dorm group, and for adding people to a dorm's group if they joined by capsule link, to `groups.md`.
- [ ] Run `npm test` and `npm run typecheck`. Expected: 0 failures, 0 errors.
- [ ] Review the whole branch against the spec and Review Focus. Fix what is real.

### Task 9: Live server

Mark approved live database changes on 2026-12-24.

- [ ] Compare the live definitions with the ones the migration replaces. Stop if they changed.
- [ ] Apply the migration through the Supabase MCP (never `supabase db push`). Read back grants, policies and functions.
- [ ] Deploy the three edge functions with the nested layout. A wrong bearer must return 401 for each.
- [ ] Confirm that the existing groups and capsules are unchanged, and watch the cron logs for five minutes.
- [ ] Delete nothing in production except rows created for this test.

### Task 10: Simulator (blocked until the camera redesign is merged into `main`)

- [ ] Merge `origin/main`, rerun all tests, build and install on the iPhone 17 simulator.
- [ ] Make one test group with demo accounts. Check each screen against Figma: join by link, group page, code, schedule, add photo, early look, remove a photo, remove a person, the refused rejoin, and an opening followed by the next capsule.
- [ ] Remove the test rows by id.
