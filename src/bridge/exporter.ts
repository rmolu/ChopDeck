// Runs an export: renders each file with the engine, writes the MIDI and text files, packs the ZIP
// and hands it to the browser as a download (PLAN.md §10). One file at a time, so memory stays low.
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import * as engine from '../engine';
import { projectJson, readmeText, type Normalised } from '../export/guide';
import { encodeMp3 } from '../export/mp3';
import { buildPlan, formatBytes, MP3_KBPS, type ExportGroupId, type ExportOptions, type ExportPlan, type PlanFile } from '../export/plan';
import { encodeWav } from '../export/wav';
import type { Project } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { downloadBlob } from './files';
import { toSnapshot } from './snapshot';

/** The export choices, saved with the project. */
export const exportOptions = (p: Project): ExportOptions => p.export;

/** Change export choices. Not an undo step (like choosing which pattern is shown). */
export function setExportOptions(patch: Partial<ExportOptions>): void {
  resetExport();
  projectStore.getState().updateSilently((p) => ({ ...p, export: { ...p.export, ...patch } }));
}

export function toggleExportGroup(id: ExportGroupId): void {
  const { groups } = projectStore.getState().project.export;
  setExportOptions({ groups: { ...groups, [id]: !groups[id] } });
}

export function toggleExportFile(key: string): void {
  const { off } = projectStore.getState().project.export;
  setExportOptions({ off: off.includes(key) ? off.filter((k) => k !== key) : [...off, key] });
}

/** A preset switches whole groups on or off, and clears single-file choices. */
export function applyExportPreset(groups: ExportOptions['groups']): void {
  setExportOptions({ groups: { ...groups }, off: [] });
}

/** The list of files an export of this project would contain right now. */
export function currentPlan(p: Project = projectStore.getState().project): ExportPlan {
  return buildPlan(p, exportOptions(p), {
    padReady: (i) => {
      const pad = p.pads[i];
      const track = pad && p.tracks.find((t) => t.id === pad.trackId);
      return !!track && engine.hasAudio(track.audioId);
    },
    sound: (ci) => {
      const ch = p.channels[ci];
      return ch ? engine.soundInfo(ch.sound.kind === 'kit' ? ch.sound.soundId : ch.sound.audioId) : null;
    },
  });
}

const STAGES: Record<PlanFile['group'], string> = {
  chops: 'Rendering chops',
  drums: 'Rendering drums',
  midiDrums: 'Writing MIDI',
  midiPerf: 'Writing MIDI',
  preview: 'Rendering preview',
};

let runToken = 0;
const nextFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Turn a file down to −0.1 dB if its loudest point would distort. Returns how much, in dB (0 = untouched). */
function tame(channels: Float32Array[]): number {
  let peak = 0;
  for (const data of channels) for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  if (peak <= 1) return 0;
  const gain = Math.pow(10, -0.1 / 20) / peak;
  for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= gain;
  return Math.round(-200 * Math.log10(gain)) / 10;
}

const channelsOf = (b: AudioBuffer): Float32Array[] => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));

export function cancelExport(): void {
  if (uiStore.getState().exportRun.phase !== 'running') return;
  runToken++;
  uiStore.setState({ exportRun: { phase: 'idle', stage: '', percent: 0, message: '' } });
  uiStore.getState().showToast('Export cancelled. No file was downloaded.', 'dim');
}

