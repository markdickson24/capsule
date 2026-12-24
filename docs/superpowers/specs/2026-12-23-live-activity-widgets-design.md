# Live Activity redesign and widgets (design A, "Cover")

Figma `J3A65S7fe9qmprnSzGXC3V`, page Kit (2:2), every component named `A / …` or `Shared / …`. Ignore `B / …`.
Goal: the Live Activity shows the capsule's cover with the time left as the headline, and the app gains home screen and lock screen widgets in the same look.

## Rules that decide behaviour

- **Two different clocks.** The Live Activity counts to the *uploads deadline* ("left to add"). Widgets count to the *opening* ("Opens in 2 days").
- **Open mode** (`capsules.unlock_mode`): `time` opens at `unlock_at`. `proximity` (called `together` here) has a placeholder `unlock_at`: it never leaves JS. `both` needs the date to pass AND everyone to be together, so its date passing never means "open".
- **"It's time" / "Open"** is shown only for `time` capsules whose `unlock_at` has passed, or capsules whose status is `unlocked`.
- A `together` capsule with no `contribution_lock_at` has no real deadline, so it gets no Live Activity and no toggle.
- **Whole units round down** everywhere (47 h = "1 day"), like Home. Under 24 h, a ticking `Text(timerInterval:)`, whose range starts at a fixed past date, never `Date()`.
- **Covers:** owner's cover unless the owner is blocked; an opened capsule may fall back to its newest photo; otherwise the `paletteFor(id).hero` gradient, passed as three hex strings. Accent colours only the Dynamic Island's time and ring.
- **Add / camera** only when this member can add now: role owner/contributor, after `contribution_start_at`, before `contribution_lock_at`, not open.
- **Counts:** unknown (null) or 0 is never printed as a number. The Live Activity drops the "· N inside" part; a widget badge reads "Locked".
- Signed out and "no capsules" both show "Start a capsule".
- The numbers must not go stale: Live Activity `staleDate` is the next moment its text changes; widgets get precomputed entries.

## Shared contract

App Group: `group.com.markdickson.capsule`. The main app already has it (expo-share-intent writes it at prebuild); the extension adds it in `targets/liveactivity/expo-target.config.js`.

Files, under `<group container>/CapsuleWidgets/`:

| Path | What |
|---|---|
| `owner` | user id the data belongs to |
| `snapshot.json` | the capsule list below |
| `covers/<fileName>` | JPEG, long edge at most 1000 px. Name comes from `coverFileName(capsuleId, storageKey)` |

`snapshot.json` (keys are exact; every key is always present, `null` when unknown):

```ts
type WidgetSnapshot = { version: 1; capsules: WidgetCapsule[] };
type WidgetCapsule = {
  id: string; title: string;
  state: 'locked' | 'opened';
  openMode: 'time' | 'together' | 'both';
  opensAtMs: number | null;       // null for together, always
  progressFromMs: number;         // contribution_start_at ?? created_at
  openedAtMs: number | null;      // opened only; null when unknown
  mediaCount: number | null;
  canContribute: boolean;         // role is owner or contributor
  addFromMs: number | null;       // contribution_start_at
  addUntilMs: number | null;      // contribution_lock_at
  gradient: [string, string, string];
  coverFile: string | null;
};
```

### Swift, shared by app and extension

`modules/expo-live-activity/ios/CapsuleWidgetData.swift`, symlinked into `targets/liveactivity/`. Foundation only.

```swift
public enum CapsuleStore {
  public static let appGroup = "group.com.markdickson.capsule"
  public static let snapshotVersion = 1
  public static func directory() -> URL?          // <container>/CapsuleWidgets
  public static func snapshotURL() -> URL?
  public static func ownerURL() -> URL?
  public static func coverURL(_ fileName: String) -> URL?   // nil unless ^[A-Za-z0-9._-]+$ and not starting with "."
  public static func readSnapshot() -> WidgetSnapshot?      // nil if missing, unreadable or another version
}
public struct WidgetSnapshot: Codable, Equatable { public var version: Int; public var capsules: [WidgetCapsule] }
public struct WidgetCapsule: Codable, Equatable, Identifiable { /* the keys above; ms values are Double / Double? ; state and openMode are String */ }
public enum CapsuleTime {
  public static func wholeDays(until: Date, from: Date) -> Int            // floor, never negative
  public static func liveActivityStaleDate(deadline: Date, now: Date) -> Date
  public static func duration(until: Date, from: Date) -> String          // "12 days", "3 weeks", "5 hours", "1 minute"
}
```

