import type { Human, WorldState } from '../core/types';
import { TECHS, TECH_BY_ID } from '../core/data';
import { Rng, clamp } from '../core/rng';
import { DAYS_PER_YEAR } from '../core/WorldClock';

// Knowledge lives in people. A settlement "has" a technique only while living carriers exist (or records keep it).
const cache = new WeakMap<WorldState, { t: number; m: Map<string, Record<string, number>> }>();
export function invalidateKnowledge(s: WorldState) { cache.delete(s); }
function build(s: WorldState) {
  const m = new Map<string, Record<string, number>>();
  for (const k in s.humans) {
    const h = s.humans[k]; if (h.status !== 'alive') continue;
    const rec = m.get(h.settlementId) || {}; m.set(h.settlementId, rec);
    for (const t in h.knowledge) { const v = h.knowledge[t] * (h.away ? 0.5 : 1); if (v > (rec[t] || 0)) rec[t] = v; }
  }
  return m;
}
export function settlementKnowMap(s: WorldState, sid: string): Record<string, number> {
  let c = cache.get(s);
  if (!c || s.time - c.t > 2 || s.time < c.t) { c = { t: s.time, m: build(s) }; cache.set(s, c); }
  return c.m.get(sid) || {};
}
export function settlementKnow(s: WorldState, sid: string, tech: string): number { return settlementKnowMap(s, sid)[tech] || 0; }
export const know = (h: Human, tech: string) => h.knowledge[tech] || 0;
export function prereqsMet(h: Human, tech: string, min = 0.25): boolean {
  const d = TECH_BY_ID[tech]; if (!d) return false; return d.prereq.every((p) => know(h, p) >= min);
}
export function bestTeachable(teacher: Human, learner: Human): { tech: string; gap: number } | null {
  let best: { tech: string; gap: number } | null = null;
  for (const t of TECHS) {
    const tl = know(teacher, t.id); if (tl < 0.4) continue;
    const gap = tl - know(learner, t.id);
    if (gap < 0.08 || !prereqsMet(learner, t.id, 0.2)) continue;
    if (!best || gap > best.gap) best = { tech: t.id, gap };
  }
  return best;
}
/** Teaching / learning-by-observation over `dt` days. Returns learned tech id (or null). */
export function transfer(s: WorldState, r: Rng, teacher: Human, learner: Human, dt: number, quality = 1): string | null {
  const pick = bestTeachable(teacher, learner); if (!pick) return null;
  const ageL = (s.time - learner.birthTime) / DAYS_PER_YEAR;
  const rel = learner.relationships[teacher.id];
  const trust = rel ? 0.5 + 0.5 * rel.trust : 0.5;
  const ageF = ageL < 18 ? 1.3 : ageL < 40 ? 1 : 0.7;
  const tl = know(teacher, pick.tech);
  const rate = 0.0045 * (0.4 + learner.cognition.learning) * (0.5 + teacher.behavior.patience * 0.5 + teacher.behavior.empathy * 0.3) * trust * ageF * quality;
  const before = know(learner, pick.tech);
  const gain = rate * dt * (1 - before / Math.max(0.1, tl)) * (1 + 0.3 * r.next());
  learner.knowledge[pick.tech] = clamp(before + Math.max(0, gain), 0, Math.min(0.95, tl * 0.97));
  if (rel) rel.trust = clamp(rel.trust + 0.0004 * dt);
  return pick.tech;
}
export function practice(h: Human, tech: string, dt: number, rate = 0.0006) {
  const k = h.knowledge[tech]; if (k === undefined || k <= 0) return;
  h.knowledge[tech] = clamp(k + rate * dt * (0.4 + h.cognition.learning) * (1 - k), 0, 1);
}
export function skillGain(h: Human, skill: string, dt: number, rate = 0.0012) {
  const k = h.skills[skill] || 0; h.skills[skill] = clamp(k + rate * dt * (0.4 + h.cognition.learning) * (1 - k), 0, 1);
}
export function knowledgeCarriers(s: WorldState, tech: string): Human[] {
  const out: Human[] = []; for (const k in s.humans) { const h = s.humans[k]; if (h.status === 'alive' && (h.knowledge[tech] || 0) >= 0.3) out.push(h); } return out;
}
