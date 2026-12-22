# Create flow redesign: spec

Three full-screen steps (Moment, Details, People), then Sealed. Figma A `pYNhXTuSQ9GMvIICOiuPQx`, Figma B `Hw7Ui9okDEXW3iOg4WK2mS`. The locked capsule screen does not change. No database change.

## Flow
- Create is the `CreateCapsule` stack route: slides up, full screen, no tab bar, swipe-to-dismiss off. The tab bar's Create button, Home and Preview all open it. Closing with edits asks first (`ConfirmModal`).
- Step 1 Moment (A 2:31). Cards in order: Wedding, Trip (`vacation`), Party, Milestone, Baby, Something else (`general`). "Start from a group" opens a list of my groups; choosing one skips step 3 and uses the group's unlock hours.
- Step 2 Details (A 2:37). Live preview card with an empty-cover state from B 3:25, name, note, countdown; Opens card; More options sheet with B 3:29's timeline and settings.
- Date sheet (A 5:119) plus an event day row above the suggestions. `general` has no event day.
- Step 3 People (A 2:49) without the link and QR buttons. Friends only, no @handles.
- Sealed (A 2:55): share link and QR live here, because no link works before the capsule exists.
- Group capsules: two progress segments, "1 of 2" / "2 of 2", and step 2's button locks.

## Suggested dates (from the event day; past ones are dropped; the first left is the default)
| Moment | Event question | Suggestions |
|---|---|---|
| wedding | When's the wedding? | Next morning +1d 9:00; A week after +7d 19:00; A month after +1mo 19:00; First anniversary +1y 19:00 |
| vacation | When do you get back? | Back home +1d 19:00; A week after +7d 19:00; A month after +1mo 19:00; A year on +1y 19:00 |
| party | When's the party? | Next morning +1d 10:00; A week after +7d 19:00; A month after +1mo 19:00; A year on +1y 19:00 |
| milestone | When's the big day? | In a year +1y 19:00; A month after +1mo 19:00; Six months after +6mo 19:00; Five years on +5y 19:00 |
| baby | When's the birthday? | First birthday +1y 9:00; A month after +1mo 19:00; Six months after +6mo 19:00; Fifth birthday +5y 9:00 |
| general | none | Tonight (`defaultUnlockTonight`); Tomorrow +1d 19:00; In a week +7d 19:00; In a month +1mo 19:00 |

Month and year steps clamp to the month's last day (Jan 31 + 1mo = Feb 28).

## Rules kept from the old screen
- Validation order, limits and messages exactly as in `CreateScreen.handleCreate` at `4041882`; start vs deadline is checked in every mode.
- Together mode sends an unlock date one month out.
- The capsule cap is only pre-checked once entitlements have loaded and the user isn't Pro; the RPC enforces it anyway. While loading, treat the user as Pro for member and video limits and show no "on Free" copy.
- Free: 10 people including the owner, so 9 invitees.
- After the RPC succeeds nothing may create a second capsule: every later failure is a toast, never a retry of the whole submit.
- Group: members added with `joined_at`, notified one by one, schedule pushed back, caches invalidated.
- `pendingMedia` goes through `uploadQueue`; over-long videos are trimmed, or skipped if trimming fails.

## Motion
Native driver, transform and opacity only, springs from `lib/motion.ts`. Reduce Motion jumps to the end state.
- Moment to Details: the picked card's rect grows into the preview card's rect, and shrinks back on Back. Start and end must match to the pixel.
- Details to People and back: panes slide 28pt and cross-fade.
- Progress segments fill by scaleX from the left. Bottom button text and countdown digits roll (`RollingText`).
- Sealed: the lock stamps in, the card settles, then rows enter in turn. Done opens the capsule with `CapsuleMorph` from the sealed card.
- A second tap during any transition is ignored.
