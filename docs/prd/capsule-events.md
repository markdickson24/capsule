# PRD: Capsule Events

**Status:** Draft — design exploration, not scheduled
**Owner:** Mark Dickson
**Last updated:** 2026-12-19
**Design:** [Figma — "Capsule Events — draft"](https://www.figma.com/design/2sejMpqFVpRqm1PCqIX2Nj) (4 flow sections, Components, Read me)
**Related:** `docs/monetization-strategy.md` (Event Pass, B2B host tier), `docs/architecture/*`

---

## 1. Summary

Capsule Events is a separate **Events** area of Capsule for big, planned occasions: weddings first, then bar/bat mitzvahs, birthdays and similar. A couple or a **wedding planner** pays a one-time price per event (no subscription). Guests add photos and videos **without installing the app** by scanning a QR code on the table: an App Clip on iPhone, a web page elsewhere. They identify themselves with **name + phone number** only. Everything stays locked until the unlock date. **Viewing requires the full app**, and the guest's phone number carries their uploads into their account when they install it. Moderators (the planner, the couple, or anyone the owner chooses) can hide unwanted uploads before the reveal. An optional **live reveal** shows uploads on a screen at the party.

## 2. Problem and why now

- **Pro's limits don't fit events.** Pro caps a capsule at 50 members, 1,000 photos and 2-minute videos (`src/lib/tierLimits.ts`). A 150-guest wedding blows past these, and a subscription is the wrong purchase for a one-off occasion.
- **App install is the biggest friction at a party.** Today every guest must download Capsule and create an account before adding a photo. At a reception with grandparents and spotty signal, most won't.
- **Planners are a distribution channel.** A planner who bundles Capsule into a package brings it to every client and puts it in front of every guest. One planner means many events and thousands of guests.
- **The unlock is a growth loop.** Every guest who uploads gets a text when the capsule opens, and viewing requires the app. A 142-guest wedding is 142 reasons to install.
- **Capsule already has most of the building blocks:** QR joins, time-locked unlock, surprise mode, awards, upload queue, video re-encode, report/block.

## 3. Goals, non-goals, anti-goals

**Goals**
- A couple or planner can set up an event in under 5 minutes and print QR table cards.
- A guest can add photos in under 60 seconds from scanning, with no install and no password.
- Every guest who uploads can view the capsule after unlock by installing the app and signing in with the same phone.
- Hosts can remove inappropriate content before anyone else sees it.
- Planners can manage many client events and put their brand on them.

**Non-goals (v1)**
- Ticketing, RSVPs, seating, registries (Partiful/Zola territory).
- Professional photographer delivery or print products.
- AI auto-moderation (a later upsell; see §9).
- An Android Instant App (Google has wound it down; Android uses the web page).
- A separate spin-off app. Events lives inside Capsule as a tab; a spin-off can come later if it takes off.

**Anti-goals (failure even if it "works")**
- A guest loses photos because they had no signal or the code didn't arrive.
- A guest sees an inappropriate photo at the live reveal.
- The couple is spoiled on the surprise without choosing to be.
- Viewing is possible without the app (this would kill the growth loop).
- Events pricing feels like a subscription or nickel-and-dimes guests. **Guests never pay.**

## 4. Users and roles

| Role | Who | Can |
|---|---|---|
| **Owner** | Couple, family, or planner who bought the event | Set up the event, branding, unlock date, settings; assign moderators and co-hosts; hand off ownership |
| **Co-host** | Couple when the planner is the owner, or vice versa | Same as owner except billing and deleting |
| **Moderator** | Anyone the owner assigns (planner, maid of honor, parent) | See uploads before the unlock; hide, restore and (in approve-first mode) approve |
| **Guest** | Anyone with the QR code or link | Upload (no app); view after unlock (app required) |
| **Planner** | A business account holding event credits | Everything an owner can do, across many events; brand badge; dashboard |

Moderators give up the surprise, because moderating means seeing uploads. Setup must say so plainly ("Moderators see uploads before the unlock. Let your planner moderate to keep the surprise.").

## 5. Product principles

1. **Contributing is free and frictionless; viewing is the install moment.**
2. **Add later is first-class.** Photos live on guests' phones; the upload window stays open until the unlock.
3. **The phone number is the guest's identity** across events and into the app.
4. **Nothing is public until the unlock,** except to moderators and the optional live reveal.
5. **Planner-friendly by default:** branding, bulk setup, and hand-off to the couple.
6. **Reuse Capsule's existing building blocks** (unlock, surprise mode, upload queue, awards). Don't fork them.

## 6. User flows

Screen IDs match the Figma file.

### 6.1 Host setup (Figma §1)
1. **A1 · Events tab.** Hosting / Attending toggle. Planner credit card ("7 of 10 event credits left", Buy more). Upcoming, Live and Delivered events as cards.
2. **A2 · Create event** (Partiful-style). Cover photo → event type chips (Wedding, Bar/Bat Mitzvah, Other) → names in serif ("Olivia & James") → rows: event date, venue, unlock time, hosts.
3. **A3 · Event settings.**
   - *Unlock:* date (default: next morning); **Live reveal at the party** toggle (off by default; turning it on forces approve-first).
   - *Guests:* upload without the app (on), videos (on, length cap), upload window close time.
   - *Moderation:* moderators list; **Approve before adding** toggle (off by default).
   - *Branding:* planner badge.
4. **A4 · Pricing.** Single event, Planner pack and Live reveal add-on. All prices are `$XX` placeholders.

### 6.2 Running the event (Figma §2)
- **B1 · Event dashboard** (Posh-style): lock status ("Locked · opens in 2 days"), counts (guests, uploads, new to review), and rows for Review uploads, QR table cards, Guests, Moderators and Hand off to couple. Primary action: Show QR code.
- **B2 · QR table card:** printable card with "Share your photos", couple names, QR code, "Scan with your phone camera. No app needed", unlock date, and "Planned by <Planner> · made with Capsule". Print (PDF) and copy-link actions.
- **B3 · Moderator review:** New / All / Hidden tabs, banner "Only moderators see this", grid with uploader names and multi-select, and actions **Hide** (destructive) and **Keep** (marks seen). Hidden items go to a restorable bin.
- **B4 · Planner dashboard:** credits left, live events, guests reached; brand badge editor (shown on table cards, event cover and the reveal); list of client events; Buy more credits.

### 6.3 Guest upload — no install (Figma §3)
1. **C1 · Scan → App Clip card** (iPhone) or web page (Android/other): cover, names, "Add your photos", Open.
2. **C2 · Name + phone.** Explain that no app or password is needed, and that the number gets a code now and a text when the capsule opens.
3. **C3 · 6-digit SMS code.** Autofill from Messages, change number, resend timer.
4. **C4 · Pick photos/videos.** Per-item progress, "You can close this", Add more.
5. **C5 · Confirmation:** "5 photos added · opens Sun Jun 15, 10 AM · we'll text you". Locked teaser ("1,208 photos from 142 guests are waiting"). Install prompt (SKOverlay): "Get the app to see it when it opens".

### 6.4 Unlock (Figma §4)
1. **D1 · Unlock text** to every phone-verified guest: "Olivia & James's wedding capsule is open! 1,208 photos from 142 guests, including your 5. See them: <link>".
2. **D2 · Phone sign-in** after install: "We found you from the wedding". Event card with their uploads → Continue with this number. Users with an existing account link the number in Settings instead.
3. **D3 · Opened event** under Events → Attending: hero with the planner credit; filters for All, Videos, Your uploads and Awards; standard capsule grid.

### 6.5 Live reveal — optional add-on (Figma D4)
- A landscape 1920×1080 slideshow for a TV/projector: names in serif, "Added by <guest> · just now", LIVE counter, a "Scan to add yours" QR code, and the planner credit.
- A host remote on the phone: Pause, Skip, Hide this photo, End reveal.
- **Approve-first is forced on:** only moderator-approved uploads appear on screen.
- **Requires venue internet** (Wi-Fi or a hotspot). Setup warns about this when the toggle is turned on.

## 7. Functional requirements

Priority: **P0** = launch blocker, **P1** = launch target, **P2** = fast follow.

### Event setup and ownership
- **EV-1 (P0)** Create an event with type, names, date, venue, cover, unlock time and upload window.
- **EV-2 (P0)** An event is a capsule underneath: same unlock, surprise and media pipeline. Event limits replace the owner's tier limits (see §8).
- **EV-3 (P0)** Owners can add co-hosts and moderators.
- **EV-4 (P1)** Hand off: the planner transfers ownership to the couple. Whether the planner keeps any access afterward is an open question (§15).
- **EV-5 (P1)** The planner badge appears on the cover, table cards and reveal.
- **EV-6 (P1)** Printable table-card PDF and a copyable upload link.
- **EV-7 (P1)** Guest-list import: the owner/planner uploads names and phone numbers (CSV or contacts) so guests can be texted even if they never scanned.

### Guest contribution
- **GU-1 (P0)** Upload from the QR code without installing: App Clip on iOS, web page everywhere else.
- **GU-2 (P0)** Identify by name + phone, verified by a 6-digit SMS code.
- **GU-3 (P0)** Photos and videos. Videos go through the same 1080p re-encode / 42 MiB budget as the app (`prepareVideo`). Storage rejects objects over 50 MB.
- **GU-4 (P0)** Resumable, retrying uploads with per-item progress. The guest can close the App Clip or page without losing completed items.
- **GU-5 (P0)** Uploads are accepted until the upload window closes (default: at unlock). The table-card copy says "Add your photos anytime before <unlock date>".
- **GU-6 (P1)** If the SMS code can't be delivered, accept the upload as **unverified**. It goes to moderators flagged "Unverified", and the guest verifies later via the unlock or reminder text.
- **GU-7 (P1)** The confirmation screen shows the install prompt (SKOverlay on iOS, store link on web).

### Moderation
- **MO-1 (P0)** Moderators can see every upload before the unlock (a narrow exception to surprise-mode hiding).
- **MO-2 (P0)** Hide and restore. Hidden items are excluded from the unlock and the live reveal. The bin empties when the event unlocks.
- **MO-3 (P0)** Report/block is available to all viewers after unlock (App Store rules for user-generated content; Capsule already has it).
- **MO-4 (P1)** Approve-first mode: uploads stay pending until approved. Optional normally; forced on when live reveal is enabled.
- **MO-5 (P1)** The review queue shows the uploader's name, unverified flag and time; supports multi-select.
- **MO-6 (P2)** AI content filter flags explicit or violent uploads into the review queue (paid add-on; see §9).

### Unlock and conversion
- **UN-1 (P0)** At unlock, text every phone-verified guest (plus guest-list numbers with uploads) with a link to view.
- **UN-2 (P0)** The full app supports **phone sign-in** (SMS OTP). Signing in with a guest's phone number gives them the same identity, so their uploads and membership are already there.
- **UN-3 (P0)** Existing app users can **link a phone number**. If that number already belongs to a guest-only identity, its uploads and memberships merge into the existing account.
- **UN-4 (P1)** Morning-after reminder text to everyone known ("Back in service? Add your photos").
- **UN-5 (P1)** The opened event appears under Events → Attending, with a "Your uploads" filter.
- **UN-6 (P2)** Awards (existing superlatives) for events.

### Planner
- **PL-1 (P1)** Planner account with credit balance, purchase history and brand profile (name, logo).
- **PL-2 (P1)** Planner dashboard listing all client events and their status.
- **PL-3 (P2)** Bulk/templated event setup (default settings, cover, card design).

### Live reveal
- **LR-1 (P2)** Full-screen landscape slideshow of approved uploads, updating in real time.
- **LR-2 (P2)** Host remote: pause, skip, hide current, end.
- **LR-3 (P2)** Connectivity warning and "bring Wi-Fi or a hotspot" guidance when enabled.

## 8. Pricing and packaging

**All prices are placeholders.** They are deliberately not decided yet.

| Product | Price | Buyer | Includes |
|---|---|---|---|
| **Single event** | `$XX` one-time | Couple/family | Unlimited guests & uploads, photos + video, upload without the app, moderators + hidden bin, printable QR cards |
| **Planner pack** | `$XXX` (e.g. 5 events · `$XX` each) | Planner | Event credits that never expire, brand badge on every event, planner dashboard, hand-off to the couple |
| **Live reveal add-on** | `+$XX` per event | Either | Live slideshow + host remote; forces approve-first |
| **AI moderation** (later) | `+$XX` | Either | Auto-flagging into the review queue |

- **Event limits are separate from Pro.** Events must never count against a host's 3 active free capsules, and Pro's member/photo caps don't apply. Add an event limits shape to `tierLimits.ts` (and mirror any SQL-side cap, as the capsule cap is today).
- **Guests never pay** (consistent with the monetization strategy).
- **Cost inputs pricing must cover:** SMS (verification + unlock + reminder, a few cents each × guests), storage for roughly 1,000+ items per wedding (mostly originals and videos; thumbnails are generated at upload, never via the Supabase render API), and App Store's cut.
- **Purchase channel:**
  - In-app: consumable IAP via RevenueCat (`Capsule Pro` entitlement is unaffected).
  - Planners: likely a web checkout (Stripe through RevenueCat), allowed for US link-outs after the Epic ruling.
  - To confirm: whether a per-event purchase should be a consumable credit or a non-consumable unlock.

Previous thinking in `docs/monetization-strategy.md` priced the consumer Event Pass at $29.99 and the Pro version at $49.99. Use it as a starting point, not a decision.

## 9. Moderation: market research (Dec 2026)

How similar wedding/event photo apps handle inappropriate uploads:

| Level | Who does it | Notes |
|---|---|---|
| **Remove after the fact** (most common) | POV, The Guest, WedUploader | POV hosts can delete as uploads arrive; deletions also leave the live photo wall. POV also lets hosts choose whether guests see everyone's photos. No approve-first found. The Guest appears to show everything to everyone immediately. |
| **Approve first** (optional mode) | Fotify, EventShot, Guestpix | Uploads go into a review queue before anyone sees them. |
| **AI filter** (newer, often paid) | Kululu (Aug 2025), Fotify (paid add-on, from ~$29.99) | Flags explicit/suggestive/violent/manipulated content, especially before the live slideshow. |

Sources are mostly vendor pages, so these are the companies' own claims: [POV](https://apps.apple.com/us/app/id1636032890), [POV business guide](https://pov.camera/blog/corporate-event-photo-sharing-ultimate-guide), [Fotify approve/reject](https://fotify.app/help/photo-sharing/approve-reject-photos), [EventShot](https://apps.apple.com/app/id6760278939), [Guestpix](https://help.guestpix.com/article/55-can-a-host-approve-photos-videos-before-sharing), [Kululu](https://www.kululu.com/blog/product-updates-august-2025), [Fotify comparison](https://fotify.app/blog/best-wedding-photo-sharing-apps-2026/).

**Capsule's position:** Capsule's built-in lock gives it an edge. Because nothing is public until unlock, remove-after works quietly as the default. Approve-first is optional and becomes mandatory for the live reveal, where one bad photo does the most damage. AI filtering comes later as an upsell, with planners as the likely buyers.

## 10. Connectivity: beaches, woods, bad venues

**Constraint:** with no service, the App Clip can't launch (iOS downloads it on first scan), the web page can't load, and SMS codes can't arrive. Offline capture inside the App Clip isn't the answer. **The design separates when photos are taken from when they're added**, since photos are already saved on guests' phones.

1. **Add later is the default.** The upload window stays open until unlock; the card says "anytime before <date>".
2. **Collect numbers before the event, while people have service:**
   - QR codes on invitations, save-the-dates and welcome bags.
   - Planner guest-list import (EV-7).
3. **Morning-after reminder text** to everyone known (UN-4).
4. **Make weak signal survivable:** resumable uploads (Supabase Storage supports TUS), small previews first and originals second, automatic retry, "you can close this".
5. **Never drop an upload because the code didn't arrive** (GU-6: unverified → moderator queue).
6. **Live reveal is the only feature that truly needs venue internet** (LR-3: warn when enabled and suggest a hotspot or Starlink Mini).
7. **Unlock defaults to at least the next morning.** For remote/destination events, suggest a 2–3 day window.

**To verify early:** whether an App Clip's uploads survive being backgrounded or closed. If not, the reminder text is the safety net.

## 11. Technical considerations

This section maps the plan onto the codebase. Read the linked architecture doc before changing each subsystem.

### 11.1 Data model (proposal)
- **`events`** (1:1 with `capsules`): `capsule_id`, `event_type`, `event_at`, `venue`, `planner_id` (nullable), `live_reveal_enabled`, `moderation_mode` (`remove_after` | `approve_first`), `upload_window_end_at`, branding fields.
  - Prefer extending the capsule over forking it, so unlock, surprise mode, awards and media all keep working.
  - Create through an atomic RPC, like `create_capsule_with_owner` (direct inserts are disallowed by convention).
- **Roles:** moderator/co-host on `capsule_members` (or a sibling table). Membership tests still mean `joined_at is not null`. Never query `capsule_members` inside its own policy; use a SECURITY DEFINER helper such as `is_event_moderator(capsule_id)`.
- **`media.moderation_status`:** `visible` | `hidden` | `pending` | `unverified`. If clients write it, it needs a column grant (`grant update (col)`), as for `caption`. Prefer a moderator RPC.
- **`event_guests`:** imported guest list and verified guest identities (`name`, `phone_e164`, `verified_at`, `user_id`, `reminded_at`, `unlock_texted_at`). Claim-and-stamp columns for sends.
- **`planners` / `planner_credits`:** a credit ledger written only by the RevenueCat/Stripe webhook (`service_role`), like `subscription_tier`.

### 11.2 Identity: phone as the guest key
- **Today:** auth is email/password, Google and Apple with PKCE (`auth-and-navigation.md`). There is **no phone sign-in**.
- **Option A (likely):** guests get a real Supabase Auth user via phone OTP (`signInWithOtp({ phone })`). The App Clip, the web page and the full app all sign in the same way, so the identity carries over without migration. This needs an SMS provider configured in Supabase (Twilio/MessageBird/Vonage).
- **Existing users with email accounts:** "Link phone" uses `updateUser({ phone })` with OTP confirmation. If the number already belongs to a guest-only user, a service-role merge moves that user's `media` and memberships, then deletes the shell user (UN-3). Design this carefully: it's the riskiest server-side piece.
- **`users.phone` is not client-readable** (column grants exclude it). Keep it that way: guest lists and phone matching run server-side.
- Module-level state in the App Clip/web (upload queue, session) must be bound to the user id and cleared on sign-out, per existing rules.

### 11.3 App Clip
- Needs a native App Clip target. `ios/` is gitignored and regenerated by prebuild, so it must come from a **config plugin** (never hand-edit `ios/`). Requires EAS/dev builds, not Expo Go.
- **Size limit:** QR/camera launches are "physical" invocations, capped at **15 MB** (only digital-only App Clips get the iOS 17 100 MB limit). A full React Native bundle likely won't fit. Plan a **small native (SwiftUI) clip:** phone OTP, photo picker, upload. Verify against current Apple limits before committing.
- Set up the App Clip experience in App Store Connect, the `appclips:` associated domain, and the AASA file on the web domain (Netlify `landing/` already hosts the join page).
- Share the session and pending uploads with the full app through an App Group container, so installing after the clip is seamless.
- Avoid the extension target-name collision rule (no target may sanitize to `Capsule`).

### 11.4 Web fallback (Android / non-App-Clip)
- Mobile web page at the same URL as the App Clip, served from `landing/` (Netlify).
- Phone OTP via Supabase JS; uploads via signed upload URLs or resumable uploads. It must respect the same 50 MB cap.
- **Video re-encode** can't run the native `prepareVideo` on the web. Options: cap video length/size client-side, or transcode server-side. Decide before launch (open question).

### 11.5 Uploads and media
- All app uploads go through `uploadQueue` (`src/lib/uploadQueue.ts`); the App Clip/web reimplement the same contract (auth + `apikey` headers, fresh token).
- Generate thumbnails at upload (`thumbnail_key`). **Never route event images through Supabase's render API** (per-origin-image billing; it previously pushed the project over quota).
- **Don't relax `media` RLS for guests.** Surprise mode depends on it. The moderator exception must be a narrow definer-helper path, and hidden/pending media must stay invisible to guests after unlock too.

### 11.6 Messaging and crons
- New edge functions/crons:
  - Unlock text (UN-1).
  - Morning-after reminder (UN-4).
  - Optionally a "your upload is unverified" follow-up.
- Follow the existing rules:
  - Authenticate with `requireCronSecret`; it fails closed.
  - Gate per-minute crons with EXISTS, and use claim-and-stamp (`update … where <stamp> is null returning`).
  - Dedupe across tiers.
- SMS is a new cost line: rate-limit OTP requests per number/IP to prevent SMS pumping fraud.
- Push (Expo) for guests who already have the app: chunk ≤100 messages per request; user-authored text goes in the body, never the title.

### 11.7 Navigation
- **Proposed tab bar:** Home · Events · Camera · Activity · Profile. Create moves to a + on Home, keeping the bar at 5 tabs.
- Event links route through `parseDeepLink`. A link never writes membership on its own; joining goes through the confirm sheet (the App Clip's verified upload is the explicit join action).

### 11.8 Release realities
- **Client changes** (Events tab, phone sign-in, App Clip) ship only via EAS build → TestFlight → App Review. **Server changes** (tables, RLS, edge functions) go live immediately and must keep working with every installed app build: older builds will see event capsules as plain capsules, so event capsules must not break them.
- **App Review risks:**
  - User-generated content in the App Clip needs report/filter capability.
  - Apple discourages forcing sign-up before an App Clip is useful; phone verification is a light step, but consider offering **Sign in with Apple** in the clip too.
  - The reviewer account must be able to exercise Events without a paid credit (see the reviewer-account rules: never comp it to Pro).

## 12. Design

- **Figma:** [Capsule Events — draft](https://www.figma.com/design/2sejMpqFVpRqm1PCqIX2Nj). Flows: 1 · Host setup (A1–A4), 2 · Running the event (B1–B4), 3 · Guest App Clip (C1–C5), 4 · Unlock (D1–D4). Plus local components and color variables.
- **Visual language:** Capsule's dark theme and accent (`useTheme()`); a serif (Cormorant Garamond) for event names only; light cream print card for table cards. Inter stands in for SF Pro in Figma (SF Pro needs the Apple font license accepted).
- **Mobbin references:**
  - [Partiful create event](https://mobbin.com/screens/9b9ffde6-78c0-4ff1-98ab-60f4eeba0d52) (cover, inline title, icon rows, "+ add" chips)
  - [Posh event overview](https://mobbin.com/screens/74308f26-08de-441c-8ee7-257362cf852a) (stats + action list)
  - Code entry: [Givingli](https://mobbin.com/screens/e015c5a3-c996-46ed-8ae3-3f5cdb7ade90) and [Airbnb](https://mobbin.com/screens/dff2d093-3630-46de-bfe8-e101abd910cf)
  - Multi-select grids: [Snapchat](https://mobbin.com/screens/a6d40d6c-4420-4334-bde0-9ac2663a5965) and [Instagram](https://mobbin.com/screens/13bc2a58-d6a6-4ebb-af9c-f128da691fad)
- **Not yet designed** (from the connectivity discussion):
  - Guest-list import.
  - Upload-window setting.
  - "Offline? Add later" App Clip state.
  - "Unverified" label in review.
  - Live-reveal connectivity warning.
  - Revised table-card copy.

## 13. Success metrics

- **Guest upload conversion:** QR scans → verified uploads (target to set after a pilot).
- **Uploads per guest** and **% of guests uploading** per event.
- **Unlock → install rate:** guests texted at unlock who install and sign in (the core growth metric).
- **Events per planner** and planner repeat purchase.
- **Moderation load:** % of uploads hidden; median time to review.
- **Lost-upload rate:** started vs. completed uploads (watch for connectivity failures).
- **Unit economics per event:** SMS + storage + store cut vs. price.

## 14. Phasing (suggested)

1. **Spike:**
   - App Clip feasibility: size, background upload behavior, config plugin.
   - Phone OTP in Supabase plus an SMS provider.
   - Pricing decision.
2. **v1 (couples):** events table + Events tab, create/settings, QR cards, web + App Clip upload with phone OTP, remove-after moderation, unlock text, phone sign-in + link/merge, single-event purchase.
3. **v1.1 (planners):** planner account, credits, brand badge, dashboard, hand-off, guest-list import, reminder text.
4. **v2:** approve-first, live reveal + remote, AI moderation add-on, templates.

## 15. Open questions

1. **Pricing:** single event, pack sizes, add-ons; consumable vs. non-consumable IAP; web checkout for planners.
2. **Planner access after hand-off:** none, read-only, or until unlock?
3. **Upload window:** close when the party ends, at unlock, or a configurable time after?
4. **Web video:** cap length/size on the web, or transcode server-side?
5. **Unverified uploads:** how long to keep them if the guest never verifies; are they included at unlock?
6. **App Clip scope:** pure native SwiftUI vs. a trimmed RN bundle (driven by the 15 MB limit).
7. **Guest-only accounts:** do they count as users in analytics/limits; data retention if they never install?
8. **Events beyond weddings:** which event types ship first besides weddings (bar/bat mitzvahs, birthdays)?
9. **Spin-off:** at what point (if any) Events becomes its own app.

## 16. Decision log

| Date | Decision |
|---|---|
| 2026-12-19 | Events is its own tab, priced per event, separate from Pro limits. |
| 2026-12-19 | Buyers are the couple (single event) or a planner (credits, branding, dashboard, hand-off). |
| 2026-12-19 | Contributing needs no app (App Clip / web, name + phone + SMS code); viewing requires the app. The phone number carries the guest into their account. |
| 2026-12-19 | Default unlock behaves like a normal capsule; live reveal at the party is an optional side feature. |
| 2026-12-19 | Moderators can be the planner, the couple or anyone. Default is remove-after with a restorable hidden bin; approve-first is optional and forced on for live reveal. |
| 2026-12-19 | Prices stay placeholders for now. |
| 2026-12-19 | *Recommended, not yet confirmed:* handle bad connectivity with "add later" (open upload window, pre-event QR, guest list, reminder text), not offline App Clip capture. |
