import type { Human, OfflineReport, SimContext, WorldState, ScheduledEvent, Settlement } from '../core/types';
import { Rng, clamp, rngOf } from '../core/rng';
import { DAYS_PER_YEAR, toWorldTime } from '../core/WorldClock';
import { popDue, schedule } from '../core/EventScheduler';
import { updateWeather } from '../world/ClimateSystem';
import { stepEcosystem, KIND_TEMP } from '../world/Ecosystem';
import { buildCache, type SimCache, type SettlementInfo } from './SimCache';
import { growBody, updateBody, mortalityHazard, causeOfDeath, dailyFoodNeed, type BodyEnv } from '../humans/BiologySystem';
import { die } from '../humans/DeathSystem';
import { onStage } from '../humans/LifeCycleSystem';
import { handleBirth, handleCoupleReview, handlePregStage } from '../humans/ReproductionSystem';
import { decide } from '../ai/FallbackBrain';
import { validateAction } from '../ai/ActionValidator';
import { applyDecision, runActivity, WORKLOAD, updateOccupation } from './Activities';
import { settlementKnow, invalidateKnowledge } from '../civilization/KnowledgeTransfer';
import { interact, maybeBreakUp, tryPartnership } from '../social/SocialSystem';
import { planProjects, maintainBuildings, handleCropReady } from '../civilization/ConstructionSystem';
import { cultureYear, politicsYear } from '../civilization/CultureSystem';
import { computeMatePressure, handleExpeditionReturn, handleImmigrants, migrationYear, remoteYear } from '../civilization/MigrationSystem';
import { consolidate, observePlace, remember } from '../memory/MemoryManager';
import { record, recordFirst } from '../history/WorldChronicle';
import { kinship } from '../family/KinshipRules';
import { fullName } from '../humans/Human';
import { diversityNow } from './Metrics';
import { foodAvailable } from '../world/Ecosystem';

const nearWater = (s: WorldState, x: number, z: number) => {
  let a = 0, q = 0.8;
  for (const l of Object.values(s.locations)) if (l.discovered && Math.hypot(l.x - x, l.z - z) < 62 && l.water > a) { a = l.water; q = l.waterQuality; }
  return { access: a, quality: q };
};

/** Advances the whole world by `dt` simulated days (dt is arbitrary: a render-frame slice or an offline chunk). */
export function stepWorld(s: WorldState, ctx: SimContext, dt: number): void {
  if (!(dt > 0)) return;
  const r = rngOf(s);
  const t0 = s.time, t1 = t0 + dt;
  const cache = buildCache(s);
  updateWeather(s, r, dt);
  stepEcosystem(s, dt);
  economy(s, r, ctx, cache, dt);
  let budget = ctx.online ? 30 : 12;
  for (const h of cache.alive) { if (h.status === 'alive') stepHuman(s, r, ctx, cache, h, dt, () => budget-- > 0); }
  // child care relaxation: care level tracks supplied vs. demanded caregiver time
  for (const info of cache.bySettlement.values()) for (const c of info.children) {
    if (c.status !== 'alive') continue;
    const ca = (t0 - c.birthTime) / DAYS_PER_YEAR; const demand = ca < 2 ? 1 : ca < 5 ? 0.6 : ca < 8 ? 0.3 : 0.1;
    const given = (cache.careGiven.get(c.id) || 0) / dt;
    const guardianHere = [c.motherId, c.fatherId, c.guardianId].some((id) => { const g = id ? s.humans[id] : undefined; return g && g.status === 'alive' && g.settlementId === c.settlementId && !g.away; });
    const target = clamp((guardianHere ? 0.5 : 0.1) + given / demand * (guardianHere ? 0.6 : 1), 0, 1); // a present parent/guardian gives baseline care; active tending provides the rest
    c.body.care = clamp(c.body.care + (target - c.body.care) * (1 - Math.exp(-dt / 3)));
    if (ca < 12 && c.body.care < 0.3) { c.emotions.fear = clamp(c.emotions.fear + 0.01 * dt); c.emotions.sadness = clamp(c.emotions.sadness + 0.01 * dt); }
  }
  s.time = t1;
  // ---- discrete events in strict (time, priority, id) order ----
  let ev: ScheduledEvent | null; let guard = 0;
  while ((ev = popDue(s, t1)) && guard++ < 50000) { s.time = Math.max(ev.time, t0 - 1e6); handleEvent(s, r, ctx, ev); }
  s.time = t1;
  const alive = Object.values(s.humans).filter((h) => h.status === 'alive').length;
  if (alive > s.stats.peak) s.stats.peak = alive;
  if (alive === 0 && !s.chronicle.some((c) => c.kind === 'extinction')) record(s, { category: 'world', kind: 'extinction', title: 'انقراض', text: 'آخرین انسان درگذشت؛ جمعیت منقرض شد، اما تاریخ برای همیشه می‌ماند.', cause: 'ناکامی در بقا یا گلوگاه ژنتیکی', significance: 1 }, ctx);
  s.meta.lastSimTick = t1;
}

