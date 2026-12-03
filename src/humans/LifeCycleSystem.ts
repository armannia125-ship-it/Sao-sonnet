import type { Human, LifeStage, SimContext, WorldState } from '../core/types';
import { STAGE_YEARS, STAGE_ORDER, STAGE_FA } from '../core/data';
import { schedule } from '../core/EventScheduler';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { stageOf } from './BiologySystem';
import { record } from '../history/WorldChronicle';
import { remember } from '../memory/MemoryManager';
import { fullName } from './Human';
import { clamp } from '../core/rng';

/** Life stage transitions are scheduled as discrete events at exact ages (no polling). */
export function scheduleStages(s: WorldState, h: Human) {
  const cur = stageOf((s.time - h.birthTime) / DAYS_PER_YEAR);
  const idx = STAGE_ORDER.indexOf(cur);
  for (let i = idx + 1; i < STAGE_ORDER.length; i++) {
    const t = h.birthTime + STAGE_YEARS[STAGE_ORDER[i]][0] * DAYS_PER_YEAR;
    schedule(s, t, 'stage', { id: h.id, stage: STAGE_ORDER[i] }, 3);
  }
}
export function onStage(s: WorldState, ctx: SimContext, h: Human, stage: LifeStage, time: number) {
  if (h.status !== 'alive') return;
  if (stage === 'adolescence') {
    h.values.ambition = clamp(h.values.ambition + 0.05);
    h.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: 'find_own_path', horizon: 'long', priority: 0.5, createdAt: time, source: 'local' });
    remember(s, h, { kind: 'episodic', summary: 'به نوجوانی رسیدم و دلم می‌خواهد راه خودم را پیدا کنم.', importance: 0.5, valence: 0.3, t: time });
  }
  if (stage === 'young_adult') {
    record(s, { category: 'life', kind: 'coming_of_age', title: `بلوغ اجتماعی ${fullName(h)}`, text: `${fullName(h)} به بزرگسالی رسید و مسئولیت مستقل پذیرفت.`, actors: [h.id], cause: 'رسیدن به ۱۸ سالگی', significance: h.generation > 0 ? 0.3 : 0.1, time }, ctx);
    h.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: 'find_partner_and_home', horizon: 'long', priority: 0.55, createdAt: time, source: 'local' });
    remember(s, h, { kind: 'episodic', summary: 'بزرگسال شدم؛ حالا خودم تصمیم می‌گیرم.', importance: 0.6, valence: 0.5, t: time });
  }
  if (stage === 'old_age') {
    remember(s, h, { kind: 'episodic', summary: 'پیر شده‌ام؛ باید دانسته‌هایم را به جوان‌ترها بسپارم.', importance: 0.6, valence: -0.1, t: time });
    h.goals.push({ id: 'g' + (++s.counters.id).toString(36), kind: 'pass_on_knowledge', horizon: 'long', priority: 0.7, createdAt: time, source: 'local' });
  }
  ctx.events?.emit('stage', { id: h.id, stage, label: STAGE_FA[stage] });
}
