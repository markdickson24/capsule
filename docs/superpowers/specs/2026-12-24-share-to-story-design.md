# Share to story

Approved by Mark on 2026-12-24. Design: Figma file `h7p5e87FDH5LBJBJreTzpF`, page "Final: two styles" (`12:2`).

## Why
Someone who has just opened a capsule, or won an award, can post it to their Snapchat or Instagram story, the way Strava shares a run. Success is friends who see it wanting the app.

## Goals
- Entry points: an **opened** capsule, and an award the user won once voting has been finalized. Never a locked capsule.
- Two styles, switched by swiping the preview: **Full photo** and **Print**.
- Three formats, on tabs: **One photo**, **Several**, **Sticker** (transparent PNG).
- An award card in both styles.
- The sharer can use any photo in the capsule that they can already see in the app.
- Card details: capsule title, time waited, photo count, people count, dates. Capsule wordmark only: no link, no QR code, no member names.
- Destinations: Snapchat, Instagram, Messages, Save, More.
- Free for everyone. No Pro gate.

## Wording
- One day or longer: "We waited **30 days** to see these" (singular for 1 day).
- Under a day, and it ran overnight: "We waited all night to see these".
- Under a day otherwise: "Fresh out of the capsule".
- Print sticker: "Worth the 30-day wait", with a matching short-wait version.
- Award: "My friends voted me" + the award name + the capsule title.
- Never "locked away" or similar. Mark rejected it as sounding like a kidnapping.
- Choosing a photo someone else took shows a non-blocking reminder: "Sam took this one. Make sure they're cool with you sharing it." In the app only, never on the card.

## Figma nodes
| Frame | Full photo | Print |
|---|---|---|
| Share screen | `12:168` | `12:259` |
| One photo | `12:3` | `12:101` |
| Several photos | `12:29` | `12:117` |
| Sticker | `12:59` | `12:139` |
| Award | `12:83` | `12:153` |

Cards are 360 x 640 and export at 1080 x 1920. Keep content inside the story safe area, as drawn. The pictures are stand-ins. In the sticker frames the background photo is the sharer's own; only the child named "Sticker (no background)" is exported. Figma uses Inter because SF Pro needed a licence click; the app uses its normal system font.

## Constraints
- No database, RLS or edge function changes are expected. If one seems necessary, stop and ask.
- Direct Instagram and Snapchat story sharing may need developer app IDs, which only Mark can register. Check the current official docs. Read any ID from config; with no ID, or the app not installed, fall back to the system share sheet with the image.
- Photos only for now. Videos are not offered as card pictures.
- Follow `CLAUDE.md`, `src/CLAUDE.md` and the architecture docs.

## Approaches considered
1. **Render the card as React Native views and capture it with `react-native-view-shot`** (chosen): already installed and used by the invite sheet, and the preview and the export are the same component.
2. Draw the image on a server: adds cost and sends private photos through another service.
3. Draw it in a native module: more work and a second copy of the layout.

## Left to the builder
Where the share buttons sit on the capsule and award screens, how the photo picker looks, and the loading, error and too-few-photos states. Reuse existing components and patterns.
