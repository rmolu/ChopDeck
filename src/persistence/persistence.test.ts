import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultProject } from '../model/defaults';
import { capturePad } from '../model/pads';
import type { Project, TrackMeta } from '../model/schema';
import { parseProject } from '../model/validate';
import { SaveMachine, type SaveState } from './autosave';
import { backupFileName, buildBackup, BackupError } from './backup';
import * as db from './db';
import { checkBackup, sha256Hex } from './restore';

const concat = (chunks: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
};
const bytesOf = (seed: number, n = 5000): ArrayBuffer => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * 7) % 256).buffer;

async function sample(): Promise<{ project: Project; audio: Map<string, db.AudioRecord> }> {
  const audio = new Map<string, db.AudioRecord>();
  const tracks: TrackMeta[] = [];
  for (const n of [1, 2]) {
    const bytes = bytesOf(n);
    const sha256 = await sha256Hex(bytes);
    audio.set(`audio-${n}`, { bytes, fileName: `Song ${n}.mp3`, mime: 'audio/mpeg', sha256, addedAt: 1 });
    tracks.push({ id: `t${n}`, audioId: `audio-${n}`, title: `Song ${n}`, artist: '', fileName: `Song ${n}.mp3`, durationSec: 120, sampleRate: 48000, bpm: 90 + n, bpmSource: 'detected', key: null, sha256, addedAt: 1 });
  }
  const base = defaultProject();
  const pad = (i: number, trackId: string, pos: number) => capturePad(null, { index: i, trackId, pos, trackBpm: 92, durationSec: 120 });
  const project: Project = {
    ...base,
    name: 'Late Night Flip',
    bpm: 92,
    tracks,
    currentTrackId: 't1',
    pads: [pad(0, 't1', 10), { ...pad(1, 't2', 30)!, reverse: true, pitch: -3 }, null, null, null, null, null, null],
  };
  return { project, audio };
}

beforeEach(async () => {
  await db.closeForTests();
  globalThis.indexedDB = new IDBFactory(); // a fresh, empty database for every test
});

