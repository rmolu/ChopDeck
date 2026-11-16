import { describe, expect, it } from 'vitest';
import { defaultProject } from '../model/defaults';
import { editNotes, setChannel } from '../model/patterns';
import type { Project } from '../model/schema';
import { readmeText, projectJson } from './guide';
import { BAR_TICKS, drumMidi, isPitched, parseMidi, performanceMidi, pitchedMidi, writeMidi } from './midi';
import { buildPlan, chopSeconds, DEFAULT_EXPORT_OPTIONS, packageRoot, type PlanInfo } from './plan';

const INFO: PlanInfo = { padReady: () => true, sound: () => ({ seconds: 0.5, channels: 1 }) };
const swung: MidiOpts = { straight: false };
type MidiOpts = { straight: boolean };

const track = { id: 't1', audioId: 'a1', title: 'Song', artist: '', fileName: 'song.mp3', durationSec: 60, pitch: 0, sampleRate: 44100, bpm: 100, bpmSource: 'manual' as const, key: 'F♯m', sha256: 'x', addedAt: 0 };
const pad = { name: 'Chop A', trackId: 't1', start: 1, end: 3, pitch: 0, vol: 0.8, hp: 0, lp: 1, attack: 0.04, release: 0.3, mode: 'oneshot' as const, reverse: false, sync: true, starred: false };

function full(): Project {
  const p = defaultProject();
  return {
    ...p,
    name: 'Late Night Flip',
    bpm: 92,
    tracks: [track],
    currentTrackId: 't1',
    pads: [pad, null, { ...pad, name: 'Vox!', mode: 'loop' }, null, null, null, null, { ...pad, name: 'End' }],
    perfNotes: [
      { id: 'a', lane: 0, start: 0, len: 4, vel: 100 },
      { id: 'b', lane: 2, start: 8.5, len: 2, vel: 90 },
      { id: 'c', lane: 7, start: 62, len: 6, vel: 100 }, // runs past the end of 4 bars
      { id: 'd', lane: 1, start: 70, len: 1, vel: 100 }, // outside 4 bars
    ],
  };
}

describe('midi writer', () => {
  it('writes a file a reader gets the same notes back from, with tempo and 4/4', () => {
    const notes = [
      { tick: 0, dur: 120, note: 36, vel: 127, channel: 9 },
      { tick: 480, dur: 240, note: 38, vel: 64, channel: 9 },
      { tick: 480, dur: 120, note: 42, vel: 96, channel: 9 },
    ];
    const m = parseMidi(writeMidi({ bpm: 92, lengthTicks: BAR_TICKS, name: 'x', notes }));
    expect(m.ppq).toBe(480);
    expect(m.bpm).toBeCloseTo(92, 3);
    expect(m.timeSignature).toEqual([4, 4]);
    expect(m.lengthTicks).toBe(BAR_TICKS);
    expect(m.notes).toEqual(notes);
  });

  it('a repeated note on the same pitch closes the earlier one first, and nothing runs past the end', () => {
    const m = parseMidi(writeMidi({ bpm: 120, lengthTicks: 1920, name: 'x', notes: [
      { tick: 0, dur: 120, note: 60, vel: 100, channel: 0 },
      { tick: 120, dur: 120, note: 60, vel: 100, channel: 0 },
      { tick: 1900, dur: 480, note: 62, vel: 100, channel: 0 },
    ] }));
    expect(m.notes.map((n) => [n.tick, n.dur])).toEqual([[0, 120], [120, 120], [1900, 20]]);
    expect(m.lengthTicks).toBe(1920);
  });
});

