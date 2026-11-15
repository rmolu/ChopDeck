import { describe, expect, it } from 'vitest';
import { deletePerfNote, drawPerfNote, movePerfNote, perfPosition, setPerfLength, setPerfVelocity } from './performance';
import type { PerfNote } from './schema';

const n = (id: string, lane: number, start: number, len = 1, vel = 100): PerfNote => ({ id, lane, start, len, vel });

describe('performance edits', () => {
  it('drawing snaps down to the grid, or to 16ths when the grid is Off', () => {
    expect(drawPerfNote([], 2, 5.7, 2, 64, 'x')!.notes).toEqual([n('x', 2, 4, 2)]);
    expect(drawPerfNote([], 2, 5.7, null, 64, 'x')!.notes).toEqual([n('x', 2, 5, 1)]);
    expect(drawPerfNote([], 9, 63.9, 2, 64, 'x')!.notes).toEqual([n('x', 7, 62, 2)]);
  });

  it('moving snaps to the grid and keeps the note inside the loop', () => {
    const notes = [n('a', 0, 4, 4)];
    expect(movePerfNote(notes, 'a', 9.4, 3, 1, 64)).toEqual([n('a', 3, 9, 4)]);
    expect(movePerfNote(notes, 'a', 70, 12, 1, 64)).toEqual([n('a', 7, 60, 4)]);
    expect(movePerfNote(notes, 'a', -3, -2, null, 64)).toEqual([n('a', 0, 0, 4)]);
    expect(movePerfNote(notes, 'a', 4, 0, 1, 64)).toBe(notes);
  });

  it('length stops at the end of the loop and at one grid step', () => {
    const notes = [n('a', 0, 60, 2)];
    expect(setPerfLength(notes, 'a', 9, 1, 64)[0].len).toBe(4);
    expect(setPerfLength(notes, 'a', 0, 1, 64)[0].len).toBe(1);
    expect(setPerfLength(notes, 'a', 0, null, 64)[0].len).toBe(0.5);
  });

  it('velocity stays between 1 and 127; delete removes only that note', () => {
    expect(setPerfVelocity([n('a', 0, 0)], 'a', 140)[0].vel).toBe(127);
    expect(setPerfVelocity([n('a', 0, 0)], 'a', -4)[0].vel).toBe(1);
    expect(deletePerfNote([n('a', 0, 0), n('b', 1, 2)], 'a')).toEqual([n('b', 1, 2)]);
  });

  it('describes a position as bar, beat and step', () => {
    expect(perfPosition(0)).toBe('Bar 1 · Beat 1 · 1');
    expect(perfPosition(22.5)).toBe('Bar 2 · Beat 2 · 3.5');
  });
});
