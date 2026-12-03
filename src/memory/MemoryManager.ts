import type { Human, Location, Memory, MemoryKind, MemorySource, WorldState, PlaceBelief } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { foodAvailable, foodCapacity, woodAvailable } from '../world/Ecosystem';
import { DAYS_PER_YEAR } from '../core/WorldClock';

const MAX_MEMORIES = 70;

export interface MemoryInput {
  kind: MemoryKind; summary: string; importance?: number; confidence?: number; source?: MemorySource;
  subjects?: string[]; locationId?: string; key?: string; valence?: number; t?: number;
}
/** Adds or merges a memory. Same `key` => merged (repetition raises importance, newer info corrects older). */
export function remember(s: WorldState, h: Human, m: MemoryInput): Memory {
  const t = m.t ?? s.time;
  if (m.key) {
    const ex = h.memories.find((x) => x.key === m.key);
    if (ex) {
      ex.count++; ex.t = t; ex.summary = m.summary; ex.importance = clamp(Math.max(ex.importance, m.importance ?? 0.4) + 0.02);
      ex.confidence = clamp(Math.max(ex.confidence * 0.7, m.confidence ?? 0.9)); ex.valence = m.valence ?? ex.valence; return ex;
    }
  }
  const mem: Memory = {
    id: 'm' + (++s.counters.id).toString(36), kind: m.kind, t, summary: m.summary, importance: clamp(m.importance ?? 0.4),
    confidence: clamp(m.confidence ?? 0.9), source: m.source ?? 'experienced', subjects: m.subjects ?? [], locationId: m.locationId, key: m.key, count: 1, valence: m.valence ?? 0,
  };
  h.memories.push(mem);
  if (h.memories.length > MAX_MEMORIES + 20) consolidate(h, s.time);
  return mem;
}
const score = (m: Memory, now: number) => {
  const ageY = (now - m.t) / DAYS_PER_YEAR;
  return m.importance * (0.35 + 0.65 * Math.exp(-ageY / (3 + 8 * m.importance))) * (0.5 + 0.5 * m.confidence) + Math.min(0.2, m.count * 0.02);
};
/** Keeps important memories, merges duplicates and compresses old minor episodes into a single semantic summary. */
export function consolidate(h: Human, now: number) {
  if (h.memories.length <= MAX_MEMORIES) return;
  h.memories.sort((a, b) => score(b, now) - score(a, now));
  const keep = h.memories.slice(0, MAX_MEMORIES - 1);
  const drop = h.memories.slice(MAX_MEMORIES - 1);
  const dropEpisodic = drop.filter((d) => d.kind === 'episodic' || d.kind === 'emotional');
  if (dropEpisodic.length > 2) {
    const pos = dropEpisodic.filter((d) => d.valence >= 0).length;
    const prior = keep.find((k) => k.key === 'summary:old_days');
    const summary = `روزهای گذشته: ${dropEpisodic.length} رویداد کوچک (${pos >= dropEpisodic.length / 2 ? 'بیشتر خوشایند' : 'بیشتر دشوار'}) در حافظه محو شد.`;
    if (prior) { prior.summary = summary; prior.count += dropEpisodic.length; }
    else keep.push({ id: 'ms' + Math.floor(now), kind: 'longterm', summary, importance: 0.3, confidence: 0.6, source: 'inferred', subjects: [], key: 'summary:old_days', count: dropEpisodic.length, valence: 0, t: now });
  }
  h.memories = keep;
}
export function retrieve(h: Human, now: number, opts: { subjects?: string[]; kinds?: MemoryKind[]; locationId?: string; k?: number }): Memory[] {
  const k = opts.k ?? 6;
  return h.memories
    .map((m) => ({ m, sc: score(m, now) + (opts.subjects && m.subjects.some((x) => opts.subjects!.includes(x)) ? 0.4 : 0) + (opts.locationId && m.locationId === opts.locationId ? 0.25 : 0) + (opts.kinds && opts.kinds.includes(m.kind) ? 0.1 : 0) }))
    .sort((a, b) => b.sc - a.sc).slice(0, k).map((x) => x.m);
}

// ---- Perception: characters only know what they observed, heard, or inferred ----
export function observePlace(s: WorldState, r: Rng, h: Human, loc: Location) {
  const noise = () => r.gauss(0, 0.05);
  const b: PlaceBelief = {
    food: clamp(foodAvailable(loc) / Math.max(150, foodCapacity(loc) * 0.6) + noise()), wood: clamp(woodAvailable(loc) / 600 + noise()), stone: clamp(loc.stone / 300 + noise()),
    danger: clamp(loc.danger + noise()), water: clamp(loc.water + noise()), seen: s.time, confidence: 0.95, source: 'experienced',
  };
  h.beliefs[loc.id] = b;
}
export function beliefOf(h: Human, locId: string): PlaceBelief | undefined { return h.beliefs[locId]; }
/** Communicating place knowledge: confidence is reduced and (for rumours) distorted. Truth is never copied directly. */
export function tellPlace(r: Rng, from: Human, to: Human, locId: string, now: number, rumor = false) {
  const b = from.beliefs[locId]; if (!b) return false;
  const exist = to.beliefs[locId];
  if (exist && exist.seen > b.seen && exist.source === 'experienced') return false;
  const d = rumor ? 0.18 : 0.07;
  const conf = clamp(b.confidence * (rumor ? 0.5 : 0.75) * (0.6 + 0.4 * to.personality.agreeableness));
  to.beliefs[locId] = {
    food: clamp(b.food + r.gauss(0, d)), wood: clamp(b.wood + r.gauss(0, d)), stone: clamp(b.stone + r.gauss(0, d)),
    danger: clamp(b.danger + r.gauss(0, d)), water: clamp(b.water + r.gauss(0, d)), seen: b.seen, confidence: conf, source: rumor ? 'rumor' : 'told',
  };
  return true;
}
export function learnFact(h: Human, text: string, source: MemorySource, confidence: number, t: number) {
  const ex = h.facts.find((f) => f.text === text);
  if (ex) { ex.confidence = Math.max(ex.confidence, confidence); ex.t = t; return; }
  h.facts.push({ text, source, confidence, t }); if (h.facts.length > 40) h.facts.shift();
}
export function memoryStats(h: Human) { const by: Record<string, number> = {}; for (const m of h.memories) by[m.kind] = (by[m.kind] || 0) + 1; return by; }
export const isPersonal = (m: Memory) => m.source === 'experienced' || m.source === 'reflection';
