import { describe, expect, it } from 'vitest';
import { encodeWav, parseWav } from './wav';

const ramp = (n: number, sign = 1): Float32Array => Float32Array.from({ length: n }, (_, i) => (sign * (i - n / 2)) / (n / 2));

describe('wav', () => {
  it('writes a correct 24-bit stereo header', () => {
    const bytes = encodeWav([ramp(100), ramp(100, -1)], 48000, 24);
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.subarray(8, 16))).toBe('WAVEfmt ');
    expect(bytes.length).toBe(44 + 100 * 2 * 3);
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // channels
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(48000 * 2 * 3);
    expect(view.getUint16(32, true)).toBe(6);
    expect(view.getUint16(34, true)).toBe(24);
    expect(view.getUint32(40, true)).toBe(600);
  });

  for (const depth of [16, 24] as const) {
    it(`round-trips ${depth}-bit audio`, () => {
      const left = ramp(1000);
      const right = ramp(1000, -1);
      const parsed = parseWav(encodeWav([left, right], 44100, depth));
      expect(parsed.sampleRate).toBe(44100);
      expect(parsed.bitDepth).toBe(depth);
      expect(parsed.channels.length).toBe(2);
      const tolerance = depth === 16 ? 1 / 32767 : 1 / 8388607;
      for (let i = 0; i < 1000; i++) {
        expect(Math.abs(parsed.channels[0][i] - left[i])).toBeLessThanOrEqual(tolerance);
        expect(Math.abs(parsed.channels[1][i] - right[i])).toBeLessThanOrEqual(tolerance);
      }
    });
  }

  it('limits samples beyond full scale instead of wrapping', () => {
    const parsed = parseWav(encodeWav([Float32Array.from([2, -2, 1, -1])], 48000, 24));
    expect(Array.from(parsed.channels[0])).toEqual([1, -1, 1, -1]);
  });
});
