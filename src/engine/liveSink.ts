// VoiceSink that creates real voices on the live AudioContext.
import { STOP_FADE } from './constants';
import type { EngineSnapshot, TimedEvent, Voice, VoiceHandle, VoiceSink } from './types';
import { startVoiceForEvent, type VoiceEnv } from './voices/dispatch';

interface LiveHandle extends VoiceHandle {
  voice: Voice | null;
  kind: TimedEvent['kind'];
}

export interface LiveSink extends VoiceSink {
  /** Sequencer voices that are booked or sounding. */
  activeCount(): number;
  /** Fade every sequencer voice of one kind (e.g. a live pad press cutting sequenced pads). */
  releaseKind(kind: TimedEvent['kind'], fadeSec: number): void;
}

export function createLiveSink(env: VoiceEnv, getSnapshot: () => EngineSnapshot): LiveSink {
  const active = new Set<LiveHandle>();
  return {
    play(event, startTime, endTime, cutTime) {
      const handle: LiveHandle = { done: false, voice: null, kind: event.kind };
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
    releaseKind(kind, fadeSec) {
      for (const h of [...active]) if (h.kind === kind) h.voice?.release(env.ctx.currentTime, fadeSec);
    },
  };
}
