// Run with: npx tsx src/lib/joinPage.test.ts
// The /join/<id> invite page and the text on its share card (netlify/edge-functions/join.ts renders
// both through this module).
import assert from 'node:assert/strict';
import { APP_STORE_URL } from '../../netlify/edge-functions/_shared/groupPage';
import { JoinPreview, cardText, renderJoinPage } from '../../netlify/edge-functions/_shared/joinPage';

const ID = '3f2b8c1a-9d4e-4a6b-8c2f-1a2b3c4d5e6f';
const preview: JoinPreview = {
  id: ID, title: 'Lake Weekend', owner_name: 'Sam', owner_avatar: null, member_count: 4, already_member: false,
};
const page = (over: Partial<JoinPreview> = {}) => renderJoinPage(ID, { ...preview, ...over });
const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);
const IPHONE = 'Capsule is on iPhone only for now. On Android or a computer? Open this link on an iPhone.';
// Nothing opens without a tap: any web page can send a visitor here.
const NO_AUTO = /<script|location|\.click\(|window\.open|http-equiv="refresh"|<iframe|\son[a-z]+=/i;

// A normal invite, opened by someone who may not have the app.
const normal = page();
assert.deepEqual(hrefs(normal), [APP_STORE_URL, `capsule://join/${ID}`]); // the installed app knows only this form
assert.equal(normal.match(/capsule:\/\//g)!.length, 1);
assert.ok(!NO_AUTO.test(normal));
assert.ok(normal.includes(`href="${APP_STORE_URL}" target="_blank" rel="noopener">Get the app</a>`));
for (const text of [
  'Sam invited you to</p>', '>Lake Weekend</h1>', 'Get the Capsule app', 'It’s free and takes a minute.',
  'Come back to this page and tap Join', 'The App Store forgets where you came from, so keep this page open.',
  '>I have it. Join Lake Weekend</a>', `<p class="note">${IPHONE}</p>`,
  '<title>Sam invited you to "Lake Weekend" — Capsule</title>',
  '<meta name="robots" content="noindex" />',
  '<meta name="description" content="4 people are already in. Add your photos before it locks." />',
  `<meta property="og:url" content="https://getcapsuleapp.com/join/${ID}" />`,
  '<meta property="og:title" content="Sam invited you to &quot;Lake Weekend&quot;" />',
  '<meta property="og:description" content="4 people are already in. Add your photos before it locks." />',
  `<meta property="og:image" content="https://getcapsuleapp.com/join/${ID}/image" />`,
  '<meta name="twitter:card" content="summary_large_image" />',
]) assert.ok(normal.includes(text), text);
assert.ok(page({ member_count: 1 }).includes('1 person is already in.'));
// A long title gets the smaller heading.
assert.ok(!normal.includes('<h1 class="long"'));
assert.ok(page({ title: 'The whole second floor spring formal' }).includes('<h1 class="long">'));

// Database or config trouble: the invite must still work.
const degraded = renderJoinPage(ID, null);
assert.deepEqual(hrefs(degraded), [APP_STORE_URL, `capsule://join/${ID}`]);
assert.ok(!NO_AUTO.test(degraded));
for (const text of [
  'Someone invited you to</p>', '>a capsule</h1>', '>I have it. Join</a>', IPHONE,
  'property="og:image" content="https://getcapsuleapp.com/og-image.jpg"',
]) assert.ok(degraded.includes(text), text);

// A title or name written to break out of the page stays text.
const evil = `</title><script>alert("x")</script>' onmouseover='y & \u2028\${alert(1)} $&`;
const hostile = page({ title: evil, owner_name: evil });
assert.ok(!hostile.includes('<script'));
assert.ok(!hostile.includes('alert("x")'));
assert.ok(!hostile.includes("onmouseover='"));
assert.equal(hostile.match(/<\/title>/g)!.length, 1);
assert.deepEqual(hrefs(hostile), [APP_STORE_URL, `capsule://join/${ID}`]);
assert.ok(hostile.includes('&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39; onmouseover=&#39;y &amp; \u2028${alert(1)} $&amp;'));

// Share card text. The renderer draws anything its three fonts lack as a slashed block.
assert.equal(cardText('Lake Weekend'), 'Lake Weekend');
assert.equal(cardText('Sam’s 21st 🎉'), 'Sam’s 21st'); // party emoji on a birthday
assert.equal(cardText('🎉  Trip   🎉 2027'), 'Trip 2027'); // no gaps left behind
assert.equal(cardText('東京旅行'), ''); // all Japanese: nothing to draw
assert.equal(cardText('Tokyo 東京 2027'), 'Tokyo 2027');
assert.equal(cardText('Family 👨‍👩‍👧 reunion'), 'Family reunion'); // joined emoji, no stray joiners
assert.equal(cardText('USA 🇺🇸 👍🏽'), 'USA'); // flag and skin tone
assert.equal(cardText('Love ❤️'), 'Love ❤'); // the plain heart draws, its emoji selector does not
assert.equal(cardText('Zoë & José, Łódź'), 'Zoë & José, Łódź');
assert.equal(cardText('Zoe\u0308'), 'Zoë'); // decomposed accent, as some keyboards send it
assert.equal(cardText('Đà Nẵng, Việt Nam'), 'Đà Nẵng, Việt Nam');
assert.equal(cardText('Аня и Київ'), 'Аня и Київ');
assert.equal(cardText('Αθήνα'), 'Αθήνα');
assert.equal(cardText('“Best” ‘trip’ – ever… €5'), '“Best” ‘trip’ – ever… €5');
assert.equal(cardText('a\tb\nc\u2028d\u3000e'), 'a b c d e');
assert.equal(cardText('مرحبا שלום สวัสดี नमस्ते 서울'), '');
assert.equal(cardText('a\u0000b\u200Bc\u202Ed\uD800'), 'abcd'); // controls and a lone surrogate

// Not in Inter: one of these would move the whole line to a font without the star.
assert.equal(cardText('ŉǄҞҟ ★'), '★');

console.log('joinPage: all assertions passed');
