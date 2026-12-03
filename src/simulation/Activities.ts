import type { ActivityType, Human, SimContext, WorldState, Location } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { BUILDINGS } from '../core/data';
import { DAYS_PER_YEAR, toWorldTime } from '../core/WorldClock';
import type { SimCache } from './SimCache';
import { takeFood, takeWood, takeStone, takeAnimal, takeHerbs, foodAvailable, foodCapacity } from '../world/Ecosystem';
import { know, practice, skillGain, transfer, bestTeachable } from '../civilization/KnowledgeTransfer';
import { researchStep } from '../civilization/TechnologySystem';
import { completeBuilding, scheduleCrop } from '../civilization/ConstructionSystem';
import { addCondition } from '../humans/BiologySystem';
import { observePlace, remember } from '../memory/MemoryManager';
import { interact, tryPartnership, rel } from '../social/SocialSystem';
import { record, recordFirst } from '../history/WorldChronicle';
import { makePlaceName } from '../civilization/LanguageSystem';
import { fullName } from '../humans/Human';
import { startExpedition } from '../civilization/MigrationSystem';

export const WORKLOAD: Record<ActivityType, number> = {
  idle: 0.3, sleep: 0.1, rest: 0.15, socialize: 0.35, play: 0.6, forage: 0.8, hunt: 1.4, fish: 0.8, fetch_water: 0.9, gather_wood: 1.2, gather_stone: 1.3,
  build: 1.3, craft: 0.7, farm: 1.1, explore: 1.2, expedition: 1.2, tend_child: 0.5, tend_sick: 0.5, teach: 0.4, learn: 0.4, research: 0.4, govern: 0.3, trade: 0.6, being_cared: 0.1,
};
const SKILL: Partial<Record<ActivityType, string>> = { forage: 'forage', hunt: 'hunt', fish: 'fish', gather_wood: 'gather_wood', gather_stone: 'gather_stone', build: 'build', craft: 'craft', farm: 'farm', explore: 'explore', tend_child: 'care', tend_sick: 'heal', teach: 'teach', research: 'research', govern: 'govern', trade: 'trade' };
export const OCCUPATION_FA: Record<string, string> = { forage: 'جمع‌آورنده', hunt: 'شکارچی', farm: 'کشاورز', build: 'سازنده', craft: 'صنعتگر', tend_sick: 'درمانگر', teach: 'آموزگار', trade: 'تاجر', govern: 'مدیر', fish: 'ماهیگیر', explore: 'کاشف', gather_wood: 'هیزم‌جمع‌کن', gather_stone: 'سنگ‌تراش', research: 'پژوهشگر' };

function injure(s: WorldState, r: Rng, h: Human, dt: number, perDay: number, cause: string) {
  if (r.chance(1 - Math.exp(-perDay * dt))) { addCondition(s, h, 'injury', 0.25 + r.next() * 0.4, cause); h.emotions.fear = clamp(h.emotions.fear + 0.15); h.emotions.sadness = clamp(h.emotions.sadness + 0.05); remember(s, h, { kind: 'episodic', summary: `هنگام کار (${cause}) آسیب دیدم.`, importance: 0.6, valence: -0.6, locationId: h.locationId }); }
}
function poisson(r: Rng, lambda: number) { let L = Math.exp(-lambda), k = 0, p = 1; do { k++; p *= r.next(); } while (p > L && k < 40); return k - 1; }

