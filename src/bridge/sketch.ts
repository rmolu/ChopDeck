// Sketch workspace actions: the drum rack, pattern choice and feel controls.
import * as engine from '../engine';
import { GROOVES, KITS } from '../model/grooves';

import { checkUpload, SAMPLE_MAX_BYTES, SAMPLE_MAX_SEC, UPLOAD_MESSAGES } from '../model/limits';
import { addChannel, addInstrument, addNotes, applyGroove, applyKit, deleteNotes, drumCount, editNotes, HALF, isPoly, MAX_INSTRUMENTS, moveNotes, newNoteId, removeChannel, removeInstrument, renameChannel, setChannel, setRepeatHalf, setStepVelocity, soloChannel, STEPS, swapSound, switchVariation, toggleCell, transpose } from '../model/patterns';
import { gridSteps } from './snapshot';
import type { Channel, Note, PatternId, Project, Scale } from '../model/schema';
import * as db from '../persistence/db';
import { sha256Hex } from '../persistence/restore';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { pickFile } from './files';
import { saver } from './session';
import { recordNoteStart } from './takeNotes';

const update = (change: (p: Project) => Project): void => projectStore.getState().update(change);

/** Play a drum channel now (key, click on its name, or a piano-roll key) and flash it. */
export function drumPress(channel: number, pitch?: number, holdSteps?: number): void {
  void engine.resume();
  engine.drumHit(channel, pitch, holdSteps);
  // A hit played by key or by clicking the channel is recorded while a take is running (previews are not).
  if (holdSteps === undefined) {
    const ch = projectStore.getState().project.channels[channel];
    if (ch) recordNoteStart(channel, pitch ?? ch.root);
  }
  uiStore.setState((s) => ({ drumHits: s.drumHits.map((n, i) => (i === channel ? n + 1 : n)) }));
}

/** Click a rack cell: `start` is where the cell begins (in steps), `grid` how wide it is. */
export function toggleRackStep(channel: number, start: number, grid = 1): void {
  update((p) => editNotes(p, channel, (notes, ch) => toggleCell(notes, start, grid, ch.root, undefined, isPoly(ch))));
}

/** Patterns are 4 bars. On: bars 1–2 play twice. Off: bars 3–4 can be edited on their own. */
export function setRepeat(on: boolean): void {
  update((p) => setRepeatHalf(p, on));
  uiStore.setState((s) => ({ rackBar: on ? Math.min(s.rackBar, 1) : 2, selection: null }));
  uiStore.getState().showToast(on ? 'Bars 1–2 repeat. Bars 3–4 are kept but not played.' : 'Bars 3–4 are open for editing. They start as a copy of bars 1–2.');
}

/** Right-click on a channel's light. */
export function soloRackChannel(channel: number): void {
  update((p) => soloChannel(p, channel));
}

export function deleteRackChannel(channel: number): void {
  const p = projectStore.getState().project;
  const ch = p.channels[channel];
  if (!ch) return;
  if (p.channels.length <= 1) return uiStore.getState().showToast('The last channel cannot be deleted', 'dim');
  uiStore.setState({ pianoRoll: null, selection: null });
  update((x) => removeChannel(x, channel));
  uiStore.getState().showToast(`${ch.name} deleted. Undo brings it back.`);
}

export function renameRackChannel(channel: number, name: string): void {
  update((p) => renameChannel(p, channel, name));
}

/** Velocity view: click or drag on a step sets how hard it hits (call inside a gesture while dragging). */
export function setRackVelocity(channel: number, step: number, vel: number, grid = 1): void {
  update((p) => editNotes(p, channel, (notes, ch) => setStepVelocity(notes, step, vel, ch.root, undefined, isPoly(ch), grid)));
}

export function addRackChannel(): void {
  const before = drumCount(projectStore.getState().project);
  update(addChannel);
  const p = projectStore.getState().project;
  if (drumCount(p) > before) {
    // Instrument channels moved down one place, so an open piano roll is closed.
    uiStore.setState({ pianoRoll: null, selection: null });
    uiStore.getState().showToast(`${p.channels[before].name} channel added`);
  }
}

// ---------- instrument rack ----------

