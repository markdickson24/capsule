// Pure list logic for FriendsScreen: search, ordering and the row subtitle.

type Named = { id: string; display_name: string };
type SharedCounts = Record<string, { count: number }>;

export function filterFriends<T extends Named>(friends: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return friends;
  return friends.filter(f => f.display_name.toLowerCase().includes(q));
}

/** Most shared capsules first, then by name. `shared` is null until loaded. */
export function sortFriends<T extends Named>(friends: T[], shared: SharedCounts | null): T[] {
  const count = (id: string) => shared?.[id]?.count ?? 0;
  return [...friends].sort(
    (a, b) => count(b.id) - count(a.id) || a.display_name.localeCompare(b.display_name)
  );
}

export function sharedLabel(count: number): string {
  if (count === 0) return 'No capsules together yet';
  return `${count} capsule${count === 1 ? '' : 's'} together`;
}
