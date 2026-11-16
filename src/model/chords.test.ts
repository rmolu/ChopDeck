import { describe, expect, it } from 'vitest';
import { toSnapshot } from '../bridge/snapshot';
import { ampLevel, INSTRUMENTS } from '../engine/instruments/presets';
import { takeStart } from '../engine/recorder';
import { eventsForWindow } from '../engine/timeline';
import { drumMidi, isPitched, parseMidi, pitchedMidi } from '../export/midi';
import { buildPlan, DEFAULT_EXPORT_OPTIONS } from '../export/plan';
import { defaultProject } from './defaults';
import { addChannel, addInstrument, drawNote, drumCount, editNotes, moveNote, rackView, removeInstrument, resizeNote, snapDown, snapTo, toggleStep } from './patterns';
import { scaleDegree, scaleFromKey } from './scales';
import type { Note } from './schema';
import { parseProject } from './validate';

const T = 4 / 3; // one step of the "1/3" grid: a third of a beat

describe('triplet grid', () => {
  it('snaps to thirds of a beat and lands exactly on the beat every third note', () => {
    expect(snapTo(1.2, T)).toBeCloseTo(4 / 3, 5);
    expect(snapTo(3 * T, T)).toBe(4);
    expect(snapDown(15.99, 2 / 3)).toBeCloseTo(46 / 3, 5);
  });

  it('a drum channel can hold three notes per beat, and they never overlap', () => {
    let notes: Note[] = [];
    for (let k = 0; k < 12; k++) notes = drawNote(notes, snapTo(k * T, T), 60, T, `t${k}`);
    expect(notes).toHaveLength(12);
    notes.forEach((n, i) => {
      if (notes[i + 1]) expect(n.step + n.len).toBeLessThanOrEqual(notes[i + 1].step + 1e-6);
    });
    expect(notes[11].step + notes[11].len).toBeLessThanOrEqual(16);
    // The rack lights the 16th step each note falls in and marks the steps that are off the grid.
    const view = rackView(notes);
    expect(view[0]).toMatchObject({ vel: 100, extra: false });
    expect(view[1]).toMatchObject({ vel: 100, extra: true });
    // A rack click on a lit step removes what is in it.
    expect(toggleStep(notes, 1, 60)).toHaveLength(11);
  });

  it('triplet notes play at their exact time and are written to MIDI on triplet ticks', () => {
    let p = defaultProject();
    p = editNotes(p, 2, () => [0, 1, 2].map((k) => ({ id: `t${k}`, step: snapTo(k * T, T), len: T, pitch: 60, vel: 100 })));
    const s = toSnapshot({ ...p, swing: 50 });
    const times = [0, 1, 2].flatMap((w) => eventsForWindow(s, w, { includePerformance: false, includeClick: false }).filter((e) => e.kind === 'drum' && e.channel === 2).map((e) => e.tStep));
    expect(times[0]).toBe(0);
    expect(times[1]).toBeCloseTo(4 / 3, 5); // swing never moves a triplet note
    expect(times[2]).toBeCloseTo(8 / 3, 5);
    const midi = parseMidi(drumMidi(p, 'A', { straight: false })!);
    expect(midi.notes.filter((n) => n.note === 42).map((n) => n.tick)).toEqual([0, 160, 320]);
  });

  it('recording can snap to triplets, and a press at the very end wraps to the downbeat', () => {
    expect(takeStart(1.3, 64, T)).toBeCloseTo(4 / 3, 5);
    expect(takeStart(63.9, 64, T)).toBe(0);
  });

  it('a project with triplet notes passes the saved-file check', () => {
    let p = defaultProject();
    p = editNotes(p, 2, () => [{ id: 'a', step: 4 / 3, len: 2 / 3, pitch: 60, vel: 90 }]);
    expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
  });
});

