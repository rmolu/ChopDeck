import { describe, expect, it } from 'vitest';
import { eventsForWindow } from './timeline';
import { beat, channel, note, pad, project } from './testing';
import type { TimedEvent } from './types';

const opts = { includePerformance: true, includeClick: false };
const all = (s: Parameters<typeof eventsForWindow>[0], windows: number, o = opts): TimedEvent[] =>
  Array.from({ length: windows }, (_, w) => eventsForWindow(s, w, o)).flat();

describe('timeline', () => {
  it('delays odd steps by swing, never even steps, and keeps events in their window', () => {
    const s = project({ swing: 50, channels: [channel([note(0), note(1), note(2), note(3)])] });
    expect(all(s, 4).map((e) => e.tStep)).toEqual([0, 1.25, 2, 3.25]);
    const max = project({ swing: 75, channels: [channel([note(15)])] });
    const e = eventsForWindow(max, 15, opts)[0];
    expect(e.tStep).toBeCloseTo(15.375);
    expect(e.tStep).toBeLessThan(16);
  });

  it('never swings performance notes or the click', () => {
    const s = project({ swing: 75, pads: [pad()], perfNotes: [{ id: 'a', lane: 0, start: 1, len: 1, vel: 100 }] });
    const events = all(s, 8, { includePerformance: true, includeClick: true });
    expect(events.find((e) => e.kind === 'pad')!.tStep).toBe(1);
    expect(events.filter((e) => e.kind === 'click').map((e) => e.tStep)).toEqual([0, 4]);
  });

  it('cuts a drum note at the next note on the same channel, across the bar line', () => {
    const s = project({ swing: 50, channels: [channel([note(2), note(9)])] });
    const [a, b] = all(s, 16) as Extract<TimedEvent, { kind: 'drum' }>[];
    expect(a.cutStep).toBe(9.25); // swung start of step 9
    expect(b.cutStep).toBe(18); // step 2 of the next bar
    expect(a.endStep).toBeNull(); // one-shot
  });

  it('ends a Hold note at its drawn length, limited to the next note', () => {
    const s = project({ channels: [channel([note(0, 1), note(4, 8), note(8, 2)], { play: 'hold' })] });
    const ev = all(s, 16) as Extract<TimedEvent, { kind: 'drum' }>[];
    expect(ev.map((e) => e.endStep)).toEqual([1, 8, 10]);
  });

  it('repeats drums every bar and the performance every loop', () => {
    const s = beat();
    const first = all(s, 64);
    const second = Array.from({ length: 64 }, (_, w) => eventsForWindow(s, w + 64, opts)).flat();
    expect(second.length).toBe(first.length);
    second.forEach((e, i) => expect(e.tStep).toBeCloseTo(first[i].tStep + 64));
    const bar2 = eventsForWindow(s, 16, opts).filter((e) => e.kind === 'drum');
    expect(bar2.length).toBe(eventsForWindow(s, 0, opts).filter((e) => e.kind === 'drum').length);
  });

  it('limits pad notes to the loop and cuts them at the next pad note when overlap is off', () => {
    const s = beat();
    const pads = all(s, 64).filter((e) => e.kind === 'pad') as Extract<TimedEvent, { kind: 'pad' }>[];
    expect(pads.map((e) => e.tStep)).toEqual([0, 7.5, 33.25, 62]);
    expect(pads.map((e) => e.cutStep)).toEqual([7.5, 33.25, 62, 64]);
    expect(pads.map((e) => e.endStep)).toEqual([null, 10.5, null, 64]); // last note stops at the loop end
    const overlap = all(beat({ padOverlap: true }), 64).filter((e) => e.kind === 'pad') as typeof pads;
    expect(overlap.every((e) => e.cutStep === null)).toBe(true);
  });

  it('produces nothing for muted channels, empty pads, or notes past the loop end', () => {
    const s = project({
      channels: [channel([note(0)], { mute: true })],
      pads: [null, pad({ ready: false })],
      perfNotes: [
        { id: 'a', lane: 0, start: 0, len: 1, vel: 100 },
        { id: 'b', lane: 1, start: 1, len: 1, vel: 100 },
        { id: 'c', lane: 0, start: 64, len: 1, vel: 100 },
      ],
    });
    expect(all(s, 64)).toEqual([]);
  });

  it('orders events by time, then drum / pad / click, then channel', () => {
    const s = project({
      pads: [pad()],
      channels: [channel([note(0)]), channel([note(0)])],
      perfNotes: [{ id: 'a', lane: 0, start: 0, len: 1, vel: 100 }],
    });
    const ev = eventsForWindow(s, 0, { includePerformance: true, includeClick: true });
    expect(ev.map((e) => (e.kind === 'drum' ? `drum${e.channel}` : e.kind))).toEqual(['drum0', 'drum1', 'pad', 'click']);
  });
});
