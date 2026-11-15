// Public API of the audio engine (PLAN.md §6.8) — Milestone 0 subset.
// The engine imports nothing from the UI or the store.
import { detectBpm as detectBufferBpm } from './bpm';
import { BufferRegistry, decodedBytes } from './buffers';
import { Clock } from './clock';
import { CUT_FADE, EXPORT_RATE, STOP_FADE } from './constants';
import { buildMaster, type Master } from './context';
import { generateSound, isGeneratedSound, SYNTH_RATE } from './drums/synth';
import { createLiveSink, type LiveSink } from './liveSink';
import { filterFreqs, semitoneRatio, stepDur, velGain, volGain } from './math';
import { renderSnapshot, trimmedLength } from './render';
import { ensureReversed, pruneReversed } from './reverse';
import { SongPlayer } from './songPlayer';
import { loopSteps } from './timeline';
import type { EngineSnapshot, SnapshotPad, Voice } from './types';
import { padSource, padVoiceParams, type VoiceEnv } from './voices/dispatch';
import { startDrumVoice, type DrumVoice } from './voices/drumVoice';
import { startPadVoice, type PadVoice } from './voices/padVoice';

export type { EngineSnapshot, Note, PerfNote, SnapshotPad, SnapshotChannel } from './types';

const LIVE_VELOCITY = 100;

const EMPTY: EngineSnapshot = {
  bpm: 120,
  swing: 0,
  loop: true,
  metronome: false,
  padOverlap: false,
  variation: 'A',
  perfBars: 4,
  pads: [],
  channels: [],
  perfNotes: [],
};

let ctx: AudioContext | null = null;
let master: Master;
let sink: LiveSink;
let clock: Clock;
let song: SongPlayer;
let voiceEnv: VoiceEnv;
let reverseTimer: ReturnType<typeof setTimeout> | undefined;
let snapshot: EngineSnapshot = EMPTY;
let interrupted = false;
let hasRun = false;
const buffers = new BufferRegistry();

let nextTriggerId = 1;
const held = new Map<number, { voice: Voice; releaseSec: number; sustained: boolean }>();
const livePadVoices = new Map<PadVoice, number>(); // voice -> pad index
const liveDrumVoices = new Map<number, DrumVoice>(); // channel -> voice
/** The most recent live chop, so the screen can show where in the song it is playing. */
let padPlay: { voice: Voice; pad: number; startedAt: number; start: number; end: number; reverse: boolean; rate: number; loops: boolean } | null = null;

export type Transport = 'idle' | 'song' | 'loop';

/** Thrown by loadAudio. `code` lets the UI pick a clear message. */
export class AudioLoadError extends Error {
  constructor(public code: 'decode' | 'memory') {
    super(code);
  }
}

// ---------- events ----------
type EventMap = {
  transport: { transport: Transport };
  interrupted: { reason: string };
};
const listeners: { [K in keyof EventMap]: Set<(p: EventMap[K]) => void> } = {
  transport: new Set(),
  interrupted: new Set(),
};
export function on<K extends keyof EventMap>(name: K, fn: (payload: EventMap[K]) => void): () => void {
  listeners[name].add(fn);
  return () => listeners[name].delete(fn);
}
function emit<K extends keyof EventMap>(name: K, payload: EventMap[K]): void {
  for (const fn of listeners[name]) fn(payload);
}

