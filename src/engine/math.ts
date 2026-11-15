// PURE helpers. No Web Audio.

/** Length of one step (16th note) in seconds. */
export const stepDur = (bpm: number): number => 60 / bpm / 4;

/** Always-positive remainder. */
export const mod = (n: number, m: number): number => ((n % m) + m) % m;

/** Velocity curve for pads and drums (PLAN.md §6.5). */
export const velGain = (vel: number): number => Math.pow(vel / 127, 1.5);

/** Volume knob to gain: 0.8 = 0 dB. */
export const volGain = (vol: number): number => vol / 0.8;

/** Swing delay in steps for a drum note starting on `step` (odd steps only). */
export const swingOffset = (step: number, swing: number): number =>
  mod(step, 2) === 1 ? (swing / 100) * 0.5 : 0;

/** Semitones to playback-speed ratio. */
export const semitoneRatio = (semitones: number): number => Math.pow(2, semitones / 12);
