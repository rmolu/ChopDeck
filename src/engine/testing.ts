// Helpers for the automatic checks: a fake clock and a sink that only writes down what it is asked to play.
import type { EngineSnapshot, Note, SnapshotChannel, SnapshotPad, TimedEvent, VoiceHandle, VoiceSink } from './types';

export interface Recorded extends VoiceHandle {
  event: TimedEvent;
  start: number;
  end: number | null;
  cut: number | null;
  cancelledAt: number | null;
}

export function recordingSink(now: () => number): VoiceSink & { played: Recorded[] } {
  const played: Recorded[] = [];
  return {
    played,
    play(event, start, end, cut) {
      const r: Recorded = { done: false, event, start, end, cut, cancelledAt: null };
      played.push(r);
      return r;
    },
    cancel(handle) {
      (handle as Recorded).cancelledAt = now();
      handle.done = true;
    },
  };
}

export const note = (step: number, len = 1, pitch = 60, vel = 100): Note => ({ id: `n${step}`, step, len, pitch, vel });

export const channel = (notes: Note[], over: Partial<SnapshotChannel> = {}): SnapshotChannel => ({
  bufferId: 'x',
  vol: 0.8,
  mute: false,
  root: 60,
  play: 'oneshot',
  notes,
  ...over,
});

export const pad = (over: Partial<SnapshotPad> = {}): SnapshotPad => ({
  name: 'p',
  trackId: 't',
  audioId: 't',
  trackBpm: null,
  ready: true,
  start: 0,
  end: 1,
  pitch: 0,
  vol: 0.8,
  hp: 0,
  lp: 1,
  attack: 0,
  release: 0.3,
  mode: 'oneshot',
  reverse: false,
  sync: false,
  ...over,
});

export const project = (over: Partial<EngineSnapshot> = {}): EngineSnapshot => ({
  bpm: 120,
  swing: 0,
  loop: true,
  metronome: false,
  padOverlap: false,
  variation: 'A',
  perfBars: 4,
  quantize: 1,
  pads: [],
  channels: [],
  perfNotes: [],
  ...over,
});

/** A small beat with drums, a Hold 808, swing and a few performance notes. */
export const beat = (over: Partial<EngineSnapshot> = {}): EngineSnapshot =>
  project({
    swing: 40,
    pads: [pad(), pad({ mode: 'gate' })],
    channels: [
      channel([note(0), note(6), note(10)]),
      channel([note(4), note(12)]),
      channel([0, 2, 3, 4, 6, 7, 8, 10, 12, 14, 15].map((s) => note(s))),
      channel([note(0, 3), note(5, 2), note(10, 4, 58)], { play: 'hold' }),
    ],
    perfNotes: [
      { id: 'a', lane: 0, start: 0, len: 2, vel: 100 },
      { id: 'b', lane: 1, start: 7.5, len: 3, vel: 100 },
      { id: 'c', lane: 0, start: 33.25, len: 1, vel: 100 },
      { id: 'd', lane: 1, start: 62, len: 8, vel: 100 },
    ],
    ...over,
  });
