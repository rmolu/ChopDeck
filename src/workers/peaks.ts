// PURE: audio samples -> waveform peaks (loudest value in each small slice of time).
export const PEAKS_PER_SEC = 200;

export interface Peaks {
  /** 0–1, relative to the loudest moment of the song, so quiet songs still draw clearly. */
  values: Float32Array<ArrayBuffer>;
  perSec: number;
  /** The loudest raw sample value (0–1). */
  max: number;
}

export function computePeaks(samples: Float32Array, sampleRate: number, perSec = PEAKS_PER_SEC): Peaks {
  const count = Math.max(1, Math.ceil((samples.length / sampleRate) * perSec));
  const values = new Float32Array(count);
  let max = 0;
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * sampleRate) / perSec);
    const to = Math.min(samples.length, Math.floor(((i + 1) * sampleRate) / perSec));
    let peak = 0;
    for (let j = from; j < to; j++) {
      const a = samples[j] < 0 ? -samples[j] : samples[j];
      if (a > peak) peak = a;
    }
    values[i] = peak;
    if (peak > max) max = peak;
  }
  if (max > 0) for (let i = 0; i < count; i++) values[i] /= max;
  return { values, perSec, max };
}
