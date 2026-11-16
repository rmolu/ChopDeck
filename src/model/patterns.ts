// PURE note edits (PLAN.md §7.2). The drum rack and the piano roll both edit a channel's note list
// through these functions and nothing else, so the two views can never disagree.
//
// Rules kept by every function here:
//   - at most one note starts on a given step;
//   - notes never overlap (a note ends where the next one starts, at the latest);
//   - every note stays inside the bar (step 0–15, step + len ≤ 16).
import { EXTRA_CHANNELS, GROOVES, KITS, MAX_CHANNELS, grooveNotes, grooveVelocities } from './grooves';
import { PATTERN_IDS, type Channel, type Note, type PatternId, type Project } from './schema';

/** A pattern is four bars. Notes never cross the middle (step 32), so bars 1–2 can repeat on their own. */
export const STEPS = 64;
export const HALF = 32;
const regionEnd = (step: number): number => (step < HALF - 1e-3 ? HALF : STEPS);
export const DEFAULT_VELOCITY = 100;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const byStep = (a: Note, b: Note): number => a.step - b.step;

let idCounter = 0;
/** A new note ID, unique within this browser session and across reloads. */
export const newNoteId = (): string => `n${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** The shortest note, in steps. */
export const MIN_LEN = 1 / 6;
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
  const limit = regionEnd(step);
  const next = others.filter((n) => rival(n) && n.step > step && n.step < limit).sort(byStep)[0];
  const room = round6((next ? next.step : limit) - step);
  const placed: Note = { ...note, step, len: clamp(round6(note.len), Math.min(MIN_LEN, room), room), pitch, vel: clamp(Math.round(note.vel), 1, 127) };
  return [...others.map((n) => (rival(n) && n.step < step && n.step + n.len > step + EPS ? { ...n, len: round6(step - n.step) } : n)), placed].sort(byStep);
}

const inCell = (n: Note, start: number, grid: number): boolean => n.step >= start - EPS && n.step < start + grid - EPS;

/** The (first) note starting inside this 16th step. */
export const noteAt = (notes: Note[], step: number): Note | undefined => notes.find((n) => inCell(n, step, 1));

/**
 * Rack click on the cell that starts at `start` and is `grid` steps wide: empty -> a new note at the
 * channel's root, one cell long, velocity 100. Lit -> every note starting in the cell is removed.
 */
export function toggleCell(notes: Note[], start: number, grid: number, root: number, id: string = newNoteId(), poly = false): Note[] {
  if (notes.some((n) => inCell(n, start, grid))) return notes.filter((n) => !inCell(n, start, grid));
  return place(notes, { id, step: start, len: grid, pitch: root, vel: DEFAULT_VELOCITY }, poly);
}
export const toggleStep = (notes: Note[], step: number, root: number, id: string = newNoteId(), poly = false): Note[] => toggleCell(notes, step, 1, root, id, poly);

export function setVelocity(notes: Note[], id: string, vel: number): Note[] {
  const v = clamp(Math.round(vel), 1, 127);
  if (!notes.some((n) => n.id === id && n.vel !== v)) return notes; // nothing changes: no undo step
  return notes.map((n) => (n.id === id ? { ...n, vel: v } : n));
}

/** Velocity view: set the velocity of the notes in this cell, or add a note there if the cell is empty. */
export function setStepVelocity(notes: Note[], step: number, vel: number, root: number, id: string = newNoteId(), poly = false, grid = 1): Note[] {
  const v = clamp(Math.round(vel), 8, 127);
  const here = notes.filter((n) => inCell(n, step, grid));
  if (here.length === 0) return place(notes, { id, step, len: grid, pitch: root, vel: v }, poly);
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

/** Move several notes together by the same amount. The group keeps its shape; it stops at the edges of its half of the pattern. */
export function moveNotes(notes: Note[], ids: string[], dStep: number, dPitch: number, poly = false): Note[] {
  const group = notes.filter((n) => ids.includes(n.id));
  if (group.length === 0 || (Math.abs(dStep) < EPS && dPitch === 0)) return notes;
  const lo = Math.min(...group.map((n) => n.step));
  const hi = Math.max(...group.map((n) => n.step + n.len));
  const from = lo < HALF - EPS ? 0 : HALF;
  const to = hi > HALF + EPS ? STEPS : HALF;
  const d = clamp(dStep, from - lo, to - hi);
  const dp = clamp(dPitch, -Math.min(...group.map((n) => n.pitch)), 127 - Math.max(...group.map((n) => n.pitch)));
  return group.reduce((list, n) => place(list, { ...n, step: n.step + d, pitch: n.pitch + dp }, poly), notes.filter((n) => !ids.includes(n.id)));
}

/** Add ready-made notes (paste). Each one follows the usual rules as it lands. */
export const addNotes = (notes: Note[], added: Note[], poly = false): Note[] => added.reduce((list, n) => place(list, n, poly), notes);

export function deleteNotes(notes: Note[], ids: string[]): Note[] {
  return notes.some((n) => ids.includes(n.id)) ? notes.filter((n) => !ids.includes(n.id)) : notes;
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

/** What the rack shows for `count` cells of `grid` steps each, starting at step `from`. */
export function rackCells(notes: Note[], from: number, count: number, grid: number): StepView[] {
  const view: StepView[] = Array.from({ length: count }, () => ({ vel: 0, pitch: null, covered: false, extra: false }));
  for (const n of notes) {
    const at = Math.floor((n.step - from) / grid + EPS);
    const end = (n.step + n.len - from) / grid;
    if (at >= 0 && at < count) {
      const cell = view[at];
      // More than one note in the cell (a chord or a roll), or a note that is off this grid.
      if (cell.vel > 0 || !sameStep(n.step, from + at * grid)) cell.extra = true;
      if (n.vel > cell.vel) cell.vel = n.vel;
      if (cell.pitch === null) cell.pitch = n.pitch;
    }
    for (let k = Math.max(0, at + 1); k < end - EPS && k < count; k++) view[k].covered = true;
  }
  return view;
}
/** The first bar on the 16th grid. */
export const rackView = (notes: Note[]): StepView[] => rackCells(notes, 0, 16, 1);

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

export const setChannel = (p: Project, channelIndex: number, patch: Partial<Pick<Channel, 'vol' | 'mute' | 'root' | 'play' | 'instrument' | 'sampleName' | 'name'>>): Project =>
  editChannel(p, channelIndex, (ch) => ((Object.keys(patch) as (keyof typeof patch)[]).some((k) => ch[k] !== patch[k]) ? { ...ch, ...patch } : ch));

/** Grooves and kits are written for these five channels, found by ID so deleting or adding channels never mixes them up. */
export const CORE_IDS = ['ch-kick', 'ch-snare', 'ch-hat', 'ch-perc', 'ch-808'];
const CORE_NAMES = ['Kick', 'Snare', 'Hi-hat', 'Perc', '808'];

/** Each drum has its own key for good (Z X C V B N M), whatever else is deleted or added. */
export const DRUM_KEY_IDS = [...CORE_IDS, ...EXTRA_CHANNELS.map((x) => x.id)];
export const DRUM_KEY_LABELS = ['Z', 'X', 'C', 'V', 'B', 'N', 'M'];
export const drumKeyLabel = (channelId: string): string => DRUM_KEY_LABELS[DRUM_KEY_IDS.indexOf(channelId)] ?? '';
/** Which channel (index) a drum key plays, or -1 if that drum was deleted. */
export const channelForDrumKey = (p: Pick<Project, 'channels'>, slot: number): number => p.channels.findIndex((c) => c.id === DRUM_KEY_IDS[slot]);

/** A groove rewrites the notes of the five core channels in all four patterns. Sounds are untouched. */
export function applyGroove(p: Project, grooveId: string): Project {
  const groove = GROOVES.find((g) => g.id === grooveId);
  if (!groove) return p;
  const velocities = grooveVelocities(groove.rows);
  return {
    ...p,
    groove: groove.id,
    channels: p.channels.map((ch) => {
      const row = CORE_IDS.indexOf(ch.id);
      if (row < 0) return ch;
      const patterns = {} as Record<PatternId, Note[]>;
      for (const id of PATTERN_IDS) patterns[id] = grooveNotes(velocities[id][row], id, row, ch.root, p.repeatHalf ? 2 : 4);
      return { ...ch, patterns };
    }),
  };
}

/** A kit rewrites the sounds of the five core channels, except ones the user swapped. Notes are untouched. */
export function applyKit(p: Project, kitId: string): Project {
  const kit = KITS.find((k) => k.id === kitId);
  if (!kit) return p;
  return {
    ...p,
    kit: kit.id,
    channels: p.channels.map((ch) => {
      const sound = kit.sounds[CORE_IDS.indexOf(ch.id)];
      if (!sound || ch.custom) return ch;
      return { ...ch, sound: { kind: 'kit' as const, soundId: sound.soundId }, sampleName: sound.sampleName };
    }),
  };
}

/**
 * "Repeat bars 1–2" switch. Turning it off opens bars 3–4 for editing: any channel whose bars 3–4
 * are empty starts with a copy of its bars 1–2, so nothing changes until you edit. Turning it on
 * again keeps what is in bars 3–4 but stops playing it.
 */
export function setRepeatHalf(p: Project, on: boolean): Project {
  if (p.repeatHalf === on) return p;
  if (on) return { ...p, repeatHalf: true };
  return {
    ...p,
    repeatHalf: false,
    channels: p.channels.map((ch) => {
      const patterns = { ...ch.patterns };
      for (const id of PATTERN_IDS) {
        const notes = patterns[id];
        if (notes.some((n) => n.step >= HALF)) continue;
        patterns[id] = [...notes, ...notes.map((n) => ({ ...n, id: `${n.id}~r`, step: round6(n.step + HALF) }))];
      }
      return { ...ch, patterns };
    }),
  };
}

/** Right-click on a channel's light: hear only this channel. If it already is the only one on, switch everything back on. */
export function soloChannel(p: Project, index: number): Project {
  if (!p.channels[index]) return p;
  const alone = p.channels.every((c, i) => (i === index ? !c.mute : c.mute));
  return { ...p, channels: p.channels.map((c, i) => ({ ...c, mute: alone ? false : i !== index })) };
}

/** Delete a channel and its notes. The last channel cannot be deleted. */
export function removeChannel(p: Project, index: number): Project {
  return p.channels[index] && p.channels.length > 1 ? { ...p, channels: p.channels.filter((_, i) => i !== index) } : p;
}

export function renameChannel(p: Project, index: number, raw: string): Project {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, 24);
  return name ? setChannel(p, index, { name }) : p;
}

/** Choosing another pattern (A–D) also brings up that pattern's performance. */
export function switchVariation(p: Project, variation: PatternId): Project {
  if (p.variation === variation) return p;
  return { ...p, variation, perfNotes: p.perfStash[variation] ?? [], perfStash: { ...p.perfStash, [p.variation]: p.perfNotes, [variation]: [] } };
}
/** The performance of any pattern, selected or not. */
export const perfNotesOf = (p: Pick<Project, 'variation' | 'perfNotes' | 'perfStash'>, id: PatternId): Project['perfNotes'] => (id === p.variation ? p.perfNotes : (p.perfStash[id] ?? []));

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

/**
 * "+ Add channel": first brings back any of the five core channels that were deleted (with the
 * current kit's sound), then Clap, then Open hat. Up to seven drum channels, kept in front of instruments.
 */
export function addChannel(p: Project): Project {
  const drums = p.channels.filter((c) => !isPoly(c));
  if (drums.length >= MAX_CHANNELS) return p;
  const has = (id: string): boolean => p.channels.some((c) => c.id === id);
  const kit = KITS.find((k) => k.id === p.kit) ?? KITS[0];
  const core = CORE_IDS.findIndex((id) => !has(id));
  let added: Channel | null = null;
  if (core >= 0) added = { ...emptyChannel(CORE_IDS[core], CORE_NAMES[core], kit.sounds[core].soundId, kit.sounds[core].sampleName, null), play: core === 4 ? 'hold' : 'oneshot' };
  else {
    const extra = EXTRA_CHANNELS.find((x) => !has(x.id));
    if (extra) added = emptyChannel(extra.id, extra.name, extra.soundId, extra.sampleName, null);
  }
  if (!added) return p;
  // Core channels go back in their usual order; extras go after the drums.
  const order = [...CORE_IDS, ...EXTRA_CHANNELS.map((x) => x.id)];
  const next = [...drums, added].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  return { ...p, channels: [...next, ...p.channels.filter(isPoly)] };
}

/** "+ Add instrument": a channel played by a built-in instrument, up to four. */
export function addInstrument(p: Project, preset: { id: string; name: string }): Project {
  const used = p.channels.filter(isPoly);
  if (used.length >= MAX_INSTRUMENTS) return p;
  let n = 1;
  while (p.channels.some((c) => c.id === `ch-inst-${n}`)) n++;
  return { ...p, channels: [...p.channels, emptyChannel(`ch-inst-${n}`, `Instrument ${n}`, 'inst.none@1', preset.name, preset.id)] };
}

/** Remove an instrument channel and its notes. */
export function removeInstrument(p: Project, channelIndex: number): Project {
  const ch = p.channels[channelIndex];
  return ch && isPoly(ch) ? removeChannel(p, channelIndex) : p;
}

/** Swap: a channel plays the user's own sample. Kits no longer change it. Notes are untouched. */
export function swapSound(p: Project, channelIndex: number, audioId: string, fileName: string): Project {
  return editChannel(p, channelIndex, (ch) => ({ ...ch, sound: { kind: 'user' as const, audioId }, sampleName: fileName, custom: true }));
}

export const hasAnyDrumNotes = (p: Project): boolean => p.channels.some((ch) => PATTERN_IDS.some((id) => ch.patterns[id].length > 0));

// ---- note names: MIDI 60 is shown as "C5", as in the prototype ----
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (pitch: number): string => `${NAMES[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12)}`;