export function addInstrumentChannel(): void {
  const before = projectStore.getState().project.channels.length;
  if (before - drumCount(projectStore.getState().project) >= MAX_INSTRUMENTS) return;
  const preset = engine.INSTRUMENTS[0];
  update((p) => addInstrument(p, preset));
  const p = projectStore.getState().project;
  if (p.channels.length > before) {
    uiStore.setState({ pianoRoll: before, selection: null });
    uiStore.getState().showToast(`${preset.name} added. Draw notes in its piano roll.`);
  }
}

export function removeInstrumentChannel(channel: number): void {
  uiStore.setState({ pianoRoll: null, selection: null });
  update((p) => removeInstrument(p, channel));
}

/** Choose which built-in instrument a channel plays, and hear it. */
export function setInstrument(channel: number, presetId: string): void {
  const preset = engine.getInstrument(presetId);
  if (!preset) return;
  update((p) => (p.channels[channel] && isPoly(p.channels[channel]) ? setChannel(p, channel, { instrument: preset.id, sampleName: preset.name }) : p));
  drumPress(channel, 60, 4);
}

export function nextInstrument(channel: number): void {
  const ch = projectStore.getState().project.channels[channel];
  if (!ch || !isPoly(ch)) return;
  const i = engine.INSTRUMENTS.findIndex((x) => x.id === ch.instrument);
  setInstrument(channel, engine.INSTRUMENTS[(i + 1) % engine.INSTRUMENTS.length].id);
}

/** Scale highlighting is a way of looking at the piano roll, so it is not an undo step. */
export function setScale(patch: Partial<Scale>): void {
  projectStore.getState().updateSilently((p) => ({ ...p, scale: { ...p.scale, ...patch } }));
}

/**
 * Swap: choose your own one-shot for a channel. The file is saved in this browser (and in backups)
 * BEFORE the project refers to it. One undo step; the kit can still be changed around it.
 */
export async function swapChannelSound(channel: number): Promise<void> {
  const toast = uiStore.getState().showToast;
  const ch = projectStore.getState().project.channels[channel];
  if (!ch) return;
  const file = await pickFile('.wav,.mp3,audio/*');
  if (!file) return;
  if (checkUpload(file, 0) === 'not-audio') return toast(UPLOAD_MESSAGES['not-audio'], 'record');
  if (file.size > SAMPLE_MAX_BYTES) return toast('This file is too large. Drum samples can be up to 20 MB.', 'record');
  void engine.resume();
  const bytes = await file.arrayBuffer();
  const hash = await sha256Hex(bytes);
  const audioId = `audio-${hash.slice(0, 16)}`;
  const already = engine.hasAudio(audioId);
  if (!already) {
    try {
      const info = await engine.loadAudio(audioId, bytes.slice(0));
      if (info.durationSec > SAMPLE_MAX_SEC) {
        engine.releaseAudio(audioId);
        return toast('This sound is too long. Drum samples can be up to 15 seconds.', 'record');
      }
    } catch (err) {
      return toast(UPLOAD_MESSAGES[err instanceof engine.AudioLoadError && err.code === 'memory' ? 'memory' : 'undecodable'], 'record');
    }
  }
  saver()?.audioWriteStarted();
  let stored = true;
  try {
    await db.putAudio(audioId, { bytes, fileName: file.name, mime: file.type || 'application/octet-stream', sha256: hash, addedAt: Date.now() });
  } catch {
    stored = false;
  }
  saver()?.audioWriteFinished();
  if (!stored) {
    if (!already) engine.releaseAudio(audioId);
    return toast(UPLOAD_MESSAGES.storage, 'record');
  }
  uiStore.setState((s) => ({ audioStatus: { ...s.audioStatus, [audioId]: 'ready' } }));
  update((p) => swapSound(p, channel, audioId, file.name));
  toast(`${file.name} loaded on ${ch.name}`);
  drumPress(channel);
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
  if (uiStore.getState().recPhase !== 'off') return uiStore.getState().showToast('Finish recording before changing pattern', 'dim');
  // The pattern's own performance comes with it.
  projectStore.getState().updateSilently((p) => switchVariation(p, variation));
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

/** Select one note (or none). `add` keeps what is already selected and adds or removes this one. */
export function selectRollNote(id: string | null, add = false): void {
  uiStore.setState((s) => {
    if (id === null) return { selection: null };
    const now = s.selection?.kind === 'roll' ? s.selection.ids : [];
    if (!add) return { selection: { kind: 'roll', ids: [id] } };
    return { selection: { kind: 'roll', ids: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] } };
  });
}
export const selectRollNotes = (ids: string[]): void => uiStore.setState({ selection: ids.length ? { kind: 'roll', ids } : null });

