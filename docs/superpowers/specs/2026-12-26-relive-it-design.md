# Relive it: tap-through playback of an opened capsule

Approved by Mark on 2026-12-26.
Figma: https://www.figma.com/design/Flj6jc17mQXFZHPRmbWM0b (page "Relive it"; frames 1 to 12).
Fonts in Figma are Inter only because SF Pro was unavailable there; the app keeps its system font.

## Why
After waiting for a capsule to open, swiping the grid one photo at a time is a weak payoff. This gives the opening one clear, guided way in.

## Mark's decisions
- **Tap only.** Right two thirds = next, left third = back. Nothing advances by itself.
- **Everything, oldest first.** Every photo and video, no chapters or highlights.
- **Button.** "Relive it" takes the white main button on the opened capsule screen until watched. The white button then returns to its normal action (vote, add photos, and so on) and a small Replay chip sits beside the "Opened" chip.
- **Stopped partway:** the white button reads "Keep going" with "41 of 148" and resumes there.
- **Title page first** (wait line, title, dates and count, faces, "Tap to start"), then the media, then an **end page** (prints, "That's all 148", next steps, Share to story, Replay).
- **On screen:** one progress bar, who took it and when, count, close, caption, reactions. Saving and reporting stay in the normal viewer.
- **Videos:** play with sound on arrival, even with the phone on silent; loop until a tap; restart when returned to; neighbours preload with a still frame while loading; mute button lasts for that watch; whole frame shown over a blurred backdrop; no scrubber.
- **Hold to pause:** press and hold freezes the video, release resumes. A hold never counts as a tap.
- **Save when a photo was taken** for new uploads, and order by it, falling back to upload time.

## Calls made for the builder (not Mark's words)
- Show it only when `status` is `unlocked` and there is at least one item. Never for an early look or preview owner.
- "Watched" means the end page was reached. Replay never undoes it, nor do later uploads.
- Progress and watched state are stored on the device, keyed by user id and capsule id. Resume by media id, not position, because the list can change.
- Playback uses the same media the user sees in the grid (blocked people excluded). The grid's own order does not change.
- Wait line reuses `waitWords` in `src/lib/storyShare.ts`. Dates are the first and last item's day; a single day shows once.
- End page's first button is the capsule's normal main action, omitted if disabled. Share to story only where the share menu offers it.
- While Relive it holds the white button, awards stay reachable from the awards count and adding photos from the grid heading.
- Media near the current item only is mounted, and at most the neighbours hold a video player (see `viewerWindow.ts`).
- Reactions share one implementation with the viewer.
- VoiceOver gets labelled Next, Back and Close buttons; Reduce Motion drops the transitions.

## Capture time
- New nullable `media.taken_at timestamptz`. Old builds never send it and must keep working.
- In-app captures use the capture moment. Library picks use the asset's own date where it can be read without a new permission prompt. Unreadable or future dates are stored as null.
- Existing media is not backfilled.

## Not included
Auto-advance, music, chapters, exporting a video, swiping between items.
