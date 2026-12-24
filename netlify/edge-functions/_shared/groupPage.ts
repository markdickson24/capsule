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

function escapeHtml(s: string): string {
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

// The padlock C from assets/brand/capsule-logo-white.svg.
const MARK = `<svg class="mark" viewBox="280 194 464 634" aria-hidden="true"><path fill="#fff" fill-rule="evenodd" d="M496 196.6C452.3 202.5 412.8 221.4 383.6 250.4C355.2 278.7 337.2 312.7 328.3 355C325.6 368.2 325.5 369.2 325.5 400C325.5 430.7 325.6 431.8 328.3 444.5C336.5 482.3 351 510.6 376.1 537.4L384.5 546.4L378.1 541.9C352.8 524.3 331.7 494.1 319.9 458.5L316.8 449L311.6 451.8C304.5 455.6 294 466.3 289.7 474C287.8 477.6 284.9 484.1 283.3 488.5L280.5 496.5L280.2 611.5C280 690 280.3 729.1 281 734.8C282.4 745.6 286.2 758.5 291 768.7C304 796.6 327.8 816.3 358.9 824.8L368.5 827.5L512 827.5C647.2 827.5 655.9 827.4 662 825.7C706 813.5 733.1 784.2 742.2 739C743.2 733.9 743.5 708.1 743.5 616.5C743.5 486.2 744 495.5 735.9 479.3C731.2 470 723.3 460.7 716.1 456C711 452.8 709 452.7 709 455.9C709 459 703.3 477 699.4 486.4C694.5 498 684.6 514.3 676.2 524.3C669.9 531.9 654.5 546 652.6 546C652.1 546 654.4 543.2 657.7 539.8C673.6 523.1 687.6 498.5 695.8 472.9C703.2 449.9 701.5 445 683.5 438.1C677.7 435.9 667.6 432.4 660.9 430.4C650.3 427.2 648.4 426.9 645.1 427.9C640 429.4 637.8 432.2 634.5 441.5C617 492.1 573.4 523 519.6 523C483.8 523 454.1 510.8 431.4 486.8C415.6 470.1 405.6 449.8 401.5 426.1C399.3 413.1 399.3 386.7 401.5 373.5C410.2 322.9 446.9 285.2 498 274.3C509.9 271.8 537.1 271.8 549 274.3C585.6 282.1 615.7 303.8 630.5 333.1C634.4 340.8 637.8 343.5 643.5 343.4C649.6 343.2 694.7 324.8 698.2 321C701.9 317 702.7 312.1 700.5 306.2C697.4 297.9 689.4 282.8 683 273C674.2 259.5 654.3 239.9 639 229.7C610.9 211.1 578.8 199.4 546 196C532.7 194.6 508.5 194.9 496 196.6M497.9 576.8C490.9 579.2 484.5 583.5 478.7 590C462.4 608.1 463.9 635.6 482 652.3L488 657.9L485.5 672.7C477.8 717.6 475 733.7 474.5 735.8L474 738L511.5 738C540.8 738 549 737.7 549 736.8C549 736.1 547.7 727.9 546 718.5C544.4 709.2 541.4 691.7 539.4 679.8L535.7 658.1L541.6 652.3C551.1 642.9 556 631.8 556 619.5C556 601.9 546.8 587 531.2 579.3C524.2 575.8 523 575.5 513.6 575.3C505.9 575.1 502.2 575.4 497.9 576.8"/></svg>`;

const STYLE = `
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0A0A0A;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.4;overflow-wrap:anywhere}
main{max-width:440px;margin:0 auto;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;padding:0 16px calc(20px + env(safe-area-inset-bottom));background:linear-gradient(rgba(10,10,10,0) 120px,#0A0A0A 420px),linear-gradient(135deg,${ACCENT},#B43C82 40%,#5A2878 75%,#231446) top/100% 420px no-repeat}
header{text-align:center;padding:72px 8px 40px}
.mark{width:44px;height:60px;margin-bottom:16px}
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
.btn+.btn{margin-top:10px}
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
<link rel="icon" type="image/png" href="${SITE}/favicon.png" />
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
${MARK}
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
