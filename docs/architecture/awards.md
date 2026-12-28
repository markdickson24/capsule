# Superlatives (awards)

Part of the Capsule architecture docs, indexed from `CLAUDE.md`. Describes the system as it is now; update in the same change that alters it.

## Superlatives (Awards)

Per-capsule, yearbook-style awards. Members suggest categories; once enough upvote a suggestion it auto-promotes to live; voting opens when the capsule unlocks and runs for an owner-configured window; winners are revealed when the window closes.

### Lifecycle
- **suggest** — any joined member calls INSERT on `superlative_categories` with a label (3–80 chars) and `target_type ∈ {'person','media'}`. RLS verifies `suggested_by = auth.uid()`, capsule membership, and `status = 'pending'`. A statement-level AFTER INSERT trigger (`notify_on_superlative_suggested`) writes `superlative_suggested` rows for every other joined member, at most 10 per member per capsule per hour. Further suggestions are saved without an alert, so one person can't flood the push queue.
- **upvote** — members INSERT into `superlative_upvotes`. The `_promote_superlative` trigger reads the current upvote count + joined-member count; if `count >= ceil(joined/2)` it flips the category's status to `live`. SECURITY DEFINER bypasses the "owner only" UPDATE policy.
- **vote** — members upsert into `superlative_votes` keyed on the composite PK `(category_id, voter_id)`. RLS enforces: voter is self, no self-vote (`target_user_id <> auth.uid()`), category is `live`, voting window is open, and the target row belongs to the category's capsule + matches its `target_type` (checked via the `_superlative_target_valid` helper). Voters can update or delete their own row until the window closes.
- **finalize** — when `now() >= superlative_voting_closes_at` the `close_superlative_windows()` cron picks up the capsule and calls `finalize_capsule_superlatives()`: computes winners with `rank() = 1` (ties = co-winners), archives any pending suggestions that never crossed the threshold, sets `superlative_voting_finalized_at`, and inserts `superlative_won` notification rows for winning members (and uploaders of winning media).

### Voting window
- `capsules.superlative_voting_hours` (1–720, default 48) — owner picks this on Create / Edit in the More options sheet (1 / 2 / 7 days or a custom 1–30 days). A number out of range is clamped as it is typed, and the saved value shows on blur.
- `_stamp_unlock_meta` BEFORE UPDATE trigger stamps `superlative_voting_closes_at = unlocked_at + voting_hours` the moment status flips to `unlocked`. Works for both the time-cron and the proximity `check_in` path.
- 2 hours before close, `dispatch_superlative_closing_soon()` fans out `superlative_closing_soon` notifications and stamps `superlative_closing_soon_sent_at` so it fires once. A capsule with no live award, or whose voting lasts 2 hours or less, is stamped without a notification.

### RLS + anonymity
- `superlative_categories` — members read; members insert (only `status = 'pending'`); owner can update / delete.
- `superlative_upvotes` — members read and upvote pending categories; voters can remove their own upvote.
- `superlative_votes` — **the voter can only read their own rows**. Aggregated counts come from `tally_superlatives(capsule_id)` — a SECURITY DEFINER RPC that returns `(category_id, target_*, vote_count)` rows but only after `now() >= voting_closes_at`. This is what makes the "tallies hidden during voting" rule enforceable on the server.
- `superlative_winners` — read-only for members; writes happen only via `finalize_capsule_superlatives`. The reveal UI reads from this table directly, not from `tally_superlatives`.

### Notifications + push
Three new notification types: `superlative_suggested`, `superlative_closing_soon`, `superlative_won`. All three:
1. Are inserted by a trigger or by the finalize/dispatch functions (rows are durable; the in-app `NotificationsScreen` reads them).
2. Are delivered as Expo pushes by the `send-superlative-pushes` edge function, which the cron calls when any are unpushed (`idx_notifications_award_unpushed` keeps that check cheap). `claim_award_pushes` stamps `pushed_at` on up to 500 rows at a time, closing-soon first, then wins, then suggestions, and the function sends each batch before claiming the next (see "Batches" in [crons-and-notifications](crons-and-notifications.md)). Closing-soon rows whose voting has closed, and people without a push token, are stamped and not sent.
3. Tap routing: the native push handler already routes any `data.capsuleId` to `CapsuleDetail`; `NotificationsScreen` does the same on tap.

