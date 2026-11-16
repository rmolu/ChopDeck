import { describe, expect, it } from 'vitest';
import { defaultProject } from './defaults';
import { GROOVES, grooveVelocities, parseRow } from './grooves';
import {
  applyGroove,
  applyKit,
  clearPattern,
  deleteNote,
  drawNote,
  editNotes,
  moveNote,
  noteName,
  rackView,
  resizeNote,
  setVelocity,
  toggleStep,
  transpose,
} from './patterns';
import { PATTERN_IDS, type Note } from './schema';
import { parseProject } from './validate';

const n = (step: number, len = 1, pitch = 60, vel = 100, id = `n${step}`): Note => ({ id, step, len, pitch, vel });

/** The rules every edit must keep (PLAN.md §7.2). */
function expectValid(notes: Note[]): void {
  const sorted = [...notes].sort((a, b) => a.step - b.step);
  expect(new Set(notes.map((x) => x.step)).size).toBe(notes.length); // one note per step
  expect(new Set(notes.map((x) => x.id)).size).toBe(notes.length);
  sorted.forEach((x, i) => {
    expect(Number.isInteger(x.step) && x.step >= 0 && x.step <= 63).toBe(true);
    expect(x.len >= 0.16 && x.step + x.len <= (x.step < 32 ? 32 : 64)).toBe(true); // never across the middle of the pattern
    expect(x.pitch >= 0 && x.pitch <= 127 && x.vel >= 1 && x.vel <= 127).toBe(true);
    if (sorted[i + 1]) expect(x.step + x.len).toBeLessThanOrEqual(sorted[i + 1].step); // no overlap
  });
}

describe('patterns: rack edits', () => {
  it('toggleStep switches a step on at the root, one step long, velocity 100, and off again', () => {
    const on = toggleStep([], 4, 62, 'x');
    expect(on).toEqual([{ id: 'x', step: 4, len: 1, pitch: 62, vel: 100 }]);
    expect(toggleStep(on, 4, 62)).toEqual([]);
  });

  it('a new step inside a longer note shortens that note', () => {
    const out = toggleStep([n(0, 8)], 3, 60, 'x');
    expect(out.find((x) => x.id === 'n0')!.len).toBe(3);
    expectValid(out);
  });

  it('setVelocity clamps to 1–127', () => {
    expect(setVelocity([n(0)], 'n0', 300)[0].vel).toBe(127);
    expect(setVelocity([n(0)], 'n0', -5)[0].vel).toBe(1);
  });
});

describe('patterns: piano-roll edits', () => {
  it('drawNote places a note, limited by the next note and the bar end', () => {
    expect(drawNote([n(6)], 4, 65, 4, 'x').find((x) => x.id === 'x')!.len).toBe(2);
    expect(drawNote([], 30, 65, 8, 'x')[0].len).toBe(2); // stops at the middle of the 4-bar pattern
    expect(drawNote([], 62, 65, 8, 'x')[0].len).toBe(2); // and at its end
    expect(drawNote([], 14, 65, 8, 'x')[0].len).toBe(8); // but may cross a bar line
  });

  it('drawNote on an occupied step re-pitches that note and keeps its velocity', () => {
    const out = drawNote([n(4, 1, 60, 77)], 4, 67, 2, 'x');
    expect(out).toEqual([{ id: 'n4', step: 4, len: 2, pitch: 67, vel: 77 }]);
  });

  it('moveNote replaces a note already starting at the destination', () => {
    const out = moveNote([n(2), n(5)], 'n2', 5, 64);
    expect(out).toEqual([{ id: 'n2', step: 5, len: 1, pitch: 64, vel: 100 }]);
  });

  it('moveNote keeps length where there is room and trims it where there is not', () => {
    expect(moveNote([n(0, 4)], 'n0', 8, 60)[0].len).toBe(4);
    expect(moveNote([n(0, 4)], 'n0', 30, 60)[0].len).toBe(2);
    expect(moveNote([n(0, 4), n(10)], 'n0', 8, 60).find((x) => x.id === 'n0')!.len).toBe(2);
  });

  it('resizeNote stops at the next note and at the bar end', () => {
    expect(resizeNote([n(0), n(3)], 'n0', 8).find((x) => x.id === 'n0')!.len).toBe(3);
    expect(resizeNote([n(28)], 'n28', 9)[0].len).toBe(4);
    expect(resizeNote([n(0, 4)], 'n0', 0)[0].len).toBeCloseTo(1 / 6, 5); // the shortest note; the piano roll itself never asks for less than one grid cell
  });

  it('transpose clamps to the MIDI range; delete and clear remove notes', () => {
    expect(transpose([n(0, 1, 120)], 'n0', 12)[0].pitch).toBe(127);
    expect(deleteNote([n(0), n(1)], 'n0')).toEqual([n(1)]);
    expect(clearPattern([n(0), n(1)])).toEqual([]);
  });

  it('edits that change nothing return the same list (no empty undo steps)', () => {
    const notes = [n(0), n(4, 2)];
    expect(moveNote(notes, 'n0', 0, 60)).toBe(notes);
    expect(resizeNote(notes, 'n4', 2)).toBe(notes);
    expect(transpose(notes, 'missing', 1)).toBe(notes);
    expect(deleteNote(notes, 'missing')).toBe(notes);
  });

  it('a long random sequence of edits always keeps the rules', () => {
    let seed = 12345;
    const rand = (max: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % max;
    };
    let notes: Note[] = [];
    for (let i = 0; i < 3000; i++) {
      const pick = notes.length ? notes[rand(notes.length)].id : 'none';
      const op = rand(7);
      if (op === 0) notes = toggleStep(notes, rand(16), 60, `t${i}`);
      else if (op === 1) notes = drawNote(notes, rand(16), rand(128), 1 + rand(8), `d${i}`);
      else if (op === 2) notes = moveNote(notes, pick, rand(20) - 2, rand(140) - 6);
      else if (op === 3) notes = resizeNote(notes, pick, rand(20) - 2);
      else if (op === 4) notes = transpose(notes, pick, rand(49) - 24);
      else if (op === 5) notes = setVelocity(notes, pick, rand(200) - 30);
      else notes = deleteNote(notes, pick);
      expectValid(notes);
    }
  });
});

