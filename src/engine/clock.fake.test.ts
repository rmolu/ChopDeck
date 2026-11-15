import { describe, expect, it } from 'vitest';
import { Clock } from './clock';
import { START_DELAY, TICK } from './constants';
import { stepDur } from './math';
import { beat, channel, note, project, recordingSink } from './testing';
import type { EngineSnapshot } from './types';

function rig(initial: EngineSnapshot) {
  let t = 10; // audio and wall clock move together unless a test says otherwise
  let wall = 10;
  let snapshot = initial;
  const sink = recordingSink(() => t);
  const log: string[] = [];
  const clock = new Clock({
    now: () => t,
    wallNow: () => wall,
    sink,
    getSnapshot: () => snapshot,
    onInterrupt: (r) => log.push(`interrupt:${r}`),
    onEnd: () => log.push('end'),
  });
  return {
    clock,
    sink,
    log,
    now: () => t,
    set: (s: EngineSnapshot) => (snapshot = s),
    /** Advance time by `sec` and wake the scheduler once. */
    jump(sec: number, wallSec = sec) {
      t += sec;
      wall += wallSec;
      clock.tick();
    },
    run(sec: number) {
      for (let i = 0; i < Math.round(sec / TICK); i++) this.jump(TICK);
    },
  };
}

const everyStep = project({ channels: [channel(Array.from({ length: 16 }, (_, i) => note(i)))] });

describe('clock (fake time)', () => {
  it('books every event exactly once, on the grid', () => {
    const r = rig(everyStep);
    r.clock.start();
    r.run(8); // one 4-bar loop at 120 BPM
    const ids = r.sink.played.map((p) => p.event.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(64);
    const anchor = r.clock.startTime;
    r.sink.played.forEach((p, i) => expect(p.start).toBeCloseTo(anchor + i * stepDur(120), 9));
    expect(r.clock.stats.skipped).toBe(0);
  });

  it('stop cancels every unstarted event, and nothing from the old run fires after a restart', () => {
    const r = rig(beat());
    r.clock.start();
    r.run(1);
    const stopAt = r.now();
    r.clock.stop();
    const firstRun = [...r.sink.played];
    // Everything booked for the future was cancelled at the moment of the stop.
    for (const p of firstRun.filter((p) => p.start > stopAt)) expect(p.cancelledAt).toBe(stopAt);
    expect(firstRun.some((p) => p.start > stopAt)).toBe(true);

    r.run(0.5); // stopped: ticks do nothing
    expect(r.sink.played.length).toBe(firstRun.length);

    r.clock.start();
    const restartAnchor = r.clock.startTime;
    r.run(1);
    const secondRun = r.sink.played.slice(firstRun.length);
    expect(secondRun.length).toBeGreaterThan(0);
    expect(secondRun[0].event.tStep).toBe(0);
    for (const p of secondRun) expect(p.start).toBeGreaterThanOrEqual(restartAnchor);
    // Nothing left alive from the first run.
    expect(firstRun.every((p) => p.start <= stopAt || p.cancelledAt !== null)).toBe(true);
  });

  it('a tempo change re-anchors without a jump', () => {
    const r = rig(everyStep);
    r.clock.start();
    r.run(1);
    const before = r.sink.played.length;
    const lastOld = r.sink.played[before - 1];
    r.set({ ...everyStep, bpm: 60 });
    r.run(2);
    const next = r.sink.played[before];
    // Already-booked notes kept their times; the next step arrives one OLD step after the last booked one…
    expect(next.start - lastOld.start).toBeCloseTo(stepDur(120), 9);
    // …and from there on the new tempo applies.
    expect(r.sink.played[before + 1].start - next.start).toBeCloseTo(stepDur(60), 9);
    const starts = r.sink.played.map((p) => p.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it('a late wake-up skips events instead of playing them late or bunching them', () => {
    const r = rig(everyStep);
    r.clock.start();
    r.run(1);
    const before = r.sink.played.length;
    r.jump(0.4); // the page froze for 400 ms
    const now = r.now();
    const after = r.sink.played.slice(before);
    expect(r.clock.stats.skipped).toBeGreaterThan(0);
    for (const p of after) expect(p.start).toBeGreaterThanOrEqual(now + 0.005);
    r.run(1);
    const anchor = r.clock.startTime;
    // Everything that did play is still exactly on the grid, with no two notes sharing a slot.
    const slots = r.sink.played.map((p) => (p.start - anchor) / stepDur(120));
    slots.forEach((s) => expect(Math.abs(s - Math.round(s))).toBeLessThan(1e-9));
    expect(new Set(slots.map(Math.round)).size).toBe(slots.length);
    expect(r.clock.running).toBe(true);
  });

  it('a long gap interrupts: everything booked is cancelled and playback stops', () => {
    const r = rig(everyStep);
    r.clock.start();
    r.run(0.5);
    r.jump(1.5);
    expect(r.log).toEqual(['interrupt:gap']);
    expect(r.clock.running).toBe(false);
    expect(r.clock.stats.interruptions).toBe(1);
    const count = r.sink.played.length;
    r.run(1);
    expect(r.sink.played.length).toBe(count);
  });

  it('interrupts when the audio clock and the wall clock disagree (computer slept)', () => {
    const r = rig(everyStep);
    r.clock.start();
    r.run(0.5);
    r.jump(0.025, 0.5);
    expect(r.log).toEqual(['interrupt:gap']);
  });

  it('with LOOP off it plays the loop once, then ends without cancelling ringing sounds', () => {
    const r = rig({ ...everyStep, loop: false });
    r.clock.start();
    r.run(9);
    expect(r.sink.played.length).toBe(64);
    expect(r.log).toEqual(['end']);
    expect(r.clock.running).toBe(false);
    expect(r.sink.played.every((p) => p.cancelledAt === null)).toBe(true);
  });

  it('starts step 0 a short moment after play is pressed', () => {
    const r = rig(everyStep);
    r.clock.start();
    expect(r.clock.startTime).toBeCloseTo(10 + START_DELAY, 9);
  });
});
