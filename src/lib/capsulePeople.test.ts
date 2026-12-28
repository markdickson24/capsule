// Run with: npx tsx src/lib/capsulePeople.test.ts
import assert from 'node:assert/strict';
import {
  Person, awardsPickedLine, peopleLine, shareMenuTops, sortPeople, takenSpots,
} from './capsulePeople';

const p = (id: string, role: Person['role'], joined = true): Person => ({ id, name: id, avatarUrl: null, role, joined });
const people = [p('priya', 'contributor', false), p('theo', 'viewer'), p('maya', 'contributor'), p('sam', 'owner'), p('leo', 'contributor')];

// Owner first, invited last, contributors keep the order they arrived in.
assert.deepEqual(sortPeople(people).map(x => x.id), ['sam', 'maya', 'leo', 'theo', 'priya']);
// The caller's list is not reordered under it.
assert.equal(people[0].id, 'priya');

// Free host: everyone listed holds a spot, the invited one too.
assert.equal(peopleLine(people, 10), '5 of 10 · 1 invited');
// Unlimited: only who is in, with the waiting ones apart.
assert.equal(peopleLine(people, null), '4 people · 1 invited');
assert.equal(peopleLine(people, Infinity), '4 people · 1 invited');
// Just the owner: singular, and no "0 invited".
assert.equal(peopleLine([p('sam', 'owner')], null), '1 person');
assert.equal(peopleLine([p('sam', 'owner')], 10), '1 of 10');

// An invite that the parent has already reloaded into the members isn't counted twice.
assert.equal(takenSpots(['sam', 'maya'], ['maya', 'leo']), 3);

// Still loading, none, some.
assert.equal(awardsPickedLine(null), undefined);
assert.equal(awardsPickedLine(0), 'None picked');
assert.equal(awardsPickedLine(3), '3 picked');

// Figma E3: button at y 492, 52 tall -> items at 558 and 622.
assert.deepEqual(shareMenuTops({ y: 492, height: 52 }, 2, 818), [558, 622]);
// Scrolled so the button is near the bottom: fan up instead.
assert.deepEqual(shareMenuTops({ y: 740, height: 52 }, 2, 818), [676, 612]);

console.log('capsulePeople: all assertions passed');
