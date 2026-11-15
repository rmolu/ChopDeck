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
  'afro.kick@1': '4014ee90',
  'afro.snare@1': '196277fc',
  'afro.hat@1': '6c420c96',
  'afro.perc@1': '669bd062',
  'afro.808@1': 'b8112992',
  'jerk.kick@1': '0eddac8f',
  'jerk.snare@1': 'ce2e64e6',
  'jerk.hat@1': 'bbd94d2c',
  'jerk.perc@1': '5b9082ee',
  'jerk.808@1': 'e8c776f9',
  'boom.kick@1': 'e9fc0ec1',
  'boom.snare@1': 'cb8d88c1',
  'boom.hat@1': '27182fa3',
  'boom.perc@1': '95eb92eb',
  'boom.808@1': 'b8d5ecf6',
  'house.kick@1': '1f2a748a',
  'house.snare@1': '9bb971cf',
  'house.hat@1': '0a169daa',
  'house.perc@1': '5557afba',
  'house.808@1': '7b43442b',
  'extra.clap@1': '89c60a7b',
  'extra.openhat@1': 'aa694264',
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
