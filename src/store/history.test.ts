import { describe, expect, it } from 'vitest';
import { defaultProject } from '../model/defaults';
import { cleanProjectName } from '../model/limits';
import { projectSchema } from '../model/schema';
import { toSnapshot } from '../bridge/snapshot';
import { emptyHistory, record, redo, undo } from './history';
import { createProjectStore } from './projectStore';

describe('history (pure)', () => {
  it('undo and redo walk back and forth', () => {
    let h = emptyHistory<number>();
    h = record(h, 1);
    h = record(h, 2);
    const u = undo(h, 3)!;
    expect(u.state).toBe(2);
    const u2 = undo(u.history, 2)!;
    expect(u2.state).toBe(1);
    expect(undo(u2.history, 1)).toBeNull();
    const r = redo(u2.history, 1)!;
    expect(r.state).toBe(2);
    expect(redo(redo(r.history, 2)!.history, 3)).toBeNull();
  });

  it('a new change drops the redo steps', () => {
    const u = undo(record(emptyHistory<number>(), 1), 2)!;
    expect(record(u.history, 1).future).toEqual([]);
  });

  it('keeps at most 100 steps, dropping the oldest', () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < 150; i++) h = record(h, i);
    expect(h.past.length).toBe(100);
    expect(h.past[0]).toBe(50);
  });
});

describe('project store', () => {
  it('the default project is valid', () => {
    expect(projectSchema.safeParse(defaultProject()).success).toBe(true);
  });

  it('BPM stops at 60 and 180', () => {
    const s = createProjectStore();
    s.getState().setBpm(20);
    expect(s.getState().project.bpm).toBe(60);
    s.getState().setBpm(999);
    expect(s.getState().project.bpm).toBe(180);
  });

  it('each BPM change is one undo step; undo and redo restore them in order', () => {
    const s = createProjectStore();
    for (const bpm of [121, 122, 123]) s.getState().setBpm(bpm);
    expect(s.getState().undo()).toBe(true);
    expect(s.getState().project.bpm).toBe(122);
    s.getState().undo();
    s.getState().undo();
    expect(s.getState().project.bpm).toBe(120);
    expect(s.getState().undo()).toBe(false);
    s.getState().redo();
    s.getState().redo();
    expect(s.getState().project.bpm).toBe(122);
  });

  it('a change that changes nothing is not an undo step', () => {
    const s = createProjectStore();
    s.getState().setBpm(120);
    s.getState().setName('Untitled project');
    expect(s.getState().history.past.length).toBe(0);
    expect(s.getState().rev).toBe(0);
  });

  it('a whole drag is one undo step', () => {
    const s = createProjectStore();
    s.getState().beginGesture();
    for (let bpm = 121; bpm <= 140; bpm++) s.getState().setBpm(bpm);
    s.getState().endGesture();
    expect(s.getState().history.past.length).toBe(1);
    s.getState().undo();
    expect(s.getState().project.bpm).toBe(120);
    s.getState().setBpm(130); // after the drag, single changes are single steps again
    s.getState().setBpm(131);
    expect(s.getState().history.past.length).toBe(2);
  });

  it('renaming is one undo step, is tidied up, and rejects an empty name', () => {
    const s = createProjectStore();
    expect(s.getState().setName('  Late   Night Flip ')).toBe(true);
    expect(s.getState().project.name).toBe('Late Night Flip');
    expect(s.getState().setName('   ')).toBe(false);
    expect(s.getState().project.name).toBe('Late Night Flip');
    s.getState().undo();
    expect(s.getState().project.name).toBe('Untitled project');
    expect(cleanProjectName('x'.repeat(200))!.length).toBe(80);
  });

  it('replacing the project clears undo history', () => {
    const s = createProjectStore();
    s.getState().setBpm(100);
    s.getState().replace(defaultProject('other'));
    expect(s.getState().undo()).toBe(false);
    expect(s.getState().redo()).toBe(false);
    expect(s.getState().project.id).toBe('other');
  });

  it('the revision number goes up on every change, including undo', () => {
    const s = createProjectStore();
    s.getState().setBpm(100);
    s.getState().toggleLoop();
    s.getState().undo();
    expect(s.getState().rev).toBe(3);
  });

  it('the engine snapshot follows the project', () => {
    const s = createProjectStore();
    s.getState().setBpm(97);
    s.getState().toggleMetronome();
    const snap = toSnapshot(s.getState().project);
    expect(snap.bpm).toBe(97);
    expect(snap.metronome).toBe(true);
    expect(snap.channels.map((c) => c.bufferId)).toEqual(['trap.kick@1', 'trap.snare@1', 'trap.hat@1', 'trap.perc@1', 'trap.808@1']);
    expect(snap.channels[4].play).toBe('hold');
    expect(snap.pads).toEqual([null, null, null, null, null, null, null, null]);
  });
});
