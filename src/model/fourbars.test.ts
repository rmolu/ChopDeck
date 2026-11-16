import { describe, expect, it } from 'vitest';
import { GRID_LABELS, gridSteps, QUANTIZE_STEPS, rackGrid, toSnapshot } from '../bridge/snapshot';
import { eventsForWindow } from '../engine/timeline';
import { stretchSpeed } from '../engine/stretchCache';
import { drumMidi, parseMidi, performanceMidi } from '../export/midi';
import { buildPlan, DEFAULT_EXPORT_OPTIONS } from '../export/plan';
import { defaultProject } from './defaults';
import { findSamplePositions, padsFromPositions } from './pads';
import { addChannel, applyGroove, drawNote, editNotes, moveNotes, perfNotesOf, rackCells, removeChannel, renameChannel, setRepeatHalf, soloChannel, switchVariation, toggleCell } from './patterns';
import { movePerfNotes, resizePerfNotes } from './performance';
import { QUANTIZE_IDS, type Note, type PerfNote } from './schema';
import { parseProject } from './validate';

const drumTimes = (p: ReturnType<typeof defaultProject>, channel: number, windows: number): number[] => {
  const s = toSnapshot(p);
  const out: number[] = [];
  for (let w = 0; w < windows; w++) for (const e of eventsForWindow(s, w, { includePerformance: false, includeClick: false })) if (e.kind === 'drum' && e.channel === channel) out.push(e.tStep);
  return out;
};

describe('four-bar patterns with "repeat bars 1–2"', () => {
  it('a project saved with one-bar patterns sounds exactly the same after the upgrade', () => {
    const now = defaultProject();
    // What version 1 stored: one bar per pattern, old grid names, no repeat switch.
    const old = JSON.parse(JSON.stringify(now));
    old.schemaVersion = 1;
    old.quantize = '1/16';
    delete old.repeatHalf;
    delete old.perfStash;
    for (const ch of old.channels) for (const id of ['A', 'B', 'C', 'D']) ch.patterns[id] = ch.patterns[id].filter((n: Note) => n.step < 16);
    const r = parseProject(old);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.repeatHalf).toBe(true);
    expect(r.project.quantize).toBe('b/4');
    const kick = old.channels[0].patterns.A.map((n: Note) => n.step);
    // Four bars of playback: the old bar, four times.
    expect(drumTimes(r.project, 0, 64)).toEqual([0, 16, 32, 48].flatMap((b) => kick.map((s: number) => s + b)));
  });

  it('with the switch on, bars 1–2 play twice; off, bars 3–4 start as a copy and can then differ', () => {
    let p = defaultProject();
    p = editNotes(p, 0, () => [{ id: 'a', step: 0, len: 1, pitch: 60, vel: 100 }, { id: 'b', step: 20, len: 1, pitch: 60, vel: 100 }]);
    expect(drumTimes(p, 0, 64)).toEqual([0, 20, 32, 52]);
    p = setRepeatHalf(p, false);
    expect(p.channels[0].patterns.A.map((n) => n.step)).toEqual([0, 20, 32, 52]);
    expect(drumTimes(p, 0, 64)).toEqual([0, 20, 32, 52]); // nothing changes until you edit
    p = editNotes(p, 0, (notes) => toggleCell(notes, 52, 1, 60));
    p = editNotes(p, 0, (notes) => toggleCell(notes, 60, 1, 60));
    expect(drumTimes(p, 0, 64)).toEqual([0, 20, 32, 60]);
    // Back on: bars 3–4 are kept but not played; off again: the variation is still there.
    p = setRepeatHalf(p, true);
    expect(drumTimes(p, 0, 64)).toEqual([0, 20, 32, 52]);
    expect(drumTimes(setRepeatHalf(p, false), 0, 64)).toEqual([0, 20, 32, 60]);
    expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
  });

  it('MIDI files are 2 bars long with the switch on and 4 with it off', () => {
    const p = defaultProject();
    expect(parseMidi(drumMidi(p, 'A', { straight: true })!).lengthTicks).toBe(3840);
    expect(parseMidi(drumMidi(setRepeatHalf(p, false), 'A', { straight: true })!).lengthTicks).toBe(7680);
  });

  it('a groove fills bars 1–2, or all four bars when the switch is off', () => {
    expect(applyGroove(defaultProject(), 'house').channels[0].patterns.A.map((n) => n.step)).toEqual([0, 4, 8, 12, 16, 20, 24, 28]);
    expect(applyGroove(setRepeatHalf(defaultProject(), false), 'house').channels[0].patterns.A).toHaveLength(16);
  });
});

