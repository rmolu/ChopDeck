// PURE knob rules for the chop editor (design handoff README + PLAN.md §6.5).
import { DEFAULT_PAD_SETTINGS } from './pads';

export type KnobId = 'pitch' | 'vol' | 'hp' | 'lp' | 'attack' | 'release';

export interface KnobDef {
  id: KnobId;
  label: string;
  min: number;
  max: number;
  /** One arrow-key press. Shift = ×10. */
  step: number;
  /** Whole numbers only (pitch in semitones). */
  integer: boolean;
  reset: number;
  format(v: number): string;
}

/** Knob position (0–1) as a frequency label. */
export function formatHz(v: number): string {
  const f = 20 * Math.pow(1000, v);
  return f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${Math.round(f)} Hz`;
}

export const KNOBS: KnobDef[] = [
  { id: 'pitch', label: 'Pitch', min: -12, max: 12, step: 1, integer: true, reset: DEFAULT_PAD_SETTINGS.pitch, format: (v) => `${v > 0 ? '+' : ''}${Math.round(v)} st` },
  { id: 'vol', label: 'Volume', min: 0, max: 1, step: 0.01, integer: false, reset: DEFAULT_PAD_SETTINGS.vol, format: (v) => (v < 0.01 ? '-∞ dB' : `${(20 * Math.log10(v / 0.8)).toFixed(1)} dB`) },
  { id: 'hp', label: 'High-pass', min: 0, max: 1, step: 0.01, integer: false, reset: DEFAULT_PAD_SETTINGS.hp, format: (v) => (v <= 0.01 ? 'Off' : formatHz(v)) },
  { id: 'lp', label: 'Low-pass', min: 0, max: 1, step: 0.01, integer: false, reset: DEFAULT_PAD_SETTINGS.lp, format: (v) => (v >= 0.99 ? 'Off' : formatHz(v)) },
  { id: 'attack', label: 'Attack', min: 0, max: 1, step: 0.01, integer: false, reset: DEFAULT_PAD_SETTINGS.attack, format: (v) => `${Math.round(v * 500)} ms` },
  { id: 'release', label: 'Release', min: 0, max: 1, step: 0.01, integer: false, reset: DEFAULT_PAD_SETTINGS.release, format: (v) => `${Math.round(v * 2000)} ms` },
];

/** Pixels of vertical drag for the knob's full range. */
export const KNOB_DRAG_PX = 160;

const settle = (k: KnobDef, v: number): number => {
  const clamped = Math.min(k.max, Math.max(k.min, v));
  return k.integer ? Math.round(clamped) : Math.round(clamped * 1000) / 1000;
};

/** Value after dragging `upPx` pixels upward from where the drag started. */
export const knobDragValue = (k: KnobDef, startValue: number, upPx: number): number =>
  settle(k, startValue + (upPx / KNOB_DRAG_PX) * (k.max - k.min));

/** Value after an arrow key: +1 = up/right, −1 = down/left. Shift = ×10. */
export const knobKeyValue = (k: KnobDef, value: number, direction: 1 | -1, shift: boolean): number =>
  settle(k, value + direction * k.step * (shift ? 10 : 1));

/** 0–1 position of the value along the knob's arc. */
export const knobFraction = (k: KnobDef, value: number): number => (value - k.min) / (k.max - k.min);
