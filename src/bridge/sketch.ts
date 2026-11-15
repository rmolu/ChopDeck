// Sketch workspace actions: the drum rack, pattern choice and feel controls.
import * as engine from '../engine';
import { GROOVES, KITS } from '../model/grooves';
import { applyGroove, applyKit, editNotes, setChannel, toggleStep } from '../model/patterns';
import type { PatternId, Project } from '../model/schema';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';

const update = (change: (p: Project) => Project): void => projectStore.getState().update(change);

/** Play a drum channel now (key, click on its name, or a piano-roll key) and flash it. */
export function drumPress(channel: number, pitch?: number): void {
  void engine.resume();
  engine.drumHit(channel, pitch);
  uiStore.setState((s) => ({ drumHits: s.drumHits.map((n, i) => (i === channel ? n + 1 : n)) }));
}

export function toggleRackStep(channel: number, step: number): void {
  update((p) => editNotes(p, channel, (notes, ch) => toggleStep(notes, step, ch.root)));
}

export function toggleMute(channel: number): void {
  update((p) => setChannel(p, channel, { mute: !p.channels[channel]?.mute }));
}

/** Call inside a store gesture while dragging, so the whole drag is one undo step. */
export function setChannelVolume(channel: number, vol: number): void {
  update((p) => setChannel(p, channel, { vol: Math.min(1, Math.max(0, vol)) }));
}

/** Choosing which pattern is shown and played is not an undo step. */
export function setVariation(variation: PatternId): void {
  projectStore.getState().updateSilently((p) => (p.variation === variation ? p : { ...p, variation }));
}

export function setSwing(swing: number): void {
  const value = Math.min(75, Math.max(0, Math.round(swing)));
  update((p) => (p.swing === value ? p : { ...p, swing: value }));
}

export function setQuantize(quantize: Project['quantize']): void {
  update((p) => (p.quantize === quantize ? p : { ...p, quantize }));
}

export function pickGroove(id: string): void {
  const groove = GROOVES.find((g) => g.id === id);
  if (!groove) return;
  update((p) => applyGroove(p, id));
  uiStore.getState().showToast(`${groove.name} groove loaded. Your kit is unchanged.`);
}

export function pickKit(id: string): void {
  const kit = KITS.find((k) => k.id === id);
  if (!kit) return;
  update((p) => applyKit(p, id));
  uiStore.getState().showToast(`${kit.name} kit loaded. Your groove is unchanged.`);
}
