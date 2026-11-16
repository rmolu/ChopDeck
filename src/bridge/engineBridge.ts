// The only file that knows both the store and the engine. It pushes a snapshot to the engine on
// every project change, forwards engine events to the store, and runs keyboard/button actions.
import * as engine from '../engine';
import { channelForDrumKey } from '../model/patterns';
import { mergeNotes } from '../model/performance';
import { projectStore } from '../store/projectStore';
import { uiStore, type Workspace } from '../store/uiStore';
import type { Action } from './keyboard';
import { padPress, padRelease, releaseAllPads, triggers } from './pads';
import { copyPerfNotes, deleteSelectedPerfNote, nudgeSelectedPerfNote, pastePerfNotes } from './performance';
import { copyRollNotes, deleteSelectedRollNote, drumPress, moveSelectedRollNote, pasteRollNotes, togglePianoRoll, transposeSelectedRollNote } from './sketch';
import { toSnapshot } from './snapshot';
import { initMidi } from './midi';
import { commitTakeNotes, discardTakeNotes, takeNoteCount } from './takeNotes';

const CLICK_SOUNDS = ['click.hi@1', 'click.lo@1'];

/** Make sure every built-in drum sound the project uses is generated before it is needed. */
function ensureKitSounds(): void {
  const ids = projectStore.getState().project.channels.flatMap((c) => (c.sound.kind === 'kit' ? [c.sound.soundId] : []));
  void engine.ensureSounds(ids);
}

function refreshSound(): void {
  uiStore.setState({ sound: engine.getInfo() });
}

