// PURE: recipe -> Float32Array at 48 kHz. Plain arithmetic, no Web Audio nodes, and noise from a
// seeded generator, so the same sound ID gives the same samples every time.
// A shipped recipe is never changed; a new version gets a new ID (…@2) so old projects sound the same.
import { EXPORT_RATE } from '../constants';

const SR = EXPORT_RATE;
const TAU = Math.PI * 2;

/** Small seeded random-number generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function make(seconds: number, fn: (t: number, i: number) => number): Float32Array {
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / SR, i);
  // 5 ms fade so no sound ends on a click.
  const fade = Math.min(n, Math.round(0.005 * SR));
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return out;
}

function kick(): Float32Array {
  let phase = 0;
  return make(0.5, (t) => {
    const freq = 45 + 115 * Math.exp(-t / 0.03);
    phase += (TAU * freq) / SR;
    return Math.sin(phase) * Math.exp(-t / 0.14) * 0.95;
  });
}

function snare(): Float32Array {
  const noise = rng(0x5eed0001);
  let phase = 0;
  let prev = 0;
  return make(0.3, (t) => {
    phase += (TAU * (180 + 60 * Math.exp(-t / 0.02))) / SR;
    const tone = Math.sin(phase) * Math.exp(-t / 0.06) * 0.5;
    const x = noise();
    const hp = x - prev; // crude high-pass: keeps the bright part of the noise
    prev = x;
    return tone + hp * Math.exp(-t / 0.07) * 0.22;
  });
}

function hat(): Float32Array {
  const noise = rng(0x5eed0002);
  let p1 = 0;
  let p2 = 0;
  return make(0.12, (t) => {
    const x = noise();
    const a = x - p1;
    p1 = x;
    const b = a - p2;
    p2 = a;
    return b * Math.exp(-t / 0.025) * 0.16;
  });
}

/** Rim shot: a short woody knock with a little click on the front. */
function rim(): Float32Array {
  const noise = rng(0x5eed0003);
  return make(0.09, (t) => {
    const body = Math.sin(TAU * 820 * t) * 0.55 + Math.sin(TAU * 1730 * t) * 0.3;
    return body * Math.exp(-t / 0.012) + noise() * Math.exp(-t / 0.0015) * 0.25;
  });
}

/** 808 tuned to C (65.406 Hz), so piano-roll note names are true pitches. */
function bass808(): Float32Array {
  let phase = 0;
  const drive = 1.6;
  const norm = Math.tanh(drive);
  return make(1.8, (t) => {
    const freq = 65.406 * (1 + 0.6 * Math.exp(-t / 0.012));
    phase += (TAU * freq) / SR;
    return (Math.tanh(Math.sin(phase) * drive) / norm) * Math.exp(-t / 0.9) * 0.9;
  });
}

// ---------- kits added in Milestone 10 (Lagos Bounce, Jerk Kit, Dusty 90s, Warehouse) ----------
const C2 = 65.406; // every bass sound is tuned to C, so piano-roll note names are true pitches

/** Simple resonant filter (state-variable). Returns low, band and high outputs for each input sample. */
function filter(freq: number, damp: number): (x: number) => { low: number; band: number; high: number } {
  const f = 2 * Math.sin((Math.PI * freq) / SR);
  let low = 0;
  let band = 0;
  return (x) => {
    low += f * band;
    const high = x - low - damp * band;
    band += f * high;
    return { low, band, high };
  };
}

/** A sine that drops from `from` Hz to `to` Hz: the body of every kick and bass sound here. */
function drop(opts: { seconds: number; from: number; to: number; glide: number; decay: number; amp: number; drive?: number }): Float32Array {
  let phase = 0;
  const drive = opts.drive ?? 0;
  const norm = drive ? Math.tanh(drive) : 1;
  return make(opts.seconds, (t) => {
    phase += (TAU * (opts.to + (opts.from - opts.to) * Math.exp(-t / opts.glide))) / SR;
    const x = Math.sin(phase);
    return (drive ? Math.tanh(x * drive) / norm : x) * Math.exp(-t / opts.decay) * opts.amp;
  });
}

