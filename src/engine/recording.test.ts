// Recording rules (PLAN.md §6.7).
import { describe, expect, it } from 'vitest';
import { Clock } from './clock';
import { TICK } from './constants';
import { stepDur } from './math';
import { mergeNotes, quantizeNotes, Take, takeLength, takeStart } from './recorder';
import { collectEvents } from './render/events';
import { beat, pad, project, recordingSink } from './testing';
import type { PerfNote } from './types';

const TOTAL = 64; // 4 bars
const sd = stepDur(120);
/** A take that starts at audio time 10 s, at 120 BPM. `at(step)` is the audio time of a step. */
const at = (step: number): number => 10 + step * sd;
const take = (q: number | null, maxNotes = 2000): Take => new Take({ startTime: 10, stepDur: sd, total: TOTAL, q, maxNotes }, 'r');
const n = (id: string, lane: number, start: number, len = 1, vel = 100): PerfNote => ({ id, lane, start, len, vel });

describe('recording: where a note starts', () => {
  it('snaps to the grid when quantize is on', () => {
    expect(takeStart(4.4, TOTAL, 1)).toBe(4);
    expect(takeStart(4.6, TOTAL, 1)).toBe(5);
    expect(takeStart(4.6, TOTAL, 2)).toBe(4);
    expect(takeStart(4.3, TOTAL, 0.5)).toBe(4.5);
  });

  it('keeps free timing (to 0.001 step) when quantize is Off', () => {
    expect(takeStart(4.43219, TOTAL, null)).toBe(4.432);
  });

  it('a press up to half a grid step early (0.25 step when Off) is the downbeat', () => {
    expect(takeStart(-0.5, TOTAL, 1)).toBe(0);
    expect(takeStart(-0.51, TOTAL, 1)).toBeNull();
    expect(takeStart(-1, TOTAL, 2)).toBe(0);
    expect(takeStart(-0.25, TOTAL, null)).toBe(0);
    expect(takeStart(-0.26, TOTAL, null)).toBeNull();
  });

  it('a press that rounds up to the end of the loop goes to step 0', () => {
    expect(takeStart(63.6, TOTAL, 1)).toBe(0);
    expect(takeStart(63.2, TOTAL, 2)).toBe(0);
    expect(takeStart(63.4, TOTAL, 1)).toBe(63);
    expect(takeStart(63.9999, TOTAL, null)).toBe(0);
  });

  it('a press after the take has ended is not recorded', () => {
    expect(takeStart(64, TOTAL, 1)).toBeNull();
    expect(takeStart(70, TOTAL, null)).toBeNull();
  });
});

describe('recording: how long a note is', () => {
  it('is measured from the unquantized press, then rounded to the grid (at least one grid step)', () => {
    expect(takeLength(4.4, 7.5, 4, TOTAL, 1)).toBe(3);
    expect(takeLength(4.4, 4.5, 4, TOTAL, 1)).toBe(1);
    expect(takeLength(4.4, 4.5, 4, TOTAL, 2)).toBe(2);
  });

  it('quantize Off: the real length, at least a quarter step', () => {
    expect(takeLength(4.4, 6.15, 4.4, TOTAL, null)).toBeCloseTo(1.75, 9);
    expect(takeLength(4.4, 4.45, 4.4, TOTAL, null)).toBe(0.25);
  });

  it('never crosses the end of the take', () => {
    expect(takeLength(60.2, 64, 60, TOTAL, 1)).toBe(4);
    expect(takeLength(62, 64, 63.5, TOTAL, null)).toBe(0.5);
    expect(takeLength(63.6, 64, 0, TOTAL, 1)).toBe(1); // wrapped to the downbeat
  });
});

describe('recording: a take', () => {
  it('pairs every key-up with its own key-down by trigger ID', () => {
    const t = take(1);
    expect(t.noteOn(1, 0, at(4))).toBe(4);
    expect(t.noteOn(2, 0, at(8))).toBe(8); // the same pad again, while the first key is still down
    expect(t.noteOff(2, at(9))).toBe(1);
    expect(t.noteOff(1, at(12))).toBe(8);
    expect(t.current()).toEqual([n('r-1', 0, 4, 8), n('r-2', 0, 8, 1)]);
  });

  it('ignores a key-up with no matching key-down, and a second key-up', () => {
    const t = take(1);
    expect(t.noteOff(99, at(3))).toBeNull();
    t.noteOn(1, 2, at(4));
    expect(t.noteOff(1, at(6))).toBe(2);
    expect(t.noteOff(1, at(9))).toBeNull();
    expect(t.current()).toEqual([n('r-1', 2, 4, 2)]);
  });

  it('a key still held when the take ends gets its note closed at the boundary', () => {
    const t = take(1);
    t.noteOn(1, 3, at(60.1));
    t.closeAll(at(70)); // released (or take ended) well after the last bar line
    expect(t.current()).toEqual([n('r-1', 3, 60, 4)]);
  });

  it('presses outside the take are not recorded, and their key-ups are ignored', () => {
    const t = take(1);
    expect(t.noteOn(1, 0, at(-3))).toBeNull(); // during the count-in
    expect(t.noteOn(2, 0, at(64.5))).toBeNull(); // after the end
    expect(t.noteOff(1, at(1))).toBeNull();
    expect(t.count).toBe(0);
  });

  it('two presses of one pad that land on the same start: the later one wins', () => {
    const t = take(1);
    t.noteOn(1, 0, at(3.8));
    t.noteOff(1, at(4.2));
    t.noteOn(2, 0, at(4.3));
    t.noteOff(2, at(7.3));
    expect(t.current()).toEqual([n('r-2', 0, 4, 3)]);
  });

  it('stops adding notes when the performance is full', () => {
    const t = take(1, 1);
    expect(t.noteOn(1, 0, at(1))).toBe(1);
    expect(t.noteOn(2, 0, at(2))).toBeNull();
    expect(t.full).toBe(true);
  });

  it('velocity is 100 for every recorded note', () => {
    const t = take(null);
    t.noteOn(1, 0, at(1.2346));
    t.noteOff(1, at(2));
    expect(t.current()[0]).toMatchObject({ start: 1.235, vel: 100 });
  });
});