`liveActivityStaleDate`: more than 24 h left → 1 s after the moment the shown whole-day number changes (`deadline - wholeDays * 86400 + 1`); otherwise `deadline`. A card lives about 8 to 12 h, so it can cross at most one of these; the view therefore decides by comparing dates, never by `isStale`.

`duration`: under 1 h minutes (at least 1), under 24 h hours, under 14 days days, under 9 weeks weeks, else months of 30 days. Floors, singular at 1.

`CapsuleActivityAttributes` keeps its five attributes and gains `gradient: [String]?`. `ContentState` keeps `photoCount`, `memberCount` and gains, all optional so a card started by the previous version still decodes: `coverFile: String?`, `openMode: String?`, `opensAt: Date?`, `canAdd: Bool?`, `deadline: Date?` (overrides the attribute once edited). Nil `canAdd` means true; nil `openMode` means "unknown": claim nothing about opening.

### JS native wrappers

`modules/expo-live-activity/index.ts`

```ts
type OpenMode = 'time' | 'together' | 'both';
type LiveActivityState = { photoCount: number | null; memberCount: number | null; coverFile: string | null;
  openMode: OpenMode; opensAtMs: number | null; canAdd: boolean; deadlineMs: number };
type StartConfig = LiveActivityState & { capsuleId: string; title: string; accentHex: string; windowStartMs: number; gradient: string[] };
startLiveActivity(config: StartConfig); updateLiveActivity(capsuleId: string, state: LiveActivityState);
```
A null count keeps the running card's number on update and is 0 on start.

`modules/expo-live-activity/widgetStore.ts` (native module `ExpoWidgetStore`, same pod; no-ops off iOS)

```ts
isWidgetStoreAvailable(): boolean
beginWidgetUser(userId: string): Promise<void>        // different owner on disk → wipe first
saveWidgetCover(userId: string, url: string, fileName: string): Promise<boolean>  // true when the file is there
writeWidgetSnapshot(userId: string, json: string, keepCovers: string[]): Promise<boolean> // false when refused
clearWidgetStore(): Promise<void>                     // wipe everything, reload timelines
```
`saveWidgetCover` and `writeWidgetSnapshot` refuse when `userId` is not the current `owner`. That check is what stops a download started by one user landing after they signed out. The write skips the timeline reload when nothing changed.

### Pure TS

`src/lib/widgetSnapshot.ts`: the types, `coverFileName(capsuleId, storageKey)`, `pickWidgetRows(rows, now)`, `buildWidgetSnapshot(rows, extras, now)`.
Pick: not archived; 6 soonest dated locked, 2 `together` (or `both` past its date), 2 most recently opened.

`src/lib/liveActivityPlan.ts`: rows also carry `unlock_mode`, `owner_id`, `cover_key`, `role`; `DesiredActivity` also carries `openMode`, `opensAt`, `canAdd`, `gradient`, `coverKey`.

Links: `capsule://capsule/<id>`, `capsule://capsule/<id>/camera`, and new `capsule://create` (opens the create screen; signed out it does nothing).

### Swift, extension only

| File | Owner task | Holds |
|---|---|---|
| `CapsuleStyle.swift` | Live Activity | `colorFromHex`, `CapsuleGradient`, `CoverImage`, icons, scrims, links |
| `LiveActivityLogic.swift` | Live Activity | phase and copy, Foundation only |
| `CapsuleLiveActivity.swift` | Live Activity | views, island, `@main` bundle |
| `WidgetLogic.swift` | Widgets | selection, display state, entry dates, copy, Foundation only |
| `CapsuleWidgets.swift` | Widgets | provider, `CapsuleCountdownWidget`, `CapsuleAddPhotoWidget`, views |

`CapsuleStyle.swift` signatures:

