import type { Human, Location, WorldState } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { DAYS_PER_YEAR, toWorldTime } from '../core/WorldClock';
import type { SimCache } from '../simulation/SimCache';
import { emptyInfo } from '../simulation/SimCache';
import { validateAction, type Action, expeditionProvisions } from './ActionValidator';
import { know, bestTeachable } from '../civilization/KnowledgeTransfer';
import { foodAvailable, foodCapacity } from '../world/Ecosystem';

// Local autonomous brain: utility-based decision under need conflict & responsibility. Used for everyone by default
// and as a graceful fallback whenever the LLM is unavailable. Characters decide from their *beliefs*, not world truth.
export let lastValid: { type: string; target?: string; why: string }[] = [];
interface Cand { a: Action; u: number; why: string }
const sk = (h: Human, k: string) => 0.55 + 0.9 * (h.skills[k] || 0);

export function matePressure(s: WorldState): number {
  return s.culture.counters.matePressure ? clamp(s.culture.counters.matePressure / 100) : 0;
}
export function decide(s: WorldState, r: Rng, h: Human, cache: SimCache): { action: Action; why: string } {
  const age = (s.time - h.birthTime) / DAYS_PER_YEAR;
  if (age < 2) return { action: { type: 'being_cared' }, why: 'نوزاد به مراقبت نیاز دارد' };
  const st = s.settlements[h.settlementId];
  const info = cache.bySettlement.get(h.settlementId) ?? emptyInfo(h.settlementId);
  const N = h.needs, B = h.behavior, P = h.personality;
  const season = toWorldTime(s.time).seasonIndex;
  const cands: Cand[] = [];
  const add = (type: Action['type'], target: string | undefined, u: number, why: string) => cands.push({ a: { type, target }, u, why });

  // --- children & adolescents ---
  if (age < 12) {
    const parent = [h.motherId, h.fatherId, h.guardianId].map((id) => (id ? s.humans[id] : undefined)).find((p) => p && p.status === 'alive' && p.settlementId === h.settlementId);
    add('play', undefined, 0.55 + 0.2 * B.curiosity + (age < 5 ? 0.1 : 0), 'کودک بازی و کاوش می‌کند');
    if (parent && age >= 2) add('learn', parent.id, 0.35 + 0.35 * h.cognition.learning + (bestTeachable(parent, h) ? 0.15 : -0.2), 'از والد یاد می‌گیرد');
    if (age < 5) add('being_cared', undefined, 0.4 + (1 - h.body.care) * 0.6, 'به مراقبت نیاز دارد');
    add('rest', undefined, (1 - N.rest) * 1.1 + (1 - N.sleep) * 0.5, 'خسته است');
    add('socialize', undefined, (1 - N.social) * 0.6, 'با دیگران بودن');
    if (age >= 8 && N.food < 0.55) { const L = bestForage(s, h); if (L) add('forage', L.id, 0.5 + (1 - N.food), 'گرسنه است و کمک می‌کند'); }
    return pick(s, r, h, cands, cache, 0.12);
  }

  // --- adults & adolescents ---
  const pop = Math.max(1, info.pop); const foodDays = info.foodPerCapita;
  const wantDays = season === 2 ? 34 : season === 3 ? 28 : season === 1 ? 20 : 14;
  const foodPressure = clamp(1 - foodDays / wantDays);
  const urgentHunger = N.food < 0.3 ? 1.4 : 1;
  const foodWant = Math.max((1 - N.food) * 1.25, Math.pow(foodPressure, 0.7) * 1.1) * urgentHunger * (s.time < (s.culture.counters.focus_food_until ?? 0) ? 1.2 : 1);
  const work = age < 16 ? 0.7 : 1;
  const known: Location[] = Object.keys(h.beliefs).map((id) => s.locations[id]).filter((l) => l && l.discovered && (l.distanceDays <= 1.3 || l.id === st?.locationId));
  for (const L of known) {
    const b = h.beliefs[L.id]; const dist = 1 - 0.25 * Math.min(1, L.distanceDays);
    const risk = b.danger * B.threatSensitivity * 0.7;
    const stale = clamp((s.time - b.seen) / 365) * 0.05;
    const crowd = 0.1 * info.members.filter((m) => m.id !== h.id && m.target === L.id && m.activity === 'forage').length;
    add('forage', L.id, foodWant * (0.08 + 0.92 * Math.min(1, b.food * 1.6)) * sk(h, 'forage') * dist * (1 - risk) * work + stale - crowd, `خوراک در ${L.name} (باور: ${(b.food * 100).toFixed(0)}٪)`);
    if (age >= 16) {
      if (['forest', 'meadow', 'valley', 'hill', 'camp'].includes(L.kind)) add('hunt', L.id, foodWant * 0.8 * sk(h, 'hunt') * (0.5 + 0.6 * B.riskTaking) * (know(h, 'hunting_spears') > 0.2 ? 1 : 0.55) * (1 - risk * 0.8) * dist, `شکار در ${L.name}`);
      if (['river', 'lake', 'coast'].includes(L.kind)) add('fish', L.id, foodWant * 0.7 * sk(h, 'fish') * dist, `ماهیگیری در ${L.name}`);
      const woodNeed = clamp(((st?.stock.wood ?? 0) < 6 + pop * 3 ? 1 : 0.2) * (info.projects.length ? 1 : 0.5) * (1 - (st?.stock.wood ?? 0) / (30 + pop * 6)));
      add('gather_wood', L.id, 0.75 * woodNeed * (0.25 + 0.75 * b.wood) * sk(h, 'gather_wood') * (0.6 + 0.4 * P.conscientiousness) * (1 - risk), `چوب از ${L.name}`);
      const stoneNeed = clamp((info.projects.some((p) => p.need.stone > p.have.stone) || (st?.stock.tools ?? 0) < pop * 0.5 ? 1 : 0.15) * (1 - (st?.stock.stone ?? 0) / (25 + pop * 4)));
      add('gather_stone', L.id, 0.6 * stoneNeed * (0.2 + 0.8 * b.stone) * sk(h, 'gather_stone') * (1 - risk), `سنگ از ${L.name}`);
    }
    if (N.water < 0.6 && L.water > 0.4 && ['river', 'lake', 'camp', 'valley'].includes(L.kind)) add('fetch_water', L.id, (1 - N.water) * 1.1 * dist, 'آب‌آوردن');
  }
  // exploration: curiosity, scarcity of resources and mates push people outward
  if (age >= 16) {
    const unk = Object.values(s.locations).filter((l) => l.distanceDays <= 1.3 && !h.beliefs[l.id]).sort((a, b) => a.distanceDays - b.distanceDays)[0];
    const bestFoodBelief = known.reduce((m, l) => Math.max(m, h.beliefs[l.id].food), 0);
    const scarcity = Math.max(foodPressure * 0.4 * (1 - bestFoodBelief), matePressure(s) * 0.5);
    if (unk) add('explore', unk.id, 0.12 + 0.45 * B.curiosity + 0.12 * B.riskTaking + scarcity - 0.2 * B.threatSensitivity - (info.pop <= 2 ? 0.1 : 0), 'کنجکاوی دربارهٔ مناطق ناشناخته');
    if (age >= 18 && age < 56 && h.body.health > 75) {
      let bestSector = -1, bs = 1e9; for (let i = 0; i < 8; i++) if (s.exploration[i] < bs) { bs = s.exploration[i]; bestSector = i; }
      const allLocalKnown = !unk;
      const recentTrip = h.decisions.some((d) => d.action === 'expedition' && s.time - d.t < 900);
      if (bestSector >= 0 && allLocalKnown && !recentTrip && !info.members.some((m) => m.away) && (st?.stock.food ?? 0) > expeditionProvisions(s, bestSector) + pop * 6) {
        const u = 0.1 + 0.5 * B.curiosity + 0.25 * B.riskTaking + matePressure(s) * 0.7 + clamp(foodPressure * 0.3) - 0.25 * (info.children.length > 2 ? 1 : 0) - 0.25 * B.threatSensitivity - 0.2 * P.neuroticism * 0;
        add('expedition', String(bestSector), u, 'سفر اکتشافی برای یافتن سرزمین‌ها و انسان‌های دیگر');
      }
    }
  }
  // building / crafting / farming
  if (age >= 14) {
    for (const p of info.projects) {
      const shelterNeed = (p.type === 'shelter' || p.type === 'hut' || p.type === 'house') ? clamp(1 - info.shelterFrac) * (season >= 2 ? 1.3 : 0.9) : 0.35;
      add('build', p.id, (0.25 + 0.55 * shelterNeed) * (0.6 + 0.4 * P.conscientiousness) * sk(h, 'build') * work, `ساخت ${p.type}`);
    }
    const toolNeed = clamp(1 - (st?.stock.tools ?? 0) / Math.max(2, pop * 0.7));
    add('craft', undefined, 0.4 * toolNeed * sk(h, 'craft') * (0.6 + 0.6 * h.cognition.creativity), 'ساخت ابزار');
    for (const f of info.farms) {
      const fs = f.farm!; const plantWindow = fs.state === 'fallow' && (season === 0 || season === 1);
      const need = fs.state === 'ready' ? 1.1 : fs.state === 'growing' ? 0.35 + 0.3 * (1 - fs.care) : plantWindow ? 0.8 : 0.05;
      add('farm', f.id, need * (0.4 + 0.6 * foodPressure + 0.2) * sk(h, 'farm') * (0.6 + 0.4 * P.conscientiousness), 'کشاورزی');
    }
  }
  // care for dependants & the sick (responsibility often beats personal wants)
  for (const c of info.children) {
    const ca = (s.time - c.birthTime) / DAYS_PER_YEAR; const demand = ca < 2 ? 1 : ca < 5 ? 0.6 : ca < 8 ? 0.3 : 0.1;
    const parentOf = h.id === c.motherId || h.id === c.fatherId || h.id === c.guardianId;
    const orphaned = ![c.motherId, c.fatherId, c.guardianId].some((id) => id && s.humans[id]?.status === 'alive');
    const kin = parentOf ? 1 : orphaned ? 0.5 : 0.18;
    const sexBias = h.sex === 'female' ? 1.12 : 0.9;
    const deficit = Math.max(clamp(1.1 - c.body.care), 0.4); // caregivers keep a standing duty even when the child seems fine
    const others = info.members.filter((m) => m.id !== h.id && m.activity === 'tend_child' && m.target === c.id).length;
    const share = others >= Math.ceil(demand * 1.1) ? 0.12 : 1; // one caregiver per infant is enough; others are free to provide food
    add('tend_child', c.id, 1.7 * deficit * demand * kin * sexBias * (0.6 + 0.6 * B.empathy) * share, `مراقبت از ${c.name}`);
  }
  for (const p of info.sick) {
    if (p.id === h.id) continue; const sev = p.body.conditions.reduce((a, c) => a + c.severity, 0);
    const close = h.partnerIds.includes(p.id) || p.motherId === h.id || p.fatherId === h.id || h.childrenIds.includes(p.id);
    add('tend_sick', p.id, 0.55 * clamp(sev) * (close ? 1.4 : 0.5) * (0.5 + B.empathy) * (0.7 + 0.5 * know(h, 'herbal_medicine')), `مراقبت از ${p.name} (بیمار)`);
  }
  // teaching & research
  if (age >= 25 || know(h, 'foraging_lore') > 0.5) {
    for (const c of info.members) { if (c.id === h.id) continue; const t = bestTeachable(h, c); if (t) { const cage = (s.time - c.birthTime) / DAYS_PER_YEAR; add('teach', c.id, 0.18 + 0.25 * t.gap + (h.goals.some((g) => g.kind === 'pass_on_knowledge') ? 0.25 : 0) + (cage < 20 ? 0.12 : 0) + 0.1 * B.patience, 'آموزش دانسته‌ها'); break; } }
  }
  if (age >= 14) add('research', undefined, (0.1 + 0.5 * B.curiosity * (0.4 + h.cognition.creativity)) * (1 - 0.5 * foodPressure) * (0.5 + 0.5 * h.cognition.problemSolving), 'آزمایش و پژوهش');
  if (info.pop >= 6 && age >= 18) add('govern', undefined, (st?.governance.leaderId === h.id ? 0.35 : 0.05) + 0.15 * P.extraversion * (st?.governance.form !== 'none' ? 1 : 0), 'سامان‌دادن به جمع');
  if (age >= 18 && info.builtTypes.market) add('trade', undefined, 0.25 + 0.2 * P.extraversion, 'مبادله و تجارت');
  // universal needs
  add('rest', undefined, ((1 - N.rest) * 1.2 + (1 - N.sleep) * 0.9 + (h.body.pregnancy ? 0.15 : 0)) * (h.body.energy > 25 ? 1 - 0.55 * Math.min(1, foodWant) : 1), 'نیاز به استراحت');
  add('socialize', undefined, ((1 - N.social) * 0.85 * (0.45 + P.extraversion) + h.emotions.loneliness * 0.35 + (1 - N.belonging) * 0.2) * (1 - 0.65 * Math.min(1, foodWant)), 'نیاز به معاشرت');
  add('idle', undefined, 0.05, 'بی‌برنامه');

  // goals and values tilt the balance
  for (const g of h.goals) {
    if (g.kind === 'explore_world') for (const c of cands) if (c.a.type === 'explore' || c.a.type === 'expedition') c.u += 0.15 * g.priority;
    if (g.kind === 'build_home_together' || g.kind === 'build_shelter') for (const c of cands) if (c.a.type === 'build') c.u += 0.2 * g.priority;
  }
  return pick(s, r, h, cands, cache, 0.1);
}
function bestForage(s: WorldState, h: Human) {
  let best: Location | undefined, bv = -1;
  for (const id of Object.keys(h.beliefs)) { const l = s.locations[id]; if (!l || !l.discovered || l.distanceDays > 0.5) continue; const v = h.beliefs[id].food - h.beliefs[id].danger; if (v > bv) { bv = v; best = l; } }
  return best;
}
function pick(s: WorldState, r: Rng, h: Human, cands: Cand[], cache: SimCache, noise: number): { action: Action; why: string } {
  for (const c of cands) { c.u += r.gauss(0, noise); if (c.a.type === h.activity && c.a.target === h.target) c.u += 0.07; }
  cands.sort((a, b) => b.u - a.u);
  const valid: Cand[] = [];
  for (const c of cands) { if (valid.length >= 5) break; if (validateAction(s, h, c.a, cache).ok) valid.push(c); }
  lastValid = valid.map((c) => ({ type: c.a.type, target: c.a.target, why: c.why }));
  if (!valid.length) return { action: { type: 'rest' }, why: 'گزینهٔ معتبری نبود' };
  const T = 0.14 + 0.1 * h.personality.neuroticism; // stressed people choose less optimally
  const top = valid[0].u;
  const ch = r.weighted(valid, (c) => Math.exp((c.u - top) / T)) ?? valid[0];
  return { action: ch.a, why: ch.why };
}
export { foodAvailable, foodCapacity };
