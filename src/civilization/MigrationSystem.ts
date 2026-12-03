import type { Human, Location, SimContext, WorldState, Settlement, RemoteSociety } from '../core/types';
import { Rng, clamp, newId } from '../core/rng';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { schedule } from '../core/EventScheduler';
import { record, recordFirst } from '../history/WorldChronicle';
import { remember, observePlace } from '../memory/MemoryManager';
import { createFounderGenome } from '../humans/GeneticsSystem';
import { createHuman, fullName } from '../humans/Human';
import { scheduleStages } from '../humans/LifeCycleSystem';
import { die } from '../humans/DeathSystem';
import { settlementKnow } from './KnowledgeTransfer';
import { TECHS, SECTOR_FA } from '../core/data';
import { makeName, similarity, word } from './LanguageSystem';
import { mateCheck } from '../family/KinshipRules';
import { foodCapacity } from '../world/Ecosystem';
import { CAMP } from '../world/GeographySystem';
import { expeditionProvisions } from '../ai/ActionValidator';
import type { SimCache } from '../simulation/SimCache';
import { createFamily } from '../family/FamilySystem';

export function sectorOf(x: number, z: number): number {
  const a = Math.atan2(x - CAMP.x, -(z - CAMP.z)); // 0 = north (−z)
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}
const SEA_CAP_SECTORS = [1, 2, 3]; // east side is sea: not crossable without boats
export function startExpedition(s: WorldState, r: Rng, ctx: SimContext, h: Human, sector: number) {
  const st = s.settlements[h.settlementId]; const R = s.exploration[sector] ?? 0;
  const delta = 12 + r.range(0, 12); const days = (R + delta) * 2;
  st.stock.food = Math.max(0, st.stock.food - expeditionProvisions(s, sector));
  h.away = { until: s.time + days, sector, kind: 'expedition' }; h.activity = 'expedition'; h.target = String(sector);
  schedule(s, s.time + days, 'expedition_return', { id: h.id, sector, delta }, 4);
  remember(s, h, { kind: 'episodic', summary: `برای کاوش در ${SECTOR_FA[sector]} سفری ${days.toFixed(0)} روزه آغاز کردم.`, importance: 0.7, valence: 0.3 });
  recordFirst(s, 'first_expedition', { category: 'exploration', kind: 'first_expedition', title: 'نخستین سفر اکتشافی', text: `${fullName(h)} با آذوقه به سوی ${SECTOR_FA[sector]} رفت تا سرزمین‌های ناشناخته را بیابد.`, actors: [h.id], cause: 'کنجکاوی و فشار منابع/هم‌خونی', significance: 0.95 }, ctx);
}
export function handleExpeditionReturn(s: WorldState, r: Rng, ctx: SimContext, id: string, sector: number, delta: number, time: number) {
  const h = s.humans[id]; if (!h || h.status !== 'alive' || !h.away) return;
  const days = h.away.until - (h.away.until - 0); void days;
  const dur = Math.max(10, (s.exploration[sector] + delta) * 2);
  const danger = 0.12 + 0.05 * Object.values(s.locations).filter((l) => sectorOf(l.x, l.z) === sector).reduce((a, l) => Math.max(a, l.danger), 0);
  const deathP = 1 - Math.exp(-dur * 0.0006 * (1 + danger * 3) * (1 + (1 - h.body.health / 100)) * (1.3 - 0.4 * h.behavior.threatSensitivity));
  h.away = undefined; h.activity = 'idle'; h.target = undefined; h.body.nutrition = 60; h.body.hydration = 70; h.body.energy = 40; h.nextDecision = time;
  if (r.chance(deathP)) { die(s, ctx, h, 'مرگ در سفر اکتشافی', time); return; }
  const seaCap = SEA_CAP_SECTORS.includes(sector) && settlementKnow(s, h.settlementId, 'boat_building') < 0.35 ? 6 : 1e9;
  const before = s.exploration[sector]; const after = Math.min(before + delta, Math.max(before, seaCap));
  s.exploration[sector] = after;
  const found: string[] = [];
  for (const l of Object.values(s.locations)) {
    if (l.discovered || sectorOf(l.x, l.z) !== sector || l.distanceDays > after) continue;
    l.discovered = true; found.push(l.name); observePlace(s, r, h, l);
    recordFirst(s, 'first_discovery_' + l.kind, { category: 'exploration', kind: 'first_discovery_' + l.kind, title: `کشف ${l.name}`, text: `${fullName(h)} در سفر به ${SECTOR_FA[sector]}، ${l.name} را یافت.`, locationId: l.id, actors: [h.id], cause: 'اکتشاف', significance: 0.8 }, ctx);
  }
  let contacted: RemoteSociety | null = null;
  for (const soc of Object.values(s.remote)) if (!soc.discovered && soc.sector === sector && soc.distanceDays <= after + 6) { contacted = soc; break; }
  remember(s, h, { kind: 'episodic', summary: `از سفر به ${SECTOR_FA[sector]} برگشتم؛ ${found.length ? 'جاهای تازه دیدم: ' + found.join('، ') : 'چیز تازه‌ای نیافتم اما راه‌ها را بهتر شناختم'}.`, importance: 0.8, valence: 0.4 });
  h.emotions.interest = clamp(h.emotions.interest + 0.2); h.needs.purpose = clamp(h.needs.purpose + 0.25); h.skills.explore = clamp((h.skills.explore || 0) + 0.12);
  if (contacted) firstContact(s, r, ctx, h, contacted, time);
  else record(s, { category: 'exploration', kind: 'expedition_return', title: 'بازگشت اکتشاف', text: `${fullName(h)} از ${SECTOR_FA[sector]} بازگشت؛ شعاع شناخته‌شده به ${after.toFixed(0)} روز راه رسید.`, actors: [h.id], cause: 'اکتشاف', significance: 0.3 }, ctx);
}
function firstContact(s: WorldState, r: Rng, ctx: SimContext, h: Human, soc: RemoteSociety, time: number) {
  soc.discovered = true; soc.contactTime = time; soc.relation = clamp(0.1 + 0.4 * h.personality.agreeableness - soc.hostile * 0.4 + r.gauss(0, 0.12), -1, 1);
  const kind = soc.relation > 0.1 ? 'دوستانه' : soc.relation > -0.2 ? 'محتاطانه' : 'خصمانه';
  recordFirst(s, 'first_contact', { category: 'contact', kind: 'first_contact', title: 'نخستین برخورد با جامعهٔ دیگر', text: `${fullName(h)} با مردم «${soc.name}» (حدود ${soc.population} نفر) در ${SECTOR_FA[soc.sector]} روبه‌رو شد؛ برخوردی ${kind}.`, actors: [h.id], cause: 'اکتشاف دوربرد', consequence: 'امکان تجارت، انتقال دانش و آمیزش ژنتیکی', significance: 1 }, ctx);
  record(s, { category: 'contact', kind: 'contact', title: `تماس با ${soc.name}`, text: `رابطه با ${soc.name}: ${kind}.`, actors: [h.id], cause: 'اکتشاف', significance: 0.8 }, ctx);
  // the explorer actually learns things there: visible techniques & some words
  for (const t of TECHS) if (soc.techs.includes(t.id) && t.prereq.every((p) => (h.knowledge[p] || 0) >= 0.3) && (h.knowledge[t.id] || 0) < 0.3) h.knowledge[t.id] = 0.3 + 0.1 * h.cognition.learning;
  const L = s.languages[h.languageId], R = s.languages[soc.languageId];
  if (L && R) for (const c of ['water', 'friend', 'food', 'come']) { const nw = R.lexicon[c]; if (nw && !L.lexicon['loan_' + c]) L.lexicon['loan_' + c] = nw; }
  h.facts.push({ text: `مردمی به نام ${soc.name} در ${SECTOR_FA[soc.sector]} زندگی می‌کنند`, source: 'experienced', confidence: 1, t: time });
  s.culture.counters.contacts = (s.culture.counters.contacts || 0) + 1;
  if (soc.relation > -0.1) schedule(s, time + 40 + r.range(0, 30), 'immigrants', { societyId: soc.id, n: 2 + (soc.relation > 0.3 ? 1 : 0), reason: 'دعوت پس از آشنایی' }, 5);
}
export function handleImmigrants(s: WorldState, r: Rng, ctx: SimContext, societyId: string, n: number, time: number, reason: string) {
  const soc = s.remote[societyId]; if (!soc) return;
  const st = Object.values(s.settlements).filter((x) => !x.dead).sort((a, b) => Object.values(s.humans).filter((h) => h.settlementId === b.id).length - Object.values(s.humans).filter((h) => h.settlementId === a.id).length)[0];
  if (!st) return;
  const arrived: Human[] = [];
  for (let i = 0; i < n; i++) {
    const sex = i % 2 === 0 ? (r.chance(0.5) ? 'male' : 'female') : arrived[i - 1]?.sex === 'male' ? 'female' : 'male';
    const h = createHuman(s, r, { sex, genome: createFounderGenome(r, 'tmp', soc.origin, soc.traits), ageYears: r.range(19, 36), generation: 0, origin: soc.origin, languageId: soc.languageId, settlementId: st.id, locationId: st.locationId, name: makeName(s, r, soc.languageId, sex) });
    for (const t of soc.techs) h.knowledge[t] = clamp(r.range(0.35, 0.8));
    h.knowledge = Object.fromEntries(Object.entries(h.knowledge).filter(([t]) => (TECHS.find((x) => x.id === t)?.prereq ?? []).every((p) => (h.knowledge[p] || 0) >= 0.3)));
    for (const k of r.int(0, 1) ? ['forage', 'craft'] : ['hunt', 'build']) h.skills[k] = r.range(0.25, 0.6);
    h.fluency = 0.35; h.reputation = 0.4; h.generation = Math.max(1, Math.round(r.range(1, 2)));
    const loc = s.locations[st.locationId]; if (loc) observePlace(s, r, h, loc);
    scheduleStages(s, h); arrived.push(h);
    remember(s, h, { kind: 'episodic', summary: `از ${soc.name} به ${st.name} آمدم؛ ${reason}.`, importance: 0.9, valence: 0.2 });
  }
  s.stats.immigrants += arrived.length; soc.migrantsSent += arrived.length; soc.population = Math.max(10, soc.population - arrived.length);
  recordFirst(s, 'first_immigration', { category: 'migration', kind: 'first_immigration', title: 'نخستین مهاجرت به سکونتگاه', text: `${arrived.length} نفر از مردم ${soc.name} به ${st.name} پیوستند و ژن، زبان و دانش تازه آوردند.`, locationId: st.locationId, actors: arrived.map((h) => h.id), cause: reason, consequence: 'تنوع ژنتیکی و فرهنگی بیشتر', significance: 1 }, ctx);
  record(s, { category: 'migration', kind: 'immigration', title: `ورود مهاجران از ${soc.name}`, text: `${arrived.map((h) => fullName(h)).join('، ')} به ${st.name} آمدند.`, locationId: st.locationId, actors: arrived.map((h) => h.id), cause: reason, significance: 0.7 }, ctx);
  const natives = Object.values(s.humans).filter((h) => h.status === 'alive' && h.settlementId === st.id && !arrived.includes(h) && (s.time - h.birthTime) / DAYS_PER_YEAR >= 14);
  for (const h of arrived) for (const nv of natives.slice(0, 4)) { const a = similarity(s, h.languageId, nv.languageId); void a; }
}
/** Yearly coarse simulation of distant civilisations (level 4: civilisation simulation). */
export function remoteYear(s: WorldState, r: Rng, ctx: SimContext) {
  for (const soc of Object.values(s.remote)) {
    const cap = 100 + 120 * soc.techs.length + (soc.techs.includes('plant_cultivation') ? 600 : 0);
    soc.population = Math.max(15, Math.round(soc.population + soc.population * 0.016 * (1 - soc.population / cap) + r.gauss(0, soc.population * 0.01)));
    const pool = TECHS.filter((t) => !soc.techs.includes(t.id) && t.prereq.every((p) => soc.techs.includes(p)));
    if (pool.length && r.chance(Math.min(0.12, soc.population * 0.00012))) { const t = r.pick(pool); soc.techs.push(t.id); soc.history.push(`سال ${Math.floor(s.time / DAYS_PER_YEAR) + 1}: ${t.name}`); }
    soc.relation = clamp(soc.relation + r.gauss(0, 0.04) + (soc.discovered ? -soc.hostile * 0.015 + 0.01 : 0), -1, 1);
    if (!soc.discovered) continue;
    const st = Object.values(s.settlements).find((x) => !x.dead); if (!st) continue;
    const ppl = Object.values(s.humans).filter((h) => h.status === 'alive' && h.settlementId === st.id);
    // trade-driven migration: couples/individuals seeking opportunity when relations are good and the settlement has room
    if (soc.relation > 0.2 && st.stock.food > ppl.length * 10 && r.chance(0.2 + 0.2 * soc.relation)) schedule(s, s.time + r.range(20, 200), 'immigrants', { societyId: soc.id, n: r.int(1, 3), reason: 'مهاجرت برای فرصت بهتر و تجارت' }, 5);
    if (soc.relation < -0.35 && soc.hostile > 0.45 && r.chance(0.25) && ppl.length > 3) raid(s, r, ctx, soc, st, ppl);
    else if (soc.relation > 0.25 && soc.history.some((x) => x.startsWith('درگیری'))) { soc.history = soc.history.filter((x) => !x.startsWith('درگیری')); recordFirst(s, 'first_peace_treaty', { category: 'contact', kind: 'first_peace_treaty', title: 'نخستین صلح', text: `پس از دشمنی، مردم ${soc.name} و ${st.name} آشتی کردند.`, cause: 'بهبود رابطه', significance: 1 }, ctx); }
  }
}
function raid(s: WorldState, r: Rng, ctx: SimContext, soc: RemoteSociety, st: Settlement, ppl: Human[]) {
  const adults = ppl.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR >= 18);
  const casualties = r.int(0, Math.min(2, Math.floor(adults.length / 3)));
  const victims = [...adults].sort(() => r.next() - 0.5).slice(0, casualties);
  st.stock.food *= 0.7; st.stock.tools *= 0.8;
  for (const v of victims) die(s, ctx, v, 'درگیری با غارتگران');
  soc.history.push('درگیری');
  recordFirst(s, 'first_war', { category: 'conflict', kind: 'first_war', title: 'نخستین جنگ', text: `گروهی از ${soc.name} به ${st.name} یورش بردند؛ ${casualties} کشته و بخشی از ذخایر غارت شد.`, locationId: st.locationId, actors: victims.map((v) => v.id), cause: 'دشمنی و کمبود منابع', significance: 1 }, ctx);
  record(s, { category: 'conflict', kind: 'raid', title: `یورش ${soc.name}`, text: `${casualties} کشته؛ ذخایر ${st.name} کاهش یافت.`, locationId: st.locationId, cause: 'خصومت', significance: 0.8 }, ctx);
  soc.relation = clamp(soc.relation - 0.1);
}
/** Mate scarcity pressure: share of fertile adults with NO eligible non-kin partner. Drives exploration (gene flow). */
export function computeMatePressure(s: WorldState, cache: SimCache) {
  const ad = cache.alive.filter((h) => { const a = (s.time - h.birthTime) / DAYS_PER_YEAR; return a >= 16 && a <= 48; });
  if (ad.length < 2) { s.culture.counters.matePressure = ad.length ? 80 : 0; return; }
  let stuck = 0;
  for (const h of ad) {
    const ok = ad.some((o) => o.id !== h.id && o.sex !== h.sex && mateCheck(s, h, o).ok);
    if (!ok) stuck++;
  }
  s.culture.counters.matePressure = Math.round((stuck / ad.length) * 100);
  if (stuck / ad.length > 0.5 && cache.alive.length > 3) {
    recordFirst(s, 'genetic_bottleneck', { category: 'population', kind: 'genetic_bottleneck', title: 'گلوگاه ژنتیکی', text: 'بیشتر بزرگسالان دیگر شریک غیرخویشاوند مناسبی ندارند؛ خطر هم‌خونی جدی شد.', cause: 'جمعیت بنیان‌گذار کوچک و نبود جریان ژن', consequence: 'فشار برای اکتشاف و یافتن جوامع دیگر', significance: 0.95 }, undefined);
  }
}
/** Group migration to found a new settlement when the old one is stressed and a better known location exists. */
export function migrationYear(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache) {
  for (const st of Object.values(s.settlements)) {
    if (st.dead) continue; const info = cache.bySettlement.get(st.id); if (!info || info.pop < 12) continue;
    const stressed = info.foodPerCapita < 10 || info.shelterFrac < 0.4 || st.shortages > 1;
    if (!stressed && info.pop < 40) continue;
    const taken = new Set(Object.values(s.settlements).filter((x) => !x.dead).map((x) => x.locationId));
    const cands = Object.values(s.locations).filter((l) => l.discovered && !taken.has(l.id) && ['valley', 'meadow', 'lake', 'coast', 'forest', 'marsh'].includes(l.kind));
    const dest = cands.sort((a, b) => foodCapacity(b) - foodCapacity(a))[0]; if (!dest) continue;
    const here = s.locations[st.locationId];
    if (foodCapacity(dest) < foodCapacity(here) * 0.6) continue;
    const fams = new Map<string, Human[]>();
    for (const h of info.members) if (h.familyId) (fams.get(h.familyId) ?? fams.set(h.familyId, []).get(h.familyId)!).push(h);
    const group: Human[] = []; const pick = [...fams.values()].filter((g) => g.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR >= 18).length >= 2).sort((a, b) => b.length - a.length);
    for (const g of pick) { if (group.length >= Math.max(5, Math.floor(info.pop * 0.35))) break; if (g.some((h) => group.includes(h))) continue; if (g.some((h) => h.body.pregnancy && h.body.pregnancy.trimester >= 3)) continue; group.push(...g); }
    if (group.length < 4 || group.length > info.pop - 4) continue;
    foundSettlement(s, r, ctx, st, dest, group);
    return;
  }
}
export function foundSettlement(s: WorldState, r: Rng, ctx: SimContext, from: Settlement, dest: Location, group: Human[]) {
  const id = newId(s, 's');
  const share = group.length / Math.max(1, Object.values(s.humans).filter((h) => h.status === 'alive' && h.settlementId === from.id).length);
  const stock = { ...from.stock }; const out: any = {};
  for (const k of Object.keys(stock) as (keyof typeof stock)[]) { out[k] = stock[k] * share * 0.7; from.stock[k] -= out[k]; }
  const lead = group.find((h) => h.id === from.governance.leaderId) ?? [...group].sort((a, b) => b.reputation - a.reputation)[0];
  const nm = from.languageId ? `${word(s, r, from.languageId, 'home')} ${dest.name.split(' ')[0]}` : dest.name;
  const ns: Settlement = {
    id, name: nm, locationId: dest.id, x: dest.x, z: dest.z, founded: s.time, stock: out, languageId: from.languageId, shortages: 0, harvests: 0, dead: false, prices: {}, surplusYears: 0, faminesYears: 0, waterStore: 0,
    governance: { form: 'none', councilIds: [], laws: [...from.governance.laws], since: s.time, legitimacy: 0.5, history: [] },
  };
  s.settlements[id] = ns;
  for (const h of group) { h.settlementId = id; h.locationId = dest.id; observePlace(s, r, h, dest); remember(s, h, { kind: 'episodic', summary: `همراه گروهی به ${dest.name} کوچ کردیم تا ${nm} را بسازیم.`, importance: 0.9, valence: 0.2 }); h.emotions.interest = clamp(h.emotions.interest + 0.2); }
  s.stats.migrations++;
  const first = recordFirst(s, 'first_migration', { category: 'migration', kind: 'first_migration', title: 'نخستین مهاجرت', text: `${group.length} نفر به رهبری ${fullName(lead)} از ${from.name} به ${dest.name} کوچ کردند و سکونتگاه ${nm} را بنیان نهادند.`, locationId: dest.id, actors: group.slice(0, 5).map((h) => h.id), cause: 'فشار منابع/ازدحام و شناخت منطقهٔ بهتر', significance: 1 }, ctx);
  if (!first) record(s, { category: 'migration', kind: 'migration', title: 'سکونتگاه تازه', text: `${group.length} نفر ${nm} را در ${dest.name} بنیان نهادند.`, locationId: dest.id, cause: 'فشار منابع', significance: 0.75 }, ctx);
  void createFamily;
}