The unlock push body is intentionally worded to double as the "voting opens" cue — no separate notification is sent for that moment.

### Cron job
`close-superlative-windows` runs `* * * * *` and executes three statements in sequence each minute:
```sql
select public.dispatch_superlative_closing_soon();
select public.close_superlative_windows();
select net.http_post(... send-superlative-pushes ...);
```
The HTTP call uses the same Vault secret (`cron_unlock_capsules_secret`) as the unlock cron. `CRON_SECRET` is a project-wide Edge Function secret (see "Unlock Cron" → Auth), so both functions read it automatically once it's set anywhere in the project — no separate per-function setup.

### Client integration
- `useCapsuleAwards` (`src/hooks/`) holds the data, realtime and every write, and is mounted by `CapsuleDetailScreen` so its `phase` can drive the screen's main button. `AwardsSheet` (`src/components/capsule/`, with `AwardsVote`, `AwardsSuggest`, `AwardsWinners`, `AwardsParts`) only draws it: a full-height sheet whose vote and suggest pages slide over the list inside the one Modal.
- The phase comes from `awardsPhase()` (`src/lib/awardsPhase.ts`, unit-tested):
  - **voting** — main button "Vote on awards", or "Suggest an award" when nothing is open to vote on. The sheet lists live awards (Vote / Change) and suggestions with an upvote pill.
  - **counting** (closed, not finalized) — main button "Counting votes", not tappable. The awards count still opens a short sheet that says the same.
  - **none** (voting over with no live awards) — main button "Add photos" while uploads are allowed, otherwise a disabled "No awards": nothing can be suggested any more.
  - **winners** — main button "See winners". Tapping a winning photo opens the media viewer inside the sheet's `overlay`, because iOS won't present a second Modal.
- Realtime subscription on `superlative_categories` (filtered to capsule) drives upvote / auto-promote updates. A second subscription on `superlative_winners` INSERTs drives the finalize → reveal transition.
- The screen's own realtime channel on `capsules` UPDATEs catches `superlative_voting_finalized_at` flipping and passes the new value to the hook.

- **Share your award** (`AwardsWinners`, in the winners phase): an award you won has a share button, at the end of its row or top left of the big card, as a sibling of the card so it never presses it. Who won comes from `myAward()` (`src/lib/storyShare.ts`): a person award naming you (ties included), or a photo award won by your photo. A winning video isn't offered. The screen passes `onShareAward` only when the capsule has a shareable photo (native only), and renders `ShareStoryModal` in the sheet's `overlay`, next to the viewer.