```swift
func colorFromHex(_ hex: String) -> Color
let brandGradient = ["#FC6A5B", "#B4377F", "#3A1E7A"]
struct CapsuleGradient: View { init(hex: [String]?, cssAngle: Double) }     // CSS-angle maths; falls back to brandGradient
struct CoverImage: View { init(file: String?, gradient: [String]?, size: CGSize, cssAngle: Double = 135, scale: CGFloat = 3) }
struct CapsuleIcon: View { enum Kind { case logo, lock, open, camera }; init(_ kind: Kind, size: CGFloat) }  // template image, takes foregroundStyle
enum CapsuleLink { static func capsule(_ id: String) -> URL; static func camera(_ id: String) -> URL; static let create: URL }
```
`CoverImage` reads the file, downsamples and centre-crops it with ImageIO to exactly `size * scale` pixels (WidgetKit and ActivityKit reject images much larger than their slot, and the extension has about 30 MB), else draws the gradient. On iOS 18+ it uses `.widgetAccentedRenderingMode(.desaturated)`. `hasCover` decides which scrim is drawn.

## Live Activity copy

| Phase | Headline | Line 2 | Bar | Button |
|---|---|---|---|---|
| Adding, over 24 h | `2 days` | `left to add · 86 inside` | white, self-advancing | camera, "Add" |
| Adding, under 24 h | ticking `4:17:32` | same | same | same |
| Adding, member can't add | same | `until adding closes · 86 inside` | same | none |
| Ready (`time`, opened date passed) | `It’s time` | `318 memories are ready` / `1 memory is ready` / `Your capsule is ready` | full, #30D158 | open, "Open" |
| Closed, opens later | `Sealed` | `Adding has closed · opens Jan 3` (same day: `opens at 7:00 PM`) | full, white | none |
| Closed, `both` with a future date | `Sealed` | `Adding has closed · opens Jan 3, once you’re together` | full, white | none |
| Closed, `together`, or `both` past its date | `Sealed` | `Adding has closed · opens when you’re together` | full, white | none |
| Closed, unknown (old card) | `Sealed` | `Adding has closed` | full, white | none |
| `both` with no lock date (deadline = `opensAt`), counting down | time left | `until you can open it · 86 inside` (Island caption `until opening`) | white, self-advancing | camera, "Add" if they can add |
| `both` with no lock date, date passed (`waiting`) | `Get together` (Island `Together`) | `opens when you’re together · 86 inside` | full, white | camera, "Add" if they can add (Island: `Add photos`, else `View capsule`) |

Island: compact = cover in accent ring + accent time (`It’s time` / `Sealed` afterwards); minimal = ring; expanded = 52 pt tile, title, `86 inside · 42 people`, accent time over `left to add`, full-width white button: `Add photos`, `Open`, or `View capsule`.

**How the time's-up card ends.** iOS does not remove a stale card; it re-renders it, so the time's-up version stays on the lock screen until the app is next opened. The reconcile pass then ends it (its deadline has passed), which is right: the person is now in the app.

## Widgets

`CapsuleCountdown`: small, medium, large, accessory circular, accessory rectangular. `CapsuleAddPhoto`: accessory circular.

State at an entry's date: *opened* (state opened, or `time` and past its date), *countdown* (dated, in the future), *together* (the rest). Order: countdown by date, together, opened newest first. The hero is the first; in the small widget a capsule opened in the last 24 h goes first. Large lists the next two; with no others, the hero fills the widget.

| Surface | Countdown | Opened | Together | None |
|---|---|---|---|---|
| Small | badge lock + `86`; `2` `days`; title | badge open + `Open`; title; `124 memories to see` | badge; title; `Opens when you’re together` | logo, `Start a capsule`, `Lock photos until a day you pick` |
| Medium, large hero | badge `86 inside`; `2 days 4 hrs`; title; camera when they can add | as small | as small, plus camera | as small |
| Large rows | `Opens in 12 days` | `Open now` | `Opens when you’re together` | |
| Ring | `2` / `days`, `4` / `hrs`, under 1 h a timer | open icon | people icon | logo |
| Rectangular | lock, title, `Opens in 2 days`, bar | open icon, title, `Open now` | title, `Opens when you’re together` | `Start a capsule` |
| Add a photo | camera for the first capsule they can add to; otherwise the logo, opening the app | | | |

Under 24 h small, medium and large show one ticking timer. Zero hours is dropped (`2 days`).

Entries: now, every whole-hour change of the hero and row changes over the next 24 h, and every open / add boundary in that time; at most 30, reloading after 12 h.

Tinted and clear home screens remove the background image: white text stays, and the camera button becomes a translucent circle so its icon stays visible.

## Privacy

Snapshot and covers belong to one user id, are wiped on sign-out and when another user signs in, and the widgets reload. No RLS or database change.