describe('one grid everywhere', () => {
  it('offers 1/2, 1/3, 1/4 and 1/6 of a beat and of a step', () => {
    expect(QUANTIZE_IDS.filter((q) => q !== 'Off').map((q) => [GRID_LABELS[q], +QUANTIZE_STEPS[q]!.toFixed(4)])).toEqual([
      ['1/2 beat', 2], ['1/3 beat', 1.3333], ['1/4 beat', 1], ['1/6 beat', 0.6667],
      ['1/2 step', 0.5], ['1/3 step', 0.3333], ['1/4 step', 0.25], ['1/6 step', 0.1667],
    ]);
    expect(gridSteps('Off')).toBe(1);
  });
  it('the rack shows the same grid, or the nearest size that fits for the finest ones', () => {
    expect(rackGrid('b/2')).toBe(2);
    expect(rackGrid('b/3')).toBeCloseTo(4 / 3);
    expect(rackGrid('b/6')).toBeCloseTo(2 / 3);
    expect(rackGrid('s/2')).toBe(1);
    expect(rackGrid('s/3')).toBeCloseTo(2 / 3);
  });
  it('rack cells follow the grid: a click adds a note one cell long, a second click removes it', () => {
    const g = 4 / 3;
    let notes: Note[] = toggleCell([], 16 + 3 * g, g, 60, 'x');
    expect(notes[0].step).toBe(20);
    expect(notes[0].len).toBeCloseTo(g, 5);
    const view = rackCells(notes, 16, 12, g);
    expect(view.map((c) => (c.vel ? 1 : 0)).join('')).toBe('000100000000');
    notes = toggleCell(notes, 16 + 3 * g, g, 60);
    expect(notes).toEqual([]);
    // The finest grid can be drawn in the piano roll.
    expect(drawNote([], 1 / 6, 60, 1 / 6, 'f')[0].len).toBeCloseTo(1 / 6, 5);
  });
});

describe('channels: solo, delete, rename', () => {
  it('right-click solo isolates a channel, and again brings everything back', () => {
    let p = soloChannel(defaultProject(), 2);
    expect(p.channels.map((c) => c.mute)).toEqual([true, true, false, true, true]);
    p = soloChannel(p, 0); // solo moves to another channel
    expect(p.channels.map((c) => c.mute)).toEqual([false, true, true, true, true]);
    p = soloChannel(p, 0);
    expect(p.channels.every((c) => !c.mute)).toBe(true);
  });
  it('a deleted channel stays deleted through grooves and kits, and "+ Add channel" brings it back in place', () => {
    let p = removeChannel(defaultProject(), 1); // Snare
    expect(p.channels.map((c) => c.name)).toEqual(['Kick', 'Hi-hat', 'Perc', '808']);
    p = applyGroove(p, 'house');
    expect(p.channels[1].patterns.A.map((n) => n.step).slice(0, 2)).toEqual([2, 6]); // the hat still gets the hat row
    expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
    p = addChannel(p);
    expect(p.channels.map((c) => c.id)).toEqual(['ch-kick', 'ch-snare', 'ch-hat', 'ch-perc', 'ch-808']);
    let one = defaultProject();
    for (let i = 0; i < 9; i++) one = removeChannel(one, 0);
    expect(one.channels).toHaveLength(1); // the last channel cannot be deleted
  });
  it('rename trims the name and ignores an empty one', () => {
    expect(renameChannel(defaultProject(), 0, '  Big   Kick ').channels[0].name).toBe('Big Kick');
    expect(renameChannel(defaultProject(), 0, '   ').channels[0].name).toBe('Kick');
  });
});

