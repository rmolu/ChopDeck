// Shared wrapper around "source -> gain" so every voice stops and fades the same way.
import type { Voice } from '../types';

export function makeVoice(
  ctx: BaseAudioContext,
  src: AudioBufferSourceNode,
  gain: GainNode,
  startTime: number,
  /** The envelope level at time t, for browsers that cannot freeze a fade in progress (Firefox). */
  levelAt?: (t: number) => number,
): Voice {
  const finish = (): void => {
    if (voice.ended) return;
    voice.ended = true;
    src.onended = null;
    try {
      src.disconnect();
      gain.disconnect();
    } catch {
      /* already disconnected */
    }
    voice.onended?.();
  };

  const voice: Voice = {
    startTime,
    ended: false,
    onended: null,
    release(at: number, fadeSec: number): void {
      if (voice.ended) return;
      const t = Math.max(at, ctx.currentTime);
      if (startTime > t) {
        // Booked but not started: remove silently.
        try {
          src.stop();
        } catch {
          /* not started */
        }
        finish();
        return;
      }
      const g = gain.gain;
      if (typeof g.cancelAndHoldAtTime === 'function') {
        g.cancelAndHoldAtTime(t);
      } else {
        g.cancelScheduledValues(t);
        g.setValueAtTime(levelAt ? levelAt(t) : g.value, t);
      }
      g.linearRampToValueAtTime(0, t + fadeSec);
      src.stop(t + fadeSec);
    },
  };
  src.onended = finish;
  return voice;
}
