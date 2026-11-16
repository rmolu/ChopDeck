// Runs the stretcher off the main thread so playback timing is never disturbed.
import { stretch } from './stretch';

export interface StretchJob {
  key: string;
  channels: Float32Array[];
  sampleRate: number;
  speed: number;
}
export interface StretchResult {
  key: string;
  channels: Float32Array<ArrayBuffer>[] | null;
}

self.onmessage = (e: MessageEvent<StretchJob>) => {
  const { key, channels, sampleRate, speed } = e.data;
  const result = stretch(channels, sampleRate, speed);
  const reply: StretchResult = { key, channels: result };
  (self as unknown as Worker).postMessage(reply, result ? result.map((c) => c.buffer) : []);
};
