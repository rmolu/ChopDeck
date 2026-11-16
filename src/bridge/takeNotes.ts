// Drum hits and instrument notes played while a take is being recorded. Like pad notes, they are
// held here until the take ends and then written into the pattern as part of the same undo step.
import * as engine from '../engine';
import { addNotes, editNotes, HALF, isPoly, newNoteId, STEPS } from '../model/patterns';
import type { Note, Project } from '../model/schema';
import { gridSteps } from './snapshot';

interface Played {
  channel: number;
  /** Position in the take, in steps. */
  at: number;
  pitch: number;
  vel: number;
  len: number | null;
  rawStart: number;
}

let played: Played[] = [];

/** Call when a drum or instrument note is played by hand. Returns a handle for `recordNoteEnd`, or null if nothing is being recorded. */
export function recordNoteStart(channel: number, pitch: number, vel = 100): Played | null {
  const at = engine.recPosition();
  if (at === null) return null;
  const note: Played = { channel, at, pitch, vel, len: null, rawStart: engine.recPosition(false) ?? at };
  played.push(note);
  return note;
}

/** The key was let go: the note gets its length (at least one grid cell). */
export function recordNoteEnd(note: Played | null, grid: number): void {
  if (!note || note.len !== null) return;
  const end = engine.recPosition(false);
  const held = end === null ? grid : end - note.rawStart;
  note.len = Math.max(grid, Math.round(held / grid) * grid);
}

export const takeNoteCount = (): number => played.length;
export function discardTakeNotes(): void {
  played = [];
}

/** Write everything played during the take into the current pattern. The pattern repeats under the take, so positions wrap. */
export function commitTakeNotes(p: Project): Project {
  const list = played;
  played = [];
  if (list.length === 0) return p;
  const grid = gridSteps(p.quantize);
  const span = p.repeatHalf ? HALF : STEPS;
  let next = p;
  const channels = [...new Set(list.map((n) => n.channel))];
  for (const ci of channels) {
    const ch = next.channels[ci];
    if (!ch) continue;
    const poly = isPoly(ch);
    const added: Note[] = list
      .filter((n) => n.channel === ci)
      .map((n) => ({ id: newNoteId(), step: n.at % span, len: poly || ch.play === 'hold' ? (n.len ?? grid) : Math.min(1, Math.max(grid, 1 / 6)), pitch: n.pitch, vel: n.vel }));
    next = editNotes(next, ci, (notes) => addNotes(notes, added, poly));
  }
  return next;
}