/** Bright noise (everything below roughly 5 kHz removed) with an optional soft start. */
function hiss(opts: { seed: number; seconds: number; decay: number; amp: number; attack?: number; dark?: number }): Float32Array {
  const noise = rng(opts.seed);
  let p1 = 0;
  let p2 = 0;
  let lp = 0;
  return make(opts.seconds, (t) => {
    const x = noise();
    const a = x - p1;
    p1 = x;
    const b = a - p2;
    p2 = a;
    lp += (b - lp) * (opts.dark ?? 1);
    const fadeIn = opts.attack ? Math.min(1, t / opts.attack) : 1;
    return lp * fadeIn * Math.exp(-t / opts.decay) * opts.amp;
  });
}

/** Hand clap: a few quick bursts of mid-range noise, then a tail. */
function clap(opts: { seed: number; seconds: number; tail: number; amp: number; centre: number }): Float32Array {
  const noise = rng(opts.seed);
  const band = filter(opts.centre, 0.6);
  const bursts = [0, 0.011, 0.023];
  return make(opts.seconds, (t) => {
    let env = 0;
    for (const b of bursts) if (t >= b) env = Math.max(env, Math.exp(-(t - b) / 0.004));
    if (t >= 0.03) env = Math.max(env, 0.75 * Math.exp(-(t - 0.03) / opts.tail));
    return band(noise()).band * env * opts.amp;
  });
}

/** Two sines with a fast decay: rim clicks, wood blocks, congas. */
function knock(opts: { seed: number; seconds: number; f1: number; f2: number; decay: number; amp: number; click: number; bend?: number }): Float32Array {
  const noise = rng(opts.seed);
  let p1 = 0;
  let p2 = 0;
  return make(opts.seconds, (t) => {
    const bend = 1 + (opts.bend ?? 0) * Math.exp(-t / 0.01);
    p1 += (TAU * opts.f1 * bend) / SR;
    p2 += (TAU * opts.f2 * bend) / SR;
    return (Math.sin(p1) * 0.6 + Math.sin(p2) * 0.3) * Math.exp(-t / opts.decay) * opts.amp + noise() * Math.exp(-t / 0.0015) * opts.click;
  });
}

/** Lower the resolution a little, for the dusty 12-bit-sampler character. */
const crush = (data: Float32Array, levels: number): Float32Array => data.map((x) => Math.round(x * levels) / levels);

function snareBody(seed: number, tone: number, toneDecay: number, noiseDecay: number, centre: number): Float32Array {
  const noise = rng(seed);
  const band = filter(centre, 0.9);
  let phase = 0;
  return make(0.32, (t) => {
    phase += (TAU * (tone + 50 * Math.exp(-t / 0.015))) / SR;
    return Math.sin(phase) * Math.exp(-t / toneDecay) * 0.5 + band(noise()).band * Math.exp(-t / noiseDecay) * 0.45;
  });
}

function tambourine(): Float32Array {
  const noise = rng(0x5eed0304);
  let p1 = 0;
  let p2 = 0;
  return make(0.2, (t) => {
    const x = noise();
    const a = x - p1;
    p1 = x;
    const b = a - p2;
    p2 = a;
    const jingle = Math.sin(TAU * 6100 * t) + Math.sin(TAU * 7350 * t) + Math.sin(TAU * 8900 * t);
    const shake = 0.6 + 0.4 * Math.sin(TAU * 38 * t);
    return (b * 0.12 + jingle * 0.07) * shake * Math.exp(-t / 0.06);
  });
}

function snap(): Float32Array {
  const noise = rng(0x5eed0204);
  const band = filter(2600, 0.5);
  return make(0.1, (t) => {
    const env = t < 0.004 ? 0.35 * Math.exp(-t / 0.001) : Math.exp(-(t - 0.004) / 0.018);
    return band(noise()).band * env * 0.8;
  });
}

function pluck(): Float32Array {
  let phase = 0;
  const lp = filter(900, 1.2);
  return make(0.7, (t) => {
    phase += (TAU * C2 * 2) / SR; // one octave up from the 808s: a bass-guitar range pluck
    const bright = Math.exp(-t / 0.05);
    const x = Math.sin(phase) + bright * (0.5 * Math.sin(2 * phase) + 0.33 * Math.sin(3 * phase) + 0.2 * Math.sin(4 * phase));
    return lp(x).low * Math.exp(-t / 0.22) * 0.6;
  });
}

