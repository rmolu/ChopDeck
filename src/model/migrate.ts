// Upgrades older saved projects, step by step, to the current shape (PLAN.md §7.3).
export const CURRENT_SCHEMA_VERSION = 2;

type Migration = (project: Record<string, unknown>) => Record<string, unknown>;

const OLD_GRIDS: Record<string, string> = { '1/8': 'b/2', '1/16': 'b/4', '1/32': 's/2', '1/3': 'b/3', '1/6': 'b/6' };

/**
 * Version 1 -> 2: patterns grow from one bar to four. The old bar is written into bars 1 and 2 and
 * "repeat the first two bars" is on, so every project sounds exactly as it did. Grid names change.
 */
const toV2: Migration = (p) => {
  const channels = Array.isArray(p.channels)
    ? p.channels.map((ch) => {
        if (typeof ch !== 'object' || ch === null) return ch;
        const c = ch as Record<string, unknown>;
        const patterns = (typeof c.patterns === 'object' && c.patterns !== null ? c.patterns : {}) as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const [id, notes] of Object.entries(patterns)) {
          out[id] = Array.isArray(notes)
            ? [...notes, ...notes.map((n) => (typeof n === 'object' && n !== null ? { ...n, id: `${(n as { id: string }).id}~2`, step: (n as { step: number }).step + 16 } : n))]
            : notes;
        }
        return { ...c, patterns: out };
      })
    : p.channels;
  return { ...p, schemaVersion: 2, channels, repeatHalf: true, quantize: OLD_GRIDS[p.quantize as string] ?? p.quantize };
};

/** MIGRATIONS[n] upgrades a version-n project to version n+1. */
const MIGRATIONS: Record<number, Migration> = { 1: toV2 };

export type MigrateResult = { ok: true; data: Record<string, unknown> } | { ok: false; reason: 'newer' | 'invalid' };

export function migrate(raw: unknown): MigrateResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, reason: 'invalid' };
  let data = raw as Record<string, unknown>;
  const found = data.schemaVersion;
  if (typeof found !== 'number' || !Number.isInteger(found) || found < 1) return { ok: false, reason: 'invalid' };
  let version: number = found;
  // Made by a newer ChopDeck: refuse, never guess, never overwrite.
  if (version > CURRENT_SCHEMA_VERSION) return { ok: false, reason: 'newer' };
  while (version < CURRENT_SCHEMA_VERSION) {
    const step: Migration | undefined = MIGRATIONS[version];
    if (!step) return { ok: false, reason: 'invalid' };
    data = step(data);
    version = data.schemaVersion as number;
  }
  return { ok: true, data };
}