describe('patterns: the rack and the roll are views of one list', () => {
  it('rackView shows starts, velocity, pitch and the tail of longer notes', () => {
    const view = rackView([n(0, 3, 63, 90), n(8)]);
    expect(view[0]).toEqual({ vel: 90, pitch: 63, covered: false, extra: false });
    expect(view[1].covered && view[2].covered).toBe(true);
    expect(view[3]).toEqual({ vel: 0, pitch: null, covered: false, extra: false });
    expect(view[8].vel).toBe(100);
  });

  it('a roll edit shows in the rack, and a rack edit shows in the roll, because both read the project', () => {
    let p = defaultProject();
    p = editNotes(p, 4, () => []);
    p = editNotes(p, 4, (notes) => drawNote(notes, 2, 67, 4, 'roll')); // piano roll
    expect(rackView(p.channels[4].patterns.A)[2]).toEqual({ vel: 100, pitch: 67, covered: false, extra: false });
    p = editNotes(p, 4, (notes, ch) => toggleStep(notes, 4, ch.root, 'rack')); // drum rack
    expect(p.channels[4].patterns.A).toEqual([
      { id: 'roll', step: 2, len: 2, pitch: 67, vel: 100 },
      { id: 'rack', step: 4, len: 1, pitch: 60, vel: 100 },
    ]);
  });

  it('editNotes only touches the selected pattern', () => {
    const p = { ...defaultProject(), variation: 'C' as const };
    const out = editNotes(p, 0, () => []);
    expect(out.channels[0].patterns.C).toEqual([]);
    expect(out.channels[0].patterns.A).toBe(p.channels[0].patterns.A);
  });
});

describe('patterns: grooves and kits', () => {
  it('ports the prototype variations exactly', () => {
    const v = grooveVelocities(GROOVES[0].rows);
    expect(v.A[0]).toEqual(parseRow('X......x..X.....'));
    expect(v.B[2].slice(12)).toEqual([96, 72, 96, 127]); // hats filled in the last beat
    expect(v.C[0]).toEqual([127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 127, 0, 0, 0, 0, 0]); // kick thinned
    expect(v.C[3][2]).toBe(72);
    expect(v.D[1].slice(12)).toEqual([96, 64, 110, 127]); // snare roll
  });

  it('applyGroove fills channels 1–5 in all four patterns with valid notes; 808 notes are 2 steps', () => {
    const p = applyGroove(defaultProject(), 'trap');
    for (const ch of p.channels) for (const id of PATTERN_IDS) expectValid(ch.patterns[id]);
    expect(p.channels[4].patterns.A.map((x) => [x.step, x.len])).toEqual([[0, 2], [7, 2], [10, 2], [16, 2], [23, 2], [26, 2]]);
    expect(p.channels[0].patterns.A.map((x) => x.step)).toEqual([0, 7, 10, 16, 23, 26]); // the same bar in bars 1 and 2
    expect(parseProject(p).ok).toBe(true);
  });

  it('applyGroove leaves sounds alone; applyKit leaves notes and user-swapped channels alone', () => {
    const base = defaultProject();
    const custom = { ...base, channels: base.channels.map((c, i) => (i === 1 ? { ...c, custom: true, sampleName: 'Mine' } : c)) };
    const kit = applyKit(custom, 'trap-essentials');
    expect(kit.channels[1].sampleName).toBe('Mine');
    expect(kit.channels[0].sampleName).toBe('Kick Punchy');
    expect(kit.channels.map((c) => c.patterns)).toEqual(custom.channels.map((c) => c.patterns));
    expect(applyGroove(custom, 'trap').channels.map((c) => c.sound)).toEqual(custom.channels.map((c) => c.sound));
    expect(applyGroove(base, 'nope')).toBe(base);
  });

  it('a project saved before the sequencer existed gets the starter groove once', () => {
    const base = defaultProject();
    const early = {
      ...base,
      channels: base.channels.map((c, i) => ({ ...c, sampleName: i === 2 ? 'Closed hat' : c.sampleName, patterns: { A: [], B: [], C: [], D: [] } })),
    };
    const r = parseProject(early);
    expect(r.ok && r.project.channels[0].patterns.A.length).toBe(6); // the groove's bar, written into bars 1 and 2
    // A project the owner emptied on purpose stays empty.
    const emptied = { ...base, channels: base.channels.map((c) => ({ ...c, patterns: { A: [], B: [], C: [], D: [] } })) };
    const r2 = parseProject(emptied);
    expect(r2.ok && r2.project.channels[0].patterns.A.length).toBe(0);
  });

  it('names notes like the prototype (60 = C5)', () => {
    expect(noteName(60)).toBe('C5');
    expect(noteName(63)).toBe('D♯5');
    expect(noteName(58)).toBe('A♯4');
  });
});
