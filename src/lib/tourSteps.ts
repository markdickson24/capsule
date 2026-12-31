// Pure step-list builder for the new-user coach-mark tour. No React/RN imports —
// unit-testable. Two branches: a full walkthrough when the user has a capsule,
// and a shorter join-first path when they don't. Copy is plain and factual.

export type TourScreen = 'Home' | 'CapsuleDetail';

export type TourStep = {
  id: string;
  targetId: string | null; // registry id to spotlight; null = centered finish card
  screen: TourScreen;
  params?: Record<string, unknown>;
  title: string;
  body: string;
  pad?: number; // extra room around the target, for one whose content runs to its edges
};

const FINISH_WITH_CAP: TourStep = {
  id: 'finish', targetId: null, screen: 'Home',
  title: "That's the tour", body: 'Take or add a photo whenever you like.',
};
const FINISH_NO_CAP: TourStep = {
  id: 'finish', targetId: null, screen: 'Home',
  title: "That's the tour", body: 'Join a capsule or start your own when you like.',
};

export function buildTourSteps(ctx: { hasCapsule: boolean; capsuleId: string | null }): TourStep[] {
  if (ctx.hasCapsule && ctx.capsuleId) {
    const p = { capsuleId: ctx.capsuleId };
    return [
      { id: 'card', targetId: 'capsule-card', screen: 'Home', title: 'Your first capsule', body: 'It stays locked until its opening date.' },
      { id: 'countdown', targetId: 'capsule-countdown', pad: 10, screen: 'CapsuleDetail', params: p, title: 'Opens for everyone', body: 'Everyone sees the memories when the countdown ends.' },
      { id: 'add-media', targetId: 'capsule-add-media', screen: 'CapsuleDetail', params: p, title: 'Add your memories', body: 'Add photos and videos here. They stay hidden until the capsule opens.' },
      { id: 'invite', targetId: 'capsule-invite', screen: 'CapsuleDetail', params: p, title: 'Invite people', body: 'People you invite can add their own memories.' },
      { id: 'awards', targetId: 'capsule-awards', screen: 'CapsuleDetail', params: p, title: 'Awards', body: 'Everyone votes on these after the capsule opens. You can change them now.' },
      { id: 'scan', targetId: 'home-scan', screen: 'Home', title: 'Join a capsule', body: 'Scan an invite QR code or open an invite link to join.' },
      { id: 'camera', targetId: 'tab:Camera', screen: 'Home', title: 'Camera', body: 'Take a photo or video and add it to a capsule.' },
      { id: 'alerts', targetId: 'tab:Notifications', screen: 'Home', title: 'Alerts', body: 'Invites and opening alerts show here.' },
      { id: 'profile', targetId: 'tab:Profile', screen: 'Home', title: 'Profile', body: 'Your friends and settings are here.' },
      FINISH_WITH_CAP,
    ];
  }
  return [
    { id: 'scan', targetId: 'home-scan', screen: 'Home', title: 'Join a capsule', body: 'Got an invite? Scan the QR code or open the link to join.' },
    { id: 'create', targetId: 'tab:Create', screen: 'Home', title: 'Start a capsule', body: 'Tap Create to make your own capsule.' },
    { id: 'camera', targetId: 'tab:Camera', screen: 'Home', title: 'Camera', body: 'Take a photo or video and add it to a capsule.' },
    { id: 'alerts', targetId: 'tab:Notifications', screen: 'Home', title: 'Alerts', body: 'Invites and opening alerts show here.' },
    { id: 'profile', targetId: 'tab:Profile', screen: 'Home', title: 'Profile', body: 'Your friends and settings are here.' },
    FINISH_NO_CAP,
  ];
}
