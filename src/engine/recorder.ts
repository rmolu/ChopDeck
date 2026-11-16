// Recording rules (PLAN.md §6.7). PURE: no Web Audio. Times are audio-clock seconds handed in by
// the engine; positions are steps (16th notes) from the start of the take.
import type { PerfNote } from './types';

export const RECORD_VELOCITY = 100;
/** Quantize Off: how early a press may be and still count as the downbeat, and the shortest note. */
const FREE_EARLY_STEPS = 0.25;
const FREE_MIN_LEN = 0.25;

/**
 * Where a note starts. `raw` is the unquantized position of the key press; `q` is the grid in steps
 * (2, 1 or 0.5; 4/3 or 2/3 for triplets) or null for quantize Off. Returns null if the press is outside the take.
 */
export function takeStart(raw: number, total: number, q: number | null): number | null {
  const early = q ? q / 2 : FREE_EARLY_STEPS;
  if (raw < -early || raw >= total) return null;
  // A press just before the take starts is the downbeat.
  if (raw < 0) return 0;
  const start = q ? Math.round(raw / q) * q : Math.round(raw * 1000) / 1000;
  // Rounding up to the very end of the loop means the note was aimed at the downbeat.
  return start >= total - 1e-6 ? 0 : start;
}

/** How long a note is, given where the key was pressed (unquantized) and released. A note never crosses the end of the take. */
export function takeLength(rawStart: number, releaseStep: number, start: number, total: number, q: number | null): number {
  const held = releaseStep - rawStart;
  const len = q ? Math.max(q, Math.round(held / q) * q) : Math.max(FREE_MIN_LEN, held);
  return Math.min(len, total - start);
}

/** Add new notes to existing ones. A new note on the same pad at the same start replaces the old one. */
export function mergeNotes(existing: PerfNote[], added: PerfNote[]): PerfNote[] {
  if (added.length === 0) return existing;
  const key = (n: PerfNote): string => `${n.lane}@${n.start}`;
  const latest = new Map<string, PerfNote>();
  for (const n of added) latest.set(key(n), n);
  return [...existing.filter((n) => !latest.has(key(n))), ...latest.values()];
}

/** The "Quantize" button: the same start, wrap, length and duplicate rules, applied to every note. */
export function quantizeNotes(notes: PerfNote[], q: number, total: number): PerfNote[] {
  const moved = notes.map((n) => {
    if (n.start >= total) return n; // hidden beyond the current length: left alone
    const start = takeStart(n.start, total, q) ?? n.start;
    const len = Math.min(Math.max(q, Math.round(n.len / q) * q), total - start);
    return start === n.start && len === n.len ? n : { ...n, start, len };
  });
  if (moved.every((n, i) => n === notes[i])) return notes;
  return mergeNotes([], moved);
}

interface OpenNote {
  id: string;
  lane: number;
  raw: number;
  start: number;
  /** null while the key is still held. */
  len: number | null;
}

export interface TakeSetup {
  /** Audio time of the take's first step. */
  startTime: number;
  stepDur: number;
  /** Take length in steps. */
  total: number;
  q: number | null;
  /** Room left before the performance-note limit. */
  maxNotes: number;
}

/** One take: pairs every key-up with its own key-down by trigger ID and turns them into notes. */
export class Take {
  private notes = new Map<number, OpenNote>();
  /** True once a press was refused because the performance is full. */
  full = false;

  constructor(
    private setup: TakeSetup,
    private idPrefix: string = `r${Date.now().toString(36)}`,
  ) {}

  private stepAt(time: number): number {
    return (time - this.setup.startTime) / this.setup.stepDur;
  }

  /** Where `time` falls in the take, in steps: snapped to the grid like a pad press, or exact. Null if outside the take. */
  positionAt(time: number, quantized = true): number | null {
    const raw = this.stepAt(time);
    if (quantized) return takeStart(raw, this.setup.total, this.setup.q);
    return raw < 0 || raw > this.setup.total ? null : raw;
  }

  /** A pad was pressed at `time`. Returns the note's start, or null if it is not part of the take. */
  noteOn(triggerId: number, lane: number, time: number): number | null {
    const raw = this.stepAt(time);
    const start = takeStart(raw, this.setup.total, this.setup.q);
    if (start === null) return null;
    if (this.notes.size >= this.setup.maxNotes) {
      this.full = true;
      return null;
    }
    this.notes.set(triggerId, { id: `${this.idPrefix}-${triggerId}`, lane, raw, start, len: null });
    return start;
  }

  /** The key of this trigger was let go. An "off" with no matching "on" is ignored (null). */
  noteOff(triggerId: number, time: number): number | null {
    const n = this.notes.get(triggerId);
    if (!n || n.len !== null) return null;
    const release = Math.min(this.stepAt(time), this.setup.total);
    n.len = takeLength(n.raw, release, n.start, this.setup.total, this.setup.q);
    return n.len;
  }

  /** Close every note that is still held (focus lost, or the take ended) at `time`. */
  closeAll(time: number): void {
    for (const id of this.notes.keys()) this.noteOff(id, time);
  }

  /** The notes so far. Notes still held are shown running to the end of the take. */
  current(): PerfNote[] {
    const list = [...this.notes.values()].map((n) => ({
      id: n.id,
      lane: n.lane,
      start: n.start,
      len: n.len ?? Math.max(this.setup.q ?? FREE_MIN_LEN, this.setup.total - n.start),
      vel: RECORD_VELOCITY,
    }));
    return mergeNotes([], list);
  }

  get count(): number {
    return this.notes.size;
  }
}
