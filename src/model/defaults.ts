// A new, empty project.
import { applyGroove, applyKit } from './patterns';
import type { Channel, Project } from './schema';

const channel = (id: string, name: string, soundId: string, sampleName: string, play: Channel['play']): Channel => ({
  id,
  name,
  sound: { kind: 'kit', soundId },
  sampleName,
  custom: false,
  vol: 0.8,
  mute: false,
  root: 60,
  play,
  instrument: null,
  patterns: { A: [], B: [], C: [], D: [] },
});

export function defaultProject(id = 'project-1'): Project {
  // A new project starts with the Trap groove on the Trap Essentials kit.
  return applyKit(applyGroove(blankProject(id), 'trap'), 'trap-essentials');
}

function blankProject(id: string): Project {
  return {
    schemaVersion: 2,
    id,
    name: 'Untitled project',
    bpm: 120,
    loop: true,
    metronome: false,
    padOverlap: false,
    tracks: [],
    currentTrackId: null,
    pads: [null, null, null, null, null, null, null, null],
    groove: 'trap',
    kit: 'trap-essentials',
    variation: 'A',
    swing: 0,
    quantize: 'b/4',
    // Channel order matches the keys Z X C V B.
    channels: [
      channel('ch-kick', 'Kick', 'trap.kick@1', 'Kick', 'oneshot'),
      channel('ch-snare', 'Snare', 'trap.snare@1', 'Snare', 'oneshot'),
      channel('ch-hat', 'Hi-hat', 'trap.hat@1', 'Closed hat', 'oneshot'),
      channel('ch-perc', 'Perc', 'trap.perc@1', 'Perc', 'oneshot'),
      channel('ch-808', '808', 'trap.808@1', '808', 'hold'),
    ],
    scale: { root: 0, type: 'off' },
    perfBars: 4,
    perfNotes: [],
    perfStash: { A: [], B: [], C: [], D: [] },
    repeatHalf: true,
    export: {
      bitDepth: 24,
      groups: { chops: true, drums: true, midiDrums: true, midiPerf: true, preview: true },
      off: [],
      previewFormat: 'wav',
      daw: 'ableton',
      straightMidi: false,
      zip: true,
    },
  };
}