describe('performance patterns A–D', () => {
  const note = (id: string, start: number): PerfNote => ({ id, lane: 0, start, len: 1, vel: 100 });
  it('each pattern keeps its own performance', () => {
    let p = { ...defaultProject(), perfNotes: [note('a', 0)] };
    p = switchVariation(p, 'B');
    expect(p.perfNotes).toEqual([]);
    p = { ...p, perfNotes: [note('b', 4), note('b2', 8)] };
    p = switchVariation(p, 'A');
    expect(p.perfNotes.map((n) => n.id)).toEqual(['a']);
    expect(perfNotesOf(p, 'B').map((n) => n.id)).toEqual(['b', 'b2']);
    expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
    // Export: one performance file per pattern that has notes.
    expect(parseMidi(performanceMidi(p, 'B')!).notes).toHaveLength(2);
    const paths = buildPlan(p, DEFAULT_EXPORT_OPTIONS, { padReady: () => true, sound: () => ({ seconds: 1, channels: 1 }) }).files.map((f) => f.path);
    expect(paths.filter((x) => x.includes('performance'))).toEqual(['midi/performance_pattern_A_4bars.mid', 'midi/performance_pattern_B_4bars.mid']);
  });
});

describe('moving and resizing several notes at once', () => {
  it('piano-roll notes move together and keep their shape, stopping at the edge', () => {
    const notes: Note[] = [
      { id: 'a', step: 0, len: 1, pitch: 60, vel: 100 },
      { id: 'b', step: 1, len: 1, pitch: 60, vel: 100 },
      { id: 'c', step: 8, len: 1, pitch: 60, vel: 100 },
    ];
    expect(moveNotes(notes, ['a', 'b'], 2, 3).map((n) => [n.id, n.step, n.pitch])).toEqual([['a', 2, 63], ['b', 3, 63], ['c', 8, 60]]);
    expect(moveNotes(notes, ['a', 'b'], 100, 0).filter((n) => n.id !== 'c').map((n) => n.step)).toEqual([30, 31]); // the middle of the pattern
    expect(moveNotes(notes, ['a', 'b'], -5, 0)).toEqual(notes);
  });
  it('performance notes move and resize together', () => {
    const notes: PerfNote[] = [
      { id: 'a', lane: 0, start: 0, len: 2, vel: 100 },
      { id: 'b', lane: 7, start: 4, len: 2, vel: 100 },
    ];
    expect(movePerfNotes(notes, ['a', 'b'], 4, 3, 64).map((n) => [n.start, n.lane])).toEqual([[4, 0], [8, 7]]); // lane 7 cannot go lower, so neither moves down
    expect(resizePerfNotes(notes, ['a', 'b'], 2, 1, 64).map((n) => n.len)).toEqual([4, 4]);
    expect(resizePerfNotes(notes, ['a'], -9, 1, 64)[0].len).toBe(1);
  });
});

describe('find samples and song pitch', () => {
  it('spreads eight chops through the whole song, one in each eighth, pulled onto nearby hits', () => {
    const perSec = 200;
    const peaks = new Float32Array(200 * perSec).fill(0.05);
    for (let k = 0; k < peaks.length; k += 50) peaks[k] = 1; // a hit every quarter of a second
    let seed = 7;
    const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const at = findSamplePositions(peaks, perSec, 200, 2, rand);
    expect(at).toHaveLength(8);
    at.forEach((t, i) => {
      expect(t).toBeGreaterThanOrEqual((i / 8) * 198 - 0.4);
      expect(t).toBeLessThanOrEqual(((i + 1) / 8) * 198 + 0.4);
      const hit = (t + 1 / perSec) * 4;
      expect(Math.abs(hit - Math.round(hit))).toBeLessThan(0.05); // just before a hit
    });
    const pads = padsFromPositions(at, { id: 't', bpm: 120, durationSec: 200 });
    expect(pads.every((p) => p && Math.abs(p.end - p.start - 2) < 1e-9)).toBe(true);
    expect(findSamplePositions(peaks, perSec, 200, 2, rand)).not.toEqual(at); // a new set each time
  });
  it('song pitch is made by stretching the other way, so speed stays put', () => {
    const pad = { sync: true, trackBpm: 100, trackPitch: 0 };
    expect(stretchSpeed(pad, 100)).toBe(1);
    expect(stretchSpeed({ ...pad, trackPitch: 12 }, 100)).toBeCloseTo(0.5); // twice as long, then played twice as fast
    expect(stretchSpeed({ ...pad, sync: false, trackPitch: -12 }, 150)).toBeCloseTo(2);
  });
});

