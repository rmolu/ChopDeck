// PURE edits of the recorded performance (PLAN.md §6.7, README "Performance panel").
// Recording and the Quantize button share their rules with the engine's recorder.
import { mergeNotes, quantizeNotes, RECORD_VELOCITY } from '../engine/recorder';
import type { PerfNote, Project } from './schema';
import { MAX_PERF_NOTES } from './validate';

export { mergeNotes, quantizeNotes };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

export const loopLength = (p: Pick<Project, 'perfBars'>): number => p.perfBars * 16;

let idCounter = 0;
export const newPerfId = (): string => `p${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** Click on the grid: a note one grid step long (one 16th when quantize is Off), velocity 100. */
export function drawPerfNote(notes: PerfNote[], lane: number, at: number, grid: number | null, total: number, id: string = newPerfId()): { notes: PerfNote[]; id: string } | null {
  if (notes.length >= MAX_PERF_NOTES) return null;
  const g = grid ?? 1;
  const start = clamp(Math.floor(at / g) * g, 0, total - g);
  return { notes: [...notes, { id, lane: clamp(lane, 0, 7), start, len: g, vel: RECORD_VELOCITY }], id };
}

/** Drag: move in time and lane. Snaps to the grid when quantize is on. The note stays inside the loop. */
export function movePerfNote(notes: PerfNote[], id: string, start: number, lane: number, grid: number | null, total: number): PerfNote[] {
  const note = notes.find((n) => n.id === id);
  if (!note) return notes;
  const snapped = grid ? Math.round(start / grid) * grid : round3(start);
  const s = clamp(snapped, 0, Math.max(0, total - note.len));
  const l = clamp(Math.round(lane), 0, 7);
  return s === note.start && l === note.lane ? notes : notes.map((n) => (n.id === id ? { ...n, start: s, lane: l } : n));
}

export function setPerfLength(notes: PerfNote[], id: string, len: number, grid: number | null, total: number): PerfNote[] {
  const note = notes.find((n) => n.id === id);
  if (!note) return notes;
  const l = round3(clamp(len, grid ?? 0.5, Math.max(grid ?? 0.5, total - note.start)));
  return l === note.len ? notes : notes.map((n) => (n.id === id ? { ...n, len: l } : n));
}

export function setPerfVelocity(notes: PerfNote[], id: string, vel: number): PerfNote[] {
  const v = clamp(Math.round(vel), 1, 127);
  return notes.map((n) => (n.id === id && n.vel !== v ? { ...n, vel: v } : n));
}

export const deletePerfNote = (notes: PerfNote[], id: string): PerfNote[] => (notes.some((n) => n.id === id) ? notes.filter((n) => n.id !== id) : notes);

/** "Bar 2 · Beat 3 · 1.5" */
export function perfPosition(start: number): string {
  return `Bar ${Math.floor(start / 16) + 1} · Beat ${(Math.floor(start / 4) % 4) + 1} · ${Number(((start % 4) + 1).toFixed(2))}`;
}

/** Move several notes together by the same amount in time and lane; the group stays inside the loop and the eight lanes. */
export function movePerfNotes(notes: PerfNote[], ids: string[], dStart: number, dLane: number, total: number): PerfNote[] {
  const group = notes.filter((n) => ids.includes(n.id));
  if (group.length === 0) return notes;
  const d = clamp(dStart, -Math.min(...group.map((n) => n.start)), total - Math.max(...group.map((n) => n.start + n.len)));
  const dl = clamp(Math.round(dLane), -Math.min(...group.map((n) => n.lane)), 7 - Math.max(...group.map((n) => n.lane)));
  if (Math.abs(d) < 1e-6 && dl === 0) return notes;
  return notes.map((n) => (ids.includes(n.id) ? { ...n, start: round3(n.start + d), lane: n.lane + dl } : n));
}

/** Make several notes longer or shorter by the same amount. */
export function resizePerfNotes(notes: PerfNote[], ids: string[], dLen: number, min: number, total: number): PerfNote[] {
  return notes.map((n) => (ids.includes(n.id) ? { ...n, len: round3(clamp(n.len + dLen, min, Math.max(min, total - n.start))) } : n));
}
