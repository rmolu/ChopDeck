// Metronome click. Never part of an export.
import type { Voice } from '../types';
import { startDrumVoice } from './drumVoice';

export const CLICK_HI = 'click.hi@1';
export const CLICK_LO = 'click.lo@1';

export function startClickVoice(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, time: number): Voice {
  return startDrumVoice(ctx, dest, buffer, { time, rate: 1, gain: 0.6, endTime: null, cutTime: null });
}
