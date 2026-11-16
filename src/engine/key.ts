// PURE: estimate the musical key of a song (PLAN.md M13). It is an estimate: the owner can always
// correct it. Method: measure how much of each of the 12 notes is in the audio, then compare that
// with the usual note balance of every major and minor key (Krumhansl profiles).

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** In-place FFT of a power-of-two length. */
function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

function correlation(a: number[], b: number[]): number {
  const ma = a.reduce((x, y) => x + y, 0) / 12;
  const mb = b.reduce((x, y) => x + y, 0) / 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db + 1e-12);
}

/** How much of each note (C, C♯ … B) is in the audio. Uses up to 90 seconds from the middle. */
export function chroma(samples: Float32Array, sampleRate: number): number[] {
  const factor = Math.max(1, Math.round(sampleRate / 11025));
  const rate = sampleRate / factor;
  const wanted = Math.min(samples.length, Math.floor(90 * sampleRate));
  const from = Math.floor((samples.length - wanted) / 2);
  const n = Math.floor(wanted / factor);
  const low = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < factor; k++) sum += samples[from + i * factor + k];
    low[i] = sum / factor;
  }
  const size = 4096;
  const out = new Array<number>(12).fill(0);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  // Which note each frequency bin belongs to (65 Hz to 2 kHz: where the harmony lives).
  const binNote = new Int8Array(size / 2).fill(-1);
  for (let b = 1; b < size / 2; b++) {
    const hz = (b * rate) / size;
    if (hz >= 65 && hz <= 2000) binNote[b] = ((Math.round(12 * Math.log2(hz / 440)) + 69) % 12 + 12) % 12;
  }
  for (let start = 0; start + size <= n; start += size / 2) {
    for (let i = 0; i < size; i++) {
      re[i] = low[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
      im[i] = 0;
    }
    fft(re, im);
    for (let b = 1; b < size / 2; b++) if (binNote[b] >= 0) out[binNote[b]] += Math.sqrt(re[b] * re[b] + im[b] * im[b]);
  }
  return out;
}

/** The most likely key ("A", "F♯m", …), or null if the audio is too short or too quiet to tell. */
export function detectKey(samples: Float32Array, sampleRate: number): string | null {
  if (samples.length < sampleRate * 2) return null;
  const c = chroma(samples, sampleRate);
  if (c.reduce((a, b) => a + b, 0) < 1e-3) return null;
  let best = -Infinity;
  let name: string | null = null;
  for (let root = 0; root < 12; root++) {
    const rotated = c.map((_, i) => c[(i + root) % 12]);
    const major = correlation(rotated, MAJOR);
    const minor = correlation(rotated, MINOR);
    if (major > best) {
      best = major;
      name = NAMES[root];
    }
    if (minor > best) {
      best = minor;
      name = `${NAMES[root]}m`;
    }
  }
  return name;
}
