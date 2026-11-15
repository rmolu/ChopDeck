// PURE pad rules: capture and trim (PLAN.md §12 M3, §9).
import type { Pad } from './schema';

export const PAD_COUNT = 8;
export const PAD_LABELS = ['A', 'S', 'D', 'F', 'J', 'K', 'L', ';'] as const;
export const PAD_HUES = [28, 62, 98, 150, 195, 245, 292, 345] as const;
export const CHOP_MIN_SEC = 0.05;
export const CHOP_MAX_SEC = 30;
/** Capture length when the song's BPM is unknown. */
export const CAPTURE_FALLBACK_SEC = 2;

/** Pad colour, optionally see-through. */
export const padColor = (i: number, alpha?: number): string =>
  `oklch(0.74 0.14 ${PAD_HUES[i]}${alpha === undefined ? '' : ` / ${alpha}`})`;
export const padInk = (i: number): string => `oklch(0.2 0.03 ${PAD_HUES[i]})`;

export const DEFAULT_PAD_SETTINGS = {
  pitch: 0,
  vol: 0.8,
  hp: 0,
  lp: 1,
  attack: 0.04,
  release: 0.3,
  mode: 'oneshot',
  reverse: false,
  sync: true,
} satisfies Partial<Pad>;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Capture a cue: the chop starts at the playhead and lasts one bar at the song's tempo
 * (2 s if the tempo is unknown), limited to the song's end and to 30 s.
 * An existing pad keeps all its settings and its name; only the region moves.
 * Returns null if there is no room left before the end of the song.
 */
export function capturePad(
  existing: Pad | null,
  at: { index: number; trackId: string; pos: number; trackBpm: number | null; durationSec: number },
): Pad | null {
  const start = clamp(at.pos, 0, at.durationSec);
  const oneBar = at.trackBpm ? (4 * 60) / at.trackBpm : CAPTURE_FALLBACK_SEC;
  const end = Math.min(start + Math.min(oneBar, CHOP_MAX_SEC), at.durationSec);
  if (end - start < CHOP_MIN_SEC) return null;
  return {
    ...DEFAULT_PAD_SETTINGS,
    ...(existing ?? {}),
    name: existing ? existing.name : `Chop ${PAD_LABELS[at.index]}`,
    trackId: at.trackId,
    start,
    end,
  };
}

/** Move one edge of a chop to time `t`, keeping it between 0.05 s and 30 s long and inside the song. */
export function trimPad(pad: Pad, edge: 'start' | 'end', t: number, durationSec: number): Pad {
  if (edge === 'start') {
    const start = clamp(t, Math.max(0, pad.end - CHOP_MAX_SEC), pad.end - CHOP_MIN_SEC);
    return start === pad.start ? pad : { ...pad, start };
  }
  const end = clamp(t, pad.start + CHOP_MIN_SEC, Math.min(durationSec, pad.start + CHOP_MAX_SEC));
  return end === pad.end ? pad : { ...pad, end };
}

/** Which pad's region (on this song) contains time `t`? -1 = none. Lower pads win where they overlap. */
export function padAt(pads: (Pad | null)[], trackId: string, t: number): number {
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.trackId === trackId && t >= p.start && t <= p.end) return i;
  }
  return -1;
}
