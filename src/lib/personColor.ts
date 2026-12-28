const COLORS = ['#7B3FE4', '#30D158', '#5AC8FA', '#FF9F0A', '#FF375F', '#5E5CE6'];

/** One colour per person, the same everywhere their initial shows. */
export function personColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}
