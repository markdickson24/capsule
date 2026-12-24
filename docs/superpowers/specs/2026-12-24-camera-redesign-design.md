# Camera redesign

Status: approved by Mark, 2026-12-24. No code written yet.
Figma: https://www.figma.com/design/hJmJf4jGyri1K7zsiIUCcz (idle, holding, locked, Dual)

## Why

The shutter sits right above the raised camera tab button, shots don't show where they're going, and zoom and slide-to-lock are hidden. The redesign makes these visible. The gestures stay the same.

## What Mark decided (2026-12-24)

| Topic | Decision |
|---|---|
| × button | Back to the capsule if the camera was opened from inside one, otherwise the previous tab |
| Destination | Remembered between shots until × is tapped |
| Recording limit | Ring and timer show the capsule's limit (0:30 or 2:00). Recording can run past 0:30; Preview offers trim or upgrade as now |
| Library button | Plain photo icon, no permission prompt |
| Zoom | 0.5×, 1×, 2, 5 on one combined back camera |
| Flash | Photo flash as now; phone light while recording on the back camera; hidden in Dual |
| Dual bubble | Top left in the preview and in saved photos and videos |

## Screen

- **Full screen.** The tab bar is hidden on Camera. The viewfinder is a card with 28 radius, 9:16 at full size. On short phones it shrinks so the 44pt row below it still fits.
- **Top of card:** ×, destination pill, flash. The Dual button sits under flash, only where Dual is supported, and is accent-coloured when on.
- **Bottom of card:** zoom stops (Split/PiP in Dual), shutter, hint text.
- **Below the card:** library on the left, flip on the right. Flip is hidden in Dual.
- **While recording:** ×, the pill, Dual and library are hidden. A red timer chip replaces the pill, and Split/PiP is disabled as now.
- **Slide to lock:** a track with chevrons and an open lock. Once locked, it becomes an accent-coloured closed lock and the shutter shows a stop square.
- System font, not Inter. Accent from `useTheme()`, with `onAccentColor` on top of it.

## Behaviour

- **Pill:** uses the target capsule, or the only active capsule if there is just one. Otherwise it reads "Pick a capsule after". Tapping opens the existing "Add to" sheet; choosing one capsule closes it. Preview still allows several.
- **A remembered capsule that has since unlocked** is dropped once the active list loads.
- **List fails to load:** the pill says so and retries on tap. The shutter always works.
- **Recording limit:** the owner's tier decides it, through `tierLimits.ts` and `videoCapTier`. With no capsule chosen, or while the tier is loading, it shows 2:00. Past 0:30 the ring stays full and the timer keeps counting, up to the existing 2:00 maximum.
- **Library:** same picker and error handling as `CapsuleDetailScreen.pickFromLibrary`, then Preview with the chosen capsule.
- **Unchanged:** tap, 300 ms hold, double-tap, 90 px slide to lock, flip while recording, first-run coach, hint retiring after 3 captures.

## Approaches for zoom

1. **One combined camera (chosen).** The iPhone's built-in combined back camera zooms smoothly from 0.5× to 5×, including while recording. Slightly larger native patch.
2. **Switch lenses.** Smaller patch, but the preview may pause, pinch can't reach 0.5×, and 0.5× is unavailable while recording.

Either way `expo-camera` needs a patch. On iOS it computes `maxZoom ^ zoom`, so today's 1–5× badge is wrong. The patch sets the real zoom factor and picks the combined camera when the phone has an ultra-wide lens. 0.5× is hidden on the front camera and on phones without that lens.

## What it touches

- `CameraScreen.tsx`: layout, pill, zoom stops, ring, lock track, light. The recording logic stays.
- `AppNavigator.tsx`, `CapsuleDetailScreen.tsx`, `types/navigation.ts`: hidden tab bar and where × returns to.
- `PreviewScreen.tsx`: move its capsule loading into one shared hook that the camera also uses.
- `ExpoDualCameraView.swift`: bubble position in both the preview and `composePiP`.
- `patches/expo-camera+17.0.10.patch`: zoom.
- `docs/architecture/camera-and-capture.md`, `docs/screen-style-audit.md`.

Reuse `DestinationPill`, `CapsulePickerSheet`, `previewDestination.ts`, the existing icon sets and `react-native-svg` for the ring. No new dependencies and no database changes.

## Checks

- Tier 0 tests for zoom stops and conversion, the recording limit, and where × goes.
- A component test that the remembered capsule reaches Preview.
- `npm test` and `npm run typecheck`.
- On a real iPhone, in a new build: every zoom stop for photo and video, zooming while recording, flip while recording, photo flash, video light, and Dual preview against the saved photo and video.

## Not included

Latest-photo thumbnail, light in Dual, zoom in Dual, Android Dual, and any change to video limits.

## Risks

- The combined camera could change flash, focus or video behaviour. Only a real iPhone will show this.
- Dual has not been confirmed on a device since its earlier fixes, so test it before judging the bubble change.
