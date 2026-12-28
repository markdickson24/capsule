// The /join/<id> invite page and the text on its share card. No remote imports on purpose:
// src/lib/joinPage.test.ts loads this under Node (join.ts itself imports from esm.sh).

// @ts-ignore TS5097: Deno needs the .ts extension, and this repo's tsconfig doesn't allow it.
import { APP_STORE_URL, IPHONE_ONLY_NOTE, STYLE, escapeHtml, wordmarkSvg } from "./groupPage.ts";

export interface JoinPreview {
  id: string;
  title: string;
  owner_name: string;
  owner_avatar: string | null;
  member_count: number;
  already_member: boolean;
}

// The share card's renderer (resvg_wasm) has only the Bitter, Inter and JetBrains Mono fonts and
// draws anything else as a slashed block. A character Inter lacks also moves the whole line to
// another font, breaking the ones only Inter has, so this is what Inter draws: Latin (with Vietnamese), Greek, Cyrillic,
// common punctuation and currency, a few arrows and symbols. No emoji, CJK, Arabic and so on.
const UNDRAWABLE =
  /[^\x20-\x7E\u00A0-\u0148\u014A-\u01C3\u01C5-\u024F\u0300-\u0304\u0306-\u030C\u030F\u0311\u0312\u031B\u0323\u0324\u0326-\u0328\u032E\u0331\u0335\u0384-\u038A\u038C\u038E-\u03A1\u03A3-\u03CE\u0400-\u045F\u0490-\u049D\u04A0-\u04FF\u1E00-\u1EF9\u2010\u2012-\u2015\u2017-\u201E\u2020-\u2022\u2025\u2026\u2030\u2032\u2033\u2039\u203A\u203C\u20A1\u20A3\u20A4\u20A6\u20A7\u20A9\u20AB-\u20AE\u20B1\u20B2\u20B4\u20B5\u20B8-\u20BA\u20BC\u20BD\u2116\u2122\u2190-\u2195\u2600\u2605\u2606\u2661\u2665\u2713\u2717\u2764]/g;

export function cardText(s: string): string {
  return s
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(UNDRAWABLE, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function formatDescription(memberCount: number): string {
  const subject = memberCount === 1 ? "1 person is" : `${memberCount} people are`;
  return `${subject} already in. Add your photos before it locks.`;
}

/** preview null = degraded: generic words, but both links work, since they need only the id. */
export function renderJoinPage(capsuleId: string, preview: JoinPreview | null): string {
  const title = escapeHtml(preview?.title ?? "a Capsule");
  const owner = escapeHtml(preview?.owner_name ?? "Someone");
  const description = preview
    ? formatDescription(preview.member_count)
    : "Add your photos before it locks.";
  const pageUrl = `https://getcapsuleapp.com/join/${capsuleId}`;
  const imageUrl = preview
    ? `https://getcapsuleapp.com/join/${capsuleId}/image`
    : "https://getcapsuleapp.com/og-image.jpg";

  // Nothing here may open the app without a tap: any web page can send a visitor to this one,
  // so there is no script, only a link.
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${owner} invited you to "${title}" — Capsule</title>
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#0A0A0A" />
<link rel="icon" type="image/png" href="https://getcapsuleapp.com/favicon.png?v=2" />
<meta name="description" content="${escapeHtml(description)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${pageUrl}" />
<meta property="og:title" content="${owner} invited you to &quot;${title}&quot;" />
<meta property="og:description" content="${escapeHtml(description)}" />
<meta property="og:image" content="${imageUrl}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<style>${STYLE}</style>
</head>
<body>
<main>
<header>
${wordmarkSvg("#fff", 'class="mark" role="img" aria-label="Capsule"')}
<p class="eyebrow">${owner} invited you to</p>
<h1${preview && preview.title.length > 24 ? ' class="long"' : ""}>${preview ? title : "a capsule"}</h1>
</header>
<ol>
<li><span class="num" aria-hidden="true">1</span><div><h2>Get the Capsule app</h2><p>It’s free and takes a minute.</p></div></li>
<li><span class="num" aria-hidden="true">2</span><div><h2>Come back to this page and tap Join</h2><p>The App Store forgets where you came from, so keep this page open.</p></div></li>
</ol>
<footer>
<p class="note">${IPHONE_ONLY_NOTE}</p>
<a class="btn primary" href="${APP_STORE_URL}" target="_blank" rel="noopener">Get the app</a>
<a class="btn" href="capsule://join/${capsuleId}">I have it. Join${preview ? ` ${title}` : ""}</a>
</footer>
</main>
</body>
</html>`;
}
