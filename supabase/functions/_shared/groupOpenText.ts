// Push copy for a capsule that just opened. Pure, so it is unit-tested under
// node (src/lib/groupOpenText.test.ts). Pass groupName only for a scheduled
// group capsule, whose title is "<group> — <dates>".

const SEPARATOR = ' — ';

export function openedPush(capsule: { title: string }, groupName: string | null): { title: string; body: string } {
  const { title } = capsule;
  if (!groupName) {
    return {
      title: '🔓 Your capsule just opened!',
      body: `"${title}" is unlocked — see what's inside and vote on awards.`,
    };
  }
  // The group may have been renamed since the title was written.
  const at = title.indexOf(SEPARATOR);
  const dates = title.startsWith(groupName + SEPARATOR)
    ? title.slice(groupName.length + SEPARATOR.length)
    : at >= 0 ? title.slice(at + SEPARATOR.length) : title;
  return { title: '🔓 Just opened', body: `${groupName} just opened: ${dates}. See what's inside.` };
}
