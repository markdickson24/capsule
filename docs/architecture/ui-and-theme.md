# UI, theme and shared components

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## Design System

Dark theme throughout.

| Token | Value |
|---|---|
| Primary (accent) | `accentColor` from `useTheme()` — default `#FC6A5B` (brand reddish-coral; static `#FF6B35` fallbacks remain in `StyleSheet.create` blocks; the signed-out screens use the static `#FC6A5B`) |
| Background | `#0A0A0A` |
| Surface | `#1A1A1A` |
| Border | `#2A2A2A` |
| Success | `#30D158` |
| Destructive | `#FF3B30` |
| Text primary | `#FFFFFF` |
| Text secondary | `#888888` |
| Text muted | `#555555` |
| Input placeholder | `#888888` — `PLACEHOLDER_COLOR` from `src/context/ThemeContext.tsx`; every `placeholderTextColor` uses it |

Standard border radius: 16 (cards/buttons), 12 (inputs), 10 (pills/badges).
Standard screen padding: 24px horizontal.
Tab bar height: 60px, background `#111111`, top border `#1E1E1E`.

**Text muted (`#555555`) vs. text secondary (`#888888`):** `#555555` on `#0A0A0A` is ≈2.5:1 contrast — below WCAG AA (4.5:1) for body text. **Reserve `#555555` for true decoration** (uppercase structural micro-labels like section headers, the "(optional)" annotation, divider words, icon tint on inactive/unselected elements). **Any text that's actual content the user needs to read — dates, counts, empty-state copy, hint/helper text, button labels — must use `#888888` or brighter**, which passes AA (≈5:1). When adding new muted text, default to `#888888` unless it's clearly decorative in the sense above.

