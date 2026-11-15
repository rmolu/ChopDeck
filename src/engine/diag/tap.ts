// A recorder inside the audio pipeline. It listens at the master input (just before the limiter,
// which adds a small fixed delay to everything) and reports exact sample positions.
import tapUrl from './tap.worklet.js?url&no-inline';

export interface Capture {
  /** Audio-clock sample position of samples[0]. */
  startFrame: number;
  samples: Float32Array;
  sampleRate: number;
}

export interface Tap {
  start(): void;
  stop(): Promise<Capture>;
}

let loaded: Promise<void> | null = null;

export async function createTap(ctx: AudioContext, source: AudioNode): Promise<Tap> {
  loaded ??= ctx.audioWorklet.addModule(tapUrl);
  await loaded;
  const node = new AudioWorkletNode(ctx, 'chopdeck-tap', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 2,
    channelCountMode: 'explicit',
  });
  source.connect(node);
  // Keep the node alive in the graph without adding any sound.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.connect(mute).connect(ctx.destination);
  return {
    start: () => node.port.postMessage('start'),
    stop: () =>
      new Promise<Capture>((resolve) => {
        node.port.onmessage = (e: MessageEvent<{ startFrame: number; samples: Float32Array }>) => {
          source.disconnect(node);
          node.disconnect();
          mute.disconnect();
          resolve({ ...e.data, sampleRate: ctx.sampleRate });
        };
        node.port.postMessage('stop');
      }),
  };
}
