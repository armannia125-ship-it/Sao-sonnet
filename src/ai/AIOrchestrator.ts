import type { AITrigger, Human, WorldState } from '../core/types';
import { CoarenaClient, RequestQueue, type AIConfig, type ChatMessage } from './CoarenaClient';
import { validateAIDecision, parseAIJson, validateAction, type AIDecision } from './ActionValidator';
import { decide, lastValid } from './FallbackBrain';
import { buildCache } from '../simulation/SimCache';
import { Rng, clamp, newId } from '../core/rng';
import { retrieve, remember } from '../memory/MemoryManager';
import { resolveConflictLocal } from '../social/SocialSystem';
import { say } from '../social/CommunicationSystem';
import { DAYS_PER_YEAR } from '../core/WorldClock';
import { STAGE_FA } from '../core/data';
import { stageOf } from '../humans/BiologySystem';
import { relationLabel } from '../family/KinshipRules';

// ===== PromptBuilder: compressed per-character context (never the whole world; only what this character could know) =====
export function buildPrompt(s: WorldState, h: Human, t: AITrigger, maxChars: number): ChatMessage[] {
  const age = (s.time - h.birthTime) / DAYS_PER_YEAR;
  const needs = Object.entries(h.needs).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([k, v]) => `${k}=${v.toFixed(2)}`).join(', ');
  const emo = Object.entries(h.emotions).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k}=${v.toFixed(2)}`).join(', ');
  const mem = retrieve(h, s.time, { subjects: [t.otherId ?? ''], k: 5 }).map((m) => `- (${m.source}, conf ${m.confidence.toFixed(1)}) ${m.summary}`).join('\n');
  const places = Object.entries(h.beliefs).slice(0, 4).map(([id, b]) => `${s.locations[id]?.name ?? id}[${id}]: food~${b.food.toFixed(1)} danger~${b.danger.toFixed(1)} (${b.source}, seen ${(s.time - b.seen).toFixed(0)}d ago)`).join('; ');
  const other = t.otherId ? s.humans[t.otherId] : undefined;
  const rel = other ? h.relationships[other.id] : undefined;
  const st = s.settlements[h.settlementId];
  const ctx = [
    `You are the decision module of ONE simulated person. You are NOT conscious; you only propose an action. The world engine validates everything.`,
    `Person: ${h.name} ${h.surname}, id=${h.id}, ${h.sex}, age ${age.toFixed(1)} (${STAGE_FA[stageOf(age)]}), occupation ${h.occupation ?? 'none'}.`,
    `Big5: O${h.personality.openness.toFixed(2)} C${h.personality.conscientiousness.toFixed(2)} E${h.personality.extraversion.toFixed(2)} A${h.personality.agreeableness.toFixed(2)} N${h.personality.neuroticism.toFixed(2)}; risk ${h.behavior.riskTaking.toFixed(2)}, empathy ${h.behavior.empathy.toFixed(2)}.`,
    `Lowest needs: ${needs}. Strongest emotions: ${emo}. Goals: ${h.goals.slice(0, 4).map((g) => g.kind).join(', ') || 'none'}.`,
    `Situation: ${t.situation}. Settlement food stock ${st?.stock.food.toFixed(0) ?? '?'}; known places: ${places || 'few'}.`,
    other ? `Other person: ${other.name} (${relationLabel(s, h.id, other.id)}); trust ${rel?.trust.toFixed(2) ?? '?'}, conflict ${rel?.conflict.toFixed(2) ?? '?'}.` : '',
    `Relevant memories (some may be wrong or rumours):\n${mem || '- none'}`,
    `Allowed proposedAction.type values (choose exactly one): ${t.options.map((o) => `${o.id} = ${o.label}`).join(' | ')}`,
    `Return ONLY a JSON object: {"characterId":"${h.id}","currentSituation":"snake_case","reasoningSummary":"<=2 sentences","proposedGoals":["snake_case_goal"],"proposedAction":{"type":"<allowed>","target":"<optional id>"},"emotionalState":{"fear":0-1,"stress":0-1,"curiosity":0-1},"memoryCandidates":[{"summary":"Persian, first person","importance":0-1}],"utterance":"short Persian line this person says (child-appropriate for age)"}`,
    `You cannot change age, genetics, births, deaths, resources or family ties. Persian text only inside summary/utterance fields.`,
  ].filter(Boolean).join('\n');
  return [{ role: 'system', content: 'You output strict JSON for a life-simulation. No prose, no markdown.' }, { role: 'user', content: ctx.slice(0, maxChars) }];
}

export interface AIStats { requests: number; applied: number; rejected: number; skipped: number; lastError?: string; lastDecision?: { id: string; name: string; action: string; why: string; t: number } }

export class AIOrchestrator {
  client: CoarenaClient; queue: RequestQueue; stats: AIStats = { requests: 0, applied: 0, rejected: 0, skipped: 0 };
  constructor(public cfg: AIConfig, private getState: () => WorldState, private onEvent: () => void) {
    this.client = new CoarenaClient(cfg); this.queue = new RequestQueue(() => this.cfg); this.queue.onChange = onEvent;
  }
  setConfig(c: AIConfig) { this.cfg = c; this.client.cfg = c; }
  /** Called by the simulation when a complex decision/event occurs (event-driven AI). Local brain already keeps the world moving. */
  onTrigger = (t: AITrigger) => {
    const s = this.getState(); const h = s.humans[t.characterId]; if (!h || h.status !== 'alive') return;
    const gate = this.queue.canAccept(t.characterId);
    if (!gate.ok) { this.stats.skipped++; return; }
    this.submit(t, h);
  };
  /** Active Cognitive Agent: ask for a routine decision for a watched character. */
  requestRoutine(h: Human) {
    const s = this.getState(); if (h.status !== 'alive' || (s.time - h.birthTime) / DAYS_PER_YEAR < 12) return false;
    if (!this.queue.canAccept(h.id).ok) return false;
    const tmp = { rng: s.rng }; decide(s, new Rng(tmp), h, buildCache(s));
    const opts = lastValid.slice(0, 6).map((o) => ({ id: o.type + (o.target ? '@' + o.target : ''), label: o.why }));
    if (opts.length < 2) return false;
    this.submit({ kind: 'routine', priority: 3, characterId: h.id, situation: 'routine_choice', options: opts, stateTime: s.time }, h);
    return true;
  }
  private submit(t: AITrigger, h: Human) {
    const s = this.getState(); this.stats.requests++;
    const messages = buildPrompt(s, h, t, this.cfg.maxContextChars);
    this.queue.enqueue(t.kind, t.priority, async (signal) => {
      const res = await this.client.chat(messages, { signal, json: true }); this.queue.tokens += res.tokens; return res.text;
    }, h.id).then((text) => this.apply(t, text)).catch((e) => { this.stats.lastError = String((e as Error)?.message ?? e).slice(0, 200); });
  }
  apply(t: AITrigger, text: string) {
    const s = this.getState(); const h = s.humans[t.characterId]; if (!h || h.status !== 'alive') return;
    let dec: AIDecision;
    try {
      const v = validateAIDecision(parseAIJson(text), h.id, t.options.map((o) => o.id));
      if (!v.ok) { this.stats.rejected++; this.stats.lastError = 'خروجی AI رد شد: ' + v.error; this.queue.errors.unshift({ id: Date.now(), t: Date.now(), kind: t.kind, characterId: h.id, ms: 0, status: 'rejected', note: v.error }); return; }
      dec = v.value;
    } catch (e) { this.stats.rejected++; this.stats.lastError = 'JSON نامعتبر'; return; }
    const r = new Rng(s); const opt = dec.proposedAction.type;
    let applied = false;
    if (t.kind === 'routine') {
      const [type, target] = opt.split('@'); const v = validateAction(s, h, { type: type as any, target }, buildCache(s));
      if (v.ok) { h.intent = { type, target, until: s.time + 9, source: 'ai', reason: dec.reasoningSummary || 'تصمیم AI' }; h.nextDecision = s.time; applied = true; } else { this.stats.rejected++; this.stats.lastError = 'اقدام نامعتبر برای قوانین جهان: ' + v.reason; }
    } else if (t.kind === 'child_decision') {
      const o = s.humans[t.otherId ?? '']; const plan = opt === 'try_for_child' ? 'wants' : opt === 'wait' ? 'wait' : 'none';
      h.childPlan = plan; h.lastAI = s.time; if (o && o.status === 'alive') { o.lastAI = s.time; o.childPlan = plan === 'wants' ? (o.childDesire > 0.35 ? 'wants' : 'wait') : plan; } applied = true; // the partner keeps their own consent
    } else if (t.kind === 'conflict') {
      const o = s.humans[t.otherId ?? '']; if (o) { resolveConflictLocal(s, r, { online: true }, h, o, opt); applied = true; }
    } else if (t.kind === 'leadership') {
      const cand = s.humans[opt]; const st = s.settlements[String(t.payload?.settlementId)];
      if (cand && st && cand.status === 'alive' && cand.settlementId === st.id && (s.time - cand.birthTime) / DAYS_PER_YEAR >= 18) { st.governance.leaderId = cand.id; applied = true; }
    } else if (t.kind === 'crisis') {
      const st = s.settlements[String(t.payload?.settlementId)];
      if (st) {
        if (opt === 'ration' && !st.governance.laws.some((l) => l.kind === 'share_food')) st.governance.laws.push({ id: newId(s, 'law'), kind: 'share_food', text: 'در کمبود غذا، کودکان و بیماران نخست غذا می‌خورند.', enactedAt: s.time, by: h.id });
        s.culture.counters.focus_food_until = s.time + 90; applied = true;
      }
    }
    // soft, bounded side-effects (never core state)
    for (const g of dec.proposedGoals) if (h.goals.filter((x) => x.source === 'ai').length < 3) h.goals.push({ id: newId(s, 'g'), kind: g, horizon: 'short', priority: 0.5, createdAt: s.time, source: 'ai' });
    for (const [k, v] of Object.entries(dec.emotionalState)) (h.emotions as any)[k] = clamp((h.emotions as any)[k] * 0.75 + v * 0.25);
    for (const m of dec.memoryCandidates) remember(s, h, { kind: 'episodic', summary: m.summary, importance: Math.min(0.7, m.importance), source: 'reflection', confidence: 0.7 });
    if (dec.utterance) say(s, r, h, s.humans[t.otherId ?? ''], 'decision', undefined, dec.utterance, 'ai');
    h.lastAI = s.time; h.decisions.push({ t: s.time, action: opt, why: dec.reasoningSummary, source: 'ai' }); if (h.decisions.length > 14) h.decisions.shift();
    if (applied) { this.stats.applied++; this.stats.lastDecision = { id: h.id, name: h.name, action: opt, why: dec.reasoningSummary, t: s.time }; }
    this.onEvent();
  }
}
