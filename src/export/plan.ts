// PURE: project + options -> the exact list of files an export will contain (PLAN.md §10).
// The Export screen shows this list and the exporter writes exactly this list.
import { EXPORT_RATE } from '../engine/constants';
import { semitoneRatio, stepDur } from '../engine/math';
import { PAD_LABELS, padColor } from '../model/pads';
import { PATTERN_IDS, type Channel, type ExportSettings, type Pad, type Project } from '../model/schema';
import { perfNotesOf } from '../model/patterns';
import { slugify } from '../persistence/backup';
import { drumMidi, isPitched, patternBars, performanceMidi, pitchedMidi } from './midi';

export type ExportGroupId = 'chops' | 'drums' | 'midiDrums' | 'midiPerf' | 'preview';
export const GROUP_IDS: ExportGroupId[] = ['chops', 'drums', 'midiDrums', 'midiPerf', 'preview'];
export type ExportOptions = ExportSettings;
export type DawId = ExportSettings['daw'];

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  groups: { chops: true, drums: true, midiDrums: true, midiPerf: true, preview: true },
  off: [],
  bitDepth: 24,
  previewFormat: 'wav',
  daw: 'ableton',
  straightMidi: false,
  zip: true,
};

export const PRESETS: { label: string; groups: ExportOptions['groups'] }[] = [
  { label: 'Everything', groups: { chops: true, drums: true, midiDrums: true, midiPerf: true, preview: true } },
  { label: 'Audio only', groups: { chops: true, drums: true, midiDrums: false, midiPerf: false, preview: true } },
  { label: 'MIDI only', groups: { chops: false, drums: false, midiDrums: true, midiPerf: true, preview: false } },
];

/** DAWs name octaves differently: MIDI note 60 is C3 in Ableton and Logic, C5 in FL Studio, C4 elsewhere. */
export const DAWS: { id: DawId; label: string; octaveOffset: number }[] = [
  { id: 'ableton', label: 'Ableton Live', octaveOffset: -2 },
  { id: 'fl', label: 'FL Studio', octaveOffset: 0 },
  { id: 'logic', label: 'Logic Pro', octaveOffset: -2 },
  { id: 'other', label: 'Other DAW', octaveOffset: -1 },
];
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const dawNoteName = (note: number, daw: DawId): string =>
  `${NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) + DAWS.find((d) => d.id === daw)!.octaveOffset}`;

export type FileSource =
  | { kind: 'chop'; pad: number }
  | { kind: 'drum'; channel: number }
  | { kind: 'data' }
  | { kind: 'preview' };

export interface PlanFile {
  key: string;
  group: ExportGroupId;
  /** Path inside the package, e.g. `audio/chops/a_chop-a.wav`. */
  path: string;
  name: string;
  /** Size in bytes (exact for MIDI, a close estimate for audio). */
  bytes: number;
  /** Shown instead of the size (e.g. "12 hits"). */
  meta: string | null;
  color: string;
  selected: boolean;
  source: FileSource;
  /** Ready-made contents (MIDI). */
  data?: Uint8Array;
}

export interface ExportPlan {
  /** Folder / ZIP name without extension. */
  root: string;
  files: PlanFile[];
  /** Things left out, in plain words (e.g. a chop whose song file is missing). */
  skipped: string[];
}

/** What the plan needs to know that is not in the project. */
export interface PlanInfo {
  /** Is this pad's song decoded and playable? */
  padReady(index: number): boolean;
  /** Length and channel count of a drum channel's sound, or null if it is not loaded. */
  sound(channelIndex: number): { seconds: number; channels: number } | null;
}

export const PAD_FILE_KEYS = ['a', 's', 'd', 'f', 'j', 'k', 'l', 'semi'] as const;

const keySlug = (key: string): string => key.replace(/♯/g, 's').replace(/♭/g, 'b').replace(/[^A-Za-z0-9]/g, '');

export function packageRoot(p: Project): string {
  const key = p.tracks.find((t) => t.id === p.currentTrackId)?.key;
  return `${slugify(p.name)}_${p.bpm}bpm${key ? `_${keySlug(key)}` : ''}`;
}

/** How long one pass of a chop lasts once pitch and sync speed are printed in. */
export function chopSeconds(pad: Pad, p: Project): number {
  const trackBpm = p.tracks.find((t) => t.id === pad.trackId)?.bpm ?? null;
  const sync = pad.sync && trackBpm ? p.bpm / trackBpm : 1;
  return (pad.end - pad.start) / (semitoneRatio(pad.pitch) * sync);
}

/** MP3 preview quality. */
export const MP3_KBPS = 192;

