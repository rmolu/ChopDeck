// Drum voice (PLAN.md §6.5). Used by live playback AND offline export.
import { CUT_FADE, HOLD_FADE } from '../constants';
import type { Voice } from '../types';
import { makeVoice } from './voice';

export interface DrumVoiceParams {
  time: number;
  rate: number;
  gain: number;
  /** Hold: the note lasts exactly until endTime, then a 30 ms fade. One-shot: null (whole sample). */
  endTime: number | null;
  /** The next note on the same channel cuts this one with a 5 ms fade. */
  cutTime: number | null;
}

export function startDrumVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  p: DrumVoiceParams,
): Voice {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = p.rate;
  const gain = ctx.createGain();
  gain.gain.value = p.gain;
  src.connect(gain).connect(dest);
  src.start(p.time);

  let fadeFrom: number | null = null;
  let fadeTo = 0;
  if (p.endTime !== null) {
    fadeFrom = p.endTime;
    fadeTo = p.endTime + HOLD_FADE;
    if (p.cutTime !== null) fadeTo = Math.min(fadeTo, p.cutTime + CUT_FADE);
  } else if (p.cutTime !== null) {
    fadeFrom = p.cutTime;
    fadeTo = p.cutTime + CUT_FADE;
  }
  if (fadeFrom !== null) {
    fadeFrom = Math.max(fadeFrom, p.time);
    fadeTo = Math.max(fadeTo, fadeFrom + 0.001);
    gain.gain.setValueAtTime(p.gain, fadeFrom);
    gain.gain.linearRampToValueAtTime(0, fadeTo);
    src.stop(fadeTo);
  }
  return makeVoice(ctx, src, gain, p.time);
}
