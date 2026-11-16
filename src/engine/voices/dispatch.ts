// One place that turns a timed event into a real voice. The live sink and the offline
// renderer both call this, so export uses exactly the same sound code as playback.
import { MIN_FADE } from '../constants';
import { filterFreqs, semitoneRatio, velGain, volGain } from '../math';
import type { EngineSnapshot, SnapshotPad, TimedEvent, Voice } from '../types';
import { CLICK_HI, CLICK_LO, startClickVoice } from './click';
import { startDrumVoice } from './drumVoice';
import { startPadVoice, type PadVoiceParams } from './padVoice';
import { startSynthVoice } from './synthVoice';
import { getInstrument } from '../instruments/presets';

export interface VoiceEnv {
  ctx: BaseAudioContext;
  dest: AudioNode;
  getBuffer(id: string): AudioBuffer | undefined;
  /** The reversed copy of a pad's region (built on first use). */
  getReversed(pad: SnapshotPad): AudioBuffer | undefined;
}

/** The audio a pad plays: the song itself, or the reversed copy of its region. */
export function padSource(env: VoiceEnv, pad: SnapshotPad): { buffer: AudioBuffer; offset: number } | null {
  if (pad.reverse) {
    const buffer = env.getReversed(pad);
    return buffer ? { buffer, offset: 0 } : null;
  }
  const buffer = env.getBuffer(pad.audioId);
  return buffer ? { buffer, offset: pad.start } : null;
}

/** Pad settings -> voice numbers (PLAN.md §6.5). */
export function padVoiceParams(
  pad: SnapshotPad,
  bpm: number,
  vel: number,
  sampleRate: number,
): Omit<PadVoiceParams, 'time' | 'endTime' | 'cutTime' | 'offset'> {
  const sync = pad.sync && pad.trackBpm ? bpm / pad.trackBpm : 1;
  return {
    ...filterFreqs(pad.hp, pad.lp, sampleRate),
    duration: pad.end - pad.start,
    rate: semitoneRatio(pad.pitch) * sync,
    gain: volGain(pad.vol) * velGain(vel),
    attack: Math.max(MIN_FADE, pad.attack * 0.5),
    releaseSec: Math.max(MIN_FADE, pad.release * 2),
    mode: pad.mode,
  };
}

export function startVoiceForEvent(
  env: VoiceEnv,
  s: EngineSnapshot,
  e: TimedEvent,
  start: number,
  end: number | null,
  cut: number | null,
): Voice | null {
  if (e.kind === 'drum') {
    const ch = s.channels[e.channel];
    const preset = ch?.instrument ? getInstrument(ch.instrument) : undefined;
    if (ch && preset) {
      return startSynthVoice(env.ctx, env.dest, preset, { time: start, pitch: e.pitch, gain: volGain(ch.vol) * velGain(e.vel), velGain: velGain(e.vel), endTime: end, cutTime: cut });
    }
    const buffer = ch && env.getBuffer(ch.bufferId);
    if (!ch || !buffer) return null;
    return startDrumVoice(env.ctx, env.dest, buffer, {
      time: start,
      rate: semitoneRatio(e.pitch - ch.root),
      gain: volGain(ch.vol) * velGain(e.vel),
      velGain: velGain(e.vel),
      endTime: end,
      cutTime: cut,
    });
  }
  if (e.kind === 'pad') {
    const pad = s.pads[e.pad];
    const source = pad && padSource(env, pad);
    if (!pad || !source) return null;
    return startPadVoice(env.ctx, env.dest, source.buffer, {
      ...padVoiceParams(pad, s.bpm, e.vel, env.ctx.sampleRate),
      offset: source.offset,
      time: start,
      endTime: end,
      cutTime: cut,
    });
  }
  const buffer = env.getBuffer(e.accent ? CLICK_HI : CLICK_LO);
  return buffer ? startClickVoice(env.ctx, env.dest, buffer, start) : null;
}
