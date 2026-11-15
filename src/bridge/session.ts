// Startup, autosave, backup and restore: the glue between the store and the local database.
import * as engine from '../engine';
import { defaultProject } from '../model/defaults';
import type { Project } from '../model/schema';
import { parseProject, referencedAudioIds } from '../model/validate';
import { SaveMachine } from '../persistence/autosave';
import { backupFileName, BackupError, buildBackup } from '../persistence/backup';
import * as db from '../persistence/db';
import { checkBackup, RESTORE_MESSAGES, type CheckedBackup } from '../persistence/restore';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { downloadBlob, pickFile } from './files';
import { decodeProjectAudio, resetLibrary } from './library';
import { triggers } from './pads';

let machine: SaveMachine | null = null;
export const saver = (): SaveMachine | null => machine;

const toast = (text: string, tone?: 'accent' | 'dim' | 'record' | 'success'): void => uiStore.getState().showToast(text, tone);

/** Only one tab may use the project at a time. Resolves false if another tab already has it. */
function claimSingleTab(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    void navigator.locks.request('chopdeck-project', { ifAvailable: true }, (lock) => {
      resolve(lock !== null);
      // Hold the lock for as long as this tab lives.
      return lock ? new Promise<void>(() => undefined) : undefined;
    });
  });
}

export async function startSession(): Promise<void> {
  if (!(await claimSingleTab())) {
    uiStore.setState({ blocked: 'other-tab' });
    return;
  }

  let record: db.ProjectRecord | undefined;
  let storageWorks = true;
  try {
    record = await db.loadProjectRecord();
  } catch {
    storageWorks = false; // storage blocked (e.g. a private window)
  }

  let quarantined = false;
  if (record) {
    const parsed = parseProject(record.data);
    if (parsed.ok) {
      projectStore.getState().load(parsed.project, record.rev);
    } else if (parsed.reason === 'newer') {
      // Refuse, and overwrite nothing.
      uiStore.setState({ blocked: 'newer' });
      return;
    } else {
      // Keep the raw data untouched, open a new empty project, and say so.
      quarantined = true;
      await db.setMeta('quarantine', { record, detail: parsed.detail, at: Date.now() }).catch(() => undefined);
      projectStore.getState().load(defaultProject(), record.rev + 1);
      uiStore.setState({
        dialog: {
          title: 'Your saved project could not be opened',
          lines: [
            `The saved data is damaged (${parsed.detail}). It has been kept untouched, and a new empty project is open.`,
            'You can download the damaged data to keep it, or restore your work from a backup file.',
          ],
          actions: [
            { label: 'Download the damaged data', keepOpen: true, run: () => void downloadQuarantine() },
            { label: 'Restore from backup…', kind: 'primary', run: () => void restoreFromBackup() },
            { label: 'Start new' },
          ],
        },
      });
    }
  }

  machine = new SaveMachine(
    {
      write: (rev, project) => db.saveProject(rev, project),
      onState: (saveState) => uiStore.setState({ saveState }),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    },
    projectStore.getState().rev,
  );
  projectStore.subscribe((s, prev) => {
    if (s.rev !== prev.rev) machine?.change(s.rev, s.project);
  });
  if (!storageWorks) {
    // Nothing can be saved: say so straight away rather than pretending.
    machine.change(projectStore.getState().rev + 1, projectStore.getState().project);
  }
  if (quarantined) machine.change(projectStore.getState().rev, projectStore.getState().project);

  uiStore.setState({ backupRev: (await db.getMeta<number>('lastBackupRev').catch(() => undefined)) ?? null });

  // Unreferenced audio is removed at startup (never while damaged data is being kept).
  if (!quarantined && storageWorks) {
    const wanted = new Set(referencedAudioIds(projectStore.getState().project));
    for (const id of await db.listAudioIds().catch(() => [] as string[])) if (!wanted.has(id)) await db.deleteAudio(id).catch(() => undefined);
  }
  void decodeProjectAudio();
}

async function downloadQuarantine(): Promise<void> {
  const q = await db.getMeta<unknown>('quarantine').catch(() => undefined);
  if (q) downloadBlob(new Blob([JSON.stringify(q, null, 2)], { type: 'application/json' }), 'chopdeck-damaged-project.json');
}

export async function downloadBackup(): Promise<boolean> {
  const { project, rev } = projectStore.getState();
  await machine?.flush();
  let chunks: Uint8Array[];
  try {
    chunks = await buildBackup(project, db.getAudio);
  } catch (err) {
    toast(err instanceof BackupError ? 'A song file is missing. Relink or remove that song, then back up again.' : 'The backup could not be made.', 'record');
    return false;
  }
  downloadBlob(new Blob(chunks as BlobPart[], { type: 'application/zip' }), backupFileName(project.name, new Date()));
  uiStore.setState({ backupRev: rev });
  await db.setMeta('lastBackupRev', rev).catch(() => undefined);
  await db.setMeta('lastBackupAt', Date.now()).catch(() => undefined);
  toast('Backup downloaded', 'success');
  return true;
}

export async function restoreFromBackup(): Promise<void> {
  const file = await pickFile('.chopdeck');
  if (!file) return;
  const checked = await checkBackup(new Uint8Array(await file.arrayBuffer()));
  if (!checked.ok) {
    // The current project is untouched.
    uiStore.setState({ dialog: { title: 'This file cannot be restored', lines: [RESTORE_MESSAGES[checked.problem], 'Your current project has not been changed.'], actions: [{ label: 'OK', kind: 'primary' }] } });
    return;
  }
  const { summary } = checked.backup;
  const made = summary.createdAt ? new Date(summary.createdAt).toLocaleString() : 'unknown date';
  uiStore.setState({
    dialog: {
      title: `Restore “${summary.name}”?`,
      lines: [
        `${summary.songs} ${summary.songs === 1 ? 'song' : 'songs'} · ${summary.chops} ${summary.chops === 1 ? 'chop' : 'chops'} · backed up ${made}`,
        'This replaces the current project.',
      ],
      actions: [
        { label: 'Download backup of current project first', keepOpen: true, run: () => void downloadBackup() },
        { label: 'Cancel' },
        { label: 'Replace', kind: 'danger', run: () => void applyRestore(checked.backup) },
      ],
    },
  });
}

async function applyRestore(backup: CheckedBackup): Promise<void> {
  const rev = projectStore.getState().rev + 1;
  await machine?.flush();
  try {
    await db.replaceAll(rev, backup.project, backup.audio); // all or nothing
  } catch {
    toast('The restore failed. Your current project has not been changed.', 'record');
    return;
  }
  await db.setMeta('quarantine', undefined).catch(() => undefined);
  openProject(backup.project, rev);
  uiStore.setState({ backupRev: null });
  toast(`Restored ${backup.project.name}`, 'success');
}

/** Swap the running app over to a project that is already in the database. */
function openProject(project: Project, rev: number): void {
  engine.panic();
  triggers.clear();
  engine.songSeek(0);
  resetLibrary();
  projectStore.getState().load(project, rev);
  uiStore.setState({ selectedPad: 0, selection: null, pianoRoll: null });
  // The store's subscriber saw a new revision and will write it again; that is harmless and confirms "saved".
  void decodeProjectAudio();
}
