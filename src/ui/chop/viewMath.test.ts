import { describe, expect, it } from 'vitest';
import { computePeaks } from '../../workers/peaks';
import { barHeights, formatClock, rulerTicks, timeAtX, viewFor } from './viewMath';

describe('waveform peaks', () => {
  it('finds the loudest value in each slice and scales to the loudest moment', () => {
    const sr = 1000;
    const samples = new Float32Array(sr * 2); // 2 seconds
    samples[5] = 0.25; // slice 0
    samples[150] = -0.5; // slice 15 (10 slices per 100 samples at 100/sec)
    const p = computePeaks(samples, sr, 100);
    expect(p.values.length).toBe(200);
    expect(p.max).toBe(0.5);
    expect(p.values[0]).toBeCloseTo(0.5);
    expect(p.values[15]).toBe(1);
    expect(p.values[16]).toBe(0);
  });
  it('copes with silence and very short audio', () => {
    expect(Array.from(computePeaks(new Float32Array(10), 1000, 100).values)).toEqual([0]);
    expect(computePeaks(new Float32Array(0), 1000).values.length).toBe(1);
  });
});

describe('waveform view', () => {
  it('pages so the playhead is always inside the window', () => {
    expect(viewFor(0, 24, 200)).toEqual({ win: 24, start: 0 });
    expect(viewFor(23.9, 24, 200)).toEqual({ win: 24, start: 0 });
    expect(viewFor(24, 24, 200)).toEqual({ win: 24, start: 24 });
    expect(viewFor(100, 12, 200)).toEqual({ win: 12, start: 96 });
  });
  it('never shows past the end of the song', () => {
    expect(viewFor(199, 24, 200)).toEqual({ win: 24, start: 176 });
    expect(viewFor(200, 48, 200)).toEqual({ win: 48, start: 152 });
  });
  it('shows a short song whole', () => {
    expect(viewFor(3, 24, 10)).toEqual({ win: 10, start: 0 });
    expect(viewFor(0, 24, 0)).toEqual({ win: 0, start: 0 });
  });
  it('turns a pointer position into a song time, limited to the song', () => {
    expect(timeAtX(500, 1000, 24, 24, 200)).toBe(36);
    expect(timeAtX(-50, 1000, 0, 24, 200)).toBe(0);
    expect(timeAtX(2000, 1000, 176, 24, 200)).toBe(200);
    expect(timeAtX(10, 0, 0, 24, 200)).toBe(0);
  });
  it('makes one bar per slot, taking the loudest peak it covers', () => {
    const peaks = new Float32Array(100); // 100 peaks at 10/sec = 10 s
    peaks[0] = 0.2;
    peaks[4] = 0.9;
    peaks[55] = 0.6;
    const bars = barHeights(peaks, 10, 0, 10, 10); // 10 bars, 1 s each
    expect(bars[0]).toBeCloseTo(0.9);
    expect(bars[5]).toBeCloseTo(0.6);
    expect(bars[9]).toBe(0);
    // A zoomed window that starts mid-song only looks at its own part.
    expect(barHeights(peaks, 10, 5, 5, 5)[0]).toBeCloseTo(0.6);
    // Past the end of the data: silence, not an error.
    expect(Array.from(barHeights(peaks, 10, 9, 5, 5))).toEqual([0, 0, 0, 0, 0]);
  });
  it('labels eight ruler ticks', () => {
    const ticks = rulerTicks(24, 24);
    expect(ticks.length).toBe(8);
    expect(ticks[0]).toEqual({ left: '0%', label: '0:24' });
    expect(ticks[4]).toEqual({ left: '50%', label: '0:36' });
    expect(formatClock(125.9)).toBe('2:05');
  });
});