// ---------- lifecycle ----------
export async function init(): Promise<void> {
  if (ctx) return;
  ctx = new AudioContext({ latencyHint: 'interactive' });
  master = buildMaster(ctx);
  const env = {
    ctx,
    dest: master.input,
    getBuffer: (id: string) => buffers.get(id),
    getReversed: (pad: SnapshotPad) => ensureReversed(buffers, pad),
  };
  voiceEnv = env;
  sink = createLiveSink(env, () => snapshot);
  const audio = ctx;
  clock = new Clock({
    now: () => audio.currentTime,
    wallNow: () => performance.now() / 1000,
    sink,
    getSnapshot: () => snapshot,
    onInterrupt: (reason) => interrupt(reason),
    onEnd: () => emit('transport', { transport: 'idle' }),
  });
  song = new SongPlayer(ctx, master.input, (id) => buffers.get(id), () => emit('transport', { transport: currentTransport() }));
  const worker = new Worker(new URL('./clockWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = () => clock.tick();
  ctx.onstatechange = () => {
    if (!ctx) return;
    if (ctx.state === 'running') {
      hasRun = true;
      interrupted = false;
    } else if (hasRun && !interrupted) {
      interrupt('suspended');
    }
  };
  if (ctx.state === 'running') hasRun = true;
}

/** Browsers only allow sound after a click or key press. Call this from one. */
export async function resume(): Promise<boolean> {
  if (!ctx) return false;
  if (ctx.state !== 'running') await ctx.resume();
  return ctx.state === 'running';
}

export function getInfo(): { sampleRate: number; state: 'locked' | 'running' | 'interrupted' } {
  const state = !ctx || (ctx.state !== 'running' && !hasRun) ? 'locked' : interrupted || ctx.state !== 'running' ? 'interrupted' : 'running';
  return { sampleRate: ctx?.sampleRate ?? 0, state };
}

export function getStats(): { maxTickLatenessMs: number; skipped: number; interruptions: number } {
  return clock ? { ...clock.stats } : { maxTickLatenessMs: 0, skipped: 0, interruptions: 0 };
}

const currentTransport = (): Transport => (clock?.running ? 'loop' : song?.playing ? 'song' : 'idle');

function interrupt(reason: string): void {
  interrupted = ctx?.state !== 'running';
  if (clock.running) clock.stop();
  song.pause();
  silenceLive(STOP_FADE);
  emit('transport', { transport: 'idle' });
  emit('interrupted', { reason });
}

// ---------- audio data ----------
export async function loadAudio(
  audioId: string,
  bytes: ArrayBuffer,
): Promise<{ durationSec: number; sampleRate: number; channels: number; decodedBytes: number }> {
  if (!ctx) throw new Error('Engine not started');
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(bytes);
  } catch {
    throw new AudioLoadError('decode');
  }
  // Replacing an already-loaded copy of the same audio does not need new room.
  if (!buffers.has(audioId) && !buffers.canFit(decodedBytes(buffer))) throw new AudioLoadError('memory');
  buffers.set(audioId, buffer);
  return {
    durationSec: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    decodedBytes: decodedBytes(buffer),
  };
}

export function releaseAudio(audioId: string): void {
  buffers.release(audioId);
}

export const hasAudio = (audioId: string): boolean => buffers.has(audioId);

/** IDs of every decoded song and sound currently in memory. */
export const loadedAudioIds = (): string[] => buffers.ids();

/** A mono mix as a fresh copy that can be handed to a worker. */
export function getMono(audioId: string): { samples: Float32Array<ArrayBuffer>; sampleRate: number } | null {
  const buffer = buffers.get(audioId);
  if (!buffer) return null;
  const samples = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < samples.length; i++) samples[i] += data[i] / buffer.numberOfChannels;
  }
  return { samples, sampleRate: buffer.sampleRate };
}

export async function detectBpm(audioId: string): Promise<number | null> {
  const buffer = buffers.get(audioId);
  return buffer ? detectBufferBpm(buffer) : null;
}

/** Generate the built-in drum sounds that are not ready yet. */
export async function ensureSounds(soundIds: string[]): Promise<void> {
  for (const id of soundIds) {
    if (buffers.has(id) || !isGeneratedSound(id)) continue;
    const data = generateSound(id);
    const buffer = new AudioBuffer({ length: data.length, sampleRate: SYNTH_RATE, numberOfChannels: 1 });
    buffer.getChannelData(0).set(data);
    buffers.set(id, buffer);
  }
}

export function memoryUsage(): { usedBytes: number; budgetBytes: number } {
  return buffers.usage();
}

