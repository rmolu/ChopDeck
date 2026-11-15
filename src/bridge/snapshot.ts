// PURE: project document -> the plain-data snapshot the engine plays from.
import type { EngineSnapshot } from '../engine';
import type { Project } from '../model/schema';

export function toSnapshot(p: Project, isReady: (audioId: string) => boolean = () => true): EngineSnapshot {
  return {
    bpm: p.bpm,
    swing: p.swing,
    loop: p.loop,
    metronome: p.metronome,
    padOverlap: p.padOverlap,
    variation: p.variation,
    perfBars: p.perfBars,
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
      notes: c.patterns[p.variation],
    })),
    perfNotes: p.perfNotes,
  };
}