describe('schema', () => {
  it('accepts a real project and drops unknown fields', async () => {
    const { project } = await sample();
    const r = parseProject({ ...project, somethingElse: 1 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.project).toEqual(project);
  });
  it('rejects data that is not a project', () => {
    for (const bad of [null, 'text', 42, [], {}, { schemaVersion: 'one' }, { schemaVersion: 1 }]) {
      expect(parseProject(bad).ok).toBe(false);
    }
  });
  it('refuses a project made by a newer version, as a separate case', () => {
    const r = parseProject({ ...defaultProject(), schemaVersion: 2 });
    expect(r).toMatchObject({ ok: false, reason: 'newer' });
  });
  it('pulls slightly out-of-range numbers back in range', async () => {
    const { project } = await sample();
    const r = parseProject({ ...project, bpm: 400, swing: -5, pads: [{ ...project.pads[0]!, vol: 3, pitch: 40 }, ...project.pads.slice(1)] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.project.bpm).toBe(180);
      expect(r.project.swing).toBe(0);
      expect(r.project.pads[0]).toMatchObject({ vol: 1, pitch: 12 });
    }
  });
  it('rejects broken references and broken rules', async () => {
    const { project } = await sample();
    const bad: unknown[] = [
      { ...project, currentTrackId: 'nope' },
      { ...project, pads: [{ ...project.pads[0]!, trackId: 'nope' }, ...project.pads.slice(1)] },
      { ...project, pads: project.pads.slice(0, 7) },
      { ...project, pads: [{ ...project.pads[0]!, end: project.pads[0]!.start + 90 }, ...project.pads.slice(1)] },
      { ...project, tracks: [project.tracks[0], project.tracks[0]] },
      { ...project, channels: project.channels.slice(0, 3) },
      { ...project, perfNotes: Array.from({ length: 2001 }, (_, i) => ({ id: `n${i}`, lane: 0, start: 0, len: 1, vel: 100 })) },
      {
        ...project,
        channels: project.channels.map((c, i) =>
          i === 0 ? { ...c, patterns: { ...c.patterns, A: [{ id: 'a', step: 0, len: 1, pitch: 60, vel: 100 }, { id: 'b', step: 0, len: 1, pitch: 62, vel: 100 }] } } : c,
        ),
      },
    ];
    for (const b of bad) expect(parseProject(b)).toMatchObject({ ok: false, reason: 'invalid' });
  });
});

describe('local database', () => {
  it('saves and loads the project with its revision', async () => {
    const { project } = await sample();
    expect(await db.loadProjectRecord()).toBeUndefined();
    await db.saveProject(7, project);
    const record = await db.loadProjectRecord();
    expect(record?.rev).toBe(7);
    expect(parseProject(record?.data)).toEqual({ ok: true, project });
  });
  it('stores audio byte for byte', async () => {
    const { audio } = await sample();
    const original = audio.get('audio-1')!;
    await db.putAudio('audio-1', original);
    const back = await db.getAudio('audio-1');
    expect(new Uint8Array(back!.bytes)).toEqual(new Uint8Array(original.bytes));
    expect(await db.listAudioIds()).toEqual(['audio-1']);
    await db.deleteAudio('audio-1');
    expect(await db.getAudio('audio-1')).toBeUndefined();
  });
  it('keeps damaged data under a quarantine key', async () => {
    await db.setMeta('quarantine', { raw: { broken: true }, reason: 'invalid' });
    expect(await db.getMeta('quarantine')).toEqual({ raw: { broken: true }, reason: 'invalid' });
  });
});

describe('backup', () => {
  it('backup -> restore into an EMPTY database gives an identical project and byte-identical audio', async () => {
    const { project, audio } = await sample();
    // Device 1: save, then build a backup.
    for (const [id, record] of audio) await db.putAudio(id, record);
    await db.saveProject(12, project);
    const file = concat(await buildBackup(project, db.getAudio));

    // Device 2: a fresh browser with nothing in it.
    await db.closeForTests();
    globalThis.indexedDB = new IDBFactory();
    expect(await db.loadProjectRecord()).toBeUndefined();

    const checked = await checkBackup(file);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.backup.summary).toMatchObject({ name: 'Late Night Flip', songs: 2, chops: 2 });
    await db.replaceAll(1, checked.backup.project, checked.backup.audio);

    const record = await db.loadProjectRecord();
    expect(parseProject(record?.data)).toEqual({ ok: true, project });
    expect((await db.listAudioIds()).sort()).toEqual(['audio-1', 'audio-2']);
    for (const [id, original] of audio) {
      const restored = await db.getAudio(id);
      expect(new Uint8Array(restored!.bytes)).toEqual(new Uint8Array(original.bytes));
      expect(restored!.sha256).toBe(original.sha256);
      expect(restored!.fileName).toBe(original.fileName);
    }
  });

  it('restore replaces what was there, all or nothing', async () => {
    const { project, audio } = await sample();
    await db.putAudio('old-audio', audio.get('audio-1')!);
    await db.saveProject(3, defaultProject());
    await db.setMeta('lastBackupRev', 3);
    await db.replaceAll(1, project, audio);
    expect((await db.listAudioIds()).sort()).toEqual(['audio-1', 'audio-2']); // old audio gone
    expect(await db.getMeta('lastBackupRev')).toBeUndefined(); // the restored project is "not backed up" here yet
  });

  it('refuses to build a backup if a song file is missing (unless told to skip it)', async () => {
    const { project, audio } = await sample();
    await db.putAudio('audio-1', audio.get('audio-1')!);
    await expect(buildBackup(project, db.getAudio)).rejects.toBeInstanceOf(BackupError);
    const partial = await checkBackup(concat(await buildBackup(project, db.getAudio, new Date(), true)));
    expect(partial).toEqual({ ok: false, problem: 'audio-missing' });
  });

  it('refuses files that are not ChopDeck backups, with a specific reason', async () => {
    const { project, audio } = await sample();
    const getAudio = async (id: string) => audio.get(id);
    const good = concat(await buildBackup(project, getAudio));

    expect(await checkBackup(Uint8Array.from([1, 2, 3, 4, 5]))).toEqual({ ok: false, problem: 'not-backup' }); // a photo
    expect(await checkBackup(zipSync({ 'hello.txt': strToU8('hi') }))).toEqual({ ok: false, problem: 'not-backup' }); // a random ZIP
    const withManifest = (manifest: unknown, proj: unknown = project) =>
      zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'project.json': strToU8(JSON.stringify(proj)) });
    expect(await checkBackup(withManifest({ format: 'something-else' }))).toEqual({ ok: false, problem: 'not-backup' });
    expect(await checkBackup(withManifest({ format: 'chopdeck-backup', formatVersion: 99, audio: [] }))).toEqual({ ok: false, problem: 'newer' });
    expect(await checkBackup(withManifest({ format: 'chopdeck-backup', formatVersion: 1, audio: [] }, { ...project, schemaVersion: 5 }))).toEqual({ ok: false, problem: 'newer' });
    expect(await checkBackup(withManifest({ format: 'chopdeck-backup', formatVersion: 1, audio: [] }, { nonsense: true }))).toEqual({ ok: false, problem: 'damaged' });
    expect(await checkBackup(withManifest({ format: 'chopdeck-backup', formatVersion: 1, audio: [] }))).toEqual({ ok: false, problem: 'audio-missing' });

    // One flipped byte inside an audio file: the fingerprint no longer matches.
    const tampered = good.slice();
    const marker = new Uint8Array(audio.get('audio-2')!.bytes).subarray(100, 108);
    const at = tampered.findIndex((_, i) => marker.every((b, k) => tampered[i + k] === b));
    expect(at).toBeGreaterThan(0);
    tampered[at] ^= 0xff;
    const r = await checkBackup(tampered);
    expect(r.ok).toBe(false);
  });

  it('names the file {project-slug}_{YYYY-MM-DD_HHmm}.chopdeck', () => {
    expect(backupFileName('Late Night Flip!', new Date(2026, 10, 5, 9, 7))).toBe('late-night-flip_2026-11-05_0907.chopdeck');
    expect(backupFileName('   ', new Date(2026, 0, 1, 0, 0))).toBe('project_2026-01-01_0000.chopdeck');
  });
});