export async function startBridge(): Promise<void> {
  await engine.init();
  await engine.ensureSounds(CLICK_SOUNDS);
  ensureKitSounds();
  engine.sync(toSnapshot(projectStore.getState().project, engine.hasAudio));
  projectStore.subscribe((s, prev) => {
    if (s.project === prev.project) return;
    if (s.project.channels !== prev.project.channels) ensureKitSounds();
    engine.sync(toSnapshot(s.project, engine.hasAudio));
  });
  engine.on('transport', ({ transport }) => uiStore.setState({ transport }));
  engine.on('rec', ({ phase }) => uiStore.setState(phase === 'off' ? { recPhase: phase, takeNotes: [] } : { recPhase: phase }));
  engine.on('recNoteOn', (n) => uiStore.setState((s) => ({ takeNotes: [...s.takeNotes, { ...n, len: null }] })));
  engine.on('recNoteOff', ({ triggerId, len }) =>
    uiStore.setState((s) => ({ takeNotes: s.takeNotes.map((n) => (n.triggerId === triggerId ? { ...n, len } : n)) })),
  );
  engine.on('recEnd', ({ reason, notes, full }) => {
    const ui = uiStore.getState();
    const played = takeNoteCount();
    if (reason === 'cancelled' || reason === 'discarded') discardTakeNotes();
    if (reason === 'cancelled') return ui.showToast('Recording cancelled', 'dim');
    if (reason === 'discarded') return;
    if (notes.length === 0 && played === 0) return ui.showToast('Nothing recorded', 'dim');
    // The whole take is one undo step. The engine is synced before this returns.
    const bars = projectStore.getState().project.perfBars;
    projectStore.getState().update((p) => commitTakeNotes({ ...p, perfNotes: mergeNotes(p.perfNotes, notes) }));
    const what = [notes.length ? `${notes.length} pad ${notes.length === 1 ? 'note' : 'notes'}` : '', played ? `${played} drum or instrument ${played === 1 ? 'note' : 'notes'}` : ''].filter(Boolean).join(' and ');
    ui.showToast(full ? 'The performance is full (2000 notes). Some notes were not recorded.' : `Recorded ${reason === 'done' ? `${bars} bars` : 'take'} · ${what}`, 'record');
  });
  engine.on('interrupted', () => {
    triggers.clear();
    refreshSound();
    uiStore.getState().showToast('Playback stopped because the browser paused audio. Press Space to play.', 'record');
  });
  refreshSound();
  void initMidi();
  // Browsers only allow sound after a click or key press.
  const unlock = (): void => {
    void engine.resume().then(refreshSound);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

/** Chop <-> Sketch/Export stops both transports; Sketch <-> Export keeps the loop playing. */
export function goToWorkspace(next: Workspace): void {
  const ui = uiStore.getState();
  if (ui.workspace === next) return;
  // Leaving Sketch throws away a take in progress.
  if (ui.workspace === 'sketch') engine.recordDiscard();
  if (ui.workspace === 'chop' || next === 'chop') {
    engine.loopStop();
    engine.songPause();
    engine.stopPads();
    triggers.clear();
  }
  ui.setWorkspace(next);
}

export function togglePlay(): void {
  const ui = uiStore.getState();
  void engine.resume().then(refreshSound);
  if (ui.workspace === 'chop') {
    const p = projectStore.getState().project;
    const track = p.tracks.find((t) => t.id === p.currentTrackId);
    if (!track) return ui.showToast('Upload a song to start', 'dim');
    const pos = engine.getPosition();
    // If the song or any chop is sounding: silence it. Otherwise play from the playhead.
    if (pos.transport === 'song' || engine.isPadSounding()) {
      engine.songPause();
      engine.stopPads();
      triggers.clear();
      return;
    }
    if (!engine.hasAudio(track.audioId)) return ui.showToast('This song is still loading', 'dim');
    const atEnd = pos.songSec >= track.durationSec - 0.05;
    engine.songPlay(track.audioId, atEnd ? 0 : pos.songSec);
    return;
  }
  if (engine.getPosition().transport === 'loop') engine.loopStop();
  else engine.loopStart();
}

/** Click on a bar ruler: play from that step (and keep playing if already playing). */
export function playFrom(step: number): void {
  if (uiStore.getState().recPhase !== 'off') return;
  void engine.resume().then(refreshSound);
  engine.loopStartAt(step);
}

export function backToStart(): void {
  if (uiStore.getState().workspace === 'chop') return engine.songSeek(0);
  if (engine.getPosition().transport !== 'loop') return;
  engine.loopStop();
  engine.loopStart();
}

export function panic(): void {
  triggers.clear();
  engine.panic();
}

export function record(): void {
  goToWorkspace('sketch');
  void engine.resume().then(refreshSound);
  engine.recordToggle();
}

export function undo(): void {
  if (!projectStore.getState().undo()) uiStore.getState().showToast('Nothing to undo', 'dim');
}

export function redo(): void {
  if (!projectStore.getState().redo()) uiStore.getState().showToast('Nothing to redo', 'dim');
}

export function runAction(a: Action): void {
  switch (a.type) {
    case 'undo':
      return undo();
    case 'redo':
      return redo();
    case 'togglePlay':
      return togglePlay();
    case 'panic':
      return panic();
    case 'workspace':
      return goToWorkspace(a.workspace);
    case 'record':
      return record();
    case 'toggleChopMode':
      return uiStore.getState().toggleChopMode();
    case 'releaseAll':
      return releaseAllPads();
    case 'padDown':
      return padPress(a.pad, a.source, false);
    case 'padUp':
      return padRelease(a.source);
    case 'drumHit': {
      const index = channelForDrumKey(projectStore.getState().project, a.channel);
      return index >= 0 ? drumPress(index) : undefined;
    }
    case 'closePianoRoll':
      return togglePianoRoll(null);
    case 'clearSelection':
      return uiStore.setState({ selection: null });
    case 'deleteSelected':
      return a.target === 'roll' ? deleteSelectedRollNote() : deleteSelectedPerfNote();
    case 'moveSelected':
      return a.target === 'roll' ? moveSelectedRollNote(a.steps) : nudgeSelectedPerfNote(a.steps);
    case 'transposeSelected':
      return transposeSelectedRollNote(a.semitones);
    case 'selectAll': {
      const ui = uiStore.getState();
      const p = projectStore.getState().project;
      if (ui.pianoRoll !== null) {
        const end = p.repeatHalf ? 32 : 64;
        const ids = (p.channels[ui.pianoRoll]?.patterns[p.variation] ?? []).filter((n) => n.step < end).map((n) => n.id);
        return uiStore.setState({ selection: ids.length ? { kind: 'roll', ids } : null });
      }
      const ids = p.perfNotes.filter((n) => n.start < p.perfBars * 16).map((n) => n.id);
      return uiStore.setState({ selection: ids.length ? { kind: 'perf', ids } : null });
    }
    case 'cut': {
      const roll = uiStore.getState().selection?.kind === 'roll';
      if (roll ? copyRollNotes() : copyPerfNotes()) (roll ? deleteSelectedRollNote : deleteSelectedPerfNote)();
      return;
    }
    case 'duplicate': {
      const roll = uiStore.getState().selection?.kind === 'roll';
      if (roll ? copyRollNotes() : copyPerfNotes()) (roll ? pasteRollNotes : pastePerfNotes)();
      return;
    }
    case 'copy':
      return void (uiStore.getState().selection?.kind === 'roll' ? copyRollNotes() : copyPerfNotes());
    case 'paste':
      return uiStore.getState().clipboard?.kind === 'roll' ? pasteRollNotes() : pastePerfNotes();
  }
}

// Development only: lets the engine and the stores be inspected from the browser console while testing.
if (import.meta.env.DEV) Object.assign(window, { __chopdeckEngine: engine, __chopdeckStore: projectStore, __chopdeckUi: uiStore });

/** Where playback is right now, for drawing only. */
export const playPosition = (): ReturnType<typeof engine.getPosition> => engine.getPosition();

/** Jump the song to a new point (click or drag on a waveform). */
export const seekSong = (sec: number): void => engine.songSeek(sec);
