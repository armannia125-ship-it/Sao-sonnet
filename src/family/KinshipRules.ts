import type { Human, WorldState } from '../core/types';

// Pedigree-based kinship coefficient (phi) and inbreeding coefficient (F). Used to block close-kin reproduction.
const caches = new WeakMap<WorldState, Map<string, number>>();
function cacheOf(s: WorldState) {
  let c = caches.get(s);
  if (!c) { c = new Map(); caches.set(s, c); }
  if (c.size > 150000) c.clear();
  return c;
}
export function kinship(s: WorldState, a: string, b: string): number {
  const cache = cacheOf(s);
  const rec = (x: string, y: string): number => {
    if (!x || !y) return 0;
    const hx = s.humans[x], hy = s.humans[y];
    if (!hx || !hy) return 0;
    if (x === y) return 0.5 * (1 + F(x));
    const key = x < y ? `${x}|${y}` : `${y}|${x}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    // expand the more recently born (descendants cannot be ancestors of older people)
    let younger = hx, other = y;
    if (hy.birthTime > hx.birthTime || (hy.birthTime === hx.birthTime && hy.id > hx.id)) { younger = hy; other = x; }
    const m = younger.motherId, f = younger.fatherId;
    const v = 0.5 * ((m ? rec(m, other) : 0) + (f ? rec(f, other) : 0));
    cache.set(key, v);
    return v;
  };
  const F = (id: string): number => {
    const h = s.humans[id];
    if (!h || !h.motherId || !h.fatherId) return 0;
    return rec(h.motherId, h.fatherId);
  };
  return rec(a, b);
}
export function inbreeding(s: WorldState, id: string): number {
  const h = s.humans[id];
  if (!h || !h.motherId || !h.fatherId) return 0;
  return kinship(s, h.motherId, h.fatherId);
}
export interface MateCheck { ok: boolean; phi: number; reason?: string }
export function mateCheck(s: WorldState, a: Human, b: Human): MateCheck {
  if (a.id === b.id) return { ok: false, phi: 0.5, reason: 'self' };
  const phi = kinship(s, a.id, b.id);
  if (phi >= s.settings.kinBlock) return { ok: false, phi, reason: 'close_kin' };
  return { ok: true, phi };
}
function ancestorsDepth(s: WorldState, id: string, maxDepth = 8): Map<string, number> {
  const m = new Map<string, number>([[id, 0]]);
  let frontier = [id];
  for (let d = 1; d <= maxDepth; d++) {
    const nx: string[] = [];
    for (const x of frontier) {
      const h = s.humans[x]; if (!h) continue;
      for (const p of [h.motherId, h.fatherId]) if (p && !m.has(p)) { m.set(p, d); nx.push(p); }
    }
    frontier = nx;
  }
  return m;
}
/** Human-readable family relation of `b` relative to `a` (b is a's ...). */
export function relationLabel(s: WorldState, a: string, b: string): string {
  if (a === b) return 'خودش';
  const A = s.humans[a], B = s.humans[b];
  if (!A || !B) return 'ناشناس';
  if (A.partnerIds.includes(b)) return 'همسر / شریک زندگی';
  const aa = ancestorsDepth(s, a), bb = ancestorsDepth(s, b);
  let best: { da: number; db: number } | null = null;
  for (const [id, da] of aa) { const db = bb.get(id); if (db !== undefined && (!best || da + db < best.da + best.db)) best = { da, db }; }
  if (!best) return B.partnerIds.some((p) => A.childrenIds.includes(p)) ? 'همسر فرزند' : 'غیرخویشاوند';
  const { da, db } = best; const male = B.sex === 'male';
  if (da === 0) return db === 1 ? (male ? 'پدر' : 'مادر') : db === 2 ? (male ? 'پدربزرگ' : 'مادربزرگ') : `جد (${db} نسل)`;
  if (db === 0) return da === 1 ? (male ? 'پسر' : 'دختر') : da === 2 ? (male ? 'نوه‌ی پسری' : 'نوه‌ی دختری') : `نواده (${da} نسل)`;
  if (da === 1 && db === 1) {
    const half = !(A.motherId && A.motherId === B.motherId && A.fatherId && A.fatherId === B.fatherId);
    return (half ? 'ناتنی • ' : '') + (male ? 'برادر' : 'خواهر');
  }
  if (da === 1 && db === 2) return male ? 'عمو/دایی' : 'عمه/خاله';
  if (da === 2 && db === 1) return male ? 'برادرزاده/خواهرزاده (پسر)' : 'برادرزاده/خواهرزاده (دختر)';
  if (da === 2 && db === 2) return 'پسرعمو/دخترعمو (هم‌نیا)';
  return `خویشاوند (فاصله ${da + db})`;
}
export function livingKin(s: WorldState, id: string): Human[] {
  const out: Human[] = [];
  for (const h of Object.values(s.humans)) if (h.status === 'alive' && h.id !== id && kinship(s, id, h.id) >= 0.06) out.push(h);
  return out;
}
