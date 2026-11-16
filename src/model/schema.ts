// The project's shape, described once (PLAN.md §7.1). The same description will check saved and
// imported files (Milestone 5) and generates the TypeScript types used everywhere.
import { z } from 'zod';

export const PATTERN_IDS = ['A', 'B', 'C', 'D'] as const;
export const patternIdSchema = z.enum(PATTERN_IDS);

export const trackMetaSchema = z.object({
  id: z.string(),
  audioId: z.string(),
  title: z.string(),
  artist: z.string(),
  fileName: z.string(),
  durationSec: z.number().positive(),
  /** Shifts every chop cut from this song, in semitones, without changing its speed. */
  pitch: z.number().int().min(-12).max(12).default(0),
  sampleRate: z.number().positive(),
  bpm: z.number().positive().nullable(),
  bpmSource: z.enum(['detected', 'manual']),
  key: z.string().nullable(),
  sha256: z.string(),
  addedAt: z.number(),
});

export const padSchema = z.object({
  name: z.string(),
  trackId: z.string(),
  start: z.number().min(0),
  end: z.number().min(0),
  pitch: z.number().int().min(-12).max(12),
  vol: z.number().min(0).max(1),
  hp: z.number().min(0).max(1),
  lp: z.number().min(0).max(1),
  attack: z.number().min(0).max(1),
  release: z.number().min(0).max(1),
  mode: z.enum(['oneshot', 'gate', 'loop']),
  reverse: z.boolean(),
  sync: z.boolean(),
  /** A starred chop is a keeper: "Find samples" leaves it alone. */
  starred: z.boolean().default(false),
});

export const noteSchema = z.object({
  id: z.string(),
  /** Where the note starts, in steps (16th notes) from the bar start. Whole numbers on the normal grid; thirds on the triplet grids. */
  step: z.number().min(0).max(63.999),
  len: z.number().min(0.1).max(32),
  pitch: z.number().int().min(0).max(127),
  vel: z.number().int().min(1).max(127),
});

export const soundRefSchema = z.union([
  z.object({ kind: z.literal('kit'), soundId: z.string() }),
  z.object({ kind: z.literal('user'), audioId: z.string() }),
]);

export const channelSchema = z.object({
  id: z.string(),
  name: z.string(),
  sound: soundRefSchema,
  sampleName: z.string(),
  custom: z.boolean(),
  vol: z.number().min(0).max(1),
  mute: z.boolean(),
  root: z.number().int().min(24).max(96),
  play: z.enum(['oneshot', 'hold']),
  /** A built-in instrument (its preset ID) instead of a sample. Instrument channels can play chords. Null = a drum channel. */
  instrument: z.string().nullable().default(null),
  /** THE note data: the drum rack and the piano roll are two views of these lists. */
  patterns: z.record(patternIdSchema, z.array(noteSchema)),
});

export const perfNoteSchema = z.object({
  id: z.string(),
  lane: z.number().int().min(0).max(7),
  start: z.number().min(0),
  len: z.number().positive(),
  vel: z.number().int().min(1).max(127),
});

/** The choices on the Export screen. Projects saved before a choice existed get its default. */
export const exportSettingsSchema = z.object({
  bitDepth: z.union([z.literal(16), z.literal(24)]).default(24),
  groups: z
    .object({
      chops: z.boolean().default(true),
      drums: z.boolean().default(true),
      midiDrums: z.boolean().default(true),
      midiPerf: z.boolean().default(true),
      preview: z.boolean().default(true),
    })
    .default({ chops: true, drums: true, midiDrums: true, midiPerf: true, preview: true }),
  /** Keys of single files switched off. */
  off: z.array(z.string()).max(200).default([]),
  previewFormat: z.enum(['wav', 'mp3']).default('wav'),
  daw: z.enum(['ableton', 'fl', 'logic', 'other']).default('ableton'),
  straightMidi: z.boolean().default(false),
  zip: z.boolean().default(true),
});

/** The one grid used for recording, drawing, the piano roll and the rack. b = fraction of a beat, s = fraction of a step (a step is a quarter of a beat). */
export const QUANTIZE_IDS = ['Off', 'b/2', 'b/3', 'b/4', 'b/6', 's/2', 's/3', 's/4', 's/6'] as const;
export const SCALE_TYPES = ['off', 'major', 'minor', 'maj-pent', 'min-pent', 'blues', 'dorian', 'harm-minor'] as const;
/** Scale highlighting in the piano roll: root is 0 (C) to 11 (B). */
export const scaleSchema = z.object({ root: z.number().int().min(0).max(11).default(0), type: z.enum(SCALE_TYPES).default('off') });

export const projectSchema = z.object({
  schemaVersion: z.literal(2),
  id: z.string(),
  name: z.string().min(1).max(80),
  bpm: z.number().int().min(60).max(180),
  loop: z.boolean(),
  metronome: z.boolean(),
  padOverlap: z.boolean(),
  tracks: z.array(trackMetaSchema),
  currentTrackId: z.string().nullable(),
  pads: z.array(padSchema.nullable()).length(8),
  groove: z.string(),
  kit: z.string(),
  variation: patternIdSchema,
  swing: z.number().min(0).max(75),
  quantize: z.enum(QUANTIZE_IDS),
  channels: z.array(channelSchema).min(1).max(11),
  /** Patterns are 4 bars long. While this is on, bars 1–2 simply play twice and bars 3–4 are not used. */
  repeatHalf: z.boolean().default(true),
  scale: scaleSchema.default({ root: 0, type: 'off' }),
  perfBars: z.union([z.literal(4), z.literal(8)]),
  /** The performance of the pattern that is selected now. */
  perfNotes: z.array(perfNoteSchema),
  /** The performances of the other three patterns, kept while they are not selected. */
  perfStash: z.record(patternIdSchema, z.array(perfNoteSchema)).default({ A: [], B: [], C: [], D: [] }),
  export: exportSettingsSchema,
});

export type PatternId = z.infer<typeof patternIdSchema>;
export type TrackMeta = z.infer<typeof trackMetaSchema>;
export type Pad = z.infer<typeof padSchema>;
export type Note = z.infer<typeof noteSchema>;
export type SoundRef = z.infer<typeof soundRefSchema>;
export type Channel = z.infer<typeof channelSchema>;
export type PerfNote = z.infer<typeof perfNoteSchema>;
export type Scale = z.infer<typeof scaleSchema>;
export type ExportSettings = z.infer<typeof exportSettingsSchema>;
export type Project = z.infer<typeof projectSchema>;
