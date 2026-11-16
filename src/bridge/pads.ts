// What pressing and releasing a pad does, in each workspace and mode.
import * as engine from '../engine';
import { CAPTURE_FALLBACK_SEC, capturePad, findSamplePositions, PAD_LABELS, padColor, padsFromPositions, trimPad } from '../model/pads';
import type { Pad } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { formatSongTime } from '../ui/format';
import { TriggerMap } from './input';
import { getPeaks, selectTrack } from './library';

export const triggers = new TriggerMap();

const flash = (i: number): void => uiStore.setState((s) => ({ padHits: s.padHits.map((n, k) => (k === i ? n + 1 : n)) }));

/**
 * @param viaClick true for a mouse/touch press on a pad tile, false for a keyboard key.
 */
export function padPress(i: number, source: string, viaClick: boolean): void {
  const ui = uiStore.getState();
  const project = projectStore.getState().project;
  const pad = project.pads[i];
  const label = PAD_LABELS[i];
  flash(i);
  void engine.resume();

  if (ui.workspace === 'chop') {
    uiStore.setState({ selectedPad: i });
    // Capture: a key always drops a cue; a click only fills an EMPTY pad (clicking a filled pad plays it).
    if (ui.chopMode === 'capture' && (!viaClick || !pad)) {
      const track = project.tracks.find((t) => t.id === project.currentTrackId);
      if (!track) return ui.showToast('Upload a song to start', 'dim');
      const pos = engine.getPosition().songSec;
      const next = capturePad(pad, { index: i, trackId: track.id, pos, trackBpm: track.bpm, durationSec: track.durationSec });
      if (!next) return ui.showToast('Too close to the end of the song to capture a chop', 'dim');
      projectStore.getState().update((p) => ({ ...p, pads: p.pads.map((x, k) => (k === i ? next : x)) }));
      return ui.showToast(`Cue ${label} captured at ${formatSongTime(pos)}`, 'accent', padColor(i));
    }
    if (!pad) {
      if (viaClick) ui.showToast(`Pad ${label} is empty. In Capture mode, play the track and press ${label} to fill it.`, 'dim');
      return;
    }
    // Perform: the chop is heard on its own, and the waveform shows the song it came from.
    if (!padReady(i)) return;
    engine.songPause();
    if (pad.trackId !== project.currentTrackId) void selectTrack(pad.trackId);
    triggers.down(source, () => engine.padDown(i));
    return;
  }

  if (ui.workspace === 'sketch') {
    if (!pad) return ui.showToast(`Pad ${label} is empty. Capture a chop in the Chop workspace.`, 'dim');
    if (!padReady(i)) return;
    triggers.down(source, () => engine.padDown(i));
  }
}

/** A pad whose song is still loading, or whose file is missing, is silent; say why. */
function padReady(i: number): boolean {
  const p = projectStore.getState().project;
  const track = p.tracks.find((t) => t.id === p.pads[i]?.trackId);
  const status = track ? uiStore.getState().audioStatus[track.audioId] : undefined;
  if (status === 'ready') return true;
  uiStore.getState().showToast(status === 'missing' ? `Pad ${PAD_LABELS[i]}: the song file is missing. Relink it in the library.` : `Pad ${PAD_LABELS[i]} is still loading`, 'dim');
  return false;
}

export function padRelease(source: string): void {
  triggers.up(source, engine.padUp);
}

/** Lost focus etc.: end every held pad at this moment. */
export function releaseAllPads(): void {
  triggers.clear();
  engine.releaseAll();
}

export function selectPad(i: number): void {
  uiStore.setState({ selectedPad: i });
  const p = projectStore.getState().project;
  const pad = p.pads[i];
  if (pad && pad.trackId !== p.currentTrackId) void selectTrack(pad.trackId);
}

