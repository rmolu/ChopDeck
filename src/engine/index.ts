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
import { mergeNotes, Take } from './recorder';
import { renderSnapshot, trimmedLength } from './render';
import { renderChop as renderChopFile, renderSound as renderSoundFile } from './render/files';
import { ensureReversed, pruneReversed } from './reverse';
import { SongPlayer } from './songPlayer';
import { loopSteps } from './timeline';
import type { EngineSnapshot, PerfNote, SnapshotPad, Voice } from './types';
import { padPlayback, type VoiceEnv } from './voices/dispatch';
import { detectKey as detectSamplesKey } from './key';
import { getStretched, Stretcher, syncSpeed } from './stretchCache';
import { startDrumVoice, type DrumVoice } from './voices/drumVoice';
import { startPadVoice, type PadVoice } from './voices/padVoice';
import { startSynthVoice } from './voices/synthVoice';
import { getInstrument } from './instruments/presets';

export type { EngineSnapshot, Note, PerfNote, SnapshotPad, SnapshotChannel } from './types';
export { INSTRUMENTS, getInstrument } from './instruments/presets';

const LIVE_VELOCITY = 100;

const EMPTY: EngineSnapshot = {
  bpm: 120,
  swing: 0,
  loop: true,
  metronome: false,
  padOverlap: false,
  variation: 'A',
  perfBars: 4,
  quantize: 1,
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
let stretcher: Stretcher | null = null;
let snapshot: EngineSnapshot = EMPTY;
let interrupted = false;
let hasRun = false;
const buffers = new BufferRegistry();

let nextTriggerId = 1;
const held = new Map<number, { voice: Voice; releaseSec: number; sustained: boolean }>();
const livePadVoices = new Map<PadVoice, number>(); // voice -> pad index
/** Loop pads that are switched on: pad index -> the press that started it. A loop pad keeps repeating until it is interrupted. */
const latched = new Map<number, { id: number; voice: Voice; releaseSec: number }>();
const liveDrumVoices = new Map<number, DrumVoice>(); // channel -> voice
const liveSynthVoices = new Set<Voice>(); // instrument notes played by hand
/** The most recent live chop, so the screen can show where in the song it is playing. */
let padPlay: { voice: Voice; pad: number; startedAt: number; start: number; end: number; reverse: boolean; rate: number; loops: boolean } | null = null;

export type Transport = 'idle' | 'song' | 'loop';
export type RecPhase = 'off' | 'count' | 'rec';
export type RecEndReason = 'done' | 'early' | 'cancelled' | 'discarded';

/** Most performance notes a project may hold (PLAN.md §9). */
const MAX_PERF_NOTES = 2000;
/** The take being counted in or recorded. */
let take: Take | null = null;
let recPhase: RecPhase = 'off';
/** True when the transport was started just for this recording (so cancelling the count-in stops it). */
let recStartedTransport = false;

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
  rec: { phase: RecPhase };
  recNoteOn: { triggerId: number; lane: number; start: number };
  recNoteOff: { triggerId: number; len: number };
  /** `notes` is the finished take ('done' and 'early' only; empty otherwise). */
  recEnd: { reason: RecEndReason; notes: PerfNote[]; full: boolean };
};
const listeners: { [K in keyof EventMap]: Set<(p: EventMap[K]) => void> } = {
  transport: new Set(),
  interrupted: new Set(),
  rec: new Set(),
  recNoteOn: new Set(),
  recNoteOff: new Set(),
  recEnd: new Set(),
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
    getStretched: (pad: SnapshotPad, bpm: number) => getStretched(buffers, pad, bpm),
  };
  voiceEnv = env;
  stretcher = new Stretcher(buffers, new Worker(new URL('./stretchWorker.ts', import.meta.url), { type: 'module' }));
  sink = createLiveSink(env, () => snapshot);
  const audio = ctx;
  clock = new Clock({
    now: () => audio.currentTime,
    wallNow: () => performance.now() / 1000,
    sink,
    // Windows that sound after the take ends must already contain the take's notes.
    getSnapshot: (afterTake) => (afterTake && take ? { ...snapshot, perfNotes: mergeNotes(snapshot.perfNotes, take.current()) } : snapshot),
    onInterrupt: (reason) => interrupt(reason),
    onEnd: () => emit('transport', { transport: 'idle' }),
    onTakeStart: () => setRecPhase('rec'),
    onTakeEnd: () => endTake('done'),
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
  endTake('discarded');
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
    // Tempo-synced copies that keep their pitch are made in the background.
    stretcher?.want(snapshot.pads, snapshot.bpm);
  }, 150);
}

