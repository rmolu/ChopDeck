// One drawing loop for everything that moves with playback (PLAN.md §6.1 rule 5).
// It only reads the engine's position; it never decides when a sound plays.
import * as engine from '../engine';

export type Position = ReturnType<typeof engine.getPosition>;
type FrameFn = (pos: Position) => void;

const subscribers = new Set<FrameFn>();
let frame = 0;

function loop(): void {
  const pos = engine.getPosition();
  for (const fn of subscribers) fn(pos);
  frame = requestAnimationFrame(loop);
}

/** Call `fn` on every screen frame with the current playback position. Returns a function that stops it. */
export function onFrame(fn: FrameFn): () => void {
  subscribers.add(fn);
  if (subscribers.size === 1) frame = requestAnimationFrame(loop);
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0) cancelAnimationFrame(frame);
  };
}
