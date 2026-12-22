# Home redesign ("Countdown")

**Source:** Figma `jIAohFU4kGB4SSBaCmu8IF`, frame `4:55` (Draft B, "Countdown"), 393×852.
**Goal:** Home answers "what's next?" at a glance: a status-ring tray, one bold next-unlock hero, then a clean list.
**Non-goals:** no schema/RLS/RPC changes, no tab bar changes, no cover-image feature.

## Approaches
- One build split by layer (data/screen vs. presentational components), checked in the simulator against Figma. **Chosen.**
- Two competing full builds. Rejected: duplicate work for one fixed design.

## Decided by Mark
- Groups strip moves **below** All capsules, above Archived.
- Grid view goes away. The "Newest" label is a sort toggle: `Created` (newest first) / `Soonest`. `homeLayout` stays in ThemeContext and the DB for older builds; Home stops reading it.
- Capsule colours are a fixed palette derived from the capsule id. Buttons, progress rings and labels use the user's accent.

## Screen, top to bottom
1. **Header**: "Capsules" (30/900, letterSpacing -0.9), left 20 / right 16, height 44. Two 38pt `#1A1A1A` circles, gap 10: plus (Create tab), QR (QRScanner, tour target `home-scan`).
2. **Status tray** (horizontal, left 16, gap 14, 12 below header). 76pt rings, title 12/600, status 11/700. Order: invites; locked by soonest date; proximity; the 10 most recently opened.
   - Invite: dashed accent ring, `#1A1A1A` face, accent mail glyph, red dot, "<Owner first name>'s invite", "Join" (accent). Tap → `joinCapsuleConfirm.request(id)`; never writes membership directly.
   - Locked: `#2A2A2A` track, accent arc = share of time elapsed since `contribution_start_at ?? created_at`; gradient face + lock. Status "2d 4h" / "12d" (accent when ≤ 3 days, else `#888888`). Not started: "Starts 3d".
   - Proximity: solid `#555555` ring, users glyph, "Together".
   - Opened: solid `#30D158` ring, photo thumbnail face (gradient + open lock when there is none), "Opened" green.
3. **Hero**: paged carousel of locked capsules (same order as the tray, max 5), dots only when > 1. Card 340 high, radius 26, 16 side margins. Chip "Locked · 86 memories inside", "UNLOCKS IN" + 50/900 numerals, title 24/800, "Sat, Dec 21 · 7:00 PM · Surprise mode", avatar stack, white "Add photos" pill (Camera tab with `targetCapsuleId`).
   - > 1 day: days/hrs/min. < 1 day: hrs/min/sec. At zero: "Unlocking…".
   - Proximity: eyebrow "OPENS WHEN", "You're all together", no date. Not started: "STARTS IN" to the start date.
   - Cannot contribute (not started, or contributions closed): the pill reads "Open" and opens the capsule.
   - No locked capsules: a shorter gradient card, "Nothing counting down", "Start your next capsule", "New capsule" pill → Create.
4. **All capsules** 18/700 + sort toggle 14/600. Rows: radius 16, `#1A1A1A`/`#2A2A2A`, 56pt tile radius 12, title 16/700, subtitle 13/600 `#888888`, avatar stack (3 + overflow). Pro owner: small accent sparkles after the title.
5. **Groups**, then **Archived**: unchanged behaviour.

## Must keep working
Long-press menu (Open/Edit/Archive), archive/restore, pull to refresh, AppState refetch, self-refresh at unlock, onboarding tour (`capsule-card` target = hero if a locked capsule exists, else first row), loading timeout/retry, the first-run empty state (invites still show above it).

## Privacy
Counts for locked capsules come only from `capsule_media_count`. Media rows/URLs are only requested for `unlocked` capsules, `thumbnail_key` or, for older photos without one, the original, skipping blocked uploaders.