describe('recording: committing and quantizing', () => {
  it('a new note on the same pad at the same start replaces the old one; everything else is kept', () => {
    const old = [n('a', 0, 4, 2, 90), n('b', 1, 4), n('c', 0, 8)];
    const out = mergeNotes(old, [n('x', 0, 4, 1)]);
    expect(out).toEqual([n('b', 1, 4), n('c', 0, 8), n('x', 0, 4, 1)]);
  });

  it('an empty take changes nothing (same list back: no undo step)', () => {
    const old = [n('a', 0, 4)];
    expect(mergeNotes(old, [])).toBe(old);
  });

  it('the Quantize button uses the same start, wrap, length and duplicate rules', () => {
    const notes = [n('a', 0, 3.6, 0.3), n('b', 0, 4.2, 2.6), n('c', 1, 63.7, 0.3), n('d', 2, 10, 4)];
    const out = quantizeNotes(notes, 1, TOTAL);
    // a and b both land on step 4 of pad 0: the later one wins. c wraps to the downbeat.
    expect(out).toEqual([n('b', 0, 4, 3), n('c', 1, 0, 1), n('d', 2, 10, 4)]);
  });

  it('quantizing notes that are already on the grid returns the same list', () => {
    const notes = [n('a', 0, 4, 2), n('b', 1, 8, 1)];
    expect(quantizeNotes(notes, 1, TOTAL)).toBe(notes);
  });
});

describe('recording: the clock', () => {
  /** Run a clock for `seconds`, starting with a count-in bar and a take. */
  function run(s = beat({ bpm: 120 }), seconds = 20, afterTake = s) {
    let t = 3;
    const sink = recordingSink(() => t);
    const calls: string[] = [];
    let current = s;
    const clock = new Clock({
      now: () => t,
      wallNow: () => t,
      sink,
      getSnapshot: (after) => (after ? afterTake : current),
      onTakeStart: () => calls.push(`start@${t.toFixed(3)}`),
      onTakeEnd: () => {
        calls.push(`end@${t.toFixed(3)}`);
        current = afterTake; // the bridge commits the take here
      },
    });
    clock.start({ countIn: true });
    const anchor = clock.startTime;
    const info = clock.takeInfo()!;
    for (let i = 0; i < seconds / TICK; i++) {
      t += TICK;
      clock.tick();
    }
    return { sink, clock, anchor, info, calls };
  }

  it('count-in: one bar of drums and a forced click, with the existing performance silent', () => {
    const { sink, anchor } = run();
    const countIn = sink.played.filter((p) => p.start < anchor + 16 * sd - 1e-9);
    expect(countIn.filter((p) => p.event.kind === 'click').length).toBe(4);
    expect(countIn.some((p) => p.event.kind === 'drum')).toBe(true);
    expect(countIn.some((p) => p.event.kind === 'pad')).toBe(false);
  });

  it('the take starts exactly one bar after play, and the step counter restarts at 0 there', () => {
    const { sink, anchor, info, calls } = run();
    expect(info.startTime).toBeCloseTo(anchor + 16 * sd, 9);
    expect(calls.length).toBe(2);
    // From the take on, the loop is exactly what an export of the same project contains, moved by one bar.
    const s = beat({ bpm: 120 });
    const offline = collectEvents(s, 64);
    const live = sink.played.filter((p) => p.event.kind !== 'click' && p.start >= info.startTime - 1e-9).slice(0, offline.length);
    expect(live.length).toBe(offline.length);
    offline.forEach((o, i) => {
      expect(live[i].event).toEqual(o.event);
      expect(live[i].start - info.startTime).toBeCloseTo(o.start, 9);
    });
  });

  it('the loop after the take plays the take\\u2019s notes from its very first step', () => {
    const before = project({ bpm: 120, pads: [pad()] });
    const after = { ...before, perfNotes: [{ id: 'new', lane: 0, start: 0, len: 1, vel: 100 }] };
    const { sink, info } = run(before, 14, after);
    const pads = sink.played.filter((p) => p.event.kind === 'pad');
    // Not during the take (the player's own key press is what sounds), but at step 0 of every later loop.
    expect(pads.length).toBeGreaterThan(0);
    expect(pads[0].start - info.startTime).toBeCloseTo(64 * sd, 9);
  });

  it('LOOP off: playback stops by itself at the end of the take', () => {
    const { clock, calls } = run(beat({ bpm: 120, loop: false }));
    expect(clock.running).toBe(false);
    expect(calls.length).toBe(2);
  });

  it('while playing, a take is armed for the next bar line that is not booked yet', () => {
    const s = beat({ bpm: 120 });
    let t = 3;
    const sink = recordingSink(() => t);
    const clock = new Clock({ now: () => t, wallNow: () => t, sink, getSnapshot: () => s });
    clock.start();
    for (let i = 0; i < 40; i++) {
      t += TICK;
      clock.tick();
    } // 1 s in = step 8 of bar 1
    clock.armTake();
    expect(clock.takeInfo()!.startTime).toBeCloseTo(clock.startTime + 16 * sd, 9);
    expect(clock.takeInfo()!.beatsLeft).toBe(3);
    clock.clearTake();
    expect(clock.takeInfo()).toBeNull();
  });
});
