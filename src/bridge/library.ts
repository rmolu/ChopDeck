// Upload, decode, analyse, select, remove and relink songs. Knows the store, the engine and the database.
import * as engine from '../engine';
import {
  audioToKeep,
  checkDuration,
  checkUpload,
  MEMORY_WARN_FRACTION,
  STORAGE_MAX_BYTES,
  titleFromFileName,
  UPLOAD_MESSAGES,
  type UploadProblem,
} from '../model/limits';
import type { Project, TrackMeta } from '../model/schema';
import { referencedAudioIds } from '../model/validate';
import * as db from '../persistence/db';
import { sha256Hex } from '../persistence/restore';
import { projectStore } from '../store/projectStore';
import { uiStore, type AudioStatus } from '../store/uiStore';
import type { Peaks } from '../workers/peaks';
import { pickFile } from './files';
import { saver } from './session';
import { toSnapshot } from './snapshot';

const peaksCache = new Map<string, Peaks>();

/** Every background job gets a number; a result from an older job is ignored. */
let jobToken = 0;

export const getPeaks = (audioId: string): Peaks | undefined => peaksCache.get(audioId);

function setStatus(audioId: string, status: AudioStatus | null): void {
  uiStore.setState((s) => {
    const next = { ...s.audioStatus };
    if (status === null) delete next[audioId];
    else next[audioId] = status;
    return { audioStatus: next };
  });
}

/** Tell the engine which pads are playable now. */
const resync = (): void => engine.sync(toSnapshot(projectStore.getState().project, engine.hasAudio));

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

const progress = (name: string, percent: number, stage: string): void => uiStore.setState({ upload: { name, percent, stage } });

function fail(problem: UploadProblem): void {
  uiStore.setState({ upload: null, uploadError: UPLOAD_MESSAGES[problem] });
  uiStore.getState().showToast(UPLOAD_MESSAGES[problem], 'record');
}

/** Drop decoded songs that are neither on screen nor used by a pad (their files stay in storage). */
function releaseUnused(): void {
  const p = projectStore.getState().project;
  const keep = audioToKeep(p);
  for (const t of p.tracks) {
    if (!keep.has(t.audioId) && engine.hasAudio(t.audioId)) {
      engine.releaseAudio(t.audioId);
      setStatus(t.audioId, null);
    }
  }
}

async function decode(audioId: string, bytes: ArrayBuffer): Promise<Awaited<ReturnType<typeof engine.loadAudio>> | UploadProblem> {
  try {
    return await engine.loadAudio(audioId, bytes);
  } catch (err) {
    return err instanceof engine.AudioLoadError && err.code === 'memory' ? 'memory' : 'undecodable';
  }
}

