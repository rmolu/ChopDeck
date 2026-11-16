// PURE note edits (PLAN.md §7.2). The drum rack and the piano roll both edit a channel's note list
// through these functions and nothing else, so the two views can never disagree.
//
// Rules kept by every function here:
//   - at most one note starts on a given step;
//   - notes never overlap (a note ends where the next one starts, at the latest);
//   - every note stays inside the bar (step 0–15, step + len ≤ 16).
import { EXTRA_CHANNELS, GROOVES, KITS, MAX_CHANNELS, grooveNotes, grooveVelocities } from './grooves';
import { PATTERN_IDS, type Channel, type Note, type PatternId, type Project } from './schema';

export const STEPS = 16;
export const DEFAULT_VELOCITY = 100;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const byStep = (a: Note, b: Note): number => a.step - b.step;

let idCounter = 0;
/** A new note ID, unique within this browser session and across reloads. */
export const newNoteId = (): string => `n${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** The shortest note, in steps. */
export const MIN_LEN = 0.25;
const EPS = 1e-3;
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
const sameStep = (a: number, b: number): boolean => Math.abs(a - b) < EPS;
/** Snap a position or length to a grid (in steps): 1 for 16ths, 4/3 and 2/3 for the triplet grids. */
export const snapTo = (v: number, grid: number): number => round6(Math.round(v / grid + 1e-9) * grid);
export const snapDown = (v: number, grid: number): number => round6(Math.floor(v / grid + 1e-6) * grid);

/**
 * Put `note` into the list. It wins: a note already starting on its step is replaced, an earlier
 * note that would run into it is shortened, and it is shortened itself to stop at the next note.
 * `poly` (instrument channels, which play chords): those rules apply per pitch, so notes of
 * different pitches can share a step and overlap.
 */
function place(notes: Note[], note: Note, poly = false): Note[] {
  const step = clamp(round6(note.step), 0, STEPS - MIN_LEN);
  const pitch = clamp(Math.round(note.pitch), 0, 127);
  const rival = (n: Note): boolean => !poly || n.pitch === pitch;
  const others = notes.filter((n) => n.id !== note.id && !(rival(n) && sameStep(n.step, step)));
  const next = others.filter((n) => rival(n) && n.step > step).sort(byStep)[0];
  const room = round6((next ? next.step : STEPS) - step);
  const placed: Note = { ...note, step, len: clamp(round6(note.len), Math.min(MIN_LEN, room), room), pitch, vel: clamp(Math.round(note.vel), 1, 127) };
  return [...others.map((n) => (rival(n) && n.step < step && n.step + n.len > step + EPS ? { ...n, len: round6(step - n.step) } : n)), placed].sort(byStep);
}

/** The (first) note starting inside this 16th step. */
export const noteAt = (notes: Note[], step: number): Note | undefined => notes.find((n) => Math.floor(n.step + EPS) === step);

/** Rack click: off -> a new note at the channel's root, one step long, velocity 100. On -> every note starting in that step is removed. */
export function toggleStep(notes: Note[], step: number, root: number, id: string = newNoteId(), poly = false): Note[] {
  if (noteAt(notes, step)) return notes.filter((n) => Math.floor(n.step + EPS) !== step);
  return place(notes, { id, step, len: 1, pitch: root, vel: DEFAULT_VELOCITY }, poly);
}

export function setVelocity(notes: Note[], id: string, vel: number): Note[] {
  const v = clamp(Math.round(vel), 1, 127);
  if (!notes.some((n) => n.id === id && n.vel !== v)) return notes; // nothing changes: no undo step
  return notes.map((n) => (n.id === id ? { ...n, vel: v } : n));
}

/** Velocity view: set the velocity of the notes on this step, or add a note there if the step is empty. */
export function setStepVelocity(notes: Note[], step: number, vel: number, root: number, id: string = newNoteId(), poly = false): Note[] {
  const v = clamp(Math.round(vel), 8, 127);
  const here = notes.filter((n) => Math.floor(n.step + EPS) === step);
  if (here.length === 0) return place(notes, { id, step, len: 1, pitch: root, vel: v }, poly);
  return here.reduce((list, n) => setVelocity(list, n.id, v), notes);
}

/** Piano-roll click on empty space. A note already starting there keeps its velocity and ID. */
export function drawNote(notes: Note[], step: number, pitch: number, len: number, id: string = newNoteId(), poly = false): Note[] {
  const existing = notes.find((n) => sameStep(n.step, step) && (!poly || n.pitch === pitch));
  return place(notes, { id: existing?.id ?? id, step, len, pitch, vel: existing?.vel ?? DEFAULT_VELOCITY }, poly);
}

/** Move a note in time and/or pitch. A note already starting at the destination is replaced. */
export function moveNote(notes: Note[], id: string, step: number, pitch: number, poly = false): Note[] {
  const note = notes.find((n) => n.id === id);
  if (!note) return notes;
  const to = clamp(round6(step), 0, STEPS - MIN_LEN);
  const p = clamp(Math.round(pitch), 0, 127);
  if (sameStep(to, note.step) && p === note.pitch) return notes;
  return place(notes, { ...note, step: to, pitch: p }, poly);
}

/** Change a note's length. It stops at the next note and at the end of the bar. */
export function resizeNote(notes: Note[], id: string, len: number, poly = false): Note[] {
  const note = notes.find((n) => n.id === id);
  if (!note) return notes;
  const next = place(notes, { ...note, len }, poly);
  return sameStep(next.find((n) => n.id === id)!.len, note.len) ? notes : next;
}

export function transpose(notes: Note[], id: string, semitones: number, poly = false): Note[] {
  const note = notes.find((n) => n.id === id);
  if (!note) return notes;
  const pitch = clamp(note.pitch + semitones, 0, 127);
  if (pitch === note.pitch) return notes;
  return poly ? place(notes, { ...note, pitch }, true) : notes.map((n) => (n.id === id ? { ...n, pitch } : n));
}

export function deleteNote(notes: Note[], id: string): Note[] {
  return notes.some((n) => n.id === id) ? notes.filter((n) => n.id !== id) : notes;
}

export const clearPattern = (notes: Note[]): Note[] => (notes.length ? [] : notes);

// ---- what the drum rack shows (a view of the same list) ----
export interface StepView {
  /** 0 = off, otherwise the velocity of the note starting here. */
  vel: number;
  /** The note starting here, if any. */
  pitch: number | null;
  /** A longer note that started earlier is still sounding on this step. */
  covered: boolean;
  /** The step holds more than its one lit note: a chord, or notes on a triplet grid. */
  extra: boolean;
}

export function rackView(notes: Note[]): StepView[] {
  const view: StepView[] = Array.from({ length: STEPS }, () => ({ vel: 0, pitch: null, covered: false, extra: false }));
  for (const n of notes) {
    const at = Math.min(STEPS - 1, Math.floor(n.step + EPS));
    const cell = view[at];
    // More than one note in the step (a chord or a triplet roll), or a note that is off the 16th grid.
    if (cell.vel > 0 || !sameStep(n.step, at)) cell.extra = true;
    if (n.vel > cell.vel) cell.vel = n.vel;
    if (cell.pitch === null) cell.pitch = n.pitch;
    for (let k = at + 1; k < n.step + n.len - EPS && k < STEPS; k++) view[k].covered = true;
  }
  return view;
}

/** Instrument channels play chords. */
export const isPoly = (ch: Pick<Channel, 'instrument'>): boolean => ch.instrument !== null;
export const drumCount = (p: Pick<Project, 'channels'>): number => p.channels.filter((c) => !isPoly(c)).length;

// ---- whole-project edits ----
const editChannel = (p: Project, index: number, change: (c: Channel) => Channel): Project => {
  const ch = p.channels[index];
  if (!ch) return p;
  const next = change(ch);
  return next === ch ? p : { ...p, channels: p.channels.map((c, i) => (i === index ? next : c)) };
};

/** Edit the notes of one channel in the pattern that is currently selected. */
export function editNotes(p: Project, channelIndex: number, change: (notes: Note[], channel: Channel) => Note[]): Project {
  return editChannel(p, channelIndex, (ch) => {
    const notes = ch.patterns[p.variation];
    const next = change(notes, ch);
    return next === notes ? ch : { ...ch, patterns: { ...ch.patterns, [p.variation]: next } };
  });
}

export const setChannel = (p: Project, channelIndex: number, patch: Partial<Pick<Channel, 'vol' | 'mute' | 'root' | 'play' | 'instrument' | 'sampleName'>>): Project =>
  editChannel(p, channelIndex, (ch) => ((Object.keys(patch) as (keyof typeof patch)[]).some((k) => ch[k] !== patch[k]) ? { ...ch, ...patch } : ch));

/** A groove rewrites the notes of channels 1–5 in all four patterns. Sounds are untouched. */
export function applyGroove(p: Project, grooveId: string): Project {
  const groove = GROOVES.find((g) => g.id === grooveId);
  if (!groove) return p;
  const velocities = grooveVelocities(groove.rows);
  return {
    ...p,
    groove: groove.id,
    channels: p.channels.map((ch, ci) => {
      if (ci >= 5 || isPoly(ch)) return ch;
      const patterns = {} as Record<PatternId, Note[]>;
      for (const id of PATTERN_IDS) patterns[id] = grooveNotes(velocities[id][ci], id, ci, ch.root);
      return { ...ch, patterns };
    }),
  };
}

/** A kit rewrites the sounds of channels 1–5, except ones the user swapped. Notes are untouched. */
export function applyKit(p: Project, kitId: string): Project {
  const kit = KITS.find((k) => k.id === kitId);
  if (!kit) return p;
  return {
    ...p,
    kit: kit.id,
    channels: p.channels.map((ch, ci) => {
      const sound = kit.sounds[ci];
      if (!sound || ch.custom || isPoly(ch)) return ch;
      return { ...ch, sound: { kind: 'kit' as const, soundId: sound.soundId }, sampleName: sound.sampleName };
    }),
  };
}

export const MAX_INSTRUMENTS = 4;

const emptyChannel = (id: string, name: string, soundId: string, sampleName: string, instrument: string | null): Channel => ({
  id,
  name,
  sound: { kind: 'kit', soundId },
  sampleName,
  custom: false,
  vol: 0.8,
  mute: false,
  root: 60,
  play: 'oneshot',
  instrument,
  patterns: { A: [], B: [], C: [], D: [] },
});

/** "+ Add channel": Clap, then Open hat, up to seven drum channels. Drum channels stay in front of instruments. */
export function addChannel(p: Project): Project {
  const drums = p.channels.filter((c) => !isPoly(c));
  if (drums.length >= MAX_CHANNELS) return p;
  const extra = EXTRA_CHANNELS.find((x) => !p.channels.some((c) => c.id === x.id));
  if (!extra) return p;
  return { ...p, channels: [...drums, emptyChannel(extra.id, extra.name, extra.soundId, extra.sampleName, null), ...p.channels.filter(isPoly)] };
}

/** "+ Add instrument": a channel played by a built-in instrument, up to four. */
export function addInstrument(p: Project, preset: { id: string; name: string }): Project {
  const used = p.channels.filter(isPoly);
  if (used.length >= MAX_INSTRUMENTS) return p;
  let n = 1;
  while (p.channels.some((c) => c.id === `ch-inst-${n}`)) n++;
  return { ...p, channels: [...p.channels, emptyChannel(`ch-inst-${n}`, `Instrument ${n}`, 'inst.none@1', preset.name, preset.id)] };
}

/** Remove an instrument channel and its notes. Drum channels cannot be removed. */
export function removeInstrument(p: Project, channelIndex: number): Project {
  const ch = p.channels[channelIndex];
  return ch && isPoly(ch) ? { ...p, channels: p.channels.filter((_, i) => i !== channelIndex) } : p;
}

/** Swap: a channel plays the user's own sample. Kits no longer change it. Notes are untouched. */
export function swapSound(p: Project, channelIndex: number, audioId: string, fileName: string): Project {
  return editChannel(p, channelIndex, (ch) => ({ ...ch, sound: { kind: 'user' as const, audioId }, sampleName: fileName, custom: true }));
}

export const hasAnyDrumNotes = (p: Project): boolean => p.channels.some((ch) => PATTERN_IDS.some((id) => ch.patterns[id].length > 0));

// ---- note names: MIDI 60 is shown as "C5", as in the prototype ----
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (pitch: number): string => `${NAMES[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12)}`;
