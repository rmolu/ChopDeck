// Everything read from the local database or from a backup file passes through here (PLAN.md §7.3):
// migrate -> shape check -> range clamps and limits -> reference check. Unknown fields are dropped.
import { CHOP_MAX_SEC, CHOP_MIN_SEC } from './pads';
import { BPM_MAX, BPM_MIN, MAX_TRACKS } from './limits';
import { migrate } from './migrate';
import { applyGroove, applyKit, hasAnyDrumNotes } from './patterns';
import { PATTERN_IDS, projectSchema, type Project } from './schema';

/** Drum channels: one note per position (48 covers the finest triplet grid twice over). Instruments: chords. */
export const MAX_NOTES_PER_PATTERN = 400;
export const MAX_INSTRUMENT_NOTES = 800;
export const MAX_PERF_NOTES = 2000;

export type ParseResult = { ok: true; project: Project } | { ok: false; reason: 'newer' | 'invalid'; detail: string };

const clampNumber = (v: unknown, lo: number, hi: number): unknown => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : v);

/** Pull slightly out-of-range numbers back into range instead of rejecting the whole project. */
function clampRanges(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  out.bpm = typeof data.bpm === 'number' ? Math.round(clampNumber(data.bpm, BPM_MIN, BPM_MAX) as number) : data.bpm;
  out.swing = clampNumber(data.swing, 0, 75);
  if (Array.isArray(data.pads)) {
    out.pads = data.pads.map((pad) => {
      if (typeof pad !== 'object' || pad === null) return pad;
      const p = { ...(pad as Record<string, unknown>) };
      p.pitch = typeof p.pitch === 'number' ? Math.round(clampNumber(p.pitch, -12, 12) as number) : p.pitch;
      for (const k of ['vol', 'hp', 'lp', 'attack', 'release']) p[k] = clampNumber(p[k], 0, 1);
      return p;
    });
  }
  return out;
}

const KIT_SOUND_ID = /^[a-z0-9-]+\.[a-z0-9-]+@\d+$/;

function checkLimitsAndReferences(p: Project): string | null {
  if (p.tracks.length > MAX_TRACKS) return 'too many songs';
  if (p.perfNotes.length > MAX_PERF_NOTES || Object.values(p.perfStash).some((n) => n.length > MAX_PERF_NOTES)) return 'too many performance notes';
  const trackIds = new Set(p.tracks.map((t) => t.id));
  if (trackIds.size !== p.tracks.length) return 'two songs share an ID';
  if (p.currentTrackId !== null && !trackIds.has(p.currentTrackId)) return 'the current song does not exist';
  for (const pad of p.pads) {
    if (!pad) continue;
    const track = p.tracks.find((t) => t.id === pad.trackId);
    if (!track) return 'a pad uses a song that does not exist';
    const length = pad.end - pad.start;
    if (length < CHOP_MIN_SEC - 1e-6 || length > CHOP_MAX_SEC + 1e-6) return 'a chop has an impossible length';
  }
  if (p.channels.filter((c) => c.instrument === null).length > 7) return 'too many drum channels';
  if (p.channels.filter((c) => c.instrument !== null).length > 4) return 'too many instruments';
  for (const ch of p.channels) {
    if (ch.sound.kind === 'kit' && !KIT_SOUND_ID.test(ch.sound.soundId)) return 'a drum channel uses an unknown sound';
    for (const id of PATTERN_IDS) {
      const notes = ch.patterns[id];
      const poly = ch.instrument !== null;
      if (notes.length > (poly ? MAX_INSTRUMENT_NOTES : MAX_NOTES_PER_PATTERN)) return 'a pattern has too many notes';
      const key = (n: (typeof notes)[number]): string => `${n.step.toFixed(3)}${poly ? `:${n.pitch}` : ''}`;
      if (new Set(notes.map(key)).size !== notes.length) return 'two notes start on the same step';
      if (notes.some((n) => n.step + n.len > 64.001)) return 'a note runs past the end of the pattern';
    }
  }
  return null;
}

/**
 * Projects saved before the drum sequencer existed have no drum notes and the early sound names.
 * They get the groove and kit a new project starts with. (Runs once: it changes the names.)
 */
function fillEarlyProject(p: Project): Project {
  const early = !hasAnyDrumNotes(p) && p.channels[2]?.sampleName === 'Closed hat' && !p.channels[2].custom;
  return early ? applyKit(applyGroove(p, 'trap'), 'trap-essentials') : p;
}

export function parseProject(raw: unknown): ParseResult {
  const migrated = migrate(raw);
  if (!migrated.ok) return { ok: false, reason: migrated.reason, detail: migrated.reason === 'newer' ? 'made with a newer version' : 'not a project' };
  const parsed = projectSchema.safeParse(clampRanges(migrated.data));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: 'invalid', detail: `${issue?.path.join('.') || 'project'}: ${issue?.message ?? 'wrong shape'}` };
  }
  const problem = checkLimitsAndReferences(parsed.data);
  if (problem) return { ok: false, reason: 'invalid', detail: problem };
  return { ok: true, project: fillEarlyProject(parsed.data) };
}

/** Every audio file the project needs: its songs, and any user-swapped drum samples. */
export function referencedAudioIds(p: Project): string[] {
  const ids = new Set(p.tracks.map((t) => t.audioId));
  for (const ch of p.channels) if (ch.sound.kind === 'user') ids.add(ch.sound.audioId);
  return [...ids];
}