/** 5 ms burst that starts at full level on its very first sample. Used by the timing self-tests. */
function tick(): Float32Array {
  const n = Math.round(0.005 * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.cos((TAU * 2000 * i) / SR) * (1 - i / n) * 0.9;
  return out;
}

const beep = (freq: number) => (): Float32Array =>
  make(0.03, (t) => Math.sin(TAU * freq * t) * Math.exp(-t / 0.008) * 0.8);

const RECIPES: Record<string, () => Float32Array> = {
  'trap.kick@1': kick,
  'trap.snare@1': snare,
  'trap.hat@1': hat,
  'trap.perc@1': rim,
  'trap.808@1': bass808,
  // Lagos Bounce
  'afro.kick@1': () => drop({ seconds: 0.45, from: 115, to: 55, glide: 0.05, decay: 0.2, amp: 0.9 }),
  'afro.snare@1': () => knock({ seed: 0x5eed0102, seconds: 0.07, f1: 1120, f2: 2350, decay: 0.008, amp: 0.9, click: 0.3 }),
  'afro.hat@1': () => hiss({ seed: 0x5eed0103, seconds: 0.16, decay: 0.04, amp: 0.14, attack: 0.006 }),
  'afro.perc@1': () => knock({ seed: 0x5eed0104, seconds: 0.3, f1: 330, f2: 662, decay: 0.09, amp: 0.85, click: 0.12, bend: 0.15 }),
  'afro.808@1': () => drop({ seconds: 0.8, from: C2 * 1.5, to: C2, glide: 0.012, decay: 0.35, amp: 0.9, drive: 1.3 }),
  // Jerk Kit
  'jerk.kick@1': () => drop({ seconds: 0.4, from: 230, to: 50, glide: 0.02, decay: 0.12, amp: 0.95, drive: 2.2 }),
  'jerk.snare@1': () => clap({ seed: 0x5eed0202, seconds: 0.3, tail: 0.08, amp: 2, centre: 1300 }),
  'jerk.hat@1': () => hiss({ seed: 0x5eed0203, seconds: 0.06, decay: 0.012, amp: 0.17 }),
  'jerk.perc@1': snap,
  'jerk.808@1': () => drop({ seconds: 2, from: C2 * 2, to: C2, glide: 0.08, decay: 1.1, amp: 0.9, drive: 1.8 }),
  // Dusty 90s
  'boom.kick@1': () => crush(drop({ seconds: 0.45, from: 130, to: 60, glide: 0.04, decay: 0.18, amp: 0.9, drive: 1.2 }), 48),
  'boom.snare@1': () => crush(snareBody(0x5eed0302, 200, 0.08, 0.12, 1800), 48),
  'boom.hat@1': () => hiss({ seed: 0x5eed0303, seconds: 0.14, decay: 0.035, amp: 0.3, dark: 0.45 }),
  'boom.perc@1': tambourine,
  'boom.808@1': () => drop({ seconds: 1.4, from: C2, to: C2, glide: 0.01, decay: 0.6, amp: 0.85 }),
  // Warehouse
  'house.kick@1': () => drop({ seconds: 0.5, from: 250, to: 48, glide: 0.015, decay: 0.22, amp: 0.95, drive: 1.4 }),
  'house.snare@1': () => clap({ seed: 0x5eed0402, seconds: 0.5, tail: 0.18, amp: 1.8, centre: 1100 }),
  'house.hat@1': () => hiss({ seed: 0x5eed0403, seconds: 0.5, decay: 0.18, amp: 0.13 }),
  'house.perc@1': () => knock({ seed: 0x5eed0404, seconds: 0.12, f1: 540, f2: 1220, decay: 0.03, amp: 0.85, click: 0.15 }),
  'house.808@1': pluck,
  // Channels 6 and 7 (+ Add channel)
  'extra.clap@1': () => clap({ seed: 0x5eed0501, seconds: 0.22, tail: 0.06, amp: 1.5, centre: 1500 }),
  'extra.openhat@1': () => hiss({ seed: 0x5eed0502, seconds: 0.6, decay: 0.25, amp: 0.13 }),
  'test.tick@1': tick,
  'click.hi@1': beep(1500),
  'click.lo@1': beep(1000),
};

export const SYNTH_RATE = SR;
export const soundIds = (): string[] => Object.keys(RECIPES);
export const isGeneratedSound = (id: string): boolean => id in RECIPES;

export function generateSound(id: string): Float32Array {
  const recipe = RECIPES[id];
  if (!recipe) throw new Error(`Unknown sound: ${id}`);
  return recipe();
}

/** Fingerprint of the exact sample bytes (FNV-1a), used to prove sounds never change. */
export function checksum(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
