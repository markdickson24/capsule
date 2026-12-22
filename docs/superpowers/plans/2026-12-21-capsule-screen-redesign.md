# Capsule screen redesign: build plan

Spec: `docs/superpowers/specs/2026-12-21-capsule-screen-redesign.md`. Figma file `0vDUiz2hmZYTkZpTxMuZ3V`:
C1 locked `13:236`, C2 opened `13:304`, D1 voting `21:172`, D2 vote photo `21:278`, D3 vote person `21:407`,
D4 counting `21:495`, D5 winners `21:610`, E1 ••• `21:775`, E2 people `21:929`, E3 share menu `21:1024`.

## Decisions (these override the spec where they differ)

1. Owner can pick a cover (`capsules.cover_key`, LIVE in prod). No cover: the capsule's `paletteFor` colours.
2. At unlock keep the owner's cover; without one, the colours fade into the first photo.
3. Share button opens a menu styled like Home's plus menu: "Share link", "Export as zip". Export: owner only, native only, opened only, Pro-gated by the existing `handleExport`.
4. Every joined member can share the join link and show the QR. Searching for and inviting people stays owner-only.
5. Opened main button: "Vote on awards" while voting is open; "Counting votes" (not tappable) while tallying; "See winners" after. No awards at all: see `mainAction`.
6. "You added 3" = `supabase.rpc('my_capsule_media_count', { p_capsule_id })` (LIVE).
7. People count = joined only. Tapping it opens the people sheet ("5 in · 2 invited", "7 of 10 spots taken").
8. Grid leftovers: small tiles, left-aligned. All maths in `src/lib/capsuleMosaic.ts`.
9. Awards: tall sheet, D1–D5.
10. No download icon. Opened top bar = back + •••. (C2 in Figma still shows it.)
11. The opening animation runs from every capsule card: Home hero, rings, rows, archived; Profile; public profile; group. Notifications, links and QR keep the normal slide.
12. ••• for members who aren't the owner: only "Lock screen countdown" and "Archive".

## Rules for every agent

- Read `CLAUDE.md` and `src/CLAUDE.md` first. Work in this checkout, on this branch. Edit ONLY the files you own; ask for anything else in your final report. No git commands that change state, no installs, no simulator, no servers, no Supabase or Figma writes.
- Get exact values from Figma: invoke the `figma:figma-design-to-code` skill, then `get_design_context` with `skillNames: "figma-design-to-code"` on your frames. Icons are already in `src/components/capsule/CapsuleIcons.tsx`; never redraw or use Ionicons in new UI.
- Motion = Home's: `src/lib/motion.ts` (`springTo`, `SPRING`, `useEntrance`, `EASE_OUT`, `reduceMotion()`), `PressableScale` for every touchable, `Enter`/`Late`, `RollingText`. Transform/opacity on the native driver only; no layout animation, no `useNativeDriver: false` in new code. Reduce Motion jumps to the end state.
- Sheets use `src/components/capsule/Sheet.tsx` (read its header comment on nested Modals).
- Accent only from `useTheme()`; white pills use `#0A0A0A` text. Icon-only buttons need role + label. Text caps: `maxFontSizeMultiplier` 1.3 where a row could break.
- Failed user action: `toast.error`. Swallowed error: `reportError`. Hooks before early returns.
- Keep behaviour: every gate, cache key, realtime name and error message that exists today survives unless listed above.
- Pure decisions go in `src/lib/*.ts` with a Tier 0 test. Before reporting, run your own tests and `npx tsc --noEmit` and report real output. Ignore type errors in files you don't own, but list them.
- Final report: files changed, what you could not verify, anything you needed from another agent's file. Short.

## Shared pieces (done, do not edit)

`src/lib/capsuleMosaic.ts`, `src/lib/capsuleHero.ts`, `src/components/capsule/{Sheet,HeroImage,CapsuleIcons}.tsx`, migration `20261221130000`.

