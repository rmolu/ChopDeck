// Lookahead scheduler (PLAN.md §6.4). Takes an injected now() and VoiceSink so it can be
// tested with a fake clock. A timer only *wakes* tick(); every sound time is an audio-clock time.
import { GAP_THRESHOLD, DRIFT_THRESHOLD, LATE_MARGIN, LOOKAHEAD, START_DELAY, STEPS_PER_BAR, TICK } from './constants';
import { stepDur } from './math';
import { eventsForWindow, loopSteps } from './timeline';
import type { EngineSnapshot, TimedEvent, VoiceHandle, VoiceSink } from './types';

export interface ClockDeps {
  /** Audio clock, seconds (AudioContext.currentTime). */
  now(): number;
  /** Wall clock, seconds. Only used to notice that the browser paused us. */
  wallNow(): number;
  sink: VoiceSink;
  /**
   * `afterTake` is true for windows that will sound after the take being recorded has ended:
   * the answer must then already include the take's notes, so the loop plays them first time round.
   */
  getSnapshot(afterTake?: boolean): EngineSnapshot;
  onInterrupt?(reason: string): void;
  /** The audio clock reached the first step of the take / the end of the take. */
  onTakeStart?(): void;
  onTakeEnd?(): void;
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
  /** Absolute step that counts as step 0 of the loop. A take resets it ("the step counter is reset to 0"). */
  private origin = 0;
  /** The origin in force before `originFrom` (absolute step), so the position stays right until the audio gets there. */
  private prevOrigin = 0;
  private originFrom = 0;
  /** A take that is counting in or being recorded: absolute steps of its first step and its end. */
  private take: { start: number; end: number; started: boolean } | null = null;

  constructor(private deps: ClockDeps) {}

  /** `countIn`: start with one count-in bar, then a take (PLAN.md §6.7). */
  /** `fromStep`: begin at that step of the loop instead of the top (whole steps). */
  start(opts: { countIn?: boolean; fromStep?: number } = {}): void {
    if (this.running) this.stop();
    const now = this.deps.now();
    this.bpm = this.deps.getSnapshot().bpm;
    this.startTime = now + START_DELAY;
    const from = opts.countIn ? 0 : Math.max(0, Math.floor(opts.fromStep ?? 0));
    this.anchors = [{ step: from, time: this.startTime, stepDur: stepDur(this.bpm) }];
    this.nextWindow = from;
    this.origin = this.prevOrigin = this.originFrom = 0;
    this.take = opts.countIn ? { start: STEPS_PER_BAR, end: STEPS_PER_BAR + loopSteps(this.deps.getSnapshot()), started: false } : null;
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
    this.take = null;
  }

  /** While playing: start a take at the next bar line that is not booked yet. */
  armTake(): void {
    if (!this.running || this.take) return;
    const start = Math.ceil(this.nextWindow / STEPS_PER_BAR) * STEPS_PER_BAR;
    this.take = { start, end: start + loopSteps(this.deps.getSnapshot()), started: false };
  }

  /** Forget the take (ended early, cancelled or discarded). Playback carries on. */
  clearTake(): void {
    this.take = null;
  }

  /** The take being counted in or recorded: audio time of its first step, and whether it has begun. */
  takeInfo(): { startTime: number; started: boolean; stepDur: number; beatsLeft: number } | null {
    if (!this.take || this.anchors.length === 0) return null;
    const a = this.anchors[this.anchors.length - 1];
    return {
      startTime: this.timeOf(this.take.start),
      started: this.take.started,
      stepDur: a.stepDur,
      beatsLeft: Math.max(1, Math.ceil((this.take.start - this.absoluteStep()) / 4)),
    };
  }

  private absoluteStep(): number {
    if (!this.running || this.anchors.length === 0) return 0;
    const now = this.deps.now();
    let a = this.anchors[0];
    for (const cand of this.anchors) if (cand.time <= now) a = cand;
    return Math.max(0, a.step + (now - a.time) / a.stepDur);
  }

  /** Current position in steps (fractional), counted from the start of this run. */
  positionStep(): number {
    const abs = this.absoluteStep();
    return Math.max(0, abs - (abs >= this.originFrom ? this.origin : this.prevOrigin));
  }

  /** Audio time of an absolute step. */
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

    let s = this.deps.getSnapshot();

    // Tempo change: booked notes keep their times; the new tempo starts at the first unbooked window.
    if (s.bpm !== this.bpm) {
      this.anchors.push({ step: this.nextWindow, time: this.timeOf(this.nextWindow), stepDur: stepDur(s.bpm) });
      this.bpm = s.bpm;
    }

    // Take boundaries, noticed on the audio clock.
    if (this.take && !this.take.started && now >= this.timeOf(this.take.start)) {
      this.take.started = true;
      this.deps.onTakeStart?.();
    }
    if (this.take && now >= this.timeOf(this.take.end)) {
      this.take = null;
      this.deps.onTakeEnd?.();
      if (!this.running) return;
      s = this.deps.getSnapshot(); // the take's notes are in the project now
    }

    const total = loopSteps(s);
    while (this.timeOf(this.nextWindow) < now + LOOKAHEAD) {
      const w = this.nextWindow;
      const take = this.take;
      if (take && w === take.start && this.originFrom !== w) {
        this.prevOrigin = this.origin;
        this.origin = this.originFrom = w;
      }
      // Count-in: drums play, the click is forced on, the existing performance is silent.
      const counting = take !== null && w < take.start;
      const logical = w - this.origin;
      if (!s.loop && !counting && logical >= total) {
        // Natural end: nothing new is booked; sounding voices finish by themselves.
        if (now >= this.timeOf(this.origin + total)) {
          this.running = false;
          this.registry = [];
          this.anchors = [];
          this.nextWindow = 0;
          this.take = null;
          this.deps.onEnd?.();
        }
        return;
      }
      const source = take !== null && w >= take.end ? this.deps.getSnapshot(true) : s;
      const events = eventsForWindow(source, logical, { includePerformance: !counting, includeClick: counting || s.metronome });
      for (const e of events) {
        const t = this.timeOf(e.tStep + this.origin);
        if (t < now + LATE_MARGIN) {
          // Woke too late for this one: drop it. Never play late, never bunch.
          this.stats.skipped++;
          continue;
        }
        const end = 'endStep' in e && e.endStep !== null ? this.timeOf(e.endStep + this.origin) : null;
        const cut = 'cutStep' in e && e.cutStep !== null ? this.timeOf(e.cutStep + this.origin) : null;
        this.registry.push(this.deps.sink.play(e, t, end, cut));
        this.onBooked?.(e, t);
      }
      this.nextWindow++;
    }
  }
}
