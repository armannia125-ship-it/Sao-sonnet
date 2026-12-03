import type { Human, SimContext, WorldState } from '../core/types';
import { Rng, clamp, newId } from '../core/rng';
import { DAYS_PER_YEAR, yearOf } from '../core/WorldClock';
import { record, recordFirst } from '../history/WorldChronicle';
import { remember } from '../memory/MemoryManager';
import { createLanguage, driftLanguage, makePlaceName, word } from './LanguageSystem';
import { settlementKnow } from './KnowledgeTransfer';
import type { SimCache } from '../simulation/SimCache';
import { fullName } from '../humans/Human';

// ===== Culture: traditions, arts, values, language change. All emerge from counters of what actually happened. =====
export function cultureYear(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache) {
  const alive = cache.alive; if (!alive.length) return;
  for (const k of Object.keys(s.culture.values)) s.culture.values[k] = alive.reduce((a, h) => a + (h.values[k] ?? 0.5), 0) / alive.length;
  const c = s.culture.counters; const y = yearOf(s.time);
  for (const st of Object.values(s.settlements)) {
    if (st.dead) continue; const info = cache.bySettlement.get(st.id); if (!info || info.pop < 5) continue;
    const have = (kind: string) => s.culture.traditions.some((t) => t.kind === kind && t.settlementId === st.id);
    const add = (kind: string, name: string, cause: string, text: string) => {
      s.culture.traditions.push({ id: newId(s, 'tr'), name, kind, since: s.time, settlementId: st.id, strength: 0.4, lastHeld: s.time });
      recordFirst(s, 'first_tradition_' + kind, { category: 'culture', kind: 'first_tradition_' + kind, title: `نخستین ${name}`, text, locationId: st.locationId, actors: info.members.slice(0, 3).map((h) => h.id), cause, significance: 0.85 }, ctx);
      record(s, { category: 'culture', kind: 'tradition', title: `سنت تازه: ${name}`, text: `در ${st.name} «${name}» به یک آیین پایدار تبدیل شد.`, locationId: st.locationId, cause, significance: 0.45 }, ctx);
    };
    if (!have('naming_rite') && s.stats.births >= 3 && r.chance(0.5)) add('naming_rite', 'آیین نام‌گذاری نوزاد', 'تکرار تولدها', 'پس از چند تولد، جمع آیینی برای نام‌نهادن نوزادان گذاشت.');
    if (!have('memorial') && s.stats.deaths >= 3 && r.chance(0.5)) add('memorial', 'یادبود درگذشتگان', 'تجربهٔ مرگ‌های متوالی', 'مردم برای پاس‌داشت درگذشتگان گردهم آمدند و داستان‌شان را گفتند.');
    if (!have('harvest_feast') && (c.harvests || 0) >= 2 && st.stock.food > info.pop * 20 && r.chance(0.6)) add('harvest_feast', 'جشن برداشت', 'برداشت‌های موفق و مازاد غذا', 'پس از برداشت فراوان، نخستین جشن برداشت برگزار شد.');
    if (!have('fire_night') && settlementKnow(s, st.id, 'fire_making') > 0.4 && y >= 3 && r.chance(0.4)) add('fire_night', 'شب آتش', 'زنده‌ماندن از زمستان‌ها در کنار آتش', 'مردم نخستین «شب آتش» را در پایان زمستان برگزار کردند.');
    if (!have('story_nights') && info.members.some((h) => (s.time - h.birthTime) / DAYS_PER_YEAR > 50) && info.children.length >= 2 && r.chance(0.5)) add('story_nights', 'شب‌های قصه', 'سالمندان و کودکان کنار هم', 'بزرگ‌ترها شب‌ها برای فرزندان داستان نیاکان را روایت می‌کنند.');
    // hold traditions: improves belonging, passes stories (not memories) to the young
    for (const t of s.culture.traditions.filter((x) => x.settlementId === st.id)) {
      t.lastHeld = s.time; t.strength = clamp(t.strength + 0.05);
      for (const h of info.members) { h.needs.belonging = clamp(h.needs.belonging + 0.15); h.needs.purpose = clamp(h.needs.purpose + 0.08); h.emotions.joy = clamp(h.emotions.joy + 0.1); }
      const elders = info.members.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR > 45);
      if (elders.length) {
        const e = r.pick(elders);
        for (const h of info.members) if (h.id !== e.id && h.generation > e.generation - 1) remember(s, h, { kind: 'family', summary: `${e.name} داستان نیاکان را برایم گفت (یادگار نسل‌های پیش).`, importance: 0.35, source: 'story', subjects: [e.id], confidence: 0.7, key: 'story:' + e.id });
      }
    }
    // arts need leisure (surplus), creativity, and people
    if (st.stock.food > info.pop * 25 && r.chance(0.18)) {
      const artist = info.members.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR >= 14).sort((a, b) => b.cognition.creativity - a.cognition.creativity)[0];
      if (artist && artist.cognition.creativity > 0.55) {
        const kind = r.pick(['song', 'dance', 'carving', 'cave_painting']);
        const kfa: Record<string, string> = { song: 'سرود', dance: 'رقص آیینی', carving: 'کنده‌کاری', cave_painting: 'نقاشی دیواره' };
        const nm = `${kfa[kind]} «${makePlaceName(s, r, artist.languageId, 'sun').split(' ')[0]}»`;
        s.culture.arts.push({ id: newId(s, 'art'), kind, name: nm, since: s.time, by: artist.id });
        recordFirst(s, 'first_art_' + kind, { category: 'culture', kind: 'first_art_' + kind, title: `نخستین ${kfa[kind]}`, text: `${fullName(artist)} ${nm} را آفرید و جمع آن را پذیرفت.`, actors: [artist.id], cause: 'مازاد غذا و فراغت و خلاقیت', significance: 0.7 }, ctx);
        artist.needs.purpose = clamp(artist.needs.purpose + 0.3); artist.reputation = clamp(artist.reputation + 0.05);
      }
    }
  }
  // language: gradual sound change; isolated settlements fork into dialects
  driftLanguage(s, r, 0.012);
  for (const st of Object.values(s.settlements)) {
    if (st.dead) continue; const lang = s.languages[st.languageId]; if (!lang) continue;
    const sibling = Object.values(s.settlements).find((o) => o.id !== st.id && o.languageId === st.languageId && !o.dead);
    if (sibling && s.time - st.founded > 40 * DAYS_PER_YEAR && !s.languages[st.languageId + '_d' + st.id]) {
      const dl = createLanguage(s, r, st.languageId + '_d' + st.id, `گویش ${st.name}`, lang);
      st.languageId = dl.id; for (const h of cache.alive) if (h.settlementId === st.id) h.languageId = dl.id;
      recordFirst(s, 'first_dialect', { category: 'culture', kind: 'first_dialect', title: 'نخستین لهجه', text: `زبان مردم ${st.name} پس از دهه‌ها دوری از سکونتگاه دیگر به لهجه‌ای متمایز تبدیل شد.`, cause: 'جدایی جغرافیایی و تغییر آوایی', significance: 0.7 }, ctx);
    }
    lang.speakers = cache.alive.filter((h) => h.languageId === lang.id).length;
  }
  void word;
}

