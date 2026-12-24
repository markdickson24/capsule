# Groups rework

Status: approved by Mark on 2026-12-24. Date: 2026-12-23.
Screens: https://www.figma.com/design/Jl4dbSimCVnKKjfuKHb5zl

## Intent

A group becomes one ongoing thing with one name: a folder of weeks or months. Nobody has to name a capsule. When one opens, the next is already collecting.

The first use is marketing on campus. Mark will put posters up in dorms ("Join the Owen Hall Capsule") around **January 12–15, 2027**. Anyone who scans joins the dorm's group, adds photos all week, and sees everyone's on Sunday night. The first opening is **Sunday, January 17**. Target for submitting to App Review: **January 4**.

## Goals

- Scan a poster and be in the group, with somewhere to post right away.
- Weekly, monthly and yearly groups run themselves.
- Dorm groups hold about 200 people without changing what anyone else gets.
- Mark can catch a bad photo before 200 people see it.

## Not goals

- Selling big groups, or showing the dorm limits anywhere in the app.
- Handing moderation to other people (RAs). Possible later.
- Uploading without the app (App Clip). That stays with Events.
- A directory or search for public groups.
- Changing what is free and what is Pro. Repeating groups stay Pro.

## It has failed if

- People get so many notifications that they turn them off or leave.
- Someone scans, installs the app, and doesn't end up in the group.
- Photos can be seen before opening by anyone but the owner of a dorm group.
- An older installed version of the app breaks.

## Decided with Mark

1. **A new person sees last week plus everything from then on.** Older weeks stay with the people who were there.
2. **Normal groups keep today's limits** (10 people free, 50 Pro). Dorm groups are exceptions set in the backend: 200 people.
3. **Mark owns every dorm group.** In those groups only, the owner can see photos before they open and remove them. Nothing waits for approval.
4. **Labels are optional.** The date is always there; a label ("Spring break", "Graduation") sits above it.
5. **Groups without a schedule stay.** Someone taps "Start a capsule" and picks when it opens. No name is asked for.
6. **Two releases** (see Order).

## Approaches

- **A. Each week stays its own capsule and the group ties them together. Picked.** Reuses locking, uploads, notifications and awards, and older app versions keep working. Cost: every member is added to a new capsule each cycle.
- **B. One big capsule per group with photos sorted into weeks.** Closest to the folder idea on paper, but locking works per capsule, so privacy rules, uploads and opening would be rebuilt in three weeks, and older versions would break.
- **C. No new version: the poster link sends people to the current week's capsule.** Quick, but people join one week and have to scan again. Kept as the backup if App Review is late.

## How it works

### The rhythm

- A repeating group always has one capsule collecting. It opens at the scheduled moment, and the next one starts at that same moment.
- "Stays locked" goes away for repeating groups. The new capsule's `unlock_at` is the group's next occurrence, not "now + duration".
- Creating a repeating group makes its first capsule immediately, so there is always somewhere to post.
- Dorm groups open **Sunday at 8 PM**. Manage group gets a time setting; it was fixed at noon.
- **Time zone.** Schedules are stored in UTC today, so an 8 PM opening would become 9 PM when the clocks change on March 14. Groups get a `time_zone` (for example `America/New_York`). When it is set, the anchor fields are read as local time there. When it is null, the old UTC meaning applies.
- The single repeating group in production today moves to the new rhythm at its next cycle. Capsules already collecting keep their dates.
- If the owner stops being Pro, the current capsule still opens and no new one starts. The group page says so to the owner, instead of today's silent stop.

### What each capsule is called

- Weekly: "Jan 11 – 17" (the day after the last opening through opening day). Monthly: "January". Yearly: "2027". No schedule: the days it ran, "Mar 7 – 14".
- `capsules.title` is still filled in ("Owen Hall — Jan 11 – 17"), so older versions, pushes and the home screen keep working. The label is its own nullable column, `capsules.label`, up to 40 characters.
- Whoever started a capsule can add, change or clear its label at any time, including after it opens. For repeating groups that is the group's owner.

### Joining

- Every group gets an invite code, a QR code and a link: `https://getcapsuleapp.com/g/<code>`. Codes are random; the backend can set a readable one for a dorm (`/g/owen`). The code is separate from the group's id, and the owner can reset it, which kills the old link. For dorms, a reset also kills the posters, so the app asks first.
- **Web page `/g/<code>`**: the group's name, how many are in, when it opens, and two steps: get the app, then come back and tap Join. An App Store install forgets where it came from, so the page has to say this and stay useful after installing.
- **In the app**: `capsule://group/<code>` and the in-app QR scanner both open a join sheet. Joining always takes a tap; a link never joins anyone by itself.
- The sheet says when it opens and that last week is included. In dorm groups it also says **the owner can see photos early**.
- **Joining does three things at once**: adds the person to the group, to the current capsule, and to the most recently opened one.
- Full group: "Owen Hall is full right now." Already in: go straight to the group.
- **Removed people can't come back with the same poster.** Removing someone from a group records it, and the join refuses them. The owner can add them back by hand.

