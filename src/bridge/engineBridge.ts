// The only file that knows both the store and the engine. It pushes a snapshot to the engine on
// every project change, forwards engine events to the store, and runs keyboard/button actions.
import * as engine from '../engine';
import { projectStore } from '../store/projectStore';
import { uiStore, type Workspace } from '../store/uiStore';
import type { Action } from './keyboard';
import { toSnapshot } from './snapshot';

const CLICK_SOUNDS = ['click.hi@1', 'click.lo@1'];
const heldPads = new Map<string, number>(); // key or pointer -> trigger ID

function refreshSound(): void {
  uiStore.setState({ sound: engine.getInfo() });
}

export async function startBridge(): Promise<void> {
  await engine.init();
  await engine.ensureSounds(CLICK_SOUNDS);
  engine.sync(toSnapshot(projectStore.getState().project, engine.hasAudio));
  projectStore.subscribe((s, prev) => {
    if (s.project !== prev.project) engine.sync(toSnapshot(s.project, engine.hasAudio));
  });
  engine.on('transport', ({ transport }) => uiStore.setState({ transport }));
  engine.on('interrupted', () => {
    heldPads.clear();
    refreshSound();
    uiStore.getState().showToast('Playback stopped because the browser paused audio. Press Space to play.', 'record');
  });
  refreshSound();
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
  if (ui.workspace === 'chop' || next === 'chop') {
    engine.loopStop();
    engine.songPause();
    engine.stopPads();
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

export function backToStart(): void {
  if (uiStore.getState().workspace === 'chop') return engine.songSeek(0);
  if (engine.getPosition().transport !== 'loop') return;
  engine.loopStop();
  engine.loopStart();
}

export function panic(): void {
  heldPads.clear();
  engine.panic();
}

export function record(): void {
  goToWorkspace('sketch');
  // Recording arrives in Milestone 8.
  uiStore.getState().showToast('Recording is not built yet', 'dim');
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
      heldPads.clear();
      return engine.releaseAll();
    case 'padDown':
      if (heldPads.has(a.source)) return; // already held by this key
      heldPads.set(a.source, engine.padDown(a.pad));
      return;
    case 'padUp': {
      const id = heldPads.get(a.source);
      if (id === undefined) return;
      heldPads.delete(a.source);
      return engine.padUp(id);
    }
    case 'drumHit':
      return engine.drumHit(a.channel);
    case 'closePianoRoll':
      return uiStore.setState({ pianoRoll: null });
    case 'clearSelection':
      return uiStore.setState({ selection: null });
    case 'deleteSelected':
    case 'moveSelected':
    case 'transposeSelected':
      return; // note editing arrives with the piano roll and performance grid
  }
}

// Development only: lets the engine be inspected from the browser console while testing.
if (import.meta.env.DEV) (window as unknown as { __chopdeckEngine?: typeof engine }).__chopdeckEngine = engine;

/** Where playback is right now, for drawing only. */
export const playPosition = (): { transport: engine.Transport; step: number; songSec: number } => engine.getPosition();

/** Jump the song to a new point (click or drag on a waveform). */
export const seekSong = (sec: number): void => engine.songSeek(sec);
