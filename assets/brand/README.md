# Brand assets

The Capsule mark (a script C) and wordmark on transparent backgrounds, for design
tools, press, and anywhere the logo needs to sit on a surface of your own.

**These are not app assets.** The app icon is `assets/icon.png`, the Android
adaptive icon is `assets/adaptive-icon.png`, the notification glyph is
`assets/notification-icon.png`, and the site uses the files in `landing/`. Don't
repoint any of those at this folder: the app icon in particular *must* keep its
opaque background, since iOS rejects icons with alpha.

| File | Use |
|---|---|
| `capsule-logo-currentcolor.svg` | The mark, `stroke="currentColor"`, so it recolours in one click. |
| `capsule-logo-white.svg` | Same path, white hard-coded. |
| `capsule-logo-{white,black,coral}-{512,1024}.png` | The mark as raster with alpha. |
| `capsule-wordmark-{white,black,coral,currentcolor}.svg` | The drawn wordmark, viewBox 876×255. |

Colours: coral `#FC6A5B` · white `#FFFFFF` · black `#0A0A0A` · cream `#FFF3E6`.
Use coral or white on dark, white on coral, coral on white, black on cream.

## Geometry

The source is the Signature logo kit in Figma. All strokes have round caps and
round joins, with no fill.

- Mark, viewBox `0 0 335 335`, stroke 62 (73 when rendered at 24px or below):
  `M217 132C266 112 271 43 206 38C121 32 51 117 59 202C68 302 191 317 276 223`
- App icon, viewBox `0 0 512 512`, full-bleed coral square, stroke 62 white:
  `M311 220C360 200 365 131 300 126C215 120 145 205 153 290C162 390 285 405 370 311`
- Wordmark, stroke 29.4. Below about 110px wide it gets thin; prefer the mark.

Nothing here is wired into a build. PNGs are rendered from these paths at their
final size (never upscaled).
