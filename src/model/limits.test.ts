import { describe, expect, it } from 'vitest';
import { BufferRegistry } from '../engine/buffers';
import { MEMORY_BUDGET_BYTES } from '../engine/constants';
import { defaultProject } from './defaults';
import { audioToKeep, checkDuration, checkUpload, clampTrackBpm, titleFromFileName, UPLOAD_MESSAGES } from './limits';
import { projectSchema, type TrackMeta } from './schema';

const MB = 1024 * 1024;
const file = (name: string, type: string, size = MB) => ({ name, type, size });
/** A stand-in for a decoded song of a given size (stereo, 4 bytes per sample). */
const decoded = (bytes: number) => ({ length: bytes / 8, numberOfChannels: 2 }) as unknown as AudioBuffer;
const track = (n: number): TrackMeta => ({
  id: `t${n}`,
  audioId: `a${n}`,
  title: `Song ${n}`,
  artist: '',
  fileName: `song${n}.mp3`,
  durationSec: 60, pitch: 0,
  sampleRate: 48000,
  bpm: 120,
  bpmSource: 'detected',
  key: null,
  sha256: 'x',
  addedAt: 0,
});

describe('limits: uploads', () => {
  it('accepts MP3 and WAV by type or by name', () => {
    expect(checkUpload(file('a.mp3', 'audio/mpeg'), 0)).toBeNull();
    expect(checkUpload(file('a.wav', ''), 0)).toBeNull();
    expect(checkUpload(file('SONG.WAV', 'application/octet-stream'), 0)).toBeNull();
  });
  it('refuses files that are not audio', () => {
    expect(checkUpload(file('notes.pdf', 'application/pdf'), 0)).toBe('not-audio');
    expect(checkUpload(file('photo.jpg', 'image/jpeg'), 0)).toBe('not-audio');
    expect(checkUpload(file('noextension', ''), 0)).toBe('not-audio');
  });
  it('refuses songs over 150 MB or over 12 minutes', () => {
    expect(checkUpload(file('a.wav', 'audio/wav', 150 * MB), 0)).toBeNull();
    expect(checkUpload(file('a.wav', 'audio/wav', 150 * MB + 1), 0)).toBe('too-large');
    expect(checkDuration(720)).toBeNull();
    expect(checkDuration(720.5)).toBe('too-long');
  });
  it('refuses a 25th song', () => {
    expect(checkUpload(file('a.mp3', 'audio/mpeg'), 23)).toBeNull();
    expect(checkUpload(file('a.mp3', 'audio/mpeg'), 24)).toBe('library-full');
  });
  it('has a plain message for every problem', () => {
    for (const text of Object.values(UPLOAD_MESSAGES)) expect(text.length).toBeGreaterThan(20);
  });
  it('tidies song titles and tempos', () => {
    expect(titleFromFileName('My_Song-final.mp3')).toBe('My Song-final');
    expect(titleFromFileName('.mp3')).toBe('Untitled song');
    expect(clampTrackBpm(10)).toBe(40);
    expect(clampTrackBpm(999)).toBe(250);
    expect(clampTrackBpm(92.46)).toBe(92.5);
  });
});

describe('limits: memory budget', () => {
  it('counts decoded bytes as frames x channels x 4, and gives them back on release', () => {
    const r = new BufferRegistry();
    r.set('a', decoded(100 * MB));
    r.set('b', decoded(50 * MB));
    expect(r.usage()).toEqual({ usedBytes: 150 * MB, budgetBytes: MEMORY_BUDGET_BYTES });
    r.set('a', decoded(10 * MB)); // replacing does not double-count
    expect(r.usage().usedBytes).toBe(60 * MB);
    r.release('b');
    r.release('missing');
    expect(r.usage().usedBytes).toBe(10 * MB);
    expect(r.ids()).toEqual(['a']);
  });
  it('an upload needs 1.5x its decoded size free, and is refused at the limit', () => {
    const r = new BufferRegistry();
    expect(MEMORY_BUDGET_BYTES).toBe(600 * MB);
    expect(r.canFit(400 * MB)).toBe(true); // needs exactly 600
    expect(r.canFit(401 * MB)).toBe(false);
    r.set('a', decoded(300 * MB));
    expect(r.canFit(200 * MB)).toBe(true);
    expect(r.canFit(201 * MB)).toBe(false);
    r.release('a');
    expect(r.canFit(201 * MB)).toBe(true);
  });
});

describe('limits: which songs stay decoded', () => {
  it('keeps the current song and every song used by a pad; the rest can be released', () => {
    const p = { ...defaultProject(), tracks: [track(1), track(2), track(3)], currentTrackId: 't1' };
    expect([...audioToKeep(p)]).toEqual(['a1']);
    const pad = { trackId: 't3' };
    expect([...audioToKeep({ ...p, pads: [null, pad, null] })].sort()).toEqual(['a1', 'a3']);
    expect([...audioToKeep({ ...p, currentTrackId: null })]).toEqual([]);
  });
  it('a project with songs is still a valid project', () => {
    const p = { ...defaultProject(), tracks: [track(1)], currentTrackId: 't1' };
    expect(projectSchema.safeParse(p).success).toBe(true);
  });
});
