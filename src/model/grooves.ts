// Grooves (rhythms) and kits (sounds). They are independent: picking one never changes the other.
import type { Note, PatternId } from './schema';

export interface Groove {
  id: string;
  name: string;
  bpmRange: string;
  /** One 16-character row per channel 1–5. X = 127, x = 96, o = 64, . = off. */
  rows: string[];
}

export interface Kit {
  id: string;
  name: string;
  /** Sounds for channels 1–5, in order. */
  sounds: { soundId: string; sampleName: string }[];
}

/** Patterns from the prototype. Row order: Kick, Snare, Hi-hat, Perc, 808. */
export const GROOVES: Groove[] = [
  { id: 'trap', name: 'Trap', bpmRange: '130–150', rows: ['X......x..X.....', '........X.......', 'x.x.x.x.xxx.x.xX', '......o.......o.', 'X......x..X.....'] },
  { id: 'afro', name: 'Afrobeats', bpmRange: '100–115', rows: ['X.....x.X.....x.', '...x..x....x..x.', 'x.xxx.xxx.xxx.xx', '..o..o....o..o..', 'X.....x.........'] },
  { id: 'jerk', name: 'Jerk', bpmRange: '140–160', rows: ['X..x...xX..x....', '....X.......X...', 'x.x.x.x.x.x.x.x.', '..x...x...x...xx', 'X..x....X..x....'] },
  { id: 'boom', name: 'Boom Bap', bpmRange: '85–95', rows: ['X.......x.X.....', '....X.......X...', 'x.x.x.x.x.x.x.x.', '........o.....o.', 'X.........X.....'] },
  { id: 'house', name: 'House', bpmRange: '120–128', rows: ['X...X...X...X...', '....X.......X...', '..x...x...x...x.', 'x.xx.x.xx.x.x.xx', 'X......x........'] },
];

const kit = (id: string, name: string, prefix: string, names: string[]): Kit => ({
  id,
  name,
  sounds: ['kick', 'snare', 'hat', 'perc', '808'].map((part, i) => ({ soundId: `${prefix}.${part}@1`, sampleName: names[i] })),
});

/** Every sound is generated inside the app (engine/drums/synth.ts). */
export const KITS: Kit[] = [
  kit('trap-essentials', 'Trap Essentials', 'trap', ['Kick Punchy', 'Snare Crack', 'Hat Tick', 'Rim Shot', '808 Long']),
  kit('lagos-bounce', 'Lagos Bounce', 'afro', ['Kick Round', 'Rim Click', 'Shaker Hat', 'Conga Hi', '808 Short']),
  kit('jerk-kit', 'Jerk Kit', 'jerk', ['Kick Hard', 'Clap Stack', 'Hat Tight', 'Snap Perc', '808 Slide']),
  kit('dusty-90s', 'Dusty 90s', 'boom', ['Kick SP Dust', 'Snare Crate', 'Hat Swung', 'Tamb Vinyl', 'Sub Sine']),
  kit('warehouse', 'Warehouse', 'house', ['Kick 909ish', 'Clap Room', 'Hat Open', 'Perc Wood', 'Bass Pluck']),
];

/** "+ Add channel" adds these, in order (keys N and M). */
export const EXTRA_CHANNELS = [
  { id: 'ch-clap', name: 'Clap', soundId: 'extra.clap@1', sampleName: 'Clap Tight' },
  { id: 'ch-openhat', name: 'Open hat', soundId: 'extra.openhat@1', sampleName: 'Open Hat' },
];
export const MAX_CHANNELS = 5 + EXTRA_CHANNELS.length;

const VELOCITY: Record<string, number> = { X: 127, x: 96, o: 64 };

/** One row of text -> 16 velocities (0 = off). */
export const parseRow = (row: string): number[] => row.split('').map((c) => VELOCITY[c] ?? 0);

/** The prototype's `variations()`, ported exactly: patterns B, C and D are variations of A. */
export function grooveVelocities(rows: string[]): Record<PatternId, number[][]> {
  const A = rows.map(parseRow);
  const B = A.map((r, ci) => r.map((v, i) => (ci === 2 && i >= 12 ? v || 72 : v)));
  const C = A.map((r, ci) => r.map((v, i) => (ci === 0 && i % 8 !== 0 && i !== 10 ? 0 : ci === 3 && i % 4 === 2 ? 72 : v)));
  const D = A.map((r, ci) => r.map((v, i) => (ci === 1 && i >= 12 ? [96, 64, 110, 127][i - 12] : v)));
  return { A, B, C, D };
}

/** Velocities for one bar of one channel -> notes at the channel's root, written into `bars` bars. The 808 (row 4) gets 2-step notes. */
export function grooveNotes(velocities: number[], pattern: PatternId, row: number, root: number, bars = 1): Note[] {
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    velocities.forEach((vel, i) => {
      const step = bar * 16 + i;
      if (vel > 0) notes.push({ id: bar === 0 ? `g${pattern}${row}-${i}` : `g${pattern}${row}-${i}b${bar}`, step, len: row === 4 ? 2 : 1, pitch: root, vel });
    });
  }
  // A long note never runs into the next one, or past the middle or the end of the pattern.
  return notes.map((n, i) => {
    const next = notes[i + 1];
    const limit = Math.min(next ? next.step : Infinity, n.step < 32 ? Math.min(32, bars * 16) : bars * 16);
    return n.step + n.len > limit ? { ...n, len: limit - n.step } : n;
  });
}
