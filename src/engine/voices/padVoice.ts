// Pad (chop) voice (PLAN.md §6.5). Used by live playback AND offline export.
// source -> high-pass -> low-pass -> envelope gain -> output. The filters are always in the chain
// (never switched in or out), so there are no clicks and live and export sound identical.
import { CUT_FADE, MIN_FADE } from '../constants';
import { FILTER_Q, padReleasePlan } from '../math';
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
  hpHz: number;
  lpHz: number;
  mode: 'oneshot' | 'gate' | 'loop';
  /** gate/loop: when the note is let go (known in advance for sequenced notes). */
  endTime: number | null;
  cutTime: number | null;
}

export interface PadVoice extends Voice {
  /** Live knob changes glide with a 10 ms time constant. */
  setFilters(hpHz: number, lpHz: number): void;
}

export function startPadVoice(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, p: PadVoiceParams): PadVoice {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = p.rate;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = p.hpHz;
  hp.Q.value = FILTER_Q;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = p.lpHz;
  lp.Q.value = FILTER_Q;
  const gain = ctx.createGain();
  src.connect(hp).connect(lp).connect(gain).connect(dest);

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

  const base = makeVoice(ctx, src, gain, p.time, (t) => p.gain * Math.min(1, Math.max(0, (t - p.time) / attack)));
  const voice = base as PadVoice;
  voice.setFilters = (hpHz, lpHz) => {
    if (voice.ended) return;
    hp.frequency.setTargetAtTime(hpHz, ctx.currentTime, 0.01);
    lp.frequency.setTargetAtTime(lpHz, ctx.currentTime, 0.01);
  };
  src.addEventListener('ended', () => {
    hp.disconnect();
    lp.disconnect();
  });

  const plan = padReleasePlan(p.mode, p.endTime, p.cutTime, p.releaseSec, CUT_FADE);
  if (plan) voice.release(Math.max(plan.at, p.time), plan.fade);
  return voice;
}
