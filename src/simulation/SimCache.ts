import type { Building, Human, WorldState } from '../core/types';
import { BUILDINGS } from '../core/data';
import { DAYS_PER_YEAR } from '../core/WorldClock';

export interface SettlementInfo {
  id: string; members: Human[]; pop: number; shelterCap: number; shelterFrac: number; projects: Building[]; farms: Building[]; builtTypes: Record<string, number>;
  children: Human[]; sick: Human[]; foodPerCapita: number;
}
export interface SimCache {
  alive: Human[]; bySettlement: Map<string, SettlementInfo>; careGiven: Map<string, number>; time: number; meanAge: number;
}
export function buildCache(s: WorldState): SimCache {
  const alive: Human[] = []; const by = new Map<string, SettlementInfo>();
  const info = (id: string): SettlementInfo => { let x = by.get(id); if (!x) { x = { id, members: [], pop: 0, shelterCap: 0, shelterFrac: 0, projects: [], farms: [], builtTypes: {}, children: [], sick: [], foodPerCapita: 0 }; by.set(id, x); } return x; };
  let ageSum = 0;
  for (const k in s.humans) {
    const h = s.humans[k]; if (h.status !== 'alive') continue;
    alive.push(h); const i = info(h.settlementId); i.members.push(h); i.pop++;
    const a = (s.time - h.birthTime) / DAYS_PER_YEAR; ageSum += a;
    if (a < 12) i.children.push(h);
    if (h.body.conditions.length) i.sick.push(h);
  }
  for (const k in s.buildings) {
    const b = s.buildings[k]; const i = info(b.settlementId);
    if (b.builtAt === null) i.projects.push(b);
    else {
      i.builtTypes[b.type] = (i.builtTypes[b.type] || 0) + (b.condition > 0.15 ? 1 : 0);
      if (b.type === 'farm') i.farms.push(b);
      if (b.condition > 0.15) i.shelterCap += BUILDINGS[b.type]?.capacity ?? 0;
    }
  }
  for (const i of by.values()) {
    i.shelterFrac = i.pop ? Math.min(1, i.shelterCap / i.pop) : 0;
    const st = s.settlements[i.id]; i.foodPerCapita = st && i.pop ? st.stock.food / i.pop : 0;
  }
  return { alive, bySettlement: by, careGiven: new Map(), time: s.time, meanAge: alive.length ? ageSum / alive.length : 0 };
}
export function emptyInfo(id: string): SettlementInfo { return { id, members: [], pop: 0, shelterCap: 0, shelterFrac: 0, projects: [], farms: [], builtTypes: {}, children: [], sick: [], foodPerCapita: 0 }; }
