import type { ScannedCode } from './groupInvite';

// The one join link tapped while signed out, capsule or group: the later wins.
let stashed: ScannedCode | null = null;

export const pendingJoinStash = {
  set(link: ScannedCode) {
    stashed = link;
  },
  get(): ScannedCode | null {
    return stashed;
  },
  clear() {
    stashed = null;
  },
};