describe('instrument channels and chords', () => {
  const withPiano = () => addInstrument(defaultProject(), INSTRUMENTS[0]);

  it('adds up to four instruments after the drums, and drum channels stay in front', () => {
    let p = withPiano();
    expect(p.channels).toHaveLength(6);
    expect(p.channels[5]).toMatchObject({ instrument: 'piano', sampleName: 'Piano' });
    p = addChannel(p); // Clap
    expect(p.channels.map((c) => c.id)).toEqual(['ch-kick', 'ch-snare', 'ch-hat', 'ch-perc', 'ch-808', 'ch-clap', 'ch-inst-1']);
    expect(drumCount(p)).toBe(6);
    for (let i = 0; i < 6; i++) p = addInstrument(p, INSTRUMENTS[1]);
    expect(p.channels.length - drumCount(p)).toBe(4);
    expect(new Set(p.channels.map((c) => c.id)).size).toBe(p.channels.length);
    expect(removeInstrument(p, 0)).toBe(p); // drums cannot be removed
    expect(removeInstrument(p, 6).channels).toHaveLength(p.channels.length - 1);
    expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
  });

  it('notes on the same step stack into a chord; the same pitch still cannot overlap itself', () => {
    let notes: Note[] = [];
    notes = drawNote(notes, 0, 60, 4, 'c', true);
    notes = drawNote(notes, 0, 64, 4, 'e', true);
    notes = drawNote(notes, 0, 67, 4, 'g', true);
    expect(notes.map((n) => n.pitch).sort()).toEqual([60, 64, 67]);
    notes = drawNote(notes, 2, 60, 4, 'c2', true);
    expect(notes.find((n) => n.id === 'c')!.len).toBe(2); // shortened by the later C
    expect(notes.find((n) => n.id === 'e')!.len).toBe(4); // the E is untouched
    // Moving a note onto another of the same pitch and step replaces it; resizing stops at the next same pitch.
    expect(moveNote(notes, 'e', 0, 67, true).map((n) => n.id).sort()).toEqual(['c', 'c2', 'e']);
    expect(resizeNote(notes, 'c', 9, true).find((n) => n.id === 'c')!.len).toBe(2);
    // On a drum channel the old rule still holds: one note per step.
    expect(drawNote(drawNote([], 0, 60, 1, 'a'), 0, 64, 1, 'b')).toHaveLength(1);
  });

  it('every note of a chord plays for its drawn length and nothing cuts it', () => {
    let p = withPiano();
    p = editNotes(p, 5, () => [
      { id: 'c', step: 0, len: 4, pitch: 60, vel: 100 },
      { id: 'e', step: 0, len: 4, pitch: 64, vel: 100 },
      { id: 'g', step: 2, len: 8, pitch: 67, vel: 100 },
    ]);
    const s = toSnapshot(p);
    const ev = [0, 2].flatMap((w) => eventsForWindow(s, w, { includePerformance: false, includeClick: false })).filter((e) => e.kind === 'drum' && e.channel === 5);
    expect(ev).toHaveLength(3);
    for (const e of ev) if (e.kind === 'drum') expect(e.cutStep).toBeNull();
    expect(ev.map((e) => (e.kind === 'drum' ? e.endStep : 0))).toEqual([4, 4, 10]);
  });

  it('an instrument gets its own MIDI file with the whole chord, is never in the drum file, and has no WAV', () => {
    let p = withPiano();
    p = editNotes(p, 5, () => [
      { id: 'c', step: 0, len: 4, pitch: 60, vel: 100 },
      { id: 'e', step: 0, len: 4, pitch: 64, vel: 100 },
    ]);
    expect(isPitched(p.channels[5])).toBe(true);
    const midi = parseMidi(pitchedMidi(p, 5, 'A', { straight: false })!);
    expect(midi.notes.map((n) => [n.tick, n.dur, n.note])).toEqual([
      [0, 480, 60],
      [0, 480, 64],
    ]);
    const plan = buildPlan(p, DEFAULT_EXPORT_OPTIONS, { padReady: () => true, sound: (ci) => (p.channels[ci].instrument ? null : { seconds: 1, channels: 1 }) });
    expect(plan.files.some((f) => f.path === 'midi/instrument-1_pattern_A.mid')).toBe(true);
    expect(plan.files.filter((f) => f.group === 'drums')).toHaveLength(5);
    expect(plan.skipped).toEqual([]);
  });

  it('the volume shape of a note starts at zero, peaks, and is silent after the release', () => {
    for (const preset of INSTRUMENTS) {
      expect(ampLevel(preset.amp, 1, 2, 1)).toBe(0);
      expect(ampLevel(preset.amp, 1, 2, 1 + Math.max(0.002, preset.amp.a))).toBeCloseTo(1, 5);
      expect(ampLevel(preset.amp, 1, 2, 2 + preset.amp.r + 0.01)).toBe(0);
      const atEnd = ampLevel(preset.amp, 1, 2, 2);
      expect(atEnd).toBeGreaterThanOrEqual(0);
      expect(ampLevel(preset.amp, 1, 2, 2 + preset.amp.r / 2)).toBeLessThanOrEqual(atEnd);
    }
  });
});

describe('scale highlighting', () => {
  it('marks the home note, the notes in the scale and the notes outside it', () => {
    const aMinor = { root: 9, type: 'minor' as const };
    expect(scaleDegree(69, aMinor)).toBe('tonic');
    expect(scaleDegree(60, aMinor)).toBe('in'); // C
    expect(scaleDegree(61, aMinor)).toBe('out'); // C sharp
    expect(scaleDegree(60, { root: 0, type: 'off' })).toBeNull();
  });
  it('reads the song key shown in the top bar', () => {
    expect(scaleFromKey('E♭m')).toEqual({ root: 3, type: 'minor' });
    expect(scaleFromKey('F♯')).toEqual({ root: 6, type: 'major' });
    expect(scaleFromKey(null)).toBeNull();
  });
  it('old projects without a scale or instruments still open', () => {
    const old = JSON.parse(JSON.stringify(defaultProject()));
    delete old.scale;
    for (const ch of old.channels) delete ch.instrument;
    const r = parseProject(old);
    expect(r.ok && r.project.scale.type === 'off' && r.project.channels[0].instrument === null).toBe(true);
  });
});
