import type { Human, Relationship, SimContext, WorldState } from '../core/types';
import { Rng, clamp, hashStr } from '../core/rng';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { mateCheck, kinship } from '../family/KinshipRules';
import { createFamily, addToFamily } from '../family/FamilySystem';
import { record, recordFirst } from '../history/WorldChronicle';
import { remember, tellPlace, learnFact } from '../memory/MemoryManager';
import { similarity } from '../civilization/LanguageSystem';
import { scheduleCoupleReview } from '../humans/ReproductionSystem';
import { say, type Topic } from './CommunicationSystem';
import { fullName } from '../humans/Human';

export function newRel(now: number): Relationship {
  return { familiarity: 0, trust: 0.3, affection: 0.2, attraction: 0, romance: 0, conflict: 0, interactions: 0, shared: 0, lastTime: now, since: now, status: 'stranger', debt: 0 };
}
export function rel(s: WorldState, a: Human, b: Human): Relationship { return (a.relationships[b.id] ||= newRel(s.time)); }
const age = (h: Human, now: number) => (now - h.birthTime) / DAYS_PER_YEAR;

/** Perceived attraction: taste is personal (hash), plus health/vigour, plus familiarity — never a single compatibility number. */
export function attractionOf(s: WorldState, a: Human, b: Human): number {
  const sexOK = b.sex === 'male' ? a.orientation.male : a.orientation.female;
  if (sexOK < 0.3) return 0;
  const taste = hashStr(a.id + '>' + b.id);
  const looks = 0.35 + 0.25 * (b.body.health / 100) + 0.2 * b.body.vigor + 0.2 * (1 - Math.abs(b.phenotype.face - 0.5));
  const r = a.relationships[b.id];
  return clamp(0.15 + 0.35 * taste + 0.3 * looks + 0.25 * (r ? r.familiarity * r.trust : 0)) * sexOK;
}
function valuesSim(a: Human, b: Human) {
  let d = 0, n = 0; for (const k in a.values) { d += Math.abs(a.values[k] - (b.values[k] ?? 0.5)); n++; } return 1 - d / Math.max(1, n);
}
function updateStatus(a: Human, b: Human, r: Relationship) {
  if (a.partnerIds.includes(b.id)) { r.status = 'partner'; return; }
  if (a.motherId === b.id || a.fatherId === b.id || a.childrenIds.includes(b.id)) { r.status = 'family'; return; }
  if (r.conflict > 0.6 && r.trust < 0.3) r.status = 'rival';
  else if (r.trust > 0.7 && r.affection > 0.65) r.status = 'close_friend';
  else if (r.trust > 0.45 && r.affection > 0.4 && r.familiarity > 0.3) r.status = 'friend';
  else if (r.familiarity > 0.15) r.status = 'acquaintance';
  else r.status = 'stranger';
}
function pickTopic(s: WorldState, r: Rng, a: Human, b: Human, rl: Relationship, positive: boolean): Topic {
  if (rl.interactions === 0) return 'first_meeting';
  if (!positive) return 'quarrel';
  if (a.emotions.sadness > 0.5 && b.personality.agreeableness > 0.4) return 'comfort';
  if (rl.romance > 0.35 && age(a, s.time) >= 16 && age(b, s.time) >= 16 && r.chance(0.5)) return 'flirt';
  const st = s.settlements[a.settlementId];
  if (st && st.stock.food / Math.max(1, Object.keys(s.humans).length) < 4 && r.chance(0.4)) return 'worry';
  return r.pick(['friendly', 'food_info', 'plan', 'friendly', 'story', 'news'] as Topic[]);
}
/** One social encounter. Outcome depends on personality, trust, shared values, mood, language overlap and conflict history. */
export function interact(s: WorldState, r: Rng, ctx: SimContext, a: Human, b: Human, forceTopic?: Topic, placeName = 'آنجا') {
  const ra = rel(s, a, b), rb = rel(s, b, a);
  const comp = similarity(s, a.languageId, b.languageId) * (0.4 + 0.6 * Math.min(a.fluency, b.fluency) + 0.0);
  const mood = (a.emotions.joy + b.emotions.joy) / 2 - (a.emotions.anger + b.emotions.anger) - (a.emotions.anxiety + b.emotions.anxiety) * 0.3;
  const v = 0.3 * (a.personality.agreeableness + b.personality.agreeableness) / 2 + 0.2 * ((ra.trust + rb.trust) / 2) + 0.15 * valuesSim(a, b) + 0.2 * mood
    - 0.45 * Math.max(ra.conflict, rb.conflict) + r.gauss(0, 0.13) + 0.1 * (comp - 0.5) + 0.05 * (a.behavior.cooperativeness - a.behavior.competitiveness);
  const positive = v > 0.22, hostile = v < 0.05;
  const first = ra.interactions === 0;
  const topic = forceTopic ?? pickTopic(s, r, a, b, ra, positive);
  for (const [x, y, rl] of [[a, b, ra], [b, a, rb]] as [Human, Human, Relationship][]) {
    rl.interactions++; rl.lastTime = s.time; rl.familiarity = clamp(rl.familiarity + 0.035 * (1 - rl.familiarity) + 0.01);
    if (positive) { rl.trust = clamp(rl.trust + 0.03 * (0.5 + y.behavior.trustfulness * 0 + x.behavior.trustfulness)); rl.affection = clamp(rl.affection + 0.035); rl.conflict = clamp(rl.conflict - 0.03); rl.shared = clamp(rl.shared + 0.02); x.emotions.joy = clamp(x.emotions.joy + 0.03); x.needs.social = clamp(x.needs.social + 0.12); x.emotions.loneliness = clamp(x.emotions.loneliness - 0.05); }
    else if (hostile) { rl.trust = clamp(rl.trust - 0.07); rl.affection = clamp(rl.affection - 0.05); rl.conflict = clamp(rl.conflict + 0.12 + 0.1 * x.personality.neuroticism); x.emotions.anger = clamp(x.emotions.anger + 0.12); x.needs.social = clamp(x.needs.social + 0.02); }
    else { x.needs.social = clamp(x.needs.social + 0.06); }
    rl.attraction = attractionOf(s, x, y);
    const adults = age(x, s.time) >= 16 && age(y, s.time) >= 16;
    if (adults && rl.attraction > 0.38 && positive && !kinTooClose(s, x, y)) rl.romance = clamp(rl.romance + 0.025 * rl.attraction * (0.4 + rl.affection) * (rl.trust > 0.35 ? 1 : 0.4));
    else rl.romance = clamp(rl.romance - 0.001);
    updateStatus(x, y, rl);
  }
  // information exchange (what is communicated is confidence-reduced; rumours can distort)
  if (positive && comp > 0.35) {
    const places = Object.keys(a.beliefs);
    if (places.length) { const lid = r.pick(places); tellPlace(r, a, b, lid, s.time, r.chance(0.12) && a.beliefs[lid]?.source !== 'experienced'); }
    const bp = Object.keys(b.beliefs); if (bp.length) tellPlace(r, b, a, r.pick(bp), s.time);
    if (a.facts.length && r.chance(0.3)) { const f = r.pick(a.facts); learnFact(b, f.text, f.source === 'experienced' ? 'told' : 'rumor', f.confidence * 0.7, s.time); }
  }
  if (first) {
    remember(s, a, { kind: 'social', summary: `${fullName(b)} را برای نخستین بار ملاقات کردم.`, importance: 0.7, subjects: [b.id], valence: 0.4, key: 'met:' + b.id });
    remember(s, b, { kind: 'social', summary: `${fullName(a)} را برای نخستین بار ملاقات کردم.`, importance: 0.7, subjects: [a.id], valence: 0.4, key: 'met:' + a.id });
    recordFirst(s, 'first_meeting', { category: 'social', kind: 'first_meeting', title: 'نخستین ملاقات', text: `${fullName(a)} و ${fullName(b)} برای نخستین بار با هم روبه‌رو شدند.`, locationId: a.locationId, actors: [a.id, b.id], cause: 'همجواری در یک منطقه', significance: 1 }, ctx);
  }
  if (r.chance(0.5) || first) say(s, r, a, b, topic, placeName);
  if (ra.status === 'friend' && rb.status === 'friend') recordFirst(s, 'first_friendship', { category: 'social', kind: 'first_friendship', title: 'نخستین دوستی', text: `${fullName(a)} و ${fullName(b)} پس از تعامل‌های مکرر و اعتماد متقابل دوست شدند.`, actors: [a.id, b.id], cause: 'تعامل‌های مثبت و اعتماد', significance: 0.9 }, ctx);
  if (!positive && Math.max(ra.conflict, rb.conflict) > 0.55) handleConflict(s, r, ctx, a, b);
  remember(s, a, { kind: 'social', summary: positive ? `گفت‌وگوی خوبی با ${b.name} داشتم.` : `با ${b.name} بگومگو کردم.`, importance: positive ? 0.2 : 0.45, subjects: [b.id], valence: positive ? 0.4 : -0.5, key: 'last:' + b.id });
  return { positive, topic };
}
function kinTooClose(s: WorldState, a: Human, b: Human) { return kinship(s, a.id, b.id) >= s.settings.kinBlock; }

