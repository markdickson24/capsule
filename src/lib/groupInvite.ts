// The links a group's code and a capsule's code carry. No react-native imports.

export function groupInviteUrl(code: string): string {
  return `https://getcapsuleapp.com/g/${code}`;
}

export type ScannedCode = { kind: 'capsule'; id: string } | { kind: 'group'; code: string };

/** The whole string must be one of ours, so a link buried in another URL is nothing. */
export function parseScannedCode(data: string): ScannedCode | null {
  // Only the scheme and host are case-insensitive.
  const url = data.replace(/^(capsule:\/\/|https:\/\/getcapsuleapp\.com\/)/i, start => start.toLowerCase());
  const capsule = url.match(/^(?:capsule:\/\/|https:\/\/getcapsuleapp\.com\/)join\/([a-zA-Z0-9-]+)\/?$/);
  if (capsule) return { kind: 'capsule', id: capsule[1] };
  const group = url.match(/^(?:capsule:\/\/group\/|https:\/\/getcapsuleapp\.com\/g\/)([a-zA-Z0-9-]{3,32})\/?$/);
  return group ? { kind: 'group', code: group[1].toLowerCase() } : null;
}