/** Executes one step (dt days) of the current activity. All effects consume/produce real resources; nothing appears from nowhere. */
export function runActivity(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache, h: Human, dt: number, ageY: number) {
  const st = s.settlements[h.settlementId]; if (!st) return;
  const ageF = ageY < 12 ? 0.25 : ageY < 16 ? 0.55 : ageY < 18 ? 0.85 : 1;
  const preg = h.body.pregnancy ? (h.body.pregnancy.trimester >= 3 ? 0.55 : 0.85) : 1;
  const eff = h.body.vigor * clamp(h.body.energy / 40 + 0.35, 0.3, 1) * ageF * preg * (1 - 0.35 * clamp(h.body.injuryLoad));
  const loc: Location | undefined = h.target ? s.locations[h.target] : undefined;
  const act = h.activity; const tech = (t: string) => 0.5 + 0.5 * know(h, t);
  const sk = (k: string) => 0.55 + 0.9 * (h.skills[k] || 0);
  const info = cache.bySettlement.get(h.settlementId);
  h.actHistory[act] = (h.actHistory[act] || 0) * Math.exp(-dt / 2500) + dt;
  const skillKey = SKILL[act]; if (skillKey) skillGain(h, skillKey, dt, 0.0016 * (act === 'research' ? 0.5 : 1));
  if (act !== 'idle' && act !== 'rest' && act !== 'sleep') researchStep(s, r, ctx, h, dt, act, false);
  const mkFirst = (kind: string, title: string, text: string, sig = 0.8) => recordFirst(s, kind, { category: 'survival', kind, title, text, locationId: h.locationId, actors: [h.id], cause: 'کوشش برای بقا', significance: sig }, ctx);

  switch (act) {
    case 'forage': {
      if (!loc) break;
      const avail = foodAvailable(loc); const dens = clamp((avail / Math.max(1, foodCapacity(loc)) - 0.12) / 0.4, 0, 1);
      const y = 3.0 * dt * eff * sk('forage') * (0.5 + 0.7 * know(h, 'foraging_lore')) * dens * (1 - 0.3 * s.weather.rain);
      const got = takeFood(loc, y); st.stock.food += got;
      if (got > 0 && r.chance(0.2 * dt)) st.stock.seeds += got * 0.04;
      if (know(h, 'herbal_medicine') > 0.3) st.stock.herbs += takeHerbs(loc, 0.25 * dt * eff);
      practice(h, 'foraging_lore', dt, 0.0008); injure(s, r, h, dt, 0.0004 + loc.danger * 0.002, 'گزش یا لغزش');
      if (got > 0.5) mkFirst('first_foraging', 'نخستین جمع‌آوری خوراک', `${fullName(h)} برای نخستین بار خوراکی‌های وحشی ${loc.name} را گرد آورد.`, 0.7);
      break;
    }
    case 'hunt': {
      if (!loc) break; const deer = loc.fauna.deer || 0, hare = loc.fauna.hare || 0;
      const dens = Math.min(1, (deer + hare / 8) / 8);
      const spear = know(h, 'hunting_spears') > 0.2 ? 0.25 + 0.2 * know(h, 'hunting_spears') : 0;
      const p = clamp(0.1 + 0.3 * (h.skills.hunt || 0) + spear + (st.stock.tools > 1 ? 0.06 : 0)) * dens * eff;
      const n = poisson(r, 0.7 * dt * p * 3);
      let meat = 0;
      for (let i = 0; i < n; i++) { const sp = r.chance(deer / (deer + hare / 5 + 0.01)) ? 'deer' : 'hare'; if (takeAnimal(loc, sp, 1) > 0) meat += sp === 'deer' ? 14 : 1.2; }
      st.stock.food += meat * 1.05; practice(h, 'hunting_spears', dt, 0.0007);
      injure(s, r, h, dt, (0.006 + (loc.fauna.wolf || 0) * 0.004) * (spear ? 0.7 : 1.2), meat > 0 ? 'برخورد با شکار' : 'حملهٔ جانور');
      if (meat > 0) mkFirst('first_hunt', 'نخستین شکار', `${fullName(h)} نخستین شکار موفق را انجام داد و غذای گروه را تأمین کرد.`, 0.8);
      break;
    }
    case 'fish': {
      if (!loc) break; const f = loc.fauna.fish || 0; const dens = Math.min(1, f / 60);
      const n = Math.floor(poisson(r, 2.2 * dt * eff * sk('fish') * dens)); const got = takeAnimal(loc, 'fish', n) * 0.9 * (know(h, 'stone_tools') > 0.3 ? 1.2 : 1);
      st.stock.food += got; break;
    }
    case 'fetch_water': st.waterStore = Math.min(60, st.waterStore + 14 * dt * eff); break;
    case 'gather_wood': {
      if (!loc) break; const got = takeWood(loc, 7 * dt * eff * sk('gather_wood') * (st.stock.tools > 0.5 ? 1.5 : 1) * tech('stone_tools')); st.stock.wood += got;
      if (st.stock.tools > 0) st.stock.tools = Math.max(0, st.stock.tools - 0.006 * dt);
      injure(s, r, h, dt, 0.003, 'ضربهٔ ابزار'); break;
    }
    case 'gather_stone': {
      if (!loc) break; const got = takeStone(loc, 4.5 * dt * eff * sk('gather_stone') * (st.stock.tools > 0.5 ? 1.5 : 0.7)); st.stock.stone += got;
      if (know(h, 'copper_working') > 0.3 && loc.ore > 0) { const o = Math.min(loc.ore, 0.8 * dt * eff); loc.ore -= o; st.stock.ore += o; }
      injure(s, r, h, dt, 0.004, 'ریزش سنگ'); break;
    }
    case 'build': {
      const b = h.target ? s.buildings[h.target] : undefined; if (!b || b.builtAt !== null) { h.nextDecision = s.time; break; }
      const take = (k: 'wood' | 'stone') => { const need = b.need[k] - b.have[k]; if (need <= 0) return; const amt = Math.min(need, st.stock[k], 6 * dt * eff + 1); st.stock[k] -= amt; b.have[k] += amt; };
      take('wood'); take('stone');
      const matFrac = Math.min(b.need.wood ? b.have.wood / b.need.wood : 1, b.need.stone ? b.have.stone / b.need.stone : 1);
      const capLabor = b.need.labor * matFrac + 0.25;
      if (b.have.labor < capLabor) {
        b.have.labor = Math.min(capLabor, b.have.labor + dt * eff * sk('build') * (BUILDINGS[b.type].tech ? tech(BUILDINGS[b.type].tech!) : 1));
        b.blocked = undefined; if (!b.builders.includes(h.id)) b.builders.push(h.id);
      } else b.blocked = 'materials';
      b.progress = Math.min(0.99, b.have.labor / b.need.labor * 0.9 + matFrac * 0.1);
      if (BUILDINGS[b.type].tech) practice(h, BUILDINGS[b.type].tech!, dt, 0.0006);
      injure(s, r, h, dt, 0.003, 'سقوط یا ضربه');
      if (b.have.labor >= b.need.labor && b.have.wood >= b.need.wood - 0.01 && b.have.stone >= b.need.stone - 0.01) { completeBuilding(s, r, ctx, b); h.nextDecision = s.time; }
      break;
    }
    case 'craft': {
      const w = Math.min(st.stock.wood, 0.4 * dt * eff), sto = Math.min(st.stock.stone, 0.4 * dt * eff);
      if (know(h, 'stone_tools') > 0.2) { st.stock.wood -= w; st.stock.stone -= sto; st.stock.tools += Math.min(w, sto) * 1.4 * sk('craft') * tech('stone_tools'); mkFirst('first_tool', 'نخستین ابزار', `${fullName(h)} نخستین ابزار سنگی را ساخت.`, 0.85); }
      if (know(h, 'weaving') > 0.2) { st.stock.cloth += 0.12 * dt * eff * sk('craft'); }
      if (know(h, 'copper_working') > 0.3 && st.stock.ore > 1 && (info?.builtTypes.smithy || 0) > 0) { const o = Math.min(st.stock.ore, 0.6 * dt); st.stock.ore -= o; st.stock.metal += o * 0.6; }
      practice(h, 'stone_tools', dt, 0.0005); break;
    }
    case 'farm': {
      const b = h.target ? s.buildings[h.target] : undefined; if (!b?.farm || b.builtAt === null) break;
      const f = b.farm; const season = toWorldTime(s.time).seasonIndex;
      const fl = b.have; // reuse "have" counters for current task labour
      if (f.state === 'fallow') {
        if (st.stock.seeds >= 3 && (season === 0 || season === 1)) {
          fl.labor += dt * eff * sk('farm');
          if (fl.labor >= 4) { st.stock.seeds -= 3; fl.labor = 0; f.state = 'growing'; f.plantedAt = s.time; f.crop = r.pick(['grain', 'grain', 'tuber', 'legume']); const days = f.crop === 'grain' ? 150 : f.crop === 'tuber' ? 120 : 100; f.readyAt = s.time + days; f.care = 0.3; scheduleCrop(s, b, days); mkFirst('first_planting', 'نخستین کاشت', `${fullName(h)} نخستین بذرها را در مزرعه کاشت.`, 0.9); }
        }
      } else if (f.state === 'growing') {
        f.care = clamp(f.care + 0.012 * dt * eff * sk('farm') + (s.weather.drought > 0.5 ? (know(h, 'irrigation') > 0.3 ? 0.01 * dt : 0) : 0));
      } else if (f.state === 'ready') {
        fl.labor += dt * eff * sk('farm');
        if (fl.labor >= 7) {
          fl.labor = 0; const loc2 = s.locations[st.locationId]; const drought = clamp(s.weather.drought * (1 - 0.7 * know(h, 'irrigation')) , 0, 1);
          const amount = 520 * (0.45 + 0.55 * f.care) * (0.4 + (loc2?.soil ?? 0.5)) * (1 - 0.55 * drought);
          st.stock.food += amount; st.stock.seeds += 8; st.harvests++; s.stats.harvests++; s.culture.counters.harvests = (s.culture.counters.harvests || 0) + 1;
          f.state = 'fallow'; f.care = 0.3; if (loc2) loc2.soil = clamp(loc2.soil - 0.01, 0.1, 1);
          recordFirst(s, 'first_harvest', { category: 'survival', kind: 'first_harvest', title: 'نخستین برداشت', text: `${fullName(h)} نخستین محصول مزرعه را برداشت کرد: ${amount.toFixed(0)} واحد غذا.`, locationId: st.locationId, actors: [h.id], cause: 'کاشت و مراقبت', consequence: 'امنیت غذایی و امکان رشد جمعیت', significance: 1 }, ctx);
          practice(h, 'plant_cultivation', 1, 0.01);
        }
      }
      practice(h, 'plant_cultivation', dt, 0.0006); break;
    }
    case 'tend_child': {
      const c = h.target ? s.humans[h.target] : undefined; if (!c) break;
      cache.careGiven.set(c.id, (cache.careGiven.get(c.id) || 0) + dt * clamp(0.5 + eff * 0.6));
      const rc = rel(s, c, h); rc.trust = clamp(rc.trust + 0.003 * dt); rc.affection = clamp(rc.affection + 0.004 * dt); rc.familiarity = clamp(rc.familiarity + 0.004 * dt); rc.status = rc.status === 'stranger' ? 'family' : rc.status;
      h.needs.purpose = clamp(h.needs.purpose + 0.01 * dt); h.needs.belonging = clamp(h.needs.belonging + 0.02 * dt);
      // children learn language and basics from caregivers
      if (c.fluency < 1) c.fluency = clamp(c.fluency + 0.0011 * dt * (0.5 + c.cognition.learning));
      if (ageY < 100 && r.chance(0.05 * dt)) transfer(s, r, h, c, dt * 6, 0.5);
      if (c.body.health < 70 && know(h, 'herbal_medicine') > 0.2) for (const cd of c.body.conditions) cd.treated = true;
      break;
    }
    case 'tend_sick': {
      const p = h.target ? s.humans[h.target] : undefined; if (!p) break;
      const herbs = know(h, 'herbal_medicine') > 0.25 && st.stock.herbs > 0.1 ? Math.min(st.stock.herbs, 0.15 * dt) : 0; st.stock.herbs -= herbs;
      const power = 0.01 * dt * (0.4 + (h.skills.heal || 0) + know(h, 'herbal_medicine') + know(h, 'medical_practice')) * eff * (1 + herbs * 4);
      for (const c of p.body.conditions) { c.treated = true; c.severity = clamp(c.severity - power); }
      p.needs.safety = clamp(p.needs.safety + 0.02 * dt); p.emotions.trust = clamp(p.emotions.trust + 0.01);
      const r1 = rel(s, p, h); r1.trust = clamp(r1.trust + 0.004 * dt); r1.affection = clamp(r1.affection + 0.004 * dt);
      if (know(h, 'herbal_medicine') > 0.1) practice(h, 'herbal_medicine', dt, 0.0012);
      const sev = p.body.conditions.length; if (sev === 0) { h.nextDecision = s.time; }
      break;
    }
    case 'teach': {
      const l = h.target ? s.humans[h.target] : undefined; if (!l) break;
      const school = (info?.builtTypes.school || 0) > 0 ? 1.4 : 1;
      const got = transfer(s, r, h, l, dt, school * (know(h, 'teaching_tradition') > 0.3 ? 1.3 : 1));
      if (got) { const L = l.knowledge[got]; if (r.chance(0.03 * dt * 4)) { remember(s, l, { kind: 'procedural', summary: `${h.name} به من یاد داد: ${got}.`, importance: 0.35, subjects: [h.id], key: 'taught:' + got + h.id }); remember(s, h, { kind: 'episodic', summary: `به ${l.name} آموزش دادم.`, importance: 0.3, subjects: [l.id], key: 'taught:' + l.id }); }
        if (L > 0.5) recordFirst(s, 'first_teaching', { category: 'education', kind: 'first_teaching', title: 'نخستین انتقال دانش', text: `${fullName(h)} دانش «${got}» را به ${fullName(l)} آموخت؛ دانش برای نخستین بار از فردی به فرد دیگر منتقل شد.`, actors: [h.id, l.id], cause: 'آموزش و اعتماد', consequence: 'دانش دیگر به یک نفر وابسته نیست', significance: 0.95 }, ctx); }
      h.needs.purpose = clamp(h.needs.purpose + 0.012 * dt); const rr = rel(s, l, h); rr.trust = clamp(rr.trust + 0.002 * dt);
      if (!bestTeachable(h, l)) h.nextDecision = s.time; break;
    }
    case 'learn': {
      const t = h.target ? s.humans[h.target] : undefined;
      if (t && t.status === 'alive') { transfer(s, r, t, h, dt, 0.8); if (h.fluency < 1) h.fluency = clamp(h.fluency + 0.0011 * dt); }
      h.needs.purpose = clamp(h.needs.purpose + 0.004 * dt); break;
    }
    case 'play': {
      h.emotions.joy = clamp(h.emotions.joy + 0.02 * dt); h.needs.activity = clamp(h.needs.activity + 0.1 * dt);
      for (const k of ['explore', 'forage', 'social']) if (r.chance(0.2 * dt)) skillGain(h, k, dt * 3, 0.0008);
      if (h.fluency < 1) h.fluency = clamp(h.fluency + 0.0009 * dt);
      const mates = info?.children.filter((c) => c.id !== h.id) ?? []; if (mates.length && r.chance(0.5 * dt)) interact(s, r, ctx, h, r.pick(mates), 'friendly');
      if (r.chance(0.04 * dt) && h.motherId) { const m = s.humans[h.motherId]; if (m?.status === 'alive') transfer(s, r, m, h, dt * 5, 0.45); }
      break;
    }
    case 'research': researchStep(s, r, ctx, h, dt, 'research', true); break;
    case 'govern': {
      const members = info?.members ?? []; if (members.length > 3 && r.chance(0.6 * dt)) {
        const a = r.pick(members), b = r.pick(members); if (a.id !== b.id) { const ra = rel(s, a, b); if (ra.conflict > 0.3) { ra.conflict = clamp(ra.conflict - 0.15); rel(s, b, a).conflict = clamp(rel(s, b, a).conflict - 0.15); } }
      }
      st.governance.legitimacy = clamp(st.governance.legitimacy + 0.001 * dt); h.reputation = clamp(h.reputation + 0.0003 * dt); break;
    }
    case 'trade': {
      const soc = Object.values(s.remote).filter((x) => x.discovered && x.relation > -0.2).sort((a, b) => b.relation - a.relation)[0]; if (!soc) break;
      const cost = Math.min(st.stock.food * 0.02, 3 * dt); st.stock.food -= cost;
      const k = dt * eff * 0.5; soc.relation = clamp(soc.relation + 0.002 * dt);
      if (soc.techs.includes('plant_cultivation')) st.stock.seeds += 0.5 * k; if (soc.techs.includes('weaving')) st.stock.cloth += 0.4 * k;
      if (soc.techs.includes('copper_working')) st.stock.ore += 0.5 * k; if (soc.techs.includes('stone_tools')) st.stock.tools += 0.2 * k;
      recordFirst(s, 'first_trade', { category: 'economy', kind: 'first_trade', title: 'نخستین تجارت', text: `${fullName(h)} نخستین مبادلهٔ کالا با ${soc.name} را انجام داد.`, actors: [h.id], cause: 'تماس و بازار', significance: 1 }, ctx); break;
    }
    case 'explore': {
      if (!loc) break;
      const p = 1 - Math.exp(-0.5 * (0.5 + h.behavior.curiosity) * dt * eff / Math.max(0.3, loc.distanceDays));
      if (r.chance(p) && !h.beliefs[loc.id]) {
        const fresh = !loc.discovered; loc.discovered = true; const old = loc.name;
        if (fresh) loc.name = makePlaceName(s, r, h.languageId, loc.kind === 'river' ? 'river' : loc.kind === 'forest' ? 'tree' : loc.kind === 'hill' ? 'stone' : loc.kind === 'lake' ? 'water' : 'path');
        observePlace(s, r, h, loc);
        if (fresh) recordFirst(s, 'first_exploration', { category: 'exploration', kind: 'first_exploration', title: 'نخستین کاوش', text: `${fullName(h)} در کاوش خود جایی تازه یافت و آن را «${loc.name}» نامید.`, locationId: loc.id, actors: [h.id], cause: 'کنجکاوی', significance: 0.9 }, ctx);
        record(s, { category: 'exploration', kind: 'discovery', title: `${fresh ? 'کشف' : 'دیدار'} ${loc.name}`, text: `${fullName(h)} ${fresh ? `منطقهٔ ${old} را یافت و نام ${loc.name} را به آن داد` : `برای نخستین بار ${loc.name} را از نزدیک دید`}.`, locationId: loc.id, actors: [h.id], cause: 'کاوش اطراف', significance: fresh ? 0.6 : 0.25 }, ctx);
        remember(s, h, { kind: 'semantic', summary: `${loc.name} را دیدم و شناختم.`, importance: 0.8, locationId: loc.id, valence: 0.7 }); h.needs.purpose = clamp(h.needs.purpose + 0.3); h.nextDecision = s.time;
      }
      injure(s, r, h, dt, 0.003 + loc.danger * 0.01, 'خطرات راه'); break;
    }
    case 'socialize': {
      const mem = (info?.members ?? []).filter((m) => m.id !== h.id && !m.away && (s.time - m.birthTime) / DAYS_PER_YEAR >= 2);
      if (mem.length && r.chance(1 - Math.exp(-1.6 * dt))) {
        const o = r.weighted(mem, (m) => { const x = h.relationships[m.id]; return 0.2 + (x ? x.familiarity * 0.6 + x.romance * 0.6 : 0.5) + (h.partnerIds.includes(m.id) ? 0.6 : 0); });
        if (o) { const res = interact(s, r, ctx, h, o, undefined, s.locations[h.locationId]?.name); if (res.positive && r.chance(0.08)) tryPartnership(s, r, ctx, h, o); }
      }
      h.needs.belonging = clamp(h.needs.belonging + 0.02 * dt * ((info?.members.length ?? 1) > 1 ? 1 : 0)); break;
    }
    case 'rest': h.needs.activity = clamp(h.needs.activity - 0.02 * dt); break;
    default: break;
  }
}
export function applyDecision(s: WorldState, r: Rng, h: Human, type: ActivityType, target: string | undefined, why: string, source: 'ai' | 'local', cache: SimCache, ctx: SimContext) {
  const prev = h.activity;
  h.activity = type; h.target = target; h.actSince = s.time;
  const st = s.settlements[h.settlementId];
  const loc = target ? s.locations[target] : undefined;
  const locBased = ['forage', 'hunt', 'fish', 'fetch_water', 'gather_wood', 'gather_stone', 'explore'].includes(type);
  h.locationId = locBased && loc ? loc.id : st?.locationId ?? h.locationId;
  if (locBased && loc && loc.discovered) observePlace(s, r, h, loc); // arrival: perceives actual state of this place
  const interval = (s.time - h.birthTime) / DAYS_PER_YEAR < 12 ? 2.5 : 3 + r.range(0, 5);
  h.nextDecision = s.time + interval;
  h.decisions.push({ t: s.time, action: type, target, why, source }); if (h.decisions.length > 14) h.decisions.shift();
  if (type === 'expedition' && target !== undefined) startExpedition(s, r, ctx, h, Number(target));
  if (prev !== type && type === 'tend_child') h.needs.purpose = clamp(h.needs.purpose + 0.02);
}
export function updateOccupation(h: Human) {
  let best = '', bv = 0, tot = 0;
  for (const k in h.actHistory) { if (!OCCUPATION_FA[k]) continue; tot += h.actHistory[k]; if (h.actHistory[k] > bv) { bv = h.actHistory[k]; best = k; } }
  if (best && bv > 120 && bv / Math.max(1, tot) > 0.3) h.occupation = OCCUPATION_FA[best]; else if (!h.occupation || tot < 60) h.occupation = undefined;
}
export { foodCapacity };
