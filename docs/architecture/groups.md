# Groups

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## Groups

Named member sets with an optional schedule that starts a capsule by itself. A repeating group always has one capsule collecting photos; it opens on the group's day and time, and the next one starts.

Server side: `20261224120000_groups_rework.sql`. Tier 0: `src/lib/groupsRework.test.ts`.

### Schema

- `groups`: id, name, `created_by` → `users(id)` **on delete cascade**, `recurrence_interval` (`weekly`/`monthly`/`yearly`/`manual`), `unlock_duration_hours`, `next_capsule_at`, `last_capsule_at`, `created_at`, `anchor_weekday`/`anchor_day_of_month`/`anchor_month`/`anchor_day`/`anchor_hour`/`anchor_minute`, `recurrence_paused_at`, `reminder_lead_hours`, `next_reminder_sent_at`, and:
  - `time_zone`: the zone the anchors are wall clock in. Null = UTC (groups made before zones); the forms show such a schedule in the device's zone but preview its openings in UTC, as the server fires them, until it is changed.
  - `invite_code`: unique, `^[a-z0-9-]{3,32}$`, 12 random hex characters by default.
  - `member_limit`, `photo_limit`: raised limits for a dorm group; null follows the capsule owner's tier.
  - `owner_early_look`: the group's creator may see and take down photos before they open.
- `group_members`: `group_id`, `user_id`, `joined_at`, unique on the pair.
- `group_removed_members`: `group_id` + `user_id`, `removed_by`, `removed_at`. No client access.
- `capsules.group_id`: set on any capsule made in a group, by hand or by the schedule. `capsules.from_schedule` marks the schedule's own.

Clients can UPDATE only the schedule, name and reminder columns of `groups`. `invite_code`, the limits and `owner_early_look` are changed by RPC or SQL.

**Group creation goes through `create_group_with_creator(...)`**, which inserts the group and the creator's membership in one transaction (two client requests could leave a group nobody can see, since the SELECT policy is membership-gated) and then runs the cycle, so a repeating group has its first capsule at once. `p_next_capsule_at` is still accepted for installed apps and ignored; `p_time_zone` is optional. A repeating group needs Pro (`GROUP_RECURRENCE_PRO`).

**RLS:** `get_my_group_ids()` (SECURITY DEFINER) avoids recursion on the `group_members` SELECT policy. **`group_members` INSERT is creator-only** through `is_group_creator(p_group_id)`; adding yourself goes through `join_group` with the code. A self-insert arm would let anyone holding a group's id (it is readable on every group capsule) join it and every capsule after. DELETE allows creator or self. `is_group_creator` and `check_cron_secret` were made in the dashboard and are captured in `20260710020000_capture_group_helpers.sql`; check `pg_get_functiondef` before trusting a groups migration.

### The cycle

`run_group_cycle(p_group_id)` (`service_role` only) is the whole cycle in one transaction, under a `for no key update` lock on the group. The `create-group-capsules` cron calls it for every due group (see crons-and-notifications).

1. Does nothing for a manual, paused or not-yet-due group.
2. If a scheduled capsule is still collecting, sets `next_capsule_at` to its `unlock_at` and stops. "Collecting" = `from_schedule`, `active`, `unlock_mode = 'time'`, `unlock_at` ahead. A proximity or both capsule has a placeholder date, so it never counts.
3. Takes the next occurrence from `group_next_occurrence`: the first one **more than an hour out**, at the anchor's wall clock in `time_zone`. A day past the month's end is its last day.
4. If the creator is not Pro, only `next_capsule_at` moves. Nothing is made until a later cycle finds them Pro.
5. Otherwise makes the capsule (`visibility 'invite'`, `unlock_mode 'time'`, surprise mode on, `from_schedule`, opening at that occurrence), adds the creator and every member already joined, and seeds 4 `live` default awards from the same pool as `src/lib/awardPool.ts`. Nobody is notified.

**Titles** are `"<group> — <dates>"`: a weekly group gets the days collected (`Jan 11 – 17`, at most seven), monthly the month collected (`January`), yearly the year (`2027`).

**`next_capsule_at` is the server's.** `create_group_with_creator` and the cycle set it, and the `sync_group_schedule` trigger overrides whatever a client writes: an unchanged schedule keeps the old value (installed apps resend it, with a date of their own); a changed one takes the collecting capsule's `unlock_at`, or `now()` when nothing is collecting, so the next cron tick starts a capsule; manual is null. Only the anchor fields the interval uses count as a change. A change never moves the collecting capsule's date. Pause and resume are changes: resuming never replays missed cycles.

