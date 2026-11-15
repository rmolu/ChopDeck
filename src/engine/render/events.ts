// PURE: the exact list of events an offline render plays, with times in seconds.
// Kept apart from the Web Audio part so it can be checked against the live clock in tests.
import { stepDur } from '../math';
import { eventsForWindow } from '../timeline';
import type { EngineSnapshot, TimedEvent } from '../types';

export interface ScheduledEvent {
  event: TimedEvent;
  start: number;
  end: number | null;
  cut: number | null;
}

export function collectEvents(
  s: EngineSnapshot,
  windows: number,
  opts: { includePerformance: boolean } = { includePerformance: true },
): ScheduledEvent[] {
  const sd = stepDur(s.bpm);
  const out: ScheduledEvent[] = [];
  for (let w = 0; w < windows; w++) {
    // Exports never include the metronome.
    for (const event of eventsForWindow(s, w, { includePerformance: opts.includePerformance, includeClick: false })) {
      out.push({
        event,
        start: event.tStep * sd,
        end: 'endStep' in event && event.endStep !== null ? event.endStep * sd : null,
        cut: 'cutStep' in event && event.cutStep !== null ? event.cutStep * sd : null,
      });
    }
  }
  return out;
}
