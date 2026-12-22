# Capsule screen redesign: version C

Handoff spec for implementing the new `CapsuleDetailScreen`. Nothing here is built yet.

**Figma file:** `0vDUiz2hmZYTkZpTxMuZ3V` (Capsule Screen Redesigns)
- C1 · Locked: node `13:236` — https://www.figma.com/design/0vDUiz2hmZYTkZpTxMuZ3V/Capsule-Screen-Redesigns?node-id=13-236
- C2 · Opened: node `13:304` — https://www.figma.com/design/0vDUiz2hmZYTkZpTxMuZ3V/Capsule-Screen-Redesigns?node-id=13-304
- Owner ••• sheet: node `10:243`

Build **C only**. A and B are earlier options in the same file. Only the top of each grid shows in Figma; turn off "Clip content" on the frame to see the rest.

## 1. What Mark decided

1. The photo bleeds edge to edge at the top and fades into the background. It is not a rounded card.
2. **Locked** uses A's style: title, big days/hrs/min countdown, sealed progress bar.
3. **Opened** uses B's style: "Opened Dec 27" label, large title, memories / people / awards counts, then the buttons for voting on awards, adding people and exporting.
4. The locked screen's middle section is B's too: the stats row and button row replace A's people card.
5. Opened photos come in different sizes, for a bigger reveal.
6. The locked grid uses the same mixed sizes, so each locked tile can turn into its photo at unlock.

## 2. Layout

Measured on a 393 × 852 frame. Treat y values as relationships and adapt to the safe area; don't hardcode them.

### Shared by both screens
| Element | Spec |
|---|---|
| Background | `#0A0A0A` |
| Hero photo | Full width, 500 tall, starts behind the status bar |
| Hero fade | Vertical gradient: black 35% at 0, clear at 25%, `#0A0A0A` 20% at 55%, solid `#0A0A0A` at 82% |
| Top buttons | 44 × 44 circles, `#0A0A0A` at 60%, white 20pt icons, 16 from the edges, 8 apart |
| Stats row | y 414. Numbers 22 extra bold white, labels 12 medium white at 65%. "People" has a chevron |
| Button row | y 492, 16 side margins, gap 10. White pill 237 × 52 (flexes), radius 26, 17 bold `#0A0A0A` text; then two 52 × 52 `#1A1A1A` circles |
| Grid heading | y 568. 17 bold white on the left, 13 medium `#888888` on the right |
| Photo grid | y 604, edge to edge, 3pt gaps, square corners |

**The stats row, button row, grid heading and grid must sit in the same place on both screens.** That is what makes the reveal work.

### C1 · Locked
- Top buttons: back, ••• (QR is in the button row, not up here).
- Left-aligned block ending just above the stats:
  - Chip "Locked · surprise mode": lock icon, black 50%, radius 10, 12 semibold
  - Title: 24 extra bold
  - Countdown: "07 days 23 hrs 19 min", large bold numbers with small grey units
  - Sealed progress bar: 4pt, full content width, accent fill on white 20%
  - "Sealed 12 days · opens Sun, Dec 27 at 9:00 AM": 12 medium, white 70%
- Extra gradient over the lower 260pt of the hero (clear, then 60% at 45%, then solid) so the countdown stays readable.
- Stats: memories, people, awards.
- Buttons: **Add photos** (camera icon), add people, QR.
- Heading: "14 sealed so far" / "You added 3".
- No sticky bottom button and no people card.

### C2 · Opened
- Top buttons: back, download, •••.
- Centered chip "Opened Dec 27": `#30D158` with `#0A0A0A` text. Centered title: 32 black weight.
- Stats: memories, people, awards.
- Buttons: **Vote on awards** (trophy icon), add people, share.
- Heading: "All memories" / "Newest".

### Mixed-size grid
With `W` as screen width and a gap of 3: `small = (W - 6) / 3`, `large = small * 2 + 3`.

The pattern repeats every 9 items:
1. Large on the left, two small stacked on the right
2. Three small in a row
3. Two small stacked on the left, large on the right

- Locked and opened grids must use **one shared layout function**, so tiles always line up.
- Locked tiles are `#1A1A1A` with a centered lock: about 30pt on large tiles, 16–18pt on small ones.
- Tile size comes only from position, never from the media. A locked tile must not hint at what's inside.

## 3. The reveal

