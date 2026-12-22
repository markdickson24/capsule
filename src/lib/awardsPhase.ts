// Pure awards decisions and wording for the capsule's awards sheet.

export type AwardsPhase = 'none' | 'voting' | 'counting' | 'winners';

/** Upvotes a suggestion needs before voting opens on it (mirrored in SQL). */
export function upvoteThreshold(joinedMembers: number): number {
  return Math.max(1, Math.ceil(joinedMembers / 2));
}

export function awardsPhase(a: {
  opened: boolean;
  closesAt: string | null;
  finalizedAt: string | null;
  now: number;
  /** False until categories have arrived from the cache or the server. */
  loaded: boolean;
  liveCount: number;
  winnerCount: number;
}): AwardsPhase {
  if (!a.opened) return 'none';
  const empty = a.loaded && a.liveCount === 0;
  if (a.finalizedAt || a.winnerCount > 0) return empty ? 'none' : 'winners';
  // No closing time is never "counting": nothing would ever finalize it.
  if (a.closesAt && new Date(a.closesAt).getTime() <= a.now) return empty ? 'none' : 'counting';
  // Open: a member can still suggest, so this holds with no categories too.
  return 'voting';
}

export function votedProgress(live: { my_vote: unknown }[]): { voted: number; total: number; text: string } {
  const voted = live.filter(c => !!c.my_vote).length;
  return { voted, total: live.length, text: `You've voted on ${voted} of ${live.length}` };
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

export type PhotoWinner = { ownerName: string | null; mine: boolean; isVideo: boolean };

/** "Maya's photo", "Your video", "Maya's photos" when one person holds a whole tie. */
export function photoWinnersName(winners: PhotoWinner[]): string {
  const labels = winners.map(w => {
    const noun = w.isVideo ? 'video' : 'photo';
    if (w.mine) return { who: 'Your', noun };
    if (w.ownerName) return { who: `${w.ownerName}'s`, noun };
    return { who: 'A', noun };
  });
  if (labels.length > 1 && labels[0].who !== 'A' && labels.every(l => l.who === labels[0].who)) {
    const noun = labels.every(l => l.noun === labels[0].noun) ? `${labels[0].noun}s` : 'entries';
    return `${labels[0].who} ${noun}`;
  }
  return joinNames(labels.map(l => `${l.who} ${l.noun}`));
}

export function winnerMeta(winnerCount: number, votes: number): string {
  if (winnerCount === 0) return 'No votes were cast';
  const n = `${votes} ${votes === 1 ? 'vote' : 'votes'}`;
  return winnerCount > 1 ? `Co-winners · ${n} each` : n;
}

const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export function closingSubtitle(phase: AwardsPhase, closesAt: string | null): string | undefined {
  const d = closesAt ? new Date(closesAt) : null;
  if (phase === 'voting') {
    return d ? `Voting closes ${day(d)} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : undefined;
  }
  if (phase === 'counting') return 'Voting has closed';
  return d ? `Voting closed ${day(d)}` : 'Voting closed';
}
