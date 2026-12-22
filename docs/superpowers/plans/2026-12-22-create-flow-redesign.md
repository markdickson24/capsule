# Create Flow Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Tasks 1-5 run in parallel (the user asked for this) and touch only their own files. Do not commit: the orchestrator reviews and commits.

**Goal:** Replace the create form with the 3-step flow in the spec.
**Architecture:** Pure rules in `src/lib/createFlow.ts`, one submit function, presentational pieces in `src/components/create/`, and a thin `CreateScreen` that owns the draft and transitions.
**Tech Stack:** React Native 0.81, Expo 54, RN Animated, Supabase.
**Spec:** `docs/superpowers/specs/2026-12-22-create-flow-redesign-design.md`

## Global constraints
- Read `CLAUDE.md`, `src/CLAUDE.md`, the spec, and `src/components/create/types.ts` first. Import shared types from there; do not edit it.
- Reuse before writing: `lib/motion.ts`, `PressableScale`, `Enter`, `RollingText`, `capsule/Sheet` (`Sheet`, `SheetClose`), `capsule/CapsuleIcons`, `home/HomeIcons` (`icon()` helper), `AwardsParts` `Avatar`, `ConfirmModal`, `HeroImage`.
- Accent and on-accent colour from `useTheme()`. Readable text `#888888` or brighter. Touch targets 44pt with hitSlop. Icon-only buttons need a label. `maxFontSizeMultiplier={1.3}` on text.
- Screen padding 16, as in Figma. No percentage widths inside a ScrollView. System font (Figma shows Inter).
- Native driver only; transform and opacity only.
- Figma: load skill `claude_ai_Figma:figma-design-to-code` before `get_design_context`; fetch only your own frames; put temporary files outside the repo. Icon paths are copied verbatim from the SVG exports.
- Never lock a capsule, write to Supabase, or touch the simulator. Never create tests that hit the network.
- Comments only where the reason isn't obvious.