// ---------- live triggers ----------
/** Start a chop now. Returns a unique trigger ID; pass it to padUp to end exactly this press. */
export function padDown(i: number): number {
  const id = nextTriggerId++;
  if (!ctx) return id;
  const pad = snapshot.pads[i];
  const play = pad?.ready ? padPlayback(voiceEnv, pad, snapshot.bpm, LIVE_VELOCITY) : null;
  if (!pad || !play) return id;
  const now = ctx.currentTime;
  // A loop pad that is already looping: pressing it again stops it.
  const running = latched.get(i);
  if (pad.mode === 'loop' && running && !running.voice.ended) {
    endLatch(i);
    running.voice.release(now, running.releaseSec);
    return id;
  }
  // Overlap off: a new pad cuts every other pad. The same pad always restarts.
  for (const [voice, index] of livePadVoices) {
    if (!snapshot.padOverlap || index === i) {
      endLatch(index);
      voice.release(now, CUT_FADE);
    }
  }
  if (!snapshot.padOverlap) sink.releaseKind('pad', CUT_FADE);
  const params = play;
  const voice = startPadVoice(ctx, master.input, play.buffer, { ...play, time: now, endTime: null, cutTime: null });
  livePadVoices.set(voice, i);
  padPlay = { voice, pad: i, startedAt: now, start: pad.start, end: pad.end, reverse: pad.reverse, rate: semitoneRatio(pad.pitch) * syncSpeed(pad, snapshot.bpm), loops: pad.mode === 'loop' };
  // Gate pads stop when the key is let go. Loop pads carry on until interrupted.
  if (pad.mode === 'loop') latched.set(i, { id, voice, releaseSec: params.releaseSec });
  else held.set(id, { voice, releaseSec: params.releaseSec, sustained: pad.mode === 'gate' });
  if (take) {
    const start = take.noteOn(id, i, pressTime());
    if (start !== null) emit('recNoteOn', { triggerId: id, lane: i, start });
  }
  voice.onended = () => {
    livePadVoices.delete(voice);
    held.delete(id);
    if (latched.get(i)?.voice === voice) latched.delete(i);
  };
  return id;
}

/** A looping pad is being interrupted now: forget it, and end its note in the take being recorded. */
function endLatch(pad: number): void {
  const l = latched.get(pad);
  if (!l) return;
  latched.delete(pad);
  if (take && ctx) {
    const len = take.noteOff(l.id, pressTime());
    if (len !== null) emit('recNoteOff', { triggerId: l.id, len });
  }
}
const isLatchedTrigger = (triggerId: number): boolean => [...latched.values()].some((l) => l.id === triggerId);

export function padUp(triggerId: number): void {
  if (!ctx) return;
  // Letting go of a loop pad changes nothing: it loops until it is interrupted.
  if (isLatchedTrigger(triggerId)) return;
  // The recorded note ends at key-up even if a short one-shot chop has already finished sounding.
  if (take) {
    const len = take.noteOff(triggerId, pressTime());
    if (len !== null) emit('recNoteOff', { triggerId, len });
  }
  const h = held.get(triggerId);
  if (!h) return; // an "up" with no matching "down" is ignored
  held.delete(triggerId);
  if (h.sustained) h.voice.release(ctx.currentTime, h.releaseSec);
}

/** End every held trigger now (window lost focus, etc.). The loop keeps running. */
export function releaseAll(): void {
  for (const id of [...held.keys()]) padUp(id);
  if (ctx) take?.closeAll(pressTime());
}

/**
 * When a key press really happened on the audio clock: the player presses in time with what they
 * hear, which left the engine `outputLatency` ago (limited to 0–100 ms).
 */
function pressTime(): number {
  const latency = Math.min(0.1, Math.max(0, ctx!.outputLatency || 0));
  return ctx!.currentTime - latency;
}

function silenceLive(fadeSec: number): void {
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const pad of [...latched.keys()]) endLatch(pad);
  for (const voice of [...livePadVoices.keys()]) voice.release(now, fadeSec);
  for (const voice of [...liveDrumVoices.values(), ...liveSynthVoices]) voice.release(now, fadeSec);
  held.clear();
}