export function sync(s: EngineSnapshot): void {
  const before = snapshot;
  snapshot = s;
  if (!ctx) return;
  // Volume and mute act at once on drum notes that are already booked or sounding (PLAN.md §6.4).
  s.channels.forEach((ch, i) => {
    const old = before.channels[i];
    if (!old || (old.vol === ch.vol && old.mute === ch.mute)) return;
    const voices = sink.drumVoices(i) as DrumVoice[];
    if (ch.mute && !old.mute) for (const v of voices) v.release(ctx!.currentTime, STOP_FADE);
    if (old.vol !== ch.vol) {
      const live = liveDrumVoices.get(i);
      for (const v of live ? [...voices, live] : voices) v.setVolume(volGain(ch.vol));
    }
  });
  // Filter knobs act on chops that are already sounding (10 ms glide).
  for (const [voice, index] of livePadVoices) {
    const pad = s.pads[index];
    if (pad) {
      const f = filterFreqs(pad.hp, pad.lp, ctx.sampleRate);
      voice.setFilters(f.hpHz, f.lpHz);
    }
  }
  // Reversed copies: built shortly after the last change (so not on every step of a drag),
  // and dropped as soon as no pad needs them.
  clearTimeout(reverseTimer);
  reverseTimer = setTimeout(() => {
    pruneReversed(buffers, snapshot.pads);
    for (const pad of snapshot.pads) if (pad?.reverse && pad.ready) ensureReversed(buffers, pad);
  }, 150);
}

// ---------- live triggers ----------
/** Start a chop now. Returns a unique trigger ID; pass it to padUp to end exactly this press. */
export function padDown(i: number): number {
  const id = nextTriggerId++;
  if (!ctx) return id;
  const pad = snapshot.pads[i];
  const source = pad?.ready ? padSource(voiceEnv, pad) : null;
  if (!pad || !source) return id;
  const now = ctx.currentTime;
  // Overlap off: a new pad cuts every other pad. The same pad always restarts.
  for (const [voice, index] of livePadVoices) {
    if (!snapshot.padOverlap || index === i) voice.release(now, CUT_FADE);
  }
  if (!snapshot.padOverlap) sink.releaseKind('pad', CUT_FADE);
  const params = padVoiceParams(pad, snapshot.bpm, LIVE_VELOCITY, ctx.sampleRate);
  const voice = startPadVoice(ctx, master.input, source.buffer, { ...params, offset: source.offset, time: now, endTime: null, cutTime: null });
  livePadVoices.set(voice, i);
  padPlay = { voice, pad: i, startedAt: now, start: pad.start, end: pad.end, reverse: pad.reverse, rate: params.rate, loops: pad.mode === 'loop' };
  held.set(id, { voice, releaseSec: params.releaseSec, sustained: pad.mode !== 'oneshot' });
  voice.onended = () => {
    livePadVoices.delete(voice);
    held.delete(id);
  };
  return id;
}

export function padUp(triggerId: number): void {
  const h = held.get(triggerId);
  if (!h || !ctx) return; // an "up" with no matching "down" is ignored
  held.delete(triggerId);
  if (h.sustained) h.voice.release(ctx.currentTime, h.releaseSec);
}

/** End every held trigger now (window lost focus, etc.). The loop keeps running. */
export function releaseAll(): void {
  for (const id of [...held.keys()]) padUp(id);
}

function silenceLive(fadeSec: number): void {
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const voice of [...livePadVoices.keys()]) voice.release(now, fadeSec);
  for (const voice of [...liveDrumVoices.values()]) voice.release(now, fadeSec);
  held.clear();
}

/** All sounds off. */
export function panic(): void {
  if (!ctx) return;
  const wasRunning = clock.running;
  clock.stop();
  song.pause();
  silenceLive(STOP_FADE);
  if (wasRunning) emit('transport', { transport: 'idle' });
}

/** True while any chop started by a key or click is still sounding. */
export const isPadSounding = (): boolean => livePadVoices.size > 0;

/** Silence every live chop (Space in the Chop workspace). */
export function stopPads(): void {
  if (!ctx) return;
  for (const voice of [...livePadVoices.keys()]) voice.release(ctx.currentTime, STOP_FADE);
  held.clear();
}

