// Run with: npx tsx src/lib/groupPage.test.ts
// The /g/<code> poster page (netlify/edge-functions/group.ts renders through this module).
import assert from 'node:assert/strict';
import {
  APP_STORE_URL, GroupLookup, GroupPreview, OPENS_SCRIPT, groupCodeFromPath, respond,
} from '../../netlify/edge-functions/_shared/groupPage';

const CAPSULE = '3f2b8c1a-9d4e-4a6b-8c2f-1a2b3c4d5e6f';
const group: GroupPreview = {
  name: 'Owen Hall', member_count: 142, is_full: false,
  opens_at: '2026-12-28T01:00:00+00:00', early_look: false, current_capsule_id: CAPSULE,
};
const ok = (over: Partial<GroupPreview> = {}): GroupLookup => ({ kind: 'ok', group: { ...group, ...over } });
const down: GroupLookup = { kind: 'unavailable' };

async function page(result: GroupLookup, linksLive = false, code = 'owen-hall') {
  const res = respond(code, result, linksLive);
  return { res, html: await res.text() };
}
const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);
const script = (html: string) => html.match(/<script>([\s\S]*?)<\/script>/)![1];

// Runs the page's own script against a fake page, as a visitor's phone would.
function opensLine(iso: string, now: Date): string {
  const el = { textContent: '', getAttribute: () => iso };
  class FakeDate extends Date {
    static now() { return now.getTime(); }
  }
  new Function('document', 'Date', OPENS_SCRIPT)({ getElementById: () => el }, FakeDate);
  return el.textContent.replace(/\u202f/g, ' ');
}

async function main() {
  // Typed or scanned in capitals still works; anything that isn't a code never reaches the database.
  assert.equal(groupCodeFromPath('/g/OWEN-Hall'), 'owen-hall');
  assert.equal(groupCodeFromPath('/g/abc/'), 'abc');
  for (const bad of ['/g', '/g/', '/g/ab', `/g/${'a'.repeat(33)}`, '/g/a%22b', '/g/a_b', '/g/abc/def']) {
    assert.equal(groupCodeFromPath(bad), null, bad);
  }

  // A normal poster scan.
  const normal = await page(ok());
  assert.equal(normal.res.status, 200);
  assert.equal(normal.res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(normal.res.headers.get('cache-control'), 'public, max-age=300');
  assert.match(normal.res.headers.get('content-security-policy')!, /default-src 'none'/);
  for (const text of [
    'You’re invited to', '>Owen Hall</h1>', '142 people', 'Get the Capsule app', 'It’s free and takes a minute.',
    'Come back to this page and tap Join', 'The App Store forgets where you came from, so keep this page open.',
    '>Get the app</a>', '>I have it. Join Owen Hall</a>', '<meta name="robots" content="noindex" />',
    'property="og:image" content="https://getcapsuleapp.com/og-image.jpg"',
    'property="og:url" content="https://getcapsuleapp.com/g/owen-hall"',
    `data-opens="${group.opens_at}"></span>`,
    '<p class="note">Capsule is on iPhone only for now. On Android or a computer? Open this link on an iPhone.</p>',
  ]) assert.ok(normal.html.includes(text), text);
  assert.ok(!normal.html.includes('is full right now'));
  assert.ok(!normal.html.includes('see photos before'));
  assert.ok((await page(ok({ member_count: 1 }))).html.includes('>1 person<'));

  // The early look warning shows only when the group has it on.
  assert.ok((await page(ok({ early_look: true }))).html
    .includes('The person who runs this group can see photos before they open.'));

  // Full: says so, and both buttons stay (someone already in can still open it).
  const full = await page(ok({ is_full: true }));
  assert.ok(full.html.includes('Owen Hall is full right now.'));
  assert.equal(hrefs(full.html).length, 2);

  // Until group links are live the button joins the current capsule; afterwards, the group.
  assert.deepEqual(hrefs(normal.html), [APP_STORE_URL, `capsule://join/${CAPSULE}`]);
  assert.deepEqual(hrefs((await page(ok(), true)).html), [APP_STORE_URL, 'capsule://group/owen-hall']);
  // No current capsule, or something that isn't a capsule id: the button still does something.
  for (const current_capsule_id of [null, '"><script>alert(1)</script>']) {
    assert.deepEqual(hrefs((await page(ok({ current_capsule_id }))).html), [APP_STORE_URL, 'capsule://group/owen-hall']);
  }

  // A hostile group name is inert in text, attributes and the script.
  const evil = `</title><script>alert("x")</script>' onmouseover='y & z\u2028`;
  const hostile = await page(ok({ name: evil, is_full: true, opens_at: '"><img src=x>' }));
  assert.ok(!hostile.html.includes('<script>alert'));
  assert.ok(!hostile.html.includes('alert("x")'));
  assert.ok(!hostile.html.includes("onmouseover='"));
  assert.ok(!hostile.html.includes('<img'));
  assert.ok(hostile.html.includes('&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39; onmouseover=&#39;y &amp; z'));
  assert.equal(hostile.html.match(/<script\b/g)!.length, 1);
  assert.equal(script(hostile.html), OPENS_SCRIPT); // nothing from the database is ever written into it

  // Unknown code.
  const missing = await page({ kind: 'missing' });
  assert.equal(missing.res.status, 404);
  assert.equal(missing.res.headers.get('cache-control'), 'no-store');
  assert.ok(missing.html.includes('This group code doesn’t work.'));

  // Database or config trouble: the poster must not die.
  for (const live of [false, true]) {
    const degraded = await page(down, live);
    assert.equal(degraded.res.status, 200);
    assert.equal(degraded.res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(hrefs(degraded.html), [APP_STORE_URL, 'capsule://group/owen-hall']);
    assert.ok(degraded.html.includes('>I have it. Join</a>'));
    assert.ok(degraded.html.includes('Capsule is on iPhone only for now.'));
    assert.ok(!degraded.html.includes('people'));
    assert.ok(!degraded.html.includes('data-opens="'));
  }

  // Nothing opens without a tap: no redirect of any kind, and the app link only sits on a link.
  for (const html of [normal.html, (await page(ok(), true)).html, (await page(down)).html]) {
    assert.ok(!/location|\.click\(|window\.open|http-equiv="refresh"|<iframe/i.test(html));
    assert.equal(html.match(/capsule:\/\//g)!.length, 1);
  }

  // Opening time, in the visitor's own zone (local Date parts keep this independent of the test machine).
  const now = new Date(2026, 11, 24, 12, 0);
  const iso = (month: number, day: number, h: number, m = 0) => new Date(2026, month, day, h, m).toISOString();
  assert.equal(opensLine(iso(11, 27, 20), now), ' · Opens Sunday at 8 PM');
  assert.equal(opensLine(iso(11, 27, 20, 30), now), ' · Opens Sunday at 8:30 PM');
  // More than 6 days out a weekday alone is ambiguous.
  assert.equal(opensLine(new Date(2027, 0, 3, 20).toISOString(), now), ' · Opens Sunday, Jan 3 at 8 PM');
  // Already due, or unreadable: say nothing.
  assert.equal(opensLine(iso(11, 24, 11), now), '');
  assert.equal(opensLine('nonsense', now), '');
  // A group with no date (manual): the script finds nothing to fill.
  new Function('document', OPENS_SCRIPT)({ getElementById: () => null });
  assert.ok(!(await page(ok({ opens_at: null }))).html.includes('data-opens="'));

  console.log('groupPage: all assertions passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
