import assert from 'node:assert/strict';
import { chunk, readAllPages } from '../../supabase/functions/_shared/paging';

const source = Array.from({ length: 2300 }, (_, i) => i);
const pager = (from: number, to: number) => Promise.resolve({ data: source.slice(from, to + 1), error: null });

(async () => {
  // A tick opening several dorms reads more members than one response holds.
  const all = await readAllPages(pager);
  assert.deepEqual(all.rows, source);
  assert.equal(all.error, null);

  // Exactly one full page: the next, empty page ends the read.
  const exact = await readAllPages((from) => Promise.resolve({ data: from === 0 ? source.slice(0, 1000) : [], error: null }));
  assert.equal(exact.rows.length, 1000);

  // A failed page is reported, never mistaken for "no more members".
  const failed = await readAllPages((from, to) =>
    from === 0 ? pager(from, to) : Promise.resolve({ data: null, error: { message: 'boom' } }));
  assert.equal(failed.rows.length, 1000);
  assert.deepEqual(failed.error, { message: 'boom' });

  // 1,200 notification rows go in as 500, 500, 200.
  assert.deepEqual(chunk(source.slice(0, 1200), 500).map((c) => c.length), [500, 500, 200]);
  assert.deepEqual(chunk([], 500), []);

  console.log('paging: all assertions passed');
})().catch((e) => { console.error(e); process.exit(1); });
