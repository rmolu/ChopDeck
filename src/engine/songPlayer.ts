// Linear song playback for the Chop workspace. Not scheduler-driven: one long voice that is
// faded out and restarted when the user seeks (PLAN.md §6.4).
import { CUT_FADE, STOP_FADE } from './constants';

export class SongPlayer {
  playing = false;
  private audioId: string | null = null;
  private offset = 0; // position while paused
  private startedAt = 0; // audio-clock time the current voice began
  private current: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  constructor(
    private ctx: AudioContext,
    private dest: AudioNode,
    private getBuffer: (id: string) => AudioBuffer | undefined,
    private onChange: () => void,
  ) {}

  private fadeOut(fadeSec: number): void {
    const v = this.current;
    if (!v) return;
    this.current = null;
    const now = this.ctx.currentTime;
    v.src.onended = null;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(v.gain.gain.value, now);
    v.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
    v.src.stop(now + fadeSec);
    v.src.addEventListener('ended', () => v.gain.disconnect());
  }

  play(audioId: string, fromSec: number): void {
    const buffer = this.getBuffer(audioId);
    if (!buffer) return;
    this.fadeOut(CUT_FADE);
    const offset = Math.min(Math.max(0, fromSec), buffer.duration);
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + CUT_FADE);
    src.connect(gain).connect(this.dest);
    src.start(now, offset);
    const voice = { src, gain };
    src.onended = () => {
      if (this.current !== voice) return;
      // Reached the end of the song.
      this.current = null;
      gain.disconnect();
      this.playing = false;
      this.offset = buffer.duration;
      this.onChange();
    };
    this.current = voice;
    this.audioId = audioId;
    this.offset = offset;
    this.startedAt = now;
    const was = this.playing;
    this.playing = true;
    if (!was) this.onChange();
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.position();
    this.fadeOut(STOP_FADE);
    this.playing = false;
    this.onChange();
  }

  seek(sec: number): void {
    if (this.playing && this.audioId) this.play(this.audioId, sec);
    else this.offset = Math.max(0, sec);
  }

  position(): number {
    if (!this.playing || !this.audioId) return this.offset;
    const duration = this.getBuffer(this.audioId)?.duration ?? Infinity;
    return Math.min(duration, this.offset + (this.ctx.currentTime - this.startedAt));
  }
}
