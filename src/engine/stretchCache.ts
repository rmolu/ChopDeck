// Tempo-synced copies of chop regions that keep their pitch (PLAN.md M13). A pad with Sync on gets
// a stretched copy made once in the background and kept in the buffer registry, so it counts toward
// the memory budget and is shared by live playback and export. Until the copy is ready (or if it
// cannot be made) the pad plays the old "vinyl" way: faster or slower, with the pitch moving too.
import { decodedBytes, type BufferRegistry } from './buffers';
import { buildReversed } from './reverse';
import { semitoneRatio } from './math';
import { needsStretch } from './stretch';
import type { StretchJob, StretchResult } from './stretchWorker';
import type { SnapshotPad } from './types';

type PadRef = Pick<SnapshotPad, 'audioId' | 'start' | 'end' | 'sync' | 'trackBpm' | 'trackPitch' | 'reverse' | 'ready'>;

/** How much faster (>1) or slower (<1) a synced pad plays at this project tempo. */
export const syncSpeed = (pad: Pick<SnapshotPad, 'sync' | 'trackBpm'>, bpm: number): number => (pad.sync && pad.trackBpm ? bpm / pad.trackBpm : 1);

/**
 * How much shorter (>1) or longer (<1) the stretched copy must be. Tempo sync changes the length;
 * a song pitch change is made by stretching the other way and then playing faster or slower, so the
 * pitch moves and the speed does not.
 */
export const stretchSpeed = (pad: Pick<SnapshotPad, 'sync' | 'trackBpm' | 'trackPitch'>, bpm: number): number => syncSpeed(pad, bpm) / semitoneRatio(pad.trackPitch ?? 0);

const PREFIX = 'st:';
const REV_PREFIX = 'st-rev:';
export const stretchKey = (pad: PadRef, speed: number): string => `${PREFIX}${pad.audioId}:${pad.start.toFixed(4)}:${pad.end.toFixed(4)}:${speed.toFixed(4)}`;

/** The stretched copy for this pad at this tempo (reversed if the pad is), or undefined if there is none (yet). */
export function getStretched(buffers: BufferRegistry, pad: PadRef, bpm: number): AudioBuffer | undefined {
  const speed = stretchSpeed(pad, bpm);
  if (!needsStretch(speed)) return undefined;
  const key = stretchKey(pad, speed);
  const forward = buffers.get(key);
  if (!forward || !pad.reverse) return forward;
  const revKey = REV_PREFIX + key;
  let reversed = buffers.get(revKey);
  if (!reversed) {
    reversed = buildReversed(forward, 0, forward.duration);
    buffers.set(revKey, reversed);
  }
  return reversed;
}

export class Stretcher {
  private pending = new Map<string, (() => void)[]>();
  private wanted = new Set<string>();

  constructor(
    private buffers: BufferRegistry,
    private worker: Pick<Worker, 'postMessage'> & { onmessage: ((e: MessageEvent<StretchResult>) => void) | null },
  ) {
    worker.onmessage = (e) => this.finish(e.data);
  }

  private keysFor(pads: (PadRef | null)[], bpm: number): Map<string, { pad: PadRef; speed: number }> {
    const map = new Map<string, { pad: PadRef; speed: number }>();
    for (const pad of pads) {
      if (!pad || !pad.ready) continue;
      const speed = stretchSpeed(pad, bpm);
      if (needsStretch(speed)) map.set(stretchKey(pad, speed), { pad, speed });
    }
    return map;
  }

  /** Make the copies these pads need at this tempo, and drop the ones nothing needs any more. */
  want(pads: (PadRef | null)[], bpm: number): void {
    const needed = this.keysFor(pads, bpm);
    this.wanted = new Set(needed.keys());
    for (const id of this.buffers.ids()) {
      if (id.startsWith(PREFIX) && !this.wanted.has(id)) this.buffers.release(id);
      if (id.startsWith(REV_PREFIX) && !this.wanted.has(id.slice(REV_PREFIX.length))) this.buffers.release(id);
    }
    this.request(needed);
  }

  private request(needed: Map<string, { pad: PadRef; speed: number }>): void {
    for (const [key, { pad, speed }] of needed) {
      this.wanted.add(key);
      if (this.buffers.has(key) || this.pending.has(key)) continue;
      const source = this.buffers.get(pad.audioId);
      if (!source) continue;
      const from = Math.max(0, Math.floor(pad.start * source.sampleRate));
      const to = Math.min(source.length, Math.ceil(pad.end * source.sampleRate));
      if (to - from < 2) continue;
      const channels = Array.from({ length: source.numberOfChannels }, (_, c) => source.getChannelData(c).slice(from, to));
      this.pending.set(key, []);
      const job: StretchJob = { key, channels, sampleRate: source.sampleRate, speed };
      this.worker.postMessage(job, channels.map((c) => c.buffer));
    }
  }

  private finish(result: StretchResult): void {
    const waiting = this.pending.get(result.key) ?? [];
    this.pending.delete(result.key);
    const data = result.channels;
    if (data && this.wanted.has(result.key)) {
      const size = { length: data[0].length, numberOfChannels: data.length };
      // No room: the pad simply keeps playing the vinyl way.
      if (this.buffers.canFit(decodedBytes(size))) {
        const sampleRate = this.rateOf(result.key);
        const buffer = new AudioBuffer({ ...size, sampleRate });
        data.forEach((d, c) => buffer.getChannelData(c).set(d));
        this.buffers.set(result.key, buffer);
      }
    }
    for (const done of waiting) done();
  }

  /** The stretched copy has the same sample rate as the song it was cut from. */
  private rateOf(key: string): number {
    const audioId = key.slice(PREFIX.length).split(':')[0];
    return this.buffers.get(audioId)?.sampleRate ?? 44100;
  }

  /**
   * Resolves when every copy these pads need has been made (or has failed, or 20 seconds have passed).
   * Used before an export. Nothing is dropped here; the next `want` tidies up.
   */
  async whenReady(pads: (PadRef | null)[], bpm: number): Promise<void> {
    const needed = this.keysFor(pads, bpm);
    this.request(needed);
    const waits: Promise<void>[] = [];
    for (const key of needed.keys()) {
      const list = this.pending.get(key);
      if (list) waits.push(new Promise<void>((resolve) => list.push(resolve)));
    }
    if (waits.length === 0) return;
    await Promise.race([Promise.all(waits), new Promise<void>((resolve) => setTimeout(resolve, 20000))]);
  }

  get busy(): boolean {
    return this.pending.size > 0;
  }
}