function economy(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache, dt: number) {
  const cooking = (sid: string) => settlementKnow(s, sid, 'cooking');
  for (const info of cache.bySettlement.values()) {
    const st = s.settlements[info.id]; if (!st || st.dead) continue;
    if (info.pop === 0) { st.dead = true; continue; }
    const sto = st.stock;
    const spoil = 0.009 * (1 - 0.55 * settlementKnow(s, st.id, 'food_storage') * 0.8) * (info.builtTypes.storage ? 0.55 : 1) * (1 - 0.2 * settlementKnow(s, st.id, 'pottery')) * (s.weather.temp > 22 ? 1.5 : s.weather.temp < 3 ? 0.6 : 1);
    sto.food *= Math.exp(-spoil * dt); sto.cloth *= Math.exp(-0.0003 * dt); sto.tools = Math.max(0, sto.tools - 0.0005 * info.pop * dt);
    // feeding: dependants first; with a food-sharing law the rest are served by need, otherwise by standing
    const q = 1 + 0.2 * cooking(st.id);
    const here = info.members.filter((h) => !h.away);
    const dep = (h: Human) => ((s.time - h.birthTime) / DAYS_PER_YEAR < 12 || h.body.pregnancy || h.body.conditions.length ? 0 : 1);
    const law = st.governance.laws.some((l) => l.kind === 'share_food');
    here.sort((a, b) => dep(a) - dep(b) || ((law || info.pop <= 14) ? a.body.nutrition - b.body.nutrition : b.reputation - a.reputation));
    let hungry = 0;
    for (const h of here) {
      const ageY = (s.time - h.birthTime) / DAYS_PER_YEAR;
      const need = dailyFoodNeed(h, ageY, !!(h.body.lastBirth && s.time - h.body.lastBirth < 400));
      let want = clamp((100 - h.body.nutrition) / (4 * q), 0, need * dt * 2.5);
      if (ageY < 2) want *= clamp(h.body.care * 1.2, 0.1, 1);
      const eat = Math.min(want, sto.food); sto.food -= eat; h.body.nutrition = clamp(h.body.nutrition + eat * 4 * q, 0, 100);
      if (eat < want * 0.6) hungry++;
    }
    // water store: used only when natural access is poor
    const w = nearWater(s, st.x, st.z); if (w.access < 0.5 && st.waterStore > 0) st.waterStore = Math.max(0, st.waterStore - info.pop * 0.25 * dt);
    st.prices.food = clamp(1 / Math.max(0.15, info.foodPerCapita / 10), 0.2, 8); st.prices.wood = clamp(20 / Math.max(2, sto.wood), 0.2, 8); st.prices.stone = clamp(20 / Math.max(2, sto.stone), 0.2, 8);
    if (hungry > 0 && sto.food < 1 && s.time - (s.culture.counters.lastShortage ?? -1e9) > 60) {
      s.culture.counters.lastShortage = s.time; st.shortages++;
      record(s, { category: 'survival', kind: 'food_shortage', title: 'کمبود غذا', text: `ذخیرهٔ غذای ${st.name} ته کشید؛ ${hungry} نفر گرسنه ماندند.`, locationId: st.locationId, cause: 'مصرف بیش از تولید', consequence: 'گرسنگی، اختلاف و فشار برای مهاجرت یا کشاورزی', significance: 0.55 }, ctx);
      recordFirst(s, 'first_famine', { category: 'survival', kind: 'first_famine', title: 'نخستین قحطی', text: `${st.name} برای نخستین بار با گرسنگی روبه‌رو شد.`, locationId: st.locationId, cause: 'منابع محدود', significance: 0.9 }, ctx);
      crisis(s, r, ctx, st, info);
    }
  }
}
function crisis(s: WorldState, r: Rng, ctx: SimContext, st: Settlement, info: SettlementInfo) {
  const adults = info.members.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR >= 18); if (!adults.length) return;
  const lead = adults.find((h) => h.id === st.governance.leaderId) ?? adults.sort((a, b) => b.cognition.planning - a.cognition.planning)[0];
  // local default: those who plan well ration for the weak, others push foraging
  s.culture.counters.focus_food_until = s.time + 60;
  for (const h of info.members) { h.emotions.anxiety = clamp(h.emotions.anxiety + 0.15); if (r.chance(0.6)) remember(s, h, { kind: 'episodic', summary: 'غذا کم شد؛ همه نگران بودیم.', importance: 0.7, valence: -0.6, key: 'hunger_crisis' }); }
  ctx.trigger?.({ kind: 'crisis', priority: 9, characterId: lead.id, situation: 'food_crisis', stateTime: s.time, payload: { settlementId: st.id },
    options: [{ id: 'ration', label: 'جیره‌بندی و اولویت کودکان' }, { id: 'hunt_more', label: 'تمرکز بر شکار' }, { id: 'forage_more', label: 'جمع‌آوری گسترده‌تر' }, { id: 'explore_food', label: 'جست‌وجوی منابع تازه' }] });
}

