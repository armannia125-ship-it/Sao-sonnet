import { useEffect, useRef, useState } from 'react';
import { useEngine, Tabs, Bar, cx } from './Panels';
import { listBackups } from '../storage/SaveManager';
import { SIMULATION_DAYS_PER_REAL_SECOND, SIMULATION_DAYS_PER_REAL_MINUTE, DAYS_PER_YEAR } from '../core/WorldClock';
import { CoarenaClient } from '../ai/CoarenaClient';

const Row = ({ l, children }: { l: string; children: React.ReactNode }) => <div className="flex items-center justify-between gap-3 py-1.5 border-b border-white/5 text-sm"><span className="text-slate-300">{l}</span><div className="flex items-center gap-2">{children}</div></div>;
const Btn = ({ children, onClick, tone }: { children: React.ReactNode; onClick: () => void; tone?: string }) => <button onClick={onClick} className={cx('px-3 py-1.5 rounded-lg text-sm', tone ?? 'bg-white/10 hover:bg-white/20')}>{children}</button>;

export function SettingsPanel() {
  const e = useEngine(); const [tab, setTab] = useState('gfx'); const [backups, setBackups] = useState<string[]>([]); const file = useRef<HTMLInputElement>(null); const [seed, setSeed] = useState('');
  useEffect(() => { if (tab === 'store') listBackups().then(setBackups); }, [tab]);
  return (<div><Tabs value={tab} onChange={setTab} tabs={[['gfx', 'گرافیک و صدا'], ['time', 'زمان'], ['ai', 'هوش مصنوعی (Coarena)'], ['store', 'ذخیره‌سازی'], ['about', 'صداقت مهندسی']]} />
    {tab === 'gfx' && <div><Row l="کیفیت گرافیک (با اعمال فوری؛ برای جزئیات بیشتر درخت/سایه صفحه را دوباره بارگذاری کنید)">{(['low', 'medium', 'high'] as const).map((q) => <Btn key={q} tone={e.quality === q ? 'bg-amber-400 text-slate-900 font-bold' : undefined} onClick={() => e.setQuality(q)}>{({ low: 'کم', medium: 'متوسط', high: 'بالا' } as any)[q]}</Btn>)}</Row>
      <Row l="صدا (باد، باران، پرندگان، جیرجیرک)"><input type="range" min={0} max={1} step={0.05} value={e.settings.volume} onChange={(x) => { void e.audio.start(); e.setAudio(+x.target.value, e.settings.muted); }} /><Btn onClick={() => { void e.audio.start(); e.setAudio(e.settings.volume, !e.settings.muted); }}>{e.settings.muted ? '🔇 بی‌صدا' : '🔊 روشن'}</Btn></Row>
      <Row l="نمایش سه‌بعدی">{`شخصیت‌های رندرشده: ${e.scene?.visibleCount ?? 0} • FPS: ${e.scene?.fps ?? '-'}`}</Row>
      <p className="text-xs text-slate-400 mt-3">رندر از شبیه‌سازی جداست: هزاران انسان می‌توانند وجود داشته باشند ولی فقط نزدیک‌ترین‌ها (حداکثر ۱۱۰) مدل سه‌بعدی می‌گیرند. چرخهٔ شب‌وروز نمایشی هر ۱۵۰ ثانیهٔ واقعی یک بار است (روز واقعی جهان در سرعت ۱x حدود ۱ ثانیه است و چشمک می‌زد)؛ ساعت HUD زمان دقیق جهان را نشان می‌دهد.</p></div>}
    {tab === 'time' && <div><Row l="سرعت">{[0, 1, 2, 5, 10].map((n) => <Btn key={n} tone={e.clock.speed === n ? 'bg-amber-400 text-slate-900 font-bold' : undefined} onClick={() => e.setSpeed(n)}>{n === 0 ? '⏸' : n + 'x'}</Btn>)}</Row>
      <Row l="نسبت پایه">۱ ساعت واقعی = ۱۰ سال جهان</Row><Row l="هر ثانیه واقعی">{SIMULATION_DAYS_PER_REAL_SECOND.toFixed(4)} روز</Row><Row l="هر دقیقه واقعی">{SIMULATION_DAYS_PER_REAL_MINUTE.toFixed(2)} روز</Row><Row l="سقف شبیه‌سازی غیاب (روز جهان)">{(e.state.settings.offlineCapDays / DAYS_PER_YEAR).toFixed(0)} سال</Row>
      <Row l="ذخیرهٔ خودکار (ثانیه)"><input type="number" min={5} max={600} value={e.settings.autosaveSec} className="w-20 bg-slate-800 rounded px-2 py-1" onChange={(x) => { e.settings.autosaveSec = Math.max(5, +x.target.value || 30); e.persistUi(); }} /></Row>
      <Row l="آخرین گزارش غیاب">{e.state.meta.offlineReports.length ? (() => { const r = e.state.meta.offlineReports[e.state.meta.offlineReports.length - 1]; return `${((r.toTime - r.fromTime) / DAYS_PER_YEAR).toFixed(2)} سال • ${r.births} تولد • ${r.deaths} مرگ`; })() : 'ندارد'}</Row>
      <p className="text-xs text-slate-400 mt-3">زمان از ساعت یکنواخت مرورگر (performance.now) خوانده می‌شود، نه FPS. با بستن مرورگر جهان اجرا نمی‌شود؛ هنگام بازگشت اختلاف ساعت دیواری محاسبه و با شبیه‌سازی رویدادمحور (در Web Worker) جبران می‌شود. عقب‌رفتن ساعت سیستم، زمان منفی ایجاد نمی‌کند.</p></div>}
    {tab === 'ai' && <AIPanel />}
    {tab === 'store' && <div><Row l="وضعیت">{e.saveStatus}</Row><div className="flex flex-wrap gap-2 py-3"><Btn onClick={() => void e.save()}>💾 ذخیره‌ی اکنون</Btn><Btn onClick={() => void e.backup().then(() => listBackups().then(setBackups))}>🗂 پشتیبان</Btn><Btn onClick={() => e.export()}>⬇ Export JSON</Btn><Btn onClick={() => file.current?.click()}>⬆ Import</Btn><input ref={file} type="file" accept="application/json" hidden onChange={(x) => { const f = x.target.files?.[0]; if (f) void e.import(f); }} /></div>
      {e.error && <div className="text-rose-300 text-sm mb-2">{e.error}</div>}
      <div className="text-sm font-bold mb-1">پشتیبان‌ها</div>{backups.map((b) => <div key={b} className="flex justify-between text-xs py-1"><span dir="ltr">{b.replace('backup_', '')}</span><Btn onClick={() => void e.restore(b)}>بازیابی</Btn></div>)}{!backups.length && <div className="text-xs text-slate-400">پشتیبانی نیست.</div>}
      <div className="mt-4 border-t border-white/10 pt-3 flex items-center gap-2"><input value={seed} onChange={(x) => setSeed(x.target.value)} placeholder="seed (اختیاری)" className="bg-slate-800 rounded px-2 py-1 w-36 text-sm" /><Btn tone="bg-rose-500/80 hover:bg-rose-500" onClick={() => { if (confirm('جهان فعلی پاک و جهان تازه‌ای با چهار انسان نخستین ساخته شود؟')) void e.newWorld(seed ? +seed : undefined); }}>🌱 جهان تازه</Btn></div>
      <p className="text-xs text-slate-400 mt-3">دادهٔ اصلی در IndexedDB با دو اسلات متناوب (بازیابی پس از Crash)، نسخه‌بندی و مهاجرت داده نگه‌داری می‌شود. فایل Import قبل از پذیرش اعتبارسنجی می‌شود.</p></div>}
    {tab === 'about' && <ul className="text-sm space-y-2 list-disc pr-5 text-slate-200">
      <li>این یک <b>شبیه‌سازی</b> است، نه جامعهٔ آگاه. مدل زبانی آگاهی، احساس زیستی یا تجربهٔ ذهنی ندارد؛ «احساسات» متغیرهای عددی‌اند که بر رفتار اثر می‌گذارند.</li>
      <li>مرورگر نمی‌تواند وقتی بسته است جهان را اجرا کند؛ جبران غیاب تقریبی است (گام‌های ۴ تا ۱۰ روزه) و در رویدادهای پیچیده نتیجهٔ قطعی جعل نمی‌شود.</li>
      <li>کلید API در مرورگر <b>محرمانه نیست</b> و از طریق DevTools قابل استخراج است. فقط کلید محدود/رایگان وارد کنید. به‌صورت پیش‌فرض فقط در حافظهٔ صفحه می‌ماند.</li>
      <li>اگر Coarena برای origin شما هدر CORS ندهد، مرورگر درخواست را مسدود می‌کند؛ در آن صورت بدون Backend/Proxy کار نمی‌کند و جهان با «مغز محلی» ادامه می‌دهد. بدون اجازهٔ شما Proxy ساخته نشده است.</li>
      <li>API رایگان نامحدود نیست (۳۰ درخواست در دقیقه، ۲ هم‌زمان). صف اولویت‌دار، cooldown، بودجهٔ ساعتی و فراخوانی رویدادمحور برای رعایت آن به‌کار رفته است.</li>
      <li>هزاران Agent فعال با LLM عملی نیست: فقط تصمیم‌های مهم (فرزندآوری، اختلاف جدی، قحطی، رهبری، شخصیت منتخب) به AI می‌روند؛ بقیه با مغز محلی.</li>
      <li>ژنتیک: تنوع بنیان‌گذاران محدود است؛ همخونی واقعاً اثر می‌گذارد و جامعه ممکن است به گلوگاه ژنتیکی بخورد. راه‌حل فقط اکتشاف و تماس با جوامع دوردست است — هیچ ژن تازه‌ای ناگهان ساخته نمی‌شود.</li></ul>}
  </div>);
}
function AIPanel() {
  const e = useEngine(); const c = e.aiCfg; const q = e.ai.queue; const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<string>) => { setBusy(true); setMsg('…'); try { setMsg(await fn()); } catch (x) { setMsg('✗ ' + String((x as Error).message).replace(c.apiKey || '§', '***')); } setBusy(false); };
  const cl = () => new CoarenaClient(c);
  return (<div>
    <div className="rounded-lg bg-amber-400/10 border border-amber-400/30 p-2 text-xs mb-3">⚠ کلید API در یک اپ فقط‌فرانت‌اند قابل استخراج است. به‌صورت پیش‌فرض فقط در حافظهٔ همین نشست می‌ماند و در Log/Console نوشته نمی‌شود. اگر CORS مانع شود، مرورگر درخواست را رد می‌کند و جهان با مغز محلی ادامه می‌دهد.</div>
    <Row l="Provider"><input value={c.provider} onChange={(x) => e.setAI({ provider: x.target.value })} className="bg-slate-800 rounded px-2 py-1 w-40" /></Row>
    <Row l="Base URL"><input dir="ltr" value={c.baseUrl} onChange={(x) => e.setAI({ baseUrl: x.target.value })} className="bg-slate-800 rounded px-2 py-1 w-72" /></Row>
    <Row l="Model"><input dir="ltr" value={c.model} onChange={(x) => e.setAI({ model: x.target.value })} className="bg-slate-800 rounded px-2 py-1 w-48" /></Row>
    <Row l="API Key"><input dir="ltr" type="password" autoComplete="off" value={c.apiKey} placeholder="sk-…" onChange={(x) => e.setAI({ apiKey: x.target.value })} className="bg-slate-800 rounded px-2 py-1 w-56" /></Row>
    <Row l="نگه‌داری در sessionStorage (تا بستن تب)"><input type="checkbox" checked={c.persistKey} onChange={(x) => e.setAI({ persistKey: x.target.checked })} /></Row>
    <Row l="فعال‌سازی مغز AI"><input type="checkbox" checked={c.enabled} onChange={(x) => e.setAI({ enabled: x.target.checked })} /></Row>
    <Row l="فراوانی AI">{(['low', 'medium', 'high'] as const).map((l) => <Btn key={l} onClick={() => e.setAIFrequency(l)}>{({ low: 'کم', medium: 'متوسط', high: 'زیاد' } as any)[l]}</Btn>)}</Row>
    <Row l="Rate limit (rpm) / هم‌زمانی"><input type="number" value={c.rpm} onChange={(x) => e.setAI({ rpm: Math.min(30, Math.max(1, +x.target.value)) })} className="w-16 bg-slate-800 rounded px-2 py-1" /><input type="number" value={c.concurrency} onChange={(x) => e.setAI({ concurrency: Math.min(2, Math.max(1, +x.target.value)) })} className="w-12 bg-slate-800 rounded px-2 py-1" /></Row>
    <Row l="سقف کانتکست (کاراکتر) / max tokens"><input type="number" value={c.maxContextChars} onChange={(x) => e.setAI({ maxContextChars: +x.target.value })} className="w-20 bg-slate-800 rounded px-2 py-1" /><input type="number" value={c.maxTokens} onChange={(x) => e.setAI({ maxTokens: +x.target.value })} className="w-20 bg-slate-800 rounded px-2 py-1" /></Row>
    <div className="flex flex-wrap gap-2 py-3"><Btn onClick={() => void run(async () => { const r = await cl().testConnection(); return `✓ اتصال به /models برقرار شد (${r.ms}ms) — ${r.models.length} مدل`; })}>Test Connection</Btn>
      <Btn onClick={() => void run(async () => { if (!c.apiKey) throw new Error('کلید وارد نشده'); const r = await cl().testModel(); return `✓ مدل پاسخ داد «${r.text}» (${r.ms}ms, ${r.tokens} توکن)`; })}>Test Model</Btn><span className="text-xs self-center">{busy ? '…' : msg}</span></div>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm"><div className="rounded bg-white/5 p-2">وضعیت: <b>{!c.enabled ? 'خاموش' : !c.apiKey ? 'بدون کلید' : q.paused ? 'محدودیت نرخ' : 'فعال'}</b></div><div className="rounded bg-white/5 p-2">صف: <b>{q.size}</b> / در جریان {q.inflight}</div><div className="rounded bg-white/5 p-2">موفق/ناموفق: <b>{q.ok}/{q.fail}</b></div><div className="rounded bg-white/5 p-2">توکن: <b>{q.tokens}</b></div>
      <div className="rounded bg-white/5 p-2">اعمال‌شده: <b>{e.ai.stats.applied}</b></div><div className="rounded bg-white/5 p-2">ردشده: <b>{e.ai.stats.rejected}</b></div><div className="rounded bg-white/5 p-2">رد‌شده از بودجه: <b>{e.ai.stats.skipped}</b></div><div className="rounded bg-white/5 p-2">درخواست‌ها: <b>{e.ai.stats.requests}</b></div></div>
    {e.ai.stats.lastDecision && <div className="text-xs mt-2 text-slate-300">آخرین تصمیم AI: {e.ai.stats.lastDecision.name} ← {e.ai.stats.lastDecision.action} — {e.ai.stats.lastDecision.why}</div>}
    {e.ai.stats.lastError && <div className="text-xs mt-1 text-rose-300">آخرین خطا: {e.ai.stats.lastError}</div>}
    <div className="mt-3 text-sm font-bold">تاریخچهٔ درخواست‌ها</div><div className="max-h-40 overflow-auto text-xs space-y-0.5">{q.history.slice(0, 25).map((h) => <div key={h.id + h.status} className={cx('flex justify-between rounded px-2 py-0.5', h.status === 'error' ? 'bg-rose-500/20' : 'bg-white/5')}><span>{h.kind} {h.characterId ?? ''}</span><span>{h.status} {h.ms}ms {h.note ?? ''}</span></div>)}</div>
    <div className="mt-3 text-sm font-bold">Error Log</div><div className="max-h-28 overflow-auto text-xs space-y-0.5">{q.errors.slice(0, 15).map((h, i) => <div key={i} className="rounded bg-rose-500/10 px-2 py-0.5">{h.kind}: {h.note}</div>)}{!q.errors.length && <div className="text-slate-400">خطایی نیست.</div>}</div>
    <div className="mt-2"><Bar v={q.size / 12} small color="bg-sky-400" label="پُری صف" /></div></div>);
}
