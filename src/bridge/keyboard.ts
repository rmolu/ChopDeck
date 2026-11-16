// Keyboard routing (PLAN.md §6.6). The decision is a PURE function so the whole table can be tested;
// attachKeyboard() wires it to the real window. Keys are read by physical position (event.code).
import type { Workspace } from '../store/uiStore';

export type KeyTarget = 'text' | 'slider' | 'other';

export interface KeyInfo {
  code: string;
  shift: boolean;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  repeat: boolean;
  target: KeyTarget;
}

export interface RouterContext {
  workspace: Workspace;
  channelCount: number;
  /** Which drum keys (Z X C V B N M) have a drum right now. Without it, the first `channelCount` keys do. */
  drumSlots?: boolean[];
  pianoRollOpen: boolean;
  selection: 'roll' | 'perf' | null;
  hasClipboard?: boolean;
}

export type Action =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'releaseAll' }
  | { type: 'togglePlay' }
  | { type: 'panic' }
  | { type: 'workspace'; workspace: Workspace }
  | { type: 'record' }
  | { type: 'padDown'; pad: number; source: string }
  | { type: 'padUp'; source: string }
  /** `channel` is the drum key's slot (0 = Z … 6 = M), not a place in the channel list. */
  | { type: 'drumHit'; channel: number }
  | { type: 'toggleChopMode' }
  | { type: 'deleteSelected'; target: 'roll' | 'perf' }
  | { type: 'moveSelected'; target: 'roll' | 'perf'; steps: number }
  | { type: 'transposeSelected'; semitones: number }
  | { type: 'closePianoRoll' }
  | { type: 'clearSelection' }
  | { type: 'selectAll' }
  | { type: 'cut' }
  | { type: 'duplicate' }
  | { type: 'copy' }
  | { type: 'paste' };

export interface Routed {
  action: Action | null;
  /** Stop the browser's own reaction (scrolling on Space, button activation, etc.). */
  preventDefault: boolean;
}

const PASS: Routed = { action: null, preventDefault: false };
const SWALLOW: Routed = { action: null, preventDefault: true };
const act = (action: Action): Routed => ({ action, preventDefault: true });

export const PAD_CODES = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'];
export const DRUM_CODES = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM'];
const WORKSPACE_CODES: Record<string, Workspace> = { Digit1: 'chop', Digit2: 'sketch', Digit3: 'export' };
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const MODIFIER_CODES = ['MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight'];

export function routeKeyDown(k: KeyInfo, ctx: RouterContext): Routed {
  // 1. Typing in a field: app shortcuts are off.
  if (k.target === 'text') return PASS;

  // 2. Cmd/Ctrl: only undo/redo are ours. Pressing Cmd/Ctrl also releases held pads
  //    (macOS can swallow key-ups while Cmd is down).
  if (MODIFIER_CODES.includes(k.code)) return { action: { type: 'releaseAll' }, preventDefault: false };
  if (k.meta || k.ctrl) {
    if (k.code === 'KeyZ') return act({ type: k.shift ? 'redo' : 'undo' });
    if (k.code === 'KeyY' && k.ctrl && !k.shift) return act({ type: 'redo' });
    // Copy and paste notes in Sketch. With nothing selected the browser keeps its own copy.
    if (ctx.workspace === 'sketch' && !k.shift && !k.repeat) {
      // Select everything in the open piano roll, or else in the performance.
      if (k.code === 'KeyA') return act({ type: 'selectAll' });
      if (k.code === 'KeyX' && ctx.selection) return act({ type: 'cut' });
      if (k.code === 'KeyD' && ctx.selection) return act({ type: 'duplicate' });
      // Piano roll: move the selected notes a whole octave.
      if (ctx.selection === 'roll' && k.target === 'other' && k.code === 'ArrowUp') return act({ type: 'transposeSelected', semitones: 12 });
      if (ctx.selection === 'roll' && k.target === 'other' && k.code === 'ArrowDown') return act({ type: 'transposeSelected', semitones: -12 });
    }
    if (ctx.workspace === 'sketch' && !k.shift && k.code === 'KeyC' && ctx.selection) return act({ type: 'copy' });
    if (ctx.workspace === 'sketch' && !k.shift && k.code === 'KeyV' && ctx.hasClipboard) return act({ type: 'paste' });
    return PASS;
  }
  if (k.alt) return PASS;

  // 3. Auto-repeat is ignored (but Space must still not scroll the page or click a button).
  if (k.repeat) return k.code === 'Space' || PAD_CODES.includes(k.code) || DRUM_CODES.includes(k.code) ? SWALLOW : PASS;

  // 4. A focused knob or slider keeps the arrow keys.
  if (k.target === 'slider' && ARROWS.includes(k.code)) return PASS;

  // 5. Global keys. Space is always the transport, even when a button has focus.
  if (k.code === 'Space') return act({ type: k.shift ? 'panic' : 'togglePlay' });
  if (k.shift) return PASS;
  if (k.code in WORKSPACE_CODES) return act({ type: 'workspace', workspace: WORKSPACE_CODES[k.code] });
  if (k.code === 'KeyR') return act({ type: 'record' });

  // 6. Workspace keys.
  const pad = PAD_CODES.indexOf(k.code);
  if (pad >= 0) return ctx.workspace === 'export' ? PASS : act({ type: 'padDown', pad, source: k.code });
  if (ctx.workspace === 'chop' && k.code === 'KeyM') return act({ type: 'toggleChopMode' });
  if (ctx.workspace === 'sketch') {
    const channel = DRUM_CODES.indexOf(k.code);
    if (channel >= 0) return (ctx.drumSlots ? ctx.drumSlots[channel] : channel < ctx.channelCount) ? act({ type: 'drumHit', channel }) : PASS;
  }

  // 7. Selection keys: a piano-roll note first, else a performance note.
  if (ctx.selection) {
    const target = ctx.selection;
    if (k.code === 'Backspace' || k.code === 'Delete') return act({ type: 'deleteSelected', target });
    if (k.code === 'ArrowLeft') return act({ type: 'moveSelected', target, steps: -1 });
    if (k.code === 'ArrowRight') return act({ type: 'moveSelected', target, steps: 1 });
  }

  // 8. Esc: close the piano roll if open, else clear the selection.
  if (k.code === 'Escape') {
    if (ctx.pianoRollOpen) return act({ type: 'closePianoRoll' });
    if (ctx.selection) return act({ type: 'clearSelection' });
  }
  return PASS;
}

