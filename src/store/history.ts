// PURE undo/redo bookkeeping. The store decides when something counts as "one step".
import { HISTORY_MAX } from '../model/limits';

export interface History<T> {
  past: T[]; // oldest first
  future: T[]; // next redo first
}

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

/** Remember `before` (the state just before a change). Any redo steps are dropped. */
export function record<T>(h: History<T>, before: T, max = HISTORY_MAX): History<T> {
  const past = [...h.past, before];
  return { past: past.length > max ? past.slice(past.length - max) : past, future: [] };
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; state: T } | null {
  if (h.past.length === 0) return null;
  const state = h.past[h.past.length - 1];
  return { history: { past: h.past.slice(0, -1), future: [current, ...h.future] }, state };
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; state: T } | null {
  if (h.future.length === 0) return null;
  const [state, ...future] = h.future;
  return { history: { past: [...h.past, current], future }, state };
}
