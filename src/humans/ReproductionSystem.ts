import type { Human, SimContext, WorldState } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { schedule } from '../core/EventScheduler';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { mateCheck, kinship } from '../family/KinshipRules';
import { createHuman, fullName } from './Human';
import { inherit } from './GeneticsSystem';
import { fertilityOf } from './BiologySystem';
import { scheduleStages } from './LifeCycleSystem';
import { addToFamily, createFamily } from '../family/FamilySystem';
import { record, recordFirst } from '../history/WorldChronicle';
import { remember } from '../memory/MemoryManager';
import { die } from './DeathSystem';
import { settlementKnow } from '../civilization/KnowledgeTransfer';

export const PREGNANCY_DAYS = 274; // ~9 simulated months (≈ 4.5 real minutes at 1x)
export const MIN_BIRTH_GAP = 540;

const age = (h: Human, now: number) => (now - h.birthTime) / DAYS_PER_YEAR;
export function dependents(s: WorldState, h: Human): number {
  let n = 0; for (const c of h.childrenIds) { const ch = s.humans[c]; if (ch && ch.status === 'alive' && age(ch, s.time) < 12) n++; } return n;
}
function stability(s: WorldState, h: Human) {
  const st = s.settlements[h.settlementId]; if (!st) return 0.3;
  const pop = Math.max(1, Object.values(s.humans).filter((x) => x.status === 'alive' && x.settlementId === st.id).length);
  const foodDays = clamp(st.stock.food / pop / 20);
  const shelter = Object.values(s.buildings).some((b) => b.settlementId === st.id && b.builtAt !== null && (b.type === 'shelter' || b.type === 'hut' || b.type === 'house')) ? 0.25 : 0;
  return clamp(0.35 + 0.4 * foodDays + shelter + (h.needs.safety - 0.5) * 0.3 - (h.emotions.anxiety - 0.2) * 0.3);
}
/** Each adult evaluates independently whether they want a child (consent is a requirement, not a roll). */
export function desireFor(s: WorldState, h: Human): number {
  const dep = dependents(s, h); const goalBoost = h.goals.some((g) => g.kind === 'start_family') ? 0.15 : 0;
  return clamp(0.25 + 0.3 * h.behavior.empathy + 0.35 * (stability(s, h) - 0.4) - 0.14 * dep + 0.12 * (1 - h.needs.belonging) + goalBoost + (h.emotions.joy - 0.4) * 0.15);
}
export function reviewDelay() { return DAYS_PER_YEAR / 12; }
export function scheduleCoupleReview(s: WorldState, a: string, b: string, delay = reviewDelay()) { schedule(s, s.time + delay, 'couple_review', { a, b }, 6); }

