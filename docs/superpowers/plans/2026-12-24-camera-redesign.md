# Camera Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the camera screen to the Figma design: full screen, destination pill, accurate 0.5×–5× zoom, recording ring, visible slide-to-lock.

**Architecture:** Decisions live in one pure module, `src/lib/cameraControls.ts`. Preview's capsule loading moves into a hook both screens use. `CameraScreen` keeps its recording logic and gets a new layout made of three small components. A `patch-package` patch gives `expo-camera` a real zoom factor on iOS.

**Tech Stack:** Expo 54, React Native 0.81, expo-camera 17.0.10, React Navigation 7, react-native-svg, expo-linear-gradient, Swift.

**Spec:** `docs/superpowers/specs/2026-12-24-camera-redesign-design.md`
**Figma:** file `hJmJf4jGyri1K7zsiIUCcz`, frames `4:5` idle, `4:63` holding, `4:128` locked, `4:184` Dual

## Global Constraints

- Branch `feat/camera-redesign`. No new dependencies. No database changes.
- Tap, 300 ms hold, double-tap flip, 90 px slide to lock, flip while recording, coach overlay and the 3-capture hint keep working. `MAX_RECORD_SECONDS` stays 120.
- System font. Accent from `useTheme()`, with `onAccentColor` on top. Recording red `#FF3B30`.
- Glass controls: 44×44, radius 22, fill `rgba(0,0,0,0.32)`, 1px border `rgba(255,255,255,0.12)`. No blur.
- Every icon-only button has `accessibilityRole="button"` and a label.
- Hooks go before early returns. Never mix native and JS drivers on one `Animated.Value`.

## Review Focus

1. **Camera permission denied:** with the tab bar gone, that screen still needs × (Task 5).
2. **The remembered capsule unlocks between shots:** it is dropped, not sent to Preview (Tasks 1, 5).
3. **0.5× then flip to front:** zoom returns to 1× and 0.5× disappears (Tasks 1, 5).
4. **The capsule list fails to load:** the shutter works and Preview still receives the remembered capsule (Tasks 1, 5).
5. **An old list response arrives after a newer one:** the newer one wins (Task 3).

---

### Task 1: Camera decisions

**Files:**
- Create: `src/lib/cameraControls.ts`
- Test: `src/lib/cameraControls.test.ts`

**Interfaces:**
- Consumes: `Destination`, `LoadState`, `capsuleSub` from `previewDestination.ts`; `limitsForTier`, `videoCapTier` from `tierLimits.ts`
- Produces:
  - `MAX_ZOOM = 5`
  - `zoomStops(min: number): number[]`
  - `clampZoom(zoom: number, min: number): number`
  - `activeStop(zoom: number, stops: number[]): number`
  - `stopLabel(stop: number, zoom: number, active: boolean): string`
  - `cameraTarget(remembered: string | undefined, load: LoadState, capsules: Destination[]): string | undefined`
  - `cameraPill(target: string | undefined, load: LoadState, capsules: Destination[], count: number | undefined, now: number): { title: string; sub: string }`
  - `recordLimit(c: Destination | undefined, userId: string | undefined, isPro: boolean, entitlementsLoading: boolean): number`

- [ ] **Step 1: Write the failing test** with these assertions, each commented with its real-world case. `lake` is a free-owner capsule owned by `u1`, opening `2099-01-04T12:00:00Z`; `ski` has a Pro owner `u2`.

```ts
assert.deepEqual(zoomStops(0.5), [0.5, 1, 2, 5]);
assert.deepEqual(zoomStops(1), [1, 2, 5]);
assert.equal(clampZoom(0.5, 1), 1);      // 0.5× then flip to front
assert.equal(clampZoom(9, 0.5), 5);
assert.equal(activeStop(1.4, [0.5, 1, 2, 5]), 1);
assert.equal(activeStop(0.7, [0.5, 1, 2, 5]), 0.5);
assert.equal(stopLabel(1, 1, true), '1×');
assert.equal(stopLabel(1, 1.44, true), '1.4×');
assert.equal(stopLabel(2, 1, false), '2');

assert.equal(cameraTarget('lake', 'ready', [lake, ski]), 'lake');
assert.equal(cameraTarget('gone', 'ready', [lake, ski]), undefined); // unlocked since
assert.equal(cameraTarget('gone', 'ready', [lake]), 'lake');         // only one active
assert.equal(cameraTarget(undefined, 'ready', [lake, ski]), undefined);
assert.equal(cameraTarget('lake', 'error', []), 'lake');             // offline
assert.equal(cameraTarget('lake', 'loading', []), 'lake');

assert.deepEqual(cameraPill(undefined, 'ready', [lake, ski], undefined, now), { title: 'Pick a capsule after', sub: '' });
assert.deepEqual(cameraPill(undefined, 'ready', [], undefined, now), { title: 'No capsule yet', sub: 'Make one for your shots' });
assert.deepEqual(cameraPill('lake', 'error', [], undefined, now), { title: 'Couldn’t load capsules', sub: 'Tap to try again' });
assert.deepEqual(cameraPill('lake', 'ready', [lake], 12, now), { title: 'Lake Weekend', sub: capsuleSub(lake, 12, now) });

assert.equal(recordLimit(undefined, 'u1', false, false), 120);
assert.equal(recordLimit(lake, 'u9', true, false), 30);  // guest's Pro doesn't count
assert.equal(recordLimit(lake, 'u1', true, false), 120); // own live Pro does
assert.equal(recordLimit(lake, 'u1', false, true), 120); // still loading
assert.equal(recordLimit(ski, 'u1', false, false), 120);
```

