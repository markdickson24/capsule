# Auth, navigation and deep links

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## Auth Flow

`useAuth` (`src/hooks/useAuth.ts`) listens to `supabase.auth.onAuthStateChange`. `App.tsx` renders `AuthNavigator` or `AppNavigator` based on session presence. Loading state blocks rendering until session is confirmed (Supabase session restore is async).

**Launching offline or on a slow network.** An expired token has to be refreshed first. When that fails for lack of a connection, auth-js keeps the stored session but reports null, from `getSession()` (with an `error`) and as `INITIAL_SESSION`. ⚠️ **Neither is a sign-out.** Only `SIGNED_OUT`, or a null `getSession()` without an error, means signed out (`src/lib/launchSession.ts`). Until one of those or a session arrives, native stays `loading`; after 6s (`slow`) `App.tsx` shows `ConnectingScreen`: Try again (`retry()`), or Sign in again (`showSignIn()`), which only shows the sign-in screens and leaves the stored session alone. auth-js keeps retrying, and a late session still opens the app.

**Auth methods:** email/password (`supabase.auth.signInWithPassword`) and Google OAuth (`src/lib/googleAuth.ts` — uses `expo-auth-session` + `expo-web-browser`, reads `?code=` off the redirect URL and calls `supabase.auth.exchangeCodeForSession`). **The client is configured `flowType: 'pkce'`** — see "Deep links" for why, and for the one-line change that would break both Google sign-in and password reset at once.

**Platform split in `src/lib/supabase.ts`:** on web, Supabase uses `localStorage` (default). On native, `expo-secure-store` is used via a custom async adapter. Do not use the async adapter on web — it causes the JWT to not be attached to requests.

⚠️ **The native SecureStore adapter writes with `keychainAccessible: AFTER_FIRST_UNLOCK`, and must keep doing so.** expo-secure-store defaults to `WHEN_UNLOCKED`, which makes the keychain item unreadable **while the device is locked** — SecureStore throws `User interaction is not allowed`, the auth client sees no stored session, and the user lands on Welcome as if signed out. Confirmed in production: a `getValueWithKeyAsync` failure with `screen: Welcome` in the same Sentry trace. The app reads the session precisely when the device tends to be locked — a push tap, a Live Activity tap from the lock screen, and the background `autoRefreshToken` timer. ⚠️ **Accessibility is fixed when the item is WRITTEN**, so this is not retroactive: an install that stored its session under `WHEN_UNLOCKED` keeps that until the session is next written (sign-in, or a refresh while unlocked). `getItem` also catches and returns null rather than throwing, so a failed read degrades to "signed out" instead of an unhandled exception, and reports through `reportError`.


**Always use `getSession()` instead of `getUser()`** when you just need the user ID or token. `getUser()` makes a live network request on every call (500ms–2s latency). `getSession()` reads from local storage instantly.

**Email OTP confirmation (`SignUpScreen`)** — signup verifies the email with a **6-digit code**, not a magic link. When `supabase.auth.signUp` succeeds with `data.session === null` (email confirmation required), the sheet swaps the form for a `pendingEmail` code-entry state: shows the email, a **6-digit `TextInput`** (one real input with transparent text; the digits and dots are drawn over it) (`textContentType="oneTimeCode"`, auto-submits at 6 digits via `onOtpChange` → `handleVerify`), a "Verify & continue" button, a "Resend code" button (`supabase.auth.resend({ type: 'signup', email })`, 60s cooldown), and a "Use a different email" link that resets to the form. `handleVerify(code)` calls **`supabase.auth.verifyOtp({ email, token: code, type: 'signup' })`** — on success this sets the session, so `useAuth`'s `onAuthStateChange` swaps `AuthNavigator` → `AppNavigator` → Onboarding automatically, with **no separate Login step** (the old flow required tapping an emailed link in a browser, then manually signing in). A wrong/expired code shows an inline error and clears the input; with no connection the digits stay. Signing in before confirming goes to the same code step: `LoginScreen` replaces itself with `SignUp { confirmEmail }`, which sends one new code. **This requires the Supabase "Confirm signup" email template to emit `{{ .Token }}`** (the code) — the default template only sends `{{ .ConfirmationURL }}` (a link); keep both in the template so already-installed older app builds (which expected a link) still work during rollout. `AuthStackParamList['Login']` is still `{ email?: string } | undefined` (`LoginScreen` seeds its email from `route.params?.email`) — used by the "already registered → Sign in instead" path. Auth error strings are mapped through `mapAuthError` (`src/lib/authErrors.ts`); "already registered" renders a tappable "Sign in instead" link. A fetch that never reached the server ("Network request failed", auth-js `AuthRetryableFetchError` with status 0) maps to a "check your connection" message; `isAuthNetworkError` also lets `appleAuth` show that copy and skip Sentry for it, while real `signInWithIdToken` API errors (e.g. "Unacceptable audience") are still reported.

