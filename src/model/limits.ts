// Hard limits (PLAN.md §7.3, §9). More arrive with the features that need them.
export const BPM_MIN = 60;
export const BPM_MAX = 180;
export const PROJECT_NAME_MAX = 80;
export const HISTORY_MAX = 100;

export const clampBpm = (bpm: number): number => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm)));

/** Trim, collapse to one line, limit length. Empty names are rejected (null). */
export function cleanProjectName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, PROJECT_NAME_MAX);
  return name.length > 0 ? name : null;
}
