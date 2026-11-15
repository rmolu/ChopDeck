// Performance panel actions: editing recorded notes.
import { deletePerfNote, loopLength, movePerfNote, quantizeNotes, setPerfLength, setPerfVelocity } from '../model/performance';
import type { PerfNote, Project } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { QUANTIZE_STEPS } from './snapshot';

const update = (change: (p: Project) => Project): void => projectStore.getState().update(change);
const editNotes = (change: (notes: PerfNote[], p: Project) => PerfNote[]): void =>
  update((p) => {
    const next = change(p.perfNotes, p);
    return next === p.perfNotes ? p : { ...p, perfNotes: next };
  });

/** While a take is counting in or recording, the performance and its settings are locked. */
const recording = (): boolean => uiStore.getState().recPhase !== 'off';

export const selectPerfNote = (id: string | null): void => uiStore.setState({ selection: id === null ? null : { kind: 'perf', id } });

function selectedId(): string | null {
  const sel = uiStore.getState().selection;
  return sel?.kind === 'perf' ? sel.id : null;
}

/** Replace the whole note list (grid drags; call inside a gesture). */
export function setPerfNotes(notes: PerfNote[]): void {
  editNotes(() => notes);
}

export function setPerfBars(bars: 4 | 8): void {
  if (recording()) return;
  update((p) => (p.perfBars === bars ? p : { ...p, perfBars: bars }));
}

/** The Quantize button: snap every note to the grid (1/16 when the grid is Off), as one undo step. */
export function quantizePerformance(): void {
  if (recording()) return;
  const p = projectStore.getState().project;
  const label = p.quantize === 'Off' ? '1/16' : p.quantize;
  editNotes((notes) => quantizeNotes(notes, QUANTIZE_STEPS[p.quantize] ?? 1, loopLength(p)));
  uiStore.getState().showToast(`Notes quantized to ${label}`);
}

export function clearPerformance(): void {
  if (recording()) return;
  editNotes((notes) => (notes.length ? [] : notes));
  uiStore.setState({ selection: null });
}

export function deleteSelectedPerfNote(): void {
  const id = selectedId();
  if (!id) return;
  editNotes((notes) => deletePerfNote(notes, id));
  uiStore.setState({ selection: null });
}

/** ← →: move the selected note by one grid step (one 16th when the grid is Off). */
export function nudgeSelectedPerfNote(direction: number): void {
  const id = selectedId();
  if (!id) return;
  editNotes((notes, p) => {
    const note = notes.find((n) => n.id === id);
    const grid = QUANTIZE_STEPS[p.quantize];
    return note ? movePerfNote(notes, id, note.start + direction * (grid ?? 1), note.lane, null, loopLength(p)) : notes;
  });
}

export function changeSelectedLength(direction: number): void {
  const id = selectedId();
  if (!id) return;
  editNotes((notes, p) => {
    const note = notes.find((n) => n.id === id);
    const grid = QUANTIZE_STEPS[p.quantize];
    return note ? setPerfLength(notes, id, note.len + direction * (grid ?? 1), grid, loopLength(p)) : notes;
  });
}

export function changeSelectedVelocity(delta: number): void {
  const id = selectedId();
  if (!id) return;
  editNotes((notes) => {
    const note = notes.find((n) => n.id === id);
    return note ? setPerfVelocity(notes, id, note.vel + delta) : notes;
  });
}
