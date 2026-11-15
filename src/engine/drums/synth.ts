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
