# Share to story: implementation plan

Spec: `docs/superpowers/specs/2026-12-24-share-to-story-design.md`. Agents own the files listed under their task and no others.

## Shape
- `src/lib/storyShare.ts` (pure, Tier 0): wait length, wording, details, photo choice, reminder, award.
- `src/components/share/StoryCard.tsx`: the cards and stickers. One component for preview and export; every length is multiplied by `k = width / 360`, so it is sharp at any size.
- `modules/expo-story-share` + `src/lib/storyDestinations.ts`: Instagram, Snapchat, Messages, Save, More.
- `src/components/share/ShareStoryModal.tsx`, `StoryPhotoPicker.tsx`, `ShareStoryIcons.tsx`: the share screen.
- Entry points: `ShareMenu` ("Share to story", first item) on an opened capsule, and a share button on awards you won in `AwardsWinners`.

The share screen is a `Modal`, like the media viewer, so it can open over the capsule and, through `AwardsSheet`'s `overlay`, over the awards sheet.

## Decisions the spec left open
- **Waited** = from the later of `created_at` and `contribution_start_at` (no photos could exist before it) to `unlocked_at`. Without `unlocked_at`: `unlock_at`, except in proximity mode, where it is a placeholder; then the wait is unknown and reads "Fresh out of the capsule". Under 24 hours is a short wait. Otherwise calendar days, at least 1.
- **Ran overnight** = under 24 hours and covers 1am to 5am, local time.
- **Counts**: photos only (the card says "photos"), from the list the user can see, so blocked people's photos are neither offered nor counted. People = joined members.
- **Date**: "Aug 14"; with the year if it isn't this year.
- **Default photos**: the user's own newest first, then everyone else's newest.
- **Too few photos**: no photos, no entry point. One photo: no "Several" tab. Two and three have their own layouts.
- **Awards**: person awards the user won, ties included, read "My friends voted me". Photo awards won by the user's photo read "My friends voted my photo", with that photo as the default. A winning video is not offered. The award card is a single format, so it has no tabs.
- **Reminder** sits in its own always-reserved line, so nothing jumps.
- **Web**: hidden.

## Direct story sharing (official docs, checked 2026-12-24)
- Instagram: `instagram-stories://share?source_application=<Facebook App ID>`; pasteboard keys `com.instagram.sharedSticker.backgroundImage` / `.stickerImage`; App ID required since January 2023; `instagram-stories` in `LSApplicationQueriesSchemes`. https://developers.facebook.com/docs/instagram-platform/sharing-to-stories/
- Snapchat Creative Kit Lite: `snapchat://creativekit/preview/1` (background) and `/camera/1` (sticker) with `checkcount`, `clientId`, `appDisplayName`; keys `com.snapchat.creativekit.clientID` / `.backgroundImage` / `.stickerImage` / `.payloadMetadata`; the app must be registered and approved by Snap; stickers up to 1 MB. https://github.com/Snapchat/creative-kit
- IDs live in `app.json` → `extra.storyShare`, empty for now. Empty, or app not installed: system share sheet.

## Interfaces
```ts
// src/lib/storyShare.ts
export type StoryStyle = 'full' | 'print';
export type StoryFormat = 'one' | 'several' | 'sticker';
export type Wait = { kind: 'days'; days: number } | { kind: 'overnight' } | { kind: 'short' };
export function waitFor(c: { created_at?: string | null; contribution_start_at?: string | null; unlocked_at?: string | null; unlock_at?: string | null; unlock_mode?: string | null }): Wait;
export type WaitWords = { lead: string | null; big: string; tail: string; line1: string; line2: string; sticker: string };
export function waitWords(w: Wait): WaitWords;
//  days 30:   lead 'We waited', big '30 days',   tail 'to see these',   line1 'We waited 30 days',   line2 'to see these.',   sticker 'Worth the 30-day wait'
//  overnight: lead 'We waited', big 'all night', tail 'to see these',   line1 'We waited all night', line2 'to see these.',   sticker 'Worth the all-night wait'
//  short:     lead null,        big 'Fresh out', tail 'of the capsule', line1 'Fresh out',           line2 'of the capsule.', sticker 'Fresh out of the capsule'
export type StoryDetails = { title: string; photos: number; people: number; opened: string | null };
export function openedLabel(c: same shape as waitFor, now: number): string | null;
export function detailColumns(d: StoryDetails): { value: string; label: string }[]; // 148 photos / 6 people / Aug 14 opened
export function printLine(d: StoryDetails): string; // '148 photos, 6 people'
export type StoryPhoto = { id: string; uploaderId: string; url: string; cacheKey: string; thumbUrl: string; thumbCacheKey: string };
export function defaultPicks(photos: StoryPhoto[], myId: string): string[]; // photos arrive newest first; up to 4 ids
export function formatsFor(photoCount: number): StoryFormat[];
export function reminderFor(shown: StoryPhoto[], myId: string, nameOf: (id: string) => string | null): string | null;
export type StoryAward = { label: string; lead: string; photoId: string | null };
export function myAward(category: { label: string; target_type: 'person' | 'media' }, winners: { target_user_id: string | null; target_media_id: string | null }[], photos: { id: string; uploaderId: string; isVideo: boolean }[], myId: string | undefined): StoryAward | null;
export function fitSize(text: string, base: number, width: number, min: number): number; // one-line font size by estimated glyph widths

// src/components/share/StoryCard.tsx
type CardProps = { width: number; style: StoryStyle; format: StoryFormat; details: StoryDetails; words: WaitWords; award?: StoryAward | null; photos: StoryPhoto[]; onReady?: () => void; onError?: () => void };
export function StoryCard(p: CardProps): JSX.Element;       // 360:640; for 'sticker', a preview over the backdrop photo
export function StorySticker(p: CardProps): JSX.Element;    // the sticker alone, transparent, padded for its tilt and shadow; same `width` scale as the card
export function photosShown(style, format, award, photos): StoryPhoto[]; // the ones that end up in the exported image

// src/lib/storyDestinations.ts
export type StoryFile = { uri: string; kind: 'card' | 'sticker' };
export type StoryDestination = 'snapchat' | 'instagram' | 'messages' | 'save' | 'more';
export type StoryResult = 'opened' | 'sheet' | 'saved' | 'denied';
export function sendStory(to: StoryDestination, file: StoryFile): Promise<StoryResult>; // throws on failure
```

## Tasks
1. Logic and tests. 2. Cards. 3. Native module, destinations, `app.json`. (1 to 3 in parallel.)
4. Share screen and picker. 5. Entry points, component tests, docs. 
6. Build, compare every frame in the simulator, fix, final checks.
