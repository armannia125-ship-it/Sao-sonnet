import type { Location, WorldState } from '../core/types';
import { FLORA, FAUNA } from '../core/data';
import { clamp } from '../core/rng';
import { toWorldTime } from '../core/WorldClock';

// Food web: plants -> herbivores -> predators -> (carcasses/litter) -> soil nutrients -> plants. All rates per simulated day.
const FK = { food: 420, tree: 900, medic: 60, fiber: 120 } as const;
export const KIND_PROD: Record<string, number> = { camp: 1, meadow: 1.4, forest: 1.1, river: 0.8, hill: 0.7, valley: 1.6, marsh: 0.9, lake: 0.7, coast: 0.7, mountain: 0.35, desert: 0.15, cave: 0.1 };
export const KIND_TEMP: Record<string, number> = { mountain: -8, hill: -2, desert: 6, coast: 1, cave: -1 };

export function floraK(loc: Location, id: string): number {
  const d = FLORA.find((f) => f.id === id)!;
  if (!d.habitats.includes(loc.kind)) return 0;
  return FK[d.kind] * (0.4 + 0.8 * loc.soil) * (1 - loc.degradation) * (KIND_PROD[loc.kind] ?? 0.5);
}
export function initLocationEcology(loc: Location) {
  loc.flora = {}; loc.fauna = {};
  for (const f of FLORA) { const k = floraK(loc, f.id); if (k > 0) loc.flora[f.id] = k * 0.7; }
  const prod = KIND_PROD[loc.kind] ?? 0.5;
  for (const a of FAUNA) {
    if (!a.habitats.includes(loc.kind)) continue;
    if (a.id === 'deer') loc.fauna.deer = Math.round(22 * prod);
    if (a.id === 'hare') loc.fauna.hare = Math.round(70 * prod);
    if (a.id === 'wolf') loc.fauna.wolf = ['forest', 'hill', 'mountain'].includes(loc.kind) ? 3 : loc.kind === 'meadow' || loc.kind === 'valley' ? 1 : 0;
    if (a.id === 'fish') loc.fauna.fish = loc.kind === 'lake' ? 160 : loc.kind === 'coast' ? 200 : 70;
  }
}
export function foodAvailable(loc: Location): number {
  let t = 0; for (const f of FLORA) { if (f.foodValue > 0) t += (loc.flora[f.id] || 0) * f.foodValue; } return t;
}
export function foodCapacity(loc: Location): number {
  let t = 0; for (const f of FLORA) { if (f.foodValue > 0) t += floraK(loc, f.id) * f.foodValue; } return t;
}
export function woodAvailable(loc: Location): number {
  let t = 0; for (const f of FLORA) if (f.woodValue > 0) t += (loc.flora[f.id] || 0) * f.woodValue; return t;
}
export function woodCapacity(loc: Location): number {
  let t = 0; for (const f of FLORA) if (f.woodValue > 0) t += floraK(loc, f.id) * f.woodValue; return t;
}
export function herbAvailable(loc: Location): number { return loc.flora.medicinal_herb || 0; }

