// The /g/<code> poster page. No imports on purpose: src/lib/groupPage.test.ts loads this
// under Node, and a file in _shared/ is not picked up by Netlify as a function of its own.

export interface GroupPreview {
  name: string;
  member_count: number;
  is_full: boolean;
  opens_at: string | null;
  early_look: boolean;
  current_capsule_id: string | null;
}

/** "unavailable" = we could not ask. "missing" = we asked and there is no such code. */
export type GroupLookup =
  | { kind: "ok"; group: GroupPreview }
  | { kind: "missing" }
  | { kind: "unavailable" };

export const APP_STORE_URL = "https://apps.apple.com/app/id6771947455";
// Shown on both invite pages to everyone: they are cached, so there is no user-agent check.
export const IPHONE_ONLY_NOTE = "Capsule is on iPhone only for now. On Android or a computer? Open this link on an iPhone.";

const SITE = "https://getcapsuleapp.com";
const ACCENT = "#FC6A5B"; // must match landing/styles.css --accent
const CODE_RE = /^[a-z0-9-]{3,32}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The server doesn't know the visitor's time zone, so the phone writes the opening line.
// Static text: nothing from the database goes into it (the time travels in data-opens).
export const OPENS_SCRIPT = `
(function () {
  var el = document.getElementById('opens');
  if (!el) return;
  var opens = new Date(el.getAttribute('data-opens'));
  var wait = opens.getTime() - Date.now();
  if (!(wait > 0)) return;
  var day = opens.toLocaleDateString('en-US', { weekday: 'long' });
  if (wait > 6 * 86400000) day += ', ' + opens.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  var time = opens.toLocaleTimeString('en-US', { hour: 'numeric', minute: opens.getMinutes() ? '2-digit' : undefined });
  el.textContent = ' · Opens ' + day + ' at ' + time;
})();
`;

export function groupCodeFromPath(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean); // ["g", "<code>"]
  const code = parts.length === 2 ? parts[1].toLowerCase() : "";
  return CODE_RE.test(code) ? code : null;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// capsule://group/<code> only works in builds that know it; until then join the capsule
// that's collecting. With no capsule to name, the group link is the only one there is.
function appUrl(code: string, group: GroupPreview | null, linksLive: boolean): string {
  const capsuleId = group?.current_capsule_id;
  return !linksLive && capsuleId && UUID_RE.test(capsuleId)
    ? `capsule://join/${capsuleId}`
    : `capsule://group/${code}`;
}

// The signature wordmark (viewBox 0 0 876 255), drawn as strokes so no font is needed.
// Also used by the invite page (joinPage.ts) and its share card (join.ts).
const WORDMARK_PATHS = [
  "M114.6 75C144 63 147 21.6 108 18.6C57 15 15 66 19.8 117C25.2 177 99 186 150 129.6",
  "M274.2 103.8C272.1 85.5 259.8 77.7 243.9 77.7C218.7 77.7 197.7 103.5 192 131.7C186.6 158.7 197.4 174.3 216.6 174.3C240.3 174.3 263.1 149.1 282.9 77.7L267.6 143.1C263.1 163.5 270 174.3 282 174.3C292.5 174.3 301.8 167.7 311.1 156.9",
  "M334.8 77.7L303.3 235.8L324.6 129.3C336 95.7 356.7 77.7 378.6 77.7C402.3 77.7 411.9 95.7 406.2 124.5C399.9 155.7 379.5 174.3 357.3 174.3C338.7 174.3 326.1 164.1 321 146.7",
  "M530.1 95.7C526.8 83.1 516 77.7 501.9 77.7C483 77.7 468.6 86.7 465.9 100.5C459.3 132.9 530.1 115.5 523.5 147.9C520.2 165.3 501.3 174.3 480.6 174.3C464.1 174.3 453 168.3 448.8 156.3",
  "M577.2 77.7L565.2 138.9C560.4 161.7 569.1 174.3 588.3 174.3C612 174.3 635.7 152.1 646.8 120.3L656.4 77.7L642 143.1C637.5 163.5 644.4 174.3 656.4 174.3C666.9 174.3 676.2 167.7 685.5 156.9",
  "M723.6 18.9L698.1 145.5C694.5 164.1 702.3 174.3 714.9 174.3C725.4 174.3 734.1 167.7 742.5 157.5",
  "M771.6 128.7C803.4 130.5 843.3 122.7 848.1 99.3C850.8 85.5 838.5 77.7 822 77.7C795 77.7 772.8 102.3 767.4 129.9C761.7 158.1 775.5 174.3 800.7 174.3C821.1 174.3 838.8 165.3 855.3 147.9",
];

