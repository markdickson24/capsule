// Run with: npx tsx src/lib/peopleSearch.test.ts
import assert from 'node:assert/strict';
import { findPeople, likePattern, rankPeople, SEARCH_LIMIT, type Person } from './peopleSearch';

// Stands in for one `ilike` query: rows come back in table order, cut to the limit.
function table(rows: Person[]) {
  const calls: [string, number][] = [];
  const run = async (pattern: string, limit: number) => {
    calls.push([pattern, limit]);
    let source = '';
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === '%') source += '.*';
      else if (c === '_') source += '.';
      else source += (c === '\\' ? pattern[++i] : c).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    const re = new RegExp(`^${source}$`, 'i');
    return rows.filter(r => r.display_name !== null && re.test(r.display_name)).slice(0, limit);
  };
  return { run, calls };
}
const p = (id: string, display_name: string | null): Person => ({ id, display_name });
const ids = (users: Person[]) => users.map(u => u.id);

async function main() {
  // A name typed with LIKE characters is searched as typed.
  assert.equal(likePattern('50%_off\\'), '50\\%\\_off\\\\');
  // PostgREST turns * into %, which would match everyone.
  assert.equal(likePattern('a*b'), 'a_b');

  // The friend is row 101 of 100+ "sam" matches: still first.
  const crowd = Array.from({ length: 100 }, (_, i) => p(`c${i}`, `Balsam ${String(i).padStart(3, '0')}`));
  const busy = table([...crowd, p('later', 'Jo Sam'), p('prefix', 'Samuel'), p('exact', 'Sam')]);
  const found = await findPeople(busy.run, 'sam');
  assert.equal(found.length, SEARCH_LIMIT);
  assert.deepEqual(ids(found).slice(0, 2), ['exact', 'prefix']);
  // Exact and prefix rows also match `contains`; nobody is listed twice.
  assert.equal(new Set(ids(found)).size, found.length);
  assert.deepEqual(busy.calls, [['%sam%', SEARCH_LIMIT + 1], ['sam', SEARCH_LIMIT], ['sam%', SEARCH_LIMIT]]);

  // A rare name costs the server a full scan: one query only.
  const rare = table([p('1', 'Zebedee')]);
  assert.deepEqual(ids(await findPeople(rare.run, 'zeb')), ['1']);
  assert.deepEqual(rare.calls, [['%zeb%', SEARCH_LIMIT + 1]]);

  // Exactly the limit is not an overflow.
  const full = table(Array.from({ length: SEARCH_LIMIT }, (_, i) => p(`${i}`, `Kim ${i}`)));
  assert.equal((await findPeople(full.run, 'kim')).length, SEARCH_LIMIT);
  assert.equal(full.calls.length, 1);

  // App Review and marketing accounts never show, and don't take up places.
  const demo = table([
    ...Array.from({ length: SEARCH_LIMIT }, (_, i) => p(`facade00-${i}`, 'Maya')),
    p('real', 'Maya Chen'),
  ]);
  assert.deepEqual(ids(await findPeople(demo.run, 'maya')), ['real']);

  // A failed query is a failed search, not "no one".
  await assert.rejects(findPeople(async () => { throw new Error('offline'); }, 'sam'));

  // Exact, then starts with, then a later word, then anywhere; then name (none is empty), then id.
  assert.deepEqual(ids(rankPeople([
    p('in', 'Balsam'), p('word', 'Jo Sam'), p('null', null), p('pre2', 'samuel'),
    p('pre1b', 'Sama'), p('pre1a', 'Sama'), p('exact', 'SAM'),
  ], 'Sam')), ['exact', 'pre1a', 'pre1b', 'pre2', 'word', 'null', 'in']);

  console.log('peopleSearch: all assertions passed');
}

main().catch(err => { console.error(err); process.exit(1); });
