// Backup file: a downloadable .chopdeck (a ZIP) with the project and ALL source audio (PLAN.md §8.3).
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { CURRENT_SCHEMA_VERSION } from '../model/migrate';
import type { Project } from '../model/schema';
import { referencedAudioIds } from '../model/validate';
import type { AudioRecord } from './db';

export const BACKUP_FORMAT = 'chopdeck-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const APP_VERSION = '0.1.0';

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  createdAt: string;
  audio: { audioId: string; fileName: string; path: string; size: number; sha256: string }[];
}

export const slugify = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'project';

/** {project-slug}_{YYYY-MM-DD_HHmm}.chopdeck */
export function backupFileName(projectName: string, when: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}_${two(when.getHours())}${two(when.getMinutes())}`;
  return `${slugify(projectName)}_${stamp}.chopdeck`;
}

const extension = (fileName: string): string => {
  const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  return ext || 'bin';
};

export class BackupError extends Error {
  constructor(public missingAudioId: string) {
    super('audio missing');
  }
}

/**
 * Build the backup in pieces: one audio file at a time is read and written, so a large library
 * never needs one giant block of memory. Returns the ZIP as a list of chunks.
 * Generated and bundled kit sounds are not included: they are part of the app.
 */
export async function buildBackup(
  project: Project,
  getAudio: (audioId: string) => Promise<AudioRecord | undefined>,
  when: Date = new Date(),
  /** Songs whose file is missing locally cannot be backed up; skip them only if the caller says so. */
  skipMissing = false,
): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  let finish!: () => void;
  let fail!: (e: unknown) => void;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const zip = new Zip((err, chunk, final) => {
    if (err) return fail(err);
    chunks.push(chunk);
    if (final) finish();
  });
  const addText = (path: string, text: string): void => {
    const file = new ZipDeflate(path, { level: 6 });
    zip.add(file);
    file.push(strToU8(text), true);
  };

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    createdAt: when.toISOString(),
    audio: [],
  };
  for (const audioId of referencedAudioIds(project)) {
    const record = await getAudio(audioId);
    if (!record) {
      if (skipMissing) continue;
      throw new BackupError(audioId);
    }
    const path = `audio/${audioId}.${extension(record.fileName)}`;
    manifest.audio.push({ audioId, fileName: record.fileName, path, size: record.bytes.byteLength, sha256: record.sha256 });
    const file = new ZipPassThrough(path); // audio is already compressed or incompressible
    zip.add(file);
    file.push(new Uint8Array(record.bytes), true);
  }
  addText('manifest.json', JSON.stringify(manifest, null, 2));
  addText('project.json', JSON.stringify(project, null, 2));
  zip.end();
  await done;
  return chunks;
}
