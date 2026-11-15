// Upgrades older saved projects, step by step, to the current shape (PLAN.md §7.3).
export const CURRENT_SCHEMA_VERSION = 1;

type Migration = (project: Record<string, unknown>) => Record<string, unknown>;

/** MIGRATIONS[n] upgrades a version-n project to version n+1. (None yet: version 1 is the first.) */
const MIGRATIONS: Record<number, Migration> = {};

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
