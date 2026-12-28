# Capsule detail and lifecycle

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## CapsuleDetailScreen Key Patterns

`CapsuleDetailScreen` holds the data, realtime and actions; what it draws lives in `src/components/capsule/`. Wording and state decisions are pure functions in `src/lib/capsuleScreen.ts` (unit-tested).

**Layout** — the same positions locked and opened, so nothing moves when a capsule unlocks: full-bleed hero, a memories / people / awards row, the main button beside two round ones, then the photo grid. The numbers are in `src/lib/capsuleHero.ts`. The Pro card and description sit between the buttons and the grid and push it down.
- **Main button** (`mainAction`): Add photos while uploads are allowed, then the awards phase once opened (see [awards](awards.md)).
- **Round buttons:** invite, plus the QR code while locked or the share menu once opened (Share to story; Share link; Export as zip for the owner, native only, Pro-gated). Every joined member can share the link and show the QR code; only the owner can search for people and invite them.
- **Share to story** (share menu, and the share button on [awards](awards.md) you won): opened capsules only, native only, and only with a photo to show. It keys off `status`, never `canSeePhotos`, so an early look or preview owner can't post a locked capsule. The card can use any of the capsule's photos the user sees (no videos, none from blocked people), and counts those photos and the joined members. The wait it states (`waitFor`, `src/lib/storyShare.ts`) runs from the later of `created_at` and `contribution_start_at` to `unlocked_at` (else `unlock_at`, which in proximity mode is a placeholder, so the wait is unknown). Under 24 hours is "all night" if it covered 1am to 5am, else "Fresh out of the capsule"; otherwise calendar days.
- **•••:** edit, cover photo, default awards, manage people, lock-screen countdown, archive, delete. Non-owners get only the countdown and archive.
- **People** opens a sheet of joined and invited members; the count is joined members only. The awards count opens the awards sheet, or Default awards for the owner while locked. Once the page scrolls, a dark bar fades in behind the clock and the two round buttons.

**Early look and removal** (groups; `src/lib/earlyLook.ts`). A scheduled capsule shows its photos before it opens only when I own it, I created its group and the group has `owner_early_look` (the server rule is `is_early_look_owner`). The grid and viewer work, with an "Only you can see these" line; reactions, saving, awards, export and list covers stay as for any locked capsule. In such a group the viewer has **Remove**: the photo (also after opening), or, while collecting, its uploader. `src/lib/moderateGroup.ts` deletes the files through the Storage API and only then calls `remove_group_photo` / `remove_group_person`; if a file can't be deleted the row stays.

**Large capsules.** `capsuleFetch` reads media in pages of 1,000 (a failed page fails the whole list) and signs URLs 500 at a time. Caps come from `capsuleCap` (`tierLimits.ts`): a group's own limit is never named or sold, and when a scheduled capsule's group can't be read the client leaves the check to the server.

**Grid** (`capsuleMosaic.ts`) — repeats every nine tiles: large left + two small, three small, two small + large right. Leftovers are small, left-aligned. One block is one `FlatList` row. Locked capsules draw the same tiles with locks. A long-press on a tile opens `MediaGallery`, a plain three-column grid. Once opened, the "Newest" label switches the order to "Oldest" and back; the grid, gallery and viewer all use the `ordered` list, because they open photos by position.

**Countdown** (`CapsuleCountdown`) — ticks per second under a day out, per minute beyond. With a `contribution_start_at` in the future it counts down to the start, then flips live to the unlock countdown.

**Reveal** — the tiles on screen flip in place, large ones first (`createFlipQueue`), each once its photo has loaded. The hero keeps the owner's cover, or fades from the gradient to the first photo.

**`InviteSheet`** — user search with 300ms debounce (min 2 chars), sends push notification to invited user client-side.

**Post-create invite nudge** — when `route.params.justCreated` is true (set by `CreateScreen` when its Sealed screen opens the new capsule) and `members.length === 1`, a dismissible callout ("Invite people — capsules are better together") renders above the Media section, with an Invite button opening the same `InviteSheet`. A single-member capsule is a failed core loop (no reveal, no award voting to anticipate), so this is the one moment worth nudging; it's gone once another member joins or the user dismisses it, and never reappears on a later visit (the param isn't persisted).

