// PURE: project document -> the plain-data snapshot the engine plays from.
import type { EngineSnapshot } from '../engine';
import type { Project } from '../model/schema';

/** Quantize setting -> grid size in steps (16th notes). */
export const QUANTIZE_STEPS: Record<Project['quantize'], number | null> = { Off: null, 'b/2': 2, 'b/3': 4 / 3, 'b/4': 1, 'b/6': 2 / 3, 's/2': 0.5, 's/3': 1 / 3, 's/4': 0.25, 's/6': 1 / 6 };

export function toSnapshot(p: Project, isReady: (audioId: string) => boolean = () => true): EngineSnapshot {
  return {
    bpm: p.bpm,
    swing: p.swing,
    loop: p.loop,
    metronome: p.metronome,
    padOverlap: p.padOverlap,
    variation: p.variation,
    patternSteps: p.repeatHalf ? 32 : 64,
    perfBars: p.perfBars,
    quantize: QUANTIZE_STEPS[p.quantize],
    pads: p.pads.map((pad) => {
      const track = pad && p.tracks.find((t) => t.id === pad.trackId);
      if (!pad || !track) return null;
      return { ...pad, audioId: track.audioId, trackBpm: track.bpm, trackPitch: track.pitch, ready: isReady(track.audioId) };
    }),
    channels: p.channels.map((c) => ({
      bufferId: c.sound.kind === 'kit' ? c.sound.soundId : c.sound.audioId,
      vol: c.vol,
      mute: c.mute,
      root: c.root,
      play: c.play,
      instrument: c.instrument,
      notes: c.patterns[p.variation],
    })),
    perfNotes: p.perfNotes,
  };
}

/** What each grid is called on screen. */
export const GRID_LABELS: Record<Project['quantize'], string> = { Off: 'Off', 'b/2': '1/2 beat', 'b/3': '1/3 beat', 'b/4': '1/4 beat', 'b/6': '1/6 beat', 's/2': '1/2 step', 's/3': '1/3 step', 's/4': '1/4 step', 's/6': '1/6 step' };
/** The grid used for drawing and snapping: the chosen one, or a quarter of a beat when it is Off. */
export const gridSteps = (q: Project['quantize']): number => QUANTIZE_STEPS[q] ?? 1;
/** The rack cannot show cells smaller than a sixth of a beat, so finer grids use the nearest size that fits. */
export const rackGrid = (q: Project['quantize']): number => {
  const g = gridSteps(q);
  return g >= 2 / 3 - 1e-9 ? g : Math.abs(g - 1 / 3) < 1e-9 || Math.abs(g - 1 / 6) < 1e-9 ? 2 / 3 : 1;
};
