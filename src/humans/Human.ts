import type { Human, Sex, WorldState, Genome, Big5, Behavior, Cognition, Emotions, NeedId, PlaceBelief } from '../core/types';
import { Rng, clamp, newId } from '../core/rng';
import { phenotypeOf } from './GeneticsSystem';
import { makeName } from '../civilization/LanguageSystem';
import { DAYS_PER_YEAR } from '../core/WorldClock';

const g = (r: Rng, m = 0.5, sd = 0.17) => clamp(r.gauss(m, sd), 0.02, 0.98);

export function freshNeeds(v = 0.85): Record<NeedId, number> {
  return { food: v, water: v, sleep: v, safety: v, health: 1, social: 0.6, belonging: 0.6, activity: 0.7, rest: 0.8, purpose: 0.5 };
}
export function makePersonality(r: Rng, parents?: Human[]): { personality: Big5; behavior: Behavior; cognition: Cognition; emotions: Emotions; values: Record<string, number> } {
  const mix = (k: (h: Human) => number) => (parents && parents.length ? parents.reduce((s, p) => s + k(p), 0) / parents.length : 0.5);
  const h = parents && parents.length ? 0.25 : 0; // temperament heritability is weak; the rest comes from chance & later experience
  const P = (k: keyof Big5) => clamp(h * mix((p) => p.personality[k]) + (1 - h) * g(r), 0.03, 0.97);
  const personality: Big5 = { openness: P('openness'), conscientiousness: P('conscientiousness'), extraversion: P('extraversion'), agreeableness: P('agreeableness'), neuroticism: P('neuroticism') };
  const behavior: Behavior = {
    riskTaking: g(r, 0.35 + 0.3 * personality.extraversion + 0.2 * personality.openness - 0.2 * personality.neuroticism, 0.12),
    curiosity: g(r, 0.2 + 0.7 * personality.openness, 0.1), patience: g(r, 0.2 + 0.6 * personality.conscientiousness - 0.2 * personality.neuroticism + 0.2, 0.12),
    persistence: g(r, 0.15 + 0.7 * personality.conscientiousness, 0.12), empathy: g(r, 0.15 + 0.7 * personality.agreeableness, 0.12),
    independence: g(r, 0.6 - 0.4 * personality.agreeableness + 0.2 * personality.openness, 0.15), competitiveness: g(r, 0.7 - 0.5 * personality.agreeableness, 0.15),
    trustfulness: g(r, 0.2 + 0.6 * personality.agreeableness - 0.2 * personality.neuroticism + 0.15, 0.12), adaptability: g(r, 0.2 + 0.5 * personality.openness + 0.2 * (1 - personality.neuroticism), 0.12),
    cooperativeness: g(r, 0.2 + 0.6 * personality.agreeableness + 0.1 * personality.extraversion, 0.12), threatSensitivity: g(r, 0.15 + 0.7 * personality.neuroticism, 0.12),
  };
  const cognition: Cognition = { learning: g(r, 0.5), memory: g(r, 0.5), problemSolving: g(r, 0.5), creativity: g(r, 0.2 + 0.6 * personality.openness, 0.12), planning: g(r, 0.2 + 0.6 * personality.conscientiousness, 0.12), attention: g(r, 0.5), pressure: g(r, 0.7 - 0.5 * personality.neuroticism, 0.12) };
  const emotions: Emotions = { joy: 0.5, sadness: 0.1, fear: 0.1, anger: 0.05, anxiety: 0.1 + 0.2 * personality.neuroticism, interest: 0.5, trust: 0.4, belonging: 0.4, loneliness: 0.2, jealousy: 0.03, contentment: 0.5 };
  const values = { collectivism: g(r), tradition: g(r), curiosity: g(r, 0.3 + 0.4 * personality.openness, 0.1), fairness: g(r), ambition: g(r), spirituality: g(r) };
  return { personality, behavior, cognition, emotions, values };
}
function orient(r: Rng) { const x = r.next(); return x < 0.88 ? { male: 0, female: 1 } : x < 0.94 ? { male: 0.7, female: 0.7 } : { male: 1, female: 0 }; }

export interface NewHumanOpts {
  sex: Sex; genome: Genome; ageYears: number; generation: number; origin: number; mother?: Human | null; father?: Human | null;
  languageId: string; name?: string; surname?: string; settlementId: string; locationId: string; parents?: Human[];
  skills?: Record<string, number>; knowledge?: Record<string, number>;
}
export function createHuman(s: WorldState, r: Rng, o: NewHumanOpts): Human {
  const id = newId(s, 'h');
  const genome = { ...o.genome, id: 'g_' + id };
  const phenotype = phenotypeOf(genome, o.sex);
  const pers = makePersonality(r, o.parents);
  const birthTime = s.time - o.ageYears * DAYS_PER_YEAR;
  const surname = o.surname ?? (o.father?.surname || o.mother?.surname || makeName(s, r, o.languageId, 'male'));
  const h: Human = {
    id, name: o.name ?? makeName(s, r, o.languageId, o.sex), surname, sex: o.sex, birthTime, generation: o.generation, origin: o.origin,
    motherId: o.mother?.id ?? null, fatherId: o.father?.id ?? null, childrenIds: [], partnerIds: [], exPartnerIds: [],
    genome, phenotype, orientation: orient(r),
    body: {
      height: 50, weight: 3.4, health: clamp(92 - phenotype.geneticLoad * 7 + (phenotype.immunity - 0.5) * 10, 40, 100), energy: 80, nutrition: 75, hydration: 80, sleep: 80,
      immunity: clamp(0.35 + phenotype.immunity * 0.5, 0.1, 1), growth: 1, vigor: 1, fertility: 0, care: 1, starving: 0, thirsty: 0, injuryLoad: 0, conditions: [],
    },
    needs: freshNeeds(), ...pers,
    skills: { ...(o.skills || {}) }, knowledge: { ...(o.knowledge || {}) },
    beliefs: {}, facts: [], goals: [], memories: [], relationships: {},
    childDesire: 0.3, childPlan: 'wait',
    settlementId: o.settlementId, locationId: o.locationId, activity: 'idle', actSince: s.time, nextDecision: s.time + r.range(0.1, 2),
    actHistory: {}, reputation: 0.5, languageId: o.languageId, fluency: 1, vocab: 1, decisions: [], lastAI: -1e9, status: 'alive',
  };
  return h;
}
export function emptyBelief(): PlaceBelief { return { food: 0.5, wood: 0.5, stone: 0.5, danger: 0.3, water: 0.5, seen: -1e9, confidence: 0.3, source: 'inferred' }; }
export const fullName = (h: Human) => `${h.name} ${h.surname}`;
export function alive(s: WorldState): Human[] { const out: Human[] = []; for (const k in s.humans) { const h = s.humans[k]; if (h.status === 'alive') out.push(h); } return out; }
export function isAdult(h: Human, now: number) { return (now - h.birthTime) / DAYS_PER_YEAR >= 18; }
