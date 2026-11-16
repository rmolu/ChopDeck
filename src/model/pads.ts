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
  starred: false,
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

/**
 * "Find samples": eight starting points spread through the whole song, one in each eighth of it,
 * each at a random spot and then pulled onto the nearest clear hit (a sudden rise in loudness)
 * within a third of a second. `peaks` is the waveform data (0–1, `perSec` values per second).
 */
export function findSamplePositions(peaks: ArrayLike<number>, perSec: number, durationSec: number, chopSec: number, rand: () => number = Math.random): number[] {
  const usable = Math.max(0, durationSec - chopSec);
  const out: number[] = [];
  for (let i = 0; i < PAD_COUNT; i++) {
    const guess = ((i + rand()) / PAD_COUNT) * usable;
    const centre = Math.round(guess * perSec);
    const reach = Math.round(perSec / 3);
    let best = centre;
    let bestRise = -Infinity;
    for (let k = Math.max(4, centre - reach); k <= Math.min(peaks.length - 1, centre + reach); k++) {
      const before = (peaks[k - 1] + peaks[k - 2] + peaks[k - 3] + peaks[k - 4]) / 4;
      const rise = peaks[k] - before;
      if (rise > bestRise) {
        bestRise = rise;
        best = k;
      }
    }
    // Start a hair before the hit so its attack is kept.
    out.push(clamp((bestRise > 0.05 ? best - 1 : centre) / perSec, 0, usable));
  }
  return out;
}

/**
 * Fill the pads from those positions. Starred pads are keepers and stay exactly as they are; every
 * other pad becomes a new chop (default settings), one bar long at the song's tempo.
 */
export function padsFromPositions(positions: number[], track: { id: string; bpm: number | null; durationSec: number }, existing: (Pad | null)[] = []): (Pad | null)[] {
  return Array.from({ length: PAD_COUNT }, (_, index) => {
    const old = existing[index];
    if (old?.starred) return old;
    return capturePad(null, { index, trackId: track.id, pos: positions[index] ?? 0, trackBpm: track.bpm, durationSec: track.durationSec });
  });
}