// ===== Politics: leadership and laws emerge from trust, experience and problems — never from a population threshold alone. =====
export function influenceOf(s: WorldState, h: Human, members: Human[]): number {
  const trustSum = members.reduce((a, m) => a + (m.id !== h.id ? m.relationships[h.id]?.trust ?? 0.3 : 0), 0) / Math.max(1, members.length - 1);
  const age = (s.time - h.birthTime) / DAYS_PER_YEAR; const exp = clamp((age - 18) / 30);
  const contrib = clamp(Object.values(h.actHistory).reduce((a, b) => a + b, 0) / 400);
  const skill = clamp((Object.values(h.skills).reduce((a, b) => Math.max(a, b), 0)));
  return clamp(0.4 * trustSum + 0.2 * exp + 0.15 * contrib + 0.1 * skill + 0.1 * h.reputation + 0.05 * h.personality.extraversion);
}
export function politicsYear(s: WorldState, r: Rng, ctx: SimContext, cache: SimCache) {
  for (const st of Object.values(s.settlements)) {
    if (st.dead) continue; const info = cache.bySettlement.get(st.id); if (!info || info.pop < 5) continue;
    const gov = st.governance; const adults = info.members.filter((h) => (s.time - h.birthTime) / DAYS_PER_YEAR >= 18);
    if (adults.length < 3) continue;
    const ranked = adults.map((h) => ({ h, inf: influenceOf(s, h, info.members) })).sort((a, b) => b.inf - a.inf);
    const problems = (s.culture.counters.disputes || 0) + st.shortages + info.projects.length * 0.5;
    if (gov.form === 'none' && problems >= 2 && ranked[0].inf > 0.45 && ranked[0].inf - ranked[1].inf > 0.02) {
      const leader = ranked[0].h;
      if (ctx.trigger) ctx.trigger({ kind: 'leadership', priority: 6, characterId: leader.id, situation: 'community_needs_leader', stateTime: s.time, options: ranked.slice(0, 3).map((x) => ({ id: x.h.id, label: `انتخاب ${x.h.name}` })), payload: { settlementId: st.id } });
      gov.form = 'informal_leader'; gov.leaderId = leader.id; gov.since = s.time; gov.legitimacy = 0.6; gov.history.push({ t: s.time, leaderId: leader.id, reason: 'اعتماد جمع و تجربه' });
      recordFirst(s, 'first_leader', { category: 'politics', kind: 'first_leader', title: 'نخستین رهبر', text: `مردم ${st.name} به دلیل اعتماد، تجربه و توانایی، ${fullName(leader)} را به‌عنوان رهبر پذیرفتند؛ هنوز هیچ حکومتی وجود ندارد.`, actors: [leader.id], cause: 'مشکلات مشترک (اختلاف، کمبود) و اعتماد اجتماعی', significance: 1 }, ctx);
      leader.reputation = clamp(leader.reputation + 0.15); leader.occupation = 'رهبر';
    } else if (gov.form !== 'none') {
      const leader = gov.leaderId ? s.humans[gov.leaderId] : undefined;
      if (!leader || leader.status !== 'alive') { const nl = ranked[0].h; gov.leaderId = nl.id; gov.history.push({ t: s.time, leaderId: nl.id, reason: 'جانشینی پس از رهبر پیشین' }); gov.legitimacy = 0.5; record(s, { category: 'politics', kind: 'leader_change', title: 'تغییر رهبری', text: `${fullName(nl)} رهبر ${st.name} شد.`, actors: [nl.id], cause: 'نبود رهبر پیشین', significance: 0.6 }, ctx); }
      else {
        gov.legitimacy = clamp(gov.legitimacy - 0.05 * st.shortages - 0.04 * (s.culture.counters.disputes || 0) * 0.2 + 0.03);
        const li = influenceOf(s, leader, info.members);
        if (gov.legitimacy < 0.25 && ranked[0].h.id !== leader.id && ranked[0].inf > li) { gov.leaderId = ranked[0].h.id; gov.legitimacy = 0.55; gov.history.push({ t: s.time, leaderId: ranked[0].h.id, reason: 'کاهش مشروعیت رهبر' }); record(s, { category: 'politics', kind: 'power_shift', title: 'جابه‌جایی قدرت', text: `به دلیل نارضایتی، جمع رهبری را به ${fullName(ranked[0].h)} سپرد.`, actors: [ranked[0].h.id, leader.id], cause: 'کاهش مشروعیت', significance: 0.75 }, ctx); }
      }
      if (gov.form === 'informal_leader' && info.pop >= 14 && settlementKnow(s, st.id, 'social_organization') > 0.4 && (info.builtTypes.hall || 0) > 0) {
        gov.form = 'council'; gov.councilIds = ranked.slice(0, 5).map((x) => x.h.id); gov.since = s.time;
        recordFirst(s, 'first_government', { category: 'politics', kind: 'first_government', title: 'نخستین شورا', text: `در ${st.name} شورایی از ${gov.councilIds.length} نفر برای تصمیم‌های جمعی تشکیل شد.`, actors: gov.councilIds, cause: 'رشد جمعیت، سازمان اجتماعی و محل اجتماع', significance: 1 }, ctx);
      } else if (gov.form === 'council') gov.councilIds = ranked.slice(0, 5).map((x) => x.h.id);
      // laws respond to experienced problems
      const law = (kind: string, text: string, cond: boolean) => {
        if (!cond || gov.laws.some((l) => l.kind === kind)) return;
        gov.laws.push({ id: newId(s, 'law'), kind, text, enactedAt: s.time, by: gov.leaderId ?? '' });
        recordFirst(s, 'first_law', { category: 'politics', kind: 'first_law', title: 'نخستین قانون', text: `«${text}» نخستین قانون جمع شد.`, actors: gov.leaderId ? [gov.leaderId] : [], cause: 'تجربهٔ مشکل مشترک', significance: 1 }, ctx);
        record(s, { category: 'politics', kind: 'law', title: 'قانون تازه', text: `در ${st.name}: ${text}`, cause: 'مشکلات تجربه‌شده', significance: 0.5 }, ctx);
      };
      law('share_food', 'در کمبود غذا، کودکان و بیماران نخست غذا می‌خورند.', st.shortages > 0);
      law('kin_taboo', 'پیوند با نزدیک‌ترین خویشان (خواهر/برادر، والد/فرزند) ممنوع است.', s.stats.births >= 4);
      law('peace', 'اختلاف‌ها با میانجی‌گری حل می‌شوند، نه با زور.', (s.culture.counters.disputes || 0) >= 2);
      law('child_duty', 'نگه‌داری از کودک بی‌سرپرست بر عهدهٔ جمع است.', Object.values(s.humans).some((h) => h.status === 'alive' && h.guardianId));
    }
    st.shortages = Math.max(0, st.shortages - 1);
  }
  s.culture.counters.disputes = Math.floor((s.culture.counters.disputes || 0) * 0.5);
}