## Contracts between agents

Create your files with these exact exports FIRST, so others typecheck, then fill them in.

```ts
// AWARDS agent — src/components/capsule/AwardsSheet.tsx, src/hooks/useCapsuleAwards.ts
export type AwardsPhase = 'none' | 'voting' | 'counting' | 'winners';
export function useCapsuleAwards(args: { capsuleId: string; opened: boolean; closesAt: string | null; finalizedAt: string | null; memberCount: number }):
  { phase: AwardsPhase; /* plus what AwardsSheet needs */ };
export default function AwardsSheet(props: { visible: boolean; onClose(): void; awards: ReturnType<typeof useCapsuleAwards>;
  capsuleId: string; closesAt: string | null; members: AwardsMember[]; photos: AwardsPhoto[];
  /** A winning photo was tapped; the screen renders its viewer into `overlay`. */
  onOpenPhoto(mediaId: string): void; overlay?: React.ReactNode }): JSX.Element;
export type AwardsMember = { id: string; name: string; avatarUrl: string | null };
export type AwardsPhoto = { id: string; uploaderId: string; url: string; thumbUrl: string; cacheKey: string; isVideo: boolean };

// SHEETS agent — src/components/capsule/{CapsuleMenuSheet,PeopleSheet,ShareMenu,InviteSheet}.tsx, src/lib/capsuleCover.ts
CapsuleMenuSheet: { visible; onClose; isOwner; locked; awardsCount: number | null; liveActivity: boolean | null /* null hides the row */;
  onToggleLiveActivity(v: boolean); onEdit; onChangeCover; hasCover: boolean; onRemoveCover; onDefaultAwards; onManagePeople; onArchive; onDelete }
PeopleSheet: { visible; onClose; people: Person[]; limit: number | null; isOwner; onManage; onAdd; onOpenPerson(id) }
  type Person = { id; name; avatarUrl: string | null; role: 'owner' | 'contributor' | 'viewer'; joined: boolean; checkedIn?: boolean }
ShareMenu: { visible; onClose; anchor: { x; y; width; height } | null /* window coords of the share button */; onShareLink; onExport?: () => void /* absent hides it */ }
InviteSheet: { visible; onClose; capsuleId; title; isOwner; /* today's InviteModal props */ ... }
capsuleCover.ts: pickAndUploadCover(capsuleId, previousKey: string | null): Promise<{ key: string; localUri: string } | null>; removeCover(capsuleId, key): Promise<void>;
  signCover(key): Promise<{ url: string; cacheKey: string } | null>; signCovers(keys): Promise<Map<string, { url; cacheKey }>>

// MORPH agent — src/components/CapsuleMorph.tsx (+ Home/Profile/PublicProfile/Group entry points)
capsuleMorph.open/close/arrived/look keep their signatures; `look()` returns a `CapsuleLook` from HeroImage.tsx. It lands on
<HeroImage look width={screenWidth} height={heroHeight(insets.top)} /> at (0,0), radius 0.

// SCREEN agent — src/screens/app/CapsuleDetailScreen.tsx, src/components/capsule/{CapsuleHero,CapsuleStats,CapsuleActions,CapsuleGrid,CapsuleCountdown,CapsuleSkeleton}.tsx, src/lib/capsuleScreen.ts
```

## States that must survive

Not started yet; proximity and both (`CheckInCard`); surprise mode off (owner sees photos while locked); viewers and contributors
after the lock; uploading / failed with retry and dismiss / "N uploading…" while locked; no photos; awards none / voting /
counting / winners; description; invite nudge; Pro upsell; loading, timeout and error screens; pull to refresh; tour targets
`capsule-countdown`, `capsule-add-media`, `capsule-invite`, `capsule-awards`; long titles; large text.

## After the agents

Orchestrator compares every state with Figma on the simulator, sends fixes back, reviews every animation, then docs + full tests.