/** Is there room in the browser's storage for this file? */
async function storageHasRoom(bytes: number): Promise<boolean> {
  try {
    const { usage = 0, quota = Infinity } = (await navigator.storage?.estimate?.()) ?? {};
    return usage + bytes <= Math.min(quota, STORAGE_MAX_BYTES);
  } catch {
    return true; // cannot tell: let the write itself decide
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
  const hash = await sha256Hex(bytes);
  const audioId = `audio-${hash.slice(0, 16)}`;
  const existing = before.tracks.find((t) => t.audioId === audioId);
  if (existing) {
    uiStore.setState({ upload: null });
    uiStore.getState().showToast('That song is already in the library', 'dim');
    return selectTrack(existing.id);
  }
  if (!(await storageHasRoom(file.size))) return fail('storage');

  progress(file.name, 30, 'Decoding audio');
  engine.songPause();
  // decodeAudioData empties the buffer it is given, so decode a copy and keep the original for storage.
  const info = await decode(audioId, bytes.slice(0));
  if (typeof info === 'string') return fail(info);
  const tooLong = checkDuration(info.durationSec);
  if (tooLong) {
    engine.releaseAudio(audioId);
    return fail(tooLong);
  }

  progress(file.name, 55, 'Drawing waveform');
  const peaks = await computePeaksInWorker(audioId);
  if (peaks) peaksCache.set(audioId, peaks);

  progress(file.name, 75, 'Detecting BPM');
  const detected = await engine.detectBpm(audioId);
  progress(file.name, 85, 'Estimating key');
  await new Promise((r) => setTimeout(r, 0)); // let the progress text show first
  const detectedKey = engine.detectKey(audioId);

  // Audio is written BEFORE any project that refers to it.
  progress(file.name, 92, 'Saving');
  void navigator.storage?.persist?.(); // ask the browser not to clean our storage up automatically
  saver()?.audioWriteStarted();
  let stored = true;
  try {
    await db.putAudio(audioId, { bytes, fileName: file.name, mime: file.type || 'application/octet-stream', sha256: hash, addedAt: Date.now() });
  } catch {
    stored = false;
  }
  saver()?.audioWriteFinished();
  if (!stored) {
    engine.releaseAudio(audioId);
    peaksCache.delete(audioId);
    return fail('storage');
  }
  if (token !== jobToken) return;

  const track: TrackMeta = {
    id: `track-${hash.slice(0, 12)}`,
    audioId,
    title: titleFromFileName(file.name),
    artist: '',
    fileName: file.name,
    durationSec: info.durationSec, pitch: 0,
    sampleRate: info.sampleRate,
    bpm: detected === null ? null : Math.round(detected),
    bpmSource: 'detected',
    key: detectedKey,
    sha256: hash,
    addedAt: Date.now(),
  };
  // Uploads are not undoable and clear undo history.
  const p = projectStore.getState().project;
  projectStore.getState().replace({ ...p, tracks: [track, ...p.tracks], currentTrackId: track.id });
  setStatus(audioId, 'ready');
  engine.songSeek(0);
  releaseUnused();
  resync();
  uiStore.setState((s) => ({ upload: null, peaksVersion: s.peaksVersion + 1 }));
  const toast = uiStore.getState().showToast;
  const usage = engine.memoryUsage();
  if (usage.usedBytes > usage.budgetBytes * MEMORY_WARN_FRACTION) toast('Memory is nearly full. Remove songs you are not using.', 'record');
  else toast(track.bpm ? `Loaded ${track.title} · ${track.bpm} BPM detected` : `Loaded ${track.title} · BPM not detected, set it on the BPM chip`);
}

/** Decode a song from its stored file (after a reload, a restore, or when it was released to save memory). */
export async function ensureDecoded(track: TrackMeta): Promise<AudioStatus> {
  const { audioId } = track;
  if (engine.hasAudio(audioId)) {
    if (uiStore.getState().audioStatus[audioId] !== 'ready') setStatus(audioId, 'ready');
    return 'ready';
  }
  setStatus(audioId, 'loading');
  let record: db.AudioRecord | undefined;
  try {
    record = await db.getAudio(audioId);
  } catch {
    record = undefined;
  }
  const info = record ? await decode(audioId, record.bytes.slice(0)) : 'undecodable';
  if (typeof info === 'string') {
    // Missing or undecodable: the project still opens; this song's pads are dimmed and silent.
    setStatus(audioId, 'missing');
    if (info === 'memory') uiStore.getState().showToast(UPLOAD_MESSAGES.memory, 'record');
    return 'missing';
  }
  if (!peaksCache.has(audioId)) {
    const peaks = await computePeaksInWorker(audioId);
    if (peaks) peaksCache.set(audioId, peaks);
  }
  setStatus(audioId, 'ready');
  resync();
  uiStore.setState((s) => ({ peaksVersion: s.peaksVersion + 1 }));
  return 'ready';
}

/** Startup / restore: the current song first (the app becomes usable), then songs used by pads, one at a time. */
export async function decodeProjectAudio(): Promise<void> {
  const token = ++jobToken;
  const p = projectStore.getState().project;
  const keep = audioToKeep(p);
  const current = p.tracks.find((t) => t.id === p.currentTrackId);
  const order = [...(current ? [current] : []), ...p.tracks.filter((t) => t !== current && keep.has(t.audioId))];
  for (const t of order) uiStore.getState().audioStatus[t.audioId] ?? setStatus(t.audioId, 'loading');
  for (const t of order) {
    if (token !== jobToken) return;
    await ensureDecoded(t);
  }
  // Swapped-in drum samples.
  for (const ch of p.channels) {
    if (token !== jobToken) return;
    if (ch.sound.kind !== 'user' || engine.hasAudio(ch.sound.audioId)) continue;
    const { audioId } = ch.sound;
    const record = await db.getAudio(audioId).catch(() => undefined);
    const info = record ? await decode(audioId, record.bytes.slice(0)) : 'undecodable';
    setStatus(audioId, typeof info === 'string' ? 'missing' : 'ready');
    if (typeof info !== 'string') resync();
  }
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
  if (uiStore.getState().audioStatus[track.audioId] === 'missing') return;
  progress(track.title, 40, 'Loading song');
  await ensureDecoded(track);
  if (token === jobToken) uiStore.setState({ upload: null });
  else releaseUnused(); // another song was chosen meanwhile
}

/** Remove a song: its pads are cleared, then its file is deleted. Not undoable. */
export function removeTrack(trackId: string): void {
  const p = projectStore.getState().project;
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track) return;
  const used = p.pads.filter((pad) => pad?.trackId === trackId).length;
  uiStore.setState({
    dialog: {
      title: `Remove “${track.title}”?`,
      lines: [
        used > 0 ? `${used} ${used === 1 ? 'pad uses' : 'pads use'} this song and will be cleared.` : 'No pads use this song.',
        'The song file is deleted from this browser. This cannot be undone (a backup made earlier still contains it).',
      ],
      actions: [{ label: 'Cancel' }, { label: 'Remove song', kind: 'danger', run: () => void doRemove(trackId) }],
    },
  });
}

