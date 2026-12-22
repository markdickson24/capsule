// Edit profile's form state: what counts as a change, what blocks a save and
// what gets written. Pure, so it is covered by profileForm.test.ts.

export const DISPLAY_NAME_MAX = 30;
export const BIO_MAX = 80;

export type EditableProfile = {
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  show_sealed_countdown: boolean;
  show_memories_timeline: boolean;
};

export type ProfileForm = {
  displayName: string;
  bio: string;
  /** A newly picked local photo that hasn't been uploaded yet. */
  avatarUri: string | null;
  showSealedCountdown: boolean;
  showMemoriesTimeline: boolean;
};

export function formFromRow(row: EditableProfile): ProfileForm {
  return {
    displayName: row.display_name,
    bio: row.bio ?? '',
    avatarUri: null,
    showSealedCountdown: row.show_sealed_countdown,
    showMemoriesTimeline: row.show_memories_timeline,
  };
}

export function validateProfile(form: ProfileForm): string | null {
  return form.displayName.trim() ? null : 'Display name is required.';
}

export function profilePayload(form: ProfileForm, avatarUrl: string | null): EditableProfile {
  return {
    display_name: form.displayName.trim(),
    bio: form.bio.trim() || null,
    avatar_url: avatarUrl,
    show_sealed_countdown: form.showSealedCountdown,
    show_memories_timeline: form.showMemoriesTimeline,
  };
}

/** True when saving would change something, comparing what would be written. */
export function isProfileDirty(row: EditableProfile, form: ProfileForm): boolean {
  if (form.avatarUri) return true;
  const next = profilePayload(form, row.avatar_url);
  const current = profilePayload(formFromRow(row), row.avatar_url);
  return (Object.keys(next) as (keyof EditableProfile)[]).some(key => next[key] !== current[key]);
}
