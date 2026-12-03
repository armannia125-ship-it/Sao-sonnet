import type { WorldState } from '../core/types';
import { diversity } from '../humans/GeneticsSystem';
import { inbreeding } from '../family/KinshipRules';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { STAGE_YEARS } from '../core/data';
import { stageOf } from '../humans/BiologySystem';

export function diversityNow(s: WorldState) {
  const alive = Object.values(s.humans).filter((h) => h.status === 'alive');
  return diversity(alive, (id) => inbreeding(s, id));
}
export interface PopulationStats {
  total: number; alive: number; dead: number; children: number; teens: number; adults: number; elders: number; meanAge: number; births: number; deaths: number;
  growthPerYear: number; generations: number; families: number; byGeneration: Record<number, number>;
}
export function populationStats(s: WorldState): PopulationStats {
  let children = 0, teens = 0, adults = 0, elders = 0, ageSum = 0, alive = 0; const byGen: Record<number, number> = {};
  for (const h of Object.values(s.humans)) {
    if (h.status !== 'alive') continue; alive++;
    const a = (s.time - h.birthTime) / DAYS_PER_YEAR; ageSum += a; byGen[h.generation] = (byGen[h.generation] || 0) + 1;
    const st = stageOf(a);
    if (a < STAGE_YEARS.childhood[1]) children++; else if (st === 'adolescence') teens++; else if (st === 'old_age') elders++; else adults++;
  }
  const years = Math.max(1 / 12, (s.time - s.startTime) / DAYS_PER_YEAR);
  const total = Object.keys(s.humans).length;
  return { total, alive, dead: total - alive, children, teens, adults, elders, meanAge: alive ? ageSum / alive : 0, births: s.stats.births, deaths: s.stats.deaths, growthPerYear: (alive - 4) / years, generations: s.stats.maxGeneration + 1, families: Object.keys(s.families).length, byGeneration: byGen };
}
