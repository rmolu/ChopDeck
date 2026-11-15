// A recorder inside the audio pipeline. It listens at the master input (just before the limiter,
// which adds a small fixed delay to everything) and reports exact sample positions.
import tapUrl from './tap.worklet.js?url&no-inline';

export interface Capture {
  /** Audio-clock sample position of samples[0]. */
  startFrame: number;
  samples: Float32Array;
  sampleRate: number;
  /** How far the recorder's own position counter was from the calibrated position, in samples. */
  counterOffset: number;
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
  // Calibration: the recorder's own position counter is sometimes off by a fixed two audio blocks in
  // Chrome. So every recording begins with one reference click, booked on the audio clock exactly like
  // a note and sent only to the recorder (it is never heard). Positions are then measured from where
  // that click actually lands, not from the counter.
  let refTime = 0;
  let ref: AudioBufferSourceNode | null = null;
  return {
    start: () => {
      node.port.postMessage('start');
      const click = new AudioBuffer({ length: 1, sampleRate: ctx.sampleRate, numberOfChannels: 1 });
      click.getChannelData(0)[0] = 1;
      ref = ctx.createBufferSource();
      ref.buffer = click;
      ref.connect(node);
      refTime = Math.round((ctx.currentTime + 0.06) * ctx.sampleRate) / ctx.sampleRate;
      ref.start(refTime);
    },
    stop: () =>
      new Promise<Capture>((resolve, reject) => {
        node.port.onmessage = (e: MessageEvent<{ startFrame: number; samples: Float32Array }>) => {
          source.disconnect(node);
          ref?.disconnect();
          node.disconnect();
          mute.disconnect();
          const { samples } = e.data;
          const searchEnd = Math.min(samples.length, Math.round(0.14 * ctx.sampleRate));
          let at = -1;
          for (let i = 0; i < searchEnd; i++) {
            if (samples[i] > 0.5) {
              at = i;
              break;
            }
          }
          if (at < 0) {
            reject(new Error('recorder calibration click not found'));
            return;
          }
          samples[at] -= 1; // remove the reference click from the recording
          const startFrame = Math.round(refTime * ctx.sampleRate) - at;
          resolve({ startFrame, samples, sampleRate: ctx.sampleRate, counterOffset: e.data.startFrame - startFrame });
        };
        node.port.postMessage('stop');
      }),
  };
}
