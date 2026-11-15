// Self-tests T1–T7 (PLAN.md §11 B): real audio, measured in the real browser.
import * as engine from '../index';
import { STEPS_PER_BAR } from '../constants';
import { stepDur, swingOffset } from '../math';
import { renderSnapshot } from '../render';
import type { EngineSnapshot, Note, SnapshotChannel } from '../types';
import { findEnergyOnsets, findOnsets, loudnessCurve, matchTimes, mixToMono, peak } from './analysis';
import { createTap, type Capture } from './tap';

export interface TestResult {
  id: string;
  name: string;
  pass: boolean;
  detail: string;
}

/** Recorder position-counter offsets seen during the last run (for the stats line). */
export const counterOffsets: number[] = [];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const ms = (sec: number): string => `${(sec * 1000).toFixed(3)} ms`;

const note = (step: number, len = 1, pitch = 60, vel = 127): Note => ({ id: `n${step}`, step, len, pitch, vel });
const channel = (bufferId: string, notes: Note[], play: 'oneshot' | 'hold' = 'oneshot'): SnapshotChannel => ({
  bufferId,
  vol: 0.8,
  mute: false,
  root: 60,
  play,
  notes,
});
const base = (bpm: number, channels: SnapshotChannel[]): EngineSnapshot => ({
  bpm,
  swing: 0,
  loop: false,
  metronome: false,
  padOverlap: false,
  variation: 'A',
  perfBars: 4,
  quantize: 1,
  pads: [],
  channels,
  perfNotes: [],
});

/** A sharp tick on all 16 steps: 4 bars at 120 BPM = 64 ticks in 8 seconds. */
const tickProject = (swing: number): EngineSnapshot => ({
  ...base(120, [channel('test.tick@1', Array.from({ length: 16 }, (_, i) => note(i)))]),
  swing,
});

/** A small real beat using all four generated sounds. */
export const beatProject = (): EngineSnapshot =>
  base(140, [
    channel('trap.kick@1', [note(0), note(6), note(10)]),
    channel('trap.snare@1', [note(4), note(12)]),
    channel('trap.hat@1', [0, 2, 4, 6, 8, 10, 12, 14, 15].map((s) => note(s, 1, 60, s % 4 === 0 ? 110 : 80))),
    channel('trap.808@1', [note(0, 3), note(6, 2), note(10, 4, 58)], 'hold'),
  ]);

/**
 * The beat a brand-new project starts with, handed in by the page (the engine never reads the
 * project itself). T3 and T4 use it, so they test the same path the real app plays through.
 */
let realProject: EngineSnapshot | null = null;
const testBeat = (): EngineSnapshot => (realProject ? { ...realProject, loop: false, metronome: false } : beatProject());

async function prepare(): Promise<void> {
  await engine.init();
  await engine.resume();
  await engine.ensureSounds(['test.tick@1', 'trap.kick@1', 'trap.snare@1', 'trap.hat@1', 'trap.808@1']);
  if (realProject) await engine.ensureSounds(realProject.channels.map((c) => c.bufferId));
  engine.panic();
}

interface LiveRun {
  capture: Capture;
  booked: number[];
  anchor: number;
  skipped: number;
}

/** Play a project once through (LOOP off) while recording the real output. */
async function liveRun(project: EngineSnapshot, tailMs: number, during?: () => () => void): Promise<LiveRun> {
  const d = engine.diagAccess();
  const tap = await createTap(d.ctx, d.input);
  engine.sync(project);
  tap.start();
  await sleep(150);
  const booked: number[] = [];
  const skippedBefore = d.clock.stats.skipped;
  d.clock.onBooked = (_e, t) => booked.push(t);
  engine.loopStart();
  const anchor = d.clock.startTime;
  const cleanup = during?.();
  const deadline = performance.now() + 20000;
  while (d.clock.running && performance.now() < deadline) await sleep(50);
  cleanup?.();
  d.clock.onBooked = null;
  await sleep(tailMs);
  const capture = await tap.stop();
  counterOffsets.push(capture.counterOffset);
  engine.panic();
  return { capture, booked, anchor, skipped: d.clock.stats.skipped - skippedBefore };
}

const tickOnsetTimes = (c: Capture): number[] =>
  findOnsets(c.samples, 0.2, Math.round(0.02 * c.sampleRate)).map((i) => (c.startFrame + i) / c.sampleRate);