**Icon-only touchables need `accessibilityRole="button"` + `accessibilityLabel`** — otherwise VoiceOver/TalkBack just reads "button" with no name. Applies anywhere the only visible content is an `Ionicons` glyph (close ✕'s, camera controls, the `⋯` overflow, swap/dismiss/decline icon buttons, etc.) — a button with a `Text` child already gets an accessible name for free and doesn't need one added. Tab labels and countdown/badge `Text` also carry `maxFontSizeMultiplier` (≈1.3) so large Dynamic Type settings don't clip these tight, fixed-height layouts.

---

## Shared pieces (use these, don't hand-roll)

- **Main button**: `src/components/MainButton.tsx`, a white pill with dark text everywhere. `tone`: `primary` | `secondary` (grey) | `destructive` (red) | `plain`; plus `loading`, `disabled`, `icon`. The accent is for selection, switches, badges and small touches, not main buttons.
- **Questions and warnings**: `ConfirmModal`, `LimitSheet`, `InfoTooltip` and `ExportProgressModal` all draw on `components/capsule/Sheet`. iOS won't open a second Modal while one is leaving: use `useAfterClose` (`capsule/SheetAfterClose.ts`) when the next thing is a sheet, picker or paywall.
- **People**: `components/profile/PersonAvatar` (photo, else initial) on `personColor(userId)` (`src/lib/personColor.ts`), one flat colour per person. Always pass the user id.
- **Text on a colour**: `onAccent(hex)` from `src/lib/accentContrast.ts`; for the user's accent, `onAccentColor` from `useTheme()`.
- **Dates**: `src/lib/dateText.ts`, "Sun, Dec 27 at 9:00 AM" (year only when it isn't this one). " · " separates different facts, never a date from its time. Lengths: `durationText(hours)`, "36 hours", "2 days". Live countdowns keep "3d 4h".
- **`src/lib/uiTokens.ts`**: `TEXT_GREY`, `MAX_FONT_SCALE` (1.3, on every `Text`), `hitSlopFor(width, height)` for controls drawn smaller than 44pt.
- **Icons**: thin outlines from `OutlineIcons`, `capsule/CapsuleIcons`, `PeopleIcons`, `entry/EntryIcons`; no new `Ionicons`.
- **Words**: open/opens/opened (never "unlock"), "locked" while closed, memories, people, "Try again", sentence case, no em dashes.

---

## Brand and the opening animation

The brand is the Signature script "C" and "Capsule" wordmark: white on coral `#FC6A5B`, or coral/white on dark. Strokes only, round caps and joins. Path data lives in `src/lib/brandPaths.ts` (exported from Figma; don't redraw). `src/components/brand/Logo.tsx` has `CapsuleMark` (decorative; heavier stroke at 24pt and below), `CapsuleWordmark` (thin below about 110pt wide) and `CapsuleAppIcon`. `LoadingBrand` shows the wordmark at `large`/`medium` and the mark at `small`, pulsing unless Reduce Motion is on.

**Screen titles** use the same handwriting through `components/brand/ScriptTitle.tsx` (Home, Alerts, Members, and every `ScreenHeader`/`FormTopBar` title). The letters are in `src/lib/scriptLetters.ts`, and only the ones the titles need are drawn: a title with a missing letter falls back to system text, so draw the letter (Figma logo kit, "Script letters") and add the title to the test. Sheets, questions, and names people type stay in the system font.

**Opening animation** (`components/brand/OpeningAnimation.tsx`): once per cold launch, a coral overlay where the C draws itself, moves left and "apsule" slides out from behind it (2800ms), then a 250ms fade.

- It is a sibling **over** the app in `App.tsx`, outside every provider (`SafeAreaProvider` draws nothing until measured, and the first frame must be coral). The navigator mounts and loads underneath; push taps and share intents give up if it isn't mounted within about 5s, so never put it in place of the navigator.
- It leaves when the animation has finished **and** the app is ready (signed out: auth settled; signed in: `AppNavigator` has its initial route), or 8s after mount regardless. State and the rule are in `src/lib/openingState.ts`. It never replays on foreground, sign-in or sign-out.
- **Anything that would show above it or expire behind it must wait** for `useOpeningHeld()` (or `openingState.isHolding()`): a `<Modal>` or system sheet presents above any view, so `JoinCapsuleConfirmHost`, `ToastHost` and the rating ask are held. A new Modal, permission prompt or timed message that can fire at launch needs the same. `LoadingBrandScreen` stays blank meanwhile.
- Everything runs on the native driver from one millisecond clock, with interpolation tables in `src/lib/openingFrames.ts`. `strokeDashoffset` can't, so the C is drawn as 48 short pieces switched on in turn, then swapped for the whole stroke. The C is laid out at 2.4x and scaled down (SVG rasterises at layout size), then swapped for a 1x copy.
- With Reduce Motion on, the finished wordmark is shown still and briefly.
- The native splash (`app.json`) is the same coral, so the handoff is invisible. iOS needs `ios.splash.image` (a transparent PNG): without an image, prebuild leaves the launch screen on the system background colour.
- Between the launch screen and React's first frame, iOS shows the root view, which React Native paints `systemBackgroundColor` (black in dark mode). `plugins/withSplashRootView.js` paints it the splash colour, read from `app.json`. The outer view in `App.tsx` is `#0A0A0A`, so that colour never shows behind the app; it commits together with the overlay.

---

## Theme System

The primary accent color is user-customizable. All app screens use `useTheme()` from `src/context/ThemeContext.tsx` — never hardcode `#FF6B35` in app screens.

```tsx
const { accentColor, onAccentColor, setAccentColor, homeLayout, setHomeLayout, accentGradient, setAccentGradient } = useTheme();
```

`ThemeProvider` wraps `NavigationContainer` in `App.tsx`. It loads `users.accent_color` **and `users.home_layout`** from Supabase on login (one query) and resets both to defaults on logout. `setAccentColor` / `setHomeLayout` update state instantly and persist to Supabase in the background.

⚠️ **Never hardcode `'#fff'` for text or icons sitting ON an accent background — use `onAccentColor`.** Pro users pick arbitrary custom colors, and white on a pale accent is invisible (white on `#FFF9C4` is **1.07:1**). Even the shipped palette failed: white measured **1.91–4.20:1** on all 10 presets, worst on teal/green/amber. `onAccentColor` comes from **`src/lib/accentContrast.ts`** (`onAccent(hex)`), which flips to near-black `#0A0A0A` when the accent's relative luminance exceeds **0.38**, and stays `#FFFFFF` otherwise.

**The threshold is 0.38, and it is deliberately NOT the widely-copied 0.179.** That constant (used by `polished`'s `readableColor`) is the luminance where contrast-with-black equals contrast-with-white, so it *maximizes the WCAG ratio* — a different goal than legibility. At 0.179, **seven of the ten presets flip to dark text, including the brand coral**, changing every primary button in the app. 0.38 comes from [Andrew Somers (Myndex)](https://gist.github.com/Myndex/e1025706436736166561d339fd667493), author of APCA and lead of WCAG 3's contrast work: *"0.38 Y is about middle contrast for TEXT under averaged, typical conditions."* It flips exactly the three unreadable presets plus any pale custom color, and — unlike a naive "always use dark text" fix — correctly **keeps white on dark custom colors** like navy. Luminance uses the simple 2.2 gamma that 0.38 is calibrated against, not WCAG's piecewise curve (they agree to ~0.005 for real colors anyway; the threshold is what matters). `contrastRatio()` in the same module *is* WCAG-correct and exists for tests/reporting only — it never makes the flip decision.

⚠️ **Known-open:** the seven presets that keep white still sit at **2.84–4.20:1**, under AA's 4.5. This fixes unreadability, not compliance — a deliberate product call to preserve the brand look (see HANDOFF's button-contrast item). Not a bug to "fix" by lowering the threshold without that decision being revisited.

Two call-site rules. **Conditionally-accent surfaces** (mode chips, selected capsule chips, upvote pills, invite tabs) must gate the override on the same condition as the background — they sit on a dark surface otherwise and must stay white. **Components that receive `accentColor` as a prop** rather than from the hook (`MemberBubble` in `GroupDetailScreen`, the `RecurrenceAnchorPicker` sub-components) call `onAccent(accentColor)` locally instead of growing their prop signatures. Bare accent surfaces with no content on them (tab underline, progress dots, the profile hero glow, the export progress bar) need nothing.

When an `accentGradient` is set, `onAccentColor` decides on the gradient's **lighter stop** (`onAccentForGradient`) — text has to stay readable at the accent's lightest point, and `accentColor` only tracks the *first* stop, so the solid path alone would under-report how light the surface actually gets.

**Accent gradients (Pro cosmetic).** `accentGradient: [string, string] | null` (from `users.accent_gradient`, parsed via `parseGradient`/`serializeGradient` in `src/lib/accentPresets.ts`) — null means solid, the default for everyone. `setAccentGradient(g)` also writes `accent_color = g[0]` in the same update so the app-wide solid token stays coherent for every screen that only reads `accentColor`; picking a plain solid via `setAccentColor` clears `accentGradient` back to null. **`src/lib/accentPresets.ts`** is the source of the palette: `ACCENT_PRESETS` (10 solids, free for everyone) and `ACCENT_GRADIENTS` (6 two-color pairs, Pro-only). `SettingsScreen`'s Appearance section shows the preset swatches to everyone; the custom `<ColorPicker>` and the gradient swatches are gated behind `isPro` (a locked row + `proGateHit` for non-Pro, same pattern as the other tier gates — see "Monetization"). **Grandfathered, never reset:** there's no migration or trigger that touches an existing `accent_color`/`accent_gradient`, so a user who set a custom color before this shipped (or a downgraded former-Pro user) keeps it. **`src/components/AccentSurface.tsx`** is a drop-in replacement for an accent-colored `View`: renders a `LinearGradient` when `accentGradient` is set, else the solid `accentColor` `View`. Used on the camera tab button (`AppNavigator`'s `CustomTabBar`); everywhere else in the app still reads solid `accentColor` directly, by design (a gradient on every accent-colored element would be visual noise, not a coherent theme).

**No flash of default orange on launch.** `accentColor`/`homeLayout` used to start at their hardcoded defaults and only update once the Supabase fetch resolved inside a `useEffect` (which runs after first paint) — so every launch briefly rendered the wrong color. Fixed with a persistent per-user cache (`cap_theme_v1:<userId>`), mirroring `sessionStore.ts`'s `readWebSessionSync` pattern:
- **Web:** a synchronous `localStorage` read feeds the `accentColor`/`homeLayout` `useState` lazy initializers directly — since `sessionStore.get()` is already synchronously populated at module load on web, this seeds the real cached color before the very first render, so there's no flash at all.
- **Native:** session restore is async, so the user ID isn't known that early. `loadPrefs` instead does a fast local `AsyncStorage` read (no network, single-digit ms) before the Supabase fetch, applying the cached color almost immediately rather than waiting on the network round-trip.
- `setAccentColor`/`setHomeLayout` write through to this cache too, so a manual change is also available instantly on the next launch. Only fixes it from the *second* launch onward per user — the very first launch after a fresh sign-in has nothing cached yet.

**Home layout preference** (`homeLayout: 'list' | 'grid'`) — no longer read: Home is a single list. `users.home_layout`, its grant and the `ThemeContext` plumbing stay because older installed builds still use the toggle.

**Home ("Countdown" layout)** — `HomeScreen` composes presentational pieces from `src/components/home/`: `HomeHeader`, `StatusTray` (rings: invites, locked, opened), `NextUnlockHero` (paged card per locked capsule, max 5), `CapsuleRow`, then Groups and Archived (same filled card as `CapsuleRow`, covers from `useCapsuleCovers` once the section is open). A failed capsule query keeps the list on screen; with nothing to show it offers Try again. The hero's empty card stands alone (`first`), and only after a query succeeds with no capsules. Around an unlock Home refetches by itself (`src/lib/unlockPoll.ts`): just after the date, then every 15 s for at most 5 minutes, archived capsules left out, since a `both` capsule can stay overdue for ever. Figma: `jIAohFU4kGB4SSBaCmu8IF`, frame `4:55`.
- **Data** comes from `useHomeCapsules()`; every label, order and progress rule is a pure function in `src/lib/homeCapsules.ts` (Tier 0 tested) over the shapes in `src/lib/homeTypes.ts`.
- **Phases:** `upcoming` (before `contribution_start_at`), `countdown`, `together` (proximity) and `opened`. A `together` capsule's `unlock_at` is a placeholder and must never reach a label.
- **Colours:** a capsule without a picture shows the gradient `paletteFor(id)` picks from its id (see Capsule covers). It is the same everywhere and does not follow the user's accent; progress arcs, "Join" and urgent countdowns do.
- **Locked contents:** the hero's "N memories inside" uses `capsule_media_count`. Media rows and signed URLs are requested only for `unlocked` capsules: `thumbnail_key`, or the original photo for uploads that predate thumbnails.
- **Invites:** tapping an invite ring opens the `JoinCapsuleConfirm` sheet. Home never writes membership itself.
- **Clocks:** the list ticks per minute (`useNow`); the hero has its own clock that goes per-second in the last day, so the list doesn't re-render every second.
- **Self-refresh at unlock:** an effect on the raw rows wakes at the soonest `unlock_at` (within 24h) and re-checks every 15s, because the cron flips `status` up to ~60s late. The `AppState` foreground refetch covers longer absences.

**The signed-out screens (Welcome, Log in, Sign up) use the static `#FC6A5B`** — no user is loaded at that point.

**For StyleSheet.create():** keep `#FF6B35` as a static fallback in style definitions. Apply `accentColor` as an inline override in JSX: `style={[styles.btn, { backgroundColor: accentColor }]}`.

---

## iOS / Web Layout Gotchas

- **Never use percentage widths (`width: '33.33%'`) inside a ScrollView on iOS** — they compute to 0. Use `flex: 1` + `aspectRatio`.
- `expo-file-system` APIs (`getInfoAsync`, `uploadAsync`) are native-only — always guard with `Platform.OS !== 'web'`. Use `expo-file-system/legacy` import path.
- `Alert.alert` does not work reliably on web — use inline error state rendered as `<Text>` for errors, and `<ConfirmModal>` (`src/components/ConfirmModal.tsx`) for confirmation dialogs. A multi-button `Alert.alert` silently no-ops on web, so any action gated behind its callback never runs.
- `DateTimePicker` with `display="spinner"` renders the native iOS wheel picker. Use `Platform.OS === 'web' ? 'default' : 'spinner'` for cross-platform.
- Import `SafeAreaView` from `react-native-safe-area-context`, never from `react-native` (the latter is deprecated). For normal screens the provider is supplied by React Navigation's `NavigationContainer`, so no explicit `SafeAreaProvider` is needed. **Inside a React Native `<Modal>` it IS needed** — a `Modal` renders in a separate native view hierarchy the outer provider can't reach, so `SafeAreaView` returns zero insets and content slides under the notch. Wrap the modal's content in its own `<SafeAreaProvider>`.
- **`KeyboardAvoidingView` is broken on iOS under the New Architecture** (this app has `newArchEnabled: true`) — it silently fails to move its content, leaving the input **under the keyboard**. This bit BOTH caption fields (a plain screen *and* a modal). **Don't use `KeyboardAvoidingView`; track the keyboard height yourself** and apply it as an offset: `Keyboard.addListener('keyboardWillShow'/'keyboardWillHide', e => setKbHeight(e.endCoordinates?.height ?? 0))` (use `keyboardDidShow/Hide` on Android), then lift the bottom bar/panel by that height — `transform: [{ translateY: -kbHeight }]` on `PreviewScreen`'s caption panel, or `paddingBottom: kbHeight` on a full-height `justifyContent:'flex-end'` overlay for `CapsuleDetailScreen`'s `MediaViewerModal` caption editor. (The modal case is doubly bad: KAV also can't measure its frame origin inside a `<Modal>`'s separate window — but the manual-height approach handles both.) Any new text field near the bottom of the screen needs this pattern, not KAV.

---

## Sign-in screens (`src/components/entry/`)

Welcome, Log in, Sign up and Reset password. Figma: `FVEDvBfaBo6cZ3ywlTbIRB`, sections `23:2`, `23:305`, `23:1082`, option B.

- **Welcome** is a full photo with a sample capsule counting down on it ("Sam & Jo's Wedding"). The sample is made up: `src/lib/entrySample.ts` (Tier 0 tested) works out its date from today, always a few days ahead.
- **Log in and Sign up are sheets over the same photo** (`EntrySheet` + `EntryBackdrop`). They are routes that fade in while the sheet slides up, and they `replace` each other, so closing always lands on Welcome. Forgot password, "link sent" and the email code swap the sheet's contents in place.
- `EntrySheet` is a plain view, **not a Modal**. It tracks the keyboard itself, scrolls when it doesn't fit, and drags closed only when it gets an `onClose` (not on the code step or Reset password). Tapping the photo only drops the keyboard, so typed text isn't lost.
- **The photo is a stand-in.** `assets/entry/welcome.jpg` is a drawn picture and `entryPhoto.ts` is the only file that names it; see `assets/entry/README.md` to swap it.
- On screens under 740pt high Welcome drops its lock tiles.

---

## Onboarding (`OnboardingScreen`)

A 4-step personalized flow ("Onboarding v2" — full design rationale in `designs/ONBOARDING_V2.md`) that runs after new sign-ups. Gated by `users.onboarded_at`:
- AppNavigator first checks a **local flag** (`sessionStore.wasOnboarded(userId)`, an `AsyncStorage` boolean keyed per user — see `markOnboarded`/`wasOnboarded` in `src/lib/sessionStore.ts`). If set, routes straight to `'Tabs'` with **no network round-trip** — this used to block first paint on every launch behind a `users.onboarded_at` query (up to a 5s timeout). The flag is written the moment a `users.onboarded_at` query confirms `true`, and again when the wizard itself completes.
- If the local flag isn't set (first launch, fresh install, or genuinely not yet onboarded), falls back to the original behavior: queries `users.onboarded_at`. If null → `initialRouteName = 'Onboarding'`. Otherwise → `'Tabs'` (and the local flag gets written for next launch). On query error or 5s timeout, falls through to Tabs (don't strand the user).
- `users.onboarded_at` remains the server source of truth — the local flag only exists to skip the round-trip for returning users; nothing in the app currently un-sets `onboarded_at`, so a stale-true local flag isn't a real-world risk.
- `saveProfile()` writes `display_name` + optionally `avatar_url` and stamps `onboarded_at = now()`, then calls `sessionStore.markOnboarded(userId)` followed by `setTourPending()` (arms the new-user coach-mark tour — see "New-User Tour" below). It runs at the end of step 2 ("Create my capsule" and "Skip for now") — so a user killed mid-wizard before that re-enters it, and one who finished step 2 never does.
- Exits use `navigation.replace('Tabs', …)` (no back stack to the wizard). Bio and accent color are **not** collected here anymore — they live in Edit Profile and Settings.

Figma: `8Jo0d1063qm5Li24aoMgaX`, Final `15:419`. The screen holds the state and all saving; the steps are in `src/components/onboarding/`. Copy comes from `src/lib/onboardingMoments.ts` (title seeds, date chips, invite nudges per `OccasionKey`), pure rules from `src/lib/onboardingFlow.ts` (Tier 0 tested). The background gradient follows the picked moment.

1. **Name + photo.** Display name required (max 30). The photo upload **starts in the background the moment it's picked** (`avatarUrlPromise`), so a failure isn't discovered at finish time; `resolveAvatarUrl()` awaits it, retries once, and degrades to a toast. Titled "What's your name?". Until there is a name or a photo the face is a person icon; then it is `PersonAvatar` on the person's own colour. One line says this is how friends see you.
2. **Moment and capsule together.** A rail of six moment cards over a live capsule: name (the pencil renames it), "Opens in" countdown, the date, date chips. Wedding is picked to start with. The name is also the free-text box: **typed words are used verbatim** and always beat the seed. Typing before tapping any moment switches it to `general`; a tapped moment stays. "Create my capsule" and "Skip for now" stay pinned under the scrolling part, so a short screen still shows them. "Pick my own date" opens `OpenDateSheet` (quick picks, `MonthGrid`, `TimeRow`). "Create my capsule" runs `saveProfile()`, then `create_capsule_with_owner(...)`, then `set_default_superlatives` best-effort: always `owner_preview_locked: true`, `unlock_mode: 'time'`, 48h voting. A ref stops a second tap making a second capsule. "Skip for now" saves the profile, then calls `requestPushPermission` directly (it never reaches step 3) before replacing to Home.
3. **Notifications** (forward-only, only after a capsule was created). Asks whether they want to know when the capsule opens, over a preview of the two pushes with its name (close to the server's wording); "Yes, notify me" calls `requestPushPermission`, "Maybe later" sets the `cap_notif_reprime:<userId>` flag. On web the button only says "Sounds good".
4. **Sealed** (forward-only). `haptics.success()`, a "Locked" pill, the capsule's title, a live "Opens in" countdown, the moment's invite nudge, and four ways on: **Invite people** (`Share.share` of the https join link; on failure or web it opens the capsule), **Add the first photo** (Camera tab), the Discord link, or "Take me home". Under 740pt high the lock tiles are left out so all four fit.

---

## New-User Tour

A one-time coach-mark walkthrough for new users, run once after onboarding completes. Custom-built (no third-party tour library) so it works identically on web and native with no SVG dependency.

- **`TourProvider`/`useTour`/`useTourTarget`/`measureNode`** (`src/context/TourContext.tsx`) — the engine. Mounted in `App.tsx` inside `ThemeProvider` → `SafeAreaProvider`, as a sibling wrapping the navigator. Holds the current step list + index, a registry of target ids → measure refs, and drives `navigationRef` to switch screens between steps. Elements opt in via `useTourTarget(id)`, a callback ref that registers/unregisters itself with the provider on mount/unmount.
- **`TourOverlay`** (`src/components/TourOverlay.tsx`) — renders four dim panels around a `measureInWindow` rect (top/bottom/left/right of the spotlighted element) plus a tooltip card with title/body/Next/Skip. No SVG mask — just four positioned opaque `View`s, so it's identical on web and native.
- **`buildTourSteps(ctx)`** (`src/lib/tourSteps.ts`) — pure, unit-tested step-list builder (no React/RN imports). Two branches: `hasCapsule` → full walkthrough (`capsule-card` → `CapsuleDetail`'s `capsule-countdown`/`-add-media`/`-invite`/`-awards` → back to Home's `home-scan`/`tab:Camera`/`tab:Notifications`/`tab:Profile` → finish); no capsule → shorter join-first path (`home-scan` → `tab:Create` (optional) → `tab:Camera`/`tab:Notifications`/`tab:Profile` → finish). The in-capsule stops target what a **freshly-created, still-locked** capsule actually shows — no post-unlock awards sheet, since a brand-new user's first capsule is always locked.
- **Target ids** — tab bar: `tab:Camera`, `tab:Create`, `tab:Notifications`, `tab:Profile` (`CustomTabBar` in `AppNavigator.tsx`); Home: `home-scan`, `capsule-card`; CapsuleDetail: `capsule-countdown`, `capsule-add-media`, `capsule-invite`, `capsule-awards`. A target that never mounts/measures (e.g. a screen size where an element is offscreen) auto-skips its step rather than hanging.
- **`waitForTarget`** (`src/lib/waitForTarget.ts`) — pure, unit-tested poll loop the provider uses to wait for a newly-navigated screen's target to register before spotlighting it (handles the cross-screen nav timing, since `navigationRef.navigate()` doesn't resolve when the destination has finished mounting). A view still springing in measures at its starting size, so `HomeScreen` waits `ENTRANCE_SETTLE_MS` before it consumes the pending flag and starts the tour. A step whose content runs to the edges of its view sets `pad` in `tourSteps.ts`.
- **Trigger + persistence** (`src/lib/tourStorage.ts`, `AsyncStorage`, per-install — mirrors `cap_camera_coach_seen`): `OnboardingScreen.saveProfile()` calls `setTourPending()` right after `sessionStore.markOnboarded(userId)` — the true completion point every exit path (create-capsule and every skip-to-Home) hits. `HomeScreen` consumes the flag once on load (`consumeTourPending()`, read-and-delete) and starts the tour only if `cap_tour_seen` isn't already set. `markTourSeen()` is called on finish (last step's Done) or Skip, so the tour never runs twice for the same install.

---

## Post-Unlock Rating Prompt

An unlock is the app's peak moment, so it's the only time Capsule asks for an App Store rating. Native only (every entry point no-ops on web).

- **Decision** (`src/lib/reviewPrompt.ts`, pure, Tier 0 tested): `decideReviewPrompt({ state, unlockedIds, now, blocked })`. A capsule triggers only if the user **opened it while unlocked** (`markViewed`) and it isn't in `handled`. On the first run, every already-unlocked capsule becomes the `handled` baseline, so users who update with old unlocked capsules aren't asked for them. At most one ask per `REVIEW_COOLDOWN_MS` (120 days), `REVIEW_MAX_PROMPTS` (3) per user lifetime, on top of iOS's own 3-a-year cap. An unlock that lands during cooldown or after the cap is consumed (marked handled), so it never fires months later. While `blocked`, the candidate is kept for the next Home visit.
- **Persistence** (`src/lib/reviewPromptStore.ts`): JSON in AsyncStorage at `cap_review_prompt:<userId>` (per user, so another account on the device has its own baseline). Read-modify-writes are serialized on one promise chain. `CapsuleDetailScreen` calls `recordUnlockedView(userId, capsuleId)` whenever it shows an unlocked capsule.
- **Trigger** (`HomeScreen`): a `useFocusEffect` waits 1.2 s after Home settles, then calls `evaluateReviewPrompt`. It's blocked while the tour is `active`, while the tour-pending flag is set (`tourPending()` peek), and for the rest of the first Home visit after onboarding (`reviewBlockedRef`, set when `consumeTourPending()` returns true and cleared on blur). That visit comes right after the notification permission prompt.
- **UI**: none of our own. An eligible visit calls `requestNativeReview()` (`expo-store-review`: `hasAction()`, then `requestReview()`) straight away. There's no "Enjoying Capsule?" pre-prompt, because Apple discourages filtering who sees the rating sheet. The cooldown starts at the request, even if iOS decides not to show its sheet (its own 3-a-year limit).

---

## Settings Screen (`SettingsScreen`)

`ScreenHeader` plus `ListCard`/`ListRow` groups (`src/components/ListCard.tsx`), in order: Capsule Pro, Appearance, Privacy, Support and legal, Community, Account, version footer. Figma: `DGGOeDNB57FYCVdkS1Fen9`, frame `6:159`.

**Appearance is tier-aware.** The preset swatches (`ACCENT_PRESETS`) are always shown and apply on tap (`setAccentColor`); nothing is written without a tap, and a saved color that isn't a preset selects none. Pro users also get a collapsed "Custom color & gradients" row that expands to the shared `<ColorPicker>` (previewed locally, written only by **Apply**) and the gradient swatches (`setAccentGradient` on tap). Free users see one locked row that calls `proGateHit`. Neither shows while entitlements load.

**Sign out** lives here, behind `ConfirmModal`. It calls `signOutThisDevice()` (`src/lib/signOut.ts`): `signOut({ scope: 'local' })`, so other devices stay signed in, and only once that succeeded `clearPushToken`, with the session's last access token. A failed sign-out leaves the account and its notifications as they were. **Delete my account** opens its own `Sheet`.

**Capsule Pro section** (native-only, `Platform.OS !== 'web'`) — reads `isPro` from `useEntitlements()`. Non-Pro: "Upgrade to Capsule Pro" (`presentPaywall()`) and "Restore purchases" rows (`restorePurchases()`, toasts the result). Pro: a "Manage subscription" row (`presentCustomerCenter()` — the RevenueCat-hosted manage/cancel/refund UI) instead. The Pro pitch line here is capability-only ("Unlimited capsules, longer videos, recurring groups, bigger capsules, and one-tap capsule export") — no full-res/original-quality claim; see "Monetization" for the full purchase stack.

**Community section** — three `ListRow`s (`openLink`) to the Discord invite, Instagram, and TikTok, with each app's real logo (Discord from FontAwesome6; Ionicons ships its old one). The URLs live in **`src/lib/communityLinks.ts`** (`DISCORD_URL`/`INSTAGRAM_URL`/`TIKTOK_URL`) — the single source of truth, also used by Onboarding step 4's "Join our Discord community" link. Update a handle there and both surfaces follow.

---

## Profile Screen (`ProfileScreen.tsx`)

Your own profile as a photo timeline. Figma: `DGGOeDNB57FYCVdkS1Fen9`, frame `6:8`. Pieces in `src/components/profile/`, data in `src/hooks/useProfileTimeline.ts`, every rule in `src/lib/profileTimeline.ts` (Tier 0 tested).
- **Header:** avatar, name, plain PRO badge, bio, gear → Settings; "Edit profile" and "N friends" buttons. Blocked people are left out of the count and faces. A failed friends query shows "Friends", never 0.
- **Sealed card** (the "Countdown" switch in Edit profile): the soonest dated locked capsule you haven't archived, counting to `unlock_at` even before contributions start. With only proximity capsules locked it shows no date, because their `unlock_at` is a placeholder. The count is `capsule_media_count` (videos included).
- **Timeline:** one section per opened capsule, archived ones included, newest `unlocked_at` first, 10 capsules per page. The month heads its first section, with the year when it isn't this year. Media rows are requested only for `unlocked` capsules.
- **`users.show_sealed_countdown` / `show_memories_timeline`** hide those sections on your own profile only. `PublicProfileScreen` shows neither.
- The `profile` cache entry holds the row and friends, tagged with the user id; other screens invalidate it.

**`EditProfileScreen`** (route `EditProfile`, frame `6:107`) edits name, photo, bio (one paragraph: the field grows, line breaks become spaces) and the two switches, all written by Save. `usePreventRemove` asks before discarding changes and blocks leaving mid-save. Form rules: `src/lib/profileForm.ts`; upload: `src/lib/uploadAvatar.ts`.

---

## ColorPicker (`src/components/ColorPicker.tsx`)

Controlled component. Props: `{ value: string; onChange: (hex) => void; originalValue?: string }`. Internals:
- 2D saturation/brightness panel: two stacked `LinearGradient`s (white→hue horizontal, transparent→black vertical)
- Hue slider: full-spectrum `LinearGradient` strip
- Touch via `onStartShouldSetResponder` / `onResponderMove` — `locationX`/`locationY` from `nativeEvent` are relative to the touched view (no page coordinate math needed)
- Hex input for precision — updates the HSV state on valid 6-char hex
- Exports `hsvToHex(h, s, v)` and `hexToHsv(hex)` for callers that need raw conversions

---

## ConfirmModal (`src/components/ConfirmModal.tsx`)

Cross-platform confirmation sheet — **use instead of `Alert.alert` for any confirm/cancel decision**, because a multi-button `Alert.alert` silently no-ops on web (the destructive action gated behind its callback never runs).

Controlled component. Props: `{ visible, title, message, confirmLabel?, cancelLabel?, destructive?, loading?, onConfirm, onCancel }`. Renders the shared `Sheet` with stacked `MainButton`s and keeps its last words while it slides away. `destructive` makes the confirm button red; `loading` shows a spinner, disables both buttons and locks the sheet. The caller owns the `visible` state and the async work — keep `visible` true and `loading` true while the action runs, then close. Used for delete confirmation in `CapsuleDetailScreen`.

---

## Date and option sheets (`src/components/create/`)

Create and Edit capsule share three sheets. Each date sheet edits a copy, commits with its white button (`CreateButton`, the look of `MainButton` with a rolling label), and uses `MonthGrid` + `TimeRow`.

- **`DateSheet`** ("When does it open?"): mode tabs, suggested dates for the occasion, calendar, time. Edit passes `toDraft(form)`, so it gets the general suggestions, plus the saved value ("Now set for ...") and who a new date affects.
- **`UploadDateSheet`** ("When do uploads open?" / "close?"): a no-date choice ("Right away" / "When it opens"), noon suggestions, calendar, time. Rules are `uploadSuggestions` and `uploadDateProblem` in `src/lib/createFlow.ts`.
- **`OptionsSheet`** ("More options"): the timeline, surprise mode (a switch on Create, a footnote on Edit), live countdown and awards voting. Voting is typed in days, 1 to 30; a saved value that isn't whole days stays until something is typed. A timeline row closes the sheet and opens its date sheet; the screen brings More options back afterwards (`useAfterClose`, since iOS can't stack Modals).
- **Default date on Create:** tonight at 11:59 PM (`defaultUnlockTonight`), or the moment's first suggestion.

---

## Animations (`src/lib/animations.ts`)

Reusable entrance animation hooks using the built-in `Animated` API (no `react-native-reanimated`).

- `useFadeIn(delay?, duration?)` — opacity 0→1
- `useSlideUp(delay?, duration?)` — opacity 0→1 + translateY 20→0
- `useListItemEntrance(index, baseDelay?)` — staggered fade+slide for list items (60ms per item, caps at index 8)

All three hooks use `useIsFocused()` from React Navigation, but only play the entrance animation **once per screen instance** (a `hasAnimatedRef` guard) — on the first focus after mount. On every subsequent re-focus (e.g. switching tabs back to an already-mounted screen), values snap directly to their final state instead of resetting and replaying; data from `useCachedFetch` is typically already instant on a re-focus, so replaying a ~300–780ms entrance animation on top of it just made already-fast navigation look slow. A genuine unmount+remount (e.g. pushing a new stack screen) still gets the full entrance animation, since `hasAnimatedRef` lives with the component instance.

**Rules of Hooks:** these hooks must be called before any early returns (e.g. `if (loading) return <Skeleton />`). Moving them after an early return causes "Rendered more hooks than during the previous render" errors.

### Springy motion (`src/lib/motion.ts`)

Used by Home, the capsule screen, the create flow and the tab bar. Transform/opacity on the native driver only, so JS work can't make it stutter; every helper jumps to the end state when the system's Reduce Motion is on.

- `PressableScale` (`src/components/`) replaces `TouchableOpacity`: squashes on touch, springs back, light haptic. Pass `haptic={false}` when the handler plays its own. `usePressScale` is the hook behind it.
- `useEntrance(index, { y, scale, enabled })` springs in once on mount. In a list, pass `enabled: false` for rows mounted by scrolling; a delayed entrance there shows as gaps.
- `RollingText` rolls text when it changes (countdown digits, sort label).
- `useReorderSlide(index, step)` slides a list row to its new place. Don't use `LayoutAnimation` near these: it animates every view in the commit and left the sort label stretched or stuck.
- `ProgressArc` draws Home's rings from two rotating half-rings, because SVG's `strokeDashoffset` can't use the native driver.
- The hero's per-second clock lives inside its `Countdown`, so a tick re-renders digits, not cards. Page scale and dots follow the scroll position natively.
- `CreateMenu` fans out of Home's + button (New capsule / New group / Scan QR code). It redraws the + at a position mirroring `HomeHeader`'s fixed layout: change both together.
- Start a native animation in `requestAnimationFrame` when the same render adds the views it moves; started in the effect, it runs ahead of them. Don't put a plain `opacity` on a view whose opacity is animated natively: it is ignored.
- A value set with `setValue` while its screen is hidden is lost. Use a 1ms timing (`CapsuleMorph` does, or the app stays shrunk after a delete).
- A selected tab's underline always takes its space (scaled to 0 when unselected), so icons don't jump.

### Opening a capsule (`src/components/CapsuleMorph.tsx`)

Tapping a capsule card opens it like an album: the page steps back and dims while the card's picture grows into the capsule screen's full-bleed hero. Back reverses it. Used by every card: Home (hero, rings, rows, archived), Profile, public profiles and groups. Alerts, links and QR codes use the normal push.

- `CapsuleMorphHost` is a decorative layer above the stack. `capsuleMorph.open()` starts loading the capsule (`prefetchCapsule`), then pushes the real screen, unanimated (`fromCard` param), only once the layer covers the display, so mounting can't stutter the motion and two pages never show through each other. The screen calls `capsuleMorph.arrived()` once laid out; a timeout covers a missed call.
- Each card passes a `MorphOrigin`: the view, its radius, colours, picture and glyph. `face` (its text and buttons) and `veil` (its background) travel with the picture and fade as it grows; `shown` hides the real card meanwhile, so there is never a second one to switch to. A card outside the tab pages passes `pushed`.
- Going back, the card is measured again after the swap, and the layer goes when the spring lands, not on a timer. While the page is stepped back React Native reports it at 93%, so `unscaled` corrects the rect.
- Tab pages with capsule cards use `TabSafeArea`, not `SafeAreaView`, which re-measures while the page is scaled and makes everything jump 30pt.
- `HeroImage` is drawn by both the layer and the screen, at the size from `src/lib/capsuleHero.ts`. The screen keeps the card's picture after landing (`capsuleMorph.look`), because swapping it would be a visible jump.
- `capsuleMorph.close()` takes the look the screen shows **now**: a photo can load, a cover can change or the capsule can unlock after the card was tapped.
- The growing window is four nested clipping boxes moved by transforms (`src/lib/morphMath.ts`, unit-tested), so the corners stay round without animating size.
- Once open, the screen sets its `animation` back to `'default'`: any other value makes iOS's swipe-back stop following the finger.
- Under Reduce Motion the screen is swapped in with no movement.
- `Enter` settles the capsule's contents in as one group (off during the tour, which measures its targets). `Late` holds loading placeholders back so a fast load doesn't flash them. Anything that changes the header's height must be settled before that, or it pushes the photos down.

### Creating a capsule (`src/components/create/StepTransition.tsx`)

The picked moment card grows into the Details preview card and back, using the same clipping boxes as `CapsuleMorph`; the real cards are hidden while the copy moves. People slides in from the side. A change made mid-motion crossfades instead, since nothing is where it will measure. On Sealed, Done opens the capsule through `capsuleMorph.open` with `pushed`. Reduce Motion: a 0.2s fade.

### Capsule sheets (`src/components/capsule/Sheet.tsx`)

Every sheet on the capsule screen and in the create flow uses `Sheet`: it springs up with Home's motion, follows a drag from its header, and unmounts only once it is off screen.

- It travels its own measured height, not the screen's (a short sheet would cross its visible part in three or four frames). The slide starts once the Modal is up and the height is known. Closing is a spring (`SPRING.leave`) that keeps the finger's speed, and the dimming follows the sheet, drags included.
- When its contents change height (friends loading, the QR code), the top edge glides to the new place. This happens in a layout effect; `onLayout` is too late and shows a jump.
- `locked` blocks closing (scrim, X, drag, back) while something is working.
- Menu rows go in one list with a `SheetDivider` between each, no extra gap; `SheetRow` is 64pt with or without a second line.
- iOS shows one Modal at a time. Open the next one from `onClosed` (`useAfterClose`), or draw it in `overlay`.
- It mounts its own `ToastHost`, since a Modal covers the app's.
- Icons on the screen are a constant 2pt stroke; icons inside sheets scale with their size.

### Switching tabs (`src/navigation/TabScene.tsx`)

Tabs move a little from their side. Camera is instant. The move starts in the layout effect of the commit that shows the screen and eases out from full speed; started any later, or on a spring, the screen visibly sits off to one side first. Its reset waits until the screen is well hidden, for the same reason. Never fade a whole screen here: what shows through is the navigator's background. `NavigationContainer` in `App.tsx` gets a dark theme for the same reason (the default one is white and flashed).

**Screen transitions** configured in `AppNavigator.tsx`:
- CapsuleDetail: `CapsuleMorph` from a capsule card, default otherwise
- CreateCapsule: `slide_from_bottom`, no swipe back
- Tabs/Onboarding: `animation: 'fade'`
- Preview: `animation: 'none'` (instant camera preview)
- All others: default `slide_from_right`

---

### Share to story (`src/components/share/`)

`ShareStoryModal` is a Modal like the media viewer, so it can open over the capsule and, through `AwardsSheet`'s `overlay`, over the awards sheet.

- `StoryCard.tsx` draws the cards and stickers for both the preview and the export. Every length is in points on a 360x640 card, multiplied by `k = width / 360`, so it is sharp at any size.
- The captured copy is a separate full-size instance behind an opaque layer (off screen it can capture blank), saved at 1080x1920: JPEG cards, transparent PNG stickers.
- The card's coral is the fixed brand coral, never the user's accent: the image represents Capsule.

---

## Capsule covers

Wherever a capsule is drawn as a gradient, its photo shows instead when there is one; the gradient is only the fallback. `useCapsuleCovers(rows)` (rows: `id`, `owner_id`, `cover_key`, `status`) returns signed covers by capsule id, and `CapsuleCover` draws one, falling back to the gradient if the image fails to load. The choosing rules are in `src/lib/coverChoice.ts`.

```tsx
const covers = useCapsuleCovers(rows);
// per row; the caller's style sets size and radius
<CapsuleCover capsuleId={row.id} cover={covers[row.id]} scrim={row.status !== 'unlocked'} style={styles.tile}>
  {glyph}
</CapsuleCover>
```

The owner's cover wins (hidden if the owner is blocked). An opened capsule without one uses its newest photo; a locked one never does. People who haven't joined can't sign a cover, so they get the gradient.

The widgets and Live Activity can't sign URLs, so the app copies the same choice into the App Group as downsampled JPEGs (`src/lib/sharedCovers.ts`; see [live-activity](live-activity.md)).

---

## Skeleton Loaders (`src/components/Skeleton.tsx`)

Shimmer-animated loading placeholders for screens that use `useCachedFetch`.

- `SkeletonBox` — base component with configurable width, height, borderRadius; uses `Animated.loop` with `interpolate` for shimmer
- `SkeletonHome` — the loading shapes for Home (tray, hero, rows); sizes mirror those components, so change them together. No pulse with Reduce Motion on
- `SkeletonCard` — the old capsule card placeholder
- `SkeletonProfileCard` — placeholder matching the ProfileScreen layout (identity row, buttons, sealed card, timeline)
- All use dark theme colors (`#1A1A1A` base, `#2A2A2A` shimmer highlight)

---

## Retry on slow loads (`useLoadingTimeout` + `RetryPrompt`)

Every screen that fetches data on mount/focus shows a retry affordance if loading
takes longer than 8 seconds, instead of an indefinite spinner/skeleton (RN's
`fetch()` has no default timeout — a dead connection can hang 30s-2min).

- **`src/hooks/useLoadingTimeout.ts`** — `useLoadingTimeout(loading, timeoutMs = 8000)` returns `{ timedOut, reset }`. Arms an 8s timer whenever `loading` is `true`; clears it and resets `timedOut` to `false` the moment `loading` goes `false`. Exposes `reset()` because a retry tap doesn't produce a `loading: false→true` edge (the fetch just restarts under the same `true`) — **every `onRetry` handler must call `reset()` before kicking off the new fetch**, or the timeout will never re-arm on a second hang. This is the one detail to double-check when wiring a new screen.
- **`src/components/RetryPrompt.tsx`** — `{ onRetry, message?, compact? }`. Renders inline (not a modal/popup) — a message + a "Try again" `MainButton`. `compact` shrinks padding/text for small inline contexts (`AwardsSheet`, `InviteToCapsuleSheet`); the default (non-compact) fills the screen like the skeleton it replaces.
- **Wiring pattern:** `if (loading) { if (timedOut) return <RetryPrompt onRetry={...} />; return <...skeleton...>; }` — the retry prompt **replaces** the skeleton/spinner rather than showing alongside it.
- **`useCachedFetch`'s `refresh` takes an optional `force` param** (`refresh(force?: boolean)`) specifically for this: the hook dedupes concurrent fetches per key via a module-level in-flight registry, so calling `refresh()` on a genuinely hung fetch would just re-await the same stuck promise. `refresh(true)` discards the stale in-flight entry first so a real new request fires. Every retry handler on a `useCachedFetch` screen calls `refresh(true)`, never bare `refresh()`.
- **Hand-rolled (non-hook) screens** just call their own fetch function again on retry, but **must replicate however that function currently clears its `loading` state** — some fetch functions clear it internally (`FriendsScreen.load`, `PublicProfileScreen.load`), others rely on the caller chaining `.finally(() => setLoading(false))` (`ManageMembersScreen.fetchMembers`). Check before assuming.
- **Applied to:** HomeScreen, NotificationsScreen, ProfileScreen, GroupDetailScreen (primary `groupLoading` gate only — the capsule placeholders in its timeline are non-blocking and deliberately left out), CapsuleDetailScreen (cold-load skeleton only — the warm-cache path already shows content instantly and refreshes silently in the background, so there's no visible loading UI to attach a retry button to), AwardsSheet, FriendsScreen, EditCapsuleScreen, ManageMembersScreen, PublicProfileScreen + `InviteToCapsuleSheet`, BlockedUsersScreen.
- **Not touched:** `LoadingBrandScreen`'s use in `AppNavigator.tsx`'s onboarding/route-resolution gate — that's a different kind of "loading" (route resolution, not a data-fetch-on-mount screen) and already has its own 5s timeout fallback to `Tabs`.
