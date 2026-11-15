// PURE maths for the waveform views.

export const ZOOMS = [12, 24, 48] as const;
export type Zoom = (typeof ZOOMS)[number];

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The visible window: it "pages" so the playhead is always inside it. */
export function viewFor(pos: number, zoom: number, duration: number): { win: number; start: number } {
  const win = Math.min(zoom, duration);
  if (win <= 0) return { win: 0, start: 0 };
  return { win, start: clamp(Math.floor(pos / win) * win, 0, Math.max(0, duration - win)) };
}

/** Height (0–1) of each of `count` bars covering [start, start + win). */
export function barHeights(peaks: Float32Array, perSec: number, start: number, win: number, count: number): Float32Array {
  const out = new Float32Array(count);
  for (let j = 0; j < count; j++) {
    const from = Math.floor((start + (j / count) * win) * perSec);
    const to = Math.max(from + 1, Math.ceil((start + ((j + 1) / count) * win) * perSec));
    let peak = 0;
    for (let i = Math.max(0, from); i < Math.min(peaks.length, to); i++) if (peaks[i] > peak) peak = peaks[i];
    out[j] = peak;
  }
  return out;
}

/** Song time under a pointer at `x` pixels inside a view `width` pixels wide. */
export const timeAtX = (x: number, width: number, start: number, win: number, duration: number): number =>
  width <= 0 ? 0 : clamp(start + (x / width) * win, 0, duration);

export const formatClock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Eight ruler ticks across the view. */
export const rulerTicks = (start: number, win: number): { left: string; label: string }[] =>
  Array.from({ length: 8 }, (_, k) => ({ left: `${(k / 8) * 100}%`, label: formatClock(start + (k * win) / 8) }));