**Relive it** (`src/components/relive/RelivePlayer.tsx`, decisions in `src/lib/relive.ts`): an opened capsule played full screen by tapping. The left third goes back, the rest goes on; nothing advances by itself.
- **Where it starts:** until it has been watched to the end, the white button is "Relive it", then "Keep going, 41 of 148". Once watched, the button returns to its normal action and a Replay chip sits beside the opened chip. It keys off `status === 'unlocked'`, never `canSeePhotos`, so an early look or preview owner never gets it.
- **Pages:** `-1` title, `0..n-1` items, `n` end. The end page's buttons close the player first and then run (`useAfterClose`), since iOS can't present one modal over another that is leaving.
- **Order:** oldest first by `momentOf()`: `media.taken_at`, else `uploaded_at`. It plays the screen's own `photos`, so blocked people's items are already out. If the list changes mid-play, it stays on the same item id.
- **Progress** is on the device only, in AsyncStorage under `cap_relive:<user>:<capsule>` (`src/lib/reliveStore.ts`), read before the screen's first paint. Replay doesn't change it.
- **Video:** the current item plays with sound, loops, pauses while held and restarts when returned to; only the current item and its neighbours are mounted. `audioMixingMode` is `auto`: expo-video's default stops other apps' audio even while muted.
- **Reactions** come from `src/components/capsule/Reactions.tsx`, shared with `MediaViewerModal`.

**`MediaViewerModal`** — full-screen swipe carousel. Gesture axis is locked on first movement (prevents diagonal). ⚠️ **On a video slide, touches that start in the bottom `VIDEO_TIMEBAR_ZONE_PT` (140pt) are not claimed** (`viewerClaimsTouch`, `src/lib/viewerGestures.ts`): that band is expo-video's native timebar, which sits outside React Native's responder system, so a JS responder that claimed every touch also read a scrub as a horizontal swipe and paged mid-scrub. The rest of the video, and all of every photo, still pages and dismisses. Vertical swipe > 120px or velocity > 1.5 closes modal. It looks like Relive it: a top bar with the uploader's avatar, name (from the `people` prop), time, "1 of 20" and Close, and one bottom row with the reactions on the left and the actions (edit caption, report, save, remove) on the right, each end shaded. The caption sits in the slide above that row, so it moves with the swipe. Download button uses `expo-media-library` on native (saves to camera roll) and anchor-element download on web. ⚠️ **Only the slides within two of the current index are mounted** (`mountedSlides`, `src/lib/viewerWindow.ts`), each positioned by its index; a photo slide loads its full image, so mounting a dorm week's thousands would kill the app. **Of those, only video slides within one get a `VideoSlide` (and so an expo-video player)** (`shouldMountVideoPlayer`); the others render their `thumbnailUri` frame. Each player's `AVURLAsset` init blocks the main thread, so mounting one per video hung the app on open (Sentry REACT-NATIVE-H/K). `VideoSlide` keeps the first signed URL it gets, since a new source replaces the playing player.
  **Pinch-to-zoom (photos only).** The single `PanResponder` carries a third
  axis, `zoom`, driven by reading `evt.nativeEvent.touches` — there is no
  gesture library in this project (`react-native-gesture-handler` and
  `react-native-reanimated` are absent from `package.json` *and* `node_modules`),
  so two-finger handling is hand-rolled, the same way `CameraScreen` does its
  pinch. Two touches scale between 1x and 4x; one touch while `scale > 1` pans,
  clamped to `±(scale − 1) × dimension / 2` so the image can't be dragged past
  its own edge — `dimension` here is the photo's actual **contain-fit rendered
  size** (`renderedSizeFor()`, derived from the intrinsic pixel size expo-image
  reports on `onLoad`, cached per media id in `intrinsicSizeRef`), not
  `SCREEN_WIDTH`/`SCREEN_HEIGHT`. The image renders with `contentFit="contain"`
  and is letterboxed on one axis whenever its aspect ratio doesn't match the
  screen's; clamping against the raw screen dimensions there let a fully-panned
  photo be dragged completely off screen. Falls back to the screen dimensions
  only until that photo's first `onLoad` fires. Paging and swipe-to-close are
  both suppressed while zoomed, and `goToIndex` resets zoom, so scale is always
  1 whenever more than one slide is visible. A released pinch below
  `SNAP_BACK_BELOW` (1.15, deliberately well above "looks unzoomed" — an
  invisible ~1.08x residual scale from a fumbled pinch would otherwise leave
  paging/dismiss silently dead with no visual cue) snaps back to exactly 1. The
  pure math is `src/lib/zoomMath.ts` (unit-tested); the gesture wiring is in the
  viewer.
  ⚠️ **The `PanResponder`'s handlers (and `goToIndex`, which they call) read
  `itemsRef.current`, never the closed-over `items` parameter.** The responder
  is created once via `useRef`, so its handlers otherwise close over whichever
  `items` array existed at mount — and `items` is the parent's `photos` list,
  wholesale-replaced by `fetchPhotos()` from several triggers that can fire
  while the viewer is open (background upload landing, etc. — same root cause
  as the `currentItemId` resync above). A stale `items` read let the
  photo-only gesture gate report "photo" for a slide that had actually become
  a video after `items` shrank, letting a pinch silently accumulate zoom state
  with nothing on screen to show for it and then block paging. `itemsRef` is
  assigned `itemsRef.current = items` on every render; only the gesture-branch
  and `goToIndex` reads need it — JSX/render-time reads of `items` are already
  correct since they aren't wrapped in a `useRef`-memoized callback.
  ⚠️ **`onPanResponderTerminate` must perform the same cleanup as the release
  handler's zoom branch.** `onPanResponderTerminationRequest` defaults to
  `true`, so a third finger landing on a header button (close/flag/download)
  mid-pinch terminates the responder instead of releasing it —
  `onPanResponderRelease` then never runs, and without this handler `scaleRef`
  is left stranded above 1 with paging blocked from then on, no different from
  the snap-back-drift bug above. `snapBackIfNeeded()` and `endGesture()` are
  extracted helpers shared by both the release and terminate paths so this
  cleanup can't drift out of sync between them.
  ⚠️ **Videos are excluded, and the gate is in the gesture branch — not the
  render.** `VideoSlide` uses expo-video's default `nativeControls`, whose
  overlay consumes touches, so a pinch likely never reaches the handler anyway;
  and scaling the container would distort the controls. If the gate were only on
  the drawing, a pinch on a video would still accumulate scale state that
  nothing displays and then leak into the next photo.
  ⚠️ **A second finger joining a gesture already locked to `h` or `v` does NOT
  start a pinch.** The two-touch branch only fires when `axis.current` is
  `'none'` or already `'zoom'` — a normal horizontal/vertical drag already in
  progress keeps going as that drag. Without this guard, a pinch begun mid-swipe
  would zoom a cell that's only partially visible (breaking the "zoom is always
  1 whenever more than one cell can be seen" invariant the unconditional
  transform above relies on) and strand `translateX` at a non-multiple-of-
  `SCREEN_WIDTH` offset, since the zoom release path never re-syncs it —
  `goToIndex` is the only thing that does. Letting the swipe/dismiss finish
  through its existing release path keeps `translateX` correct. This looks like
  an arbitrary condition in isolation; it isn't.
  ⚠️ **`zoomScale`/`panX`/`panY` must animate with `useNativeDriver: true`
  everywhere.** Once the first animation on one of these latches it to the
  native driver, an `Animated.timing`/`.spring()` call anywhere else in the same
  viewer session that omits `useNativeDriver: true` silently stops moving it —
  mixing drivers on an already-latched value breaks within that single session.
  ⚠️ **Transform order is `[{translateX}, {translateY}, {scale}]`.** Translate
  before scale means the pan is applied in untransformed space and tracks the
  finger 1:1, which is the assumption `clampPan`'s bound encodes. Reordering it
  silently makes panning drift at high zoom.

