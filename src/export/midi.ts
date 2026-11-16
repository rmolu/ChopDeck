// MIDI files (PLAN.md §10). PURE: project -> bytes. Notes come from the same converter the app
// plays from (engine/timeline.ts), so MIDI lines up with the preview audio.
import { toSnapshot } from '../bridge/snapshot';
import { STEPS_PER_BAR } from '../engine/constants';
import { eventsForWindow, patternSteps } from '../engine/timeline';
import { perfNotesOf } from '../model/patterns';
import { PATTERN_IDS, type Channel, type PatternId, type Project } from '../model/schema';

export const PPQ = 480;
export const TICKS_PER_STEP = PPQ / 4;
export const BAR_TICKS = TICKS_PER_STEP * STEPS_PER_BAR;
/** Pad i is written as MIDI note 48 + i. */
export const PAD_BASE_NOTE = 48;
const DRUM_MIDI_CHANNEL = 9; // "channel 10", the General MIDI drum channel

export interface MidiNote {
  tick: number;
  dur: number;
  note: number;
  vel: number;
  channel: number;
}

/** General MIDI drum notes by channel. */
const GM_NOTES: Record<string, number> = {
  'ch-kick': 36,
  'ch-snare': 38,
  'ch-hat': 42,
  'ch-perc': 37,
  'ch-clap': 39,
  'ch-openhat': 46,
  'ch-808': 35,
};
export const gmNote = (ch: Channel, index: number): number => GM_NOTES[ch.id] ?? 36 + index;

/**
 * A channel is "pitched" if it is in Hold mode or has any note off its root in any pattern.
 * Pitched channels get their own MIDI files; all others go into the drum files. Never both.
 */
export const isPitched = (ch: Channel): boolean => !!ch.instrument || ch.play === 'hold' || PATTERN_IDS.some((id) => ch.patterns[id].some((n) => n.pitch !== ch.root));

