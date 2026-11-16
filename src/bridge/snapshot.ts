// PURE: project document -> the plain-data snapshot the engine plays from.
import type { EngineSnapshot } from '../engine';
import type { Project } from '../model/schema';

/** Quantize setting -> grid size in steps (16th notes). */
export const QUANTIZE_STEPS: Record<Project['quantize'], number | null> = { Off: null, '1/8': 2, '1/16': 1, '1/32': 0.5, '1/3': 4 / 3, '1/6': 2 / 3 };

export function toSnapshot(p: Project, isReady: (audioId: string) => boolean = () => true): EngineSnapshot {
  return {
    bpm: p.bpm,
    swing: p.swing,
    loop: p.loop,
    metronome: p.metronome,
    padOverlap: p.padOverlap,
    variation: p.variation,
    perfBars: p.perfBars,
    quantize: QUANTIZE_STEPS[p.quantize],
    pads: p.pads.map((pad) => {
      const track = pad && p.tracks.find((t) => t.id === pad.trackId);
      if (!pad || !track) return null;
      return { ...pad, audioId: track.audioId, trackBpm: track.bpm, ready: isReady(track.audioId) };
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
