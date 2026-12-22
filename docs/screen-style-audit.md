# Screen style audit (2026-12-21)

Every screen compared with the new style from the Home, Profile and Capsule redesigns. 7 of 23 screens match or nearly match; 16 still have the old look.

## Screens that match

- [x] Capsule (its photo viewer is still old, see below)
- [x] Profile
- [x] Edit profile

Small leftovers:

- [ ] **Home:** the long-press menu isn't the new sheet, and about a dozen old icons remain.
- [ ] **Settings:** the delete account pop-up is old.
- [ ] **Friends:** the "Find people" page is old.
- [ ] **Photo viewer** (part of Capsule): plain black with old icons, and it doesn't grow out of the photo you tap.

## Screens still in the old style

- [ ] **Create:** replace boxed fields and capital-letter labels with clean rows. Show a live preview of the capsule's color or cover.
- [ ] **Edit capsule:** same form style as Create. Remove Archive and Delete, which are already in the ••• menu.
- [ ] **Manage people:** fold into the new People sheet, which already lists the same people.
- [ ] **Group page:** big color header like a capsule.
- [ ] **New group:** same form style as Create.
- [ ] **Manage group:** same form style as Create.
- [ ] **Alerts:** replace bordered boxes with rows showing the capsule's cover or the person's photo. Group by day.
- [ ] **Other people's profiles:** new header and buttons. Show shared capsules with covers.
- [ ] **Blocked users:** new header and buttons.
- [ ] **Camera:** new buttons and icons. The layout can stay.
- [ ] **Photo preview** (after taking a photo): new buttons, icons and sheet. The layout can stay.
- [ ] **QR scanner:** new buttons, icons and sheet. The layout can stay.
- [ ] **Welcome:** gradient look and pill buttons.
- [ ] **Log in / Sign up:** gradient look and pill buttons.
- [ ] **Reset password:** gradient look and pill buttons.
- [ ] **Onboarding:** gradient look and pill buttons.

Shared pop-ups to move to the new sliding sheet:

- [ ] Confirm
- [ ] Report
- [ ] Info
- [ ] Export progress
- [ ] Join invite
- [ ] Discard photo

The date picker, used by Create and Edit capsule, also needs the new style.

## Bugs

- [ ] **Blocking can fail silently.** If the block doesn't save, the pop-up closes as if it worked. `confirmBlock` in `PublicProfileScreen.tsx` ignores the error that `blockStore.block` returns.
- [ ] **Friend requests can fail silently.** Adding, accepting or removing a friend just flips the button back with no message (`PublicProfileScreen.tsx`).
- [ ] **QR scanner close button is mid-screen** when camera access is off, instead of in the corner (`QRScannerScreen.tsx`).
- [ ] **Alerts repeat and go stale.** The same unlock can show as "just unlocked!" and "has unlocked", and "Voting closes in 2 hours" still shows weeks later (`NotificationsScreen.tsx`).
- [ ] **Edit capsule has wrong wording.** It says "Only you can see these changes", but edits to things like the name and date affect everyone (`EditCapsuleScreen.tsx`).
- [ ] **Hard-to-read gray text**, darker than `#888888`: Create, Edit capsule, New group, group page, Onboarding, photo preview, QR scanner, Welcome, Log in, Sign up, Home's archived list, the date picker, default awards and the join invite pop-up.

## Judged from code only

Not seen running, so check these on screen before redesigning them:

- Welcome, Log in, Sign up, Reset password
- Onboarding
- Group page
- Manage group
- Photo preview
- Camera and QR scanner with camera access on (only the "Camera access needed" screens were seen)
- Other people's profiles (only the test account's own was opened)
- The pop-ups: confirm, report, info, export progress, join invite, discard photo, delete account, Home's long-press menu, "Find people" and the open date picker

The two silent-failure bugs were also found by reading the code, not by making them happen.