describe('save-state machine', () => {
  function rig(initialRev = 0) {
    const states: SaveState[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    let failing = false;
    let hold: (() => void) | null = null;
    let blockWrites = false;
    const written: number[] = [];
    const machine = new SaveMachine(
      {
        write: async (rev) => {
          if (blockWrites) await new Promise<void>((r) => (hold = r));
          if (failing) throw new Error('storage full');
          written.push(rev);
        },
        onState: (s) => states.push(s),
        setTimer: (fn, ms) => {
          const t = { fn, ms };
          timers.push(t);
          return t;
        },
        clearTimer: (t) => {
          const i = timers.indexOf(t as (typeof timers)[number]);
          if (i >= 0) timers.splice(i, 1);
        },
      },
      initialRev,
    );
    const settle = () => new Promise((r) => setTimeout(r, 0));
    return {
      machine,
      states,
      timers,
      written,
      setFailing: (v: boolean) => (failing = v),
      setBlocking: (v: boolean) => (blockWrites = v),
      release: () => hold?.(),
      /** Let the pending timer fire (debounce or retry) and the write finish. */
      async fire() {
        const t = timers.shift();
        t?.fn();
        await settle();
      },
      settle,
    };
  }
  const p = defaultProject();

  it('starts saved; a change is unsaved, then saving, then saved', async () => {
    const r = rig();
    expect(r.machine.state).toBe('saved');
    r.machine.change(1, p);
    expect(r.machine.state).toBe('unsaved');
    expect(r.timers[0].ms).toBe(300);
    await r.fire();
    expect(r.states).toEqual(['unsaved', 'saving', 'saved']);
    expect(r.written).toEqual([1]);
  });

  it('many quick changes become one write of the latest revision', async () => {
    const r = rig();
    for (let rev = 1; rev <= 5; rev++) r.machine.change(rev, p);
    expect(r.timers.length).toBe(1);
    await r.fire();
    expect(r.written).toEqual([5]);
    expect(r.machine.state).toBe('saved');
  });

  it('"saved" only appears once the LATEST revision is written', async () => {
    const r = rig();
    r.setBlocking(true);
    r.machine.change(1, p);
    const firing = r.fire(); // write of rev 1 starts and hangs
    await r.settle();
    expect(r.machine.state).toBe('saving');
    r.machine.change(2, p); // changed again while the write is in flight
    r.release();
    await firing;
    await r.settle();
    expect(r.machine.state).not.toBe('saved'); // rev 1 is in the database, rev 2 is not
    r.setBlocking(false);
    r.release();
    await r.settle();
    await r.settle();
    expect(r.written).toEqual([1, 2]);
    expect(r.machine.state).toBe('saved');
  });

  it('a failed write shows "Not saved", retries every 10 s, and never falls back to saved by itself', async () => {
    const r = rig();
    r.setFailing(true);
    r.machine.change(1, p);
    await r.fire();
    expect(r.machine.state).toBe('error');
    expect(r.timers[0].ms).toBe(10_000);
    await r.fire(); // retry, still failing
    expect(r.machine.state).toBe('error');
    expect(r.states).not.toContain('saved');
    r.setFailing(false);
    await r.fire(); // retry works
    expect(r.machine.state).toBe('saved');
    expect(r.written).toEqual([1]);
  });

  it('a change during a failure retries straight away', async () => {
    const r = rig();
    r.setFailing(true);
    r.machine.change(1, p);
    await r.fire();
    r.setFailing(false);
    r.machine.change(2, p);
    expect(r.machine.state).toBe('error'); // still not saved
    expect(r.timers[0].ms).toBe(300);
    await r.fire();
    expect(r.machine.state).toBe('saved');
    expect(r.written).toEqual([2]);
  });

  it('is not "saved" while an audio file is still being written', async () => {
    const r = rig();
    r.machine.audioWriteStarted();
    expect(r.machine.state).toBe('unsaved');
    r.machine.change(1, p);
    await r.fire();
    expect(r.machine.state).toBe('unsaved'); // project written, audio not yet
    r.machine.audioWriteFinished();
    expect(r.machine.state).toBe('saved');
  });

  it('flush writes immediately', async () => {
    const r = rig();
    r.machine.change(1, p);
    await r.machine.flush();
    expect(r.written).toEqual([1]);
    expect(r.timers.length).toBe(0);
    expect(r.machine.state).toBe('saved');
  });
});
