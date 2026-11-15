// VoiceSink that creates real voices on the live AudioContext.
import { STOP_FADE } from './constants';
import type { EngineSnapshot, TimedEvent, Voice, VoiceHandle, VoiceSink } from './types';
import { startVoiceForEvent, type VoiceEnv } from './voices/dispatch';

interface LiveHandle extends VoiceHandle {
  voice: Voice | null;
  kind: TimedEvent['kind'];
  /** Drum channel or pad index. */
  index: number;
}

export interface LiveSink extends VoiceSink {
  /** Sequencer voices that are booked or sounding. */
  activeCount(): number;
  /** Fade every sequencer voice of one kind (e.g. a live pad press cutting sequenced pads). */
  releaseKind(kind: TimedEvent['kind'], fadeSec: number): void;
  /** Booked or sounding sequencer voices of one drum channel. */
  drumVoices(channel: number): Voice[];
}

export function createLiveSink(env: VoiceEnv, getSnapshot: () => EngineSnapshot): LiveSink {
  const active = new Set<LiveHandle>();
  return {
    play(event, startTime, endTime, cutTime) {
      const index = event.kind === 'drum' ? event.channel : event.kind === 'pad' ? event.pad : 0;
      const handle: LiveHandle = { done: false, voice: null, kind: event.kind, index };
      const voice = startVoiceForEvent(env, getSnapshot(), event, startTime, endTime, cutTime);
      if (!voice || voice.ended) {
        handle.done = true;
        return handle;
      }
      handle.voice = voice;
      active.add(handle);
      voice.onended = () => {
        handle.done = true;
        active.delete(handle);
      };
      return handle;
    },
    cancel(handle) {
      (handle as LiveHandle).voice?.release(env.ctx.currentTime, STOP_FADE);
    },
    activeCount: () => active.size,
    drumVoices: (channel) => [...active].filter((h) => h.kind === 'drum' && h.index === channel && h.voice).map((h) => h.voice!),
    releaseKind(kind, fadeSec) {
      for (const h of [...active]) if (h.kind === kind) h.voice?.release(env.ctx.currentTime, fadeSec);
    },
  };
}
