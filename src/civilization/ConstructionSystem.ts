import type { Building, Human, SimContext, WorldState } from '../core/types';
import { Rng, clamp, newId } from '../core/rng';
import { BUILDINGS } from '../core/data';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { record, recordFirst } from '../history/WorldChronicle';
import { settlementKnow } from './KnowledgeTransfer';
import { heightAt, WATER_LEVEL } from '../world/GeographySystem';
import type { SimCache } from '../simulation/SimCache';
import { schedule } from '../core/EventScheduler';
import { fullName } from '../humans/Human';
import { coinWord } from './LanguageSystem';

const PLACE_ORDER = (i: number) => { const a = i * 2.399963, rad = 9 + 5.2 * Math.sqrt(i + 1) * 1.6; return [Math.cos(a) * rad, Math.sin(a) * rad]; };
export function placeBuilding(s: WorldState, sid: string, type: string): { x: number; z: number; rot: number } {
  const st = s.settlements[sid]; const size = BUILDINGS[type].size;
  const mine = Object.values(s.buildings).filter((b) => b.settlementId === sid);
  for (let i = mine.length; i < mine.length + 120; i++) {
    const [dx, dz] = PLACE_ORDER(i); const x = st.x + dx, z = st.z + dz;
    if (heightAt(x, z) < WATER_LEVEL + 0.6) continue;
    if (mine.some((b) => Math.hypot(b.x - x, b.z - z) < size + BUILDINGS[b.type].size + 1.2)) continue;
    if (Math.hypot(x - 28, z - 10) < 14) continue; // keep river banks clear
    return { x, z, rot: (i * 1.3) % 6.28 };
  }
  return { x: st.x + 30 + mine.length, z: st.z + 30, rot: 0 };
}
export function startProject(s: WorldState, r: Rng, ctx: SimContext, sid: string, type: string, initiator: Human): Building {
  const def = BUILDINGS[type]; const pos = placeBuilding(s, sid, type);
  const b: Building = {
    id: newId(s, 'b'), type, settlementId: sid, ...pos, progress: 0, condition: 1, startedAt: s.time, builtAt: null,
    need: { wood: def.wood, stone: def.stone, labor: def.labor }, have: { wood: 0, stone: 0, labor: 0 }, initiatorId: initiator.id, builders: [], owners: [],
  };
  if (type === 'farm') b.farm = { crop: 'grain', state: 'fallow', plantedAt: 0, readyAt: 0, care: 0.3 };
  s.buildings[b.id] = b;
  initiator.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: 'build_' + type, horizon: 'short', priority: 0.6, createdAt: s.time, target: b.id, source: 'local' });
  const word = coinWord(s, r, s.settlements[sid].languageId, type);
  record(s, { category: 'civilization', kind: 'project_start', title: `آغاز ساخت ${def.name}`, text: `${fullName(initiator)} برنامهٔ ساخت ${def.name} را آغاز کرد (چوب ${def.wood}، سنگ ${def.stone}، کار ${def.labor} نفر-روز).${word ? ` واژهٔ تازه: «${word}».` : ''}`, locationId: s.settlements[sid].locationId, actors: [initiator.id], cause: 'نیاز جمعیت و دانش ساخت', significance: 0.2 }, ctx);
  return b;
}
export function completeBuilding(s: WorldState, r: Rng, ctx: SimContext, b: Building) {
  b.builtAt = s.time; b.progress = 1; b.condition = 1;
  const def = BUILDINGS[b.type];
  const builders = b.builders.map((id) => s.humans[id]).filter(Boolean);
  b.owners = Array.from(new Set(builders.map((h) => h.familyId).filter(Boolean) as string[]));
  const firstKind = recordFirst(s, 'first_' + b.type, { category: 'civilization', kind: 'first_' + b.type, title: `نخستین ${def.name}`, text: `نخستین ${def.name} جهان به دست ${builders.map((h) => h.name).join('، ') || 'ساکنان'} ساخته شد.`, locationId: s.settlements[b.settlementId].locationId, actors: builders.map((h) => h.id), cause: 'دانش و منابع کافی', consequence: def.capacity ? `ظرفیت اسکان ${def.capacity} نفر` : 'کارکرد تازه برای جامعه', significance: 0.9 }, ctx);
  if (!firstKind) record(s, { category: 'civilization', kind: 'building_done', title: `${def.name} ساخته شد`, text: `${def.name} در ${s.settlements[b.settlementId].name} به پایان رسید.`, actors: builders.map((h) => h.id), cause: 'کار گروهی', significance: 0.25 }, ctx);
  for (const h of builders) {
    h.needs.purpose = clamp(h.needs.purpose + 0.2); h.emotions.joy = clamp(h.emotions.joy + 0.15);
    h.goals = h.goals.filter((g) => g.target !== b.id);
    h.occupation = h.occupation ?? 'سازنده';
  }
  if (b.type === 'farm') s.culture.counters.farms = (s.culture.counters.farms || 0) + 1;
  void r;
}
export function planProjects(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache) {
  for (const st of Object.values(s.settlements)) {
    if (st.dead) continue;
    const info = cache.bySettlement.get(st.id); if (!info || info.pop < 2) continue;
    const adults = info.members.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR >= 16);
    if (!adults.length) continue;
    if (info.projects.length >= 1 + Math.floor(info.pop / 12)) continue;
    const planner = [...adults].sort((a, b) => (b.cognition.planning + b.personality.conscientiousness + (b.skills.build || 0)) - (a.cognition.planning + a.personality.conscientiousness + (a.skills.build || 0)))[0];
    const K = (t: string) => settlementKnow(s, st.id, t);
    const pending = (type: string) => info.projects.some((p) => p.type === type);
    const count = (type: string) => info.builtTypes[type] || 0;
    const can = (type: string) => { const d = BUILDINGS[type]; return !d.tech || K(d.tech) >= 0.35; };
    let want: string | null = null;
    if (info.shelterFrac < 1 && !info.projects.some((p) => ['shelter', 'hut', 'house'].includes(p.type))) {
      want = can('house') && st.stock.stone > 40 ? 'house' : can('hut') ? 'hut' : can('shelter') ? 'shelter' : null;
    }
    const wantFarms = Math.ceil(info.pop / 2.2);
    if (!want && can('farm') && count('farm') < wantFarms && !pending('farm') && st.stock.seeds >= 3 && (st.shortages > 0 || info.foodPerCapita < 25 || count('farm') < 2)) want = 'farm';
    if (!want && can('storage') && !count('storage') && !pending('storage') && st.stock.food > info.pop * 15) want = 'storage';
    if (!want && can('workshop') && info.pop >= 8 && !count('workshop') && !pending('workshop')) want = 'workshop';
    if (!want && can('hall') && info.pop >= 12 && !count('hall') && !pending('hall')) want = 'hall';
    if (!want && can('school') && info.children.length >= 3 && !count('school') && !pending('school')) want = 'school';
    if (!want && can('healer') && info.pop >= 10 && !count('healer') && !pending('healer') && info.sick.length >= 2) want = 'healer';
    if (!want && can('pen') && info.pop >= 10 && count('pen') < 1 && !pending('pen') && st.stock.food > info.pop * 10) want = 'pen';
    if (!want && can('market') && Object.values(s.remote).some((x) => x.discovered) && !count('market') && !pending('market')) want = 'market';
    if (!want && can('archive') && info.pop >= 20 && !count('archive') && !pending('archive')) want = 'archive';
    if (!want && can('smithy') && st.stock.ore > 10 && !count('smithy') && !pending('smithy')) want = 'smithy';
    if (!want && can('hut') && info.shelterFrac >= 1 && info.pop >= 4 && info.shelterCap < info.pop * 1.3 && !info.projects.some((p) => ['shelter', 'hut', 'house'].includes(p.type))) want = can('house') && st.stock.stone > 60 ? 'house' : 'hut';
    if (want) startProject(s, r, ctx, st.id, want, planner);
  }
}
/** Maintenance & wear (monthly event). Buildings need upkeep; neglected ones decay and eventually collapse. */
export function maintainBuildings(s: WorldState, ctx: SimContext, dtDays: number) {
  for (const b of Object.values(s.buildings)) {
    if (b.builtAt === null) continue;
    const def = BUILDINGS[b.type];
    b.condition = clamp(b.condition - dtDays / (def.durYears * DAYS_PER_YEAR) * (1 + 0.5 * s.weather.storm));
    const st = s.settlements[b.settlementId];
    if (b.condition < 0.5 && st && st.stock.wood > 3 && b.condition > 0) { const cost = Math.max(1, def.wood * 0.05); st.stock.wood -= cost; if (def.stone) st.stock.stone = Math.max(0, st.stock.stone - def.stone * 0.03); b.condition = clamp(b.condition + 0.18); }
    if (b.condition <= 0) {
      record(s, { category: 'civilization', kind: 'collapse', title: `فروپاشی ${def.name}`, text: `${def.name} به دلیل فرسودگی و نبود تعمیر فرو ریخت.`, locationId: st?.locationId, actors: [], cause: 'نبود نگهداری', significance: 0.5 }, ctx);
      delete s.buildings[b.id];
    }
  }
}
export function handleCropReady(s: WorldState, buildingId: string) {
  const b = s.buildings[buildingId]; if (b?.farm && b.farm.state === 'growing') b.farm.state = 'ready';
}
export function scheduleCrop(s: WorldState, b: Building, days: number) { schedule(s, s.time + days, 'crop_ready', { id: b.id }, 5); }
