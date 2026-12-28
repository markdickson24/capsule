export type AuthStackParamList = {
  Welcome: undefined;
  Login: { email?: string } | undefined;
  SignUp: { confirmEmail?: string } | undefined;
};

export type PendingMedia = {
  uri: string;
  mediaType: 'photo' | 'video';
  /** PiP dual photos only: the swapped (front-main) composite, uploaded as alt_storage_key. */
  altUri?: string;
  caption?: string;
  /** When it was taken, ISO. Unset when that can't be read. */
  takenAt?: string;
  /** Real source mimeType when known (picker/share-intent) — lets uploadQueue derive a
   * coherent storage-key extension/Content-Type instead of falling back to a guessed default. */
  mimeType?: string;
  /** Video length in ms when known (camera recording length / picker asset.duration).
   * Unset = unknown (share intent) → not length-gated (fail-open). */
  durationMs?: number;
};

export type AppTabParamList = {
  Home: undefined;
  // Only the tab bar's button: the create flow is the stack's CreateCapsule.
  Create: undefined;
  // targetCapsuleId: where the camera's shots go. Set by CapsuleDetail's "Open
  // Camera" or the camera's own picker, remembered until its close button.
  // openedTitle: set with it for a capsule that was already open, which the
  // camera's list of active capsules doesn't have.
  Camera: { targetCapsuleId?: string; openedTitle?: string } | undefined;
  Notifications: undefined;
  Profile: undefined;
};

export type AppStackParamList = {
  Tabs: { screen: keyof AppTabParamList; params?: AppTabParamList[keyof AppTabParamList] } | undefined;
  // fromCard: opened by CapsuleMorph from a card on Home, which is right below.
  CapsuleDetail: { capsuleId: string; justCreated?: boolean; fromCard?: boolean };
  PublicProfile: { userId: string };
  Preview:
    | {
        uri: string;
        mediaType: 'photo' | 'video';
        facing?: 'front' | 'back';
        altUri?: string;
        targetCapsuleId?: string;
        /** Video length in ms when known (camera recording length). Unset = unknown → not length-gated (fail-open). */
        durationMs?: number;
        takenAt?: string;
      }
    | { media: PendingMedia[]; source?: 'share' | 'camera'; targetCapsuleId?: string };
  ResetPassword: undefined;
  EditCapsule: { capsuleId: string };
  ManageMembers: { capsuleId: string };
  Settings: undefined;
  EditProfile: undefined;
  BlockedUsers: undefined;
  Onboarding: undefined;
  Friends: undefined;
  QRScanner: undefined;
  GroupDetail: { groupId: string; justCreated?: boolean };
  ManageGroup: { groupId: string };
  CreateGroup: undefined;
  CreateCapsule: { groupId?: string; groupUnlockHours?: number; presetTitle?: string; presetDescription?: string; pendingMedia?: PendingMedia[] } | undefined;
};

export type RootStackParamList = {
  Auth: undefined;
  App: undefined;
  CapsuleDetail: { capsuleId: string; justCreated?: boolean };
};
