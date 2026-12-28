import { isDemoAccountId } from './demoAccounts';

export type Person = { id: string; display_name: string | null };

export const SEARCH_LIMIT = 30;

/** Typed text as a literal ilike pattern. PostgREST reads `*` as `%`, so it becomes "any one character". */
export function likePattern(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_');
}

export function rankPeople<T extends Person>(people: T[], query: string): T[] {
  const q = query.toLowerCase();
  const tier = (name: string) =>
    name === q ? 0 : name.startsWith(q) ? 1 : name.includes(` ${q}`) ? 2 : 3;
  const key = (p: T) => (p.display_name ?? '').toLowerCase();
  return [...people].sort((a, b) =>
    tier(key(a)) - tier(key(b)) || key(a).localeCompare(key(b)) || a.id.localeCompare(b.id));
}

/** `run` is one ilike query on the name; it throws when the query fails. */
export async function findPeople<T extends Person>(
  run: (pattern: string, limit: number) => Promise<T[]>,
  query: string,
): Promise<T[]> {
  const q = likePattern(query);
  // A rare name scans the whole table on the server, so it must stay this one query.
  let matches = await run(`%${q}%`, SEARCH_LIMIT + 1);
  if (matches.length > SEARCH_LIMIT) {
    // More than we can rank: fetch the best ones by name so they can't be missed.
    const [exact, prefix] = await Promise.all([run(q, SEARCH_LIMIT), run(`${q}%`, SEARCH_LIMIT)]);
    matches = [...new Map([...exact, ...prefix, ...matches].map(p => [p.id, p])).values()];
  }
  return rankPeople(matches.filter(p => !isDemoAccountId(p.id)), query).slice(0, SEARCH_LIMIT);
}
