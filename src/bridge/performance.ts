// Performance panel actions: editing recorded notes.
import { loopLength, movePerfNotes, newPerfId, quantizeNotes, setPerfLength, setPerfVelocity } from '../model/performance';
import type { PerfNote, Project } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { GRID_LABELS, gridSteps, QUANTIZE_STEPS } from './snapshot';

const update = (change: (p: Project) => Project): void => projectStore.getState().update(change);
const editNotes = (change: (notes: PerfNote[], p: Project) => PerfNote[]): void =>
  update((p) => {
    const next = change(p.perfNotes, p);
    return next === p.perfNotes ? p : { ...p, perfNotes: next };
  });

/** While a take is counting in or recording, the performance and its settings are locked. */
const recording = (): boolean => uiStore.getState().recPhase !== 'off';

export function selectPerfNote(id: string | null, add = false): void {
  uiStore.setState((s) => {
    if (id === null) return { selection: null };
    const now = s.selection?.kind === 'perf' ? s.selection.ids : [];
    if (!add) return { selection: { kind: 'perf', ids: [id] } };
    return { selection: { kind: 'perf', ids: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] } };
  });
}
export const selectPerfNotes = (ids: string[]): void => uiStore.setState({ selection: ids.length ? { kind: 'perf', ids } : null });

function selectedIds(): string[] {
  const sel = uiStore.getState().selection;
  return sel?.kind === 'perf' ? sel.ids : [];
}
/** The single selected note (for the footer's length and velocity buttons). */
function selectedId(): string | null {
  return selectedIds()[0] ?? null;
}

/** Cmd/Ctrl+C in the performance. */
export function copyPerfNotes(): boolean {
  const ids = selectedIds();
  const notes = projectStore.getState().project.perfNotes.filter((n) => ids.includes(n.id));
  if (notes.length === 0) return false;
  uiStore.setState({ clipboard: { kind: 'perf', notes, pastes: 0 } });
  uiStore.getState().showToast(`${notes.length} ${notes.length === 1 ? 'note' : 'notes'} copied. Paste with ${navigator.platform.includes('Mac') ? 'Cmd' : 'Ctrl'}+V.`, 'dim');
  return true;
}

/** Cmd/Ctrl+V: the copies land right after the originals (rounded up to a whole beat); each further paste lands after the last. */
export function pastePerfNotes(): void {
  const ui = uiStore.getState();
  const clip = ui.clipboard;
  if (!clip || clip.kind !== 'perf' || recording()) return;
  const copied = clip.notes as PerfNote[];
  const p = projectStore.getState().project;
  const total = loopLength(p);
  const lo = Math.min(...copied.map((n) => n.start));
  const span = Math.max(4, Math.ceil((Math.max(...copied.map((n) => n.start + n.len)) - lo - 1e-6) / 4) * 4);
  const shift = span * (clip.pastes + 1);
  const added = copied.filter((n) => n.start + shift < total - 1e-6).map((n) => ({ ...n, id: newPerfId(), start: n.start + shift, len: Math.min(n.len, total - n.start - shift) }));
  if (added.length === 0) return ui.showToast('No room left in the performance to paste', 'dim');
  if (p.perfNotes.length + added.length > 2000) return ui.showToast('The performance is full (2000 notes)', 'dim');
  editNotes((notes) => [...notes, ...added]);
  uiStore.setState({ clipboard: { ...clip, pastes: clip.pastes + 1 }, selection: { kind: 'perf', ids: added.map((n) => n.id) } });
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
  const label = GRID_LABELS[p.quantize === 'Off' ? 'b/4' : p.quantize];
  editNotes((notes) => quantizeNotes(notes, gridSteps(p.quantize), loopLength(p)));
  uiStore.getState().showToast(`Notes quantized to ${label}`);
}

export function clearPerformance(): void {
  if (recording()) return;
  editNotes((notes) => (notes.length ? [] : notes));
  uiStore.setState({ selection: null });
}

export function deleteSelectedPerfNote(): void {
  const ids = selectedIds();
  if (ids.length === 0) return;
  editNotes((notes) => (notes.some((n) => ids.includes(n.id)) ? notes.filter((n) => !ids.includes(n.id)) : notes));
  uiStore.setState({ selection: null });
}

/** ← →: move the selected note by one grid step (one 16th when the grid is Off). */
export function nudgeSelectedPerfNote(direction: number): void {
  const ids = selectedIds();
  if (ids.length === 0) return;
  editNotes((notes, p) => movePerfNotes(notes, ids, direction * gridSteps(p.quantize), 0, loopLength(p)));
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
