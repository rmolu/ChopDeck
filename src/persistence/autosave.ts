// When "All changes saved" may appear (PLAN.md §8.2). It is only shown when it is true:
// the database confirmed a write that contains the LATEST revision, and no audio write is pending.
import type { Project } from '../model/schema';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'error';

export interface SaveDeps {
  write(rev: number, project: Project): Promise<void>;
  onState(state: SaveState): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  debounceMs?: number;
  retryMs?: number;
}

export class SaveMachine {
  state: SaveState = 'saved';
  private latestRev: number;
  private savedRev: number;
  private latest: Project | null = null;
  private writing = false;
  private failed = false;
  private audioPending = 0;
  private timer: unknown = null;
  private readonly debounceMs: number;
  private readonly retryMs: number;

  constructor(private deps: SaveDeps, initialRev: number) {
    this.latestRev = initialRev;
    this.savedRev = initialRev;
    this.debounceMs = deps.debounceMs ?? 300;
    this.retryMs = deps.retryMs ?? 10_000;
  }

  /** The project changed. (A change also triggers an immediate retry after a failure.) */
  change(rev: number, project: Project): void {
    this.latestRev = rev;
    this.latest = project;
    this.refresh();
    this.schedule(this.debounceMs);
  }

  audioWriteStarted(): void {
    this.audioPending++;
    this.refresh();
  }

  /** (If the audio write failed, the song is simply not added; the project itself is unaffected.) */
  audioWriteFinished(): void {
    this.audioPending = Math.max(0, this.audioPending - 1);
    this.refresh();
  }

  /** Write now (used before a backup or a restore). Resolves when nothing is left to write, or on failure. */
  async flush(): Promise<void> {
    this.cancelTimer();
    await this.run();
  }

  private schedule(ms: number): void {
    this.cancelTimer();
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      void this.run();
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (this.writing) return;
    while (this.latest && this.savedRev !== this.latestRev) {
      const rev = this.latestRev;
      this.writing = true;
      this.refresh();
      let ok = true;
      try {
        await this.deps.write(rev, this.latest);
      } catch {
        ok = false;
      }
      this.writing = false;
      if (!ok) {
        this.failed = true;
        this.refresh();
        this.schedule(this.retryMs); // retry every 10 s (and on each change)
        return;
      }
      this.savedRev = rev;
      this.failed = false;
    }
    this.refresh();
  }

  private refresh(): void {
    const next: SaveState = this.failed
      ? 'error'
      : this.writing
        ? 'saving'
        : this.savedRev === this.latestRev && this.audioPending === 0
          ? 'saved'
          : 'unsaved';
    if (next !== this.state) {
      this.state = next;
      this.deps.onState(next);
    }
  }
}
