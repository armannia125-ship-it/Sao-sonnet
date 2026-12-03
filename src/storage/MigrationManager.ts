import type { WorldState } from '../core/types';

// Versioned data model + migrations for old saves.
export const WORLD_STATE_VERSION = 1;
type Mig = (s: any) => any;
const MIGRATIONS: Record<number, Mig> = {
  // 0 -> 1 example: add fields introduced in v1
  0: (s) => { s.annals ||= {}; s.conversations ||= []; s.exploration ||= [0, 0, 0, 0, 0, 0, 0, 0]; s.version = 1; return s; },
};
export function migrate(raw: any): WorldState {
  let s = raw; let v = s.version ?? 0;
  if (v > WORLD_STATE_VERSION) throw new Error(`نسخهٔ ذخیره (${v}) از نسخهٔ برنامه (${WORLD_STATE_VERSION}) جدیدتر است`);
  while (v < WORLD_STATE_VERSION) { const m = MIGRATIONS[v]; if (!m) throw new Error('migration missing for v' + v); s = m(s); v = s.version; }
  return s as WorldState;
}
/** Structural validation for imported/loaded files (never trust external JSON). */
export function validateWorld(s: any): { ok: boolean; error?: string } {
  if (!s || typeof s !== 'object') return { ok: false, error: 'فایل معتبر نیست' };
  for (const k of ['humans', 'locations', 'settlements', 'events', 'chronicle', 'weather', 'tech', 'culture', 'languages']) if (!(k in s)) return { ok: false, error: `فیلد ${k} وجود ندارد` };
  if (typeof s.time !== 'number' || !isFinite(s.time)) return { ok: false, error: 'زمان جهان نامعتبر است' };
  if (!Array.isArray(s.events)) return { ok: false, error: 'رویدادها نامعتبرند' };
  for (const h of Object.values<any>(s.humans)) if (!h || typeof h.id !== 'string' || typeof h.birthTime !== 'number' || !h.body) return { ok: false, error: 'پروندهٔ انسان نامعتبر است' };
  return { ok: true };
}
