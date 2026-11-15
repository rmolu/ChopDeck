import { describe, expect, it } from 'vitest';
import { filterFreqs, knobToHz, padReleasePlan } from '../engine/math';
import { formatHz, knobDragValue, knobFraction, knobKeyValue, KNOBS } from './knobs';

const knob = (id: string) => KNOBS.find((k) => k.id === id)!;

describe('knob maths', () => {
  it('160 px of drag is the full range, upward = more', () => {
    expect(knobDragValue(knob('vol'), 0, 160)).toBe(1);
    expect(knobDragValue(knob('vol'), 0.5, 80)).toBe(1);
    expect(knobDragValue(knob('vol'), 0.5, -40)).toBe(0.25);
    expect(knobDragValue(knob('pitch'), 0, 80)).toBe(12);
  });
  it('stops at the ends', () => {
    expect(knobDragValue(knob('lp'), 0.9, 500)).toBe(1);
    expect(knobDragValue(knob('hp'), 0.1, -500)).toBe(0);
    expect(knobKeyValue(knob('pitch'), 12, 1, false)).toBe(12);
  });
  it('pitch moves in whole semitones', () => {
    expect(knobDragValue(knob('pitch'), 0, 10)).toBe(2); // 1.5 st rounds to 2
    expect(Number.isInteger(knobDragValue(knob('pitch'), 3, 7))).toBe(true);
  });
  it('arrow keys nudge one step; Shift = ten steps', () => {
    expect(knobKeyValue(knob('pitch'), 0, 1, false)).toBe(1);
    expect(knobKeyValue(knob('pitch'), 0, -1, true)).toBe(-10);
    expect(knobKeyValue(knob('vol'), 0.8, 1, false)).toBe(0.81);
    expect(knobKeyValue(knob('vol'), 0.8, -1, true)).toBe(0.7);
  });
  it('double-click resets to the default', () => {
    expect(KNOBS.map((k) => [k.id, k.reset])).toEqual([
      ['pitch', 0],
      ['vol', 0.8],
      ['hp', 0],
      ['lp', 1],
      ['attack', 0.04],
      ['release', 0.3],
    ]);
  });
  it('shows values the way the design does', () => {
    expect(knob('pitch').format(3)).toBe('+3 st');
    expect(knob('pitch').format(-5)).toBe('-5 st');
    expect(knob('vol').format(0.8)).toBe('0.0 dB');
    expect(knob('vol').format(0)).toBe('-∞ dB');
    expect(knob('hp').format(0)).toBe('Off');
    expect(knob('lp').format(1)).toBe('Off');
    expect(knob('hp').format(0.5)).toBe('632 Hz');
    expect(formatHz(0.75)).toBe('3.6 kHz');
    expect(knob('attack').format(0.04)).toBe('20 ms');
    expect(knob('release').format(0.3)).toBe('600 ms');
    expect(knobFraction(knob('pitch'), 0)).toBe(0.5);
  });
});

describe('filter clamps', () => {
  it('maps the knob to 20 Hz – 20 kHz', () => {
    expect(knobToHz(0)).toBe(20);
    expect(knobToHz(1)).toBeCloseTo(20000);
    expect(filterFreqs(0.5, 0.75, 48000).hpHz).toBeCloseTo(632.5, 0);
  });
  it('"Off" is outside what can be heard, with the filter still in the chain', () => {
    expect(filterFreqs(0, 1, 48000)).toEqual({ hpHz: 10, lpHz: 48000 * 0.49 });
    expect(filterFreqs(0.01, 0.99, 44100)).toEqual({ hpHz: 10, lpHz: 44100 * 0.49 });
  });
  it('never goes above 45 % of the sample rate', () => {
    expect(filterFreqs(0, 0.98, 22050).lpHz).toBeCloseTo(22050 * 0.45);
    expect(filterFreqs(0, 0.98, 48000).lpHz).toBeLessThanOrEqual(20000);
  });
  it('the high-pass is limited to the low-pass', () => {
    const f = filterFreqs(0.9, 0.3, 48000);
    expect(f.hpHz).toBe(f.lpHz);
    expect(f.lpHz).toBeCloseTo(knobToHz(0.3));
  });
});

describe('playback mode rules', () => {
  const plan = (mode: 'oneshot' | 'gate' | 'loop', end: number | null, cut: number | null) => padReleasePlan(mode, end, cut, 0.6, 0.005);
  it('one-shot ignores key-up and note length', () => {
    expect(plan('oneshot', 2, null)).toBeNull();
  });
  it('gate and loop fade out with the release time when the note ends', () => {
    expect(plan('gate', 2, null)).toEqual({ at: 2, fade: 0.6 });
    expect(plan('loop', 2, null)).toEqual({ at: 2, fade: 0.6 });
    expect(plan('loop', null, null)).toBeNull(); // still held: keeps looping
  });
  it('another pad cuts with a 5 ms fade, whichever comes first', () => {
    expect(plan('oneshot', null, 1)).toEqual({ at: 1, fade: 0.005 });
    expect(plan('gate', 2, 1)).toEqual({ at: 1, fade: 0.005 });
    expect(plan('gate', 1, 2)).toEqual({ at: 1, fade: 0.6 });
  });
});