// ---------- T1 ----------
async function t1(): Promise<TestResult> {
  const d = engine.diagAccess();
  const details: string[] = [];
  let pass = true;
  for (const swing of [0, 50]) {
    const project = tickProject(swing);
    const sr = 48000;
    const buffer = await renderSnapshot(project, d.getBuffer, { loops: 1, tailSec: 0.1, sampleRate: sr, limiter: false });
    const onsets = findOnsets(buffer.getChannelData(0), 0.2, Math.round(0.02 * sr));
    const sd = stepDur(project.bpm);
    const expected: number[] = [];
    for (let w = 0; w < 64; w++) expected.push((w + swingOffset(w % STEPS_PER_BAR, swing)) * sd * sr);
    let worst = 0;
    expected.forEach((e, i) => (worst = Math.max(worst, Math.abs((onsets[i] ?? Infinity) - e))));
    const ok = onsets.length === 64 && worst <= 2;
    pass &&= ok;
    details.push(`swing ${swing}%: ${onsets.length}/64 hits, worst error ${worst.toFixed(2)} samples`);
  }
  return { id: 'T1', name: 'Export timing', pass, detail: `${details.join(' · ')} (allowed ±2)` };
}

// ---------- T2 / T6 / T7 ----------
async function t2(): Promise<TestResult> {
  const run = await liveRun(tickProject(0), 200);
  const onsets = tickOnsetTimes(run.capture);
  const m = matchTimes(run.booked, onsets, 0.001);
  const pass = run.booked.length === 64 && m.missing === 0 && m.extra === 0;
  const offset = onsets.length && run.booked.length ? ` · first hit ${ms(onsets[0] - run.booked[0])} from its booked time` : '';
  return {
    id: 'T2',
    name: 'Live timing',
    pass,
    detail: `${run.booked.length}/64 booked, ${onsets.length} heard, ${m.missing} missing, ${m.extra} unexpected, worst error ${ms(m.maxError)} (allowed ±1 ms)${pass ? '' : offset}`,
  };
}

const busy = (millis: number): void => {
  const end = performance.now() + millis;
  while (performance.now() < end) {
    /* deliberately freeze the page */
  }
};

async function t6(): Promise<TestResult> {
  const run = await liveRun(tickProject(0), 200, () => {
    const timer = setInterval(() => busy(60), 120);
    return () => clearInterval(timer);
  });
  const m = matchTimes(run.booked, tickOnsetTimes(run.capture), 0.001);
  const pass = run.booked.length === 64 && run.skipped === 0 && m.missing === 0 && m.extra === 0;
  return {
    id: 'T6',
    name: 'Busy screen',
    pass,
    detail: `page frozen in 60 ms bursts: ${run.booked.length}/64 played, ${run.skipped} skipped, ${m.missing} missing, worst error ${ms(m.maxError)}`,
  };
}

async function t7(): Promise<TestResult> {
  const run = await liveRun(tickProject(0), 200, () => {
    const timer = setTimeout(() => busy(400), 2000);
    return () => clearTimeout(timer);
  });
  const sd = stepDur(120);
  const m = matchTimes(run.booked, tickOnsetTimes(run.capture), 0.001);
  const steps = run.booked.map((t) => (t - run.anchor) / sd);
  const onGrid = steps.every((s) => Math.abs(s - Math.round(s)) < 1e-6);
  const lastBar = new Set(steps.map((s) => Math.round(s)).filter((s) => s >= 48));
  const pass = run.skipped > 0 && m.missing === 0 && m.extra === 0 && onGrid && lastBar.size === 16;
  return {
    id: 'T7',
    name: 'Recovery',
    pass,
    detail: `page frozen 400 ms: ${run.skipped} notes skipped, ${m.missing} booked but not heard, ${m.extra} bunched or stray, later notes on the grid: ${onGrid && lastBar.size === 16 ? 'yes' : 'NO'}, worst error ${ms(m.maxError)}`,
  };
}