// ---- conflict ----
function handleConflict(s: WorldState, r: Rng, ctx: SimContext, a: Human, b: Human) {
  const ra = rel(s, a, b), rb = rel(s, b, a);
  const level = Math.max(ra.conflict, rb.conflict);
  if (level > 0.75 && ctx.trigger) {
    ctx.trigger({ kind: 'conflict', priority: 8, characterId: a.id, otherId: b.id, situation: 'serious_dispute', stateTime: s.time,
      options: [{ id: 'apologize', label: 'عذرخواهی و صلح' }, { id: 'negotiate', label: 'مذاکره برای سهم عادلانه' }, { id: 'avoid', label: 'دوری‌گزیدن' }, { id: 'escalate', label: 'تشدید اختلاف' }] });
  }
  resolveConflictLocal(s, r, ctx, a, b);
}
export function resolveConflictLocal(s: WorldState, r: Rng, ctx: SimContext, a: Human, b: Human, forced?: string) {
  const ra = rel(s, a, b), rb = rel(s, b, a);
  const level = Math.max(ra.conflict, rb.conflict);
  if (level < 0.6 && !forced) return;
  const forgiveness = (a.behavior.empathy + b.behavior.empathy + a.behavior.patience + b.behavior.patience) / 4;
  const choice = forced ?? (r.chance(forgiveness) ? (r.chance(0.5) ? 'apologize' : 'negotiate') : r.chance(0.65) ? 'avoid' : 'escalate');
  const first = level > 0.6;
  if (choice === 'apologize' || choice === 'negotiate') {
    for (const [x, rl] of [[a, ra], [b, rb]] as [Human, Relationship][]) { rl.conflict = clamp(rl.conflict - 0.35); rl.trust = clamp(rl.trust + 0.08); x.emotions.anger = clamp(x.emotions.anger - 0.2); }
    say(s, r, a, b, choice === 'apologize' ? 'apologize' : 'decision');
    if (first) recordFirst(s, 'first_peace', { category: 'social', kind: 'first_peace', title: 'نخستین آشتی', text: `${fullName(a)} و ${fullName(b)} پس از اختلاف با گفت‌وگو آشتی کردند.`, actors: [a.id, b.id], cause: 'همدلی و گفت‌وگو', significance: 0.8 }, ctx);
  } else if (choice === 'avoid') { ra.interactions = Math.max(0, ra.interactions - 0); ra.affection = clamp(ra.affection - 0.05); a.emotions.sadness = clamp(a.emotions.sadness + 0.1); }
  else {
    ra.conflict = clamp(ra.conflict + 0.1); rb.conflict = clamp(rb.conflict + 0.1); a.emotions.anger = clamp(a.emotions.anger + 0.2);
    recordFirst(s, 'first_dispute', { category: 'social', kind: 'first_dispute', title: 'نخستین اختلاف جدی', text: `میان ${fullName(a)} و ${fullName(b)} اختلاف جدی پدید آمد.`, actors: [a.id, b.id], cause: 'تعارض و سهم کار/منابع', significance: 0.85 }, ctx);
    s.culture.counters.disputes = (s.culture.counters.disputes || 0) + 1;
    const stt = s.settlements[a.settlementId]; if (stt) stt.governance.legitimacy = clamp(stt.governance.legitimacy - 0.03);
  }
  updateStatus(a, b, ra); updateStatus(b, a, rb);
}

