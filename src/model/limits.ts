// Hard limits (PLAN.md §7.3, §9). More arrive with the features that need them.
export const BPM_MIN = 60;
export const BPM_MAX = 180;
export const PROJECT_NAME_MAX = 80;
export const HISTORY_MAX = 100;

export const clampBpm = (bpm: number): number => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm)));

/** Trim, collapse to one line, limit length. Empty names are rejected (null). */
export function cleanProjectName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, PROJECT_NAME_MAX);
  return name.length > 0 ? name : null;
}

// ---- Songs (PLAN.md §9) ----
export const SONG_MAX_BYTES = 150 * 1024 * 1024;
export const SONG_MAX_SEC = 12 * 60;
export const MAX_TRACKS = 24;
export const TRACK_BPM_MIN = 40;
export const TRACK_BPM_MAX = 250;
export const MEMORY_WARN_FRACTION = 0.8;

// ---- User drum samples (PLAN.md §9) ----
export const SAMPLE_MAX_BYTES = 20 * 1024 * 1024;
export const SAMPLE_MAX_SEC = 15;

export type UploadProblem = 'library-full' | 'not-audio' | 'too-large' | 'too-long' | 'undecodable' | 'memory' | 'storage';

/** All stored source files together (PLAN.md §9). */
export const STORAGE_MAX_BYTES = 1024 * 1024 * 1024;

export const UPLOAD_MESSAGES: Record<UploadProblem, string> = {
  'library-full': 'The library is full (24 songs). Remove a song first.',
  'not-audio': 'ChopDeck cannot open this kind of file. Use an MP3 or WAV.',
  'too-large': 'This file is too large. Songs can be up to 150 MB.',
  'too-long': 'This song is too long. Songs can be up to 12 minutes.',
  undecodable: 'This file could not be read as audio. Try a different MP3 or WAV.',
  memory: 'Not enough memory. Remove a song or clear pads using other songs.',
  storage: 'Not enough browser storage for this file. Remove a song or free disk space.',
};

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'wave', 'm4a', 'aac', 'ogg', 'flac', 'aif', 'aiff'];

/** Checks that can be made before reading the file. Null = fine so far. */
export function checkUpload(file: { name: string; type: string; size: number }, trackCount: number): UploadProblem | null {
  if (trackCount >= MAX_TRACKS) return 'library-full';
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  const looksAudio = file.type.startsWith('audio/') || AUDIO_EXTENSIONS.includes(ext);
  if (!looksAudio) return 'not-audio';
  if (file.size > SONG_MAX_BYTES) return 'too-large';
  return null;
}

export const checkDuration = (durationSec: number): UploadProblem | null => (durationSec > SONG_MAX_SEC ? 'too-long' : null);

export const clampTrackBpm = (bpm: number): number => Math.min(TRACK_BPM_MAX, Math.max(TRACK_BPM_MIN, Math.round(bpm * 10) / 10));

/** "My_Song-final.mp3" -> "My Song final" */
export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (base || 'Untitled song').slice(0, 80);
}

/** Songs that must stay decoded: the current one and every one used by a pad. */
export function audioToKeep(p: {
  currentTrackId: string | null;
  tracks: { id: string; audioId: string }[];
  pads: ({ trackId: string } | null)[];
}): Set<string> {
  const trackIds = new Set<string>();
  if (p.currentTrackId) trackIds.add(p.currentTrackId);
  for (const pad of p.pads) if (pad) trackIds.add(pad.trackId);
  return new Set(p.tracks.filter((t) => trackIds.has(t.id)).map((t) => t.audioId));
}

export const MUSICAL_KEYS: string[] = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'].flatMap((k) => [k, `${k}m`]);