/** Removes up to `want` food units from edible species proportionally; returns food actually obtained. */
export function takeFood(loc: Location, want: number): number {
  const total = foodAvailable(loc); const reserve = foodCapacity(loc) * 0.12; // foragers leave a seed/root reserve
  if (total <= reserve) return 0;
  const take = Math.min(want, total - reserve); const frac = take / total;
  for (const f of FLORA) if (f.foodValue > 0 && loc.flora[f.id]) loc.flora[f.id] *= 1 - frac;
  loc.soil = clamp(loc.soil - take * 0.000008, 0.05, 1);
  return take;
}
export function takeWood(loc: Location, want: number): number {
  const total = woodAvailable(loc); if (total <= 0) return 0;
  const take = Math.min(want, total * 0.9); const frac = take / total;
  for (const f of FLORA) if (f.woodValue > 0 && loc.flora[f.id]) loc.flora[f.id] *= 1 - frac;
  loc.degradation = clamp(loc.degradation + take * 0.00002 * (1 - Math.min(1, total / Math.max(1, woodCapacity(loc)))), 0, 0.9);
  return take;
}
export function takeStone(loc: Location, want: number): number { const t = Math.min(want, loc.stone); loc.stone -= t; return t; }
export function takeHerbs(loc: Location, want: number): number { const t = Math.min(want, (loc.flora.medicinal_herb || 0) * 0.5); loc.flora.medicinal_herb = (loc.flora.medicinal_herb || 0) - t; return t; }
export function takeAnimal(loc: Location, sp: string, n: number): number { const t = Math.min(n, Math.floor(loc.fauna[sp] || 0)); loc.fauna[sp] = (loc.fauna[sp] || 0) - t; loc.soil = clamp(loc.soil + t * 0.0001, 0, 1); return t; }

