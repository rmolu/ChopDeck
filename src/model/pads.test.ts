import { describe, expect, it } from 'vitest';
import { capturePad, padAt, trimPad } from './pads';
import { padSchema, type Pad } from './schema';

const at = (over: Partial<Parameters<typeof capturePad>[1]> = {}) => ({ index: 0, trackId: 't1', pos: 10, trackBpm: 120, durationSec: 180, ...over });

describe('capture maths', () => {
  it('starts at the playhead and lasts one bar at the song tempo', () => {
    const p = capturePad(null, at())!;
    expect(p.start).toBe(10);
    expect(p.end).toBe(12); // one bar at 120 BPM = 2 s
    expect(capturePad(null, at({ trackBpm: 90 }))!.end).toBeCloseTo(10 + 240 / 90);
    expect(padSchema.safeParse(p).success).toBe(true);
  });
  it('lasts 2 s when the tempo is unknown', () => {
    expect(capturePad(null, at({ trackBpm: null }))!.end).toBe(12);
  });
  it('is limited to the end of the song and to 30 s', () => {
    expect(capturePad(null, at({ pos: 179 }))!.end).toBe(180);
    expect(capturePad(null, at({ trackBpm: 40, durationSec: 600 }))!.end).toBe(16); // one bar at 40 BPM = 6 s
    // (Song BPM cannot go below 40, so a bar is at most 6 s; the 30 s cap still applies to the maths.)
    expect(capturePad(null, at({ trackBpm: 4, durationSec: 600 }))!.end).toBe(40);
  });
  it('refuses when there is no room before the end', () => {
    expect(capturePad(null, at({ pos: 179.97 }))).toBeNull();
    expect(capturePad(null, at({ pos: 500 }))).toBeNull();
  });
  it('names a new pad after its key and gives it default settings', () => {
    const p = capturePad(null, at({ index: 7 }))!;
    expect(p.name).toBe('Chop ;');
    expect(p).toMatchObject({ pitch: 0, vol: 0.8, hp: 0, lp: 1, mode: 'oneshot', reverse: false, sync: true, trackId: 't1' });
  });
  it('keeps an existing pad’s settings and name: only the region (and song) moves', () => {
    const existing: Pad = { ...capturePad(null, at())!, name: 'Vocal stab', pitch: -3, vol: 0.5, mode: 'gate', reverse: true, trackId: 'old' };
    const p = capturePad(existing, at({ pos: 40, trackId: 't2' }))!;
    expect(p).toMatchObject({ name: 'Vocal stab', pitch: -3, vol: 0.5, mode: 'gate', reverse: true, trackId: 't2', start: 40, end: 42 });
  });
});

describe('trimming a chop', () => {
  const pad = capturePad(null, at())!; // 10–12
  it('moves an edge', () => {
    expect(trimPad(pad, 'start', 10.5, 180).start).toBe(10.5);
    expect(trimPad(pad, 'end', 14, 180).end).toBe(14);
  });
  it('keeps the chop at least 0.05 s long', () => {
    expect(trimPad(pad, 'start', 13, 180).start).toBeCloseTo(11.95);
    expect(trimPad(pad, 'end', 5, 180).end).toBeCloseTo(10.05);
  });
  it('keeps the chop at most 30 s long and inside the song', () => {
    expect(trimPad(pad, 'end', 100, 180).end).toBe(40);
    expect(trimPad(pad, 'end', 100, 25).end).toBe(25);
    expect(trimPad(pad, 'start', -5, 180).start).toBe(0);
    expect(trimPad({ ...pad, start: 50, end: 60 }, 'start', 0, 180).start).toBe(30);
  });
  it('returns the same pad when nothing changes (so no undo step is made)', () => {
    expect(trimPad(pad, 'start', 10, 180)).toBe(pad);
  });
});

describe('which chop is under a point', () => {
  const a = capturePad(null, at({ pos: 10 }))!; // 10–12
  const b = capturePad(null, at({ pos: 11 }))!; // 11–13
  const other = capturePad(null, at({ pos: 10, trackId: 't2' }))!;
  it('finds the pad on this song, lower pads first', () => {
    expect(padAt([null, a, b], 't1', 10.5)).toBe(1);
    expect(padAt([null, a, b], 't1', 11.5)).toBe(1);
    expect(padAt([null, a, b], 't1', 12.5)).toBe(2);
    expect(padAt([null, a, b], 't1', 20)).toBe(-1);
    expect(padAt([other], 't1', 10.5)).toBe(-1);
  });
});
