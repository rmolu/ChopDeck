// Upload, decode, analyse and select songs. Knows both the store and the engine.
import * as engine from '../engine';
import {
  audioToKeep,
  checkDuration,
  checkUpload,
  MEMORY_WARN_FRACTION,
  titleFromFileName,
  UPLOAD_MESSAGES,
  type UploadProblem,
} from '../model/limits';
import type { TrackMeta } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import type { Peaks } from '../workers/peaks';

// Original uploaded files, kept so a song that was released from memory can be decoded again.
// (Milestone 5 moves these into the browser's local database so they survive a reload.)
const sources = new Map<string, Blob>();
const peaksCache = new Map<string, Peaks>();

/** Every background job gets a number; a result from an older job is ignored. */
let jobToken = 0;

export const getPeaks = (audioId: string): Peaks | undefined => peaksCache.get(audioId);

function computePeaksInWorker(audioId: string): Promise<Peaks | null> {
  const mono = engine.getMono(audioId);
  if (!mono) return Promise.resolve(null);
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../workers/peaks.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Peaks>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = () => {
      worker.terminate();
      resolve(null);
    };
    // The mono copy is handed over (not duplicated) and freed when the worker ends.
    worker.postMessage(mono, [mono.samples.buffer]);
  });
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const progress = (name: string, percent: number, stage: string): void => uiStore.setState({ upload: { name, percent, stage } });

function fail(problem: UploadProblem): void {
  uiStore.setState({ upload: null, uploadError: UPLOAD_MESSAGES[problem] });
  uiStore.getState().showToast(UPLOAD_MESSAGES[problem], 'record');
}

/** Drop decoded songs that are neither on screen nor used by a pad (their files are kept). */
function releaseUnused(): void {
  const p = projectStore.getState().project;
  const keep = audioToKeep(p);
  for (const t of p.tracks) if (!keep.has(t.audioId)) engine.releaseAudio(t.audioId);
}

async function decode(audioId: string, bytes: ArrayBuffer): Promise<Awaited<ReturnType<typeof engine.loadAudio>> | UploadProblem> {
  try {
    return await engine.loadAudio(audioId, bytes);
  } catch (err) {
    return err instanceof engine.AudioLoadError && err.code === 'memory' ? 'memory' : 'undecodable';
  }
}

export async function uploadFile(file: File): Promise<void> {
  const ui = uiStore.getState();
  if (ui.upload) return; // one at a time
  const before = projectStore.getState().project;
  const problem = checkUpload(file, before.tracks.length);
  if (problem) return fail(problem);

  const token = ++jobToken;
  uiStore.setState({ uploadError: null });
  void engine.resume();
  progress(file.name, 10, 'Reading file');
  const bytes = await file.arrayBuffer();
  const hash = await sha256(bytes);
  const audioId = `audio-${hash.slice(0, 16)}`;
  if (before.tracks.some((t) => t.audioId === audioId)) {
    uiStore.setState({ upload: null });
    uiStore.getState().showToast('That song is already in the library', 'dim');
    const existing = before.tracks.find((t) => t.audioId === audioId)!;
    return selectTrack(existing.id);
  }

  progress(file.name, 30, 'Decoding audio');
  // Free whatever is not needed before decoding something new.
  engine.songPause();
  const info = await decode(audioId, bytes);
  if (typeof info === 'string') return fail(info);
  const tooLong = checkDuration(info.durationSec);
  if (tooLong) {
    engine.releaseAudio(audioId);
    return fail(tooLong);
  }

  progress(file.name, 60, 'Drawing waveform');
  const peaks = await computePeaksInWorker(audioId);
  if (peaks) peaksCache.set(audioId, peaks);

  progress(file.name, 85, 'Detecting BPM');
  const detected = await engine.detectBpm(audioId);
  if (token !== jobToken) return;

  sources.set(audioId, file);
  const track: TrackMeta = {
    id: `track-${hash.slice(0, 12)}`,
    audioId,
    title: titleFromFileName(file.name),
    artist: '',
    fileName: file.name,
    durationSec: info.durationSec,
    sampleRate: info.sampleRate,
    bpm: detected === null ? null : Math.round(detected),
    bpmSource: 'detected',
    key: null,
    sha256: hash,
    addedAt: Date.now(),
  };
  // Uploads are not undoable and clear undo history.
  const p = projectStore.getState().project;
  projectStore.getState().replace({ ...p, tracks: [track, ...p.tracks], currentTrackId: track.id });
  engine.songSeek(0);
  releaseUnused();
  uiStore.setState((s) => ({ upload: null, peaksVersion: s.peaksVersion + 1 }));
  const toast = uiStore.getState().showToast;
  const usage = engine.memoryUsage();
  if (usage.usedBytes > usage.budgetBytes * MEMORY_WARN_FRACTION) toast('Memory is nearly full. Remove songs you are not using.', 'record');
  else toast(track.bpm ? `Loaded ${track.title} · ${track.bpm} BPM detected` : `Loaded ${track.title} · BPM not detected, set it on the BPM chip`);
}

export async function selectTrack(trackId: string): Promise<void> {
  const p = projectStore.getState().project;
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track || p.currentTrackId === trackId) return;
  const token = ++jobToken;
  engine.songPause();
  engine.songSeek(0);
  projectStore.getState().updateSilently((x) => ({ ...x, currentTrackId: trackId }));
  releaseUnused();
  if (engine.hasAudio(track.audioId)) return;

  // It was released to save memory: decode it again from the kept file.
  const blob = sources.get(track.audioId);
  if (!blob) return;
  progress(track.title, 40, 'Loading song');
  const info = await decode(track.audioId, await blob.arrayBuffer());
  if (token !== jobToken) {
    // Another song was chosen meanwhile; this result is not needed.
    if (typeof info !== 'string') releaseUnused();
    return;
  }
  if (typeof info === 'string') return fail(info);
  if (!peaksCache.has(track.audioId)) {
    const peaks = await computePeaksInWorker(track.audioId);
    if (peaks) peaksCache.set(track.audioId, peaks);
  }
  uiStore.setState((s) => ({ upload: null, peaksVersion: s.peaksVersion + 1 }));
  // Tell the engine the song is ready again.
  projectStore.getState().updateSilently((x) => ({ ...x }));
}
