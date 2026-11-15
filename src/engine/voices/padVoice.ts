// Pad (chop) voice — basic version for Milestone 0: region, speed, volume, attack,
// one-shot / gate / loop. Filters and reverse arrive with the chop editor (Milestone 4).
import { CUT_FADE, MIN_FADE } from '../constants';
import type { Voice } from '../types';
import { makeVoice } from './voice';

export interface PadVoiceParams {
  time: number;
  offset: number; // seconds into the buffer
  duration: number; // seconds of buffer content
  rate: number;
  gain: number;
  attack: number; // seconds
  releaseSec: number;
  mode: 'oneshot' | 'gate' | 'loop';
  /** gate/loop: when the note is let go (known in advance for sequenced notes). */
  endTime: number | null;
  cutTime: number | null;
}

export function startPadVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  p: PadVoiceParams,
): Voice {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = p.rate;
  const gain = ctx.createGain();
  src.connect(gain).connect(dest);

  const offset = Math.min(Math.max(0, p.offset), buffer.duration);
  const duration = Math.max(0.001, Math.min(p.duration, buffer.duration - offset));
  const playSec = duration / p.rate; // how long one pass lasts in real time
  const attack = Math.min(Math.max(MIN_FADE, p.attack), playSec / 2);

  gain.gain.setValueAtTime(0, p.time);
  gain.gain.linearRampToValueAtTime(p.gain, p.time + attack);

  if (p.mode === 'loop') {
    src.loop = true;
    src.loopStart = offset;
    src.loopEnd = offset + duration;
    src.start(p.time, offset);
  } else {
    src.start(p.time, offset, duration);
    // Tiny fade at the region end so a chop never ends on a click.
    const naturalEnd = p.time + playSec;
    const fade = Math.min(MIN_FADE, playSec / 2);
    gain.gain.setValueAtTime(p.gain, naturalEnd - fade);
    gain.gain.linearRampToValueAtTime(0, naturalEnd);
  }

  const voice = makeVoice(ctx, src, gain, p.time);

  // Whichever comes first: the note being let go, or another pad cutting it.
  let at: number | null = null;
  let fade = 0;
  if (p.mode !== 'oneshot' && p.endTime !== null) {
    at = p.endTime;
    fade = p.releaseSec;
  }
  if (p.cutTime !== null && (at === null || p.cutTime < at)) {
    at = p.cutTime;
    fade = CUT_FADE;
  }
  if (at !== null) voice.release(Math.max(at, p.time), fade);
  return voice;
}