describe('drum and pitched MIDI', () => {
  it('exactly-one-place rule: the 808 is in its own files and never in the drum files', () => {
    const p = defaultProject();
    expect(p.channels.map(isPitched)).toEqual([false, false, false, false, true]);
    for (const id of ['A', 'B', 'C', 'D'] as const) {
      const drums = parseMidi(drumMidi(p, id, swung)!);
      expect(drums.notes.every((n) => n.channel === 9)).toBe(true);
      expect(new Set(drums.notes.map((n) => n.note)).has(35)).toBe(false);
      const drumHits = p.channels.slice(0, 4).reduce((a, c) => a + c.patterns[id].length, 0);
      expect(drums.notes.length).toBe(drumHits);
      const bass = parseMidi(pitchedMidi(p, 4, id, swung)!);
      expect(bass.notes.length).toBe(p.channels[4].patterns[id].length);
      expect(bass.notes.every((n) => n.channel === 0 && n.note === 60)).toBe(true);
    }
    // Drum-type channels have no file of their own.
    expect(pitchedMidi(p, 0, 'A', swung)).toBeNull();
  });

  it('a one-shot 808 with every note on its root moves to the drum file, and only there', () => {
    const p = setChannel(defaultProject(), 4, { play: 'oneshot' });
    expect(isPitched(p.channels[4])).toBe(false);
    expect(pitchedMidi(p, 4, 'A', swung)).toBeNull();
    expect(parseMidi(drumMidi(p, 'A', swung)!).notes.some((n) => n.note === 35)).toBe(true);
  });

  it('a note off its root makes a channel pitched in every pattern', () => {
    let p = defaultProject();
    p = editNotes({ ...p, variation: 'B' }, 3, (notes) => notes.map((n, i) => (i === 0 ? { ...n, pitch: 63 } : n)));
    expect(isPitched(p.channels[3])).toBe(true);
    expect(parseMidi(drumMidi(p, 'A', swung)!).notes.some((n) => n.note === 37)).toBe(false);
    expect(parseMidi(pitchedMidi(p, 3, 'B', swung)!).notes[0].note).toBe(63);
  });

  it('uses General MIDI notes and gives every drum hit one step', () => {
    const m = parseMidi(drumMidi(defaultProject(), 'A', swung)!);
    expect([...new Set(m.notes.map((n) => n.note))].sort()).toEqual([36, 37, 38, 42]);
    expect(m.notes.every((n) => n.dur === 120)).toBe(true); // swing 0: nothing is pushed into its neighbour
    expect(m.lengthTicks).toBe(3840); // bars 1–2: what plays before the pattern repeats
  });

  it('bakes swing into odd steps, and straight timing leaves them on the grid', () => {
    const p = { ...defaultProject(), swing: 50 };
    const hatSteps = p.channels[2].patterns.A.map((n) => n.step);
    const expected = (swing: number): number[] => hatSteps.map((s) => s * 120 + (s % 2 === 1 ? Math.round((swing / 100) * 0.5 * 120) : 0));
    const ticks = (straight: boolean): number[] => parseMidi(drumMidi(p, 'A', { straight })!).notes.filter((n) => n.note === 42).map((n) => n.tick);
    expect(ticks(false)).toEqual(expected(50));
    expect(ticks(true)).toEqual(expected(0));
    // A swung hit that would run into the next hit on the same drum is shortened, never overlapped.
    const hats = parseMidi(drumMidi(p, 'A', swung)!).notes.filter((n) => n.note === 42);
    hats.forEach((n, i) => i + 1 < hats.length && expect(n.tick + n.dur).toBeLessThanOrEqual(hats[i + 1].tick));
    // Swing 75 on the last step: the note is cut at the bar line, the file stays one bar long.
    const late = parseMidi(drumMidi({ ...p, swing: 75 }, 'A', swung)!);
    expect(late.lengthTicks).toBe(3840);
    expect(Math.max(...late.notes.map((n) => n.tick + n.dur))).toBeLessThanOrEqual(3840);
  });

  it('pitched notes end at their drawn length or at the next note, whichever is first', () => {
    let p = defaultProject();
    p = editNotes(p, 4, () => [
      { id: 'a', step: 0, len: 4, pitch: 60, vel: 100 },
      { id: 'b', step: 6, len: 2, pitch: 67, vel: 90 },
      { id: 'c', step: 14, len: 2, pitch: 55, vel: 127 },
    ]);
    const m = parseMidi(pitchedMidi(p, 4, 'A', swung)!);
    expect(m.notes.map((n) => [n.tick, n.dur, n.note, n.vel])).toEqual([
      [0, 480, 60, 100],
      [720, 240, 67, 90],
      [1680, 240, 55, 127],
    ]);
  });

  it('writes no file for a pattern with no notes', () => {
    let p = defaultProject();
    for (let ci = 0; ci < 5; ci++) p = editNotes({ ...p, variation: 'C' }, ci, () => []);
    expect(drumMidi(p, 'C', swung)).toBeNull();
    expect(pitchedMidi(p, 4, 'C', swung)).toBeNull();
  });
});

