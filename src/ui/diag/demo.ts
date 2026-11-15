// The fixed beat used by the Milestone 0 test page. Plain data only.
import type { EngineSnapshot, Note, SnapshotPad } from '../../engine';

const note = (step: number, len = 1, pitch = 60, vel = 100): Note => ({ id: `n${step}`, step, len, pitch, vel });

export const DEMO_SOUNDS = ['trap.kick@1', 'trap.snare@1', 'trap.hat@1', 'trap.808@1', 'click.hi@1', 'click.lo@1'];

export const SONG_ID = 'song-1';

/** Pad A = the first two seconds of the loaded song. */
export const firstTwoSeconds = (durationSec: number): SnapshotPad => ({
  name: 'Chop A',
  trackId: SONG_ID,
  audioId: SONG_ID,
  trackBpm: null,
  ready: true,
  start: 0,
  end: Math.min(2, durationSec),
  pitch: 0,
  vol: 0.8,
  hp: 0,
  lp: 1,
  attack: 0,
  release: 0.3,
  mode: 'oneshot',
  reverse: false,
  sync: false,
});

export const demoProject = (pad: SnapshotPad | null): EngineSnapshot => ({
  bpm: 140,
  swing: 0,
  loop: true,
  metronome: false,
  padOverlap: false,
  variation: 'A',
  perfBars: 4,
  quantize: 1,
  pads: [pad],
  channels: [
    { bufferId: 'trap.kick@1', vol: 0.56, mute: false, root: 60, play: 'oneshot', notes: [note(0), note(6), note(10)] },
    { bufferId: 'trap.snare@1', vol: 0.6, mute: false, root: 60, play: 'oneshot', notes: [note(4), note(12)] },
    {
      bufferId: 'trap.hat@1',
      vol: 0.5,
      mute: false,
      root: 60,
      play: 'oneshot',
      notes: [0, 2, 4, 6, 8, 10, 12, 14, 15].map((s) => note(s, 1, 60, s % 4 === 0 ? 110 : 80)),
    },
    {
      bufferId: 'trap.808@1',
      vol: 0.5,
      mute: false,
      root: 60,
      play: 'hold',
      notes: [note(0, 3), note(6, 2), note(10, 4, 58)],
    },
  ],
  perfNotes: [],
});
