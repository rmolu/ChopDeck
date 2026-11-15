// Reversed copies of chop regions (pads with Reverse on). Cached in the buffer registry so they
// count toward the memory budget and are shared by live playback and export.
import type { BufferRegistry } from './buffers';
import type { SnapshotPad } from './types';

const PREFIX = 'rev:';
export const reverseKey = (pad: { audioId: string; start: number; end: number }): string =>
  `${PREFIX}${pad.audioId}:${pad.start.toFixed(4)}:${pad.end.toFixed(4)}`;

export function buildReversed(source: AudioBuffer, start: number, end: number): AudioBuffer {
  const from = Math.max(0, Math.floor(start * source.sampleRate));
  const to = Math.min(source.length, Math.ceil(end * source.sampleRate));
  const length = Math.max(1, to - from);
  const out = new AudioBuffer({ length, sampleRate: source.sampleRate, numberOfChannels: source.numberOfChannels });
  for (let c = 0; c < source.numberOfChannels; c++) {
    const src = source.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0; i < length; i++) dst[i] = src[to - 1 - i];
  }
  return out;
}

/** The reversed region for this pad, building it if needed. */
export function ensureReversed(buffers: BufferRegistry, pad: SnapshotPad): AudioBuffer | undefined {
  const key = reverseKey(pad);
  const cached = buffers.get(key);
  if (cached) return cached;
  const source = buffers.get(pad.audioId);
  if (!source) return undefined;
  const reversed = buildReversed(source, pad.start, pad.end);
  buffers.set(key, reversed);
  return reversed;
}

/** Drop reversed copies no pad needs any more (Reverse turned off, region moved, pad cleared, song removed). */
export function pruneReversed(buffers: BufferRegistry, pads: (SnapshotPad | null)[]): void {
  const wanted = new Set(pads.filter((p): p is SnapshotPad => p !== null && p.reverse).map(reverseKey));
  for (const id of buffers.ids()) if (id.startsWith(PREFIX) && !wanted.has(id)) buffers.release(id);
}
