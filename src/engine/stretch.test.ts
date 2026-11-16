import { describe, expect, it } from 'vitest';
import { detectKey } from './key';
import { needsStretch, stretch } from './stretch';

const SR = 44100;
const tone = (hz: number, seconds: number, amp = 0.5): Float32Array => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
/** Pitch by counting upward zero crossings, skipping the edges. */
const pitchOf = (x: Float32Array): number => {
  const a = Math.round(0.1 * SR);
  const b = x.length - a;
  let n = 0;
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return (n * SR) / (b - a);
};
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('pitch-preserving stretch', () => {
  it.each([0.8, 1.25, 1.5, 0.6])('speed %f changes the length but not the pitch or the loudness', (speed) => {
    const input = tone(440, 1);
    const [out] = stretch([input], SR, speed)!;
    expect(out.length).toBe(Math.round(input.length / speed));
    expect(Math.abs(pitchOf(out) - 440)).toBeLessThan(4); // the vinyl method would give 440 x speed
    expect(rms(out) / rms(input)).toBeGreaterThan(0.9);
    expect(rms(out) / rms(input)).toBeLessThan(1.1);
    expect(out.every((v) => Math.abs(v) <= 0.75)).toBe(true);
  });

  it('keeps both stereo channels the same length and in step', () => {
    const out = stretch([tone(220, 1), tone(220, 1, 0.25)], SR, 1.2)!;
    expect(out[0].length).toBe(out[1].length);
    expect(rms(out[1]) / rms(out[0])).toBeCloseTo(0.5, 1);
  });

  it('is repeatable, refuses audio that is too short, and knows when it is not needed', () => {
    const a = stretch([tone(330, 0.5)], SR, 1.1)!;
    const b = stretch([tone(330, 0.5)], SR, 1.1)!;
    expect(Array.from(a[0].subarray(0, 2000))).toEqual(Array.from(b[0].subarray(0, 2000)));
    expect(stretch([tone(330, 0.05)], SR, 1.1)).toBeNull();
    expect(needsStretch(1)).toBe(false);
    expect(needsStretch(1.2)).toBe(true);
    expect(needsStretch(3)).toBe(false); // too extreme: the vinyl method is used instead
  });
});

describe('key detection', () => {
  const NOTE = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);
  /** A chord progression, each chord one second, each note with two overtones. */
  const song = (chords: number[][]): Float32Array => {
    const out = new Float32Array(chords.length * SR);
    chords.forEach((chord, c) => {
      for (const midi of chord) {
        for (let h = 1; h <= 3; h++) {
          const hz = NOTE(midi) * h;
          for (let i = 0; i < SR; i++) out[c * SR + i] += (0.2 / h) * Math.sin((2 * Math.PI * hz * i) / SR);
        }
      }
    });
    return out;
  };
  it('hears C major from C, F, G, C', () => {
    expect(detectKey(song([[48, 60, 64, 67], [53, 60, 65, 69], [55, 59, 62, 67], [48, 60, 64, 67]]), SR)).toBe('C');
  });
  it('hears A minor from Am, Dm, Em, Am', () => {
    expect(detectKey(song([[45, 57, 60, 64], [50, 57, 62, 65], [52, 59, 64, 67], [45, 57, 60, 64]]), SR)).toBe('Am');
  });
  it('hears the same progression moved up three semitones as E flat', () => {
    expect(detectKey(song([[51, 63, 67, 70], [56, 63, 68, 72], [58, 62, 65, 70], [51, 63, 67, 70]]), SR)).toBe('E♭');
  });
  it('gives no answer for silence or a very short file', () => {
    expect(detectKey(new Float32Array(SR * 5), SR)).toBeNull();
    expect(detectKey(new Float32Array(SR), SR)).toBeNull();
  });
});