export async function runExport(): Promise<void> {
  const ui = uiStore.getState();
  if (ui.exportRun.phase === 'running') return;
  if (ui.recPhase !== 'off') return ui.showToast('Finish recording before exporting', 'dim');
  const token = ++runToken;
  const live = (): boolean => token === runToken;
  // The export keeps the project exactly as it was when Export was pressed.
  const project = projectStore.getState().project;
  const options = exportOptions(project);
  const plan = currentPlan(project);
  const files = plan.files.filter((f) => f.selected);
  const snapshot = toSnapshot(project, engine.hasAudio);
  const total = files.reduce((a, f) => a + f.bytes, 0) || 1;
  const progress = (stage: string, doneBytes: number): void =>
    uiStore.setState({ exportRun: { phase: 'running', stage, percent: Math.min(99, Math.round((doneBytes / total) * 95)), message: '' } });
  progress(files[0] ? STAGES[files[0].group] : 'Packaging', 0);

  // One ZIP (built in pieces), or each file as its own download.
  const chunks: Uint8Array[] = [];
  const loose: { name: string; bytes: Uint8Array }[] = [];
  let zipDone!: () => void;
  let zipFail!: (e: unknown) => void;
  const zipped = new Promise<void>((resolve, reject) => {
    zipDone = resolve;
    zipFail = reject;
  });
  const zip = options.zip
    ? new Zip((err, chunk, final) => {
        if (err) return zipFail(err);
        chunks.push(chunk);
        if (final) zipDone();
      })
    : null;
  const put = (path: string, bytes: Uint8Array, compress: boolean): void => {
    if (!zip) return void loose.push({ name: path.split('/').pop()!, bytes });
    const entry = compress ? new ZipDeflate(path, { level: 6 }) : new ZipPassThrough(path);
    zip.add(entry);
    entry.push(bytes, true);
  };

  const normalised: Normalised[] = [];
  const failed: string[] = [];
  try {
    let done = 0;
    for (const f of files) {
      progress(STAGES[f.group], done);
      await nextFrame();
      if (!live()) return;
      let bytes: Uint8Array | null = null;
      if (f.source.kind === 'data') {
        bytes = f.data ?? null;
      } else {
        const pad = f.source.kind === 'chop' ? snapshot.pads[f.source.pad] : null;
        const buffer =
          f.source.kind === 'chop'
            ? pad && (await engine.renderChop(pad, snapshot.bpm))
            : f.source.kind === 'drum'
              ? await engine.renderSound(snapshot.channels[f.source.channel].bufferId)
              : await engine.renderPreview({ loops: 2, of: snapshot });
        if (!live()) return;
        if (buffer) {
          const channels = channelsOf(buffer);
          // Peaks above full scale would distort in a file: the whole file is turned down instead.
          const down = tame(channels);
          if (down > 0) normalised.push({ path: f.path, turnedDownDb: down });
          if (f.source.kind === 'preview' && options.previewFormat === 'mp3') {
            progress('Encoding MP3', done + f.bytes / 2);
            bytes = await encodeMp3(channels, buffer.sampleRate, MP3_KBPS, async () => {
              await nextFrame();
              return live();
            });
            if (!live()) return;
          } else {
            bytes = encodeWav(channels, buffer.sampleRate, options.bitDepth);
          }
        }
      }
      if (bytes) put(f.path, bytes, f.source.kind === 'data');
      else failed.push(f.name);
      done += f.bytes;
    }
    progress('Packaging', total);
    await nextFrame();
    if (!live()) return;
    const when = new Date();
    put('project.json', strToU8(projectJson(project, options, plan, normalised, when)), true);
    put('README.txt', strToU8(readmeText(project, options, plan, normalised, when)), true);
    if (zip) {
      zip.end();
      await zipped;
    }
    if (!live()) return;
  } catch {
    if (!live()) return;
    uiStore.setState({ exportRun: { phase: 'error', stage: '', percent: 0, message: 'The export could not be made. Nothing was downloaded. Try again.' } });
    return;
  }
  const left = failed.length ? ` ${failed.length} ${failed.length === 1 ? 'file was' : 'files were'} left out (sound not loaded).` : '';
  let what: string;
  let size: number;
  if (zip) {
    size = chunks.reduce((a, c) => a + c.length, 0);
    what = `${plan.root}.zip`;
    downloadBlob(new Blob(chunks as BlobPart[], { type: 'application/zip' }), what);
  } else {
    // Browsers ask once for permission to download several files; a short gap keeps them in order.
    size = loose.reduce((a, f) => a + f.bytes.length, 0);
    what = `${loose.length} files`;
    for (const f of loose) {
      downloadBlob(new Blob([f.bytes as BlobPart]), f.name);
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  uiStore.setState({ exportRun: { phase: 'done', stage: '', percent: 100, message: `${what} saved to Downloads · ${formatBytes(size)}.${left}` } });
}

/** Back to the Export button (after a finished or failed export). */
export function resetExport(): void {
  if (uiStore.getState().exportRun.phase !== 'running') uiStore.setState({ exportRun: { phase: 'idle', stage: '', percent: 0, message: '' } });
}
