// PostgREST returns at most 1,000 rows a response and takes `.in()` lists in
// the URL. Pure, so it is unit-tested under node (src/lib/paging.test.ts).

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Reads ranges until a short page. On an error, returns what it has plus the
// error, so the caller can log it instead of reading it as "no more rows".
export async function readAllPages<T, E>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
  size = 1000,
): Promise<{ rows: T[]; error: E | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { rows, error };
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < size) return { rows, error: null };
  }
}
