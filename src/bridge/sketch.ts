// Sketch workspace actions: the drum rack, pattern choice and feel controls.
import * as engine from '../engine';
import { GROOVES, KITS } from '../model/grooves';
import { applyGroove, applyKit, clearPattern, deleteNote, editNotes, moveNote, setChannel, toggleStep, transpose } from '../model/patterns';
import type { Channel, Note, PatternId, Project } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';

const update = (change: (p: Project) => Project): void => projectStore.getState().update(change);

/** Play a drum channel now (key, click on its name, or a piano-roll key) and flash it. */
export function drumPress(channel: number, pitch?: number, holdSteps?: number): void {
  void engine.resume();
  engine.drumHit(channel, pitch, holdSteps);
  uiStore.setState((s) => ({ drumHits: s.drumHits.map((n, i) => (i === channel ? n + 1 : n)) }));
}

export function toggleRackStep(channel: number, step: number): void {
  update((p) => editNotes(p, channel, (notes, ch) => toggleStep(notes, step, ch.root)));
}

export function toggleMute(channel: number): void {
  update((p) => setChannel(p, channel, { mute: !p.channels[channel]?.mute }));
}

/** Call inside a store gesture while dragging, so the whole drag is one undo step. */
export function setChannelVolume(channel: number, vol: number): void {
  update((p) => setChannel(p, channel, { vol: Math.min(1, Math.max(0, vol)) }));
}

/** Choosing which pattern is shown and played is not an undo step. */
export function setVariation(variation: PatternId): void {
  projectStore.getState().updateSilently((p) => (p.variation === variation ? p : { ...p, variation }));
  uiStore.setState({ selection: null });
}

export function setSwing(swing: number): void {
  const value = Math.min(75, Math.max(0, Math.round(swing)));
  update((p) => (p.swing === value ? p : { ...p, swing: value }));
}

export function setQuantize(quantize: Project['quantize']): void {
  update((p) => (p.quantize === quantize ? p : { ...p, quantize }));
}

export function pickGroove(id: string): void {
  const groove = GROOVES.find((g) => g.id === id);
  if (!groove) return;
  update((p) => applyGroove(p, id));
  uiStore.getState().showToast(`${groove.name} groove loaded. Your kit is unchanged.`);
}

export function pickKit(id: string): void {
  const kit = KITS.find((k) => k.id === id);
  if (!kit) return;
  update((p) => applyKit(p, id));
  uiStore.getState().showToast(`${kit.name} kit loaded. Your groove is unchanged.`);
}

// ---------- piano roll ----------
/** Open a channel's piano roll, or close it (null). Opening the one that is open closes it. */
export function togglePianoRoll(channel: number | null): void {
  uiStore.setState((s) => ({ pianoRoll: channel === null || s.pianoRoll === channel ? null : channel, selection: null }));
}

/** Replace the notes of one channel in the current pattern (piano-roll drags; call inside a gesture). */
export function setRollNotes(channel: number, notes: Note[]): void {
  update((p) => editNotes(p, channel, () => notes));
}

export const selectRollNote = (id: string | null): void => uiStore.setState({ selection: id === null ? null : { kind: 'roll', id } });

/** The open roll's channel and its selected note, if both still exist. */
function selectedRollNote(): { channel: number; note: Note } | null {
  const ui = uiStore.getState();
  if (ui.pianoRoll === null || ui.selection?.kind !== 'roll') return null;
  const p = projectStore.getState().project;
  const note = p.channels[ui.pianoRoll]?.patterns[p.variation].find((n) => n.id === ui.selection!.id);
  return note ? { channel: ui.pianoRoll, note } : null;
}

export function deleteSelectedRollNote(): void {
  const sel = selectedRollNote();
  if (!sel) return;
  update((p) => editNotes(p, sel.channel, (notes) => deleteNote(notes, sel.note.id)));
  uiStore.setState({ selection: null });
}

export function moveSelectedRollNote(steps: number): void {
  const sel = selectedRollNote();
  if (sel) update((p) => editNotes(p, sel.channel, (notes) => moveNote(notes, sel.note.id, sel.note.step + steps, sel.note.pitch)));
}

export function transposeSelectedRollNote(semitones: number): void {
  const sel = selectedRollNote();
  if (!sel) return;
  update((p) => editNotes(p, sel.channel, (notes) => transpose(notes, sel.note.id, semitones)));
  const pitch = Math.min(127, Math.max(0, sel.note.pitch + semitones));
  if (pitch !== sel.note.pitch) drumPress(sel.channel, pitch, sel.note.len);
}

export function clearRoll(channel: number): void {
  update((p) => editNotes(p, channel, clearPattern));
  uiStore.setState({ selection: null });
}

/** Root = the key that plays the sample exactly as recorded. Existing notes do not move. */
export function nudgeRoot(channel: number, delta: number): void {
  update((p) => {
    const ch = p.channels[channel];
    return ch ? setChannel(p, channel, { root: Math.min(96, Math.max(24, ch.root + delta)) }) : p;
  });
}

export function setPlayMode(channel: number, play: Channel['play']): void {
  update((p) => setChannel(p, channel, { play }));
}
