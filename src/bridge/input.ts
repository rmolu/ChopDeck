// Trigger sources (PLAN.md §6.6). Every held key or pointer owns exactly one trigger ID, so each
// note-off is paired with its own note-on and nothing can get stuck.
export class TriggerMap {
  private held = new Map<string, number>();

  /** Start a trigger for this source. A second "down" from a source that is already held is ignored. */
  down(source: string, start: () => number): boolean {
    if (this.held.has(source)) return false;
    this.held.set(source, start());
    return true;
  }

  /** End this source's trigger. An "up" with no matching "down" is ignored. */
  up(source: string, end: (triggerId: number) => void): boolean {
    const id = this.held.get(source);
    if (id === undefined) return false;
    this.held.delete(source);
    end(id);
    return true;
  }

  /** Window lost focus, tab hidden, Cmd/Ctrl pressed…: end everything that is held, right now. */
  releaseAll(end: (triggerId: number) => void): number {
    const ids = [...this.held.values()];
    this.held.clear();
    ids.forEach(end);
    return ids.length;
  }

  /** Forget everything without ending it (the engine already silenced it). */
  clear(): void {
    this.held.clear();
  }

  get size(): number {
    return this.held.size;
  }
}