**Known gap:** deleting the collecting capsule, or opening it early, leaves nothing collecting until its scheduled time comes round.

### Joining

The code is the invitation: `https://getcapsuleapp.com/g/<code>` (poster and QR) and `capsule://group/<code>` (see auth-and-navigation).

- `group_join_preview(p_code)` (`anon` and `authenticated`): group id and name, owner's name, member count, `is_full`, when the collecting (else next) capsule opens, interval, early look, whether I am already in, whether a capsule has ever opened, and the collecting capsule's id. No row = no such code.
- `join_group(p_code)` returns `joined`, `already`, `full`, `removed` or `not_found`. It adds me to the group, then to **every capsule not opened yet** (hand-started ones too) **and the one opened most recently**. Older ones stay with the people who were there. A pending invite becomes joined, a capsule I was removed from stays closed to me, and a full capsule is skipped.
- A group is **full** at its `member_limit` (else 10 or 50 by the creator's tier), or when the collecting capsule has no room.
- **Adding by hand** (`group_members` insert, creator only) puts the person in the collecting capsule, if any, through the `on_group_member_added` trigger. The trigger clears a past removal from the group and from that capsule, and skips a full capsule without failing the insert.
- **Removed people:** any delete of a `group_members` row by someone other than that person records them in `group_removed_members` (SQL run by hand included). `join_group` refuses them, and `can_insert_capsule_member` refuses their self-insert into scheduled capsules, whose ids are on the public page. Leaving by yourself is not a removal.
- `reset_group_invite_code(p_group_id)` (creator only) replaces the code; printed posters stop working.

A group capsule's members are **joined, not invited**: joining a group is standing consent to its future capsules. `notify_on_invite` sends `group_capsule` only for a hand-started group capsule, and only for people someone else added; scheduled capsules and self-joins are silent. A pending row (`joined_at` null) still sends `invite`. For a hand-started one the app also calls `send-invite-push`, which words it as a new group capsule.

### Limits

A capsule in a group with `member_limit` or `photo_limit` uses those instead of the owner's tier, whoever owns it (`enforce_member_limit`, `enforce_photo_limit`; `capsuleCap` in `tierLimits.ts` on the client). A full dorm capsule says "This capsule is full." and nothing is sold. A hand-started capsule for a group bigger than its cap takes people up to the cap and leaves the rest out; they are not told. A group is **large** (`group_is_large`) with `member_limit` over 50 or more than 50 members, which quiets its notifications (see crons-and-notifications).

### Early look and removal

With `owner_early_look` on, someone who **both created the group and owns the capsule** (`is_early_look_owner`) can read its media and files before it opens, surprise mode or not. The app draws it, and offers removal, only on scheduled capsules (`canModerate` in `src/lib/earlyLook.ts`; see capsule-lifecycle). The join sheet and the web page say so. It is switched off when the group changes hands.

- `remove_group_photo(p_media_id)`: group creator with early look.
- `remove_group_person(p_group_id, p_user_id)`: same, never yourself. Bans them, removes them from the group, and deletes their media and membership from every scheduled, unopened capsule you own in it. Opened capsules and their own capsules are untouched.

**Files first** (`src/lib/moderateGroup.ts`): once the row is gone nothing names them, so the app removes them through the Storage API and only then calls the RPC. `remove()` returns short without an error both when a policy blocks it and when an earlier try already deleted the file, so the app tries to sign the batch: a key that still signs still exists, and the removal fails with the rows kept. Only a capsule's owner can delete its files.

### New group and Manage group

`CreateGroupScreen` and `ManageGroupScreen` share one form, built from parts in `src/components/group/`: `GroupCard` (faces, count and the name, typed on the card), `ScheduleSection` (Off / Weekly / Monthly / Yearly tabs, a sentence, the **Opens on / Time / Reminder** rows and `NextSteps`, "What happens next") and `ScheduleSheet`, which edits one row on a copy that "Done" applies. Off has no rows; picks survive switching to Off and back. The words, rows and what Save sends are pure functions in `src/lib/groupSchedule.ts`.

- A new schedule defaults to Sunday, or today's date, at 8 PM in the device's zone. A zoned group is edited in its own zone. A group with no zone has its UTC anchors converted for display (`editableSchedule`), and saving a schedule change writes the converted anchors and the zone.
- "What happens next" uses the collecting capsule's date (`getCollectingOpening`) and unsaved changes, so it can say a capsule starts within a minute of saving.
- **New group** defaults to Off. "Who's in?" (`WhoStep`: friends, plus search by name from 2 letters) is a step inside the screen, not a route; Back and Android back keep the choices, and the swipe-to-dismiss gesture is off while it shows. "Create group" waits for a name. Free accounts stay on Off (a repeating tab opens `recurrenceGate`); while entitlements load the choice goes through and the server decides. `createGroup()` returns `memberError: true` when the group was made but the member insert failed. There is no lock-length setting: new groups store 720 hours, used only to suggest a date for hand-started capsules.
- **Manage group** is creator-only, reached from the group page's ••• sheet. "Save" is off until something differs. The "Schedule is running / paused" switch saves at once, optimistic with rollback, and never lights up Save. People are `GroupPeopleSheet`, which also saves at once. Coming back to the screen refreshes people and pause state only, so unsaved edits survive. A free owner whose Pro lapsed can keep, pause or turn off the saved schedule, but picking another repeating one opens the gate.
- **Save sends only what changed** (`groupPatch`). A lead-time change clears `next_reminder_sent_at`, so a rename must not carry the reminder or it can go out twice.

**Schedule math** (`src/lib/recurrence.ts`): `nextOccurrenceInZone` is what `group_next_occurrence` does (null zone = UTC, one-hour margin), so the app previews the server's dates. `computeNextOccurrence` is the UTC-only form. No local `Date` accessors in that module.

### Group page

`GroupDetailScreen`, parts in `src/components/group/`: a coloured header (`paletteFor(group.id)`) with faces, name and "142 people · Opens Sundays at 8 PM" (or "Paused"). Back, the code button and ••• float over the list; a solid bar with the name fades in once the name scrolls under them. `timelineItems` (`src/lib/groupTimeline.ts`) decides the list. While capsules are loading or failed to load it holds a `pending` item, so a failure never reads as "No capsules yet". A proximity capsule's `unlock_at` never reaches a label or countdown.

- **A repeating group** has no timeline rail: the big `CollectingCard` ("This week", with how many photos are waiting, via `capsule_media_count`) or else the next or paused card; other unopened capsules soonest first; then opened ones newest first, scheduled ones as a `WeekRow` of thumbnails. `useWeekPhotos` loads those ten capsules at a time, opened capsules only, block list applied. **A manual group** keeps the rail and capsule cards.
- The list ends with "Group made …", or, for someone who joined after older scheduled capsules they can't see, "You joined the week of …" (`joinedLater`).
- An owner whose Pro lapsed, with nothing collecting, gets the `lapsed` card with an upgrade button. Unknown entitlements are never a lapse.
- The bottom button is **Add photos** (camera with the collecting capsule chosen) when a repeating group has one, else **Start a capsule**. A repeating group shows none until its capsules are known. A hand-started capsule does not move the schedule and belongs to whoever made it.
- **Code sheet** (`GroupCodeSheet`): QR, link, Copy and Share for anyone in the group; "Reset code" for the creator. Copy uses React Native's deprecated `Clipboard`.
- Capsule cards show covers through `useCapsuleCovers` and open through `capsuleMorph` (`pushed: true`).
- **••• sheet** (`GroupMenuSheet`): the creator gets Manage group and Delete group, everyone else Leave group. Both ask first in the same sheet, which can't be dismissed while working.
- **People sheet** (`GroupPeopleSheet` + `useGroupPeople`): the creator can search, add and remove (optimistic, rolled back on failure); removing bans them from the code. Others see the list. Blocked people are left out of faces, count and list, except that the creator still sees them in the list.
- **Post-create nudge**: with `route.params.justCreated` and only the creator in the group, an "Add your people" card. Not persisted.

### Reminders

`reminder_lead_hours` (null = off; 24/72/168) and `next_reminder_sent_at` (dedupe stamp, cleared whenever `next_capsule_at` moves). The cron's reminder pass sends `group_capsule_upcoming` rows (`capsule_id` null, `group_id` set) and pushes; a tap opens `GroupDetail`. Only sent while a scheduled capsule is collecting.

### Setting up a dorm group

A dorm group takes 200 people and 3,000 items a week. These limits are never shown or sold in the app.

First make the group in the app, signed in as the Pro account that will run it: weekly, Sunday, 8 PM. Get its id from `groups`, then run this in one go, replacing `<group id>` and `<code>`. Codes are lowercase letters, digits and hyphens, 3 to 32, and unique. Edit a dorm only from an app version with group codes: older ones write UTC anchors and no `time_zone`.

The first capsule was made while the group was still small, so the statement also stamps the reminders a large group never gets (what `_group_add_to_capsule` does from then on).

```sql
do $$
declare
  v_group uuid := '<group id>';
  v_capsule uuid;
begin
  if not exists (
    select 1 from public.groups g join public.users u on u.id = g.created_by
     where g.id = v_group and u.subscription_tier = 'pro'
  ) then
    raise exception 'No such group, or its owner is not Pro';
  end if;

  update public.groups
     set member_limit = 200, photo_limit = 3000, owner_early_look = true, invite_code = '<code>'
   where id = v_group;

  v_capsule := public._group_collecting_capsule(v_group);
  update public.capsules
     set unlock_reminder_1d_sent_at = coalesce(unlock_reminder_1d_sent_at, now()),
         unlock_reminder_10m_sent_at = coalesce(unlock_reminder_10m_sent_at, now())
   where id = v_capsule;
  update public.capsule_members
     set contribution_nudge_7d_sent_at = coalesce(contribution_nudge_7d_sent_at, now()),
         contribution_nudge_3d_sent_at = coalesce(contribution_nudge_3d_sent_at, now())
   where capsule_id = v_capsule;
end $$;
```

**People who joined by capsule link** are in that week's capsule but not in the group (the web page links to the capsule until `GROUP_LINKS_LIVE` is on). This adds them, up to the group's limit, leaving out anyone removed. It notifies nobody: they are in the capsule already, so the trigger adds no row there. It reads the capsule collecting now; for one that has opened, put its id in `v_capsule` instead.

```sql
do $$
declare
  v_group uuid := '<group id>';
  v_capsule uuid;
  v_room int;
begin
  v_capsule := public._group_collecting_capsule(v_group);
  select g.member_limit - (select count(*) from public.group_members m where m.group_id = g.id)
    into v_room from public.groups g where g.id = v_group;
  if v_capsule is null or v_room is null then
    raise exception 'No collecting capsule, or not a dorm group';
  end if;

  insert into public.group_members (group_id, user_id)
  select v_group, cm.user_id
    from public.capsule_members cm
   where cm.capsule_id = v_capsule
     and cm.joined_at is not null
     and not exists (select 1 from public.group_members m where m.group_id = v_group and m.user_id = cm.user_id)
     and not exists (select 1 from public.group_removed_members r where r.group_id = v_group and r.user_id = cm.user_id)
   order by cm.joined_at
   limit greatest(v_room, 0)
  on conflict (group_id, user_id) do nothing;
end $$;
```

### Errors and account deletion

**Data-layer error handling** (`src/lib/groups.ts`) — `deleteGroup`/`removeGroupMember` return `{ error?: string }` rather than `Promise<void>`; `GroupDetailScreen`'s delete/leave handlers check it, toast on failure, and only navigate/invalidate on success (previously they proceeded unconditionally, so a failed delete still looked like it worked). `listMyGroups`/`getGroup`/`getGroupMembers` `console.warn` (rather than throw) on a fetch error and fall back to an empty result — a deliberate choice: `useCachedFetch` has no error/retry path for a throwing fetcher (a throw just yields `loading:false` + `data:null` plus an unhandled-rejection warning, not a retry prompt), so throwing here would only add noise without giving the user anything actionable.

**Ownership safety net (groups and capsules).** `groups.created_by` and `capsules.owner_id` are both `on delete cascade` to `users(id)` — deleting an owner used to silently delete every group or capsule they owned for every other member too, with no warning, even for one with years of history and (for capsules) real photos/videos from other people. `delete_my_account` handles both the same way: immediately before the final `auth.users` delete, every group the caller created (`20260710030000_delete_account_group_transfer.sql`) and every capsule the caller owns (`20260711170000_delete_account_capsule_transfer.sql`) is reassigned to another existing member — oldest-`joined_at`, deterministic — if one exists (for capsules, specifically another **joined**, not pending, member; the RPC also bumps that member's `capsule_members.role` to `'owner'`). Either kind with no other (joined) member needs no special handling — it still cascade-deletes/gets swept by the existing `delete from capsules where owner_id = v_uid` exactly as before, since "delete only if they were the last one" falls out of the existing logic once the transfer-if-possible case runs first. `SettingsScreen`'s delete-account copy (both the inline `Account` section helper text and the confirmation sheet body) mentions that owned capsules and groups are handed off rather than destroyed.

**Storage cleanup on account deletion is client-side and runs before the RPC** (`SettingsScreen`): `storage.protect_delete` blocks deleting `storage.objects` from SQL, and the JWT dies with the auth user. `my_account_storage_keys()` returns the keys `delete_my_account` is about to orphan (not those of capsules it hands on), and the app removes those and the avatar through the Storage API. A cleanup failure never blocks the deletion.
