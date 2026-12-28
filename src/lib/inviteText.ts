// The words sent with a capsule's invite link. No react-native import: Tier 0
// tested in inviteText.test.ts.

export const joinUrl = (capsuleId: string) => `https://getcapsuleapp.com/join/${capsuleId}`;

export function inviteText(title: string, capsuleId: string, opened: boolean): string {
  const ask = opened ? 'to see the photos' : 'and add your photos before it opens';
  return `Join my capsule "${title}" ${ask}: ${joinUrl(capsuleId)}`;
}
