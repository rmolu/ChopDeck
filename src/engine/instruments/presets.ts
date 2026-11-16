// Built-in instruments. Each one is a small recipe: oscillators -> low-pass filter -> volume shape.
// They are synthesised (made from simple waves), not recordings, so they cost no download and no memory.
// Browsers cannot load VST plugins; the exported MIDI is how these parts reach a real VST in a DAW.

export interface InstrumentPreset {
  id: string;
  name: string;
  /** 'piano' is a custom wave with a piano-like mix of overtones. */
  oscs: { type: OscillatorType | 'piano'; octave: number; detune: number; gain: number }[];
  /** A second wave that bends the first one's pitch very fast: the classic electric-piano and bell sound. */
  fm?: { ratio: number; index: number; decay: number };
  /** Filter cutoff in Hz for MIDI note 60; higher notes open it further. */
  cutoff: number;
  /** How much brighter the note starts (1 = no change), and how fast that fades, in seconds. */
  filterEnv: number;
  filterDecay: number;
  q: number;
  /** Attack, decay, release in seconds; sustain as a fraction of full level. */
  amp: { a: number; d: number; s: number; r: number };
  level: number;
}

export const INSTRUMENTS: InstrumentPreset[] = [
  {
    id: 'piano',
    name: 'Piano',
    oscs: [
      { type: 'piano', octave: 0, detune: -3, gain: 0.6 },
      { type: 'piano', octave: 0, detune: 4, gain: 0.5 },
    ],
    cutoff: 2200,
    filterEnv: 3.5,
    filterDecay: 0.5,
    q: 0.6,
    amp: { a: 0.003, d: 2.6, s: 0, r: 0.22 },
    level: 0.34,
  },
  {
    id: 'epiano',
    name: 'Electric piano',
    oscs: [{ type: 'sine', octave: 0, detune: 0, gain: 1 }],
    fm: { ratio: 1, index: 1.4, decay: 0.35 },
    cutoff: 5000,
    filterEnv: 1,
    filterDecay: 0.2,
    q: 0.5,
    amp: { a: 0.004, d: 2.2, s: 0.08, r: 0.25 },
    level: 0.34,
  },
  {
    id: 'organ',
    name: 'Organ',
    oscs: [
      { type: 'sine', octave: -1, detune: 0, gain: 0.55 },
      { type: 'sine', octave: 0, detune: 0, gain: 0.6 },
      { type: 'sine', octave: 1, detune: 2, gain: 0.3 },
      { type: 'triangle', octave: 2, detune: 0, gain: 0.08 },
    ],
    cutoff: 6000,
    filterEnv: 1,
    filterDecay: 0.1,
    q: 0.5,
    amp: { a: 0.008, d: 0.1, s: 1, r: 0.06 },
    level: 0.3,
  },
  {
    id: 'pad',
    name: 'Warm pad',
    oscs: [
      { type: 'sawtooth', octave: 0, detune: -9, gain: 0.4 },
      { type: 'sawtooth', octave: 0, detune: 9, gain: 0.4 },
      { type: 'triangle', octave: -1, detune: 0, gain: 0.35 },
    ],
    cutoff: 1100,
    filterEnv: 1,
    filterDecay: 0.3,
    q: 0.8,
    amp: { a: 0.25, d: 0.6, s: 0.85, r: 0.55 },
    level: 0.44,
  },
  {
    id: 'pluck',
    name: 'Pluck',
    oscs: [
      { type: 'sawtooth', octave: 0, detune: -5, gain: 0.5 },
      { type: 'square', octave: 0, detune: 5, gain: 0.3 },
    ],
    cutoff: 700,
    filterEnv: 7,
    filterDecay: 0.16,
    q: 1.6,
    amp: { a: 0.003, d: 0.5, s: 0, r: 0.12 },
    level: 0.5,
  },
  {
    id: 'lead',
    name: 'Synth lead',
    oscs: [
      { type: 'sawtooth', octave: 0, detune: -7, gain: 0.45 },
      { type: 'sawtooth', octave: 0, detune: 7, gain: 0.45 },
      { type: 'square', octave: -1, detune: 0, gain: 0.2 },
    ],
    cutoff: 2600,
    filterEnv: 2,
    filterDecay: 0.25,
    q: 1.2,
    amp: { a: 0.006, d: 0.3, s: 0.75, r: 0.12 },
    level: 0.36,
  },
  {
    id: 'bass',
    name: 'Synth bass',
    oscs: [
      { type: 'square', octave: -1, detune: 0, gain: 0.5 },
      { type: 'sine', octave: -2, detune: 0, gain: 0.6 },
    ],
    cutoff: 500,
    filterEnv: 5,
    filterDecay: 0.14,
    q: 1.4,
    amp: { a: 0.004, d: 0.4, s: 0.7, r: 0.08 },
    level: 0.4,
  },
  {
    id: 'bell',
    name: 'Bell',
    oscs: [{ type: 'sine', octave: 0, detune: 0, gain: 1 }],
    fm: { ratio: 3.5, index: 2.2, decay: 0.9 },
    cutoff: 9000,
    filterEnv: 1,
    filterDecay: 0.2,
    q: 0.5,
    amp: { a: 0.002, d: 2.4, s: 0, r: 0.5 },
    level: 0.3,
  },
];

export const DEFAULT_INSTRUMENT = INSTRUMENTS[0];
export const getInstrument = (id: string | null | undefined): InstrumentPreset | undefined => INSTRUMENTS.find((p) => p.id === id);

/** MIDI note to Hz (note 69 = 440 Hz). */
export const noteHz = (pitch: number): number => 440 * Math.pow(2, (pitch - 69) / 12);

/**
 * PURE: the volume shape of a note, 0–1, at time `t`. The note starts at `t0`, is let go at `end`
 * and is silent `r` seconds later. Used both to book the shape and to cut a note cleanly mid-way.
 */
export function ampLevel(amp: InstrumentPreset['amp'], t0: number, end: number, t: number): number {
  const a = Math.max(0.002, amp.a);
  const held = (x: number): number => (x <= t0 ? 0 : x <= t0 + a ? (x - t0) / a : amp.s + (1 - amp.s) * Math.exp(-(x - t0 - a) / (amp.d / 3)));
  if (t <= end) return held(t);
  const r = Math.max(0.005, amp.r);
  return t >= end + r ? 0 : held(end) * (1 - (t - end) / r);
}