/** Drag a region handle. Call inside a store gesture so the whole drag is one undo step. */
export function trimPadEdge(i: number, edge: 'start' | 'end', t: number): void {
  projectStore.getState().update((p) => {
    const pad = p.pads[i];
    const track = pad && p.tracks.find((x) => x.id === pad.trackId);
    if (!pad || !track) return p;
    const next = trimPad(pad, edge, t, track.durationSec);
    return next === pad ? p : { ...p, pads: p.pads.map((x, k) => (k === i ? next : x)) };
  });
}

/** Change settings of one pad (knobs, name, mode…). Each call is one undo step unless inside a gesture. */
export function updatePad(i: number, patch: Partial<Omit<Pad, 'trackId'>>): void {
  projectStore.getState().update((p) => {
    const pad = p.pads[i];
    if (!pad) return p;
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).some((k) => pad[k] !== patch[k]);
    return changed ? { ...p, pads: p.pads.map((x, k) => (k === i ? { ...pad, ...patch } : x)) } : p;
  });
}

/** Nudge an edge of a chop by `deltaSec` (the ‹ › buttons: ±10 ms). */
export function nudgePadEdge(i: number, edge: 'start' | 'end', deltaSec: number): void {
  const pad = projectStore.getState().project.pads[i];
  if (pad) trimPadEdge(i, edge, pad[edge] + deltaSec);
}

export function clearPad(i: number): void {
  const p = projectStore.getState().project;
  if (!p.pads[i]) return;
  engine.stopPads();
  triggers.clear();
  projectStore.getState().update((x) => ({ ...x, pads: x.pads.map((pad, k) => (k === i ? null : pad)) }));
  uiStore.getState().showToast(`Pad ${PAD_LABELS[i]} cleared`, 'dim');
}

export function toggleOverlap(): void {
  projectStore.getState().update((p) => ({ ...p, padOverlap: !p.padOverlap }));
}

/** "Find samples": bind all eight pads to random places spread through the current song. One undo step. */
export function findSamples(): void {
  const ui = uiStore.getState();
  const p = projectStore.getState().project;
  const track = p.tracks.find((t) => t.id === p.currentTrackId);
  if (!track) return ui.showToast('Upload a song first', 'dim');
  const peaks = getPeaks(track.audioId);
  if (!peaks) return ui.showToast('This song is still loading', 'dim');
  const chopSec = Math.min(track.bpm ? 240 / track.bpm : CAPTURE_FALLBACK_SEC, track.durationSec);
  const pads = padsFromPositions(findSamplePositions(peaks.values, peaks.perSec, track.durationSec, chopSec), track, p.pads);
  const hadPads = p.pads.some(Boolean);
  const kept = p.pads.filter((x) => x?.starred).length;
  if (kept === 8) return ui.showToast('All eight chops are starred, so there is nothing to replace', 'dim');
  projectStore.getState().update((x) => ({ ...x, pads }));
  ui.showToast(kept ? `${8 - kept} new chops found. Your ${kept} starred ${kept === 1 ? 'chop was' : 'chops were'} kept.` : hadPads ? 'Eight new chops found. Undo brings your old pads back.' : 'Eight chops found. Press A S D F J K L ; to hear them, or Find samples again for a new set.');
}

/** Shift every chop cut from this song by semitones (−12 to 12) without changing its speed. */
export function setTrackPitch(trackId: string, pitch: number): void {
  const value = Math.min(12, Math.max(-12, Math.round(pitch)));
  projectStore.getState().update((p) => {
    const t = p.tracks.find((x) => x.id === trackId);
    return !t || t.pitch === value ? p : { ...p, tracks: p.tracks.map((x) => (x.id === trackId ? { ...x, pitch: value } : x)) };
  });
}

/** Star or unstar a chop. Starred chops are kept when "Find samples" is used. */
export function toggleStar(i: number): void {
  projectStore.getState().update((p) => (p.pads[i] ? { ...p, pads: p.pads.map((pad, k) => (k === i && pad ? { ...pad, starred: !pad.starred } : pad)) } : p));
}