async function doRemove(trackId: string): Promise<void> {
  const p = projectStore.getState().project;
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track) return;
  ++jobToken;
  engine.panic();
  const tracks = p.tracks.filter((t) => t.id !== trackId);
  const next: Project = {
    ...p,
    tracks,
    currentTrackId: p.currentTrackId === trackId ? (tracks[0]?.id ?? null) : p.currentTrackId,
    pads: p.pads.map((pad) => (pad?.trackId === trackId ? null : pad)),
  };
  // The project stops referring to the audio BEFORE the audio is deleted.
  projectStore.getState().replace(next);
  engine.songSeek(0);
  await saver()?.flush();
  engine.releaseAudio(track.audioId);
  peaksCache.delete(track.audioId);
  setStatus(track.audioId, null);
  try {
    // (Unless a drum channel was swapped to this very file.)
    if (!referencedAudioIds(next).includes(track.audioId)) await db.deleteAudio(track.audioId);
  } catch {
    /* left behind; unreferenced audio is removed at the next startup */
  }
  uiStore.getState().showToast(`Removed ${track.title}`, 'dim');
  void decodeProjectAudio();
}

/** A song's file is missing: choose a file to stand in for it. Chop positions are kept. */
export async function relinkTrack(trackId: string): Promise<void> {
  const track = projectStore.getState().project.tracks.find((t) => t.id === trackId);
  if (!track) return;
  const file = await pickFile('.mp3,.wav,audio/*');
  if (!file) return;
  const bytes = await file.arrayBuffer();
  const hash = await sha256Hex(bytes);
  const info = await decode(track.audioId, bytes.slice(0));
  if (typeof info === 'string') {
    setStatus(track.audioId, 'missing');
    return uiStore.getState().showToast(UPLOAD_MESSAGES[info], 'record');
  }
  const accept = async (): Promise<void> => {
    try {
      await db.putAudio(track.audioId, { bytes, fileName: file.name, mime: file.type || 'application/octet-stream', sha256: hash, addedAt: Date.now() });
    } catch {
      engine.releaseAudio(track.audioId);
      return uiStore.getState().showToast(UPLOAD_MESSAGES.storage, 'record');
    }
    const p = projectStore.getState().project;
    projectStore.getState().replace({
      ...p,
      tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, sha256: hash, fileName: file.name, durationSec: info.durationSec, pitch: 0, sampleRate: info.sampleRate } : t)),
    });
    peaksCache.delete(track.audioId);
    const peaks = await computePeaksInWorker(track.audioId);
    if (peaks) peaksCache.set(track.audioId, peaks);
    setStatus(track.audioId, 'ready');
    resync();
    uiStore.setState((s) => ({ peaksVersion: s.peaksVersion + 1 }));
    uiStore.getState().showToast(`Relinked ${track.title}`);
  };
  // Same file: accepted silently. A different file: only after asking.
  if (hash === track.sha256) return accept();
  const diff = Math.abs(info.durationSec - track.durationSec);
  uiStore.setState({
    dialog: {
      title: 'This file looks different',
      lines: [`Its length differs by ${diff.toFixed(1)} s from the original “${track.fileName}”.`, 'Chop positions are kept, so chops may land on different sounds. Use it anyway?'],
      actions: [
        {
          label: 'Cancel',
          run: () => {
            engine.releaseAudio(track.audioId);
            setStatus(track.audioId, 'missing');
          },
        },
        { label: 'Use anyway', kind: 'primary', run: () => void accept() },
      ],
    },
  });
}

/** Forget everything decoded (before a restore swaps the whole project). */
export function resetLibrary(): void {
  ++jobToken;
  for (const id of engine.loadedAudioIds()) if (id.startsWith('audio-') || id.startsWith('rev:')) engine.releaseAudio(id);
  peaksCache.clear();
  uiStore.setState({ audioStatus: {}, upload: null, uploadError: null });
}