function stepHuman(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache, h: Human, dt: number, canInteract: () => boolean) {
  const ageY = (s.time - h.birthTime) / DAYS_PER_YEAR;
  growBody(h, ageY, dt);
  if (h.away) return; // away on expedition: provisions carried; biology resumes on return
  const st = s.settlements[h.settlementId]; const info = cache.bySettlement.get(h.settlementId); if (!st || !info) return;
  const loc = s.locations[h.locationId] ?? s.locations[st.locationId];
  const temp = s.weather.temp + (KIND_TEMP[loc.kind] ?? 0);
  const fire = settlementKnow(s, st.id, 'fire_making') > 0.3 && st.stock.wood > 0.3 ? 1 : 0;
  const protection = clamp(0.7 * info.shelterFrac + 0.13 * fire + 0.12 * (st.stock.cloth > info.pop * 0.4 ? 1 : 0) + 0.05);
  const w = nearWater(s, st.x, st.z); const storeOk = w.access < 0.5 && st.waterStore > 0.5;
  const nSick = info.sick.filter((c) => c.body.conditions.some((x) => x.contagious)).length;
  const hasInfant = h.childrenIds.some((c) => { const ch = s.humans[c]; return ch && ch.status === 'alive' && (s.time - ch.birthTime) / DAYS_PER_YEAR < 1; });
  const cold = Math.max(0, 6 - temp) / 18 * (1 - protection);
  const env: BodyEnv = {
    temp, protection, waterAccess: storeOk ? 0.65 : w.access, waterQuality: clamp(w.quality * (0.82 + 0.18 * settlementKnow(s, st.id, 'cooking')) - 0.2 * s.weather.drought), crowding: clamp(info.pop / Math.max(1, info.shelterCap) - 1, 0, 1) * 0.5 + info.pop / 120,
    contagious: Math.min(1, (nSick * 2) / Math.max(2, info.pop)), medic: clamp(0.5 * settlementKnow(s, st.id, 'herbal_medicine') + 0.5 * settlementKnow(s, st.id, 'medical_practice') + (info.builtTypes.healer ? 0.2 : 0)),
    workload: WORKLOAD[h.activity] ?? 0.5,
    sleepQuality: clamp(0.62 + 0.28 * info.shelterFrac + 0.08 * h.needs.safety - 0.22 * s.weather.rain * (1 - protection) - cold * 0.5 - (hasInfant ? 0.1 : 0)),
  };
  updateBody(s, r, h, dt, env, ageY);
  if (h.body.health <= 0) { die(s, ctx, h, causeOfDeath(h, ageY)); return; }
  if (r.chance(1 - Math.exp(-mortalityHazard(h, ageY, env.medic) * dt))) { die(s, ctx, h, causeOfDeath(h, ageY)); return; }
  psych(s, h, info, st, loc.danger, protection, dt, env.workload, cold);
  if (h.fluency < 1 && h.languageId === st.languageId) h.fluency = clamp(h.fluency + 0.0004 * dt);
  // ---- decision (perception -> need/goal evaluation -> action proposal -> world-rule validation -> execution) ----
  const critical = (h.body.nutrition < 15 && !['forage', 'hunt', 'fish', 'tend_child'].includes(h.activity)) || h.body.health < 25;
  if (s.time >= h.nextDecision || (critical && s.time - h.actSince > 0.5)) {
    let done = false;
    if (h.intent && h.intent.until > s.time) {
      const v = validateAction(s, h, { type: h.intent.type as any, target: h.intent.target }, cache);
      if (v.ok) { applyDecision(s, r, h, h.intent.type as any, h.intent.target, h.intent.reason, h.intent.source, cache, ctx); done = true; }
      else h.intent = undefined;
    } else h.intent = undefined;
    if (!done) { const d = decide(s, r, h, cache); applyDecision(s, r, h, d.action.type, d.action.target, d.why, 'local', cache, ctx); }
    if (h.away) return;
  }
  runActivity(s, r, ctx, cache, h, dt, ageY);
  // periodic place perception & routine social contact (evening gathering)
  if (h.locationId && s.time - (h.beliefs[h.locationId]?.seen ?? -1e9) > 12) { const l = s.locations[h.locationId]; if (l?.discovered) observePlace(s, r, h, l); }
  if (info.pop > 1 && ageY >= 2 && h.activity !== 'socialize' && canInteract() && r.chance(1 - Math.exp(-0.45 * dt))) {
    const o = r.weighted(info.members.filter((m) => m.id !== h.id && !m.away && m.status === 'alive' && (s.time - m.birthTime) / DAYS_PER_YEAR >= 2), (m) => { const x = h.relationships[m.id]; return 0.3 + (x ? x.familiarity + x.romance : 0.4) + (m.activity === h.activity && m.target === h.target ? 0.5 : 0); });
    if (o) {
      const co = o.activity === h.activity && o.target === h.target && ['build', 'hunt', 'forage', 'farm'].includes(h.activity);
      const res = interact(s, r, ctx, h, o, co ? 'plan' : undefined, s.locations[h.locationId]?.name);
      if (co) { const x = h.relationships[o.id]; x.trust = clamp(x.trust + 0.02); x.shared = clamp(x.shared + 0.03); }
      if (res.positive && ageY >= 18 && r.chance(0.06)) tryPartnership(s, r, ctx, h, o);
    }
  }
  void foodAvailable;
}
function psych(s: WorldState, h: Human, info: SettlementInfo, st: Settlement, danger: number, protection: number, dt: number, work: number, cold: number) {
  const N = h.needs, E = h.emotions, P = h.personality;
  const kin = [h.motherId, h.fatherId, ...h.partnerIds, ...h.childrenIds].filter((id) => id && s.humans[id!]?.status === 'alive' && s.humans[id!].settlementId === h.settlementId).length;
  N.social = clamp(N.social - (0.05 + 0.06 * P.extraversion) * dt);
  N.belonging = clamp(N.belonging + ((kin > 0 ? 0.55 + Math.min(0.4, kin * 0.12) : 0.3 + (info.pop > 3 ? 0.1 : 0)) - N.belonging) * (1 - Math.exp(-dt / 20)));
  N.activity = clamp(N.activity + (work > 0.6 ? 0.04 : -0.05) * dt);
  N.purpose = clamp(N.purpose - 0.012 * dt + (h.goals.length ? 0.003 * dt : 0));
  N.safety = clamp(1 - danger * (1 - protection) * (0.5 + h.behavior.threatSensitivity) - 0.25 * s.weather.storm - cold * 0.6 + Math.min(0.15, info.pop * 0.02));
  const m = (N.food + N.water + N.sleep + N.safety + N.health + N.social + N.belonging + N.purpose) / 8;
  const k = 1 - Math.exp(-dt / 6);
  const T: Record<string, number> = {
    joy: 0.15 + 0.6 * m, sadness: 0.05 + 0.35 * (1 - N.belonging), fear: 0.05 + 0.5 * (1 - N.safety) * (0.4 + h.behavior.threatSensitivity), anger: 0.04 + 0.3 * (1 - N.food) + 0.1 * (1 - N.sleep),
    anxiety: 0.08 + 0.3 * P.neuroticism + 0.4 * (1 - N.safety) + 0.3 * (1 - N.food), interest: 0.25 + 0.45 * h.behavior.curiosity, trust: 0.25 + 0.4 * P.agreeableness,
    belonging: N.belonging, loneliness: (1 - N.social) * 0.8, jealousy: 0.03, contentment: m,
  };
  for (const key in T) (E as any)[key] = clamp((E as any)[key] + (T[key] - (E as any)[key]) * k);
  h.reputation = clamp(h.reputation + (0.5 - h.reputation) * 0.0004 * dt);
  void st;
}

