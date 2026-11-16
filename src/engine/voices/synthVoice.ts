// Built-in instrument voice. Used by live playback AND offline export, like the drum and pad voices.
// oscillators -> low-pass filter -> level (volume x velocity) -> envelope -> output.
import { ampLevel, noteHz, type InstrumentPreset } from '../instruments/presets';
import type { DrumVoice } from './drumVoice';

export interface SynthVoiceParams {
  time: number;
  pitch: number;
  gain: number;
  velGain?: number;
  /** When the note is let go. Null (a quick preview): half a second. */
  endTime: number | null;
  cutTime: number | null;
}

const waves = new WeakMap<BaseAudioContext, PeriodicWave>();
/** A piano-like mix of overtones: strong low ones, quickly weaker higher up. */
function pianoWave(ctx: BaseAudioContext): PeriodicWave {
  let wave = waves.get(ctx);
  if (!wave) {
    const n = 24;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let h = 1; h < n; h++) imag[h] = (h % 2 === 0 ? 0.7 : 1) / Math.pow(h, 1.35);
    wave = ctx.createPeriodicWave(real, imag);
    waves.set(ctx, wave);
  }
  return wave;
}

export function startSynthVoice(ctx: BaseAudioContext, dest: AudioNode, preset: InstrumentPreset, p: SynthVoiceParams): DrumVoice {
  const t0 = p.time;
  const hz = noteHz(p.pitch);
  let end = Math.max(t0 + 0.01, p.endTime ?? t0 + 0.5);
  if (p.cutTime !== null) end = Math.max(t0 + 0.01, Math.min(end, p.cutTime));
  const a = Math.max(0.002, preset.amp.a);
  const r = Math.max(0.005, preset.amp.r);
  let stopAt = end + r + 0.02;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = preset.q;
  const top = Math.min(18000, ctx.sampleRate * 0.45);
  const base = Math.min(top, preset.cutoff * Math.pow(2, (p.pitch - 60) / 24));
  filter.frequency.setValueAtTime(Math.min(top, base * preset.filterEnv), t0);
  if (preset.filterEnv !== 1) filter.frequency.setTargetAtTime(base, t0, preset.filterDecay / 3);
  const level = ctx.createGain();
  level.gain.value = p.gain * preset.level;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t0);
  if (end <= t0 + a) {
    env.gain.linearRampToValueAtTime(ampLevel(preset.amp, t0, end, end), end);
  } else {
    env.gain.linearRampToValueAtTime(1, t0 + a);
    env.gain.setTargetAtTime(preset.amp.s, t0 + a, preset.amp.d / 3);
    env.gain.setValueAtTime(ampLevel(preset.amp, t0, end, end), end);
  }
  env.gain.linearRampToValueAtTime(0, end + r);
  filter.connect(level).connect(env).connect(dest);

  const sources: OscillatorNode[] = [];
  const nodes: AudioNode[] = [filter, level, env];
  preset.oscs.forEach((o, i) => {
    const osc = ctx.createOscillator();
    if (o.type === 'piano') osc.setPeriodicWave(pianoWave(ctx));
    else osc.type = o.type;
    osc.frequency.value = hz * Math.pow(2, o.octave);
    osc.detune.value = o.detune;
    const g = ctx.createGain();
    g.gain.value = o.gain;
    osc.connect(g).connect(filter);
    nodes.push(g);
    if (i === 0 && preset.fm) {
      const mod = ctx.createOscillator();
      mod.frequency.value = hz * preset.fm.ratio;
      const depth = ctx.createGain();
      const amount = hz * preset.fm.index * (0.5 + (p.velGain ?? 1));
      depth.gain.setValueAtTime(amount, t0);
      depth.gain.setTargetAtTime(amount * 0.12, t0, preset.fm.decay / 3);
      mod.connect(depth).connect(osc.frequency);
      nodes.push(depth);
      sources.push(mod);
    }
    sources.push(osc);
  });
  for (const s of sources) {
    s.start(t0);
    s.stop(stopAt);
  }

  const finish = (): void => {
    if (voice.ended) return;
    voice.ended = true;
    sources[0].onended = null;
    for (const node of [...sources, ...nodes]) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    voice.onended?.();
  };
  const stopAll = (at?: number): void => {
    for (const s of sources) {
      try {
        s.stop(at);
      } catch {
        /* already stopped */
      }
    }
  };

  const voice: DrumVoice = {
    startTime: t0,
    ended: false,
    onended: null,
    release(at: number, fadeSec: number): void {
      if (voice.ended) return;
      const t = Math.max(at, ctx.currentTime);
      if (t0 > t) {
        stopAll();
        finish();
        return;
      }
      if (t + fadeSec >= stopAt) return; // already ending sooner than this
      const now = ampLevel(preset.amp, t0, end, t);
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(now, t);
      env.gain.linearRampToValueAtTime(0, t + fadeSec);
      stopAt = t + fadeSec + 0.005;
      stopAll(stopAt);
    },
    setVolume(volGain: number): void {
      if (!voice.ended) level.gain.setTargetAtTime(volGain * (p.velGain ?? 1) * preset.level, ctx.currentTime, 0.01);
    },
  };
  sources[0].onended = finish;
  return voice;
}
