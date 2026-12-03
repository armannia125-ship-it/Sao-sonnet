import type { OfflineReport, SimContext, WorldState } from './types';
import { WorldClock, offlineSimDays, SIMULATION_DAYS_PER_REAL_SECOND } from './WorldClock';
import { EventBus } from './EventBus';
import { createWorld } from '../world/WorldManager';
import { stepWorld } from '../simulation/SimulationManager';
import { runOffline } from '../simulation/OfflineSimulation';
import { SceneManager, type CamMode, type Quality } from '../rendering/SceneManager';
import { AudioManager } from '../rendering/AudioManager';
import { AIOrchestrator } from '../ai/AIOrchestrator';
import { DEFAULT_AI, type AIConfig } from '../ai/CoarenaClient';
import { saveWorld, loadWorld, backupWorld, exportWorld, importWorld, saveSetting, loadSetting, resetStorage, restoreBackup } from '../storage/SaveManager';
import { Rng } from './rng';

export interface Toast { id: number; text: string; t: number; sig: number }
export class GameEngine {
  state: WorldState = createWorld(); clock = new WorldClock(this.state.time); scene: SceneManager | null = null; audio = new AudioManager();
  aiCfg: AIConfig = { ...DEFAULT_AI }; ai: AIOrchestrator; bus = new EventBus(); ctx: SimContext;
  selectedId: string | null = null; ready = false; busy = false; busyProgress = 0; busyText = ''; offlineReport: OfflineReport | null = null; quality: Quality = 'medium'; mode: CamMode = 'free';
  toasts: Toast[] = []; version = 0; saveStatus = 'ذخیره نشده'; lastSaveAt = 0; error = ''; speedLabel = 1; extinct = false; settings = { volume: 0.5, muted: false, autosaveSec: 30 };
  private listeners = new Set<() => void>(); private raf = 0; private accum = 0; private lastNotify = 0; private lastSave = 0; private routineAt = 0; private toastId = 0; private saveTimer: any = null; private started = false;

