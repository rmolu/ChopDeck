// PURE: change the length of audio without changing its pitch (PLAN.md M13).
// Method: overlap-add with a search for the best-matching join ("WSOLA"). Short slices of the
// original are laid down closer together or further apart, and each slice is nudged by a few
// milliseconds so that it lines up with the wave before it. No Web Audio, so it can run in a worker.

/** Speeds outside this range sound too rough; the caller falls back to the vinyl method. */
export const STRETCH_MIN = 0.5;
export const STRETCH_MAX = 2;
export const needsStretch = (speed: number): boolean => Math.abs(speed - 1) > 0.001 && speed >= STRETCH_MIN && speed <= STRETCH_MAX;

/**
 * `speed` > 1 plays faster (shorter result), < 1 slower. Every channel gets the same joins, so the
 * stereo picture is kept. Returns null if the audio is too short to work on.
 */
export function stretch(channels: Float32Array[], sampleRate: number, speed: number): Float32Array<ArrayBuffer>[] | null {
  const inLen = channels[0]?.length ?? 0;
  const half = Math.round(0.022 * sampleRate);
  const size = half * 2; // slice length, about 44 ms
  const search = Math.round(0.011 * sampleRate);
  if (inLen < size * 2) return null;
  const outLen = Math.max(1, Math.round(inLen / speed));

  const mono = new Float32Array(inLen);
  for (const ch of channels) for (let i = 0; i < inLen; i++) mono[i] += ch[i] / channels.length;
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size);

  const out = channels.map(() => new Float32Array(outLen + size));
  const weight = new Float32Array(outLen + size);
  const maxPos = inLen - size;
  let prev = 0;
  for (let k = 0; k * half < outLen; k++) {
    let pos = Math.min(maxPos, Math.round(k * half * speed));
    if (k > 0) {
      // The slice that would follow the previous one naturally. Find the candidate most like it.
      const natural = Math.min(maxPos, prev + half);
      let best = -Infinity;
      let bestPos = pos;
      const lo = Math.max(0, pos - search);
      const hi = Math.min(maxPos, pos + search);
      for (let cand = lo; cand <= hi; cand += 2) {
        let dot = 0;
        let energy = 1e-9;
        for (let i = 0; i < half; i += 3) {
          const a = mono[cand + i];
          dot += a * mono[natural + i];
          energy += a * a;
        }
        const score = dot / Math.sqrt(energy);
        if (score > best) {
          best = score;
          bestPos = cand;
        }
      }
      pos = bestPos;
    }
    const at = k * half;
    for (let c = 0; c < channels.length; c++) {
      const src = channels[c];
      const dst = out[c];
      for (let i = 0; i < size; i++) dst[at + i] += src[pos + i] * win[i];
    }
    for (let i = 0; i < size; i++) weight[at + i] += win[i];
    prev = pos;
  }
  return out.map((dst) => {
    const trimmed = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) trimmed[i] = weight[i] > 1e-3 ? dst[i] / weight[i] : 0;
    return trimmed;
  });
}
