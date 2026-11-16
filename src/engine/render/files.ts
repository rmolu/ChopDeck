// Offline renders of single sounds for the export package (PLAN.md §10), using the same voice
// code as playback. 48 kHz.
import { EXPORT_RATE, MIN_FADE } from '../constants';
import type { SnapshotPad } from '../types';
import { padPlayback, type VoiceEnv } from '../voices/dispatch';
import { startPadVoice } from '../voices/padVoice';

type Sources = Pick<VoiceEnv, 'getBuffer' | 'getReversed' | 'getStretched'>;

/**
 * One pass of a chop with its sound-shaping printed: trim, reverse, pitch, sync speed, filters,
 * attack. Not printed: volume, release, velocity. Loop pads: one clean cycle with 3 ms edge fades
 * and no attack, so it repeats seamlessly in a sampler. Stereo.
 */
export async function renderChop(pad: SnapshotPad, bpm: number, sources: Sources): Promise<AudioBuffer | null> {
  // The audio is chosen first (it sets the length), then the real context is made to that length.
  const params = padPlayback({ ctx: null as unknown as BaseAudioContext, dest: null as unknown as AudioNode, ...sources }, pad, bpm, 127, EXPORT_RATE);
  if (!params) return null;
  const frames = Math.max(1, Math.ceil((params.duration / params.rate) * EXPORT_RATE));
  const ctx = new OfflineAudioContext(2, frames, EXPORT_RATE);
  startPadVoice(ctx, ctx.destination, params.buffer, {
    ...params,
    gain: 1,
    mode: 'oneshot',
    attack: pad.mode === 'loop' ? MIN_FADE : params.attack,
    time: 0,
    endTime: null,
    cutTime: null,
  });
  return ctx.startRendering();
}

/** A drum sound exactly as loaded (root pitch, full length, no volume), at 48 kHz. */
export async function renderSound(buffer: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, Math.max(1, Math.ceil(buffer.duration * EXPORT_RATE)), EXPORT_RATE);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}