// ---------- T3 ----------
async function t3(): Promise<TestResult> {
  const d = engine.diagAccess();
  const project = testBeat();
  const tail = 1.5;
  const run = await liveRun(project, tail * 1000 + 200);
  const sr = run.capture.sampleRate;
  const offline = mixToMono(
    await renderSnapshot(project, d.getBuffer, { loops: 1, tailSec: tail, sampleRate: sr, limiter: false }),
  );
  const from = Math.round(run.anchor * sr) - run.capture.startFrame;
  const live = run.capture.samples.subarray(from, from + offline.length);
  if (from < 0 || live.length < offline.length) {
    return { id: 'T3', name: 'Live vs export', pass: false, detail: 'capture too short' };
  }
  const a = findEnergyOnsets(live, sr).map((i) => i / sr);
  const b = findEnergyOnsets(offline, sr).map((i) => i / sr);
  const m = matchTimes(b, a, 0.001);
  const win = Math.round(0.05 * sr);
  const la = loudnessCurve(live, win, Math.round(0.013 * sr));
  const lb = loudnessCurve(offline, win, Math.round(0.013 * sr));
  let worstDb = 0;
  lb.forEach((db, i) => {
    if (Math.max(db, la[i]) > -40) worstDb = Math.max(worstDb, Math.abs(db - la[i]));
  });
  const pass = b.length > 8 && m.missing === 0 && m.extra === 0 && worstDb <= 1;
  return {
    id: 'T3',
    name: 'Live vs export',
    pass,
    detail: `${b.length} hits in export, ${a.length} live, ${m.missing + m.extra} disagree, worst timing ${ms(m.maxError)} (±1 ms), worst loudness difference ${worstDb.toFixed(2)} dB (1 dB)`,
  };
}

// ---------- T4 ----------
async function t4(): Promise<TestResult> {
  const d = engine.diagAccess();
  const tap = await createTap(d.ctx, d.input);
  engine.sync({ ...testBeat(), loop: true });
  tap.start();
  await sleep(150);
  const stops: number[] = [];
  const starts: number[] = [];
  let slowestOk = true;
  for (let i = 0; i < 20; i++) {
    engine.loopStart();
    starts.push(d.clock.startTime);
    await sleep(180);
    stops.push(d.ctx.currentTime);
    engine.loopStop();
    await sleep(50);
    if (d.sink.activeCount() !== 0) slowestOk = false;
    await sleep(40);
  }
  await sleep(100);
  const c = await tap.stop();
  counterOffsets.push(c.counterOffset);
  const sr = c.sampleRate;
  const end = (c.startFrame + c.samples.length) / sr;
  let worst = 0;
  stops.forEach((stop, i) => {
    const until = i + 1 < starts.length ? starts[i + 1] : end;
    worst = Math.max(worst, peak(c.samples, Math.round((stop + 0.03) * sr) - c.startFrame, Math.round(until * sr) - c.startFrame));
  });
  const pass = slowestOk && worst < 1e-3;
  return {
    id: 'T4',
    name: 'Stop / restart',
    pass,
    detail: `20 fast start/stops: voices back to 0 within 50 ms: ${slowestOk ? 'yes' : 'NO'}, loudest sound after a stop: ${worst.toExponential(1)} (must be under 1e-3)`,
  };
}

// ---------- T5 ----------
async function t5(): Promise<TestResult> {
  const d = engine.diagAccess();
  const project = base(120, [channel('trap.808@1', [note(0, 1)], 'hold')]);
  const sr = 48000;
  const buffer = await renderSnapshot(project, d.getBuffer, { loops: 1, tailSec: 0, sampleRate: sr, limiter: false });
  const data = buffer.getChannelData(0);
  const sd = stepDur(120);
  const limit = Math.round((sd + 0.032) * sr);
  const during = peak(data, 0, Math.round(sd * sr));
  // Look only at the first bar; the note repeats every bar.
  const after = peak(data, limit, Math.round(sd * 16 * sr));
  const pass = during > 0.2 && after < 1e-4;
  return {
    id: 'T5',
    name: 'One-step 808',
    pass,
    detail: `level during the step ${during.toFixed(2)}, level after one step + 32 ms: ${after.toExponential(1)} (must be silent)`,
  };
}

export const TESTS: { id: string; name: string; run: () => Promise<TestResult> }[] = [
  { id: 'T1', name: 'Export timing', run: t1 },
  { id: 'T2', name: 'Live timing', run: t2 },
  { id: 'T3', name: 'Live vs export', run: t3 },
  { id: 'T4', name: 'Stop / restart', run: t4 },
  { id: 'T5', name: 'One-step 808', run: t5 },
  { id: 'T6', name: 'Busy screen', run: t6 },
  { id: 'T7', name: 'Recovery', run: t7 },
];

export async function runAll(onResult: (r: TestResult) => void, onStart?: (id: string) => void, project?: EngineSnapshot): Promise<void> {
  realProject = project ?? null;
  await prepare();
  counterOffsets.length = 0;
  const saved = engine.diagAccess().getSnapshot();
  for (const t of TESTS) {
    onStart?.(t.id);
    try {
      onResult(await t.run());
    } catch (err) {
      onResult({ id: t.id, name: t.name, pass: false, detail: `error: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  engine.panic();
  engine.sync(saved);
}
