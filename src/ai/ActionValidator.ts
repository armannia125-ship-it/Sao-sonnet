import type { ActivityType, Human, WorldState } from '../core/types';
import { BUILDINGS, TECH_BY_ID } from '../core/data';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { know, prereqsMet } from '../civilization/KnowledgeTransfer';
import type { SimCache } from '../simulation/SimCache';
import { emptyInfo } from '../simulation/SimCache';

// The world engine — never the AI — decides whether an action is possible. Both the local brain and the LLM go through this.
export interface Action { type: ActivityType; target?: string }
export interface Verdict { ok: boolean; reason?: string }
export const ACTIVITY_TYPES: ActivityType[] = ['idle', 'sleep', 'forage', 'hunt', 'fish', 'fetch_water', 'gather_wood', 'gather_stone', 'build', 'craft', 'farm', 'rest', 'socialize', 'explore', 'expedition', 'tend_child', 'tend_sick', 'teach', 'learn', 'play', 'research', 'govern', 'trade', 'being_cared'];
const ok = (): Verdict => ({ ok: true });
const no = (reason: string): Verdict => ({ ok: false, reason });
const LOC_ACTS: ActivityType[] = ['forage', 'hunt', 'fish', 'fetch_water', 'gather_wood', 'gather_stone', 'explore'];

export function validateAction(s: WorldState, h: Human, a: Action, cache?: SimCache): Verdict {
  if (h.status !== 'alive') return no('dead');
  if (!ACTIVITY_TYPES.includes(a.type)) return no('unknown_action');
  if (h.away) return no('away');
  const age = (s.time - h.birthTime) / DAYS_PER_YEAR;
  const t = a.type;
  if (age < 2 && t !== 'being_cared' && t !== 'sleep') return no('too_young');
  if (age < 6 && !['being_cared', 'play', 'rest', 'sleep', 'learn', 'idle', 'socialize'].includes(t)) return no('too_young');
  if (age < 12 && !['play', 'learn', 'rest', 'sleep', 'socialize', 'idle', 'being_cared', 'forage'].includes(t)) return no('too_young');
  if (age < 16 && ['hunt', 'explore', 'expedition', 'govern', 'trade', 'gather_stone'].includes(t)) return no('too_young');
  if (age < 12 && t === 'forage' && h.locationId !== 'loc_camp' && a.target && a.target !== 'loc_camp') return no('too_dangerous_for_child');
  if (h.body.pregnancy && h.body.pregnancy.trimester >= 3 && ['hunt', 'expedition', 'explore', 'gather_stone', 'build'].includes(t)) return no('pregnancy');
  if (h.body.health < 20 && !['rest', 'sleep', 'being_cared', 'socialize', 'idle', 'play'].includes(t)) return no('too_weak');
  const st = s.settlements[h.settlementId];
  const info = cache?.bySettlement.get(h.settlementId) ?? emptyInfo(h.settlementId);
  if (LOC_ACTS.includes(t)) {
    const loc = a.target ? s.locations[a.target] : undefined;
    if (!loc) return no('no_target');
    if (t !== 'explore') { if (!loc.discovered || !h.beliefs[loc.id]) return no('place_unknown'); } else if (loc.discovered && h.beliefs[loc.id]) return no('already_known');
    if (loc.distanceDays > 1.3 && st && st.locationId !== loc.id) return no('too_far_for_a_day');
    if (t === 'fish' && !(loc.fauna.fish > 3)) return no('no_fish');
    if (t === 'gather_stone' && loc.stone < 5) return no('no_stone');
    if (t === 'hunt' && !((loc.fauna.deer || 0) + (loc.fauna.hare || 0) > 1)) return no('no_game');
    if (t === 'fetch_water' && loc.water < 0.05) return no('no_water');
    if (t === 'gather_stone' && know(h, 'stone_tools') < 0.1 && (st?.stock.tools ?? 0) < 1) return no('no_tools');
    return ok();
  }
  switch (t) {
    case 'build': {
      const b = a.target ? s.buildings[a.target] : undefined;
      if (!b || b.builtAt !== null) return no('no_project');
      if (b.settlementId !== h.settlementId) return no('other_settlement');
      const def = BUILDINGS[b.type]; if (def.tech && know(h, def.tech) < 0.15) return no('lacks_knowledge');
      const missingW = b.need.wood - b.have.wood, missingS = b.need.stone - b.have.stone;
      if ((missingW > 0.5 && (st?.stock.wood ?? 0) < Math.min(missingW, 3)) || (missingS > 0.5 && (st?.stock.stone ?? 0) < Math.min(missingS, 3))) return no('lacks_materials');
      return ok();
    }
    case 'craft': if (know(h, 'stone_tools') < 0.2 && know(h, 'weaving') < 0.2 && know(h, 'pottery') < 0.2) return no('lacks_knowledge'); if ((st?.stock.wood ?? 0) < 2 || (st?.stock.stone ?? 0) < 1) return no('lacks_materials'); return ok();
    case 'farm': { const b = a.target ? s.buildings[a.target] : undefined; if (!b || b.type !== 'farm' || b.builtAt === null) return no('no_farm'); if (know(h, 'plant_cultivation') < 0.25) return no('lacks_knowledge'); return ok(); }
    case 'tend_child': { const c = a.target ? s.humans[a.target] : undefined; if (!c || c.status !== 'alive' || (s.time - c.birthTime) / DAYS_PER_YEAR >= 12) return no('no_child'); if (c.settlementId !== h.settlementId) return no('other_settlement'); return ok(); }
    case 'tend_sick': { const c = a.target ? s.humans[a.target] : undefined; if (!c || c.status !== 'alive' || !c.body.conditions.length || c.id === h.id) return no('no_patient'); return ok(); }
    case 'teach': { const l = a.target ? s.humans[a.target] : undefined; if (!l || l.status !== 'alive' || l.settlementId !== h.settlementId) return no('no_learner'); return ok(); }
    case 'learn': { const tch = a.target ? s.humans[a.target] : undefined; if (!tch || tch.status !== 'alive') return no('no_teacher'); return ok(); }
    case 'research': { if (age < 14) return no('too_young'); if (!researchCandidates(s, h).length) return no('nothing_to_research'); return ok(); }
    case 'expedition': {
      if (age < 18 || age > 58) return no('unfit'); const sector = Number(a.target);
      if (!(sector >= 0 && sector <= 7)) return no('no_sector');
      if (h.body.health < 70 || h.body.nutrition < 55) return no('unfit');
      if ((st?.stock.food ?? 0) < expeditionProvisions(s, sector)) return no('lacks_provisions');
      return ok();
    }
    case 'govern': return info.pop >= 4 ? ok() : no('too_small');
    case 'trade': return Object.values(s.remote).some((r) => r.discovered && r.relation > -0.2) && (st?.stock.food ?? 0) > 40 ? ok() : no('no_trade_partner');
    default: return ok();
  }
}
export function expeditionProvisions(s: WorldState, sector: number): number {
  const r = s.exploration[sector] ?? 0; return Math.ceil((r + 15) * 2.2 * 1.0) + 10;
}
export function researchCandidates(s: WorldState, h: Human): string[] {
  const out: string[] = [];
  for (const id in TECH_BY_ID) { if (s.tech.discovered[id] && !s.tech.forgotten[id]) continue; if (know(h, id) >= 0.3) continue; if (prereqsMet(h, id, 0.4)) out.push(id); }
  return out;
}

