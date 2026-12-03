import type { ChronicleEntry, WorldState } from '../core/types';
import { yearOf } from '../core/WorldClock';

// Permanent world chronicle. Minor entries get compacted into annual summaries; significant ones stay forever.
export interface ChronicleInput {
  category: string; kind: string; title: string; text: string; locationId?: string; actors?: string[];
  cause: string; consequence?: string; significance: number; time?: number;
}
const MAX_ENTRIES = 6000;

export function record(s: WorldState, e: ChronicleInput, ctx?: { events?: { emit: (t: string, p?: any) => void } }): ChronicleEntry {
  const time = e.time ?? s.time;
  const actors = e.actors ?? [];
  const familyIds = Array.from(new Set(actors.map((a) => s.humans[a]?.familyId).filter(Boolean) as string[]));
  const gen = actors.length ? Math.max(...actors.map((a) => s.humans[a]?.generation ?? 0)) : undefined;
  const entry: ChronicleEntry = {
    id: ++s.nextChronicleId, time, category: e.category, kind: e.kind, title: e.title, text: e.text,
    locationId: e.locationId, actors, familyIds, cause: e.cause, consequence: e.consequence, significance: e.significance, generation: gen,
  };
  s.chronicle.push(entry);
  const y = yearOf(time);
  const a = (s.annals[y] ||= {});
  a[e.category] = (a[e.category] || 0) + 1;
  if (s.chronicle.length > MAX_ENTRIES) compact(s);
  ctx?.events?.emit('chronicle', entry);
  return entry;
}
export function hasFirst(s: WorldState, kind: string): boolean { return s.chronicle.some((c) => c.kind === kind); }
/** Records a "first ever" milestone exactly once. */
export function recordFirst(s: WorldState, kind: string, e: ChronicleInput, ctx?: any): boolean {
  if (hasFirst(s, kind)) return false;
  record(s, { ...e, kind, significance: Math.max(e.significance, 0.8) }, ctx);
  return true;
}
function compact(s: WorldState) {
  // drop the oldest low-significance entries (they remain counted in annals)
  const cut = s.chronicle.length - Math.floor(MAX_ENTRIES * 0.8);
  let removed = 0;
  s.chronicle = s.chronicle.filter((c) => { if (removed < cut && c.significance < 0.45) { removed++; return false; } return true; });
}
export function filterChronicle(s: WorldState, f: { category?: string; year?: number; generation?: number; familyId?: string; locationId?: string; minSig?: number; q?: string }) {
  return s.chronicle.filter((c) =>
    (!f.category || c.category === f.category) && (f.year === undefined || yearOf(c.time) === f.year) &&
    (f.generation === undefined || c.generation === f.generation) && (!f.familyId || c.familyIds.includes(f.familyId)) &&
    (!f.locationId || c.locationId === f.locationId) && (f.minSig === undefined || c.significance >= f.minSig) &&
    (!f.q || c.title.includes(f.q) || c.text.includes(f.q)));
}
