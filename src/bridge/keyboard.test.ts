import { describe, expect, it } from 'vitest';
import { routeKeyDown, routeKeyUp, routeTranspose, type KeyInfo, type RouterContext } from './keyboard';

const key = (code: string, over: Partial<KeyInfo> = {}): KeyInfo => ({
  code,
  shift: false,
  meta: false,
  ctrl: false,
  alt: false,
  repeat: false,
  target: 'other',
  ...over,
});
const ctx = (over: Partial<RouterContext> = {}): RouterContext => ({
  workspace: 'chop',
  channelCount: 5,
  pianoRollOpen: false,
  selection: null,
  ...over,
});
const down = (code: string, k: Partial<KeyInfo> = {}, c: Partial<RouterContext> = {}) => routeKeyDown(key(code, k), ctx(c));

describe('keyboard routing', () => {
  it('1. app shortcuts are off while typing in a field', () => {
    for (const code of ['Space', 'KeyA', 'Digit2', 'KeyR', 'KeyM', 'Escape']) {
      expect(down(code, { target: 'text' })).toEqual({ action: null, preventDefault: false });
    }
    expect(down('KeyZ', { meta: true, target: 'text' }).action).toBeNull(); // the field's own undo
    expect(routeKeyUp(key('Space', { target: 'text' })).preventDefault).toBe(false);
  });

  it('2. with Cmd/Ctrl only undo and redo are handled', () => {
    expect(down('KeyZ', { meta: true }).action).toEqual({ type: 'undo' });
    expect(down('KeyZ', { ctrl: true }).action).toEqual({ type: 'undo' });
    expect(down('KeyZ', { meta: true, shift: true }).action).toEqual({ type: 'redo' });
    expect(down('KeyY', { ctrl: true }).action).toEqual({ type: 'redo' });
    for (const code of ['KeyR', 'KeyA', 'KeyS', 'Digit1', 'Space', 'KeyC']) {
      expect(down(code, { meta: true })).toEqual({ action: null, preventDefault: false }); // left to the browser
    }
    // Pressing Cmd/Ctrl itself releases held pads.
    expect(down('MetaLeft', { meta: true }).action).toEqual({ type: 'releaseAll' });
    expect(down('ControlRight', { ctrl: true }).action).toEqual({ type: 'releaseAll' });
  });

  it('3. auto-repeat never triggers anything', () => {
    for (const code of ['Space', 'KeyA', 'KeyZ', 'Digit2', 'KeyR', 'KeyM']) {
      expect(down(code, { repeat: true }, { workspace: 'sketch' }).action).toBeNull();
    }
    expect(down('Space', { repeat: true }).preventDefault).toBe(true); // still must not scroll or click
  });

  it('4. a focused slider keeps its arrow keys', () => {
    expect(down('ArrowLeft', { target: 'slider' }, { selection: 'perf' })).toEqual({ action: null, preventDefault: false });
    expect(routeTranspose(key('ArrowUp', { target: 'slider' }), ctx({ selection: 'roll' }))).toBeNull();
    expect(down('Space', { target: 'slider' }).action).toEqual({ type: 'togglePlay' });
  });

  it('5. global keys work in every workspace', () => {
    for (const workspace of ['chop', 'sketch', 'export'] as const) {
      expect(down('Space', {}, { workspace }).action).toEqual({ type: 'togglePlay' });
      expect(down('Space', { shift: true }, { workspace }).action).toEqual({ type: 'panic' });
      expect(down('Digit1', {}, { workspace }).action).toEqual({ type: 'workspace', workspace: 'chop' });
      expect(down('Digit2', {}, { workspace }).action).toEqual({ type: 'workspace', workspace: 'sketch' });
      expect(down('Digit3', {}, { workspace }).action).toEqual({ type: 'workspace', workspace: 'export' });
      expect(down('KeyR', {}, { workspace }).action).toEqual({ type: 'record' });
    }
    expect(down('Space').preventDefault).toBe(true);
    expect(routeKeyUp(key('Space'))).toEqual({ action: null, preventDefault: true }); // no button "click" on release
  });

  it('6. pad keys A S D F J K L ; play pads in Chop and Sketch, not Export', () => {
    ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'].forEach((code, pad) => {
      expect(down(code, {}, { workspace: 'chop' }).action).toEqual({ type: 'padDown', pad, source: code });
      expect(down(code, {}, { workspace: 'sketch' }).action).toEqual({ type: 'padDown', pad, source: code });
      expect(down(code, {}, { workspace: 'export' }).action).toBeNull();
      expect(routeKeyUp(key(code)).action).toEqual({ type: 'padUp', source: code });
    });
  });

  it('6. drum keys are live in Sketch only, and N / M only if that channel exists', () => {
    ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB'].forEach((code, channel) => {
      expect(down(code, {}, { workspace: 'sketch' }).action).toEqual({ type: 'drumHit', channel });
      expect(down(code, {}, { workspace: 'chop' }).action).toBeNull();
      expect(down(code, {}, { workspace: 'export' }).action).toBeNull();
    });
    expect(down('KeyN', {}, { workspace: 'sketch', channelCount: 5 }).action).toBeNull();
    expect(down('KeyN', {}, { workspace: 'sketch', channelCount: 6 }).action).toEqual({ type: 'drumHit', channel: 5 });
    expect(down('KeyM', {}, { workspace: 'sketch', channelCount: 6 }).action).toBeNull();
    expect(down('KeyM', {}, { workspace: 'sketch', channelCount: 7 }).action).toEqual({ type: 'drumHit', channel: 6 });
  });

  it('6. M switches Capture / Perform in Chop only', () => {
    expect(down('KeyM', {}, { workspace: 'chop' }).action).toEqual({ type: 'toggleChopMode' });
    expect(down('KeyM', {}, { workspace: 'export' }).action).toBeNull();
  });

  it('7. selection keys act on the selected note', () => {
    for (const target of ['roll', 'perf'] as const) {
      expect(down('Backspace', {}, { selection: target }).action).toEqual({ type: 'deleteSelected', target });
      expect(down('Delete', {}, { selection: target }).action).toEqual({ type: 'deleteSelected', target });
      expect(down('ArrowLeft', {}, { selection: target }).action).toEqual({ type: 'moveSelected', target, steps: -1 });
      expect(down('ArrowRight', {}, { selection: target }).action).toEqual({ type: 'moveSelected', target, steps: 1 });
    }
    expect(down('Backspace').action).toBeNull();
    const roll = ctx({ selection: 'roll' });
    expect(routeTranspose(key('ArrowUp'), roll)?.action).toEqual({ type: 'transposeSelected', semitones: 1 });
    expect(routeTranspose(key('ArrowDown'), roll)?.action).toEqual({ type: 'transposeSelected', semitones: -1 });
    expect(routeTranspose(key('ArrowUp', { shift: true }), roll)?.action).toEqual({ type: 'transposeSelected', semitones: 12 });
    expect(routeTranspose(key('ArrowDown', { shift: true }), roll)?.action).toEqual({ type: 'transposeSelected', semitones: -12 });
    expect(routeTranspose(key('ArrowUp'), ctx({ selection: 'perf' }))).toBeNull();
  });

  it('8. Esc closes the piano roll first, then clears the selection', () => {
    expect(down('Escape', {}, { pianoRollOpen: true, selection: 'roll' }).action).toEqual({ type: 'closePianoRoll' });
    expect(down('Escape', {}, { selection: 'perf' }).action).toEqual({ type: 'clearSelection' });
    expect(down('Escape').action).toBeNull();
  });

  it('leaves unknown keys and Alt combinations to the browser', () => {
    expect(down('KeyQ')).toEqual({ action: null, preventDefault: false });
    expect(down('KeyA', { alt: true })).toEqual({ action: null, preventDefault: false });
    expect(down('Tab')).toEqual({ action: null, preventDefault: false });
    expect(down('Enter')).toEqual({ action: null, preventDefault: false });
  });
});