---

**Expired tokens on native (`src/lib/authRetryFetch.ts`):** the client's global `fetch` retries a `/rest/v1/` request once when PostgREST answers 401 `PGRST303`, renewing the session first (one renewal shared by all concurrent requests). Seen in production as 60+ rejected requests on return to foreground with a token 99 minutes expired; why supabase-js sent it is not known. The same wrapper reports a token refresh that answers 402, 408, 429 or 5xx as **503**: auth-js deletes the stored session on a 429 or 500, but retries a 503. A 400/401/403 (revoked token) passes through and signs out. `supabase.ts` also calls `startAutoRefresh`/`stopAutoRefresh` from `AppState`. Web has neither.

## Sign-Up Flow

`SignUpScreen` collects only email and password — **no display name**. Display name is collected in Onboarding Step 1 (the first screen after sign-up). This avoids asking for the name twice.

**`handle_new_user` does NOT leave `display_name` null** — this doc previously claimed it did, which was wrong and caused a real bug (see "Apple Sign In" → name auto-fill). The live trigger is `coalesce(new.raw_user_meta_data->>'display_name', split_part(coalesce(new.email, new.phone, 'user'), '@', 1))` — with no `display_name` key in `raw_user_meta_data` (true for email signup, Google, and Apple), it falls back to the **local part of the email**. For a normal email signup this is harmless today only because nothing reads `users.display_name` back before `OnboardingScreen`'s own `saveProfile()` overwrites it — the local `displayName` state starts blank (`useState('')`) regardless of what's in the DB. Any new code that reads `users.display_name` before onboarding completes (like Apple Sign In's pre-fill) **will** see this fallback value, not null. For Apple's private-relay email (`4n66rhjb5j@privaterelay.appleid.com`) that fallback is a random-looking string — exactly what a real user saw in production before this was fixed.

---

## Web Auth Gotchas

`supabase.auth.getSession()` on web hangs indefinitely when the stored access token is expired and the refresh network call is slow or blocked. The Supabase internal `initializePromise` does not resolve until the refresh completes, so both `getSession()` and the `INITIAL_SESSION` auth event can be blocked simultaneously.

**Pattern to use everywhere:**
```ts
// WRONG — hangs on web if token is expired
const { data: { session } } = await supabase.auth.getSession();

// RIGHT — reads cached session set by onAuthStateChange, synchronous
import { sessionStore } from '../../lib/sessionStore';
const session = sessionStore.get();
```

`sessionStore` (`src/lib/sessionStore.ts`) seeds itself synchronously on web by reading Supabase's `sb-<projectRef>-auth-token` entry from `localStorage` at module load. This means `sessionStore.get()` returns the persisted session before Supabase has finished its async init — so the app never has to wait on `initializePromise`.

`useAuth` (`src/hooks/useAuth.ts`) uses that synchronous seed: on web, `loading` starts as `false` and the initial `session` comes straight from `sessionStore`, so the root spinner never blocks. `onAuthStateChange` then updates state when Supabase eventually catches up.

`useAuth` also returns **`sessionKnown`**: false while "no session" may only mean "not restored yet" (on web `loading` starts false, `showSignIn()` ends it, and a `getSession` error isn't a sign-out). Anything that destroys data on sign-out must wait for it; `App.tsx` passes the Live Activity and widget hooks `undefined` until then, `null` when signed out.

**Push notifications on web:** `expo-notifications` triggers side effects at import time that warn on web. Solved with platform-specific files:
- `usePushNotifications.native.ts` — full implementation (native only)
- `usePushNotifications.web.ts` — no-op stub (web)
- `usePushNotifications.ts` — no-op stub (TypeScript resolution fallback)

**Shadow props on web:** `shadowColor`, `shadowOpacity`, `shadowRadius`, `shadowOffset` are deprecated in React Native Web. Wrap in `Platform.select({ default: { shadow... }, web: {} })` applied as an inline style override, and remove from `StyleSheet.create`.

---

## Navigation Structure

`AppNavigator` reads `users.onboarded_at` on mount and sets `initialRouteName` to `Onboarding` (if null) or `Tabs` (if set). Existing users were backfilled to `now()`, so only new sign-ups hit the wizard.

```
RootNavigator (App.tsx)
  AuthNavigator  →  Welcome, Login, SignUp   (the last two fade in as sheets over the photo and `replace` each other)
  AppNavigator
    Onboarding      ← initial route if users.onboarded_at IS NULL
    Tabs (CustomTabBar)
      Home
      Create
      Camera          ← large center button, translates up 10px; full screen, no tab bar
      Notifications   ← labeled "Alerts"
      Profile
    CapsuleDetail     { capsuleId: string }
    PublicProfile     { userId: string }
    Preview           { uri: string; mediaType: 'photo'|'video'; facing?: 'front'|'back' }
                      (animation: 'none')
    ResetPassword     (no params — session set via deep link before navigating here)
    EditCapsule       { capsuleId: string }
    ManageMembers     { capsuleId: string }
    Settings          (no params — accent color picker, animation: 'slide_from_bottom')
    Onboarding        (no params — 4-step flow, animation: 'fade')
```

**The camera has no tab bar** (`CustomTabBar` returns null on `Camera`); its close button is the way out. `Tab.Navigator` has `backBehavior="history"`, so `goBack()` returns to the previously visited tab (this applies to Android's back button on every tab). Opening the camera from a capsule pushes a new `Tabs` whose history is only `Camera`, so `goBack()` pops back to the capsule. With nothing to go back to (e.g. onboarding's "Add the first photo"), close goes to `Home`.

The `Create` tab is only a button: it opens the stack's `CreateCapsule` (`CreateScreen`), a full screen with no tab bar. It takes optional `{ presetTitle, presetDescription, groupId, groupUnlockHours, pendingMedia }`. `groupId` comes from the group page. `pendingMedia` is a `PendingMedia[]` from `PreviewScreen`, enqueued onto the background `uploadQueue` (see "Background Upload Queue") once the capsule exists, so failures show and can be retried. It is a card, not a modal, so `CapsuleMorph` can draw over it; its swipe back is off, because leaving with edits asks first (`ConfirmModal`).

**Create flow** (`CreateScreen`, parts in `src/components/create/`) — three steps, then Sealed:

1. **Moment**: what it's for. Sets the suggested date and the awards' theme. "Start from a group" picks a group; its members join automatically, so the flow has two steps and skips People.
2. **Details**: the live preview card (name, note, cover, countdown), when it opens, and More options (uploads open/close, surprise, live countdown, voting hours). The date sheet asks for the event day ("When's the wedding?"), which only drives its suggestions and is not saved.
3. **People**: pick accepted friends. Skip shows only while nobody is picked, since it locks straight away. The invite link and QR are on Sealed, because they need a capsule.

- `CreateScreen` holds one `CreateDraft`. The rules (dates, validation, limits, labels) are pure functions in `src/lib/createFlow.ts`, unit-tested. `validateDraft` returns the first problem (Create also refuses a past uploads deadline), and the flow goes back to Details to show it by its field, or on the More options row.
- `src/lib/submitCapsule.ts` creates the capsule. **After the RPC succeeds it never reports failure**: a retry would make a second capsule. Awards, group members, media, cover and invites each toast their own failure. The cover is kept locally until then. A group too big for the capsule fills it and a toast says how many didn't fit; the people who got in are pushed in the background, stopping if the account changes.
- A create whose reply was lost (no error `code`) is remembered in a ref on `CreateScreen`; submitting the same draft again looks for that capsule (owner, title, `unlock_at`, recent `created_at`) and adopts it instead of making a second one.
- The `busy` ref blocks double taps and stays set once locked. A 350ms guard ignores a second tap that lands on the next step.
- A step stays mounted once visited, so typing and scroll survive going back.

`CapsuleDetail` and `GroupDetail` have a `getId`, so `navigate()` to another capsule or group opens its own screen, and to the one on screen reuses it. One already lower in the stack moves to the top.

**`navigationRef`** (`src/lib/navigationRef.ts`) — a `NavigationContainerRef` used for imperative navigation from outside components (e.g. push notification tap handler, deep link handler). Poll `navigationRef.isReady()` before calling `.navigate()`.

**Deep links** — handled by `useDeepLinks` (`src/hooks/useDeepLinks.ts`), called from `RootNavigator` in `App.tsx`. Routes:
- `capsule://join/<capsuleId>` — **shows a confirmation sheet; it does NOT write membership on its own.** ⚠️ It used to insert a joined `capsule_members` row (and silently accept a pending invite) the instant the URL arrived, on the reasoning that opening the link is the consent act. That reasoning fails for a *custom URL scheme*, which any web page can fire with no gesture: `getcapsuleapp.com/join/<id>` auto-navigated to it on load, so a cross-origin page could silently enroll any signed-in visitor into an attacker's capsule — exposing their profile to the attacker's member list, handing the attacker a push channel, auto-accepting an invite the user had deliberately left pending, and (chained with `capsule://capsule/<id>/camera`) opening their camera preselected to the attacker's capsule. **Both ends are now gated:** the web page requires a click (see "QR scan-to-join"), and the app routes through **`joinCapsuleConfirm`/`JoinCapsuleConfirmHost` (`src/components/JoinCapsuleConfirm.tsx`)** — a module-level pub/sub sheet in the same idiom as `toast`/`limitSheet`, mounted once in `App.tsx` beside `ToastHost`/`LimitSheetHost`. It shares `QRScannerScreen`'s card (`components/join/JoinCard.tsx`) inside the capsule screen's `Sheet`, and its preview and write (`src/lib/joinCapsule.ts`), with three membership states (`already_member` → open only; `is_pending` → **UPDATE** `joined_at`, never INSERT, per the `UNIQUE (capsule_id,user_id)` note below; neither → INSERT). The `capsule_members` write happens only inside the "Accept invite" press. A lookup that fails says so with Try again (both the capsule and the group sheet; the scanner re-arms itself); only an empty answer, or 22P02 for an id that is not a uuid, says the invite does not work. iOS refuses the sheet while a photo or another sheet is open, and React Native never asks again, so `useSheetRetry` remounts it each second until its `Sheet` reports `onShown`: the invite appears once the other one closes. Signed-out taps still stash to `pendingJoinStash`, but the drain now opens the sheet rather than auto-joining. No client-side `notifications` insert (there's no INSERT policy for it — always errored silently); the `notify_on_invite` trigger already fires off the `capsule_members` insert. **Signed-out taps are stashed, not dropped**: `useDeepLinks(session)` (the hook takes the session from `App.tsx`) writes the link to `src/lib/pendingJoinStash.ts` (one `ScannedCode`, capsule or group, the later one wins; cleared on sign-out) and a `useEffect` on session presence drains it after sign-in into the matching confirm sheet.
- `capsule://group/<code>` (code `^[a-z0-9-]{3,32}$`, lowercased) — opens the group join sheet. Same rule as `join`: **no write until the Join tap**; stashed while signed out.
- `capsule://reset-password?code=<pkce code>` — calls `supabase.auth.exchangeCodeForSession(code)`, then navigates to `ResetPassword`.
- `capsule://capsule/<id>` and `.../camera` (Live Activity and widget taps) — plain navigation, no membership write; stashed in `pendingOpenStash` while signed out.
- `capsule://create` (widgets' "Start a capsule") — opens `CreateCapsule`; waits for the session to restore, and does nothing signed out.

⚠️ **The client runs `flowType: 'pkce'` (`src/lib/supabase.ts`, BOTH platform branches) and the implicit-token path is GONE. Do not reintroduce it.** This link used to be `capsule://reset-password#access_token=...&refresh_token=...` fed straight into `supabase.auth.setSession()`, and `handleUrl` routed on `url.includes('reset-password')` — a substring match on the whole URL. iOS custom URL schemes are **unauthenticated**: any website can fire `capsule://…`, so a malicious page could hand the app its own tokens and silently sign the victim into the **attacker's** account, after which every photo they added uploaded into the attacker's capsules (2026-07-29 audit, H-1, CWE-384). `exchangeCodeForSession` only succeeds when *this device* holds the `code_verifier` stored when the reset was requested, so an injected code is inert.

Consequences worth knowing before changing anything here:
- **Reset links are single-device by design.** Request on one phone, open the email on another → "invalid or expired". That is the security property, not a bug.
- **The Supabase "Reset Password" email template must emit `{{ .ConfirmationURL }}`.** If it's ever customised to a raw token link, reset breaks for every user.
- **`googleAuth.ts` depends on this too.** Under PKCE, `signInWithOAuth` returns `?code=` instead of `#access_token=`, so that file exchanges the code as well. Flipping `flowType` back would break Google sign-in, not just reset.

**Routing lives in `src/lib/deepLinkRoute.ts`** (pure, unit-tested `parseDeepLink`), not inline in the hook. It strips the URL fragment **before** query/path parsing, so a token cannot structurally reach a route — the returned `reset` variant can only carry a `code`, enforced by the type — and routes on exact path-segment equality, never `.includes()`.

⚠️ **Do NOT use the global `URL` class to route these.** React Native replaces `URL` with its own polyfill (`Libraries/Blob/URL.js`, installed by `Libraries/Core/setUpXHR.js`) whose `host`/`hostname`/`pathname`/`origin` getters regex against `^https?://` — for `capsule://join/<id>` they return `''`/`'/'` on-device, and the constructor doesn't throw on garbage, so `try/catch` isn't a validity check. It would silently break **every** deep link while type-checking perfectly clean (tsconfig has `lib: ["DOM"]`, which types the *browser* URL), and a Node-based test would validate Node's correct WHATWG `URL` rather than the polyfill that actually ships. `parseDeepLink` hand-parses strings for this reason. (`protocol`, `search`/`searchParams` and `hash` *are* scheme-agnostic in the polyfill — which is why `googleAuth.ts` can still read params off its callback URL.)

The scheme `capsule://` is registered in `app.json`. **Custom URL schemes only work in native builds, not Expo Go.**

⚠️ **`NavigationContainer` deliberately has NO `linking` prop — don't add one.** `useDeepLinks` owns every `capsule://` URL through its own `Linking.addEventListener` + `getInitialURL`, routing via `navigationRef`. It used to also carry `linking={{ prefixes: ['capsule://'] }}`, which made React Navigation a *second* consumer of the same URLs; with no `config`, React Navigation auto-derives screen names from path segments, so `capsule://capsule/<id>/camera` became a navigate to a screen literally named `capsule`:

```
The action 'NAVIGATE' with payload {"name":"capsule","params":{"screen":"<uuid>", ...}}
was not handled by any navigator. Do you have a screen named 'capsule'?
```

Every shape hit this (`join/<id>`, `reset-password`, `capsule/<id>`) — it stayed unnoticed because it's a dev-only warning and `useDeepLinks` still navigated correctly underneath. Adding a `config` would fix the parse but leave two navigators reacting to one tap; one owner is the point.

**QR scan-to-join** — owners show a QR encoding **`https://getcapsuleapp.com/join/<id>`** (InviteSheet in `CapsuleDetailScreen`), which is served by the `/join/*` Netlify Edge Function (`netlify/edge-functions/join.ts`; the page and the card's text rules are in `_shared/joinPage.ts`, tested by `src/lib/joinPage.test.ts`) — real OG tags for unfurls, and a page with no script: who invited you and to what, two steps (get the app, come back and tap Join), a line saying Capsule is iPhone only, and two plain links, "Get the app" (App Store) and "I have it. Join" (`capsule://join/<id>`, the only form older installed builds know). The same https URL is used by CapsuleDetail's share sheet and Onboarding's share, so a failure there takes out **every** invite path at once; the function therefore fails *open* (renders both links with generic copy) on any data-fetch failure, and 404s only on a genuine miss.

**Card text goes through `cardText`.** The renderer has only the Bitter, Inter and JetBrains Mono fonts and draws anything else (emoji, CJK, Arabic, Hebrew, Thai, Hangul) as slashed blocks. `cardText` keeps only characters seen to draw. A title left with no letter or digit redirects to the static `og-image.jpg`; an owner name left empty becomes "Someone". The page and meta tags keep the full text.

⚠️ **`netlify/edge-functions/join.ts` is fully public and unauthenticated, and `capsule_join_preview` is SECURITY DEFINER with no membership check — so every input it renders is attacker-supplied.** Four hardening rules there, all load-bearing (`20260802` security wave):
- **The page must never auto-fire `capsule://join/<id>`.** The deep link is a plain link ("I have it. Join <title>"), followed only on a tap; the page has no script and its CSP allows none. Auto-firing on load was the web half of the forced-enrollment CSRF above.
- **`owner_avatar` is `users.avatar_url`, a column any user writes to an arbitrary string — never fetch it unvalidated.** `fetchAvatarDataUri` requires `https:` **and** an exact hostname match against the project's own Supabase host, with `redirect: "manual"`. Without this it was a blind SSRF from Netlify's egress: internal host/port probing via the 2s-timeout oracle, redirects followed. Anything failing validation falls back to the initial-letter badge.
- **Cap the avatar body.** 512KB, enforced by a streaming reader (not just `content-length`, which a hostile origin can lie about), and base64 in chunks — the old per-byte `binary +=` rope held ~25x the payload and could OOM the isolate, taking co-tenant `/join/*` requests with it.
- **Clamp `title` before wrapping.** `capsules.title` has only a *client-side* 100-char cap, and `wrapTitle`'s old shrink loop was O(n²). A CHECK constraint now backstops the length server-side, but the clamp stays. `parseScannedCode` (`src/lib/groupInvite.ts`) accepts the https and `capsule://` forms of capsule and group codes, whole string only; `QRScannerScreen` (Home → Scan QR) scans them. The pre-join preview (title/owner/member-count) **must** come from the `capsule_join_preview(p_capsule_id)` SECURITY DEFINER RPC, **not** a direct `capsules` select — the `capsules` SELECT policy is membership-gated, so a non-member (i.e. anyone scanning to join) can't read the row directly and the scanner would wrongly report "doesn't exist or expired." The RPC returns only minimal non-sensitive fields, gated by possession of the (unguessable) capsule UUID.

⚠️ **It reports three membership states, not two** — `already_member` (joined for real) and `is_pending` (invited, never accepted) are mutually exclusive. `already_member` used to be a bare `exists` over `capsule_members` with no `joined_at` filter, so a pending invite read as "already a member" and the scanner dead-ended with only a Done button — reachable just by inviting someone *and* showing them the QR. **`capsule_members` has `UNIQUE (capsule_id, user_id)`, so accepting a pending invite is an `UPDATE` of `joined_at`, never an `INSERT`** (23505 otherwise). Both join paths (the scanner and the join sheet) go through `joinCapsule` in `src/lib/joinCapsule.ts`, which branches on this. ⚠️ That fix was a signature change, so it needed DROP + CREATE, **which silently resets the function ACL** — the `grant execute to authenticated, service_role` is load-bearing, not decorative. The join INSERT itself is allowed for self-join (`can_insert_capsule_member` returns true when `p_user_id = auth.uid()`). Tapping "Accept invite" joins immediately (`joined_at` set, same reasoning as the deep-link case above) and navigates into the capsule — not to Notifications. On an invalid/unrecognized QR or a lookup that comes back empty, no join card renders, so the scanner explicitly re-arms itself (`setScanned(false)` after ~2s) — otherwise `onBarcodeScanned` stays `undefined` forever and the camera can never scan again despite the "Try again" copy.

⚠️ **That re-grant list (`authenticated, service_role`) was itself wrong — it omitted `anon`, which is the ONLY role `netlify/edge-functions/join.ts` can ever authenticate as.** The edge function has no user session (it's a public, signed-out unfurl page), so it calls `capsule_join_preview` with the Supabase **anon** key whenever no service-role key is configured in Netlify's Edge Functions env scope — the documented, intended path ("Service role is preferred, but the anon key is enough," per the RPC's original migration comment). A separate `20260718120000_revoke_anon_rpc_execute.sql` hardening pass had already stripped anon's implicit PUBLIC grant project-wide on the (generally correct, but wrong for this one function) reasoning that "the app never calls any RPC signed-out." Net effect, live in production for weeks: every anonymous fetch of `https://getcapsuleapp.com/join/<id>` — critically, the rich-link-preview fetch iMessage/WhatsApp/Slack/etc. make when a capsule invite is shared — got a permission-denied error from PostgREST, and `join.ts`'s `fetchPreview()` degraded to generic copy: "`<owner>` invited you to *'a Capsule'*" instead of the real title. Fixed by `20260805030000_grant_join_preview_anon_execute.sql` (`grant execute on function public.capsule_join_preview(uuid) to anon`) — safe to grant, since the RPC's whole design is "gated only by possession of the (unguessable) capsule UUID," the same trust model as this page already uses. **Lesson for next time a signature change forces a DROP+CREATE:** re-grant to every role that function *actually* needs, not just whatever the previous grant list happened to say — the previous list can itself be the bug.

**Preview fields and cover.** `20261223120000_join_preview_cover_and_date.sql` appends `unlock_at` (null for proximity, whose date is a placeholder), `unlock_mode`, `is_open` and `has_cover` to `capsule_join_preview`, and re-grants `anon`, `authenticated` and `service_role`. Anyone holding the id can therefore read the opening date. The app treats the new fields as optional (`parseJoinPreview`, `src/lib/joinPreview.ts`): without them the card has no opening line and keeps the capsule's gradient. No cover path is returned. When `has_cover` is true the card calls `join-cover` (`POST { capsule_id }`, signed-in users only), which signs the current cover for 600s with the service role, only from that capsule's own `cover/` folder; unknown capsule and no cover both answer `{ url: null }`. It is a function rather than a storage policy because a policy can't know the caller holds the invite. Any failure keeps the gradient.

## Group codes

A group's poster QR and shared link are **`https://getcapsuleapp.com/g/<code>`** (`GroupCodeSheet`). Joining rules are in groups.md.

**In the app**, `JoinGroupConfirm` (`joinGroupConfirm` store + `JoinGroupBody`) reads `group_join_preview` and calls `join_group` only from the Join tap. Its body sits in the same `Sheet` as the capsule invite, owned by `JoinCapsuleConfirmHost`, so only one of the two can be up. Someone already in goes straight to the group; a skeleton shows if the lookup takes over 500ms. From the scanner, joining replaces the scanner with the group, and closing the sheet re-arms it after 2s.

**On the web**, `netlify/edge-functions/group.ts` serves `/g/*` (rendering in `_shared/groupPage.ts`, tested by `src/lib/groupPage.test.ts`): group name, member count, opening time (written by one inline script in the visitor's zone), a full notice, the early look note, the iPhone-only line, "Get the app" and "I have it. Join". Both are plain links, so nothing opens without a tap, and every value shown is escaped as attacker-supplied.

- **`GROUP_LINKS_LIVE`** (Netlify env). Until it is `true`, Join links to `capsule://join/<collecting capsule id>`, which installed builds understand (it joins the capsule, not the group; groups.md has the SQL that catches those people up). Set it once the build that opens `capsule://group/` is out. With no collecting capsule the group link is used either way.
- Needs `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the Edge Functions scope. Anon only: `group_join_preview` is not granted to `service_role`.
- Unknown code: plain-text 404. Lookup failure: a generic page, uncached, with `X-Group-Fn: degraded`.
- CSP allowing the inline script is set on the response and again for `/g/*` in `landing/_headers`; the route is also in `netlify.toml`.