- [ ] **Step 2:** `npx tsx src/lib/cameraControls.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the functions.** No React Native imports. `120` comes from `limitsForTier('pro').videoSeconds`.
- [ ] **Step 4:** Run it again. Expected: `cameraControls: all assertions passed`.
- [ ] **Step 5: Commit** `feat: camera zoom, destination and limit rules`

---

### Task 2: Real zoom in expo-camera (iOS)

**Files:**
- Modify in `node_modules/expo-camera`: `ios/CameraViewModule.swift`, `ios/Current/CameraView.swift`, `ios/Current/CameraSessionManager.swift`, `build/Camera.types.d.ts`
- Create: `patches/expo-camera+17.0.10.patch`

**Interfaces:**
- Produces: `CameraView` prop `zoomFactor?: number` (1 = the main lens); `AvailableLenses.minZoomFactor?: number` on `onAvailableLensesChanged`

Without `zoomFactor` nothing changes, so the QR scanner is unaffected. Android and web ignore it and keep using `zoom`.

- [ ] **Step 1: Add the prop.** `zoomFactor: Double?` on the module, the view and the `CameraSessionManagerDelegate` protocol. When it goes between nil and a value, run `updateDevice()` on `sessionQueue`; otherwise run `updateZoom()`.
- [ ] **Step 2: Pick the combined camera.** In `updateDevice()`, when `zoomFactor` is set, the camera is `.back` and no `selectedLens` matches, use the first `.builtInTripleCamera`, else the first `.builtInDualWideCamera`, else the current default.
- [ ] **Step 3: Set the factor.** The combined camera's own 1.0 is the ultra-wide, so convert:

```swift
// Device zoom that shows the main lens at 1×.
private func mainLensZoom(_ device: AVCaptureDevice) -> CGFloat {
  guard device.constituentDevices.contains(where: { $0.deviceType == .builtInUltraWideCamera }),
    let first = device.virtualDeviceSwitchOverVideoZoomFactors.first else { return 1 }
  return CGFloat(truncating: first)
}
// updateZoom(), when zoomFactor is set:
let wanted = CGFloat(zoomFactor) * mainLensZoom(device)
device.videoZoomFactor = min(max(wanted, device.minAvailableVideoZoomFactor), device.maxAvailableVideoZoomFactor)
```

- [ ] **Step 4: Reapply after changes.** Call `updateZoom()` after the preset is set in both `updateSessionPreset` and `startSession`, or the camera can open at 0.5×. Call `enableTorch()` after `addDevice` adds an input, so the light returns when flipping back.
- [ ] **Step 5: Report the minimum.** `emitAvailableLenses` adds `minZoomFactor`, which is `minAvailableVideoZoomFactor / mainLensZoom(device)`. Update the `.d.ts` types.
- [ ] **Step 6:** `npx patch-package expo-camera`, then `npm run typecheck`. Expected: patch file created, 0 errors.
- [ ] **Step 7:** Build in the background: `npx expo run:ios`. Expected: it compiles. The simulator has no camera, so zoom itself is checked in Task 7.
- [ ] **Step 8: Commit** `feat: real zoom factor and combined back camera on iOS`

---

### Task 3: Shared capsule loading and library picker

**Files:**
- Create: `src/hooks/useDestinations.ts`, `src/lib/pickMedia.ts`
- Modify: `src/screens/app/PreviewScreen.tsx`, `src/screens/app/CapsuleDetailScreen.tsx`
- Test: `src/hooks/__tests__/useDestinations.test.tsx`

**Interfaces:**
- Produces:
  - `useDestinations(targetCapsuleId?: string, onLoaded?: (preselected: Set<string>) => void): { load: LoadState; capsules: Destination[]; counts: Record<string, number>; reload: () => void }`. It does not load by itself; the screen calls `reload()`.
  - `pickMedia(where: string): Promise<PendingMedia[] | null>`; null when cancelled or failed

- [ ] **Step 1: Write the failing hook tests**, mocking supabase as `PreviewScreen.destination.test.tsx` does:
  - `the newest reload wins`: call `reload()` twice, resolve the second with `[ski]`, then the first with `[lake]`; `capsules` is `[ski]`.
  - `a failed load reports error`: the query returns an error; `load` is `'error'`.
- [ ] **Step 2:** `npx jest useDestinations`. Expected: FAIL, module not found.
- [ ] **Step 3: Move the code.** `fetchCapsules`, `loadCounts` and the loading timeout move from Preview into the hook. Ignore responses from any request but the latest. Call `onLoaded` in the same tick as `setLoad('ready')`, so Preview never shows an unselected frame. Preview calls `reload()` on mount and passes `setSelectedIds`.
- [ ] **Step 4: Move the picker.** The picker call, its `.catch` and the asset mapping move from `CapsuleDetailScreen` into `pickMedia`, which passes `where` to `reportError`. The capsule screen keeps its photo-cap check.
- [ ] **Step 5:** `npx jest useDestinations PreviewScreen CapsuleDetailScreen`. Expected: PASS, with the existing tests unedited.
- [ ] **Step 6: Commit** `refactor: share capsule loading and the library picker`

---

### Task 4: Camera controls

**Files:**
- Create: `src/components/camera/CameraIcons.tsx`, `ZoomStops.tsx`, `RecordShutter.tsx`, `LockTrack.tsx` (same folder)
- Test: `src/components/camera/__tests__/ZoomStops.test.tsx`

**Interfaces:**
- Consumes: Task 1's zoom functions; the `icon` factory from `home/HomeIcons`
- Produces:
  - Icons `Flash`, `FlashOff`, `Flip`, `Dual`, `Split`, with path data copied from Figma nodes `2:11`, `2:15`, `2:22`, `2:26`, `2:30`
  - `ZoomStops({ zoom, min, onChange }: { zoom: number; min: number; onChange: (z: number) => void })`
  - `RecordShutter({ state, seconds, limit }: { state: 'idle' | 'recording' | 'locked'; seconds: number; limit: number })`. Drawing only; the screen keeps the gestures.
  - `LockTrack({ armed, locked }: { armed: boolean; locked: boolean })`

- [ ] **Step 1: Write the failing test:** with `min={0.5}` there are four buttons, labelled `Zoom 0.5×`, `Zoom 1×`, `Zoom 2×`, `Zoom 5×`; pressing `Zoom 2×` calls `onChange(2)`; with `min={1}`, `Zoom 0.5×` is absent; `zoom={1.4}` shows the text `1.4×`.
- [ ] **Step 2:** `npx jest ZoomStops`. Expected: FAIL.
- [ ] **Step 3: Build the four files** to these values:
  - **Zoom:** pill padding 4, gap 2, fill `rgba(0,0,0,0.32)`; stops 36×36, 13pt; the active one has fill `rgba(255,255,255,0.22)` and accent text.
  - **Shutter idle:** 84 across, white 5px ring, 66 white disc.
  - **Shutter recording:** 96 across, 5.76px ring at 30% white, red arc clockwise from the top for `min(1, seconds / limit)`, 62 red disc. Animate the arc over 1 s, linear, on the JS driver.
  - **Shutter locked:** same ring, 30 red square with radius 7.
  - **Lock track:** 120×44 glass pill, three 16px chevrons, 36 lock target. Armed fills the target with the accent. Locked is a 44 accent circle with a 20px closed lock.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: camera zoom stops, recording ring and lock track`

