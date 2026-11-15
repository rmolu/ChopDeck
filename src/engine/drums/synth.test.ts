import { describe, expect, it } from 'vitest';
import { checksum, generateSound, soundIds } from './synth';

// Fingerprints of the shipped sounds. If one of these changes, an existing recipe was edited —
// that is not allowed: add a new version (…@2) instead, so old projects keep sounding the same.
const EXPECTED: Record<string, string> = {
  'trap.kick@1': '6f8e32e1',
  'trap.snare@1': 'b746bc11',
  'trap.hat@1': '68899873',
  'trap.perc@1': '1000013d',
  'trap.808@1': 'e83252a1',
  'test.tick@1': 'c4af4dc3',
  'click.hi@1': 'ad458745',
  'click.lo@1': '32dc7d3b',
};

describe('synth', () => {
  it('has a stored fingerprint for every sound', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(soundIds().sort());
  });

  for (const id of soundIds()) {
    it(`${id} is identical on every run and matches its stored fingerprint`, () => {
      const a = generateSound(id);
      const b = generateSound(id);
      expect(checksum(a)).toBe(checksum(b));
      expect(checksum(a)).toBe(EXPECTED[id]);
      expect(a.length).toBeGreaterThan(0);
      let peak = 0;
      for (const x of a) peak = Math.max(peak, Math.abs(x));
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThanOrEqual(1);
    });
  }
});
