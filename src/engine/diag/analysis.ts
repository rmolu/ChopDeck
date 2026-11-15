// PURE measurement helpers for the self-tests.

/** Sample positions where the signal first rises above `threshold` (with a quiet gap between hits). */
export function findOnsets(samples: Float32Array, threshold: number, refractory: number): number[] {
  const out: number[] = [];
  let last = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold && i - last > refractory) out.push(i);
    if (Math.abs(samples[i]) >= threshold) last = i;
  }
  return out;
}

/** Onsets in a full mix: a short burst of energy clearly louder than what came just before. */
export function findEnergyOnsets(samples: Float32Array, sampleRate: number): number[] {
  const hop = 16;
  const fastN = 64;
  const slowN = 1024;
  const refractory = Math.round(0.05 * sampleRate);
  const sq = new Float64Array(samples.length + 1);
  for (let i = 0; i < samples.length; i++) sq[i + 1] = sq[i] + samples[i] * samples[i];
  const rms = (from: number, to: number): number =>
    Math.sqrt((sq[Math.min(samples.length, to)] - sq[Math.max(0, from)]) / Math.max(1, to - from));
  const out: number[] = [];
  let last = -Infinity;
  for (let i = 0; i + fastN <= samples.length; i += hop) {
    if (i - last <= refractory) continue;
    const fast = rms(i, i + fastN);
    const slow = rms(i - slowN, i);
    if (fast > 0.02 && fast > slow * 3) {
      out.push(i);
      last = i;
    }
  }
  return out;
}

/** Loudness in dB for consecutive windows. */
export function loudnessCurve(samples: Float32Array, windowSize: number, offset: number): number[] {
  const out: number[] = [];
  for (let i = offset; i + windowSize <= samples.length; i += windowSize) {
    let sum = 0;
    for (let j = i; j < i + windowSize; j++) sum += samples[j] * samples[j];
    out.push(10 * Math.log10(sum / windowSize + 1e-12));
  }
  return out;
}

export function peak(samples: Float32Array, from: number, to: number): number {
  let p = 0;
  for (let i = Math.max(0, from); i < Math.min(samples.length, to); i++) p = Math.max(p, Math.abs(samples[i]));
  return p;
}

/** Pair each expected time with the nearest measured one. */
export function matchTimes(
  expected: number[],
  measured: number[],
  tolerance: number,
): { missing: number; extra: number; maxError: number } {
  const used = new Set<number>();
  let missing = 0;
  let maxError = 0;
  for (const e of expected) {
    let best = -1;
    let bestErr = Infinity;
    measured.forEach((m, i) => {
      const err = Math.abs(m - e);
      if (!used.has(i) && err < bestErr) {
        best = i;
        bestErr = err;
      }
    });
    if (best >= 0 && bestErr <= tolerance) {
      used.add(best);
      maxError = Math.max(maxError, bestErr);
    } else {
      missing++;
    }
  }
  return { missing, extra: measured.length - used.size, maxError };
}

export function mixToMono(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += data[i] / buffer.numberOfChannels;
  }
  return out;
}
