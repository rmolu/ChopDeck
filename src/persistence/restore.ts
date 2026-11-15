// Restore from a .chopdeck backup (PLAN.md §8.4). Checking never changes anything.
import { strFromU8, unzipSync } from 'fflate';
import type { Project } from '../model/schema';
import { parseProject, referencedAudioIds } from '../model/validate';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION, type BackupManifest } from './backup';
import type { AudioRecord } from './db';

export type RestoreProblem = 'not-backup' | 'damaged' | 'newer' | 'audio-missing';

export const RESTORE_MESSAGES: Record<RestoreProblem, string> = {
  'not-backup': 'This is not a ChopDeck backup file.',
  damaged: 'This backup file is damaged and cannot be restored.',
  newer: 'This backup was made with a newer version of ChopDeck.',
  'audio-missing': 'This backup is missing some of its audio and cannot be restored.',
};

export interface CheckedBackup {
  project: Project;
  audio: Map<string, AudioRecord>;
  summary: { name: string; songs: number; chops: number; createdAt: string };
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MIME: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac' };

/** ZIP readable -> manifest format/version -> project valid -> every referenced audio present with matching sha256. */
export async function checkBackup(bytes: Uint8Array): Promise<{ ok: true; backup: CheckedBackup } | { ok: false; problem: RestoreProblem }> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return { ok: false, problem: 'not-backup' };
  }
  if (!files['manifest.json']) return { ok: false, problem: 'not-backup' };
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(strFromU8(files['manifest.json'])) as BackupManifest;
  } catch {
    return { ok: false, problem: 'damaged' };
  }
  if (typeof manifest !== 'object' || manifest === null || manifest.format !== BACKUP_FORMAT) return { ok: false, problem: 'not-backup' };
  if (typeof manifest.formatVersion !== 'number') return { ok: false, problem: 'damaged' };
  if (manifest.formatVersion > BACKUP_FORMAT_VERSION) return { ok: false, problem: 'newer' };
  if (!files['project.json'] || !Array.isArray(manifest.audio)) return { ok: false, problem: 'damaged' };

  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(files['project.json']));
  } catch {
    return { ok: false, problem: 'damaged' };
  }
  const parsed = parseProject(raw);
  if (!parsed.ok) return { ok: false, problem: parsed.reason === 'newer' ? 'newer' : 'damaged' };
  const project = parsed.project;

  const audio = new Map<string, AudioRecord>();
  for (const audioId of referencedAudioIds(project)) {
    const entry = manifest.audio.find((a) => a.audioId === audioId);
    const data = entry && typeof entry.path === 'string' ? files[entry.path] : undefined;
    if (!entry || !data) return { ok: false, problem: 'audio-missing' };
    if ((await sha256Hex(data)) !== entry.sha256) return { ok: false, problem: 'damaged' };
    const ext = entry.path.split('.').pop() ?? '';
    audio.set(audioId, {
      bytes: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer,
      fileName: String(entry.fileName),
      mime: MIME[ext] ?? 'application/octet-stream',
      sha256: entry.sha256,
      addedAt: Date.now(),
    });
  }
  return {
    ok: true,
    backup: {
      project,
      audio,
      summary: {
        name: project.name,
        songs: project.tracks.length,
        chops: project.pads.filter(Boolean).length,
        createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : '',
      },
    },
  };
}
