import type { Location, WorldState, Human, RemoteSociety } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { INITIAL_ABSOLUTE_DAYS, DAYS_PER_YEAR, yearOf } from '../core/WorldClock';
import { schedule } from '../core/EventScheduler';
import { createFounderGenome, DEFAULT_TRAITS } from '../humans/GeneticsSystem';
import { createHuman } from '../humans/Human';
import { scheduleStages } from '../humans/LifeCycleSystem';
import { createLanguage, makePlaceName } from '../civilization/LanguageSystem';
import { initLocationEcology } from './Ecosystem';
import { initialWeather } from './ClimateSystem';
import { observePlace, remember } from '../memory/MemoryManager';
import { record } from '../history/WorldChronicle';
import { TECHS } from '../core/data';
import { sectorOf } from '../civilization/MigrationSystem';
import { WORLD_STATE_VERSION } from '../storage/MigrationManager';

const L = (id: string, name: string, kind: string, x: number, z: number, radius: number, d: number, disc: boolean, soil: number, stone: number, ore: number, water: number, tOff = 0): Location => ({
  id, name, kind, x, z, radius, distanceDays: d, discovered: disc, soil, flora: {}, fauna: {}, stone, stoneCap: stone, ore, water, waterQuality: 0.85, danger: 0.1, climateOffset: tOff, degradation: 0,
});
export function createLocations(): Location[] {
  return [
    L('loc_camp', 'کمپ آغازین', 'camp', -5, 10, 30, 0, true, 0.6, 40, 0, 0.3),
    L('loc_meadow', 'دشت نزدیک', 'meadow', -60, 60, 45, 0.2, true, 0.65, 10, 0, 0.35),
    L('loc_river', 'ساحل رود', 'river', 30, 15, 18, 0.15, true, 0.55, 30, 0, 0.7),
    L('loc_forest', 'جنگل غربی', 'forest', -110, -60, 55, 0.35, true, 0.6, 20, 0, 0.35),
    L('loc_hill', 'تپهٔ سنگی', 'hill', 95, -75, 40, 0.45, true, 0.4, 400, 15, 0.3),
    L('loc_cave', 'غار تاریک', 'cave', 130, -135, 18, 0.8, false, 0.2, 200, 30, 0.2),
    L('loc_lake', 'دریاچه', 'lake', -170, 120, 45, 1.1, false, 0.5, 20, 0, 0.9),
    L('loc_marsh', 'مرداب', 'marsh', 60, 150, 40, 1.25, false, 0.7, 5, 0, 0.8),
    L('loc_valley', 'دره‌ی حاصلخیز', 'valley', -200, -150, 60, 2.2, false, 0.85, 40, 0, 0.5),
    L('loc_coast', 'ساحل دریا', 'coast', 215, 60, 40, 2.6, false, 0.45, 25, 0, 0.9),
    L('loc_mountain', 'کوهستان', 'mountain', -40, -250, 60, 3.5, false, 0.25, 800, 120, 0.4),
    L('loc_desert', 'بیابان', 'desert', -240, 230, 70, 5, false, 0.15, 60, 20, 0.05),
  ];
}
function remoteSociety(id: string, name: string, sector: number, d: number, pop: number, techs: string[], origin: number, traits: RemoteSociety['traits'], hostile: number, cross: boolean): RemoteSociety {
  return { id, name, sector, distanceDays: d, population: pop, techs, languageId: 'lang_' + id, origin, discovered: false, relation: 0, traits, values: { collectivism: 0.5, tradition: 0.5 }, hostile, history: [], waterCrossing: cross, migrantsSent: 0 };
}
export function createWorld(seed = (Date.now() & 0x7fffffff) || 1, name = 'جهان نخست'): WorldState {
  const s: WorldState = {
    version: WORLD_STATE_VERSION, id: 'world_' + seed.toString(36), name, seed, rng: seed | 0, time: INITIAL_ABSOLUTE_DAYS, startTime: INITIAL_ABSOLUTE_DAYS,
    humans: {}, families: {}, locations: {}, settlements: {}, buildings: {}, events: [], nextEventId: 0, chronicle: [], nextChronicleId: 0, annals: {},
    weather: initialWeather(), tech: { discovered: {}, progress: {}, forgotten: {} },
    culture: { values: { collectivism: 0.5, tradition: 0.5, curiosity: 0.5, fairness: 0.5, ambition: 0.5, spirituality: 0.5 }, traditions: [], arts: [], counters: {} },
    languages: {}, remote: {}, exploration: [0, 0, 0, 0, 0, 0, 0, 0], conversations: [],
    stats: { births: 0, deaths: 0, maxGeneration: 0, peak: 4, conceptions: 0, migrations: 0, deathCauses: {}, harvests: 0, immigrants: 0 },
    counters: { id: 0 }, meta: { createdAtMs: Date.now(), lastSavedMs: Date.now(), lastSimTick: 0, offlineReports: [] },
    settings: { kinBlock: 0.125, offlineCapDays: 120 * DAYS_PER_YEAR, aiFrequency: 1, startAges: [24, 22, 23, 21] },
  };
  const r = new Rng(s);
  const base = createLanguage(s, r, 'lang_0', 'زبان نخستین');
  const rem = [
    remoteSociety('r1', '', 6, 38, 120, ['foraging_lore', 'fire_making', 'stone_tools', 'shelter_building', 'hunting_spears', 'cooking', 'herbal_medicine', 'weaving'], 4, { skin: 0.25, hair: 0.35, eye: 0.3, heightMod: -0.05 }, 0.3, false),
    remoteSociety('r2', '', 4, 70, 420, ['foraging_lore', 'fire_making', 'stone_tools', 'shelter_building', 'hunting_spears', 'cooking', 'food_storage', 'pottery', 'plant_cultivation', 'carpentry', 'teaching_tradition', 'weaving', 'herbal_medicine', 'counting'], 5, { skin: 0.78, hair: 0.8, eye: 0.85, heightMod: 0.02 }, 0.55, false),
    remoteSociety('r3', '', 2, 140, 900, ['foraging_lore', 'fire_making', 'stone_tools', 'shelter_building', 'hunting_spears', 'cooking', 'food_storage', 'pottery', 'plant_cultivation', 'carpentry', 'masonry', 'teaching_tradition', 'social_organization', 'counting', 'weaving', 'herbal_medicine', 'animal_husbandry', 'trade_practice', 'copper_working'], 6, { skin: 0.55, hair: 0.6, eye: 0.6, heightMod: 0.08 }, 0.4, true),
  ];
  const rnames = ['کمیرا', 'اوزون', 'تلاریس'];
  rem.forEach((soc, i) => { createLanguage(s, r, soc.languageId, 'زبان ' + rnames[i]); soc.name = rnames[i]; s.remote[soc.id] = soc; });
  for (const loc of createLocations()) { initLocationEcology(loc); s.locations[loc.id] = loc; if (!loc.discovered) loc.name = makePlaceName(s, r, base.id, loc.kind === 'lake' ? 'water' : loc.kind === 'cave' ? 'night' : 'earth'); }
  const camp = s.locations.loc_camp;
  s.settlements.s0 = {
    id: 's0', name: makePlaceName(s, r, base.id, 'home'), locationId: camp.id, x: camp.x, z: camp.z, founded: s.time,
    stock: { food: 6, wood: 0, stone: 0, tools: 0, seeds: 0, ore: 0, metal: 0, cloth: 0, herbs: 0, records: 0 },
    governance: { form: 'none', councilIds: [], laws: [], since: s.time, legitimacy: 0.5, history: [] }, languageId: base.id, shortages: 0, harvests: 0, dead: false, prices: {}, surplusYears: 0, faminesYears: 0, waterStore: 0,
  };
  // ---- four founders: unrelated, adult, healthy, different looks/skills/goals/personalities ----
  const ages = s.settings.startAges;
  const spec: { name: string; surname: string; sex: 'male' | 'female'; pers: Partial<Human['personality']>; skills: Record<string, number>; know: Record<string, number>; goal: string; bio: string; trait: Partial<typeof DEFAULT_TRAITS> }[] = [
    { name: 'تارن', surname: 'وُس', sex: 'male', pers: { openness: 0.8, extraversion: 0.62, agreeableness: 0.45, conscientiousness: 0.48, neuroticism: 0.28 }, skills: { hunt: 0.5, explore: 0.55, forage: 0.3 }, know: { stone_tools: 0.62, hunting_spears: 0.42, foraging_lore: 0.35 }, goal: 'explore_world', bio: 'کنجکاو و ماجراجو؛ از تپه‌های دور خوابی دیده بود.', trait: { skin: 0.35, hair: 0.2, eye: 0.3 } },
    { name: 'اورلان', surname: 'درِی', sex: 'male', pers: { conscientiousness: 0.82, openness: 0.4, extraversion: 0.33, agreeableness: 0.6, neuroticism: 0.5 }, skills: { build: 0.5, gather_wood: 0.5, craft: 0.35 }, know: { shelter_building: 0.58, stone_tools: 0.36 }, goal: 'build_shelter', bio: 'محتاط و کاری؛ همیشه به فکر سرپناه و امنیت است.', trait: { skin: 0.6, hair: 0.7, eye: 0.7 } },
    { name: 'ایلیرا', surname: 'سِن', sex: 'female', pers: { agreeableness: 0.8, openness: 0.62, conscientiousness: 0.62, extraversion: 0.5, neuroticism: 0.4 }, skills: { forage: 0.6, heal: 0.4, care: 0.4 }, know: { foraging_lore: 0.78, herbal_medicine: 0.36 }, goal: 'find_food_sources', bio: 'گیاه‌شناس تجربی؛ مهربان و دقیق.', trait: { skin: 0.5, hair: 0.45, eye: 0.55 } },
    { name: 'سِوها', surname: 'کائِل', sex: 'female', pers: { openness: 0.76, extraversion: 0.3, conscientiousness: 0.5, agreeableness: 0.5, neuroticism: 0.46 }, skills: { craft: 0.5, research: 0.4, forage: 0.3 }, know: { fire_making: 0.72, cooking: 0.4 }, goal: 'keep_fire_alive', bio: 'درون‌گرا و خلاق؛ نگهبان آتش.', trait: { skin: 0.7, hair: 0.85, eye: 0.8 } },
  ];
  const founders: Human[] = [];
  spec.forEach((p, i) => {
    const h = createHuman(s, r, { sex: p.sex, genome: createFounderGenome(r, 'tmp', i, { ...DEFAULT_TRAITS, ...p.trait }), ageYears: ages[i] ?? 22, generation: 0, origin: i, languageId: base.id, settlementId: 's0', locationId: camp.id, name: p.name, surname: p.surname, skills: p.skills, knowledge: p.know });
    Object.assign(h.personality, p.pers);
    h.behavior.curiosity = clamp(0.2 + 0.7 * h.personality.openness); h.behavior.riskTaking = clamp(0.35 + 0.3 * h.personality.extraversion + 0.2 * h.personality.openness);
    h.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: p.goal, horizon: 'long', priority: 0.7, createdAt: s.time, source: 'local' });
    h.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: 'find_food_and_water', horizon: 'short', priority: 0.9, createdAt: s.time, source: 'local' });
    h.orientation = p.sex === 'male' ? { male: i === 0 ? 0.1 : 0, female: 1 } : { male: 1, female: i === 2 ? 0.1 : 0 };
    h.body.health = Math.max(h.body.health, 88);
    for (const lid of ['loc_camp', 'loc_river', 'loc_meadow']) observePlace(s, r, h, s.locations[lid]);
    remember(s, h, { kind: 'semantic', summary: p.bio, importance: 0.5, valence: 0.2, key: 'self' });
    remember(s, h, { kind: 'episodic', summary: 'در سرزمینی ناشناخته چشم گشودم؛ جز سه نفر دیگر کسی را نمی‌شناسم.', importance: 0.9, valence: 0, key: 'awakening' });
    s.humans[h.id] = h; founders.push(h); scheduleStages(s, h);
  });
  record(s, { category: 'world', kind: 'genesis', title: 'آغاز جهان', text: `چهار انسان بنیان‌گذار — ${founders.map((f) => f.name).join('، ')} — در سرزمینی ناشناخته بیدار شدند. هیچ تمدنی وجود ندارد.`, locationId: camp.id, actors: founders.map((f) => f.id), cause: 'آغاز شبیه‌سازی', significance: 1 });
  for (const t of TECHS) {
    const holders = founders.filter((f) => (f.knowledge[t.id] || 0) >= 0.3);
    if (holders.length) s.tech.discovered[t.id] = { time: s.time, by: holders[0].id, how: 'دانش نخستین بنیان‌گذاران' };
  }
  schedule(s, s.time + DAYS_PER_YEAR / 12, 'monthly', {}, 7);
  schedule(s, (yearOf(s.time)) * DAYS_PER_YEAR, 'year', {}, 8);
  schedule(s, Math.ceil(s.time / (DAYS_PER_YEAR / 4)) * (DAYS_PER_YEAR / 4), 'season', {}, 8);
  void sectorOf;
  return s;
}
