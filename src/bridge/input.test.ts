import { describe, expect, it } from 'vitest';
import { TriggerMap } from './input';

function rig() {
  let next = 1;
  const started: number[] = [];
  const ended: number[] = [];
  const map = new TriggerMap();
  return {
    map,
    started,
    ended,
    down: (source: string) => map.down(source, () => (started.push(next), next++)),
    up: (source: string) => map.up(source, (id) => ended.push(id)),
    releaseAll: () => map.releaseAll((id) => ended.push(id)),
  };
}

describe('trigger source map', () => {
  it('gives every press its own trigger ID and ends exactly that one', () => {
    const r = rig();
    r.down('KeyA');
    r.down('KeyS');
    r.up('KeyA');
    expect(r.ended).toEqual([1]);
    r.down('KeyA'); // pressed again: a new trigger
    r.up('KeyS');
    r.up('KeyA');
    expect(r.started).toEqual([1, 2, 3]);
    expect(r.ended).toEqual([1, 2, 3]);
    expect(r.map.size).toBe(0);
  });
  it('ignores a second down from a source that is already held (key-repeat, double events)', () => {
    const r = rig();
    expect(r.down('KeyA')).toBe(true);
    expect(r.down('KeyA')).toBe(false);
    expect(r.started).toEqual([1]);
  });
  it('ignores an up with no matching down', () => {
    const r = rig();
    expect(r.up('KeyA')).toBe(false);
    r.down('KeyA');
    r.up('KeyA');
    expect(r.up('KeyA')).toBe(false);
    expect(r.ended).toEqual([1]);
  });
  it('keys and pointers are separate sources', () => {
    const r = rig();
    r.down('KeyA');
    r.down('pad-pointer-0');
    r.up('KeyA');
    expect(r.ended).toEqual([1]);
    expect(r.map.size).toBe(1);
  });
});

describe('releaseAll (lost focus)', () => {
  it('ends every held trigger once, and later ups do nothing', () => {
    const r = rig();
    r.down('KeyA');
    r.down('KeyS');
    r.down('pad-pointer-3');
    expect(r.releaseAll()).toBe(3);
    expect(r.ended.sort()).toEqual([1, 2, 3]);
    expect(r.up('KeyA')).toBe(false); // the key is physically released afterwards: nothing left to end
    expect(r.ended.length).toBe(3);
    expect(r.releaseAll()).toBe(0);
  });
  it('a key still held after a release-all can be pressed again', () => {
    const r = rig();
    r.down('KeyA');
    r.releaseAll();
    expect(r.down('KeyA')).toBe(true);
    expect(r.started).toEqual([1, 2]);
  });
});