export function handleCoupleReview(s: WorldState, r: Rng, ctx: SimContext, aId: string, bId: string, time: number) {
  const A = s.humans[aId], B = s.humans[bId];
  if (!A || !B || A.status !== 'alive' || B.status !== 'alive' || !A.partnerIds.includes(bId)) return;
  schedule(s, time + reviewDelay(), 'couple_review', { a: aId, b: bId }, 6);
  const F = A.sex === 'female' ? A : B, M = A.sex === 'female' ? B : A;
  if (F.sex !== 'female' || M.sex !== 'male') return; // same-sex couples: partnership & caregiving only
  const aA = age(A, time), aB = age(B, time);
  if (aA < 18 || aB < 18) return; // minors never enter the reproduction system
  const chk = mateCheck(s, F, M); if (!chk.ok) return;
  for (const h of [A, B]) {
    h.childDesire = h.childDesire * 0.6 + desireFor(s, h) * 0.4;
    const aiRecent = time - h.lastAI < 700;
    if (!aiRecent) h.childPlan = h.childDesire > 0.5 ? 'wants' : h.childDesire < 0.22 ? 'none' : 'wait';
  }
  const ready = !F.body.pregnancy && (F.body.lastBirth === undefined || time - F.body.lastBirth >= MIN_BIRTH_GAP) && F.body.health >= 55;
  if (ready && (A.lastAI < 0 || time - Math.max(A.lastAI, B.lastAI) > 540) && F.body.fertility > 0.3 && A.childPlan !== 'none') {
    ctx.trigger?.({ kind: 'child_decision', priority: 5, characterId: A.id, otherId: B.id, situation: 'couple_considering_child', stateTime: time,
      options: [{ id: 'try_for_child', label: 'تصمیم به داشتن فرزند' }, { id: 'wait', label: 'صبر کردن' }, { id: 'no_more_children', label: 'فرزند نمی‌خواهیم' }] });
  }
  if (!ready || A.childPlan !== 'wants' || B.childPlan !== 'wants') return; // mutual consent
  const fert = (fertilityOf(F, age(F, time)) + fertilityOf(M, age(M, time))) / 2;
  const settleKnowMedic = settlementKnow(s, F.settlementId, 'herbal_medicine');
  const p = 0.2 * fert * (0.7 + 0.3 * settleKnowMedic);
  if (r.chance(p)) conceive(s, r, ctx, F, M, time);
}
export function conceive(s: WorldState, r: Rng, ctx: SimContext, F: Human, M: Human, time: number) {
  const due = time + clamp(r.gauss(PREGNANCY_DAYS, 6), 255, 290);
  F.body.pregnancy = { fatherId: M.id, start: time, due, trimester: 1, risk: 0 };
  s.stats.conceptions++;
  schedule(s, time + 91.3, 'preg_stage', { motherId: F.id, trimester: 2 }, 4);
  schedule(s, time + 182.6, 'preg_stage', { motherId: F.id, trimester: 3 }, 4);
  schedule(s, due - 14, 'preg_stage', { motherId: F.id, trimester: 4 }, 4);
  schedule(s, due, 'birth', { motherId: F.id }, 2);
  for (const h of [F, M]) { h.emotions.joy = clamp(h.emotions.joy + 0.2); h.emotions.anxiety = clamp(h.emotions.anxiety + 0.1); }
  remember(s, F, { kind: 'episodic', summary: `فهمیدم که باردارم؛ فرزند ${M.name} را در راه دارم.`, importance: 0.85, subjects: [M.id], valence: 0.7, t: time });
  remember(s, M, { kind: 'family', summary: `${F.name} باردار است و قرار است پدر شوم.`, importance: 0.85, subjects: [F.id], valence: 0.7, t: time });
  recordFirst(s, 'first_pregnancy', { category: 'life', kind: 'first_pregnancy', title: 'نخستین بارداری', text: `${fullName(F)} و ${fullName(M)} با تصمیم مشترک منتظر نخستین فرزند جهان هستند.`, actors: [F.id, M.id], cause: 'رابطهٔ متقابل و رضایت هر دو', significance: 0.9, time }, ctx);
}
const TRIM_FA = ['', 'سه‌ماههٔ اول', 'سه‌ماههٔ دوم', 'سه‌ماههٔ سوم', 'آمادگی برای تولد'];
export function handlePregStage(s: WorldState, ctx: SimContext, motherId: string, trimester: number, time: number) {
  const F = s.humans[motherId]; if (!F || F.status !== 'alive' || !F.body.pregnancy) return;
  F.body.pregnancy.trimester = trimester;
  // risk is evaluated from the actual state of the mother at each stage
  const risk = clamp((60 - F.body.health) / 100 + (F.body.nutrition < 40 ? 0.15 : 0) + (age(F, time) > 35 ? 0.08 : 0) + (F.body.conditions.length ? 0.1 : 0), 0, 0.8);
  F.body.pregnancy.risk = risk;
  remember(s, F, { kind: 'episodic', summary: `بارداری وارد ${TRIM_FA[trimester]} شد.`, importance: 0.4, valence: 0.2, t: time, key: 'pregnancy_stage' });
  if (trimester === 1 || trimester === 2) F.emotions.anxiety = clamp(F.emotions.anxiety + 0.05);
  ctx.events?.emit('pregnancy', { id: F.id, trimester });
}
export function handleBirth(s: WorldState, r: Rng, ctx: SimContext, motherId: string, time: number) {
  const M = s.humans[motherId]; if (!M || M.status !== 'alive' || !M.body.pregnancy) return;
  const preg = M.body.pregnancy; const Fa = s.humans[preg.fatherId];
  M.body.pregnancy = undefined; M.body.lastBirth = time;
  if (!Fa) return;
  const medic = settlementKnow(s, M.settlementId, 'herbal_medicine') * 0.5 + settlementKnow(s, M.settlementId, 'medical_practice') * 0.5;
  const matRisk = 0.012 * (1 + preg.risk * 4) * (1 - 0.5 * medic) * (age(M, time) > 35 ? 1.8 : 1);
  const F = kinship(s, M.id, Fa.id); // inbreeding coefficient of the child
  const child = createHuman(s, r, {
    sex: r.chance(0.5) ? 'male' : 'female', genome: inherit(r, 'tmp', M.genome, Fa.genome), ageYears: 0, generation: Math.max(M.generation, Fa.generation) + 1,
    origin: M.origin, mother: M, father: Fa, languageId: s.settlements[M.settlementId]?.languageId ?? M.languageId, settlementId: M.settlementId, locationId: M.locationId, parents: [M, Fa],
    surname: Fa.surname,
  });
  child.birthTime = time; child.fluency = 0; child.activity = 'being_cared';
  const stillbirth = r.chance(0.012 + child.phenotype.geneticLoad * 0.02 + F * 0.12 + preg.risk * 0.05);
  child.body.health = clamp(child.body.health - preg.risk * 25 - (M.body.nutrition < 40 ? 10 : 0), 25, 100);
  const famId = M.familyId ?? Fa.familyId ?? createFamily(s, M.surname || Fa.surname, [M, Fa]).id;
  s.humans[child.id] = child;
  if (stillbirth) {
    child.status = 'dead'; child.deathTime = time; child.deathCause = 'مرده‌زایی'; s.stats.deaths++; s.stats.deathCauses['مرده‌زایی'] = (s.stats.deathCauses['مرده‌زایی'] || 0) + 1;
    child.familyId = famId; M.childrenIds.push(child.id); Fa.childrenIds.push(child.id);
    record(s, { category: 'life', kind: 'stillbirth', title: 'فرزند مرده به دنیا آمد', text: `فرزند ${fullName(M)} و ${fullName(Fa)} مرده به دنیا آمد.`, actors: [M.id, Fa.id], cause: 'عوارض بارداری و عوامل ژنتیکی', significance: 0.6, time }, ctx);
    for (const p of [M, Fa]) { p.emotions.sadness = clamp(p.emotions.sadness + 0.6); remember(s, p, { kind: 'episodic', summary: 'فرزندمان مرده به دنیا آمد.', importance: 0.95, valence: -1, t: time }); }
  } else {
    addToFamily(s, famId, child);
    M.childrenIds.push(child.id); Fa.childrenIds.push(child.id);
    s.stats.births++; s.stats.maxGeneration = Math.max(s.stats.maxGeneration, child.generation);
    scheduleStages(s, child);
    const first = recordFirst(s, 'first_birth', { category: 'life', kind: 'first_birth', title: 'نخستین تولد', text: `${fullName(child)} فرزند ${fullName(M)} و ${fullName(Fa)} به دنیا آمد؛ نخستین انسانی که در این جهان متولد شد.`, locationId: M.locationId, actors: [child.id, M.id, Fa.id], cause: 'بارداری ۹ ماهه‌ی ناشی از تصمیم مشترک', consequence: 'نسل بعدی آغاز شد.', significance: 1, time }, ctx);
    if (!first) record(s, { category: 'life', kind: 'birth', title: `تولد ${child.name}`, text: `${fullName(child)} (${child.sex === 'male' ? 'پسر' : 'دختر'}) متولد شد؛ فرزند ${M.name} و ${Fa.name}. نسل ${child.generation}.`, locationId: M.locationId, actors: [child.id, M.id, Fa.id], cause: 'بارداری', significance: child.generation >= 2 && s.stats.births % 10 !== 0 ? 0.3 : 0.5, time }, ctx);
    for (const p of [M, Fa]) {
      p.emotions.joy = clamp(p.emotions.joy + 0.4); p.emotions.belonging = clamp(p.emotions.belonging + 0.2); p.needs.purpose = clamp(p.needs.purpose + 0.2);
      remember(s, p, { kind: 'family', summary: `${child.name} متولد شد؛ فرزند من و ${p.id === M.id ? Fa.name : M.name}.`, importance: 1, subjects: [child.id], valence: 1, t: time });
    }
    // siblings & grandparents remember as family memory
    for (const sib of M.childrenIds) { const sh = s.humans[sib]; if (sh && sh.id !== child.id && sh.status === 'alive') remember(s, sh, { kind: 'family', summary: `برادر/خواهر کوچکی به نام ${child.name} آمد.`, importance: 0.6, subjects: [child.id], valence: 0.5, t: time }); }
    ctx.events?.emit('birth', { id: child.id });
  }
  if (r.chance(matRisk)) die(s, ctx, M, 'عوارض زایمان', time);
}
