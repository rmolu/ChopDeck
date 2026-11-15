import { describe, expect, it } from 'vitest';
import { Clock } from './clock';
import { TICK } from './constants';
import { collectEvents } from './render/events';
import { beat, recordingSink } from './testing';
import { loopSteps } from './timeline';

describe('agreement: live clock vs offline export', () => {
  for (const bpm of [60, 93, 140, 180]) {
    it(`hands the sink identical events over 3 loops at ${bpm} BPM`, () => {
      const s = beat({ bpm });
      let t = 3;
      const sink = recordingSink(() => t);
      const clock = new Clock({ now: () => t, wallNow: () => t, sink, getSnapshot: () => s });
      clock.start();
      const anchor = clock.startTime;
      const windows = 3 * loopSteps(s);
      const seconds = (windows * 60) / bpm / 4 + 1;
      for (let i = 0; i < seconds / TICK; i++) {
        t += TICK;
        clock.tick();
      }
      const live = sink.played.filter((p) => p.event.tStep < windows && Math.floor(p.event.tStep) < windows);
      const offline = collectEvents(s, windows);
      const liveInRange = live.filter((p) => offline.some((o) => o.event.id === p.event.id));
      expect(liveInRange.length).toBe(offline.length);
      offline.forEach((o, i) => {
        const l = liveInRange[i];
        expect(l.event).toEqual(o.event); // kind, target, pitch, velocity, id
        expect(l.start - anchor).toBeCloseTo(o.start, 9);
        if (o.end === null) expect(l.end).toBeNull();
        else expect(l.end! - anchor).toBeCloseTo(o.end, 9);
        if (o.cut === null) expect(l.cut).toBeNull();
        else expect(l.cut! - anchor).toBeCloseTo(o.cut, 9);
      });
    });
  }
});