// ---- partnership & family formation ----
export function wantsPartner(s: WorldState, a: Human, b: Human): number {
  const ra = a.relationships[b.id]; if (!ra) return 0;
  return clamp(0.5 * ra.romance + 0.25 * ra.trust + 0.15 * a.emotions.loneliness + 0.15 * (1 - a.behavior.independence) + 0.1 * valuesSim(a, b) - 0.2 * ra.conflict - 0.1);
}
export function tryPartnership(s: WorldState, r: Rng, ctx: SimContext, a: Human, b: Human): boolean {
  if (a.partnerIds.length || b.partnerIds.length) return false;
  if (age(a, s.time) < 18 || age(b, s.time) < 18) return false;
  const ra = rel(s, a, b), rb = rel(s, b, a);
  if (ra.romance < 0.5 || rb.romance < 0.5 || ra.trust < 0.45 || rb.trust < 0.45) return false;
  if (!mateCheck(s, a, b).ok) return false;
  const pa = wantsPartner(s, a, b), pb = wantsPartner(s, b, a);
  if (!(r.chance(pa) && r.chance(pb))) return false; // each decides independently
  a.partnerIds.push(b.id); b.partnerIds.push(a.id);
  ra.status = rb.status = 'partner';
  const fam = createFamily(s, a.sex === 'male' ? a.surname : b.surname, [a, b]); void fam;
  for (const h of [a, b]) { h.emotions.joy = clamp(h.emotions.joy + 0.4); h.emotions.loneliness = clamp(h.emotions.loneliness - 0.4); h.needs.belonging = clamp(h.needs.belonging + 0.3); h.needs.purpose = clamp(h.needs.purpose + 0.15); h.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: 'build_home_together', horizon: 'long', priority: 0.7, createdAt: s.time, source: 'local' }); }
  remember(s, a, { kind: 'episodic', summary: `من و ${b.name} تصمیم گرفتیم زندگی مشترک بسازیم.`, importance: 1, subjects: [b.id], valence: 1 });
  remember(s, b, { kind: 'episodic', summary: `من و ${a.name} تصمیم گرفتیم زندگی مشترک بسازیم.`, importance: 1, subjects: [a.id], valence: 1 });
  recordFirst(s, 'first_relationship', { category: 'social', kind: 'first_relationship', title: 'نخستین رابطهٔ عاطفی', text: `${fullName(a)} و ${fullName(b)} با علاقهٔ متقابل رابطه‌ای عاطفی آغاز کردند.`, actors: [a.id, b.id], cause: 'اعتماد، جذابیت و تجربهٔ مشترک', significance: 1 }, ctx);
  const firstFam = recordFirst(s, 'first_family', { category: 'social', kind: 'first_family', title: 'نخستین خانواده', text: `${fullName(a)} و ${fullName(b)} با هم خانواده‌ای تشکیل دادند.`, actors: [a.id, b.id], cause: 'تصمیم مشترک برای زندگی کنار هم', significance: 1 }, ctx);
  if (!firstFam) record(s, { category: 'social', kind: 'partnership', title: 'زندگی مشترک', text: `${fullName(a)} و ${fullName(b)} شریک زندگی شدند.`, actors: [a.id, b.id], cause: 'رابطهٔ متقابل', significance: 0.45 }, ctx);
  scheduleCoupleReview(s, a.id, b.id, 20 + r.range(0, 20));
  say(s, r, a, b, 'decision', undefined, `${b.name}، بیا با هم زندگی کنیم.`);
  s.culture.counters.partnerships = (s.culture.counters.partnerships || 0) + 1;
  void addToFamily;
  return true;
}
export function maybeBreakUp(s: WorldState, r: Rng, ctx: SimContext, aId: string, bId: string): boolean {
  const a = s.humans[aId], b = s.humans[bId]; if (!a || !b || a.status !== 'alive' || b.status !== 'alive') return false;
  const ra = rel(s, a, b), rb = rel(s, b, a);
  if (ra.conflict < 0.75 && rb.conflict < 0.75) return false;
  if (ra.trust > 0.3 && rb.trust > 0.3) return false;
  if (!r.chance(0.35)) return false;
  a.partnerIds = a.partnerIds.filter((x) => x !== b.id); b.partnerIds = b.partnerIds.filter((x) => x !== a.id);
  a.exPartnerIds.push(b.id); b.exPartnerIds.push(a.id); ra.status = rb.status = 'rival'; ra.romance = rb.romance = 0.1;
  for (const h of [a, b]) { h.emotions.sadness = clamp(h.emotions.sadness + 0.4); remember(s, h, { kind: 'episodic', summary: 'رابطهٔ ما پایان یافت.', importance: 0.85, valence: -0.8 }); }
  record(s, { category: 'social', kind: 'breakup', title: 'پایان یک رابطه', text: `${fullName(a)} و ${fullName(b)} پس از تعارض‌های مداوم از هم جدا شدند.`, actors: [a.id, b.id], cause: 'تعارض مزمن و کاهش اعتماد', significance: 0.55 }, ctx);
  return true;
}