// ---- AI output schema validation (strict, hand-written; no unknown fields are ever trusted) ----
export interface AIDecision {
  characterId: string; currentSituation: string; reasoningSummary: string; proposedGoals: string[];
  proposedAction: { type: string; target?: string }; emotionalState: Record<string, number>;
  memoryCandidates: { summary: string; importance: number }[]; utterance?: string;
}
const EMO_MAP: Record<string, string> = { fear: 'fear', stress: 'anxiety', anxiety: 'anxiety', curiosity: 'interest', interest: 'interest', joy: 'joy', sadness: 'sadness', anger: 'anger', trust: 'trust', loneliness: 'loneliness', contentment: 'contentment' };
export function parseAIJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON object in response');
  return JSON.parse(m[0]);
}
export function validateAIDecision(raw: unknown, expectedId: string, allowedTypes: string[]): { ok: true; value: AIDecision } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'not_object' };
  const r = raw as Record<string, any>;
  if (r.characterId !== expectedId) return { ok: false, error: 'characterId_mismatch' };
  const pa = r.proposedAction; if (!pa || typeof pa.type !== 'string') return { ok: false, error: 'missing_action' };
  if (!allowedTypes.includes(pa.type)) return { ok: false, error: 'action_not_allowed:' + pa.type };
  if (pa.target !== undefined && typeof pa.target !== 'string') return { ok: false, error: 'bad_target' };
  const goals = Array.isArray(r.proposedGoals) ? r.proposedGoals.filter((g: unknown) => typeof g === 'string' && /^[a-z_]{3,40}$/.test(g)).slice(0, 4) : [];
  const emo: Record<string, number> = {};
  if (r.emotionalState && typeof r.emotionalState === 'object') for (const [k, v] of Object.entries(r.emotionalState)) { const key = EMO_MAP[k]; if (key && typeof v === 'number' && isFinite(v)) emo[key] = Math.max(0, Math.min(1, v)); }
  const mem = Array.isArray(r.memoryCandidates) ? r.memoryCandidates.filter((m: any) => m && typeof m.summary === 'string' && typeof m.importance === 'number').slice(0, 2).map((m: any) => ({ summary: String(m.summary).slice(0, 160), importance: Math.max(0, Math.min(0.8, m.importance)) })) : [];
  return { ok: true, value: { characterId: r.characterId, currentSituation: String(r.currentSituation ?? '').slice(0, 60), reasoningSummary: String(r.reasoningSummary ?? '').slice(0, 300), proposedGoals: goals, proposedAction: { type: pa.type, target: pa.target }, emotionalState: emo, memoryCandidates: mem, utterance: typeof r.utterance === 'string' ? r.utterance.slice(0, 140) : undefined } };
}
