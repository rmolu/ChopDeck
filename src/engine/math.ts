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

// ---- Pad filters (PLAN.md §6.5) ----
export const FILTER_Q = 0.707; // fixed, no resonance

/** Knob position (0–1) to Hz. */
export const knobToHz = (v: number): number => 20 * Math.pow(1000, v);

/**
 * High-pass and low-pass frequencies for a pad. The filters are always in the chain, so "Off"
 * is just a frequency outside what can be heard. High-pass can never pass the low-pass.
 */
export function filterFreqs(hp: number, lp: number, sampleRate: number): { hpHz: number; lpHz: number } {
  const top = Math.min(20000, sampleRate * 0.45);
  const clampHz = (hz: number): number => Math.min(top, Math.max(20, hz));
  const lpHz = lp >= 0.99 ? sampleRate * 0.49 : clampHz(knobToHz(lp));
  const hpHz = hp <= 0.01 ? 10 : Math.min(clampHz(knobToHz(hp)), lpHz);
  return { hpHz, lpHz };
}

/**
 * When, and how fast, a pad voice fades out: whichever comes first of the note being let go
 * (gate/loop only; one-shots ignore key-up and note length) and another pad cutting it.
 */
export function padReleasePlan(
  mode: 'oneshot' | 'gate' | 'loop',
  endTime: number | null,
  cutTime: number | null,
  releaseSec: number,
  cutFadeSec: number,
): { at: number; fade: number } | null {
  let plan: { at: number; fade: number } | null = null;
  if (mode !== 'oneshot' && endTime !== null) plan = { at: endTime, fade: releaseSec };
  if (cutTime !== null && (plan === null || cutTime < plan.at)) plan = { at: cutTime, fade: cutFadeSec };
  return plan;
}

/**
 * When a drum voice starts fading and when it is silent (PLAN.md §6.5), or null to play the whole sample.
 * Hold: the note lasts exactly until `endTime`, then fades over `holdFade`. Any note is cut by the
 * next note on its channel with the short `cutFade`. A sample shorter than the note is never looped
 * or stretched: the rest of the note is silence.
 */
export function drumFadePlan(
  time: number,
  endTime: number | null,
  cutTime: number | null,
  holdFade: number,
  cutFade: number,
): { from: number; to: number } | null {
  let from: number;
  let to: number;
  if (endTime !== null) {
    from = endTime;
    to = endTime + holdFade;
    if (cutTime !== null) to = Math.min(to, cutTime + cutFade);
  } else if (cutTime !== null) {
    from = cutTime;
    to = cutTime + cutFade;
  } else {
    return null;
  }
  from = Math.max(from, time);
  return { from, to: Math.max(to, from + 0.001) };
}
