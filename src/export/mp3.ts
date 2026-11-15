// MP3 encoding for the beat preview, using the lamejs library (LGPL-3.0, see CREDITS.md).
// Loaded only when an MP3 is actually exported.
const BLOCK = 1152;

const toInt16 = (data: Float32Array): Int16Array => {
  const out = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, data[i])) * 32767);
  return out;
};

/**
 * Stereo (or mono) float audio -> MP3 bytes. `pause` is called between pieces so the screen stays
 * responsive, and may return false to stop early (export cancelled): the result is then null.
 */
export async function encodeMp3(channels: Float32Array[], sampleRate: number, kbps: number, pause: () => Promise<boolean> = async () => true): Promise<Uint8Array | null> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const stereo = channels.length > 1;
  const encoder = new Mp3Encoder(stereo ? 2 : 1, sampleRate, kbps);
  const left = toInt16(channels[0]);
  const right = stereo ? toInt16(channels[1]) : undefined;
  const parts: Uint8Array[] = [];
  for (let i = 0; i < left.length; i += BLOCK) {
    const piece = stereo ? encoder.encodeBuffer(left.subarray(i, i + BLOCK), right!.subarray(i, i + BLOCK)) : encoder.encodeBuffer(left.subarray(i, i + BLOCK));
    if (piece.length) parts.push(new Uint8Array(piece));
    if (i % (BLOCK * 200) === 0 && !(await pause())) return null;
  }
  const end = encoder.flush();
  if (end.length) parts.push(new Uint8Array(end));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