describe('drum keys and swing', () => {
  it('each drum keeps its own key when another drum is deleted', async () => {
    const { channelForDrumKey, drumKeyLabel } = await import('./patterns');
    const { routeKeyDown } = await import('../bridge/keyboard');
    const p = removeChannel(defaultProject(), 1); // delete Snare (X)
    expect(p.channels.map((c) => drumKeyLabel(c.id))).toEqual(['Z', 'C', 'V', 'B']);
    expect(channelForDrumKey(p, 2)).toBe(1); // C still plays the Hi-hat, now second in the list
    expect(channelForDrumKey(p, 1)).toBe(-1); // X plays nothing
    const key = (code: string) => routeKeyDown({ code, shift: false, meta: false, ctrl: false, alt: false, repeat: false, target: 'other' }, { workspace: 'sketch', channelCount: 4, drumSlots: [true, false, true, true, true, false, false], pianoRollOpen: false, selection: null });
    expect(key('KeyX').action).toBeNull();
    expect(key('KeyB').action).toEqual({ type: 'drumHit', channel: 4 });
  });
  it('swing moves drum notes only; instrument notes stay where they are drawn', async () => {
    const { addInstrument } = await import('./patterns');
    let p = addInstrument({ ...defaultProject(), swing: 50 }, { id: 'piano', name: 'Piano' });
    p = editNotes(p, 5, () => [{ id: 'i', step: 1, len: 1, pitch: 60, vel: 100 }]);
    p = editNotes(p, 0, () => [{ id: 'k', step: 1, len: 1, pitch: 60, vel: 100 }]);
    const ev = eventsForWindow(toSnapshot(p), 1, { includePerformance: false, includeClick: false });
    expect(ev.find((e) => e.kind === 'drum' && e.channel === 0)!.tStep).toBe(1.25);
    expect(ev.find((e) => e.kind === 'drum' && e.channel === 5)!.tStep).toBe(1);
  });
});

describe('starred chops', () => {
  it('Find samples replaces every pad except the starred ones', () => {
    const track = { id: 't', bpm: 120, durationSec: 100 };
    const first = padsFromPositions([1, 2, 3, 4, 5, 6, 7, 8], track);
    const kept = first.map((p, i) => (p && i === 2 ? { ...p, starred: true, name: 'Keeper', pitch: 3 } : p));
    const next = padsFromPositions([11, 12, 13, 14, 15, 16, 17, 18], track, kept);
    expect(next[2]).toBe(kept[2]);
    expect(next.map((p) => p!.start)).toEqual([11, 12, 3, 14, 15, 16, 17, 18]);
    // Older projects have no stars yet.
    const old = JSON.parse(JSON.stringify({ ...defaultProject(), tracks: [{ id: 't', audioId: 'a', title: 'x', artist: '', fileName: 'x.wav', durationSec: 100, sampleRate: 44100, bpm: 120, bpmSource: 'manual', key: null, sha256: 'h', addedAt: 1 }], pads: first }));
    for (const p of old.pads) delete p.starred;
    const r = parseProject(old);
    expect(r.ok && r.project.pads.every((p) => p && p.starred === false)).toBe(true);
  });
});

describe('piano roll shortcuts', () => {
  it('Cmd+A, X, D and Cmd+arrows are routed in Sketch, and left alone in text fields', async () => {
    const { routeKeyDown } = await import('../bridge/keyboard');
    const key = (code: string, selection: 'roll' | 'perf' | null, target: 'other' | 'text' = 'other') =>
      routeKeyDown({ code, shift: false, meta: true, ctrl: false, alt: false, repeat: false, target }, { workspace: 'sketch', channelCount: 5, pianoRollOpen: true, selection }).action;
    expect(key('KeyA', null)).toEqual({ type: 'selectAll' });
    expect(key('KeyA', null, 'text')).toBeNull();
    expect(key('ArrowUp', 'roll')).toEqual({ type: 'transposeSelected', semitones: 12 });
    expect(key('ArrowDown', 'roll')).toEqual({ type: 'transposeSelected', semitones: -12 });
    expect(key('ArrowUp', 'perf')).toBeNull();
    expect(key('KeyX', 'roll')).toEqual({ type: 'cut' });
    expect(key('KeyD', 'perf')).toEqual({ type: 'duplicate' });
    expect(key('KeyX', null)).toBeNull();
    expect(key('KeyZ', 'roll')).toEqual({ type: 'undo' });
  });
});