Agreed goal: locked tiles become photos in place. The motion details below are Claude's suggestions, not yet reviewed as motion.

- Hero photo, stats, buttons and grid don't move.
- Countdown block gives way to the "Opened" chip and larger centered title.
- Stats update; "Add photos" becomes "Vote on awards"; QR becomes share.
- Tiles flip one after another, starting with the large one.
- Flip a tile only once its image has loaded, and respect Reduce Motion.

## 4. How it maps to today's code

Checked against `main` at `7d85bc7`. Read `docs/architecture/capsule-lifecycle.md`, `ui-and-theme.md`, `awards.md` and `storage-and-media.md` first.

- **Cover:** `coverLook` passes no photo while locked, and shows the first photo once opened. There is no stored cover-photo field.
- **Home transition:** `CapsuleMorph` lands on `CapsuleCover`'s 120pt square using `COVER_SIZE`, `COVER_GAP` and `TOP_BAR_HEIGHT`. A full-bleed hero breaks that, so the landing spot and the loading skeleton must change with it.
- **Reveal trigger:** `applyCapsule` already detects the live active → unlocked change. Hook into it rather than adding a second path.
- **Photos can't be preloaded before unlock.** Don't relax `media` RLS to do it.
- **Memory count:** use `mediaCount`, not `photos.length`, while locked.
- **Grid:** today it's a 3-photo preview plus `MediaGalleryModal` (even 3 columns). Showing everything inline needs a virtualized list, not a `ScrollView` map.
- **Sharpness:** thumbnails are 480px on the short side. A large tile is about 780px on a 3x phone, so it may look soft. Never use Supabase's render API to fix this.
- **Invite and QR:** both live in `InviteModal`; Invite is owner-only on this screen today.
- **Export:** owner-only, native-only, opened capsules only, and gated by `handleExport`. Keep those rules.
- **Add photos:** keep the camera / camera roll choice and `uploadQueue`.
- Put the grid math in a pure `src/lib` module with a Tier 0 test.

### States Figma doesn't show; don't lose them
- Capsule not started yet (countdown to start, uploads blocked)
- Unlock by being together, or both date and together (`CheckInCard`)
- Surprise mode off: the owner can see photos while locked, so the chip text and locked grid don't apply to them
- Viewers, and contributors after the contribution lock, who can't upload
- Uploading, failed upload with retry, and zero photos
- Voting closed, tallying, and winners announced; `AwardsSection` still needs a place
- Capsule description, invite nudge for a new capsule, Pro upsell
- Loading and error screens, pull to refresh, onboarding tour targets
- Long titles and large text sizes

Owner controls (edit, default awards, manage people, lock-screen countdown, archive, delete) move into the ••• sheet. Archive and the lock-screen countdown are **not** owner-only today, so members need a version of that sheet too.

## 5. Ask Mark before building

1. **Locked cover photo.** C1 shows a photo, but locked capsules have none, and surprise mode rules out members' photos. Recommended: the owner can pick a cover (new column, grants and upload), with the capsule's `paletteFor` gradient as the fallback.
2. **Does the hero stay the same at unlock?** Recommended: keep the owner's cover if there is one, otherwise use the first photo as today.
3. **Export and share.** C2 has both a download icon (top) and a share icon (button row). Mark asked for "buttons to export". Recommended: download exports the zip, share sends a link or photo.
4. **Who sees add people and QR?** Invite is owner-only today. Decide what other members see there.
5. **Main button when voting is over.** Suggested: "See winners" once results are in.
6. **"You added 3".** Members can't read media rows while locked in surprise mode, so this needs a new count from the server. Build it or drop it.
7. **"5 in · 2 invited" and "7 of 10 spots"** left with the people card. Suggested: show them in the sheet behind "7 people". Also decide whether the people count includes pending invites.
8. **Grid endings.** Decide how the last rows look when the count doesn't fill the pattern. Suggested: finish with small tiles and no holes.

## 6. Project rules that apply

- Follow `CLAUDE.md` and `src/CLAUDE.md`. The accent comes from `useTheme()`; Figma's coral `#FC6A5B` is only the default.
- The main button is white on both screens. Claude carried that over from B; Mark hasn't objected.
- Every icon-only button needs an accessibility role and label.
- Any new column needs its grants in the same migration, and must work with app builds already installed.
- Update the matching `docs/architecture/*.md` in the same change.
- Work on a `feat/` branch.
