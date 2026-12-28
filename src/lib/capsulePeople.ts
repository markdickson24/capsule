// Pure text, sorting and layout for the capsule screen's sheets. No react-native
// import: Tier 0 tested in capsulePeople.test.ts.

export type Person = {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: 'owner' | 'contributor' | 'viewer';
  joined: boolean;
  checkedIn?: boolean;
  /** Shows the Pro badge (the owner of a Pro capsule). */
  pro?: boolean;
};

export const ROLE_LABEL: Record<Person['role'], string> = {
  owner: 'Owner',
  contributor: 'Contributor',
  viewer: 'Viewer',
};

const rank = (p: Person) => (!p.joined ? 3 : p.role === 'owner' ? 0 : p.role === 'contributor' ? 1 : 2);

/** Owner, contributors, viewers, then invited. Otherwise keeps the given order. */
export function sortPeople(people: Person[]): Person[] {
  return [...people].sort((a, b) => rank(a) - rank(b));
}

/** The one count on the People sheet. Invites hold a spot, like the member cap. */
export function peopleLine(people: Person[], limit: number | null): string {
  const joined = people.filter(p => p.joined).length;
  const invited = people.length - joined;
  const count = limit !== null && Number.isFinite(limit)
    ? `${people.length} of ${limit}`
    : `${joined} ${joined === 1 ? 'person' : 'people'}`;
  return invited > 0 ? `${count} · ${invited} invited` : count;
}

/** Members plus this session's invites, counted once even after a reload. */
export function takenSpots(memberIds: string[], invitedIds: string[]): number {
  return new Set([...memberIds, ...invitedIds]).size;
}

export function awardsPickedLine(count: number | null): string | undefined {
  if (count === null) return undefined;
  return count === 0 ? 'None picked' : `${count} picked`;
}

/**
 * Tops of the share menu's items: fanned down from the button, or up when the
 * last one would run past `bottomLimit`. Index 0 is nearest the button.
 */
export function shareMenuTops(
  anchor: { y: number; height: number },
  count: number,
  bottomLimit: number,
  item = 50,
  gap = 14,
): number[] {
  const step = item + gap;
  const down = anchor.y + anchor.height + gap;
  const fits = down + (count - 1) * step + item <= bottomLimit;
  return Array.from({ length: count }, (_, i) =>
    fits ? down + i * step : anchor.y - gap - item - i * step);
}
