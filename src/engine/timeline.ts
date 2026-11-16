// PURE: project snapshot -> timed events (PLAN.md §6.3). No Web Audio.
// The live clock and the offline exporter both read this, so they cannot disagree.
import { STEPS_PER_BAR } from './constants';
import { mod, swingOffset } from './math';
import type { EngineSnapshot, Note, PerfNote, TimedEvent } from './types';

export const loopSteps = (s: EngineSnapshot): number => s.perfBars * STEPS_PER_BAR;

const KIND_ORDER = { drum: 0, pad: 1, click: 2 } as const;

export const patternSteps = (s: EngineSnapshot): number => s.patternSteps ?? STEPS_PER_BAR;

/** Swung start (in steps from the pattern start) of the next note on the same channel, looking across the repeat. */
function nextDrumStart(notes: Note[], current: Note, swing: number, len: number): number {
  let later: number | null = null;
  let first = current.step;
  for (const n of notes) {
    if (n.step >= len) continue;
    if (n.step > current.step && (later === null || n.step < later)) later = n.step;
    if (n.step < first) first = n.step;
  }
  if (later !== null) return later + swingOffset(later, swing);
  return len + first + swingOffset(first, swing);
}

const byStartLaneId = (a: PerfNote, b: PerfNote): number =>
  a.start - b.start || a.lane - b.lane || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Events whose (unswung) position falls inside [windowStep, windowStep + 1).
 * windowStep is an absolute integer step counted from the loop origin.
 */
export function eventsForWindow(
  s: EngineSnapshot,
  windowStep: number,
  opts: { includePerformance: boolean; includeClick: boolean },
): TimedEvent[] {
  const out: TimedEvent[] = [];

  // Drums and instruments: the pattern (2 or 4 bars), repeating.
  const patLen = patternSteps(s);
  const drumPos = mod(windowStep, patLen);
  const barBase = windowStep - drumPos;
  s.channels.forEach((ch, ci) => {
    if (ch.mute) return;
    for (const n of ch.notes) {
      if (Math.floor(n.step) !== drumPos || n.step >= patLen) continue;
      // Instruments play chords: every note lasts its drawn length and nothing cuts it.
      const cutStep = ch.instrument ? null : barBase + nextDrumStart(ch.notes, n, s.swing, patLen);
      const endStep = ch.instrument ? barBase + Math.min(n.step + n.len, patLen) : ch.play === 'hold' ? Math.min(barBase + n.step + n.len, cutStep!) : null;
      out.push({
        kind: 'drum',
        id: `d${ci}:${n.id}@${windowStep}`,
        // Swing is a drum feel: instrument notes stay exactly where they are drawn.
        tStep: barBase + n.step + (ch.instrument ? 0 : swingOffset(n.step, s.swing)),
        channel: ci,
        noteId: n.id,
        pitch: n.pitch,
        vel: n.vel,
        endStep,
        cutStep,
      });
    }
  });

  // Performance: perfBars long, repeating. Never swung.
  if (opts.includePerformance && s.perfNotes.length > 0) {
    const total = loopSteps(s);
    const pos = mod(windowStep, total);
    const loopBase = windowStep - pos;
    const valid = s.perfNotes
      .filter((n) => n.start >= 0 && n.start < total && s.pads[n.lane]?.ready)
      .sort(byStartLaneId);
    valid.forEach((n, i) => {
      if (n.start < pos || n.start >= pos + 1) return;
      const pad = s.pads[n.lane]!;
      let cutStep: number | null = null;
      if (!s.padOverlap) {
        const next = valid[i + 1];
        cutStep = next ? loopBase + next.start : loopBase + total + valid[0].start;
      }
      out.push({
        kind: 'pad',
        id: `p${n.lane}:${n.id}@${loopBase}`,
        tStep: loopBase + n.start,
        pad: n.lane,
        vel: n.vel,
        endStep: pad.mode === 'oneshot' ? null : loopBase + Math.min(n.start + n.len, total),
        cutStep,
      });
    });
  }

  // Click on every beat; never part of an export (callers pass includeClick: false).
  if (opts.includeClick && mod(windowStep, 4) === 0) {
    out.push({ kind: 'click', id: `c@${windowStep}`, tStep: windowStep, accent: mod(windowStep, STEPS_PER_BAR) === 0 });
  }

  const index = (e: TimedEvent): number => (e.kind === 'drum' ? e.channel : e.kind === 'pad' ? e.pad : 0);
  return out.sort(
    (a, b) =>
      a.tStep - b.tStep ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      index(a) - index(b) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