/** The open roll's channel and its selected notes that still exist. */
function selectedRollNotes(): { channel: number; notes: Note[]; ids: string[]; poly: boolean } | null {
  const ui = uiStore.getState();
  if (ui.pianoRoll === null || ui.selection?.kind !== 'roll') return null;
  const p = projectStore.getState().project;
  const ch = p.channels[ui.pianoRoll];
  const ids = ui.selection.ids;
  const notes = ch?.patterns[p.variation].filter((n) => ids.includes(n.id)) ?? [];
  return ch && notes.length ? { channel: ui.pianoRoll, notes, ids: notes.map((n) => n.id), poly: isPoly(ch) } : null;
}

export function deleteSelectedRollNote(): void {
  const sel = selectedRollNotes();
  if (!sel) return;
  update((p) => editNotes(p, sel.channel, (notes) => deleteNotes(notes, sel.ids)));
  uiStore.setState({ selection: null });
}

/** ← →: move the selected notes by one grid cell. */
export function moveSelectedRollNote(cells: number): void {
  const sel = selectedRollNotes();
  if (!sel) return;
  const grid = gridSteps(projectStore.getState().project.quantize);
  update((p) => editNotes(p, sel.channel, (notes) => moveNotes(notes, sel.ids, cells * grid, 0, sel.poly)));
}

export function transposeSelectedRollNote(semitones: number): void {
  const sel = selectedRollNotes();
  if (!sel) return;
  if (sel.notes.length === 1) {
    const note = sel.notes[0];
    update((p) => editNotes(p, sel.channel, (notes) => transpose(notes, note.id, semitones, sel.poly)));
    const pitch = Math.min(127, Math.max(0, note.pitch + semitones));
    if (pitch !== note.pitch) drumPress(sel.channel, pitch, note.len);
    return;
  }
  update((p) => editNotes(p, sel.channel, (notes) => moveNotes(notes, sel.ids, 0, semitones, sel.poly)));
}

/** Cmd/Ctrl+C in the piano roll. */
export function copyRollNotes(): boolean {
  const sel = selectedRollNotes();
  if (!sel) return false;
  uiStore.setState({ clipboard: { kind: 'roll', notes: sel.notes, pastes: 0 } });
  uiStore.getState().showToast(`${sel.notes.length} ${sel.notes.length === 1 ? 'note' : 'notes'} copied. Paste with ${navigator.platform.includes('Mac') ? 'Cmd' : 'Ctrl'}+V.`, 'dim');
  return true;
}

/** Cmd/Ctrl+V: the copied notes land right after the originals (rounded up to a whole beat); each further paste lands after the last. */
export function pasteRollNotes(): void {
  const ui = uiStore.getState();
  const clip = ui.clipboard;
  if (!clip || clip.kind !== 'roll' || ui.pianoRoll === null) return;
  const channel = ui.pianoRoll;
  const copied = clip.notes as Note[];
  const p0 = projectStore.getState().project;
  const lo = Math.min(...copied.map((n) => n.step));
  const span = Math.max(4, Math.ceil((Math.max(...copied.map((n) => n.step + n.len)) - lo - 1e-6) / 4) * 4);
  const shift = span * (clip.pastes + 1);
  const end = p0.repeatHalf ? HALF : STEPS;
  const added = copied.filter((n) => n.step + shift < end - 1e-6).map((n) => ({ ...n, id: newNoteId(), step: n.step + shift }));
  if (added.length === 0) return ui.showToast('No room left in the pattern to paste', 'dim');
  update((p) => editNotes(p, channel, (notes, ch) => addNotes(notes, added, isPoly(ch))));
  uiStore.setState({ clipboard: { ...clip, pastes: clip.pastes + 1 }, selection: { kind: 'roll', ids: added.map((n) => n.id) }, rackBar: Math.min(3, Math.floor(added[0].step / 16)) });
}

export function clearRoll(channel: number): void {
  update((p) => editNotes(p, channel, (notes) => (notes.length ? [] : notes)));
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
