import type { Human, LifeStage, WorldState, Condition } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { STAGE_YEARS, STAGE_ORDER } from '../core/data';
import { DAYS_PER_YEAR } from '../core/WorldClock';

// Human biology. Units: nutrition/hydration/energy/sleep/health are 0..100, height in cm, weight in kg, times in days.
export function stageOf(ageY: number): LifeStage {
  for (const st of STAGE_ORDER) if (ageY < STAGE_YEARS[st][1]) return st;
  return 'old_age';
}
export function stageOfHuman(h: Human, now: number) { return stageOf((now - h.birthTime) / DAYS_PER_YEAR); }
export const isChild = (ageY: number) => ageY < 12;
export const isMinor = (ageY: number) => ageY < 18;

const GROWTH_TABLE: [number, number][] = [[0, 0.29], [1, 0.43], [2, 0.5], [5, 0.62], [10, 0.78], [14, 0.91], [18, 0.99], [21, 1]];
function heightFrac(a: number) {
  for (let i = 1; i < GROWTH_TABLE.length; i++) {
    const [a1, f1] = GROWTH_TABLE[i - 1], [a2, f2] = GROWTH_TABLE[i];
    if (a <= a2) return f1 + ((a - a1) / (a2 - a1)) * (f2 - f1);
  }
  return 1;
}
export function vigorOf(ageY: number, health: number) {
  let v = ageY < 16 ? 0.4 + 0.04 * ageY : ageY < 35 ? 1 : Math.max(0.35, 1 - (ageY - 35) * 0.014);
  return clamp(v * (0.55 + health / 220), 0.15, 1);
}
export function fertilityOf(h: Human, ageY: number): number {
  const shift = (h.phenotype.longevity - 0.5) * 4;
  let f = 0;
  if (h.sex === 'female') f = ageY < 13 ? 0 : ageY < 16 ? (ageY - 13) / 3 * 0.8 : ageY < 30 ? 1 : ageY < 38 + shift ? 1 - (ageY - 30) / (8 + shift) * 0.6 : ageY < 49 + shift ? 0.4 * (1 - (ageY - 38 - shift) / (11)) : 0;
  else f = ageY < 14 ? 0 : ageY < 17 ? (ageY - 14) / 3 : ageY < 50 ? 1 : Math.max(0, 1 - (ageY - 50) / 40);
  f *= 0.6 + 0.4 * h.phenotype.fertility * 1.4;
  return clamp(f * clamp(h.body.nutrition / 55, 0, 1) * clamp(h.body.health / 75, 0, 1), 0, 1);
}
export interface BodyEnv {
  temp: number; protection: number; waterAccess: number; waterQuality: number; crowding: number; contagious: number; medic: number; workload: number; sleepQuality: number;
}
const cid = (s: WorldState) => 'c' + (++s.counters.id).toString(36);
export function addCondition(s: WorldState, h: Human, kind: Condition['kind'], severity: number, cause: string, contagious = false): Condition | null {
  const ex = h.body.conditions.find((c) => c.kind === kind);
  if (ex) { ex.severity = clamp(Math.max(ex.severity, severity)); return ex; }
  const c: Condition = { id: cid(s), kind, start: s.time, severity: clamp(severity), contagious, cause, treated: false };
  h.body.conditions.push(c); return c;
}
export function growBody(h: Human, ageY: number, dt: number) {
  const b = h.body;
  if (ageY < 18) b.growth = clamp(b.growth + (b.nutrition > 45 && b.health > 50 ? 0.00015 : -0.0007) * dt, 0.8, 1);
  const frac = heightFrac(ageY);
  b.height = h.phenotype.heightPot * frac * (0.82 + 0.18 * b.growth) * (ageY > 60 ? 1 - Math.min(0.06, (ageY - 60) * 0.002) : 1);
  const m = h.sex === 'male' ? 0.5 : 0, bmi = (ageY < 1 ? 14 + ageY * 2 : ageY < 12 ? 15 + ageY * 0.15 : 19.5) + (h.phenotype.build - 0.5) * 4 + (b.nutrition - 60) * 0.045 + m;
  b.weight = Math.max(2.5, bmi * (b.height / 100) ** 2);
  b.vigor = vigorOf(ageY, b.health);
  b.fertility = fertilityOf(h, ageY);
}
export function metabolicRate(ageY: number, h: Human): number {
  const base = ageY < 2 ? 0.3 : ageY < 5 ? 0.45 : ageY < 12 ? 0.65 : ageY < 18 ? 0.95 : 1;
  return base * (h.body.pregnancy ? 1.3 : 1) * (h.body.lastBirth !== undefined && h.body.lastBirth > 0 ? 1 : 1);
}
export function dailyFoodNeed(h: Human, ageY: number, lactating: boolean) {
  const base = ageY < 1 ? 0.25 : ageY < 3 ? 0.4 : ageY < 8 ? 0.6 : ageY < 13 ? 0.8 : ageY < 18 ? 1 : 1;
  return base * (h.body.pregnancy ? 1.25 : 1) * (lactating ? 1.2 : 1);
}
const COLD_SENS = (ageY: number) => (ageY < 3 || ageY > 65 ? 1.6 : 1);

