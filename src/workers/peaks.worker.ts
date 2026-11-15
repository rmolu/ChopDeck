// Heavy waveform maths, off the main thread.
import { computePeaks } from './peaks';

self.onmessage = (e: MessageEvent<{ samples: Float32Array; sampleRate: number }>) => {
  const peaks = computePeaks(e.data.samples, e.data.sampleRate);
  (self as unknown as Worker).postMessage(peaks, [peaks.values.buffer]);
};
export {};