### The group page

- Header as today, plus a QR button. The line under the name reads "142 people · Opens Sundays at 8 PM".
- The current capsule is the big card: countdown, opening time, photo count. No photos are shown.
- Opened capsules are rows: date (and label), photo count, and a strip of photos.
- For someone who joined later, the list ends with "You joined the week of Feb 8. Earlier weeks stay with the people who were there."
- The bottom button is **Add photos** in repeating groups and **Start a capsule** in the others.
- Weeks nobody posted in are hidden and send no notification.

### Moderating a dorm group

- With early look on, the owner opens the current week and sees the photos so far, marked "Only you can see these".
- From a photo: **Remove photo**, or **Remove person** (takes them and this week's photos out, and stops them rejoining).
- This is a switch on the group that only the backend can turn on. The media and storage read rules gain one case: the capsule's owner, when its group has the switch. Surprise mode stays exactly as it is everywhere else.
- Removing one photo is new: nothing in the app can delete a single photo today, and `media` has no delete policy. It goes through a function that checks the caller owns the group. The file is removed through the Storage API before the row, as elsewhere.
- Reports from members keep working as they do now.

### Notifications

- **One push at opening time**, leading with the group: "Owen Hall just opened", with the label or date in the body. The separate "new capsule" push is not sent for repeating groups, or both would arrive together every Sunday.
- **Upload pushes are off in groups with more than 50 people.** Today every upload notifies every member. In a 200-person dorm that is dozens a day.
- Reminders to add photos stay, at most one per person per capsule in these large groups.
- Joining a dorm doesn't notify anybody.

### Limits

- `groups.member_limit` and `groups.photo_limit`, both null by default. Null means today's limits for the owner's plan. Dorms: 200 people, 3,000 photos and videos a week.
- The server checks read the group's limit through the capsule. The app reads the same value wherever it shows or checks a limit.
- Video length stays at the Pro limit.

## Data and server changes

| Change | Detail |
|---|---|
| `groups` | add `time_zone`, `invite_code` (unique), `member_limit`, `photo_limit`, `owner_early_look` (default false) |
| `capsules` | add `label`; grant update on it, limited to the capsule's owner by the existing policy |
| `group_removed_members` | who was removed and may not rejoin by code |
| `group_join_preview(code)` | name, people, next opening, early look, already in. Callable signed out, for the web page |
| `join_group(code)` | the whole join in one transaction; enforces the member limit and removals |
| `reset_group_invite_code`, `remove_group_member`, `remove_group_photo` | owner only |
| `enforce_member_limit`, `enforce_photo_limit` | use the group's limit when set |
| media and `capsule-media` read policies | early look case |
| `create-group-capsules` | new `unlock_at` rule, time zone, titles, no start push; adds any group member missing from the current capsule, which covers someone joining during the changeover |
| `unlock-capsules`, `dispatch-contribution-activity`, `contribution-nudges` | the notification rules above |
| `netlify/edge-functions` | `/g/*` page, same hardening as `/join/*` |

The new `groups` columns must **not** be client-updatable. `groups` has a table-wide UPDATE grant in production today, so the migration has to revoke it and grant back only the columns the apps write. `invite_code`, `member_limit`, `photo_limit` and `owner_early_look` need read access for members.

**Older app versions** can't open group links; the web page tells people to update. They still see each week as a normal group capsule. If the owner edits a schedule from an old version, its times would be saved in UTC, so dorm groups should only be edited from the new version.

## If App Review is late

The posters go up anyway, because the QR code points to our web page. Until the new version is live, `/g/owen` offers `capsule://join/<this week's capsule>`, which installed versions already understand. The raised limits work because they are on the server. When the update is out, everyone who joined a dorm capsule this way is added to the group. The page switches with one server setting.

## Order

**Release 1, submitted by January 4:** invite codes, QR and join; the new rhythm, time and time zone; dorm limits; early look and removal; notification rules; the group page with the current week and past weeks; the web page.

**Release 2, right after:** labels, the new "Start a capsule" without a name, monthly and yearly naming polish, hiding empty weeks.

Until release 2, "Start a capsule" in groups without a schedule works as it does now.

The server changes and web page can go live before the app does. Website deploys are manual right now.

## Testing

- Postgres tests on the real migrations: joining adds exactly the right capsules; the 201st person is refused; a removed person is refused; early look shows photos to the owner of that group only, and not to members, other owners or pending invites.
- Pure tests: week labels across month and year ends, the opening time across both clock changes, the timeline's items.
- By hand, on a phone without the app: scan the printed poster, install, come back, join, post, and be there when it opens.

## My calls, for Mark to check

- 3,000 photos a week for dorms, and no upload pushes above 50 people.
- Removed people can't rejoin with the same poster.
- The join sheet and web page say the owner can see photos early.
- Every group gets a QR code, not only dorms.
- Labels are capped at 40 characters.

## Left to the builder

Table and function shapes beyond the above, code format, how the notification rules are split between functions, and motion.