function tempFactor(t: number, min: number, max: number) {
  if (t <= min || t >= max) return 0; const mid = (min + max) / 2, half = (max - min) / 2;
  return clamp(1 - Math.pow(Math.abs(t - mid) / half, 2), 0, 1);
}
export function stepEcosystem(s: WorldState, dt: number) {
  const w = s.weather; const season = toWorldTime(s.time).seasonIndex;
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(left, 2); left -= h;
    for (const loc of Object.values(s.locations)) stepLocation(loc, w, season, h);
  }
}
function stepLocation(loc: Location, w: WorldState['weather'], season: number, dt: number) {
  const T = w.temp + (KIND_TEMP[loc.kind] ?? 0) + loc.climateOffset;
  const moisture = clamp(0.35 + w.rain * 0.4 + (1 - w.drought) * 0.35 + (loc.kind === 'marsh' || loc.kind === 'river' || loc.kind === 'lake' ? 0.3 : 0), 0, 1);
  let litter = 0, uptake = 0;
  for (const f of FLORA) {
    const K = floraK(loc, f.id); let B = loc.flora[f.id] || 0;
    if (K <= 0) { if (B > 0) { litter += B; loc.flora[f.id] = 0; } continue; }
    const wf = clamp(1 - Math.max(0, f.water - moisture) * 2.2, 0, 1);
    const g = f.rate * 3 * f.seasonBoost[season] * tempFactor(T, f.tmin, f.tmax) * wf * (0.3 + loc.soil);
    const grow = g * B * (1 - B / K) + 0.004 * K * (1 - B / K) * (g > 0 ? 1 : 0); // seed rain allows recolonisation
    const senesce = (B / (f.lifeYears * 365)) * (1 + (T < f.tmin ? 0.4 : 0) + (1 - wf) * 1.0);
    B = Math.max(0, B + (grow - senesce) * dt);
    uptake += Math.max(0, grow) * dt; litter += senesce * dt;
    loc.flora[f.id] = B;
  }
  // grazing & predation
  const deer = loc.fauna.deer || 0, hare = loc.fauna.hare || 0, wolf = loc.fauna.wolf || 0;
  const forage = foodAvailable(loc);
  const need = deer * 0.3 + hare * 0.035; // herbivores mostly graze grass (not modelled as human food); only part of their diet competes with people
  const eat = Math.min(need * 0.15 * dt, forage * 0.1);
  const coldNow = clamp((2 - T) / 15, 0, 1);
  const grass = clamp((KIND_PROD[loc.kind] ?? 0.5) * 0.7 * (0.4 + moisture) * (1 - 0.7 * coldNow), 0, 1);
  const sat = need > 0 ? clamp(eat / (need * dt) * 2 + grass * 0.7, 0, 1) : 1;
  if (eat > 0 && forage > 0) { const frac = eat / forage; for (const f of FLORA) if (f.foodValue > 0 && loc.flora[f.id]) loc.flora[f.id] *= 1 - frac * 0.85; }
  const cold = clamp((2 - T) / 15, 0, 1);
  const killD = wolf * 0.07 * (deer / (deer + 14)), killH = wolf * 0.18 * (hare / (hare + 35));
  const wolfIntake = wolf > 0 ? (killD * 10 + killH * 1.2) / wolf : 0;
  const wsat = clamp(wolfIntake / 0.9, 0, 1.5);
  if (loc.fauna.deer !== undefined) {
    const births = deer * 0.0075 * sat * (season === 0 || season === 1 ? 1.4 : 0.2);
    const deaths = deer * (0.0028 + 0.0045 * cold + 0.03 * (1 - sat));
    loc.fauna.deer = Math.max(0, deer + (births - deaths - killD) * dt + (deer < 2 ? 0.003 * dt : 0));
  }
  if (loc.fauna.hare !== undefined) {
    const births = hare * 0.02 * sat * (season <= 1 ? 1.3 : 0.3);
    const deaths = hare * (0.008 + 0.006 * cold + 0.03 * (1 - sat));
    loc.fauna.hare = Math.max(0, hare + (births - deaths - killH) * dt + 0.01 * dt);
  }
  if (loc.fauna.wolf !== undefined && wolf > 0) {
    const births = wolf * 0.0045 * wsat * (season === 0 ? 1.5 : 0.6);
    const deaths = wolf * (0.0032 + 0.012 * Math.max(0, 1 - wsat));
    loc.fauna.wolf = Math.max(wolf < 1 && wsat < 0.3 ? 0 : 0, wolf + (births - deaths) * dt);
  }
  if (loc.fauna.fish !== undefined) {
    const K = (loc.kind === 'lake' ? 260 : loc.kind === 'coast' ? 320 : 120) * (0.4 + loc.waterQuality) * (0.3 + 0.7 * loc.water) * (1 - loc.degradation);
    const f = loc.fauna.fish; loc.fauna.fish = Math.max(0, f + (0.01 * f * (1 - f / K) + 0.0008 * K * (f < K ? 1 : 0) - f * 0.0008) * dt);
  }
  // nutrient cycle: litter, carcasses and decomposers feed the soil; plant growth takes it up; slow weathering restores baseline
  const target = 0.55 * (KIND_PROD[loc.kind] > 1 ? 1.1 : 0.9);
  loc.soil = clamp(loc.soil + litter * 0.00004 - uptake * 0.00002 + 0.0004 * (target - loc.soil) * dt + (killD + killH * 0.1) * 0.00008 * dt, 0.05, 1);
  loc.degradation = clamp(loc.degradation - 0.00004 * dt * (foodAvailable(loc) > foodCapacity(loc) * 0.5 ? 1 : 0), 0, 0.9);
  loc.water = clamp(loc.water * 0.9 + 0.1 * (loc.kind === 'river' ? w.riverFlow : loc.kind === 'lake' ? 0.5 + 0.5 * (1 - w.drought) : 0.4 + 0.4 * (1 - w.drought)), 0, 1);
  loc.danger = clamp(0.05 + (loc.fauna.wolf || 0) * 0.06 + (loc.kind === 'mountain' ? 0.15 : 0) + (loc.kind === 'cave' ? 0.1 : 0), 0, 1);
}
export function ecosystemSummary(s: WorldState) {
  let plants = 0, deer = 0, hare = 0, wolf = 0, fish = 0, wood = 0, soil = 0, n = 0;
  for (const l of Object.values(s.locations)) { plants += foodAvailable(l); wood += woodAvailable(l); deer += l.fauna.deer || 0; hare += l.fauna.hare || 0; wolf += l.fauna.wolf || 0; fish += l.fauna.fish || 0; soil += l.soil; n++; }
  return { plants, deer, hare, wolf, fish, wood, soil: n ? soil / n : 0 };
}
