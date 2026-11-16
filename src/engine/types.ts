// Plain-data shapes the engine works with (PLAN.md §6.3, §6.8, §7.1).
// The engine never imports from the UI or the store.

export type PatternId = 'A' | 'B' | 'C' | 'D';

export interface Note {
  id: string;
  step: number; // 0 to under 16; whole numbers, or thirds on triplet grids
  len: number;
  pitch: number; // 0–127
  vel: number; // 1–127
}

export interface PerfNote {
  id: string;
  lane: number; // 0–7
  start: number; // steps, fractional
  len: number;
  vel: number;
}

export interface Pad {
  name: string;
  trackId: string;
  start: number; // seconds
  end: number;
  pitch: number;
  vol: number;
  hp: number;
  lp: number;
  attack: number;
  release: number;
  mode: 'oneshot' | 'gate' | 'loop';
  reverse: boolean;
  sync: boolean;
}

export type SnapshotPad = Pad & { audioId: string; trackBpm: number | null; ready: boolean; /** Semitones applied to the whole song. */ trackPitch?: number };

export interface SnapshotChannel {
  bufferId: string;
  vol: number;
  mute: boolean;
  root: number;
  play: 'oneshot' | 'hold';
  /** Built-in instrument preset, or null for a sample channel. Instruments play chords: notes never cut each other. */
  instrument?: string | null;
  notes: Note[]; // the current variation's notes
}

export interface EngineSnapshot {
  bpm: number;
  swing: number; // 0–75
  loop: boolean;
  metronome: boolean;
  padOverlap: boolean;
  variation: PatternId;
  /** How many steps of the drum and instrument patterns play before they repeat (default 16: one bar). */
  patternSteps?: number;
  perfBars: 4 | 8;
  /** Recording grid in steps (2, 1, 0.5, or 4/3 and 2/3 for triplets), or null for quantize Off. */
  quantize: number | null;
  pads: (SnapshotPad | null)[];
  channels: SnapshotChannel[];
  perfNotes: PerfNote[];
}

export type TimedEvent =
  | {
      kind: 'drum';
      id: string;
      tStep: number;
      channel: number;
      noteId: string;
      pitch: number;
      vel: number;
      endStep: number | null; // Hold channels: when the note is released. One-shot: null
      cutStep: number | null; // when the next note on the same channel cuts it
    }
  | {
      kind: 'pad';
      id: string;
      tStep: number;
      pad: number;
      vel: number;
      endStep: number | null; // gate/loop: note end. one-shot: null
      cutStep: number | null; // overlap off: start of the next pad event
    }
  | { kind: 'click'; id: string; tStep: number; accent: boolean };

/** Something the clock (live) or the exporter (offline) hands events to. */
export interface VoiceHandle {
  done: boolean;
}

export interface VoiceSink {
  play(event: TimedEvent, startTime: number, endTime: number | null, cutTime: number | null): VoiceHandle;
  /** Not started yet: removed silently. Already sounding: short fade. */
  cancel(handle: VoiceHandle): void;
}

/** One sounding (or booked) sound. */
export interface Voice {
  startTime: number;
  ended: boolean;
  onended: (() => void) | null;
  /** Fade out starting at `at` over `fadeSec`. If the voice has not started by then, it is removed silently. */
  release(at: number, fadeSec: number): void;
}