---

### Task 5: The new camera screen

**Files:**
- Modify: `src/screens/app/CameraScreen.tsx`, `src/navigation/AppNavigator.tsx`, `src/types/navigation.ts` (comment only)
- Test: `src/screens/app/__tests__/CameraScreen.test.tsx`

**Interfaces:**
- Consumes: everything from Tasks 1–4, `DestinationPill`, `CapsulePickerSheet`

- [ ] **Step 1: Write the failing tests.** Mock `expo-camera` with a `CameraView` whose ref has `takePictureAsync` resolving to `{ uri: 'file:///a.jpg' }`, and mock both local native modules.
  - `the chosen capsule survives a shot`: with target `ski`, take a photo; Preview gets `targetCapsuleId: 'ski'`; blur and refocus; `ski` is still in the pill.
  - `an unlocked capsule is not sent`: target `gone`, two active capsules; Preview gets `targetCapsuleId: undefined`.
  - `a failed list doesn't block the shutter`: the query errors with target `ski`; Preview gets `targetCapsuleId: 'ski'`.
  - `choosing in the sheet closes it`: open the pill, press Lake Weekend; the pill shows it and the sheet is closed.
  - `close clears the capsule and goes back`: press `Close camera`; the target param is cleared and `goBack` is called. With nothing to go back to, it navigates to `Home`.
  - `permission denied still has a way out`: `Close camera` is present.
  - `flipping resets zoom`: emit `minZoomFactor: 0.5`, press `Zoom 0.5×`, press `Flip camera`; `CameraView` gets `zoomFactor: 1`.
