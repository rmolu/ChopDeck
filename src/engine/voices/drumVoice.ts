// Drum voice (PLAN.md §6.5). Used by live playback AND offline export.
import { CUT_FADE, HOLD_FADE } from '../constants';
import type { Voice } from '../types';
import { makeVoice } from './voice';

export interface DrumVoiceParams {
  time: number;
  rate: number;
  gain: number;
  /** The velocity part of `gain`, so a later volume change can keep it. */
  velGain?: number;
  /** Hold: the note lasts exactly until endTime, then a 30 ms fade. One-shot: null (whole sample). */
  endTime: number | null;
  /** The next note on the same channel cuts this one with a 5 ms fade. */
  cutTime: number | null;
}

export interface DrumVoice extends Voice {
  /** A live volume change on a note that is already sounding (10 ms glide). */
  setVolume(volGain: number): void;
}

export function startDrumVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  p: DrumVoiceParams,
): DrumVoice {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = p.rate;
  // source -> level (volume x velocity) -> envelope (fades) -> output. Same chain live and in export.
  const level = ctx.createGain();
  level.gain.value = p.gain;
  const gain = ctx.createGain();
  gain.gain.value = 1;
  src.connect(level).connect(gain).connect(dest);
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
    gain.gain.setValueAtTime(1, fadeFrom);
    gain.gain.linearRampToValueAtTime(0, fadeTo);
    src.stop(fadeTo);
  }
  const voice = makeVoice(ctx, src, gain, p.time) as DrumVoice;
  voice.setVolume = (volGain) => {
    if (!voice.ended) level.gain.setTargetAtTime(volGain * (p.velGain ?? 1), ctx.currentTime, 0.01);
  };
  src.addEventListener('ended', () => level.disconnect());
  return voice;
}
