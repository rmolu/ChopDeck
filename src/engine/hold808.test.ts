// Hold-mode drum notes (the 808): PLAN.md §6.5.
import { describe, expect, it } from 'vitest';
import { CUT_FADE, HOLD_FADE } from './constants';
import { drumFadePlan, stepDur } from './math';
import { collectEvents } from './render/events';
import { channel, note, project } from './testing';
import { startDrumVoice } from './voices/drumVoice';

/** A stand-in audio context that only writes down what the voice asks for. */
function fakeContext() {
  const log = { starts: [] as number[], stops: [] as number[], ramps: [] as [number, number][], sets: [] as [number, number][], loop: false };
  const param = () => ({
    value: 1,
    setValueAtTime: (v: number, t: number) => log.sets.push([v, t]),
    linearRampToValueAtTime: (v: number, t: number) => log.ramps.push([v, t]),
    setTargetAtTime: () => undefined,
    cancelScheduledValues: () => undefined,
  });
  const node = () => ({ gain: param(), connect: (n: unknown) => n, disconnect: () => undefined });
  const src = {
    buffer: null as unknown,
    loop: false,
    playbackRate: { value: 1 },
    onended: null,
    connect: (n: unknown) => n,
    disconnect: () => undefined,
    addEventListener: () => undefined,
    start: (t: number) => log.starts.push(t),
    stop: (t: number) => log.stops.push(t),
  };
  const ctx = { currentTime: 0, createBufferSource: () => src, createGain: node } as unknown as BaseAudioContext;
  return { ctx, log, src };
}

const sd = stepDur(120); // 0.125 s

describe('hold808: timeline', () => {
  it('a 1-step Hold note ends exactly 1 step after it starts', () => {
    const s = project({ channels: [channel([note(4, 1)], { play: 'hold' })] });
    const [e] = collectEvents(s, 16);
    expect(e.start).toBeCloseTo(4 * sd, 12);
    expect(e.end).toBeCloseTo(5 * sd, 12);
  });

  it('a 4-step Hold note ends after 4 steps; a One-shot note has no end at all', () => {
    const hold = collectEvents(project({ channels: [channel([note(0, 4)], { play: 'hold' })] }), 16)[0];
    expect(hold.end! - hold.start).toBeCloseTo(4 * sd, 12);
    const oneshot = collectEvents(project({ channels: [channel([note(0, 4)])] }), 16)[0];
    expect(oneshot.end).toBeNull();
  });

  it('the next note on the channel cuts the previous one, and limits a Hold note that would run into it', () => {
    const s = project({ channels: [channel([note(0, 8), note(3, 1)], { play: 'hold' })] });
    const [first, second] = collectEvents(s, 16);
    expect(first.cut).toBeCloseTo(3 * sd, 12);
    expect(first.end).toBeCloseTo(3 * sd, 12);
    expect(second.end).toBeCloseTo(4 * sd, 12);
    // The last note of the bar is cut by the first note of the next bar.
    expect(second.cut).toBeCloseTo(16 * sd, 12);
  });

  it('swing moves the start of a Hold note but not its end', () => {
    const s = project({ swing: 50, channels: [channel([note(1, 2)], { play: 'hold' })] });
    const [e] = collectEvents(s, 16);
    expect(e.start).toBeCloseTo(1.25 * sd, 12);
    expect(e.end).toBeCloseTo(3 * sd, 12);
  });
});

describe('hold808: voice', () => {
  it('fade plan: Hold ends at the note end plus a 30 ms fade; a cut is a 5 ms fade; neither = whole sample', () => {
    expect(drumFadePlan(1, 1.125, null, HOLD_FADE, CUT_FADE)).toEqual({ from: 1.125, to: 1.125 + HOLD_FADE });
    expect(drumFadePlan(1, null, 1.5, HOLD_FADE, CUT_FADE)).toEqual({ from: 1.5, to: 1.5 + CUT_FADE });
    expect(drumFadePlan(1, null, null, HOLD_FADE, CUT_FADE)).toBeNull();
    // A cut right at the note end wins over the longer hold fade.
    expect(drumFadePlan(1, 1.125, 1.125, HOLD_FADE, CUT_FADE)!.to).toBeCloseTo(1.125 + CUT_FADE, 12);
  });

  it('a sample longer than the note is released at the note end', () => {
    const { ctx, log } = fakeContext();
    const long = { duration: 1.8 } as AudioBuffer;
    startDrumVoice(ctx, {} as AudioNode, long, { time: 1, rate: 1, gain: 1, endTime: 1 + sd, cutTime: null });
    expect(log.starts).toEqual([1]);
    expect(log.sets).toEqual([[1, 1 + sd]]); // full level until the note end…
    expect(log.ramps).toEqual([[0, 1 + sd + HOLD_FADE]]); // …then silent 30 ms later
    expect(log.stops).toEqual([1 + sd + HOLD_FADE]);
  });

  it('a sample shorter than the note is never looped or stretched: the rest is silence', () => {
    const { ctx, log, src } = fakeContext();
    const short = { duration: 0.05 } as AudioBuffer;
    startDrumVoice(ctx, {} as AudioNode, short, { time: 1, rate: 1, gain: 1, endTime: 1 + 8 * sd, cutTime: null });
    expect(src.loop).toBe(false);
    expect(src.playbackRate.value).toBe(1);
    expect(log.starts).toEqual([1]);
  });

  it('a One-shot note plays the whole sample, whatever length is drawn', () => {
    const { ctx, log } = fakeContext();
    startDrumVoice(ctx, {} as AudioNode, { duration: 1.8 } as AudioBuffer, { time: 1, rate: 1, gain: 1, endTime: null, cutTime: null });
    expect(log.ramps).toEqual([]);
    expect(log.stops).toEqual([]);
  });
});