/** Continuous update of the body over `dt` days. Pure biology: needs decay, recovery, illness, injury, ageing. */
export function updateBody(s: WorldState, r: Rng, h: Human, dt: number, env: BodyEnv, ageY: number) {
  const b = h.body, N = h.needs;
  const metab = metabolicRate(ageY, h);
  const work = env.workload;
  b.nutrition = clamp(b.nutrition - 4 * metab * (0.85 + 0.3 * work) * dt, 0, 100);
  const heat = Math.max(0, env.temp - 20) / 30;
  b.hydration = clamp(b.hydration + (Math.min(60, 60 * env.waterAccess) - 24 * (0.5 + 0.5 * metab) * (1 + heat + 0.2 * work)) * dt, 0, 100); // drinking & loss are integrated together (valid for any dt)
  const sleepGain = 13 * env.sleepQuality, sleepLoss = 10 * (0.7 + 0.4 * work) * (ageY < 2 ? 0.4 : 1);
  b.sleep = clamp(b.sleep + (sleepGain - sleepLoss) * dt, 0, 100);
  const restAct = h.activity === 'rest' || h.activity === 'sleep' || h.activity === 'being_cared';
  b.energy = clamp(b.energy + ((restAct ? 60 : 22) * env.sleepQuality - 13 * work * (0.5 + 0.5 * (1 - metab * 0.2))) * dt - (b.pregnancy ? 2 * dt : 0), 0, 100);
  b.starving = b.nutrition < 6 ? b.starving + dt : Math.max(0, b.starving - 2 * dt);
  b.thirsty = b.hydration < 12 ? b.thirsty + dt : Math.max(0, b.thirsty - 3 * dt);

  // conditions
  let illDamage = 0;
  for (let i = b.conditions.length - 1; i >= 0; i--) {
    const c = b.conditions[i];
    const rec = c.kind === 'injury' ? 0.025 : c.kind === 'exhaustion' ? 0.25 : 0.07;
    const rate = rec * b.immunity * (0.35 + b.health / 100) * (1 + env.medic * 1.6 + (c.treated ? 0.8 : 0)) * (b.nutrition > 40 ? 1 : 0.5);
    c.severity = clamp(c.severity + (b.health < 35 ? 0.012 : -0.004) * dt - (c.kind === 'injury' ? 0.008 : 0.004) * dt * (1 + env.medic));
    illDamage += c.severity * (c.kind === 'injury' ? 0.9 : c.kind === 'exhaustion' ? 0.4 : 1.8);
    if (r.chance(1 - Math.exp(-rate * dt)) || c.severity < 0.04) b.conditions.splice(i, 1);
  }
  b.injuryLoad = b.conditions.filter((c) => c.kind === 'injury').reduce((a, c) => a + c.severity, 0);

  // health: recovery vs damage
  const cold = Math.max(0, 3 - env.temp) * 0.2 * (1 - env.protection) * COLD_SENS(ageY);
  const hot = Math.max(0, env.temp - 34) * 0.15;
  let damage = illDamage + cold + hot;
  if (b.nutrition < 10) damage += (10 - b.nutrition) * 0.25 + b.starving * 0.1;
  if (b.hydration < 15) damage += (15 - b.hydration) * 0.5 + b.thirsty * 0.8;
  if (b.sleep < 15) damage += 0.8;
  if (ageY > 55) damage += (ageY - 55) * 0.012;
  const ok = b.nutrition > 45 && b.hydration > 40 && b.energy > 15 ? 1 : 0;
  const recovery = 1.3 * ok * b.vigor * b.immunity * (1 + env.medic * 0.6) * (b.health < 100 ? 1 : 0);
  b.health = clamp(b.health + (recovery - damage) * dt, 0, 100);

  // new illness: depends on causes (water, crowding, cold, malnutrition, contagion), never a bare dice roll
  const weak = 1 + (b.nutrition < 40 ? 0.5 : 0) + (cold > 0 ? 0.7 : 0) + (ageY < 3 ? 0.8 : 0) + (ageY > 65 ? 0.5 : 0);
  const base = 0.0014 * weak * (1 - 0.6 * b.immunity) * (1 + env.crowding) * (1 + (1 - env.waterQuality) * 2);
  const hazard = base + 0.004 * env.contagious * (1 - 0.5 * b.immunity);
  if (r.chance(1 - Math.exp(-hazard * dt))) {
    const contagious = env.contagious > 0 && r.chance(0.6);
    const kind: Condition['kind'] = contagious ? 'fever' : cold > 0 || env.temp < 5 ? 'cold_illness' : env.waterQuality < 0.6 ? 'gut_illness' : 'infection';
    addCondition(s, h, kind, 0.3 + r.next() * 0.35 + (b.nutrition < 30 ? 0.15 : 0), contagious ? 'contact' : kind === 'gut_illness' ? 'water' : kind === 'cold_illness' ? 'cold' : 'infection', contagious);
  }
  // fatigue as a condition
  if (b.energy < 8 && b.sleep < 25) addCondition(s, h, 'exhaustion', 0.4, 'sleep_debt');
  // needs (0..1 satisfaction)
  N.food = clamp(b.nutrition / 100 * 1.15); N.water = clamp(b.hydration / 100 * 1.1); N.sleep = clamp(b.sleep / 100 * 1.1);
  N.health = clamp(b.health / 100); N.rest = clamp(b.energy / 100 * 1.1);
}
/** Per-day mortality hazard (Gompertz–Makeham) modulated by condition; starvation/dehydration handled via health. */
export function mortalityHazard(h: Human, ageY: number, medic: number): number {
  const lon = (h.phenotype.longevity - 0.5) * 6;
  let perYear = 0.0004 + 0.000025 * Math.exp(0.093 * (ageY - lon));
  if (ageY < 1) perYear += 0.07 * (1 - ageY) + 0.012 * h.phenotype.geneticLoad * 4;
  else if (ageY < 5) perYear += 0.012 * (5 - ageY) / 4 + 0.004 * h.phenotype.geneticLoad;
  if (h.body.care < 0.35 && ageY < 8) perYear += (0.35 - h.body.care) * 1.1 * (ageY < 3 ? 2 : 0.7);
  const condMod = 1 + Math.pow(Math.max(0, 65 - h.body.health) / 25, 2);
  const sick = h.body.conditions.reduce((a, c) => a + c.severity, 0);
  return (perYear * condMod * (1 + sick * 1.2) * (1 - 0.3 * medic)) / DAYS_PER_YEAR;
}
export function causeOfDeath(h: Human, ageY: number): string {
  const b = h.body;
  if (ageY < 8 && b.care < 0.3 && b.health > 15) return 'غفلت و نبود مراقبت';
  if (b.hydration < 5 || b.thirsty > 2) return 'کم‌آبی شدید';
  if (b.nutrition < 8 || b.starving > 5) return 'سوءتغذیه و گرسنگی';
  const top = [...b.conditions].sort((a, c) => c.severity - a.severity)[0];
  if (top) return top.kind === 'injury' ? 'جراحت' : top.kind === 'cold_illness' ? 'بیماری ناشی از سرما' : top.kind === 'gut_illness' ? 'بیماری گوارشی' : 'بیماری';
  if (ageY > 62) return 'سالمندی';
  if (ageY < 1) return 'ضعف نوزادی';
  return 'حادثه یا ضعف جسمی';
}
