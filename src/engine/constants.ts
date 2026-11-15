// Timing constants (PLAN.md §6.4, §6.5). All in seconds.
export const TICK = 0.025; // the clock worker wakes the scheduler this often
export const LOOKAHEAD = 0.15; // sounds are booked this far ahead on the audio clock
export const START_DELAY = 0.06; // gap between pressing play and step 0
export const STOP_FADE = 0.01; // fade for stop / all sounds off
export const CUT_FADE = 0.005; // fade when one voice cuts another
export const HOLD_FADE = 0.03; // fade at the end of a Hold drum note
export const LATE_MARGIN = 0.005; // an event closer than this is skipped, never played late
export const GAP_THRESHOLD = 1; // tick gap that counts as "the browser paused us"
export const DRIFT_THRESHOLD = 0.2; // audio time vs wall time disagreement that counts as a pause
export const MIN_FADE = 0.003;
export const STEPS_PER_BAR = 16;
export const EXPORT_RATE = 48000;
export const MEMORY_BUDGET_BYTES = 600 * 1024 * 1024;