/** Shift+arrows only matter for transposing a piano-roll note, so they are handled before rule 5's Shift check. */
export function routeTranspose(k: KeyInfo, ctx: RouterContext): Routed | null {
  if (k.target !== 'other' || k.meta || k.ctrl || k.alt || k.repeat) return null;
  if (ctx.selection !== 'roll') return null;
  if (k.code === 'ArrowUp') return act({ type: 'transposeSelected', semitones: k.shift ? 12 : 1 });
  if (k.code === 'ArrowDown') return act({ type: 'transposeSelected', semitones: k.shift ? -12 : -1 });
  return null;
}

export function routeKeyUp(k: KeyInfo): Routed {
  if (k.target === 'text') return PASS;
  // Swallow Space so a focused button is not "clicked" when the key is let go.
  if (k.code === 'Space') return SWALLOW;
  if (PAD_CODES.includes(k.code)) return { action: { type: 'padUp', source: k.code }, preventDefault: false };
  return PASS;
}

export function classifyTarget(el: EventTarget | null): KeyTarget {
  if (!(el instanceof HTMLElement)) return 'other';
  if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return 'text';
  if (el instanceof HTMLInputElement) {
    return el.type === 'range' ? 'slider' : ['checkbox', 'radio', 'button', 'file'].includes(el.type) ? 'other' : 'text';
  }
  return el.getAttribute('role') === 'slider' ? 'slider' : 'other';
}

const info = (e: KeyboardEvent): KeyInfo => ({
  code: e.code,
  shift: e.shiftKey,
  meta: e.metaKey,
  ctrl: e.ctrlKey,
  alt: e.altKey,
  repeat: e.repeat,
  target: classifyTarget(e.target),
});

/** Connect the router to the window. Returns a function that disconnects it. */
export function attachKeyboard(
  getContext: () => RouterContext,
  run: (action: Action) => void,
  /** While a dialog is open (or the app is blocked) the instrument keys are off. */
  isPaused: () => boolean = () => false,
): () => void {
  const down = (e: KeyboardEvent): void => {
    if (isPaused()) return;
    const k = info(e);
    const ctx = getContext();
    const r = routeTranspose(k, ctx) ?? routeKeyDown(k, ctx);
    if (r.preventDefault) e.preventDefault();
    if (r.action) run(r.action);
  };
  const up = (e: KeyboardEvent): void => {
    if (isPaused()) return;
    const r = routeKeyUp(info(e));
    if (r.preventDefault) e.preventDefault();
    if (r.action) run(r.action);
  };
  const lostFocus = (): void => run({ type: 'releaseAll' });
  const hidden = (): void => {
    if (document.hidden) lostFocus();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', lostFocus);
  window.addEventListener('contextmenu', lostFocus);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', lostFocus);
    window.removeEventListener('contextmenu', lostFocus);
    document.removeEventListener('visibilitychange', hidden);
  };
}
