// Coarena (OpenAI-compatible) client + request queue. Runs directly in the browser.
// SECURITY: the API key lives only in memory (sessionStorage optional). It is never logged, never put in error text.
// NOTE: a frontend-only app cannot keep a key secret; anyone can extract it from the browser. Use a limited/free key.
// If coarena.ai does not send CORS headers for your origin the browser will block calls — we report that clearly and fall back to the local brain.
export interface AIConfig {
  provider: string; baseUrl: string; model: string; apiKey: string; enabled: boolean;
  rpm: number; concurrency: number; cooldownSec: number; maxContextChars: number; maxTokens: number; temperature: number; budgetPerHour: number; persistKey: boolean;
}
export const DEFAULT_AI: AIConfig = { provider: 'Coarena', baseUrl: 'https://coarena.ai/api/v1', model: 'gpt-6-luna', apiKey: '', enabled: false, rpm: 20, concurrency: 2, cooldownSec: 240, maxContextChars: 3500, maxTokens: 500, temperature: 0.7, budgetPerHour: 120, persistKey: false };
export interface AILogEntry { id: number; t: number; kind: string; characterId?: string; ms: number; status: 'ok' | 'error' | 'rejected' | 'queued'; tokens?: number; note?: string }
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export class CoarenaClient {
  constructor(public cfg: AIConfig) {}
  private redact(msg: string) { let m = msg; if (this.cfg.apiKey) m = m.split(this.cfg.apiKey).join('***'); return m.slice(0, 300); }
  async chat(messages: ChatMessage[], opts: { signal?: AbortSignal; json?: boolean } = {}): Promise<{ text: string; tokens: number; id?: string }> {
    const url = this.cfg.baseUrl.replace(/\/$/, '') + '/chat/completions';
    const body: Record<string, unknown> = { model: this.cfg.model, messages, max_tokens: this.cfg.maxTokens, temperature: this.cfg.temperature };
    if (opts.json) body.response_format = { type: 'json_object' };
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.cfg.apiKey}` }, body: JSON.stringify(body), signal: opts.signal });
    } catch (e) {
      throw new Error('درخواست انجام نشد (شبکه یا CORS): ' + this.redact(String((e as Error).message)));
    }
    if (!res.ok) {
      let detail = ''; try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
      const e = new Error(`HTTP ${res.status}: ${this.redact(detail)}`) as Error & { status?: number }; e.status = res.status; throw e;
    }
    const j: any = await res.json();
    const text = j?.choices?.[0]?.message?.content ?? j?.choices?.[0]?.text ?? '';
    if (typeof text !== 'string' || !text) throw new Error('پاسخ خالی از مدل');
    return { text, tokens: Number(j?.usage?.total_tokens ?? 0), id: j?.id };
  }
  async listModels(): Promise<string[]> {
    const r = await fetch(this.cfg.baseUrl.replace(/\/$/, '') + '/models'); if (!r.ok) throw new Error('HTTP ' + r.status);
    const j: any = await r.json(); return (j.data ?? j.models ?? []).map((m: any) => m.id ?? m).slice(0, 80);
  }
  async testConnection() { const t = performance.now(); const m = await this.listModels(); return { ms: Math.round(performance.now() - t), models: m }; }
  async testModel() { const t = performance.now(); const r = await this.chat([{ role: 'user', content: 'Reply with the single word: ok' }]); return { ms: Math.round(performance.now() - t), text: r.text.slice(0, 60), tokens: r.tokens }; }
}

// ---- priority queue with rate limit, concurrency, cooldown and budget ----
export interface QueueJob<T> { id: number; priority: number; kind: string; characterId?: string; run: (signal: AbortSignal) => Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void; queuedAt: number }
export class RequestQueue {
  private q: QueueJob<any>[] = []; private active = 0; private stamps: number[] = []; private seq = 0; private lastByChar = new Map<string, number>(); private hourStamps: number[] = [];
  history: AILogEntry[] = []; errors: AILogEntry[] = []; tokens = 0; ok = 0; fail = 0; paused = false; onChange?: () => void;
  constructor(private cfg: () => AIConfig) {}
  get size() { return this.q.length; } get inflight() { return this.active; }
  canAccept(characterId?: string): { ok: boolean; reason?: string } {
    const c = this.cfg(); const now = Date.now();
    if (!c.enabled || !c.apiKey) return { ok: false, reason: 'AI خاموش یا بدون کلید' };
    if (this.q.length >= 12) return { ok: false, reason: 'صف پر است' };
    this.hourStamps = this.hourStamps.filter((t) => now - t < 3600_000);
    if (this.hourStamps.length >= c.budgetPerHour) return { ok: false, reason: 'بودجهٔ ساعتی تمام شد' };
    if (characterId && now - (this.lastByChar.get(characterId) ?? 0) < c.cooldownSec * 1000) return { ok: false, reason: 'cooldown شخصیت' };
    return { ok: true };
  }
  enqueue<T>(kind: string, priority: number, run: (s: AbortSignal) => Promise<T>, characterId?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job: QueueJob<T> = { id: ++this.seq, priority, kind, characterId, run, resolve, reject, queuedAt: Date.now() };
      this.q.push(job); this.q.sort((a, b) => b.priority - a.priority || a.id - b.id);
      if (characterId) this.lastByChar.set(characterId, Date.now());
      this.hourStamps.push(Date.now()); this.log({ id: job.id, t: Date.now(), kind, characterId, ms: 0, status: 'queued' }); this.pump();
    });
  }
  private log(e: AILogEntry) { this.history.unshift(e); if (this.history.length > 80) this.history.pop(); if (e.status === 'error' || e.status === 'rejected') { this.errors.unshift(e); if (this.errors.length > 40) this.errors.pop(); } this.onChange?.(); }
  private pump() {
    const c = this.cfg(); const now = Date.now();
    this.stamps = this.stamps.filter((t) => now - t < 60_000);
    if (this.paused || this.active >= c.concurrency || !this.q.length) return;
    if (this.stamps.length >= c.rpm) { setTimeout(() => this.pump(), 1500); return; }
    const job = this.q.shift()!; this.active++; this.stamps.push(now);
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 45_000); const t0 = performance.now();
    job.run(ctl.signal).then((v) => { this.ok++; job.resolve(v); this.log({ id: job.id, t: Date.now(), kind: job.kind, characterId: job.characterId, ms: Math.round(performance.now() - t0), status: 'ok' }); })
      .catch((e) => { this.fail++; const rate = (e as any)?.status === 429; if (rate) { this.paused = true; setTimeout(() => { this.paused = false; this.pump(); }, 20_000); } job.reject(e); this.log({ id: job.id, t: Date.now(), kind: job.kind, characterId: job.characterId, ms: Math.round(performance.now() - t0), status: 'error', note: String((e as Error)?.message ?? e).slice(0, 160) }); })
      .finally(() => { clearTimeout(to); this.active--; this.pump(); });
    this.pump();
  }
}
