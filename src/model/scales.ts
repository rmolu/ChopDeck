// Scales for the piano roll's highlighting. PURE.
import type { Scale } from './schema';

export const KEY_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const SCALES: { id: Scale['type']; name: string; steps: number[] }[] = [
  { id: 'off', name: 'Off', steps: [] },
  { id: 'major', name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'maj-pent', name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  { id: 'min-pent', name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  { id: 'blues', name: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
  { id: 'dorian', name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'harm-minor', name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
];

/** 'in' = a note of the scale, 'tonic' = the scale's home note, 'out' = not in the scale, null = highlighting is off. */
export function scaleDegree(pitch: number, scale: Scale): 'tonic' | 'in' | 'out' | null {
  if (scale.type === 'off') return null;
  const rel = (((pitch - scale.root) % 12) + 12) % 12;
  if (rel === 0) return 'tonic';
  return SCALES.find((s) => s.id === scale.type)!.steps.includes(rel) ? 'in' : 'out';
}

/** A song key as shown in the top bar ("E♭m", "F♯") -> the matching major or minor scale. */
export function scaleFromKey(key: string | null): Scale | null {
  if (!key) return null;
  const minor = key.endsWith('m');
  const root = KEY_NAMES.indexOf(minor ? key.slice(0, -1) : key);
  return root < 0 ? null : { root, type: minor ? 'minor' : 'major' };
}