- [ ] **Step 2:** `npx jest CameraScreen`. Expected: FAIL.
- [ ] **Step 3: Navigation.** Set `backBehavior="history"` on `Tab.Navigator`. `CustomTabBar` returns null when Camera is the current route, after its hooks. Opening the camera from a capsule already pushes a new `Tabs` above it, so `goBack()` returns to that capsule.
- [ ] **Step 4: Destination.** The `targetCapsuleId` route param is the remembered choice. Remove the effect that clears it on blur; × clears it. Call `reload()` on every focus. The sheet and × update it with `setParams`. "New capsule" and the no-capsule pill open `CreateCapsule`. Every capture passes `cameraTarget(...)` to Preview.
- [ ] **Step 5: Zoom.** State holds the display factor, starting at 1. Pinch multiplies it by the change in finger distance. Dragging the shutter keeps today's speed: 4× of zoom over 75% of the screen height. Clamp both with `clampZoom`. Every flip resets to 1. Pass `zoomFactor={zoom}` and, for Android and web, `zoom={Math.max(0, (zoom - 1) / 4)}`. Remove the fading badge.
- [ ] **Step 6: Light.** `enableTorch={flash === 'on' && isRecording && facing === 'back'}`. Hide the flash button in Dual, and while recording on the front camera.
- [ ] **Step 7: Layout.**
  - Background `#0A0A0A`. The card starts below the status bar, has radius 28 and clips, uses `flex: 1` with `maxHeight` of width × 16/9.
  - Scrims: top 150 high from 55% black, bottom 280 high to 62% black.
  - Top bar: 16 from the sides, 12 from the top. Dual button: right 16, top 68.
  - Bottom of card, upwards: hint, shutter, then zoom stops or Split/PiP.
  - Row below the card: 18 gap, 24 side padding, library left (`ImageIcon`), flip right (`#1A1A1A`, border `#2A2A2A`).
  - The timer chip reads `0:12 / 0:30`, using `recordLimit`.
  - Hidden while recording: ×, pill, Dual, library. Hidden controls keep their space, so nothing jumps.
  - Hints: `Tap for photo · Hold for video`, `Slide right to lock · Release to stop`, `Hands-free · Tap to stop`, `Double-tap to swap views`.
  - Keep the Dual info tooltip beside the Dual button. Remove the web tab-bar padding and unused styles.
- [ ] **Step 8: Library.** `pickMedia('Camera.pickFromLibrary')`, then Preview with `source: 'camera'`. It does not count towards retiring the hint.
- [ ] **Step 9:** `npx jest CameraScreen`, then `npm run typecheck`. Expected: PASS, 0 errors.
- [ ] **Step 10: Commit** `feat: redesigned camera screen`

---

### Task 6: Dual bubble to the top left

**Files:**
- Modify: `modules/expo-dual-camera/ios/ExpoDualCameraView.swift` (`layoutSubviews`, `composePiP`)

- [ ] **Step 1: Preview.** Bubble `x = margin`, `y = 72`, which clears the top bar now that the view starts below the status bar.
- [ ] **Step 2: Saved photo and video.** In `composePiP`, `x = margin`; `y` stays `margin`. Both use this function. Update the comments that say top-right.
- [ ] **Step 3:** `npx expo run:ios` in the background. Expected: it compiles.
- [ ] **Step 4: Commit** `feat: move the dual camera bubble to the top left`

---

### Task 7: Docs and checks

**Files:**
- Modify: `docs/architecture/camera-and-capture.md`, `auth-and-navigation.md`, `infrastructure.md` (new patch), `docs/screen-style-audit.md` (tick Camera)

- [ ] **Step 1: Update the docs** to describe the camera as it now is, including the patch and why it exists.
- [ ] **Step 2:** Run `npm run test:lib`, `npm run test:components` and `npm run typecheck` together. Expected: all pass, 0 type errors.
- [ ] **Step 3:** Compare the screen with the four Figma frames, on a normal and a short iPhone.
- [ ] **Step 4: Check on a real iPhone** with `npx expo run:ios --device --configuration Release`:
  - The camera opens at 1×, and each stop matches the iPhone's own Camera app.
  - Zoom runs smoothly from 0.5× to 5×, including while recording.
  - Photo flash works at 0.5×, 1× and 5×.
  - The light works while recording, and returns after flipping to front and back.
  - A video with a flip in it plays correctly and has sound.
  - Dual photo and video match the preview, with the bubble top left.
  - × returns to the capsule when opened from one, otherwise to the previous tab.
- [ ] **Step 5: Commit** `docs: camera redesign`
