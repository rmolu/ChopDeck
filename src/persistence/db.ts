// The browser's built-in local database (IndexedDB "chopdeck", v1). PLAN.md §8.1.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Project } from '../model/schema';

export interface AudioRecord {
  /** The original uploaded file, byte for byte. */
  bytes: ArrayBuffer;
  fileName: string;
  mime: string;
  sha256: string;
  addedAt: number;
}

export interface ProjectRecord {
  rev: number;
  savedAt: number;
  data: unknown; // validated by model/validate.ts when read
}

interface Schema extends DBSchema {
  project: { key: string; value: ProjectRecord };
  audio: { key: string; value: AudioRecord };
  meta: { key: string; value: unknown };
}

const CURRENT = 'current';
let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;

function open(): Promise<IDBPDatabase<Schema>> {
  dbPromise ??= openDB<Schema>('chopdeck', 1, {
    upgrade(db) {
      db.createObjectStore('project');
      db.createObjectStore('audio');
      db.createObjectStore('meta');
    },
  });
  return dbPromise;
}

/** Tests only: forget the open connection (after the fake database is replaced). */
export async function closeForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export const loadProjectRecord = async (): Promise<ProjectRecord | undefined> => (await open()).get('project', CURRENT);

export async function saveProject(rev: number, data: Project): Promise<void> {
  const tx = (await open()).transaction('project', 'readwrite');
  await tx.store.put({ rev, savedAt: Date.now(), data }, CURRENT);
  await tx.done; // resolves only when the database confirms the write
}

export async function putAudio(audioId: string, record: AudioRecord): Promise<void> {
  const tx = (await open()).transaction('audio', 'readwrite');
  await tx.store.put(record, audioId);
  await tx.done;
}

export const getAudio = async (audioId: string): Promise<AudioRecord | undefined> => (await open()).get('audio', audioId);
export const listAudioIds = async (): Promise<string[]> => (await open()).getAllKeys('audio');

export async function deleteAudio(audioId: string): Promise<void> {
  const tx = (await open()).transaction('audio', 'readwrite');
  await tx.store.delete(audioId);
  await tx.done;
}

export const getMeta = async <T>(name: string): Promise<T | undefined> => (await open()).get('meta', name) as Promise<T | undefined>;

export async function setMeta(name: string, value: unknown): Promise<void> {
  const tx = (await open()).transaction('meta', 'readwrite');
  await tx.store.put(value, name);
  await tx.done;
}

/**
 * Restore: swap in a whole project and its audio in ONE all-or-nothing transaction.
 * If anything fails, the database is left exactly as it was.
 */
export async function replaceAll(rev: number, data: Project, audio: Map<string, AudioRecord>): Promise<void> {
  const tx = (await open()).transaction(['project', 'audio', 'meta'], 'readwrite');
  const audioStore = tx.objectStore('audio');
  await audioStore.clear();
  for (const [id, record] of audio) await audioStore.put(record, id);
  await tx.objectStore('project').put({ rev, savedAt: Date.now(), data }, CURRENT);
  await tx.objectStore('meta').delete('lastBackupRev');
  await tx.objectStore('meta').delete('lastBackupAt');
  await tx.done;
}
