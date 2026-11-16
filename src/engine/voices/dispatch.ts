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
  /** The tempo-synced copy that keeps its pitch (already reversed if the pad is), if one has been made. */
  getStretched?(pad: SnapshotPad, bpm: number): AudioBuffer | undefined;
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
    rate: semitoneRatio(pad.pitch + (pad.trackPitch ?? 0)) * sync,
    gain: volGain(pad.vol) * velGain(vel),
    attack: Math.max(MIN_FADE, pad.attack * 0.5),
    releaseSec: Math.max(MIN_FADE, pad.release * 2),
    mode: pad.mode,
  };
}

/**
 * Everything needed to start a pad voice: which audio, from where, how fast. A synced pad uses its
 * stretched copy (pitch kept) when it exists, and the vinyl method (speed and pitch move together) until then.
 */
export function padPlayback(env: VoiceEnv, pad: SnapshotPad, bpm: number, vel: number, sampleRate: number = env.ctx.sampleRate): (Omit<PadVoiceParams, 'time' | 'endTime' | 'cutTime'> & { buffer: AudioBuffer }) | null {
  const params = padVoiceParams(pad, bpm, vel, sampleRate);
  const stretched = env.getStretched?.(pad, bpm);
  if (stretched) return { ...params, buffer: stretched, offset: 0, duration: stretched.duration, rate: semitoneRatio(pad.pitch + (pad.trackPitch ?? 0)) };
  const source = padSource(env, pad);
  return source ? { ...params, buffer: source.buffer, offset: source.offset } : null;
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
    const play = pad && padPlayback(env, pad, s.bpm, e.vel);
    if (!pad || !play) return null;
    return startPadVoice(env.ctx, env.dest, play.buffer, {
      ...play,
      time: start,
      endTime: end,
      cutTime: cut,
    });
  }
  const buffer = env.getBuffer(e.accent ? CLICK_HI : CLICK_LO);
  return buffer ? startClickVoice(env.ctx, env.dest, buffer, start) : null;
}