// ---------- song transport (Chop) ----------
export function songPlay(audioId: string, fromSec: number): void {
  if (!ctx) return;
  if (clock.running) clock.stop();
  song.play(audioId, fromSec);
}

export function songPause(): void {
  song?.pause();
}

export function songSeek(sec: number): void {
  song?.seek(sec);
}

/**
 * Play a drum channel now. `holdSteps` (piano-roll previews): on a Hold channel the sound lasts
 * that many steps, as the drawn note will; without it the whole sample plays.
 */
export function drumHit(channel: number, pitch?: number, holdSteps?: number): void {
  if (!ctx) return;
  const ch = snapshot.channels[channel];
  const buffer = ch && buffers.get(ch.bufferId);
  if (!ch || !buffer) return;
  const now = ctx.currentTime;
  liveDrumVoices.get(channel)?.release(now, CUT_FADE);
  const voice = startDrumVoice(ctx, master.input, buffer, {
    time: now,
    rate: semitoneRatio((pitch ?? ch.root) - ch.root),
    gain: volGain(ch.vol) * velGain(LIVE_VELOCITY),
    velGain: velGain(LIVE_VELOCITY),
    endTime: ch.play === 'hold' && holdSteps ? now + holdSteps * stepDur(snapshot.bpm) : null,
    cutTime: null,
  });
  liveDrumVoices.set(channel, voice);
  voice.onended = () => {
    if (liveDrumVoices.get(channel) === voice) liveDrumVoices.delete(channel);
  };
}

// ---------- loop transport ----------
export function loopStart(): void {
  if (!ctx) return;
  song.pause();
  clock.start();
  emit('transport', { transport: 'loop' });
}

export function loopStop(): void {
  if (!ctx || !clock.running) return;
  clock.stop();
  emit('transport', { transport: 'idle' });
}

export function getPosition(): {
  transport: Transport;
  step: number;
  songSec: number;
  /** Where the most recent live chop is in its song, while it sounds. */
  padPlayhead: { pad: number; sec: number } | null;
} {
  if (!ctx) return { transport: 'idle', step: 0, songSec: 0, padPlayhead: null };
  let padPlayhead: { pad: number; sec: number } | null = null;
  if (padPlay && !padPlay.voice.ended) {
    const duration = padPlay.end - padPlay.start;
    let into = (ctx.currentTime - padPlay.startedAt) * padPlay.rate;
    if (padPlay.loops && duration > 0) into %= duration;
    into = Math.min(into, duration);
    padPlayhead = { pad: padPlay.pad, sec: padPlay.reverse ? padPlay.end - into : padPlay.start + into };
  }
  return { transport: currentTransport(), step: clock.running ? clock.positionStep() : 0, songSec: song.position(), padPlayhead };
}

// ---------- export ----------
/** Exactly what the loop plays (no metronome), rendered `loops` times plus up to 2 s of ring-out. 48 kHz. */
export async function renderPreview(opts: { loops: number }): Promise<AudioBuffer> {
  const buffer = await renderSnapshot(snapshot, (id) => buffers.get(id), { loops: opts.loops, tailSec: 2 }, (pad) => ensureReversed(buffers, pad));
  const loopSec = opts.loops * loopSteps(snapshot) * stepDur(snapshot.bpm);
  const keep = trimmedLength(buffer, loopSec);
  if (keep === buffer.length) return buffer;
  const out = new AudioBuffer({ length: keep, sampleRate: EXPORT_RATE, numberOfChannels: buffer.numberOfChannels });
  for (let c = 0; c < buffer.numberOfChannels; c++) out.getChannelData(c).set(buffer.getChannelData(c).subarray(0, keep));
  return out;
}

// ---------- self-test access (used only by engine/diag) ----------
export function diagAccess(): {
  ctx: AudioContext;
  input: GainNode;
  clock: Clock;
  sink: LiveSink;
  getBuffer: (id: string) => AudioBuffer | undefined;
  getSnapshot: () => EngineSnapshot;
} {
  if (!ctx) throw new Error('Engine not started');
  return { ctx, input: master.input, clock, sink, getBuffer: (id) => buffers.get(id), getSnapshot: () => snapshot };
}