  constructor() {
    this.ai = new AIOrchestrator(this.aiCfg, () => this.state, () => this.notify());
    this.ctx = { online: true, trigger: this.ai.onTrigger, events: this.bus };
    this.bus.on('chronicle', (e: any) => { if (e.significance >= 0.75) { this.toasts.push({ id: ++this.toastId, text: e.title, t: performance.now(), sig: e.significance }); if (this.toasts.length > 5) this.toasts.shift(); } if (e.significance >= 0.9) this.scheduleSave(); });
    window.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.save(); }); // hidden-tab time is NOT discarded: it is fast-forwarded on return
    window.addEventListener('pagehide', () => { this.save(); });
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  notify() { this.version++; this.listeners.forEach((f) => f()); }

  private initStarted = false;
  async init() {
    if (this.initStarted) return; this.initStarted = true;
    const cfg = await loadSetting<Partial<AIConfig>>('ai'); if (cfg) Object.assign(this.aiCfg, cfg, { apiKey: '', enabled: false });
    const key = sessionStorage.getItem('genesis-ai-key'); if (key) { this.aiCfg.apiKey = key; this.aiCfg.persistKey = true; }
    const gs = await loadSetting<any>('ui'); if (gs) { Object.assign(this.settings, gs.settings); this.quality = gs.quality ?? this.quality; }
    this.audio.volume = this.settings.volume; this.audio.muted = this.settings.muted; this.ai.setConfig(this.aiCfg);
    const saved = await loadWorld();
    if (saved) {
      this.state = saved; this.clock = new WorldClock(saved.time);
      const days = offlineSimDays(saved.meta.lastSavedMs, Date.now(), saved.settings.offlineCapDays);
      if (days > 0.5) {
        this.busy = true; this.busyText = `جهان در غیاب شما ${(days / 365.2425).toFixed(2)} سال پیش رفت… (شبیه‌سازی رویدادمحور)`; this.notify();
        const t0 = performance.now(); const res = await runOffline(this.state, days, (f) => { this.busyProgress = f; this.notify(); });
        this.state = res.state; res.report.realMs = Date.now() - saved.meta.lastSavedMs; this.state.meta.offlineReports.push(res.report); this.state.meta.offlineReports = this.state.meta.offlineReports.slice(-10);
        this.offlineReport = res.report; this.clock = new WorldClock(this.state.time); this.busy = false; void t0;
      }
    } else { this.state = createWorld(); this.clock = new WorldClock(this.state.time); }
    this.ready = true; this.notify(); this.start();
  }
  attach(canvas: HTMLCanvasElement, labels: HTMLElement) {
    this.scene?.dispose(); this.scene = new SceneManager(canvas, labels, this.quality); this.scene.onPick = (id) => { this.selectedId = id; this.scene!.setMode(id ? this.mode === 'free' ? 'free' : this.mode : this.mode, id); this.notify(); };
    this.scene.mode = this.mode;
  }
  detach() { this.scene?.dispose(); this.scene = null; }
  start() { if (this.started) return; this.started = true; this.clock.resetReference(); const loop = (now: number) => { this.raf = requestAnimationFrame(loop); this.frame(now); }; this.raf = requestAnimationFrame(loop); }
  stop() { cancelAnimationFrame(this.raf); this.started = false; }

  private frame(now: number) {
    const dtDays = this.clock.tick(now);
    if (this.ready && !this.busy) {
      this.accum += dtDays;
      if (this.accum > 40) { const d = Math.min(this.accum, this.state.settings.offlineCapDays); this.accum = 0; void this.fastForward(d); }
      else {
        const t0 = performance.now(); let n = 0;
        while (this.accum >= 0.05 && performance.now() - t0 < 10 && n++ < 40) { const step = Math.min(this.accum, this.accum > 4 ? 1 : 0.5); stepWorld(this.state, this.ctx, step); this.accum -= step; }
        if (this.accum > 12) this.accum = 12; // never let a slow device spiral; large gaps go through the worker path above
      }
      if (!this.extinct && !Object.values(this.state.humans).some((h) => h.status === 'alive')) { this.extinct = true; this.notify(); }
    }
    if (this.scene && this.ready) { const r = this.scene.syncState(this.state, this.selectedId); this.audio.update(this.state.weather, r.daylight, now / 1000); }
    if (now - this.lastNotify > 250) { this.lastNotify = now; this.toasts = this.toasts.filter((t) => now - t.t < 9000); this.notify(); }
    if (now - this.lastSave > this.settings.autosaveSec * 1000 && this.ready && !this.busy) { this.lastSave = now; this.save(); }
    if (this.aiCfg.enabled && this.selectedId && now - this.routineAt > 20000) { this.routineAt = now; const h = this.state.humans[this.selectedId]; if (h) this.ai.requestRoutine(h); }
  }
  async fastForward(days: number) {
    this.busy = true; this.busyProgress = 0; this.busyText = `پردازش ${(days / 365.2425).toFixed(2)} سال شبیه‌سازی‌شده با Fast-Forward…`; this.notify();
    const res = await runOffline(this.state, days, (f) => { this.busyProgress = f; this.notify(); }); this.state = res.state; this.busy = false; this.clock.resetReference(); this.notify();
  }
  setSpeed(n: number) { this.clock.setSpeed(n); this.speedLabel = n; this.notify(); }
  select(id: string | null) { this.selectedId = id; this.notify(); }
  setMode(m: CamMode) { this.mode = m; this.scene?.setMode(m, this.selectedId); this.notify(); }
  setQuality(q: Quality) { this.quality = q; this.scene?.setQuality(q); this.persistUi(); this.notify(); }
  persistUi() { void saveSetting('ui', { settings: this.settings, quality: this.quality }); }
  setAudio(v: number, m: boolean) { this.settings.volume = v; this.settings.muted = m; this.audio.volume = v; this.audio.muted = m; this.persistUi(); this.notify(); }
  setAI(p: Partial<AIConfig>) {
    Object.assign(this.aiCfg, p); this.ai.setConfig(this.aiCfg);
    if ('apiKey' in p || 'persistKey' in p) { if (this.aiCfg.persistKey && this.aiCfg.apiKey) sessionStorage.setItem('genesis-ai-key', this.aiCfg.apiKey); else sessionStorage.removeItem('genesis-ai-key'); }
    const { apiKey, ...safe } = this.aiCfg; void apiKey; void saveSetting('ai', safe); this.notify();
  }
  setAIFrequency(level: 'low' | 'medium' | 'high') { const m = { low: [40, 600], medium: [120, 240], high: [300, 90] }[level]; this.setAI({ budgetPerHour: m[0], cooldownSec: m[1] }); }
  scheduleSave() { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.save(), 3000); }
  async save() { try { await saveWorld(this.state); this.lastSaveAt = Date.now(); this.saveStatus = 'ذخیره شد ' + new Date().toLocaleTimeString('fa-IR'); } catch (e) { this.saveStatus = 'خطا در ذخیره: ' + String((e as Error).message).slice(0, 60); } }
  async backup() { try { await backupWorld(this.state); this.saveStatus = 'پشتیبان ساخته شد'; } catch { this.saveStatus = 'خطا در پشتیبان'; } this.notify(); }
  export() { exportWorld(this.state); }
  async import(file: File) { try { this.state = await importWorld(file); this.clock = new WorldClock(this.state.time); this.extinct = false; this.selectedId = null; this.saveStatus = 'واردسازی موفق'; await this.save(); } catch (e) { this.error = 'واردسازی ناموفق: ' + (e as Error).message; } this.notify(); }
  async restore(key: string) { try { this.state = await restoreBackup(key); this.clock = new WorldClock(this.state.time); this.extinct = false; this.selectedId = null; } catch (e) { this.error = (e as Error).message; } this.notify(); }
  async newWorld(seed?: number) { await resetStorage(); this.state = createWorld(seed ?? Math.floor(new Rng({ rng: Date.now() }).next() * 2 ** 31)); this.clock = new WorldClock(this.state.time); this.selectedId = null; this.extinct = false; this.accum = 0; this.offlineReport = null; await this.save(); this.notify(); }
  get daysPerRealSecond() { return SIMULATION_DAYS_PER_REAL_SECOND * this.clock.speed; }
}
export const engine = new GameEngine();
