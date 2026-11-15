// audioId -> decoded AudioBuffer, with memory accounting (PLAN.md §9).
import { MEMORY_BUDGET_BYTES } from './constants';

export const decodedBytes = (b: { length: number; numberOfChannels: number }): number =>
  b.length * b.numberOfChannels * 4;

export class BufferRegistry {
  private map = new Map<string, AudioBuffer>();
  private used = 0;

  get(id: string): AudioBuffer | undefined {
    return this.map.get(id);
  }

  has(id: string): boolean {
    return this.map.has(id);
  }

  set(id: string, buffer: AudioBuffer): void {
    this.release(id);
    this.map.set(id, buffer);
    this.used += decodedBytes(buffer);
  }

  release(id: string): void {
    const old = this.map.get(id);
    if (!old) return;
    this.used -= decodedBytes(old);
    this.map.delete(id);
  }

  /** An upload needs 1.5x its decoded size free (the extra covers temporary analysis copies). */
  canFit(newDecodedBytes: number): boolean {
    return this.used + newDecodedBytes * 1.5 <= MEMORY_BUDGET_BYTES;
  }

  ids(): string[] {
    return [...this.map.keys()];
  }

  usage(): { usedBytes: number; budgetBytes: number } {
    return { usedBytes: this.used, budgetBytes: MEMORY_BUDGET_BYTES };
  }
}