// ================= events =================
export function handleEvent(s: WorldState, r: Rng, ctx: SimContext, ev: ScheduledEvent) {
  const d = ev.data; const t = ev.time;
  switch (ev.type) {
    case 'stage': { const h = s.humans[d.id]; if (h) onStage(s, ctx, h, d.stage, t); break; }
    case 'couple_review': {
      if (maybeBreakUp(s, r, ctx, d.a, d.b)) break;
      handleCoupleReview(s, r, ctx, d.a, d.b, t); break;
    }
    case 'preg_stage': handlePregStage(s, ctx, d.motherId, d.trimester, t); break;
    case 'birth': handleBirth(s, r, ctx, d.motherId, t); invalidateKnowledge(s); break;
    case 'crop_ready': handleCropReady(s, d.id); break;
    case 'expedition_return': handleExpeditionReturn(s, r, ctx, d.id, d.sector, d.delta, t); break;
    case 'immigrants': handleImmigrants(s, r, ctx, d.societyId, d.n, t, d.reason); invalidateKnowledge(s); break;
    case 'season': {
      const w = toWorldTime(t);
      record(s, { category: 'world', kind: 'season', title: `آغاز ${({ spring: 'بهار', summer: 'تابستان', autumn: 'پاییز', winter: 'زمستان' } as any)[w.season]}`, text: `فصل عوض شد؛ دما ${s.weather.temp.toFixed(0)}°C.`, cause: 'گردش سال', significance: 0.02, time: t }, ctx);
      schedule(s, t + DAYS_PER_YEAR / 4, 'season', {}, 8); ctx.events?.emit('season', w.season); break;
    }
    case 'monthly': {
      const cache = buildCache(s);
      planProjects(s, r, ctx, cache); maintainBuildings(s, ctx, DAYS_PER_YEAR / 12); guardians(s, ctx, cache);
      for (const h of cache.alive) { updateOccupation(h); consolidate(h, s.time); }
      schedule(s, t + DAYS_PER_YEAR / 12, 'monthly', {}, 7); break;
    }
    case 'year': {
      const cache = buildCache(s);
      computeMatePressure(s, cache); remoteYear(s, r, ctx); cultureYear(s, r, ctx, cache); politicsYear(s, r, ctx, cache); migrationYear(s, r, ctx, cache);
      villageAndCity(s, ctx, cache);
      const yr = Math.floor(t / DAYS_PER_YEAR) + 1;
      if (yr % 10 === 0 || yr === 2) {
        const dv = diversityNow(s);
        record(s, { category: 'population', kind: 'census', title: `سرشماری سال ${yr}`, text: `جمعیت زنده ${cache.alive.length}؛ تولد ${s.stats.births}، مرگ ${s.stats.deaths}؛ نسل ${s.stats.maxGeneration}؛ هتروزیگوسیتی ${(dv.heterozygosity * 100).toFixed(0)}٪، هم‌خونی میانگین ${(dv.meanInbreeding * 100).toFixed(1)}٪.`, cause: 'سرشماری سالانه', significance: 0.3, time: t }, ctx);
      }
      for (const st of Object.values(s.settlements)) { if (st.stock.food > 25 * (cache.bySettlement.get(st.id)?.pop ?? 1)) st.surplusYears++; else st.surplusYears = 0; }
      schedule(s, t + DAYS_PER_YEAR, 'year', {}, 8); break;
    }
    default: break;
  }
}
function guardians(s: WorldState, ctx: SimContext, cache: SimCache) {
  for (const c of cache.alive) {
    if ((s.time - c.birthTime) / DAYS_PER_YEAR >= 12) continue;
    const parentAlive = [c.motherId, c.fatherId].some((id) => id && s.humans[id]?.status === 'alive');
    const g = c.guardianId ? s.humans[c.guardianId] : undefined;
    if (parentAlive || (g && g.status === 'alive')) continue;
    const info = cache.bySettlement.get(c.settlementId); if (!info) continue;
    const pool = info.members.filter((h) => h.id !== c.id && (s.time - h.birthTime) / DAYS_PER_YEAR >= 18 && !h.away);
    if (!pool.length) continue;
    const best = pool.map((h) => ({ h, sc: kinship(s, h.id, c.id) * 3 + h.behavior.empathy + (h.partnerIds.length ? 0.2 : 0) - 0.15 * h.childrenIds.filter((x) => s.humans[x]?.status === 'alive').length })).sort((a, b) => b.sc - a.sc)[0].h;
    c.guardianId = best.id;
    record(s, { category: 'life', kind: 'guardianship', title: `سرپرستی ${c.name}`, text: `پس از مرگ والدین، ${fullName(best)} مراقبت از ${fullName(c)} را پذیرفت.`, actors: [c.id, best.id], cause: 'مرگ والدین؛ انتقال مراقبت به خویشاوند/جامعه', significance: 0.6 }, ctx);
    remember(s, best, { kind: 'family', summary: `مسئولیت مراقبت از ${c.name} را بر عهده گرفتم.`, importance: 0.8, subjects: [c.id], valence: 0.2 });
    remember(s, c, { kind: 'family', summary: `${best.name} حالا از من مراقبت می‌کند.`, importance: 0.8, subjects: [best.id], valence: 0.2 });
  }
}
function villageAndCity(s: WorldState, ctx: SimContext, cache: SimCache) {
  for (const st of Object.values(s.settlements)) {
    const info = cache.bySettlement.get(st.id); if (!info || st.dead) continue;
    const nb = Object.values(s.buildings).filter((b) => b.settlementId === st.id && b.builtAt !== null).length;
    if (info.pop >= 8 && nb >= 4 && (info.builtTypes.hut || info.builtTypes.house || info.builtTypes.shelter)) recordFirst(s, 'first_village', { category: 'civilization', kind: 'first_village', title: 'نخستین روستا', text: `${st.name} با ${info.pop} نفر و ${nb} سازه به یک روستا تبدیل شد.`, locationId: st.locationId, cause: 'جمعیت، سرپناه‌های پایدار و کار گروهی', significance: 1 }, ctx);
    if (info.pop >= 150 && nb >= 25 && info.builtTypes.market && info.builtTypes.hall && settlementKnow(s, st.id, 'writing') > 0.3) recordFirst(s, 'first_city', { category: 'civilization', kind: 'first_city', title: 'نخستین شهر', text: `${st.name} با ${info.pop} نفر، بازار، محل اجتماع و نوشتار به شهر تبدیل شد.`, locationId: st.locationId, cause: 'زیرساخت، منابع و دانش', significance: 1 }, ctx);
  }
}

// ================= offline / fast forward =================
export function fastForward(s: WorldState, ctx: SimContext, days: number, onProgress?: (f: number) => void): OfflineReport {
  const t0 = s.time, b0 = s.stats.births, d0 = s.stats.deaths, e0 = s.nextEventId;
  const target = t0 + days; let last = 0;
  while (s.time < target - 1e-9) {
    const pop = Object.keys(s.humans).length;
    const chunk = pop > 600 ? 10 : pop > 150 ? 6 : 4;
    stepWorld(s, ctx, Math.min(chunk, target - s.time));
    const f = (s.time - t0) / Math.max(1e-9, days); if (onProgress && f - last > 0.02) { last = f; onProgress(f); }
  }
  return { fromTime: t0, toTime: s.time, realMs: 0, births: s.stats.births - b0, deaths: s.stats.deaths - d0, events: s.nextEventId - e0, at: Date.now(), note: 'شبیه‌سازی رویدادمحور با گام‌های فشرده؛ بدون اجرای فریم‌های ازدست‌رفته' };
}
export { Rng };
