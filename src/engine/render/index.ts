// Offline rendering: the same timeline and the same voice code as live playback,
// run faster than real time into a buffer.
import { EXPORT_RATE } from '../constants';
import { buildMaster } from '../context';
import { stepDur } from '../math';
import { loopSteps } from '../timeline';
import type { EngineSnapshot, SnapshotPad } from '../types';
import { startVoiceForEvent } from '../voices/dispatch';
import { collectEvents } from './events';

export interface RenderOptions {
  loops: number;
  /** Extra time after the last loop for sounds to ring out. */
  tailSec: number;
  sampleRate?: number;
  /** The self-tests measure before the limiter (it adds a small fixed delay). */
  limiter?: boolean;
  includePerformance?: boolean;
}

export async function renderSnapshot(
  s: EngineSnapshot,
  getBuffer: (id: string) => AudioBuffer | undefined,
  opts: RenderOptions,
  getReversed: (pad: SnapshotPad) => AudioBuffer | undefined = () => undefined,
  getStretched?: (pad: SnapshotPad, bpm: number) => AudioBuffer | undefined,
): Promise<AudioBuffer> {
  const sampleRate = opts.sampleRate ?? EXPORT_RATE;
  const windows = opts.loops * loopSteps(s);
  const seconds = windows * stepDur(s.bpm) + opts.tailSec;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const master = buildMaster(ctx, { limiter: opts.limiter ?? true });
  const env = { ctx, dest: master.input, getBuffer, getReversed, getStretched };
  for (const ev of collectEvents(s, windows, { includePerformance: opts.includePerformance ?? true })) {
    startVoiceForEvent(env, s, ev.event, ev.start, ev.end, ev.cut);
  }
  return ctx.startRendering();
}

/** Drop silence at the very end, keeping at least `minSeconds`. Returns the number of frames to keep. */
export function trimmedLength(buffer: AudioBuffer, minSeconds: number): number {
  const min = Math.min(buffer.length, Math.ceil(minSeconds * buffer.sampleRate));
  let last = min;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    let i = buffer.length - 1;
    while (i >= last && Math.abs(data[i]) < 1e-4) i--;
    last = Math.max(last, i + 1);
  }
  return last;
}
