// Tempo estimate for an uploaded song. Often right, sometimes half/double or wrong: always editable.
import { analyze } from 'web-audio-beat-detector';

export async function detectBpm(buffer: AudioBuffer): Promise<number | null> {
  try {
    const bpm = await analyze(buffer);
    return Number.isFinite(bpm) && bpm > 0 ? bpm : null;
  } catch {
    return null; // e.g. silence, or too short to tell
  }
}
