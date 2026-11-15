// Runs on the audio thread. Records exactly what passes through it, with the exact
// sample position where the recording began.
class TapProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.chunks = [];
    this.startFrame = -1;
    this.port.onmessage = (e) => {
      if (e.data === 'start') {
        this.chunks = [];
        this.startFrame = -1;
        this.recording = true;
      } else if (e.data === 'stop') {
        this.recording = false;
        const samples = new Float32Array(this.chunks.length * 128);
        this.chunks.forEach((c, i) => samples.set(c, i * 128));
        this.chunks = [];
        this.port.postMessage({ startFrame: this.startFrame, samples }, [samples.buffer]);
      }
    };
  }

  process(inputs) {
    if (this.recording) {
      // eslint-disable-next-line no-undef
      if (this.startFrame < 0) this.startFrame = currentFrame;
      const input = inputs[0];
      const block = new Float32Array(128);
      if (input && input.length > 0) {
        for (const channel of input) for (let i = 0; i < 128; i++) block[i] += channel[i] / input.length;
      }
      this.chunks.push(block);
    }
    return true;
  }
}
registerProcessor('chopdeck-tap', TapProcessor);