/** All sounds off. */
export function panic(): void {
  if (!ctx) return;
  endTake('discarded');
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
  for (const pad of [...latched.keys()]) endLatch(pad);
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
  const preset = ch?.instrument ? getInstrument(ch.instrument) : undefined;
  if (ch && preset) {
    // Instruments: previews may overlap (a chord being built), so nothing is cut.
    const t = ctx.currentTime;
    const v = startSynthVoice(ctx, master.input, preset, {
      time: t,
      pitch: pitch ?? ch.root,
      gain: volGain(ch.vol) * velGain(LIVE_VELOCITY),
      velGain: velGain(LIVE_VELOCITY),
      endTime: t + Math.max(1, holdSteps ?? 2) * stepDur(snapshot.bpm),
      cutTime: null,
    });
    liveSynthVoices.add(v);
    v.onended = () => liveSynthVoices.delete(v);
    return;
  }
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

/** While a take is being recorded: where "now" is in it, in steps (snapped to the grid, or exact). Otherwise null. */
export function recPosition(quantized = true): number | null {
  if (!ctx || !take) return null;
  return take.positionAt(pressTime(), quantized);
}

// ---------- held instrument notes (MIDI keyboard) ----------
const heldNotes = new Map<number, { voice: Voice; releaseSec: number }>();

/** Start a note that lasts until noteOff. On a sample channel it simply plays the sample at that pitch. */
export function noteOn(channel: number, pitch: number, vel: number): number {
  const id = nextTriggerId++;
  if (!ctx) return id;
  const ch = snapshot.channels[channel];
  const preset = ch?.instrument ? getInstrument(ch.instrument) : undefined;
  if (!ch) return id;
  if (!preset) {
    drumHit(channel, pitch);
    return id;
  }
  const v = Math.min(127, Math.max(1, Math.round(vel)));
  const t = ctx.currentTime;
  const voice = startSynthVoice(ctx, master.input, preset, { time: t, pitch, gain: volGain(ch.vol) * velGain(v), velGain: velGain(v), endTime: t + 30, cutTime: null });
  heldNotes.set(id, { voice, releaseSec: Math.max(0.02, preset.amp.r) });
  liveSynthVoices.add(voice);
  voice.onended = () => {
    liveSynthVoices.delete(voice);
    heldNotes.delete(id);
  };
  return id;
}

export function noteOff(id: number): void {
  const h = heldNotes.get(id);
  if (!h || !ctx) return;
  heldNotes.delete(id);
  h.voice.release(ctx.currentTime, h.releaseSec);
}

// ---------- loop transport ----------
export function loopStart(): void {
  if (!ctx) return;
  song.pause();
  clock.start();
  emit('transport', { transport: 'loop' });
}

/** Play the loop from a given step (clicking a bar ruler). Ignored while a take is counting in or recording. */
export function loopStartAt(step: number): void {
  if (!ctx || take) return;
  song.pause();
  clock.start({ fromStep: ((Math.floor(step) % loopSteps(snapshot)) + loopSteps(snapshot)) % loopSteps(snapshot) });
  emit('transport', { transport: 'loop' });
}

export function loopStop(): void {
  if (!ctx || !clock.running) return;
  // Space during a take keeps what was played; during the count-in it cancels.
  endTake(recPhase === 'rec' ? 'early' : 'cancelled');
  clock.stop();
  stopLoopingPads();
  emit('transport', { transport: 'idle' });
}

/** True while a loop pad is switched on. */
export const isPadLooping = (): boolean => latched.size > 0;

function stopLoopingPads(): void {
  if (!ctx) return;
  for (const [pad, l] of [...latched]) {
    endLatch(pad);
    l.voice.release(ctx.currentTime, STOP_FADE);
  }
}

// ---------- recording (PLAN.md §6.7) ----------
function setRecPhase(phase: RecPhase): void {
  if (recPhase === phase) return;
  recPhase = phase;
  emit('rec', { phase });
}

/** Close the take. 'done' and 'early' hand its notes to the listener (which adds them to the project). */
function endTake(reason: RecEndReason): void {
  if (!take || !ctx) return;
  const finished = take;
  const keep = reason === 'done' || reason === 'early';
  // Keys still held get their note closed here; their sound carries on until the key is released.
  if (keep) finished.closeAll(pressTime());
  const notes = keep ? finished.current() : [];
  // The listener writes the notes into the project and syncs before the take is dropped, so the
  // clock never sees a moment without them.
  emit('recEnd', { reason, notes, full: finished.full });
  take = null;
  clock.clearTake();
  setRecPhase('off');
}

/**
 * Record button / R. Stopped: one count-in bar, then the take. Playing: the take starts at the
 * next bar line. During the take: stop recording and keep what was played. During the count-in: cancel.
 */
export function recordToggle(): void {
  if (!ctx) return;
  if (take) {
    const counting = recPhase === 'count';
    endTake(counting ? 'cancelled' : 'early');
    if (counting && recStartedTransport) {
      clock.stop();
      emit('transport', { transport: 'idle' });
    }
    return;
  }
  recStartedTransport = !clock.running;
  if (recStartedTransport) {
    song.pause();
    clock.start({ countIn: true });
    emit('transport', { transport: 'loop' });
  } else {
    clock.armTake();
  }
  const info = clock.takeInfo();
  if (!info) return;
  take = new Take({
    startTime: info.startTime,
    stepDur: info.stepDur,
    total: loopSteps(snapshot),
    q: snapshot.quantize,
    maxNotes: Math.max(0, MAX_PERF_NOTES - snapshot.perfNotes.length),
  });
  setRecPhase('count');
}

/** Leaving Sketch etc.: throw the take away. Playback is not touched. */
export function recordDiscard(): void {
  endTake('discarded');
}

export function getPosition(): {
  transport: Transport;
  step: number;
  /** Beats left in the count-in, while counting. */
  countBeatsLeft: number | null;
  songSec: number;
  /** Where the most recent live chop is in its song, while it sounds. */
  padPlayhead: { pad: number; sec: number } | null;
} {
  if (!ctx) return { transport: 'idle', step: 0, countBeatsLeft: null, songSec: 0, padPlayhead: null };
  let padPlayhead: { pad: number; sec: number } | null = null;
  if (padPlay && !padPlay.voice.ended) {
    const duration = padPlay.end - padPlay.start;
    let into = (ctx.currentTime - padPlay.startedAt) * padPlay.rate;
    if (padPlay.loops && duration > 0) into %= duration;
    into = Math.min(into, duration);
    padPlayhead = { pad: padPlay.pad, sec: padPlay.reverse ? padPlay.end - into : padPlay.start + into };
  }
  const counting = recPhase === 'count' ? clock.takeInfo() : null;
  return {
    transport: currentTransport(),
    step: clock.running ? clock.positionStep() : 0,
    countBeatsLeft: counting ? counting.beatsLeft : null,
    songSec: song.position(),
    padPlayhead,
  };
}

// ---------- export ----------
/**
 * Exactly what the loop plays (no metronome), rendered `loops` times plus up to 2 s of ring-out. 48 kHz.
 * `of` renders a given snapshot instead of the one being played (an export keeps the project it started with).
 */
export async function renderPreview(opts: { loops: number; of?: EngineSnapshot }): Promise<AudioBuffer> {
  const s = opts.of ?? snapshot;
  await stretcher?.whenReady(s.pads, s.bpm);
  const buffer = await renderSnapshot(s, (id) => buffers.get(id), { loops: opts.loops, tailSec: 2 }, (pad) => ensureReversed(buffers, pad), (pad, bpm) => getStretched(buffers, pad, bpm));
  const loopSec = opts.loops * loopSteps(s) * stepDur(s.bpm);
  const keep = trimmedLength(buffer, loopSec);
  if (keep === buffer.length) return buffer;
  const out = new AudioBuffer({ length: keep, sampleRate: EXPORT_RATE, numberOfChannels: buffer.numberOfChannels });
  for (let c = 0; c < buffer.numberOfChannels; c++) out.getChannelData(c).set(buffer.getChannelData(c).subarray(0, keep));
  return out;
}

/** One chop as a file for the export package (sound-shaping printed, no volume). Null if its audio is not loaded. */
export async function renderChop(pad: SnapshotPad, bpm: number): Promise<AudioBuffer | null> {
  await stretcher?.whenReady([pad], bpm);
  return renderChopFile(pad, bpm, { getBuffer: (id) => buffers.get(id), getReversed: (p) => ensureReversed(buffers, p), getStretched: (p, b) => getStretched(buffers, p, b) });
}

/** True while tempo-synced copies are still being made (pads play the vinyl way until they are ready). */
export const isStretching = (): boolean => stretcher?.busy ?? false;

/** Is this pad playing from its pitch-keeping copy right now? */
export function padKeepsPitch(pad: SnapshotPad, bpm: number): boolean {
  return getStretched(buffers, pad, bpm) !== undefined;
}

/** Estimate a loaded song's key ("Am", "F♯"…), or null if it cannot tell. */
export function detectKey(audioId: string): string | null {
  const mono = getMono(audioId);
  return mono ? detectSamplesKey(mono.samples, mono.sampleRate) : null;
}

/** One drum sound as a file for the export package. Null if it is not loaded. */
export async function renderSound(bufferId: string): Promise<AudioBuffer | null> {
  const buffer = buffers.get(bufferId);
  return buffer ? renderSoundFile(buffer) : null;
}

/** Length and channel count of a loaded sound. */
export function soundInfo(bufferId: string): { seconds: number; channels: number } | null {
  const b = buffers.get(bufferId);
  return b ? { seconds: b.duration, channels: b.numberOfChannels } : null;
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