**Real-time + unlock reconciliation:** `supabase.channel('capsule-${capsuleId}')` listens for `UPDATE` on `capsules`. Every applied capsule row (realtime, `load()`, cached mount) routes through **`applyCapsule(fresh)`**, which detects a live **active→unlocked** transition (tracked via `prevStatusRef`) and runs the reveal: triggers the animation, invalidates `signedUrls:${capsuleId}` **and** `media:${capsuleId}` (a surprise-mode owner's pre-unlock cache may hold an RLS-empty media list), then `fetchPhotos(true)`. Centralizing this is what fixes the **"only unlocks after refreshing"** bug: realtime `postgres_changes` events are **not delivered while the app is backgrounded** and a dropped socket won't replay them, so the reveal can't depend on realtime alone. Two server-reconciling fallbacks cover the miss — **(1) an `AppState` `'active'` listener refetches on foreground** (catches a capsule flipped while away), and **(2) a self-rescheduling poll** that, while locked in time/`both` mode, wakes ~at `unlock_at` and re-checks every 15s past it (the cron flips `status` up to ~60s after `unlock_at`) until the server confirms the flip, then stops. `HomeScreen` has the same `AppState` foreground `refresh(true)` so the list badge flips too. The `prevStatusRef !== null && !== 'unlocked'` guard means opening an already-unlocked capsule shows no spurious ceremony. `load()` and `fetchPhotos()` answers are ordered by `src/lib/capsuleLoad.ts`: an overtaken one is dropped, and one begun before a realtime or claimed unlock is never applied (a load asks again), so a slow answer can't re-lock the capsule or blank its photos.

**Load failures:** a zero-row capsule query (`PGRST116`: deleted, or the viewer was removed) replaces the screen with "not available anymore" and clears its caches. Any other failure keeps what is on screen (a pull to refresh toasts), or shows a `RetryPrompt` when there is nothing; `capsule:${id}` is cached only when both the capsule and members queries succeed.

**Upload flow:** all media uploads (Add Media picker, camera, and everything arriving from PreviewScreen) go through the **background upload queue** (`src/lib/uploadQueue.ts`). The "+ Add Media" picker offers **"Open Camera"** (→ `openInAppCamera()`, which navigates to the in-app Camera tab with `{ targetCapsuleId }` — NOT the system camera; `CameraScreen` shows it in its destination pill and passes it to Preview, remembering it until its close button — see [camera-and-capture](camera-and-capture.md)) and **"Camera Roll"** (`pickFromLibrary`, via `pickMedia`). The library picker doesn't enqueue directly — `goToPreview()` hands the picked assets to `Preview` (`{ media, source: 'camera', targetCapsuleId: capsuleId }`) so they get per-item captions and the shared resize pipeline before Preview itself enqueues them; `useUploadTasks(capsuleId)` renders the queue as local-URI **pending tiles** above the photo grid (spinner overlay while uploading; failed tiles get Retry + dismiss). A surprise-mode locked box shows an "N uploading…" line instead of tiles. An effect watches the task count and calls `fetchPhotos()` as each task lands (the queue has already invalidated `media:`/`signedUrls:`/`capsule:` for the capsule). The aggregate "Uploading n/N" row + `ProgressBar` is driven by `uploadQueue.getProgress(capsuleId)`.

**The library picker requests images AND videos** (`mediaTypes: ['images', 'videos']` — SDK 54's array form; the older `MediaTypeOptions` enum is deprecated). `goToPreview()` maps each `ImagePickerAsset` to its real `PendingMedia.mediaType` (`asset.type === 'video' ? 'video' : 'photo'`) instead of hardcoding `'photo'`, and stamps `PendingMedia.durationMs` from `assetDurationMs(asset)` (`src/lib/mediaDuration.ts`). **Over-cap library videos are no longer dropped here** — the old `filterOversizedVideos()`/`MAX_LIBRARY_VIDEO_MS` early-drop was removed; all picked videos pass through to Preview at full length, where the tier-based video-length gate handles them (Trim / Upgrade / Skip — see "Monetization → Tier enforcement → Video length"). `assetDurationMs` still handles the duration-units gotcha: `asset.duration` is milliseconds on iOS/Android, but expo-image-picker's web shim sets it straight from `HTMLVideoElement.duration`, which is **seconds** — it normalizes for `Platform.OS === 'web'`. (The old `pickFromCamera` system-camera path was removed when "Open Camera" switched to the in-app camera.) `PendingMedia` carries no `mimeType` field (matches `useShareIntent`'s shape) — `uploadQueue.enqueue` already defaults an unset `mimeType` to `video/mp4`/`image/jpeg` from `mediaType`, so nothing new was needed there.

**Reactions:** `addReaction()` generates the reaction ID client-side via `randomUUID()` — never chain `.select()` after `.insert()` on the `reactions` table (the SELECT RLS policy may fail even though the insert succeeded, causing the optimistic reaction to disappear). If the user already has a reaction on the media, the existing row is updated (emoji swap) instead of inserting a duplicate — respects the `unique(media_id, user_id)` constraint. Every reaction write is optimistic and undone with an error toast if it fails. The swap chains `.select('id')` on the update, because a write RLS refuses returns no error, only zero rows.

**Cache integration:** on mount, checks `cache.get('capsule:${capsuleId}')` — if cached, renders instantly and fetches fresh in background. `load()` calls `cache.set()` after fetching, and runs `fetchPhotos()` in the same parallel wave (it has no dependency on the capsule/members result). Invalidation: `cache.invalidate('capsules', 'profile')` on delete.

**`fetchPhotos(force?)`** caches three things, each independently:
- `media:${capsuleId}` (3min TTL) — the raw `media` row list itself, so a cache hit skips the DB read entirely, not just the signing step. `force=true` (used by pull-to-refresh) always bypasses it, since another member's upload wouldn't trigger this client's own `cache.invalidate`.
- `signedUrls:${capsuleId}` (50min TTL, under the 1hr signed-URL validity) — batches main + alt **+ thumbnail** keys into one `createSignedUrls()` call.
- `videoThumb:${mediaId}` (6hr TTL) — **fallback only**, for videos with no `thumbnail_key` (uploaded before the upload-time thumbnail existed): the locally-generated `expo-video-thumbnails` frame URI (decoded from the remote `signedUrl`), so re-entering the screen doesn't re-decode every video.

**Video thumbnails are generated at upload time, not display time.** `uploadQueue.runTask` (`src/lib/uploadQueue.ts`) runs `VideoThumbnails.getThumbnailAsync` on the **local** file (no network) right after upload, shrinks the frame with `makeGridThumbnail` (short side 480), stores the JPEG at `media.thumbnail_key`, and is best-effort — a failure just leaves `thumbnail_key` null. `fetchPhotos` signs `thumbnail_key` alongside the main/alt keys and sets `MediaItem.thumbnailUri` directly from the signed thumbnail URL for any row that has one; the client-side `VideoThumbnails.getThumbnailAsync(item.signedUrl, …)` loop only runs for items where `thumbnailUri` is still unset (old rows). This means every member's device no longer has to download+decode the full remote video just to draw a grid cell, and web (previously blank for videos, since the client-side generation is native-only) now gets a real thumbnail whenever `thumbnail_key` is present. Included in the same delete-time storage cleanup as `storage_key`/`alt_storage_key` (`confirmDelete`).

**Grid/preview thumbnails are the upload-time `thumbnail_key` JPEG**, not the full-res `signedUrl` and not the render API (see "Image Transforms"). The full-screen viewer and `AwardsVote`'s media grid both still fall back to `signedUrl` for anything without a `thumbSignedUrl` (videos use `thumbnailUri` instead).

---

## Owner-Only Capsule Actions

All of the following are owner-only and silently no-op / navigate away if not owner — **except Archive**, which any joined member can do (see below):

- **Edit capsule** (`EditCapsuleScreen`, parts in `src/components/edit/`) — name and note (typed straight onto the cover card), unlock mode and date, uploads open/close, lock screen countdown and awards voting. Accessible via ••• on the capsule screen and (owner, pre-unlock only) the "Edit capsule" row in Home's long-press sheet. Anyone else, or an already unlocked capsule, is sent back; a failed load shows a retry instead.
  - The update is filtered on `status = 'active'` and asks for the row count: a capsule that unlocked while the screen was open matches nothing, and the screen says "This capsule has already opened."
  - Validation and date wording are Create's (`validateDraft`, `opensLine`), reached through `toDraft` in `src/lib/editCapsule.ts`. A passed opening date or uploads deadline can stay: a future date is demanded only when the date or unlock mode changes.
  - The cover is changed, and the capsule archived or deleted, from the capsule screen's ••• sheet, not here.
  - The date and More options sheets are Create's (`DateSheet`, `UploadDateSheet`, `OptionsSheet`). Leaving with unsaved changes asks first, unless the capsule has already opened.
- **Archive / restore capsule — PER-MEMBER, not capsule-global** (`20260711150000_per_member_archive.sql`). Archiving stamps `archived_at` on the **caller's own `capsule_members` row**; it hides the capsule from *that user's* main feed (into the collapsible "Archived" section on Home) and never changes what other members see. This replaced the capsule-global design (`capsules.archived_at`, `20260706120000_member_archive_capsule.sql`), which was a production bug: any member archiving silently removed the capsule from **every** member's Home feed — the "capsules keep disappearing" reports. `capsules.archived_at` is retired: the column and its final values are frozen for old installed builds; nothing in the current client reads or writes it. The RPC **`set_capsule_archived(p_capsule_id, p_archived)`** kept its name/signature but now updates the caller's member row (`security definer`, requires a `joined_at is not null` membership — raises otherwise). `CapsuleDetailScreen` gates the button on `canArchive = myMember?.joined_at != null` and reads the toggle state from `myMember.archived_at` (the members query selects `archived_at`); `HomeScreen`'s capsule query selects the member row's `archived_at` alongside the `capsules(...)` embed and merges it onto each card, so `capsules`/`archivedCapsules` split on the user's own flag. **Archive is reversible and lives in its own section, separate from Danger Zone** (which is Delete-only, `isOwner`-gated). `CapsuleDetailScreen`'s archive button uses `navigation.goBack()` (not `navigation.reset`) and, on success, shows a toast with an **Undo** action (`toast.show(message, { label, onPress })` — see "Toast" below) that re-calls the same RPC in reverse.
- **Home long-press context menu** — long-pressing any hero card, ring or list row (not just the owner's, unlike the old hidden owner-only long-press-to-Edit gesture) opens a `Sheet` with Open / Edit capsule / Archive rows, the same `SheetRow`s as the ••• menu (`HomeScreen`'s `menuCapsule` state). Edit only appears for the owner pre-unlock (mirrors `EditCapsuleScreen`'s own gate); Archive appears unconditionally since every capsule in this list already satisfies `canArchive` by virtue of being joined-member-scoped. Archive here has no Undo toast (unlike `CapsuleDetailScreen`'s) — just a plain success/failure toast.
- **Delete capsule** — goes through the **`delete_capsule_with_storage(p_capsule_id)`** RPC (`security definer`, `20260718090000_delete_capsule_with_storage.sql`), not a client-side key-collection + `capsules.delete()` sequence. The old client path selected `storage_key`/`thumbnail_key`/`alt_storage_key` from `media` before deleting the capsule row — but the `media` SELECT policy hides rows from the owner while a capsule is locked in surprise mode (`owner_preview_locked`, the **default** for new capsules), so that select silently returned zero rows and every file for the capsule was orphaned in the `capsule-media` bucket forever (BUGS.md #1). The RPC authorizes inline (`owner_id is distinct from auth.uid()` — null-safe, same pattern as `set_default_superlatives`), collects storage keys as `security definer` (bypassing the RLS gate, so it sees rows regardless of lock state), then deletes the capsule row (cascades to members, media, reactions, notifications, superlative_categories).

  ⚠️ **The RPC no longer deletes from `storage.objects`, and must not.** Supabase added `storage.protect_delete()`, a statement-level BEFORE DELETE trigger raising `42501: Direct deletion from storage tables is not allowed. Use the Storage API instead.` Both this RPC and `delete_my_account` did exactly that, so **capsule deletion and account deletion were entirely broken** until `20260726231008` / `20260726231047`. Note a row delete never removed the underlying S3 object anyway — that asymmetry is why the guard exists — so the old code was already orphaning blobs, just untracked ones. Cleanup therefore runs **client-side, and BEFORE the row delete** — both halves forced: client-side because only the Storage API removes the blob, and *before* because the delete policy is `you own the capsule`, a check that can never pass once the capsule row is gone. `capsule_storage_keys(p_capsule_id)` (definer, owner-authorized) supplies the key list, because the `media` SELECT policy hides rows from the owner under surprise mode and a client-side select would silently return zero — the original BUGS.md #1 failure. Storage removal is best-effort: orphaned blobs are a cost problem, a capsule that won't delete is a user-facing one, so a failure reports and proceeds. `delete_my_account` follows the same shape via `my_account_storage_keys(p_delete_contributions)`, which must run before the RPC since that destroys the auth user and the JWT dies with it.

  Storage DELETE policies (added `20260726234500`): **`capsule-media` — capsule owner only**, deliberately not extended to uploaders deleting their own objects, since that would strand a media row pointing at a removed blob. **`avatars` — own folder only**, mirroring the existing insert/update policies.

  ⚠️ **`superlative_winners`' target FKs are `ON DELETE CASCADE` and must stay that way.** The table carries the same XOR check as `superlative_votes` (`(target_user_id IS NOT NULL)::int + (target_media_id IS NOT NULL)::int = 1`), which makes `SET NULL` *unsatisfiable* — nulling either column makes the sum 0 and raises 23514, aborting the whole delete. They were `SET NULL` while `superlative_votes` was correctly `CASCADE`, so any capsule holding a finalized **media**-target winner could not be deleted. That is why this presented as an *unlocked*-capsule bug: winners only exist after `finalize_capsule_superlatives`, which only runs post-unlock. `target_user_id` had the identical defect on the account-deletion path. Fixed in `20260726231158`. Confirmation required via `<ConfirmModal>` (not `Alert.alert` — that no-ops on web). Available from the capsule screen's ••• sheet (see Archive above). Owner-only.
- **Manage members** (`ManageMembersScreen`, header "People") — lists everyone, joined and invited, each with their role or "Invited". "Remove" (not for the owner or yourself) takes a person out after confirmation. A failed first load shows Try again; a failed refresh keeps the rows. Opened by "Manage" on the People sheet (`PeopleSheet`), whose one count line (`peopleLine`, `src/lib/capsulePeople.ts`) reads "5 of 10" with a limit (invited people hold a spot) or "5 people" (joined) without, plus "· N invited". Invite wording is `inviteText` (`src/lib/inviteText.ts`).

---

## Surprise Mode (`capsules.owner_preview_locked`)

Addresses the complaint that the creator could peek at a capsule's contents before unlock. When `owner_preview_locked = true`, **the owner is locked out of viewing media exactly like everyone else** until `status = 'unlocked'` — they can still upload, see the member list, and a "N memories waiting" count, but no thumbnails/viewer.

- **Default ON for new capsules** (`default true`). Migration `20260618000000_owner_preview_lock.sql` backfilled all **pre-existing** capsules to `false` so their owners keep the old preview behavior.
- **Creation-only.** The create flow's More options sheet has a "Keep it a surprise" `Switch` (default on) that sets the column at insert. There is **no toggle in `EditCapsuleScreen`** (its More options sheet only states whether it is on) and the column is not part of its update — by design, so an owner can't flip it off right before unlock to peek. (The DB owner-UPDATE policy still technically allows changing the column; the client just never exposes a control.)
- **Server-side enforcement (RLS).** The `media` SELECT policy gates pre-unlock reads on `c.owner_id = auth.uid() AND NOT c.owner_preview_locked`: with surprise mode off the owner can preview, and nobody else can read rows or files until it opens. With it on, the owner genuinely can't read media rows (and thus can't obtain `storage_key`s to sign URLs) while locked — not just a client-side hide. ⚠️ That policy's membership test was `cm.user_id = auth.uid()` with **no `joined_at is not null` filter**, so a user who was invited but never accepted could read every media row of the capsule — captions, uploader ids, and the raw storage keys — despite `20260722120000`'s comment claiming it "mirrors the media table's own SELECT policy exactly" (the *storage* policy did check `joined_at`; this one didn't). Fixed in `20260802120000`. **A membership test anywhere in this codebase means `joined_at is not null`** — `capsule_media_count`, `tally_superlatives` and `set_capsule_archived` all filter on it.
- **The count comes from a SECURITY DEFINER RPC** `capsule_media_count(p_capsule_id)` (joined-member-authorized, returns 0 for non-members) because RLS now hides the rows themselves. `CapsuleDetailScreen.fetchPhotos` asks for it alongside the `media` rows and uses it when those come back **empty** (genuinely empty, or hidden by RLS). The locked grid renders `mediaCount` (not `photos.length`, which is empty under the lock).
- **Client gate:** `canSeePhotos = !isLocked || (isOwner && !capsule.owner_preview_locked)`.

---

## Capsule Start Date

An optional `contribution_start_at` — the **mirror image of `contribution_lock_at`**: nobody (owner included, deliberately unlike the lock's owner exemption) can add photos until the start date arrives. For planning a capsule ahead of an event/trip that hasn't happened yet. Ships with a countdown UI, near-term date presets, and a push the moment it opens.

**Schema** (`20260716120000_capsule_start_date.sql`): `capsules.contribution_start_at` + `capsules.contribution_start_notified_at` (both nullable timestamptz), `notifications_type_check` gained `capsule_started`, and `create_capsule_with_owner` gained a trailing `p_contribution_start_at timestamptz default null`. Existing callers are unaffected (PostgREST maps `.rpc()` by name). **The migration drops the old 10-arg `create_capsule_with_owner` overload before `create or replace`** — adding a trailing param changes the type signature, so `create or replace` alone would leave two overloads coexisting and make the original 10-named-arg call ambiguous (PGRST203). RLS enforcement: see "Contribution lock… enforced at TWO layers" above (both the `media` and `storage.objects` INSERT policies check the start gate, no owner exemption).

**Cron + edge function** (`20260716120100_capsule_start_cron.sql` + `supabase/functions/dispatch-capsule-start`) — `* * * * *`, EXISTS-gated, Vault-backed `CRON_SECRET` via the shared `cron_unlock_capsules_secret` (`verify_jwt: false`, own auth check). `claim_capsule_starts` stamps `contribution_start_notified_at` for a small batch and writes one `capsule_started` row per **joined** member; the function sends that batch and claims the next (see "Batches" in [crons-and-notifications](crons-and-notifications.md)).

**Client:**
- `UploadDateSheet` sets the upload dates on Create and Edit; its suggestions (Tomorrow / This weekend / In 3 days / In a week) come from `uploadSuggestions` in `src/lib/createFlow.ts`.
- Create flow — "Uploads open" in the More options sheet's timeline, available in every mode (the start date is independent of `unlock_mode`). Validation: start must be before both the unlock date and the uploads deadline. Threaded into the RPC as `p_contribution_start_at`.
- `EditCapsuleScreen` — "Uploads open" in its More options sheet's timeline, loaded from / saved to `contribution_start_at`, with the same ordering validation.
- `CapsuleDetailScreen` — computes `notStartedYet` from `contribution_start_at`; when true it gates `canUpload` for **everyone including the owner** and disables the main button, and the countdown runs to the start date.
- `HomeScreen` — a capsule whose `contribution_start_at` is in the future is in the `upcoming` phase (`src/lib/homeCapsules.ts`): ring, hero and row count down to the start date, then flip to the unlock countdown once it passes.
- `NotificationsScreen` — renders `capsule_started` (capsule cover with a camera badge, capsule-nav) with "`<title>` is open for photos now" copy.

**Shipped to production** (`ezxxvvmesegegkdeniri`) — both migrations applied, edge function deployed, cron active, bad-token 401 confirmed, and verified end-to-end against live data: a disposable capsule with a past `contribution_start_at` + two joined members produced exactly 2 `capsule_started` notifications (one per member, `pushed_at` set) via the real Vault-auth cron path, the dedup stamp landed, a second invocation returned `{"claimed":0,"notified":0}` (idempotent), and all fixtures were deleted afterward.

---

## Instant Unlock (`claim_capsule_unlock`)

The cron above runs once a minute, so `status` flipped **up to 60s after `unlock_at`** — by far the largest part of perceived unlock latency, dwarfing the ~2 round-trips and the image downloads combined. `claim_capsule_unlock(p_capsule_id)` (`20260801170000_instant_unlock.sql`, `security definer`) lets a **joined member's own client** perform the flip the moment the capsule is due. `CapsuleDetailScreen`'s existing unlock poll calls it instead of just re-reading, and reveals straight off the RPC's returned status rather than waiting for the realtime echo.

- **It cannot open anything early.** The UPDATE is guarded by `unlock_at <= now()` evaluated on the **server** clock, so a tampered device clock buys nothing. `security definer` because the `capsules` UPDATE policy is owner-only but any joined member should be able to trigger it — same reasoning as `check_in`. Verified on prod: a real joined member against a not-due capsule returns `active` and changes nothing; a non-member is rejected with `Not a member of this capsule`.
- **`unlock_mode = 'time'` only.** A `both` capsule additionally needs everyone physically together (`check_in`'s half of the contract); flipping it on the date alone would skip that entirely.
- ⚠️ **The unlock push had to be decoupled from the flip, and this is the subtle part.** `unlock-capsules` derived its push list from the rows its own `update … .eq('status','active')` returned. Once a client can win that race, that update matches **zero rows and nobody gets the unlock push** — including every member who wasn't on the screen, i.e. precisely the audience the push exists for. The notifier now claims independently via **`capsules.unlock_notified_at`** (null = push still owed; `claim_unlock_pushes` leases it, `finish_unlock_pushes` stamps it, see crons-and-notifications). The migration **backfills every already-unlocked capsule**, without which the next tick would blast "your capsule unlocked!" for the entire history.
- ⚠️ **The cron's EXISTS gate had to widen too** — it only fired for `status='active'` capsules, so a client-flipped one would never invoke the notifier and the push would die one layer up instead. Gate now also matches `status='unlocked' and unlock_mode='time' and unlock_notified_at is null`.
- The notify claim is scoped to `unlock_mode='time'` to match exactly who got a push before. **Known gap (pre-existing, not introduced here): proximity/`both` capsules notify nobody on unlock** — `check_in` flips the status and inserts no `notifications` rows at all.
- The `capsules_stamp_unlock_meta` BEFORE UPDATE trigger fires on this flip like any other, so `unlocked_at` / `superlative_voting_closes_at` are stamped identically whichever path unlocked it.

**Media genuinely cannot be preloaded before unlock.** The `media` SELECT policy hides the rows pre-unlock under surprise mode (the default), so there are no `storage_key`s to sign and no bytes to fetch — a deliberate server-side guarantee, not an oversight (see "Surprise Mode"). The grid tiles load their own images once the signed URLs land, cached under `<storage_key>:thumb|full`; don't add `Image.prefetch()`, which takes no `cacheKey` and so only downloads a second copy under the URL. Don't "optimize" this by relaxing the RLS to preload earlier without an explicit product decision; that reverses surprise mode's whole premise.

---

## Proximity Unlock

A capsule's `unlock_mode` (`time` | `proximity` | `both`) controls how it opens:
- `time` — unlocks on `unlock_at` via the `unlock-capsules` cron (the original behavior).
- `proximity` — unlocks when all joined members, at least two of them, are physically together.
- `both` — requires the date to have passed **and** members to be together.

**`check_in(p_capsule_id, p_lat, p_lng)` RPC** (`SECURITY DEFINER`) — a member calls it with their current GPS location. It records the location on their `capsule_members` row (`checkin_lat/lng/at`), then unlocks the capsule if every joined member has checked in within the last 10 minutes and the largest distance between any two of them is `<= proximity_radius_m` (default 100m). A lone member never unlocks: at least two must have joined. Pending invites don't count. Missing or impossible coordinates raise `Invalid location` and record nothing. The capsule row is locked before the check-in is written, so two people tapping at the same moment see each other. Nobody can read the coordinates through the API. It's `SECURITY DEFINER` so any joined member — not just the owner — can trigger the unlock; it authorizes inline (caller must be a joined member). Returns `{ unlocked, checked_in, total, within_range }`. Distance is computed by the `_haversine_m` helper.

**Check-in UI** — `CheckInCard` (`CapsuleDetailScreen`) renders for locked `proximity`/`both` capsules below the buttons (proximity-only has no countdown; `both` shows both). It has a "We're here — check in" button that requests foreground location via `expo-location`, calls `supabase.rpc('check_in', …)`, and shows `N of M here` progress. Every successful check-in reloads the capsule, since it may already be open. A lone joined member is told someone else has to join first: `check_in` needs at least two. If it didn't unlock and the fix is worse than 500 m (iOS Precise Location off), the card says so with an "Open Settings" button. **Once the caller is checked in, the button flips to a confirmed outlined "✓ You're checked in" state** (subtitle "You're checked in — waiting on the group") but stays tappable to re-check-in (check-ins expire after 10 min and everyone must be in range at once). This `iCheckedIn` state is seeded from the caller's own `capsule_members.checkin_at` — the members query selects it and `MemberRow` carries it — but **only if within the 10-min `CHECKIN_WINDOW_MS`**, so it survives navigating away and back yet a stale check-in doesn't falsely show as active. The capsule's realtime channel fires the reveal animation for everyone when the last check-in flips `status` to `unlocked`.

**Unlock-mode picker** — the create flow has On a date / Together / Both tabs on the Details step and in its date sheet; `EditCapsuleScreen` has the same tabs on its Opens card and in its date sheet. Choosing Proximity makes the date row read "When you're together" and skips the date validation; `unlock_at` is `not null` so it still gets a placeholder value (unused for `proximity`).
