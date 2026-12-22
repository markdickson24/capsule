// Run with: npx tsx src/lib/morphMath.test.ts
import assert from 'node:assert/strict';
import { clipTracks, onScreen, pictureStart, windowAt, Rect, STOPS, unscaled } from './morphMath';

const hero: Rect = { x: 0, y: 0, width: 393, height: 505 };
const cards: [string, Rect, number][] = [
  ['row tile', { x: 26, y: 600, width: 56, height: 56 }, 12],
  ['ring face', { x: 22, y: 130, width: 64, height: 64 }, 32],
  ['hero card', { x: 16, y: 220, width: 361, height: 340 }, 26],
  ['plain row', { x: 0, y: 700, width: 393, height: 64 }, 0],
  ['profile mosaic', { x: 20, y: 420, width: 353, height: 235 }, 16],
];
const close = (a: number, b: number, why: string) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} != ${b}`);
const sample = (values: number[], t: number) => {
  const i = t <= STOPS[1] ? 0 : 1;
  return values[i] + (values[i + 1] - values[i]) * ((t - STOPS[i]) / (STOPS[i + 1] - STOPS[i]));
};

for (const [name, card, radius] of cards) {
  // The first frame is exactly the card that was tapped.
  assert.deepEqual(windowAt(card, hero, radius, 0), card, name);

  const pic = pictureStart(card, hero);
  const clip = clipTracks(card, hero, radius);
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const w = windowAt(card, hero, radius, t);

    // What the four nested boxes leave visible is that window.
    const ax = sample(clip.a.x, t), ay = sample(clip.a.y, t);
    const bx = ax + sample(clip.b.x, t), by = ay + sample(clip.b.y, t);
    const cx = bx + sample(clip.c.x, t), cy = by + sample(clip.c.y, t);
    const dx = cx + sample(clip.d.x, t), dy = cy + sample(clip.d.y, t);
    const xs = [ax, bx, cx, dx], ys = [ay, by, cy, dy];
    close(Math.max(...xs), w.x, `${name} left ${t}`);
    close(Math.max(...ys), w.y, `${name} top ${t}`);
    close(Math.min(...xs) + clip.boxWidth, w.x + w.width, `${name} right ${t}`);
    close(Math.min(...ys) + clip.boxHeight, w.y + w.height, `${name} bottom ${t}`);
    // ...and its content sits in screen coordinates.
    close(dx + sample(clip.content.x, t), 0, `${name} content x`);
    close(dy + sample(clip.content.y, t), 0, `${name} content y`);

    // One scale for both axes, and no gap between picture and card edge until
    // the window deliberately runs past the finished picture.
    if (t <= STOPS[1]) {
      const s = pic.scale + (1 - pic.scale) * t;
      const px = hero.width / 2 + pic.dx * (1 - t) - (hero.width * s) / 2;
      const py = hero.height / 2 + pic.dy * (1 - t) - (hero.height * s) / 2;
      assert.ok(px <= w.x + 1e-6 && py <= w.y + 1e-6, `${name} picture covers top left ${t}`);
      assert.ok(px + hero.width * s >= w.x + w.width - 1e-6, `${name} picture covers right ${t}`);
      assert.ok(py + hero.height * s >= w.y + w.height - 1e-6, `${name} picture covers bottom ${t}`);
    }
  }

  // Lands on the hero: the window overshoots by one radius, so its round corners
  // are centred on the picture's corners and cut nothing off it.
  const end = windowAt(card, hero, radius, 1);
  const r = clip.radius;
  assert.deepEqual(end, { x: 0 - r, y: 0 - r, width: hero.width + 2 * r, height: hero.height + 2 * r }, name);
}

// A ring stays a circle's radius, never more than half the card.
assert.equal(clipTracks({ x: 0, y: 0, width: 40, height: 20 }, hero, 32).radius, 10);
// The picture ends untransformed: its start values interpolate to 0, 0, 1.
assert.deepEqual(pictureStart(hero, hero), { dx: 0, dy: 0, scale: 1 });

// Going back: a card that scrolled away is faded out of instead.
assert.equal(onScreen({ x: 16, y: 600, width: 56, height: 56 }, 393, 852), true);
assert.equal(onScreen({ x: 16, y: 900, width: 56, height: 56 }, 393, 852), false);
assert.equal(onScreen({ x: 16, y: -80, width: 56, height: 56 }, 393, 852), false);
assert.equal(onScreen({ x: 420, y: 100, width: 64, height: 64 }, 393, 852), false);

// Coming back to Home, React Native still reports the page (and its cards) at
// 93% although it is drawn full size: the picture landed small and off the card.
{
  const page = { x: 402 * 0.035, y: 874 * 0.035, width: 402 * 0.93, height: 874 * 0.93 };
  const real = { x: 16, y: 246, width: 370, height: 340 };
  const reported = { x: page.x + real.x * 0.93, y: page.y + real.y * 0.93, width: real.width * 0.93, height: real.height * 0.93 };
  const fixed = unscaled(reported, page, 402);
  for (const k of ['x', 'y', 'width', 'height'] as const) assert.ok(Math.abs(fixed[k] - real[k]) < 1e-6, k);
  // Reported correctly: left alone.
  assert.deepEqual(unscaled(real, { x: 0, y: 0, width: 402, height: 874 }, 402), real);
}

console.log('morphMath: all assertions passed');
