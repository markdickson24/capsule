# Storage, uploads and media display

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## Supabase Storage

Two buckets:
- `capsule-media` (private) — photos and videos
- `avatars` (public) — user profile pictures; cache-bust URLs with `?t=${Date.now()}`

**`capsule-media` SELECT is membership-gated** (`20260722120000_audit_rls_hardening.sql`, "Members can read their capsule media"). The July 2026 audit found the bucket had two out-of-band dashboard SELECT policies both `USING (bucket_id = 'capsule-media')` with **no membership check** — any authenticated user could list/download/sign every capsule's private media (critical live exposure). The replacement policy mirrors the `media` table's own SELECT gate exactly (`joined` membership + `(unlocked OR (capsule owner AND NOT owner_preview_locked))`), so a signed URL can only be minted for an object whose `media` row the caller can already read. Storage-level SELECT governs `list()`, direct download, AND `createSignedUrl` — all three now require membership. If you add a new capsule-media read flow, it inherits this gate. One further arm lets an early look group owner read their capsule's files before it opens (see database-and-rls, "Early look").

**Raw REST uploads require both headers:**
```
Authorization: Bearer <access_token>
apikey: <anon_key>
```
The JS client adds both automatically. `FileSystem.uploadAsync` does not — add `apikey` manually.

**Use `FileSystem.uploadAsync` for native uploads** (iOS/Android). Uses NSURLSession — file bytes never cross the JS bridge, far faster than `fetch(uri).blob()`. Web falls back to `fetch + arrayBuffer + supabase.storage.upload()`.

**For the native `Authorization` header, use `getFreshAccessToken()` (`src/lib/supabase.ts`) — never `sessionStore.get().access_token` directly.** `FileSystem.uploadAsync` attaches the bearer manually and so bypasses the JS client's automatic token refresh. The cached `sessionStore` token can be expired if the app sat idle/backgrounded past the 1h token lifetime, and storage-api rejects a stale token with **HTTP 400 `jwt expired`** (not 401) — which manifests as a generic `Storage 400` upload failure. `getFreshAccessToken()` calls `getSession()`, which on native refreshes an expired token before returning. Do **not** call it on web — `getSession()` can hang there (see Web Auth Gotchas); web uploads go through `supabase.storage`, which refreshes on its own. All five native upload sites (avatar in Profile + Onboarding, media in Preview, CapsuleDetail, and Create's `pendingMedia` auto-upload) route through it.

**`createSignedUrls` response:** map by array index, not `item.path`. Use `signedData?.[i]?.signedUrl`. Signed URLs expire after 3600 seconds.

