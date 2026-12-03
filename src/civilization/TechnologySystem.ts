import type { Human, SimContext, WorldState } from '../core/types';
import { TECHS, TECH_BY_ID } from '../core/data';
import { Rng, clamp } from '../core/rng';
import { record } from '../history/WorldChronicle';
import { know, prereqsMet } from './KnowledgeTransfer';
import { coinWord } from './LanguageSystem';
import { fullName } from '../humans/Human';
import { DAYS_PER_YEAR } from '../core/WorldClock';

/** Research/discovery: effort accumulates from experiments and from related daily work. Needs prerequisites known by the researcher. */
export function researchEffort(h: Human): number {
  return (0.3 + h.cognition.creativity) * (0.3 + h.behavior.curiosity) * (0.3 + h.cognition.problemSolving) * h.body.vigor * clamp(h.body.energy / 50, 0.3, 1);
}
export function researchStep(s: WorldState, r: Rng, ctx: SimContext, h: Human, dt: number, activity: string, deliberate: boolean) {
  const age = (s.time - h.birthTime) / DAYS_PER_YEAR; if (age < 12) return;
  const cands = TECHS.filter((t) => !s.tech.discovered[t.id] && prereqsMet(h, t.id, 0.4) && (deliberate || t.acts.includes(activity as any)));
  if (!cands.length) return;
  const t = deliberate ? r.pick(cands) : cands[Math.floor(r.next() * cands.length)];
  const mult = deliberate ? 1 : 0.14;
  const popFactor = 1 + 0.02 * Math.min(40, Object.keys(s.humans).length);
  const gain = researchEffort(h) * dt * mult * popFactor;
  const prog = (s.tech.progress[t.id] = (s.tech.progress[t.id] || 0) + gain);
  if (prog >= t.difficulty) discover(s, r, ctx, h, t.id, deliberate ? 'تجربهٔ هدفمند' : 'مشاهده حین کار');
}
export function discover(s: WorldState, r: Rng, ctx: SimContext, h: Human, techId: string, how: string) {
  const t = TECH_BY_ID[techId]; if (s.tech.discovered[techId]) return;
  s.tech.discovered[techId] = { time: s.time, by: h.id, how };
  delete s.tech.forgotten[techId];
  h.knowledge[techId] = Math.max(h.knowledge[techId] || 0, 0.55);
  h.needs.purpose = clamp(h.needs.purpose + 0.3); h.emotions.joy = clamp(h.emotions.joy + 0.3); h.emotions.interest = clamp(h.emotions.interest + 0.2);
  h.reputation = clamp(h.reputation + 0.08);
  const w = coinWord(s, r, h.languageId, techId);
  record(s, { category: 'technology', kind: 'tech_' + techId, title: `کشف: ${t.name}`, text: `${fullName(h)} ${how} به «${t.name}» دست یافت — ${t.desc}.${w ? ` واژهٔ «${w}» برای آن ساخته شد.` : ''}`, locationId: h.locationId, actors: [h.id], cause: `دانش پیشین (${t.prereq.join('، ') || 'تجربهٔ روزمره'}) و کوشش پژوهشی`, consequence: 'دانش باید با آموزش منتقل شود، وگرنه با مرگ دارنده از بین می‌رود.', significance: 0.9 }, ctx);
  h.facts.push({ text: `کشف ${t.name}`, source: 'experienced', confidence: 1, t: s.time });
  void know;
}
export function techSummary(s: WorldState) {
  return TECHS.map((t) => {
    const carriers = Object.values(s.humans).filter((h) => h.status === 'alive' && (h.knowledge[t.id] || 0) >= 0.3).length;
    return { def: t, discovered: s.tech.discovered[t.id], forgotten: s.tech.forgotten[t.id], progress: (s.tech.progress[t.id] || 0) / t.difficulty, carriers };
  });
}