describe('performance MIDI', () => {
  it('maps pad i to note 48 + i, keeps recorded timing, and never crosses the end', () => {
    const m = parseMidi(performanceMidi({ ...full(), swing: 60 })!);
    expect(m.lengthTicks).toBe(4 * 1920);
    expect(m.notes.map((n) => [n.tick, n.dur, n.note])).toEqual([
      [0, 480, 48],
      [1020, 240, 50],
      [7440, 240, 55],
    ]);
  });
  it('is not written when nothing was recorded', () => {
    expect(performanceMidi(defaultProject())).toBeNull();
  });
});

describe('export plan: file names and contents', () => {
  it('names every file as the spec says', () => {
    const plan = buildPlan(full(), DEFAULT_EXPORT_OPTIONS, INFO);
    expect(plan.root).toBe('late-night-flip_92bpm_Fsm');
    expect(plan.files.map((f) => f.path)).toEqual([
      'audio/chops/a_chop-a.wav',
      'audio/chops/d_vox.wav',
      'audio/chops/semi_end.wav',
      'audio/drums/01_kick-punchy.wav',
      'audio/drums/02_snare-crack.wav',
      'audio/drums/03_hat-tick.wav',
      'audio/drums/04_rim-shot.wav',
      'audio/drums/05_808-long.wav',
      'midi/drums_pattern_A.mid',
      'midi/drums_pattern_B.mid',
      'midi/drums_pattern_C.mid',
      'midi/drums_pattern_D.mid',
      'midi/808_pattern_A.mid',
      'midi/808_pattern_B.mid',
      'midi/808_pattern_C.mid',
      'midi/808_pattern_D.mid',
      'midi/performance_pattern_A_4bars.mid',
      'preview/late-night-flip_pattern-A_92bpm.wav',
    ]);
    expect(new Set(plan.files.map((f) => f.path)).size).toBe(plan.files.length);
    expect(plan.files.every((f) => f.selected)).toBe(true);
  });

  it('leaves the key out of the name when it is not set, and lists chops whose song is missing', () => {
    const p = { ...full(), tracks: [{ ...track, key: null }] };
    expect(packageRoot(p)).toBe('late-night-flip_92bpm');
    const plan = buildPlan(p, DEFAULT_EXPORT_OPTIONS, { ...INFO, padReady: (i) => i !== 2 });
    expect(plan.files.some((f) => f.key === 'chop2')).toBe(false);
    expect(plan.skipped).toHaveLength(1);
  });

  it('switching a group or a single file off deselects it', () => {
    const o = { ...DEFAULT_EXPORT_OPTIONS, groups: { ...DEFAULT_EXPORT_OPTIONS.groups, drums: false }, off: ['midiB'] };
    const plan = buildPlan(full(), o, INFO);
    expect(plan.files.filter((f) => f.group === 'drums').every((f) => !f.selected)).toBe(true);
    expect(plan.files.find((f) => f.key === 'midiB')!.selected).toBe(false);
    expect(plan.files.find((f) => f.key === 'midiA')!.selected).toBe(true);
  });

  it('chop length follows pitch and tempo sync', () => {
    const p = full(); // song 100 BPM, project 92 BPM, chop 2 s
    expect(chopSeconds(pad, p)).toBeCloseTo(2 / 0.92, 6);
    expect(chopSeconds({ ...pad, sync: false, pitch: 12 }, p)).toBeCloseTo(1, 6);
  });

  it('the guide and project.json describe the package', () => {
    const p = full();
    const plan = buildPlan(p, DEFAULT_EXPORT_OPTIONS, INFO);
    const when = new Date('2026-01-02T03:04:00Z');
    const text = readmeText(p, DEFAULT_EXPORT_OPTIONS, plan, [{ path: 'audio/chops/a_chop-a.wav', turnedDownDb: 1.2 }], when);
    expect(text).toContain('92 BPM');
    expect(text).toContain('SAMPLER, not the drum rack');
    expect(text).toContain('audio/chops/semi_end.wav');
    expect(text).toContain('by 1.2 dB');
    expect(text).not.toContain('undefined');
    const json = JSON.parse(projectJson(p, DEFAULT_EXPORT_OPTIONS, plan, [], when));
    expect(json.bpm).toBe(92);
    expect(json.noteMap.pads.map((x: { midiNote: number }) => x.midiNote)).toEqual([48, 50, 55]);
    expect(json.noteMap.channels[4]).toMatchObject({ type: 'pitched', midiNote: null, rootNote: 60 });
    expect(json.noteMap.channels[0]).toMatchObject({ type: 'drum', midiNote: 36, volumeDb: 0 });
    expect(json.project.name).toBe('Late Night Flip');
  });
});