### Task 1: Logic
**Files:** create `src/lib/createFlow.ts`, `src/lib/createFlow.test.ts`, `src/lib/submitCapsule.ts`; modify `src/lib/capsuleCover.ts`.
**Produces:**
```ts
// createFlow.ts (pure, no react-native)
export const MOMENTS: { key: OccasionKey; label: string; hint: string }[]; // spec order; hints from Figma: 'Opens next morning','Opens back home','Opens tomorrow','Opens in a year','Opens at year one','You pick the date'
export type Suggestion = { id: string; label: string; date: Date; caption: string }; // caption: 'The morning after the wedding', shown under the date
export function eventQuestion(o: OccasionKey): string | null;
export function suggestDates(o: OccasionKey, eventDay: Date, now: Date): Suggestion[];
export function initialDraft(p: { title?: string; note?: string; group?: CreateDraft['group']; groupUnlockHours?: number | null }, now: Date): CreateDraft; // occasion 'wedding', 48h voting, surprise and liveActivity on
export function withMoment(d: CreateDraft, o: OccasionKey, now: Date): CreateDraft; // new default date unless unlockPicked
export function withEventDay(d: CreateDraft, day: Date, now: Date): CreateDraft; // keeps the matching suggestion selected, else leaves unlockAt
export function validateDraft(d: CreateDraft, now: Date): FieldErrors | null; // first failure only
export function isDirty(d: CreateDraft, initial: CreateDraft): boolean;
export function opensLine(d: CreateDraft, now: Date): { title: string; sub: string }; // 'Sunday, Dec 27 · 9:00 AM', suggestion caption or 'In 7 days'; together mode copy
export function shortOpens(d: CreateDraft): string; // 'Sun, Dec 27 · 9:00 AM'
export function optionsSummary(d: CreateDraft, liveSupported: boolean): string; // 'Surprise · Live countdown · 48h voting'
export function inviteLimit(memberCap: number): number; // memberCap - 1
// capsuleCover.ts
export async function pickCover(): Promise<string | null>; // pick + resize, local uri
export async function uploadCover(capsuleId: string, localUri: string, previousKey: string | null): Promise<{ key: string; localUri: string }>;
// pickAndUploadCover keeps its signature and behaviour, built from the two
// submitCapsule.ts
export type SubmitResult =
  | { ok: true; capsuleId: string; invited: FriendProfile[]; coverKey: string | null }
  | { ok: false; reason: 'limit' } | { ok: false; reason: 'error'; message: string };
export async function submitCapsule(d: CreateDraft, o: { isPro: boolean; entitlementsLoading: boolean; pendingMedia: PendingMedia[] | null }): Promise<SubmitResult>;
```
`submitCapsule` moves the body of `handleCreate` with its comments, then uploads the cover and inserts invitees (as `InviteSheet.invite`, one row each so one failure doesn't drop the rest). 'limit' leaves the paywall to the caller.
**Tests (written first):** Figma's case (event Sat Dec 26 2026 gives Sun Dec 27 9:00, Sat Jan 2 19:00, Tue Jan 26 19:00, Dec 26 2027); Jan 31 + 1 month; past event day drops suggestions; general at 23:30; changing moment keeps a picked date; every validation message and their order; start after deadline in Together mode; title of 100 passes and 101 fails; whitespace title fails.
Run: `npx tsx src/lib/createFlow.test.ts`

### Task 2: Shell and Moment step
**Files:** create `src/components/create/CreateIcons.tsx`, `CreateTopBar.tsx`, `CreateButton.tsx`, `MomentStep.tsx`, `GroupPickerSheet.tsx`. Figma A 2:31.
**Produces:**
```ts
CreateIcons: Heart, Plane, Glass, TrophyIcon, Baby, Spark, Sliders, Calendar, Clock, Link, Search, Sun, and MOMENT_STYLE: Record<OccasionKey, { Icon; color: string; tint: string }>
CreateTopBar({ step, steps, leading: 'close'|'back', onLeading, trailing?: { label: string; onPress: () => void } }) // trailing replaces 'n of m'
CreateButton({ label, icon?: 'lock'|'camera', onPress, loading?, disabled? }) // 56pt, label rolls when it changes
MomentStep({ value: OccasionKey, onChange, group: CreateDraft['group'], onGroupPress, onClearGroup, cardRef: (key: OccasionKey) => NodeRef })
GroupPickerSheet({ visible, onClose, onPick: (g: { id: string; name: string | null; unlockHours: number | null }) => void })
```

### Task 3: Details
**Files:** create `src/components/create/DetailsStep.tsx`, `PreviewCard.tsx`, `ModeTabs.tsx`, `OptionsSheet.tsx`. Figma A 2:37; B 3:25 and 3:29.
**Consumes:** Task 1 and 2 signatures above. Import icons from `CreateIcons`.
**Produces:**
```ts
PreviewCard({ draft, errors, onTitle, onNote, onCover, interactive: boolean, nodeRef?: NodeRef }) // interactive=false draws the same card for transitions
ModeTabs({ value: UnlockMode, onChange, size: 'small'|'large' }) // pill slides between options; also used by the date sheet
DetailsStep({ draft, patch, errors, pendingMedia: PendingMedia[] | null, onOpenDate, onOpenOptions, previewRef: NodeRef })
OptionsSheet({ visible, onClose, draft, patch, errors, liveSupported: boolean })
```
Note is up to 500 characters and multiline. Name max 100. Keyboard must not cover the field being typed in. Timeline edits (Uploads open, Uploads close, Opens) and voting hours reuse `DatePickerField` / `VotingWindowPicker` logic inside the sheet. Copy under settings: "Surprise mode can't be changed after you lock it." Together mode shows no countdown digits; it says it opens when everyone is together.

### Task 4: Date sheet
**Files:** create `src/components/create/DateSheet.tsx`, `MonthGrid.tsx`, `TimeRow.tsx`. Figma A 5:119 (B 3:33 for reference).
**Consumes:** Task 1's `eventQuestion`, `suggestDates`, `withEventDay`; Task 3's `ModeTabs`; `lib/calendarRange.ts`.
**Produces:** `DateSheet({ visible, onClose, draft, onDone: (next: CreateDraft) => void })`. Edits a local copy; the white button commits, closing discards. The event day row expands to choose the day in the same month grid. The event day has a dot in the grid. Past days are disabled for opening. A time already past today shows an error and disables the button.

### Task 5: People and Sealed
**Files:** create `src/components/create/PeopleStep.tsx`, `SealedView.tsx`. Figma A 6:50 and 2:55.
**Produces:**
```ts
PeopleStep({ draft, patch, limit: number, onFree: boolean, onLimit: () => void })
SealedView({ draft, capsuleId, invited: FriendProfile[], hasPending: boolean, onDone: (card: any) => void, onAddPhoto: () => void, onOpenCapsule: () => void })
```
People: loading, no friends, no matches and load-failed (with retry) states; hide blocked and demo accounts. Sealed: share link and QR through `InviteSheet` (`initialQR` for the QR); show the invites row only when someone was invited; group copy says members were added; with uploads not open yet the main button is "Open capsule". Card gradient from `paletteFor(capsuleId).hero`, cover from `draft.coverUri`.

### Task 6: Wiring (after 1-5 are reviewed)
**Files:** rewrite `src/screens/app/CreateScreen.tsx`; create `src/components/create/StepTransition.tsx`; modify `AppNavigator.tsx`, `types/navigation.ts`, `HomeScreen.tsx`, `PreviewScreen.tsx`; delete `SealedMoment.tsx` if unused; add `src/screens/app/__tests__/CreateScreen.flow.test.tsx`.

## Review focus
1. Double tap on Lock, or Lock then Back while saving: one capsule.
2. Entitlements still loading: no paywall, no trimming, no "on Free".
3. Cover upload or an invite fails after locking: capsule kept, clear message, still reaches Sealed.
4. Sitting on the screen past the chosen time: a readable error, not a failed request.
5. Long names, large text and a name with no cover: nothing overlaps on the preview or sealed card.