export const wavBytes = (seconds: number, channels: number, bitDepth: 16 | 24): number =>
  44 + Math.ceil(seconds * EXPORT_RATE) * channels * (bitDepth / 8);

/** Two passes of the loop plus about a second of ring-out. */
export const previewSeconds = (p: Project): number => 2 * p.perfBars * 16 * stepDur(p.bpm) + 1;

export const chopFileName = (index: number, pad: Pad): string => `${PAD_FILE_KEYS[index]}_${slugify(pad.name)}.wav`;
export const drumFileName = (index: number, ch: Channel): string =>
  `${String(index + 1).padStart(2, '0')}_${slugify(ch.sampleName.replace(/\.[^.]+$/, ''))}.wav`;
export const pitchedMidiName = (ch: Channel, pattern: string): string => `${slugify(ch.name)}_pattern_${pattern}.mid`;

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildPlan(p: Project, o: ExportOptions, info: PlanInfo): ExportPlan {
  const files: PlanFile[] = [];
  const skipped: string[] = [];
  const add = (f: Omit<PlanFile, 'selected' | 'name'>): void => {
    files.push({ ...f, name: f.path.split('/').pop()!, selected: o.groups[f.group] && !o.off.includes(f.key) });
  };

  p.pads.forEach((pad, i) => {
    if (!pad) return;
    if (!info.padReady(i)) return void skipped.push(`Chop ${PAD_LABELS[i]} (${pad.name}): its song file is missing or still loading.`);
    add({ key: `chop${i}`, group: 'chops', path: `audio/chops/${chopFileName(i, pad)}`, bytes: wavBytes(chopSeconds(pad, p), 2, o.bitDepth), meta: null, color: padColor(i), source: { kind: 'chop', pad: i } });
  });

  p.channels.forEach((ch, ci) => {
    if (ch.instrument) return; // built-in instruments have no sample file: they travel as MIDI and in the preview
    const sound = info.sound(ci);
    if (!sound) return void skipped.push(`${ch.name} (${ch.sampleName}): its sound is missing or still loading.`);
    add({ key: `drum${ci}`, group: 'drums', path: `audio/drums/${drumFileName(ci, ch)}`, bytes: wavBytes(sound.seconds, sound.channels, o.bitDepth), meta: null, color: 'oklch(0.75 0.01 265)', source: { kind: 'drum', channel: ci } });
  });

  const midi = { straight: o.straightMidi };
  const playing = (n: { step: number }): boolean => n.step < patternBars(p) * 16;
  for (const id of PATTERN_IDS) {
    const data = drumMidi(p, id, midi);
    if (!data) continue;
    const hits = p.channels.filter((c) => !isPitched(c)).reduce((a, c) => a + c.patterns[id].filter(playing).length, 0);
    add({ key: `midi${id}`, group: 'midiDrums', path: `midi/drums_pattern_${id}.mid`, bytes: data.length, meta: count(hits, 'hit'), color: 'var(--accent)', source: { kind: 'data' }, data });
  }
  p.channels.forEach((ch, ci) => {
    for (const id of PATTERN_IDS) {
      const data = pitchedMidi(p, ci, id, midi);
      if (!data) continue;
      add({ key: `mel${ci}${id}`, group: 'midiDrums', path: `midi/${pitchedMidiName(ch, id)}`, bytes: data.length, meta: count(ch.patterns[id].filter(playing).length, 'note'), color: 'var(--accent)', source: { kind: 'data' }, data });
    }
  });

  for (const id of PATTERN_IDS) {
    const perf = performanceMidi(p, id);
    if (!perf) continue;
    const notes = perfNotesOf(p, id).filter((n) => n.start < p.perfBars * 16).length;
    add({ key: `perf${id}`, group: 'midiPerf', path: `midi/performance_pattern_${id}_${p.perfBars}bars.mid`, bytes: perf.length, meta: count(notes, 'note'), color: padColor(5), source: { kind: 'data' }, data: perf });
  }

  const sec = previewSeconds(p);
  add({
    key: 'preview',
    group: 'preview',
    path: `preview/${slugify(p.name)}_pattern-${p.variation}_${p.bpm}bpm.${o.previewFormat}`,
    bytes: o.previewFormat === 'wav' ? wavBytes(sec, 2, o.bitDepth) : Math.round((sec * MP3_KBPS * 1000) / 8),
    meta: `${p.perfBars} bars ×2`,
    color: 'var(--success)',
    source: { kind: 'preview' },
  });

  return { root: packageRoot(p), files, skipped };
}

export const formatBytes = (b: number): string => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`);
