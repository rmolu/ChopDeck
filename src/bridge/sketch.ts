// Sketch workspace actions: the drum rack, pattern choice and feel controls.
import * as engine from '../engine';
import { GROOVES, KITS } from '../model/grooves';
import { snapTo } from '../model/patterns';
import { checkUpload, SAMPLE_MAX_BYTES, SAMPLE_MAX_SEC, UPLOAD_MESSAGES } from '../model/limits';
import { addChannel, addInstrument, applyGroove, applyKit, clearPattern, deleteNote, drumCount, editNotes, isPoly, MAX_INSTRUMENTS, moveNote, removeInstrument, setChannel, setStepVelocity, swapSound, toggleStep, transpose } from '../model/patterns';
import type { Channel, Note, PatternId, Project, Scale } from '../model/schema';
import * as db from '../persistence/db';
import { sha256Hex } from '../persistence/restore';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { pickFile } from './files';
import { saver } from './session';

const update = (change: (p: Project) => Project): void => projectStore.getState().update(change);

/** Play a drum channel now (key, click on its name, or a piano-roll key) and flash it. */
export function drumPress(channel: number, pitch?: number, holdSteps?: number): void {
  void engine.resume();
  engine.drumHit(channel, pitch, holdSteps);
  uiStore.setState((s) => ({ drumHits: s.drumHits.map((n, i) => (i === channel ? n + 1 : n)) }));
}

export function toggleRackStep(channel: number, step: number): void {
  update((p) => editNotes(p, channel, (notes, ch) => toggleStep(notes, step, ch.root, undefined, isPoly(ch))));
}

/** Velocity view: click or drag on a step sets how hard it hits (call inside a gesture while dragging). */
export function setRackVelocity(channel: number, step: number, vel: number): void {
  update((p) => editNotes(p, channel, (notes, ch) => setStepVelocity(notes, step, vel, ch.root, undefined, isPoly(ch))));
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
/** The grid sizes of the piano roll, in steps. */
export const ROLL_GRIDS = { '1/16': 1, '1/3': 4 / 3, '1/6': 2 / 3 } as const;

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
  if (!sel) return;
  const grid = ROLL_GRIDS[uiStore.getState().rollGrid];
  const to = Math.min(16 - grid, Math.max(0, snapTo(sel.note.step + steps * grid, grid)));
  update((p) => editNotes(p, sel.channel, (notes, ch) => moveNote(notes, sel.note.id, to, sel.note.pitch, isPoly(ch))));
}

export function transposeSelectedRollNote(semitones: number): void {
  const sel = selectedRollNote();
  if (!sel) return;
  update((p) => editNotes(p, sel.channel, (notes, ch) => transpose(notes, sel.note.id, semitones, isPoly(ch))));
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
