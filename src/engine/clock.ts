// Lookahead scheduler (PLAN.md §6.4). Takes an injected now() and VoiceSink so it can be
// tested with a fake clock. A timer only *wakes* tick(); every sound time is an audio-clock time.
import { GAP_THRESHOLD, DRIFT_THRESHOLD, LATE_MARGIN, LOOKAHEAD, START_DELAY, TICK } from './constants';
import { stepDur } from './math';
import { eventsForWindow, loopSteps } from './timeline';
import type { EngineSnapshot, TimedEvent, VoiceHandle, VoiceSink } from './types';

export interface ClockDeps {
  /** Audio clock, seconds (AudioContext.currentTime). */
  now(): number;
  /** Wall clock, seconds. Only used to notice that the browser paused us. */
  wallNow(): number;
  sink: VoiceSink;
  getSnapshot(): EngineSnapshot;
  onInterrupt?(reason: string): void;
  /** LOOP off and the end was reached. */
  onEnd?(): void;
}

interface Anchor {
  step: number;
  time: number;
  stepDur: number;
}

export class Clock {
  running = false;
  /** Audio time of step 0 of the current run. */
  startTime = 0;
  stats = { maxTickLatenessMs: 0, skipped: 0, interruptions: 0 };
  /** Test hook: called for every event that is actually booked. */
  onBooked: ((event: TimedEvent, startTime: number) => void) | null = null;

  private anchors: Anchor[] = [];
  private nextWindow = 0;
  private bpm = 0;
  private registry: VoiceHandle[] = [];
  private lastWall = 0;
  private lastAudio = 0;

  constructor(private deps: ClockDeps) {}

  start(): void {
    if (this.running) this.stop();
    const now = this.deps.now();
    this.bpm = this.deps.getSnapshot().bpm;
    this.startTime = now + START_DELAY;
    this.anchors = [{ step: 0, time: this.startTime, stepDur: stepDur(this.bpm) }];
    this.nextWindow = 0;
    this.lastWall = this.deps.wallNow();
    this.lastAudio = now;
    this.running = true;
    this.tick();
  }

  /** Booked-but-not-started voices vanish silently; sounding ones fade (the sink decides which). */
  stop(): void {
    this.running = false;
    for (const h of this.registry) if (!h.done) this.deps.sink.cancel(h);
    this.registry = [];
    this.anchors = [];
    this.nextWindow = 0;
  }

  /** Current position in steps (fractional), counted from the start of this run. */
  positionStep(): number {
    if (!this.running || this.anchors.length === 0) return 0;
    const now = this.deps.now();
    let a = this.anchors[0];
    for (const cand of this.anchors) if (cand.time <= now) a = cand;
    return Math.max(0, a.step + (now - a.time) / a.stepDur);
  }

  private timeOf(step: number): number {
    const a = this.anchors[this.anchors.length - 1];
    return a.time + (step - a.step) * a.stepDur;
  }

  tick(): void {
    if (!this.running) return;
    const now = this.deps.now();
    const wall = this.deps.wallNow();
    const wallGap = wall - this.lastWall;
    const audioGap = now - this.lastAudio;
    this.lastWall = wall;
    this.lastAudio = now;

    // Long gap, or the audio clock and the wall clock disagree: the browser paused audio.
    if (wallGap > GAP_THRESHOLD || Math.abs(wallGap - audioGap) > DRIFT_THRESHOLD) {
      this.stats.interruptions++;
      this.stop();
      this.deps.onInterrupt?.('gap');
      return;
    }
    this.stats.maxTickLatenessMs = Math.max(this.stats.maxTickLatenessMs, (wallGap - TICK) * 1000);

    this.registry = this.registry.filter((h) => !h.done);
    while (this.anchors.length > 1 && this.anchors[1].time <= now) this.anchors.shift();

    const s = this.deps.getSnapshot();

    // Tempo change: booked notes keep their times; the new tempo starts at the first unbooked window.
    if (s.bpm !== this.bpm) {
      this.anchors.push({ step: this.nextWindow, time: this.timeOf(this.nextWindow), stepDur: stepDur(s.bpm) });
      this.bpm = s.bpm;
    }

    const total = loopSteps(s);
    while (this.timeOf(this.nextWindow) < now + LOOKAHEAD) {
      if (!s.loop && this.nextWindow >= total) {
        // Natural end: nothing new is booked; sounding voices finish by themselves.
        if (now >= this.timeOf(total)) {
          this.running = false;
          this.registry = [];
          this.anchors = [];
          this.nextWindow = 0;
          this.deps.onEnd?.();
        }
        return;
      }
      const events = eventsForWindow(s, this.nextWindow, { includePerformance: true, includeClick: s.metronome });
      for (const e of events) {
        const t = this.timeOf(e.tStep);
        if (t < now + LATE_MARGIN) {
          // Woke too late for this one: drop it. Never play late, never bunch.
          this.stats.skipped++;
          continue;
        }
        const end = 'endStep' in e && e.endStep !== null ? this.timeOf(e.endStep) : null;
        const cut = 'cutStep' in e && e.cutStep !== null ? this.timeOf(e.cutStep) : null;
        this.registry.push(this.deps.sink.play(e, t, end, cut));
        this.onBooked?.(e, t);
      }
      this.nextWindow++;
    }
  }
}