export function wordmarkSvg(color: string, attrs: string): string {
  const paths = WORDMARK_PATHS.map((d) => `<path d="${d}"/>`).join("");
  return `<svg ${attrs} viewBox="0 0 876 255" fill="none" stroke="${color}" stroke-width="29.4" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

export const STYLE = `
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0A0A0A;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.4;overflow-wrap:anywhere}
main{max-width:440px;margin:0 auto;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;padding:0 16px calc(20px + env(safe-area-inset-bottom));background:linear-gradient(rgba(10,10,10,0) 120px,#0A0A0A 420px),linear-gradient(135deg,${ACCENT},#B43C82 40%,#5A2878 75%,#231446) top/100% 420px no-repeat}
header{text-align:center;padding:72px 8px 40px}
.mark{display:block;width:168px;height:49px;margin:0 auto 20px}
.eyebrow{font-size:16px;font-weight:600}
h1{font-size:clamp(32px,12vw,46px);line-height:1.15;letter-spacing:-.02em;font-weight:800}
h1.long{font-size:28px}
.meta{font-size:15px;font-weight:600;margin-top:4px}
.full{font-size:15px;font-weight:600;background:rgba(0,0,0,.45);border-radius:12px;padding:12px 16px;margin-top:20px}
ol{list-style:none;background:#1A1A1A;border-radius:20px;padding:20px}
li{display:flex;gap:14px}
li+li{margin-top:20px}
.num{flex:none;width:30px;height:30px;border-radius:50%;background:#2A2A2A;color:${ACCENT};font-weight:700;display:flex;align-items:center;justify-content:center}
h2{font-size:18px;line-height:1.3}
li p{font-size:14px;color:#999;margin-top:4px}
footer{margin-top:auto;padding-top:32px}
.btn{display:block;text-align:center;text-decoration:none;border-radius:999px;padding:15px 20px;font-size:17px;font-weight:700;background:#222;color:#fff}
.btn+.btn,.note+.btn{margin-top:10px}
.btn.primary{background:#fff;color:#000}
.btn:focus-visible{outline:3px solid ${ACCENT};outline-offset:2px}
.note{font-size:12px;color:#888;text-align:center;margin-top:14px;padding:0 16px}
`;

export function renderGroupPage(code: string, group: GroupPreview | null, linksLive: boolean): string {
  const name = group ? escapeHtml(group.name) : null;
  const title = name ? `You’re invited to ${name}` : "You’re invited to a group";
  const description = "Get the Capsule app, then come back and tap Join.";
  const people = group
    ? `${Number(group.member_count)} ${Number(group.member_count) === 1 ? "person" : "people"}`
    : "";
  const opens = group?.opens_at
    ? `<span id="opens" data-opens="${escapeHtml(group.opens_at)}"></span>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${title} · Capsule</title>
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#0A0A0A" />
<link rel="icon" type="image/png" href="${SITE}/favicon.png?v=2" />
<meta name="description" content="${description}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${SITE}/g/${code}" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${description}" />
<meta property="og:image" content="${SITE}/og-image.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<style>${STYLE}</style>
</head>
<body>
<main>
<header>
${wordmarkSvg("#fff", 'class="mark" role="img" aria-label="Capsule"')}
<p class="eyebrow">You’re invited to</p>
<h1${group && group.name.length > 24 ? ' class="long"' : ""}>${name ?? "a group"}</h1>
${group ? `<p class="meta">${people}${opens}</p>` : ""}
${group?.is_full ? `<p class="full">${name} is full right now.</p>` : ""}
</header>
<ol>
<li><span class="num" aria-hidden="true">1</span><div><h2>Get the Capsule app</h2><p>It’s free and takes a minute.</p></div></li>
<li><span class="num" aria-hidden="true">2</span><div><h2>Come back to this page and tap Join</h2><p>The App Store forgets where you came from, so keep this page open.</p></div></li>
</ol>
<footer>
<p class="note">${IPHONE_ONLY_NOTE}</p>
<a class="btn primary" href="${APP_STORE_URL}" target="_blank" rel="noopener">Get the app</a>
<a class="btn" href="${appUrl(code, group, linksLive)}">I have it. Join${name ? ` ${name}` : ""}</a>
${group?.early_look ? '<p class="note">The person who runs this group can see photos before they open.</p>' : ""}
</footer>
</main>
<script>${OPENS_SCRIPT}</script>
</body>
</html>`;
}

export function respond(code: string, result: GroupLookup, linksLive: boolean): Response {
  if (result.kind === "missing") {
    return new Response("This group code doesn’t work. Ask for a new one.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  const group = result.kind === "ok" ? result.group : null;
  return new Response(renderGroupPage(code, group, linksLive), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Group-Fn": group ? "ok" : "degraded",
      "Cache-Control": group ? "public, max-age=300" : "no-store",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https:",
    },
  });
}