**Avatar upload path:** `${userId}/avatar.jpg` with `upsert: true`. The `avatars` bucket INSERT/UPDATE RLS is `auth.uid()::text = (storage.foldername(name))[1]`, so **the `userId` in the path MUST be the authenticated user** — derive it from the live session (native: `getFreshSession()`, which returns `{ accessToken, userId }` from the same `getSession()` call; web: `sessionStore.get().user.id`). Never build the path from a cached `profile.id`: if it lags the live session (e.g. after switching accounts) the path folder won't match the bearer token's subject and storage returns 403 `new row violates row-level security policy`. A 403 here is an auth.uid/path mismatch, **not** an expired token (that's a 400 `jwt expired`).
**Media upload path:** `${capsuleId}/${media id}.${ext}` (see Background Upload Queue).

**Cover photos** (`src/lib/capsuleCover.ts`): the owner can pick one at any time, stored at `${capsuleId}/cover/<uuid>.jpg` in `capsule-media` (at most 1600px, JPEG) and named by `capsules.cover_key`. It has its own policies, because everyone sees it while the capsule is still locked:
- Joined members can read only the **current** `cover_key`; the owner can read the whole `cover/` folder, since Storage deletes only what the caller can also select.
- A CHECK keeps `cover_key` inside `<capsule id>/cover/`. Without it an owner could point it at a sealed photo and defeat surprise mode.
- Order matters: save the new key, then delete the old file; when removing, clear the key first.
- With no cover, the hero is the capsule's gradient (`paletteFor`), and its first photo once opened. Lists choose and sign covers with `useCapsuleCovers` ([ui-and-theme](ui-and-theme.md), Capsule covers).

---

## Image Transforms (avoid full-res images in small UI)

⚠️ **Storage Image Transformations bill per distinct *origin image*, not per request or per size variant** — and the Pro plan includes only **100 origin images per month**. Every unique image routed through the render API in a billing cycle consumes one, no matter how many sizes or how many times it's fetched. Budget this before sending any new image class through the render endpoint.

**`transformAvatarUrl(url, displayPx)`** (`src/lib/avatarUrl.ts`) — **no longer transforms.** It returns the public URL unchanged. Avatars are already resized to ≤400px square and compressed at upload time (`ProfileScreen`/`OnboardingScreen`'s ImageManipulator step), so the render endpoint bought negligible bytes while burning one origin image per distinct avatar per cycle — avatars alone exhausted the whole 100/month quota. `displayPx` is kept in the signature so the call sites (`Avatar` in `ProfileScreen.tsx`, `GroupDetailScreen`, `CreateGroupScreen`, `AwardsParts`, `QRScannerScreen`) need no change, and so the transform can be restored on a higher plan without touching them. **Don't "fix" this by reinstating the render path** — the quota, not the byte count, is the binding constraint. (Historical gotcha, still true if it's ever restored: the render API needs both `width` AND `height`; width alone leaves source height and returns a squashed image.)

**Nothing uses the render API anymore — capsule media included.** `transformMediaUrl` (`src/lib/mediaUrl.ts`) used to rewrite every grid thumbnail to `/render/image/sign/`, which meant every distinct photo anyone viewed consumed one origin image: October 2026 alone had 187 new photos + video thumbnails against the 100/month quota. It was deleted. Instead **every photo gets a grid thumbnail at upload time**, exactly like videos already did: `uploadQueue.runTask` runs `makeGridThumbnail()` (`src/lib/imageResize.ts`) on the local file — short side scaled to `GRID_THUMB_PX` (480, `src/lib/thumbSize.ts`), aspect ratio kept, JPEG 0.7 — and stores it at `media.thumbnail_key`. `fetchPhotos` signs that key and shows it as-is (`MediaItem.thumbSignedUrl` for photos, `thumbnailUri` for videos). Aspect is kept (not a square crop) so the same file doubles as the viewer's contain-fit placeholder; the grid crops it with `contentFit="cover"`. Rows without a thumbnail fall back to the full-size `signedUrl` (photos) or the on-device frame loop (videos) — never the render API. `scripts/backfill-photo-thumbs/backfill.mjs` (macOS `sips` + `swiftc`, service-role key from env, rerunnable, `--dry-run`; usage at its top) creates missing photo and video thumbnails and shrinks video thumbnails whose short side is over 480. It always writes a new key and never deletes a superseded object (logged locally), so capsule, account and moderation deletion don't remove those; devices that cached an old video thumbnail under `<storage_key>:thumb` keep drawing it until it goes a week unread. The Profile timeline and Friends rows sign `thumbnail_key` the same way, one signing call per page, with the storage key as expo-image's `cacheKey`; the timeline falls back to the original for photos without a thumbnail and skips such videos. **Don't reintroduce a render-API thumbnail path** without revisiting the quota.

---

## Background Upload Queue (`src/lib/uploadQueue.ts`)

Module-level sequential upload worker, the optimistic-UI backbone for media.
Callers `await uploadQueue.enqueue(entries)` and move on; the queue uploads one
task at a time (web: arrayBuffer + `supabase.storage.upload`; native:
`FileSystem.uploadAsync` via `getFreshAccessToken()`), inserts the `media` row,
and invalidates `capsules` + `capsule:`/`media:`/`signedUrls:` per success.

**Uploads survive an app kill (native).** `enqueue` resolves only once the items are on
disk (`src/lib/uploadStore.ts`), so a camera shot, which exists nowhere else, is never
only in memory.
- One AsyncStorage record per item, `upload:v1:<userId>:<taskId>`, and its file in
  `documentDirectory/pending-uploads/<userId>/`. Paths in the record are **relative**: iOS moves
  the app container on every update. An unreadable record is reported and left alone, file included.
- Order: records, then each file copied to `.part` and renamed (never a truncated file), then the
  tile. Removal: mark the record `done`, delete the files, delete the record. A kill between any two
  steps is finished at the next launch.
- `resume(userId)` loads one user's records; `useShareIntent.native.ts` calls it at the app root
  when the session user is known. `reset()` (sign-out) clears memory only: the items wait for that
  user. `forget(userId)` deletes them, for account deletion.
- If the phone can't store the item, `enqueue` rejects with a message for the user and the caller must
  keep the media. `{ orMemory: true }` (create flow, where the capsule already exists) queues in memory instead.
- A local file is deleted only after its row is confirmed, or when the user removes the item.
- Web stays in memory only.

**Every attempt can be repeated.** The task id is the `media.id`, and names the storage objects:
`<capsuleId>/<id>.<ext>`, `_alt`, `_thumb`. "Already exists" from storage, and a duplicate `media_pkey`, both
mean an earlier try landed: success. Don't mint a new id or key on a retry. The client never deletes
storage objects after a failed insert: non-owners aren't allowed to (it failed silently), a retry needs the
file, and the row may exist with only its response lost.

**Refusals** (`status: 'failed'` with `refusal`): `full` (`PHOTO_LIMIT_REACHED`), `closed` (past
`contribution_lock_at`), `gone` (capsule deleted or left). The item and its file stay on the phone; the user can
save it to Photos, try again or remove it. Before accepting a refusal the queue looks for its own row, because the
limit trigger and RLS run before the primary key check. In a locked surprise capsule that row is
invisible, so an item whose response was lost just before the capsule filled can show as refused though it is
in. A `gone` item has no screen, so a toast offers to save it, again at each launch.
A capsule that hasn't started isn't a refusal: the task waits with `notBefore`.

**Multi-capsule fan-out uploads each file once, not once per capsule.**
`PreviewScreen`'s multi-select "Add to Capsule" enqueues one task per
(capsule × media) pair in a single `enqueue()` call — selecting 3 capsules for
5 photos used to mean 15 full device-to-storage uploads of the same 5 files.
`runTask` now routes every upload (main, dual `altUri`, and video thumbnail)
through `copyOrUpload()`, keyed by the **source local uri** in one of three
module-level `Map`s (`mainUploadCache`/`altUploadCache`/`thumbUploadCache`).
The first task for a given uri does the real `prepareForUpload` + `uploadFile`
and caches the resulting `{ key, size, ext }`; every later task for the same
uri (i.e. the same file going to another capsule) does a bucket-side
`supabase.storage.from('capsule-media').copy(cachedKey, newKey)` instead —
zero device bytes. The storage INSERT RLS policy validates the *destination*
path's own capsule membership (identical check to a direct upload), so a copy
is permitted for exactly the capsules the caller could upload to directly;
verified against the live policy definitions rather than a device run — copy
succeeds iff a normal upload to that destination would.

⚠️ **That reasoning covered only the destination. A copy also has to READ the
source, and that side is not symmetric.** The `capsule-media` SELECT policy is
`status = 'unlocked' OR (capsule owner AND NOT
owner_preview_locked)` — so under **surprise mode, which is ON by default**,
nobody can read a locked capsule's objects, *including the person who just
uploaded them*. RLS makes the row invisible, so storage answers `400 Object not
found` rather than a permission error, and the whole upload task failed.
Multi-selecting into two capsules where the first is a locked surprise-mode
capsule is the **default shape**, not an edge case; it reached production and
surfaced in Sentry as `Error: Object not found` on
`POST /storage/v1/object/copy`. `copyOrUpload()` now **falls back to a real
upload** on any copy failure, dropping the cache entry first (an unreadable
source stays unreadable for the batch, so retrying a doomed copy per task just
costs a round-trip each). The optimisation degrades into the thing it optimises
instead of breaking the upload, and reports through `reportError` so the cost
stays visible. The three caches are
cleared when the queue fully drains (`work()`), so an unrelated later batch
never copies from a stale key. Main + alt also now upload **concurrently**
(`Promise.all`) instead of sequentially — free wall-time win on swappable
dual photos regardless of cache hit/miss.

The loop waits at most `TASK_TIMEOUT_MS` (3 minutes of foreground time) per task, because RN's
network primitives never time out a dead connection. The transfer can't be cancelled, and iOS
background sessions wait for signal, so it often finishes later. The attempt is therefore kept: the tile
says failed, a late success removes it, Retry rejoins the running attempt (a new one starts after two spent
budgets), and removing the item stops its row from being written. `cacheGeneration` keeps an upload
that straddles a drain from writing into the next batch's dedup cache.

**Video thumbnail at upload time:** for `mediaType === 'video'` (native only —
`expo-video-thumbnails` has no web implementation), `runTask` grabs a frame
from the **local** file via `VideoThumbnails.getThumbnailAsync(task.uri, { time: 0 })`
right after the main upload, passes it through `makeGridThumbnail()` like a photo
(short side 480, JPEG 0.7; the raw frame is used if only that resize fails),
uploads that JPEG to `${capsuleId}/${task.id}_thumb.jpg`,
and sets it as
`media.thumbnail_key`. Best-effort — on failure `thumbnail_key`
stays null and `fetchPhotos` falls back to its old client-side
generation-from-`signedUrl` path for that row (see CapsuleDetailScreen section
below). This is the fix for the pre-existing "every member's device downloads
and decodes the whole remote video just to draw a grid cell" pathology, and
incidentally gives web capsules with videos a real thumbnail for the first time.

**Resize before upload:** `runTask`'s `prepareForUpload` step runs every photo
(main + `altUri`) through `resizeForUpload()` (`src/lib/imageResize.ts`) before
`uploadFile`. This is the one place all photo uploads converge — library
picker, share-intent, and camera. `resizeForUpload` checks width via `Image.getSize`
(a header read, not a decode) and only resizes down to 1920px/compress 0.82 if
the source is wider; it never upscales and is a no-op for already-camera-sized
images. Without this, library-picked photos uploaded at full device
resolution — 5–10x the bytes of the in-app camera path for no visual gain at
display size. When the resize actually runs, the output is always JPEG
(`ImageManipulator`'s default save format), so `prepareForUpload` also bumps
the task's `mimeType`/extension to `image/jpeg` in that case — otherwise the
original mimeType from the picker/share-intent asset is kept as-is.

**Video re-encode before upload:** Storage rejects any object over the
project-wide upload limit (**50 MB**; the `capsule-media` bucket sets no limit
of its own) with `413 EntityTooLarge`, surfaced as "Storage 400"
(REACT-NATIVE-E). Library videos used to upload untouched, and a 4K iPhone clip
passes 50 MB in seconds; dual-camera recordings run at 8 Mbps (~60 MB/min).
`prepareForUpload` now sends every native video through `prepareVideo`:
`probeVideo` reads the displayed size and duration, `videoCompressionPlan()`
(`src/lib/videoCompression.ts`, Tier 0 tested) decides, and `compressVideo`
(`expo-video-stitcher`) re-encodes to H.264/AAC MP4 with the long side ≤1920px,
≤30fps, at a bitrate sized per clip to fit a 42 MiB budget (headroom for
encoder overshoot; clamped 1.5–6 Mbps, so a 120s Pro clip lands ~2.8 Mbps). A
video already ≤1080p and under budget uploads as-is. The encode reads through
the asset's own video composition, so rotation is baked in and iPhone HDR (HLG)
is tone-mapped to Rec.709 rather than washed out. It runs inside
`copyOrUpload`'s `produce()`, so a multi-capsule fan-out encodes once. A failed
encode is reported and falls back to the original. The encoder's average
bitrate is a target, not a cap, so an encode that still comes out over 50 MB
(REACT-NATIVE-M: 56 MB) gets one corrective pass from the original at ≤1280px
and a bitrate scaled by the overshoot (`videoRetryPlan()`, floor 600 kbps).
Anything still over 50 MB throws before the upload starts. Video tasks get a 5-minute timeout
(`VIDEO_TASK_TIMEOUT_MS`) instead of 3 to cover encode time. The thumbnail is
still taken from the original local file. Web uploads are untouched.

**Location is stripped.** Library and shared videos can carry GPS, so they are always re-encoded
(`compressVideo` writes no source metadata), and small JPEG/HEIC photos that skip the resize get one re-encode.
The caller's `mimeType` marks them: camera captures have none. If the video encode fails the original is
uploaded, location included.

Failures stay in the queue as `status: 'failed'` tasks: `retry(id)` / `dismiss(id)`. `useUploadTasks(capsuleId)`
(`src/hooks/useUploadTasks.ts`) is the reactive subscription;
`getProgress(capsuleId)` returns per-capsule `{done,total}` since that
capsule's queue was last empty. When the whole queue drains it fires one toast
(`uploadBatchToast` in `src/lib/mediaErrors.ts`) through the global ToastHost, `toast.error` if anything
failed or was refused, so completion reaches the user wherever they navigated.

**Optimistic-action pattern** (used by NotificationsScreen accept/decline,
ManageMembersScreen remove, HomeScreen restore, CapsuleDetail archive): snapshot
the current state → apply the state change / navigate immediately → fire the
write with `.then(({ error }) => …)` → on error restore the snapshot and
`toast.error(...)`. For invite accepts, `read_at` is persisted only **after**
the membership write commits — persisting it up front on a failed accept would
orphan the invite.

---

## Capture time (`media.taken_at`)

When the photo or video was taken, sent with the insert as `PendingMedia.takenAt` → `UploadEntry.takenAt`. Null when unknown, and readers fall back to `uploaded_at` (`momentOf` in `relive.ts`): everything added before the column existed or by an older build, videos picked from the library (the picker gives no date) and anything from the share sheet. `validTakenAt` (`src/lib/takenAt.ts`) drops dates that are unreadable, in the future or before 1990. Only Relive it reads it; the grid and viewer still go by upload time.

## Share-to-story images

The cards draw capsule photos from their original signed URLs (the same cache keys as the grid and viewer), never the render API. The captured image is a temp file on the device; nothing is uploaded or stored.

---

## Media Grid Layout

For equal-width thumbnail rows, use `flex: 1, aspectRatio: 1` — **not** `width: Dimensions.get('window').width / 3`. Dimensions doesn't account for parent padding. Set `gap` on the row container.

"+N more" overlay: count is `photos.length - 2` (not `- 3`) because the overlaid photo is itself not fully visible.

`MediaGalleryModal`: `FlatList` with `numColumns={3}`, `columnWrapperStyle={{ gap: 2 }}`, `ItemSeparatorComponent` for row gaps.

---

## Image Loading (`expo-image`)

All remote images use `Image` from `expo-image`, **not** from `react-native`. `expo-image` provides native disk + memory caching — after the first download, images load from cache on subsequent views.

```tsx
import { Image } from 'expo-image';

// expo-image uses `source` as string (not { uri }), `contentFit` (not resizeMode)
<Image source={url} contentFit="cover" transition={200} />
```

- `transition={200}` for smooth fade-in as images load
- `contentFit` replaces `resizeMode`: `"contain"` for full-screen viewer, `"cover"` for thumbnails
- Applied in: CapsuleDetailScreen (viewer + grid + gallery), ProfileScreen (Avatar), PreviewScreen, OnboardingScreen
