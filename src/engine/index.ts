// Public API of the audio engine (PLAN.md §6.8) — Milestone 0 subset.
// The engine imports nothing from the UI or the store.
import { BufferRegistry, decodedBytes } from './buffers';
import { Clock } from './clock';
import { CUT_FADE, EXPORT_RATE, STOP_FADE } from './constants';
import { buildMaster, type Master } from './context';
import { generateSound, isGeneratedSound, SYNTH_RATE } from './drums/synth';
import { createLiveSink, type LiveSink } from './liveSink';
import { semitoneRatio, stepDur, velGain, volGain } from './math';
import { renderSnapshot, trimmedLength } from './render';
import { loopSteps } from './timeline';
import type { EngineSnapshot, Voice } from './types';
import { padVoiceParams } from './voices/dispatch';
import { startDrumVoice } from './voices/drumVoice';
import { startPadVoice } from './voices/padVoice';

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
let snapshot: EngineSnapshot = EMPTY;
let interrupted = false;
let hasRun = false;
const buffers = new BufferRegistry();

let nextTriggerId = 1;
const held = new Map<number, { voice: Voice; releaseSec: number; sustained: boolean }>();
const livePadVoices = new Map<Voice, number>(); // voice -> pad index
const liveDrumVoices = new Map<number, Voice>(); // channel -> voice

// ---------- events ----------
type EventMap = {
  transport: { transport: 'idle' | 'loop' };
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
  const env = { ctx, dest: master.input, getBuffer: (id: string) => buffers.get(id) };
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

function interrupt(reason: string): void {
  interrupted = ctx?.state !== 'running';
  if (clock.running) clock.stop();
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
    throw new Error('This file could not be read as audio. Try a WAV or MP3 file.');
  }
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
  snapshot = s;
}

// ---------- live triggers ----------
/** Start a chop now. Returns a unique trigger ID; pass it to padUp to end exactly this press. */
export function padDown(i: number): number {
  const id = nextTriggerId++;
  if (!ctx) return id;
  const pad = snapshot.pads[i];
  const buffer = pad?.ready ? buffers.get(pad.audioId) : undefined;
  if (!pad || !buffer) return id;
  const now = ctx.currentTime;
  // Overlap off: a new pad cuts every other pad. The same pad always restarts.
  for (const [voice, index] of livePadVoices) {
    if (!snapshot.padOverlap || index === i) voice.release(now, CUT_FADE);
  }
  if (!snapshot.padOverlap) sink.releaseKind('pad', CUT_FADE);
  const params = padVoiceParams(pad, snapshot.bpm, LIVE_VELOCITY);
  const voice = startPadVoice(ctx, master.input, buffer, { ...params, time: now, endTime: null, cutTime: null });
  livePadVoices.set(voice, i);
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
  silenceLive(STOP_FADE);
  if (wasRunning) emit('transport', { transport: 'idle' });
}

export function drumHit(channel: number, pitch?: number): void {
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
    endTime: null,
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
  clock.start();
  emit('transport', { transport: 'loop' });
}

export function loopStop(): void {
  if (!ctx || !clock.running) return;
  clock.stop();
  emit('transport', { transport: 'idle' });
}

export function getPosition(): { transport: 'idle' | 'loop'; step: number } {
  if (!ctx || !clock.running) return { transport: 'idle', step: 0 };
  return { transport: 'loop', step: clock.positionStep() };
}

// ---------- export ----------
/** Exactly what the loop plays (no metronome), rendered `loops` times plus up to 2 s of ring-out. 48 kHz. */
export async function renderPreview(opts: { loops: number }): Promise<AudioBuffer> {
  const buffer = await renderSnapshot(snapshot, (id) => buffers.get(id), { loops: opts.loops, tailSec: 2 });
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