### Gotchas
- The voter's own vote IS readable client-side (so "Your vote: X" works). Anonymity is about *other* voters — tallies for them route through the time-gated RPC or the winners table.
- `finalize_capsule_superlatives()` is idempotent: `if v_finalized_at is not null then return`. The cron can hit a capsule multiple times safely.
- The hook takes `closesAt` and `finalizedAt` from the screen's `capsule` state; it doesn't subscribe to `capsules` itself.
- The auto-promote trigger checks `status = 'pending'` before flipping, so concurrent upvotes can't promote twice.
- **The phase advances live when voting closes.** A one-shot timer (capped below `setTimeout`'s 32-bit limit, since the window can be 720h) re-evaluates it at `closesAt`, so someone sitting on the screen sees "Vote on awards" become "Counting votes" without a refetch.
- Cached "no winners" is not shown as "No votes were cast" until a fetch that began after finalization has answered (`settled`).

### Default Awards

A second, parallel path to `live` alongside the suggest→upvote flow above: every capsule can have up to **4 predetermined ("default") awards**, themed by the capsule's `occasion`, inserted already `status = 'live'` — no suggest/upvote gauntlet. Member suggestions still work exactly as described above and coexist with the defaults.

- **`capsules.occasion`** (`wedding` / `vacation` / `party` / `baby` / `milestone` / `general`, default `'general'`) — picked on the create flow's first step ("What are you capturing?"; Trip = `vacation`, Something else = `general`) (no equivalent in `EditCapsuleScreen` — occasion is creation-only, like `owner_preview_locked`). It selects the themed pool `src/lib/awardPool.ts` draws from and, while creating, the suggested opening dates (`src/lib/createFlow.ts`).
- **`src/lib/awardPool.ts`** — pure client-side module (no network calls, since the Create-screen preview happens before the capsule exists): `AWARD_POOL: Record<OccasionKey, PresetAward[]>` (~10 awards per occasion, mixed person/media, themed — sentimental for wedding/baby, playful for vacation/party, reflective for milestone), `pickDefaults(occasion, count=4, exclude=[])` (shuffles + samples, tops up with repeats only if the pool minus exclusions is too small), `pickReplacement(occasion, currentLabels)` (single-slot swap, excludes the other current labels).
- **`set_default_superlatives(p_capsule_id, p_awards jsonb)` RPC** (`security definer`) — the only way a default award reaches `status = 'live'` (the suggest-INSERT RLS policy still forces `status = 'pending'` for client inserts, so this can't be done through a plain `.insert()`). Authorizes inline: caller must be `capsules.owner_id` (checked with `is distinct from`, not `<>` — a null `auth.uid()` must not silently bypass the check) and the capsule must not be `status = 'unlocked'`. **Full-replace, not incremental**: every call deletes the capsule's existing `is_default` rows and re-inserts the given array — safe pre-unlock since no votes can exist yet. Caps the array at 4, re-validates label length (3–80) and `target_type` server-side even though the client already validates.
- **`notify_on_superlative_suggested`** skips rows with `is_default` — seeding/reshuffling defaults never fans out `superlative_suggested` notifications the way a real member suggestion does.
- **`src/components/DefaultAwardsCard.tsx`** — one presentational component, two modes, discriminated by a `mode` prop:
  - `mode="preview"` (no screen uses it now) — fully controlled; the parent owns the `awards` array (seeded via `pickDefaults(occasion)`, re-seeded whenever the occasion chip changes) and passes `onChange`. Nothing is persisted until the capsule itself is created.
  - `mode="manage"` (`CapsuleDetailScreen`, pre-unlock only) — owns its own state: fetches the capsule's current `is_default` rows on mount, and every shuffle/swap/remove calls `set_default_superlatives` directly (optimistic update, rolls back on error). A failed load shows **Try again**, with no list and no "Shuffle all": an empty list would invite replacing the real awards.
  - Both modes render the same 4 award chips with per-slot swap (↻) and remove (×) controls plus a "Shuffle all" button.
  - **Preview is collapsed by default**: the seeded awards are fine to leave alone. Closed, it shows a one-line summary from **`summarizeAwards`** (`src/lib/awardSummary.ts`, unit-tested). It starts open when there are no awards, since "Shuffle all" is the only way to get any. "Shuffle all" renders only while open, because it silently replaces every award.
  - **Manage is always open** and has no title or border of its own; the sheet around it has both.
- **`submitCapsule`** (`src/lib/submitCapsule.ts`) calls the RPC once, right after the capsule is created (non-fatal on error — the capsule is already usable, and the owner can still seed defaults from the capsule page).
- **`CapsuleDetailScreen`** opens `<DefaultAwardsCard mode="manage">` in a sheet, from ••• → Default awards or the awards count, only for the owner while locked: the RPC refuses changes after unlock. Once unlocked, default awards look the same as member-suggested ones; they're ordinary `live` categories with `is_default = true`.
- **`fetchAwardsData`** (`src/lib/awardsData.ts`) selects `is_default` alongside the other category columns so it's available to any future UI that wants to badge defaults differently, though the awards sheet doesn't use it.