// ---------- the file writer ----------
function varLen(value: number): number[] {
  const out = [value & 0x7f];
  let v = value >>> 7;
  while (v > 0) {
    out.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return out;
}

/** One-track Standard MIDI File with tempo and 4/4 written in, lasting exactly `lengthTicks`. */
export function writeMidi(opts: { bpm: number; lengthTicks: number; name: string; notes: MidiNote[] }): Uint8Array {
  type Ev = { tick: number; order: number; bytes: number[] };
  const events: Ev[] = [];
  // Clean values first, then make sure a note never runs into the next note on the same pitch
  // (swing can push a hit into the following one): the earlier note is shortened.
  const clean = opts.notes
    .map((n) => {
      const tick = Math.min(Math.max(0, Math.round(n.tick)), opts.lengthTicks - 1);
      return {
        tick,
        end: Math.min(opts.lengthTicks, Math.max(tick + 1, Math.round(n.tick + n.dur))),
        note: Math.min(127, Math.max(0, Math.round(n.note))),
        vel: Math.min(127, Math.max(1, Math.round(n.vel))),
        channel: n.channel,
      };
    })
    .sort((a, b) => a.tick - b.tick);
  const lastOnKey = new Map<string, (typeof clean)[number]>();
  for (const n of clean) {
    const key = `${n.channel}:${n.note}`;
    const before = lastOnKey.get(key);
    if (before && before.end > n.tick) before.end = Math.max(before.tick + 1, n.tick);
    lastOnKey.set(key, n);
  }
  for (const n of clean) {
    if (n.end <= n.tick) continue;
    events.push({ tick: n.tick, order: 1, bytes: [0x90 | n.channel, n.note, n.vel] });
    events.push({ tick: n.end, order: 0, bytes: [0x80 | n.channel, n.note, 0] }); // offs before ons on the same tick
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order || a.bytes[1] - b.bytes[1]);

  const name = [...opts.name].map((c) => c.charCodeAt(0)).filter((c) => c >= 32 && c < 127);
  const usPerQuarter = Math.round(60_000_000 / opts.bpm);
  const track: number[] = [
    0, 0xff, 0x03, ...varLen(name.length), ...name,
    0, 0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff,
    0, 0xff, 0x58, 0x04, 4, 2, 24, 8,
  ];
  let at = 0;
  for (const e of events) {
    track.push(...varLen(e.tick - at), ...e.bytes);
    at = e.tick;
  }
  track.push(...varLen(opts.lengthTicks - at), 0xff, 0x2f, 0x00);

  const u32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
  return new Uint8Array([...text('MThd'), ...u32(6), 0, 0, 0, 1, (PPQ >> 8) & 0xff, PPQ & 0xff, ...text('MTrk'), ...u32(track.length), ...track]);
}

// ---------- a small reader, used by the automatic checks ----------
export interface ParsedMidi {
  ppq: number;
  bpm: number | null;
  timeSignature: [number, number] | null;
  lengthTicks: number;
  notes: MidiNote[];
}

export function parseMidi(bytes: Uint8Array): ParsedMidi {
  const tag = (o: number): string => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (tag(0) !== 'MThd' || tag(14) !== 'MTrk') throw new Error('Not a MIDI file this reader understands');
  const ppq = (bytes[12] << 8) | bytes[13];
  let p = 22;
  let tick = 0;
  let bpm: number | null = null;
  let timeSignature: [number, number] | null = null;
  const open = new Map<string, { tick: number; vel: number }>();
  const notes: MidiNote[] = [];
  const readVar = (): number => {
    let v = 0;
    for (;;) {
      const b = bytes[p++];
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
  };
  while (p < bytes.length) {
    tick += readVar();
    const status = bytes[p++];
    if (status === 0xff) {
      const type = bytes[p++];
      const len = readVar();
      if (type === 0x51) bpm = 60_000_000 / ((bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2]);
      if (type === 0x58) timeSignature = [bytes[p], 2 ** bytes[p + 1]];
      p += len;
      if (type === 0x2f) break;
      continue;
    }
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    const note = bytes[p++];
    const vel = bytes[p++];
    const key = `${channel}:${note}`;
    if (kind === 0x90 && vel > 0) open.set(key, { tick, vel });
    else {
      const on = open.get(key);
      if (on) notes.push({ tick: on.tick, dur: tick - on.tick, note, vel: on.vel, channel });
      open.delete(key);
    }
  }
  notes.sort((a, b) => a.tick - b.tick || a.note - b.note);
  return { ppq, bpm, timeSignature, lengthTicks: tick, notes };
}

/** Drum and instrument files last as long as the pattern plays before repeating: 2 bars, or 4 with the repeat switch off. */
export const patternBars = (project: Pick<Project, 'repeatHalf'>): number => (project.repeatHalf ? 2 : 4);
const patternTicks = (project: Project): number => patternBars(project) * BAR_TICKS;

// ---------- project -> notes ----------
export interface MidiOptions {
  /** true = notes exactly on the grid; false = swing baked into note positions (matches the preview). */
  straight: boolean;
}

interface PatternNote {
  channel: number;
  tick: number;
  /** Where the note ends if it is written at its drawn length. */
  endTick: number;
  pitch: number;
  vel: number;
}

/** Every note of one pattern, timed by the app's own converter. Muted channels are included. */
function patternNotes(project: Project, pattern: PatternId, opts: MidiOptions): PatternNote[] {
  const s = toSnapshot({ ...project, variation: pattern, swing: opts.straight ? 0 : project.swing, perfNotes: [] });
  s.channels = s.channels.map((c) => ({ ...c, mute: false }));
  const out: PatternNote[] = [];
  const len = patternSteps(s);
  for (let w = 0; w < len; w++) {
    for (const e of eventsForWindow(s, w, { includePerformance: false, includeClick: false })) {
      if (e.kind !== 'drum') continue;
      const drawn = s.channels[e.channel].notes.find((n) => n.id === e.noteId)!;
      const end = Math.min(drawn.step + drawn.len, e.cutStep ?? len, len);
      out.push({ channel: e.channel, tick: Math.round(e.tStep * TICKS_PER_STEP), endTick: Math.round(end * TICKS_PER_STEP), pitch: e.pitch, vel: e.vel });
    }
  }
  return out;
}

/** `drums_pattern_X.mid`: every drum-type channel, General MIDI notes, each note one step long. Null if empty. */
export function drumMidi(project: Project, pattern: PatternId, opts: MidiOptions): Uint8Array | null {
  const notes = patternNotes(project, pattern, opts)
    .filter((n) => !isPitched(project.channels[n.channel]))
    .map((n) => ({ tick: n.tick, dur: TICKS_PER_STEP, note: gmNote(project.channels[n.channel], n.channel), vel: n.vel, channel: DRUM_MIDI_CHANNEL }));
  if (notes.length === 0) return null;
  return writeMidi({ bpm: project.bpm, lengthTicks: patternTicks(project), name: `Drums pattern ${pattern}`, notes });
}

/** `{channel}_pattern_X.mid` for a pitched channel: real pitches and drawn lengths. Null if empty. */
export function pitchedMidi(project: Project, channelIndex: number, pattern: PatternId, opts: MidiOptions): Uint8Array | null {
  const ch = project.channels[channelIndex];
  if (!ch || !isPitched(ch)) return null;
  const notes = patternNotes(project, pattern, opts)
    .filter((n) => n.channel === channelIndex)
    .map((n) => ({ tick: n.tick, dur: Math.max(1, n.endTick - n.tick), note: n.pitch, vel: n.vel, channel: 0 }));
  if (notes.length === 0) return null;
  return writeMidi({ bpm: project.bpm, lengthTicks: patternTicks(project), name: `${ch.name} pattern ${pattern}`, notes });
}

/** `performance_{n}bars.mid`: pad i -> note 48 + i, as recorded (never swung). Null if empty. */
export function performanceMidi(project: Project, pattern: PatternId = project.variation): Uint8Array | null {
  const total = project.perfBars * STEPS_PER_BAR;
  const notes = perfNotesOf(project, pattern)
    .filter((n) => n.start >= 0 && n.start < total)
    .map((n) => ({
      tick: Math.round(n.start * TICKS_PER_STEP),
      dur: Math.max(1, Math.round(Math.min(n.len, total - n.start) * TICKS_PER_STEP)),
      note: PAD_BASE_NOTE + n.lane,
      vel: n.vel,
      channel: 0,
    }));
  if (notes.length === 0) return null;
  return writeMidi({ bpm: project.bpm, lengthTicks: total * TICKS_PER_STEP, name: `Performance ${pattern} ${project.perfBars} bars`, notes });
}
