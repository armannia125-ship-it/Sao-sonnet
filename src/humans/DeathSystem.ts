import type { Human, SimContext, WorldState } from '../core/types';
import { clamp } from '../core/rng';
import { record, recordFirst } from '../history/WorldChronicle';
import { remember } from '../memory/MemoryManager';
import { cancelWhere } from '../core/EventScheduler';
import { TECHS } from '../core/data';
import { ageYears } from '../core/WorldClock';
import { fullName, alive } from './Human';

/** Death: identity, relationships and legacy are preserved forever; only the active "brain" stops. */
export function die(s: WorldState, ctx: SimContext, h: Human, cause: string, time = s.time) {
  if (h.status === 'dead') return;
  h.status = 'dead'; h.deathTime = time; h.deathCause = cause; h.activity = 'idle'; h.intent = undefined;
  const age = ageYears(h.birthTime, time);
  s.stats.deaths++; s.stats.deathCauses[cause] = (s.stats.deathCauses[cause] || 0) + 1;
  cancelWhere(s, (e) => e.data.id === h.id || e.data.motherId === h.id || e.data.a === h.id || e.data.b === h.id);
  const preg = h.body.pregnancy; h.body.pregnancy = undefined;
  for (const pid of h.partnerIds) { const p = s.humans[pid]; if (p) { p.partnerIds = p.partnerIds.filter((x) => x !== h.id); p.exPartnerIds.push(h.id); } }
  const first = recordFirst(s, 'first_death', { category: 'life', kind: 'first_death', title: 'نخستین مرگ', text: `${fullName(h)} در ${age.toFixed(1)} سالگی درگذشت (${cause}).`, actors: [h.id], cause, consequence: 'جهان برای نخستین بار با فقدان روبه‌رو شد.', significance: 1, time }, ctx);
  if (!first) record(s, { category: 'life', kind: 'death', title: `مرگ ${fullName(h)}`, text: `${fullName(h)} در ${age.toFixed(1)} سالگی درگذشت (${cause}).${preg ? ' جنین نیز از دست رفت.' : ''}`, locationId: h.locationId, actors: [h.id], cause, significance: clamp(0.25 + (h.generation === 0 ? 0.4 : 0) + (age < 5 ? 0.2 : 0)), time }, ctx);
  // grief and social consequences
  const mourners = new Set<string>([...h.childrenIds, ...h.partnerIds, ...h.exPartnerIds]);
  if (h.motherId) mourners.add(h.motherId); if (h.fatherId) mourners.add(h.fatherId);
  for (const [oid, rel] of Object.entries(h.relationships)) if (rel.trust + rel.affection > 1) mourners.add(oid);
  for (const mid of mourners) {
    const m = s.humans[mid]; if (!m || m.status !== 'alive') continue;
    const close = h.childrenIds.includes(mid) || h.partnerIds.includes(mid) || mid === h.motherId || mid === h.fatherId;
    m.emotions.sadness = clamp(m.emotions.sadness + (close ? 0.55 : 0.25)); m.emotions.joy = clamp(m.emotions.joy - 0.25);
    m.emotions.loneliness = clamp(m.emotions.loneliness + 0.2);
    remember(s, m, { kind: 'episodic', summary: `${fullName(h)} درگذشت (${cause}).`, importance: close ? 0.95 : 0.6, subjects: [h.id], locationId: h.locationId, valence: -0.9, t: time });
    if (close && m.sex === 'female' && m.body.pregnancy === undefined) m.needs.belonging = clamp(m.needs.belonging - 0.2);
  }
  // knowledge only survives if someone else carries it (or an archive keeps records)
  const living = alive(s);
  for (const t of TECHS) {
    if ((h.knowledge[t.id] ?? 0) < 0.4 || !s.tech.discovered[t.id] || s.tech.forgotten[t.id]) continue;
    if (living.some((o) => (o.knowledge[t.id] ?? 0) >= 0.3)) continue;
    const archived = Object.values(s.settlements).some((st) => st.stock.records > 0 && s.tech.discovered['writing']);
    if (archived) continue;
    s.tech.forgotten[t.id] = time; delete s.tech.discovered[t.id];
    record(s, { category: 'technology', kind: 'knowledge_lost', title: `فراموشی: ${t.name}`, text: `با مرگ ${fullName(h)} آخرین دارندهٔ دانش «${t.name}» از میان رفت.`, actors: [h.id], cause: 'مرگ تنها دارندهٔ دانش', consequence: 'باید دوباره کشف شود.', significance: 0.85, time }, ctx);
  }
  for (const st of Object.values(s.settlements)) if (st.governance.leaderId === h.id) {
    st.governance.leaderId = undefined; if (st.governance.form === 'informal_leader' || st.governance.form === 'chiefdom') st.governance.form = 'none';
    st.governance.history.push({ t: time, leaderId: h.id, reason: 'مرگ رهبر' });
  }
  h.memories = h.memories.sort((a, b) => b.importance - a.importance).slice(0, 12); // legacy memories only
  h.goals = []; h.decisions = h.decisions.slice(-3);
  ctx.events?.emit('death', { id: h.id, cause });
}
