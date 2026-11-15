// Grooves (rhythms) and kits (sounds). They are independent: picking one never changes the other.
// Lists hold only what exists; more arrive in Milestone 10.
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

export const GROOVES: Groove[] = [
  {
    id: 'trap',
    name: 'Trap',
    bpmRange: '130–150',
    rows: ['X......x..X.....', '........X.......', 'x.x.x.x.xxx.x.xX', '......o.......o.', 'X......x..X.....'],
  },
];

export const KITS: Kit[] = [
  {
    id: 'trap-essentials',
    name: 'Trap Essentials',
    sounds: [
      { soundId: 'trap.kick@1', sampleName: 'Kick Punchy' },
      { soundId: 'trap.snare@1', sampleName: 'Snare Crack' },
      { soundId: 'trap.hat@1', sampleName: 'Hat Tick' },
      { soundId: 'trap.perc@1', sampleName: 'Rim Shot' },
      { soundId: 'trap.808@1', sampleName: '808 Long' },
    ],
  },
];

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

/** Velocities for one channel -> notes at the channel's root. The 808 (channel 5) gets 2-step notes. */
export function grooveNotes(velocities: number[], pattern: PatternId, channelIndex: number, root: number): Note[] {
  const notes: Note[] = [];
  velocities.forEach((vel, step) => {
    if (vel > 0) notes.push({ id: `g${pattern}${channelIndex}-${step}`, step, len: channelIndex === 4 ? Math.min(2, 16 - step) : 1, pitch: root, vel });
  });
  // A long note never runs into the next one.
  return notes.map((n, i) => {
    const next = notes[i + 1];
    return next && n.step + n.len > next.step ? { ...n, len: next.step - n.step } : n;
  });
}
