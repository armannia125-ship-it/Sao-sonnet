import { useEffect, useRef, useState } from 'react';
import { engine } from '../core/GameEngine';
import { useEngine, Modal, Bar, Tabs, glass, cx, PopulationPanel, CivilizationPanel, ChroniclePanel, GenealogyPanel } from './Panels';
import { SettingsPanel } from './SettingsPanel';
import { toWorldTime, SEASON_FA, DAYS_PER_YEAR, formatClock } from '../core/WorldClock';
import { ACTIVITY_FA, NEED_FA, STAGE_FA, TECH_BY_ID } from '../core/data';
import { stageOf } from '../humans/BiologySystem';
import { relationLabel, kinship } from '../family/KinshipRules';
import { retrieve } from '../memory/MemoryManager';
import { populationStats } from '../simulation/Metrics';
import type { Human } from '../core/types';
import type { CamMode } from '../rendering/SceneManager';

const weatherText = (w: any) => (w.storm > 0.5 ? '⛈ طوفان' : w.snow > 0.2 ? '❄ برف' : w.rain > 0.3 ? '🌧 باران' : w.fog > 0.3 ? '🌫 مه' : w.cloud > 0.7 ? '☁ ابری' : w.drought > 0.5 ? '🏜 خشکسالی' : '☀ صاف');
const SEASON_ICON: Record<string, string> = { spring: '🌱', summer: '☀️', autumn: '🍂', winter: '❄️' };

function HUD() {
  const e = useEngine(); const s = e.state; const t = toWorldTime(s.time); const p = populationStats(s);
  return (<div className="absolute top-2 inset-x-2 z-20 flex flex-wrap justify-center gap-2 pointer-events-none">
    <div className={cx(glass, 'rounded-2xl px-4 py-2 pointer-events-auto flex flex-wrap items-center gap-x-5 gap-y-1')}>
      <div><div className="text-[10px] text-slate-400">تاریخ جهان</div><div className="font-bold">سال {t.year} • ماه {t.month} • روز {t.day}</div></div>
      <div><div className="text-[10px] text-slate-400">ساعت</div><div className="font-mono font-bold text-lg">{formatClock(s.time)}</div></div>
      <div><div className="text-[10px] text-slate-400">فصل / هوا</div><div className="font-bold">{SEASON_ICON[t.season]} {SEASON_FA[t.season]} • {weatherText(s.weather)} {s.weather.temp.toFixed(0)}°</div></div>
      <div><div className="text-[10px] text-slate-400">جمعیت زنده / کل</div><div className="font-bold">{p.alive} / {p.total}</div></div>
      <div><div className="text-[10px] text-slate-400">نسل</div><div className="font-bold">{p.generations}</div></div>
      <div><div className="text-[10px] text-slate-400">تولد • مرگ</div><div className="font-bold">{p.births} • {p.deaths}</div></div></div>
    <div className={cx(glass, 'rounded-2xl px-2 py-2 pointer-events-auto flex items-center gap-1')}>
      {[0, 1, 2, 5, 10].map((n) => <button key={n} onClick={() => e.setSpeed(n)} className={cx('w-10 h-9 rounded-lg font-bold text-sm', e.clock.speed === n ? 'bg-amber-400 text-slate-900' : 'bg-white/10 hover:bg-white/20')}>{n === 0 ? '⏸' : n + 'x'}</button>)}
      <div className="text-[10px] text-slate-400 px-2 hidden md:block">{e.clock.speed === 0 ? 'متوقف' : `${(e.daysPerRealSecond * 3600 / DAYS_PER_YEAR).toFixed(0)} سال/ساعت`}</div></div></div>);
}
function Roster() {
  const e = useEngine(); const s = e.state; const [dead, setDead] = useState(false); const [open, setOpen] = useState(true);
  const list = Object.values(s.humans).filter((h) => (h.status === 'alive') !== dead).sort((a, b) => a.generation - b.generation || a.birthTime - b.birthTime).slice(dead ? -40 : 0, dead ? undefined : 120);
  return (<div className={cx(glass, 'absolute left-2 top-24 bottom-20 z-20 rounded-2xl w-56 flex flex-col', !open && 'w-24 bottom-auto')}>
    <div className="flex items-center justify-between px-3 py-2 border-b border-white/10"><b className="text-sm">{dead ? 'درگذشتگان' : 'ساکنان'}</b><div className="flex gap-1"><button className="text-xs bg-white/10 rounded px-2" onClick={() => setDead(!dead)}>{dead ? 'زنده‌ها' : '†'}</button><button className="text-xs bg-white/10 rounded px-2" onClick={() => setOpen(!open)}>{open ? '–' : '+'}</button></div></div>
    {open && <div className="overflow-auto flex-1 p-1 space-y-1">{list.map((h) => { const age = (((h.deathTime ?? s.time) - h.birthTime) / DAYS_PER_YEAR); return (
      <button key={h.id} onClick={() => { e.select(h.id); e.scene?.setMode(e.mode === 'free' ? 'character' : e.mode, h.id); if (e.mode === 'free') e.mode = 'character'; }} className={cx('w-full text-right rounded-lg px-2 py-1.5 hover:bg-white/10', e.selectedId === h.id && 'bg-amber-400/20 ring-1 ring-amber-400')}>
        <div className="flex justify-between text-sm"><span className={h.sex === 'male' ? 'text-sky-300' : 'text-pink-300'}>{h.name}</span><span className="text-xs text-slate-400">{age.toFixed(0)}</span></div>
        <div className="text-[10px] text-slate-400 flex justify-between"><span>{h.status === 'dead' ? `† ${h.deathCause}` : (h.away ? 'در سفر' : ACTIVITY_FA[h.activity])}</span><span>نسل {h.generation}</span></div>
        {h.status === 'alive' && <Bar v={h.body.health / 100} small color={h.body.health > 60 ? 'bg-emerald-400' : 'bg-rose-400'} />}</button>); })}</div>}</div>);
}
function Chip({ h, label }: { h?: Human; label: string }) { if (!h) return null; const e = engine; return <button onClick={() => e.select(h.id)} className="text-xs rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1"><span className="text-slate-400">{label}:</span> {h.name}{h.status === 'dead' ? ' †' : ''}</button>; }

function CharacterPanel({ onGenealogy }: { onGenealogy: () => void }) {
  const e = useEngine(); const s = e.state; const h = e.selectedId ? s.humans[e.selectedId] : null; const [tab, setTab] = useState('state');
  if (!h) return null; const age = (((h.deathTime ?? s.time) - h.birthTime) / DAYS_PER_YEAR); const stage = stageOf(age); const g = (id: string | null) => (id ? s.humans[id] : undefined);
  const kids = h.childrenIds.map(g).filter(Boolean) as Human[]; const sib = Object.values(s.humans).filter((o) => o.id !== h.id && ((h.motherId && o.motherId === h.motherId) || (h.fatherId && o.fatherId === h.fatherId)));
  const mems = retrieve(h, s.time, { k: 8 }); const rels = Object.entries(h.relationships).sort((a, b) => b[1].familiarity - a[1].familiarity).slice(0, 10); const hair = h.body.pregnancy;
  return (<div className={cx(glass, 'absolute right-2 top-24 bottom-20 z-20 rounded-2xl w-[22rem] max-w-[92vw] flex flex-col')}>
    <div className="px-3 py-2 border-b border-white/10 flex items-start justify-between"><div><div className="font-bold text-lg">{h.name} {h.surname}</div><div className="text-xs text-slate-300">{h.sex === 'male' ? 'مرد' : 'زن'} • {age.toFixed(1)} سال • {STAGE_FA[stage]} • نسل {h.generation} • {h.status === 'alive' ? 'زنده' : `درگذشته (${h.deathCause})`}</div></div><button onClick={() => e.select(null)} className="bg-white/10 rounded px-2">✕</button></div>
    <div className="px-3 pt-2"><Tabs value={tab} onChange={setTab} tabs={[['state', 'وضعیت'], ['family', 'خانواده'], ['rel', 'روابط'], ['mind', 'ذهن'], ['skills', 'دانش']]} /></div>
    <div className="overflow-auto px-3 pb-3 flex-1 space-y-2 text-sm">
      {tab === 'state' && <>
        <div className="rounded-lg bg-white/5 p-2">{h.status === 'alive' ? <>فعالیت: <b>{h.away ? 'سفر اکتشافی' : ACTIVITY_FA[h.activity]}</b>{h.occupation && <> • شغل: <b>{h.occupation}</b></>}<div className="text-xs text-slate-400">{h.decisions[h.decisions.length - 1]?.why} <span className={h.decisions[h.decisions.length - 1]?.source === 'ai' ? 'text-sky-300' : ''}>[{h.decisions[h.decisions.length - 1]?.source === 'ai' ? 'AI' : 'مغز محلی'}]</span></div>{h.lastWords && <div className="text-xs mt-1 italic text-amber-200">«{h.lastWords}»</div>}</> : <>درگذشته در سال {Math.floor((h.deathTime ?? 0) / DAYS_PER_YEAR) + 1} — {h.deathCause}</>}</div>
        {h.status === 'alive' && <div className="space-y-1"><Bar label="سلامت" v={h.body.health / 100} color="bg-emerald-400" /><Bar label="تغذیه" v={h.body.nutrition / 100} color="bg-lime-400" /><Bar label="آب بدن" v={h.body.hydration / 100} color="bg-sky-400" /><Bar label="انرژی" v={h.body.energy / 100} color="bg-yellow-400" /><Bar label="خواب" v={h.body.sleep / 100} color="bg-indigo-400" /></div>}
        {h.body.conditions.length > 0 && <div className="rounded-lg bg-rose-500/15 p-2 text-xs">بیماری/جراحت: {h.body.conditions.map((c) => `${({ fever: 'تب', infection: 'عفونت', gut_illness: 'گوارشی', cold_illness: 'سرمازدگی', injury: 'جراحت', exhaustion: 'فرسودگی' } as any)[c.kind]} (${(c.severity * 100).toFixed(0)}٪${c.treated ? '، تحت درمان' : ''})`).join('، ')}</div>}
        {hair && <div className="rounded-lg bg-pink-500/15 p-2 text-xs">باردار از {s.humans[hair.fatherId]?.name} — ماه {Math.min(9, Math.floor((s.time - hair.start) / 30.4) + 1)} از ۹ • سه‌ماههٔ {Math.min(3, hair.trimester)}</div>}
        <div className="grid grid-cols-2 gap-1 text-xs"><div className="bg-white/5 rounded p-1.5">قد: {h.body.height.toFixed(0)}cm</div><div className="bg-white/5 rounded p-1.5">وزن: {h.body.weight.toFixed(0)}kg</div><div className="bg-white/5 rounded p-1.5">قد بالقوه (ژن): {h.phenotype.heightPot.toFixed(0)}</div><div className="bg-white/5 rounded p-1.5">رشد (محیط): {(h.body.growth * 100).toFixed(0)}٪</div><div className="bg-white/5 rounded p-1.5">بارور بودن: {(h.body.fertility * 100).toFixed(0)}٪</div><div className="bg-white/5 rounded p-1.5">بار ژنتیکی: {h.phenotype.geneticLoad}</div></div>
        <div className="text-xs text-slate-300">هم‌خونی: {((h.motherId && h.fatherId ? kinship(s, h.motherId, h.fatherId) : 0) * 100).toFixed(1)}٪ • منشأ ژنتیکی: {h.origin < 4 ? 'بنیان‌گذار' : 'جامعهٔ دیگر'}</div>
        <div className="space-y-1"><div className="text-xs font-bold">نیازها</div>{Object.entries(h.needs).map(([k, v]) => <Bar key={k} label={NEED_FA[k]} v={v} small color={v < 0.35 ? 'bg-rose-400' : 'bg-teal-400'} />)}</div>
        <div className="space-y-1"><div className="text-xs font-bold">عواطف</div>{Object.entries(h.emotions).map(([k, v]) => <Bar key={k} label={({ joy: 'شادی', sadness: 'غم', fear: 'ترس', anger: 'خشم', anxiety: 'اضطراب', interest: 'علاقه', trust: 'اعتماد', belonging: 'تعلق', loneliness: 'تنهایی', jealousy: 'حسادت', contentment: 'رضایت' } as any)[k]} v={v} small color="bg-fuchsia-400" />)}</div></>}
      {tab === 'family' && <><div className="flex flex-wrap gap-1"><Chip h={g(h.motherId)} label="مادر" /><Chip h={g(h.fatherId)} label="پدر" />{h.partnerIds.map((p) => <Chip key={p} h={g(p)} label="شریک" />)}{h.exPartnerIds.map((p) => <Chip key={p} h={g(p)} label="شریک پیشین" />)}</div>
        <div className="text-xs font-bold">فرزندان ({kids.length})</div><div className="flex flex-wrap gap-1">{kids.map((k) => <Chip key={k.id} h={k} label={((s.time - k.birthTime) / DAYS_PER_YEAR).toFixed(0) + 'ساله'} />)}</div>
        <div className="text-xs font-bold">خواهر/برادر</div><div className="flex flex-wrap gap-1">{sib.map((k) => <Chip key={k.id} h={k} label={relationLabel(s, h.id, k.id)} />)}</div>
        {h.guardianId && <div className="text-xs">سرپرست: <Chip h={g(h.guardianId)} label="سرپرست" /></div>}
        <div className="text-xs text-slate-400">خانواده: {h.familyId ? s.families[h.familyId]?.name : '—'} • نیاکان به‌خاطر‌سپرده‌شده به‌صورت داستان منتقل می‌شوند، نه خاطرهٔ شخصی.</div>
        <div className="flex gap-2"><button className="rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1" onClick={onGenealogy}>🌳 شجره‌نامه</button><button className="rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1" onClick={() => e.setMode('family')}>👪 نمای خانواده</button></div></>}
      {tab === 'rel' && <>{rels.map(([id, r]) => { const o = s.humans[id]; if (!o) return null; return (<button key={id} onClick={() => e.select(id)} className="w-full text-right rounded-lg bg-white/5 hover:bg-white/10 p-2"><div className="flex justify-between"><b>{o.name}{o.status === 'dead' ? ' †' : ''}</b><span className="text-xs text-slate-300">{({ stranger: 'غریبه', acquaintance: 'آشنا', friend: 'دوست', close_friend: 'دوست نزدیک', partner: 'شریک', rival: 'رقیب', family: 'خانواده' } as any)[r.status]}</span></div><Bar label="اعتماد" v={r.trust} small /><Bar label="محبت" v={r.affection} small color="bg-pink-400" /><Bar label="تعارض" v={r.conflict} small color="bg-rose-500" />{r.romance > 0.1 && <Bar label="عاطفی" v={r.romance} small color="bg-fuchsia-400" />}</button>); })}{!rels.length && <div className="text-slate-400">هنوز با کسی آشنا نشده.</div>}</>}
      {tab === 'mind' && <><div className="space-y-1"><div className="text-xs font-bold">شخصیت (Big Five)</div>{Object.entries(h.personality).map(([k, v]) => <Bar key={k} label={k.slice(0, 5)} v={v} small color="bg-violet-400" />)}</div>
        <div className="text-xs"><b>اهداف:</b> {h.goals.map((x) => x.kind + (x.source === 'ai' ? ' (AI)' : '')).join('، ') || '—'}</div>
        <div className="text-xs font-bold">تصمیم‌های اخیر</div>{[...h.decisions].reverse().slice(0, 6).map((d, i) => <div key={i} className="text-xs bg-white/5 rounded p-1.5">{ACTIVITY_FA[d.action] ?? d.action} <span className={d.source === 'ai' ? 'text-sky-300' : 'text-slate-400'}>[{d.source === 'ai' ? 'AI' : 'محلی'}]</span><div className="text-slate-400">{d.why}</div></div>)}
        <div className="text-xs font-bold">خاطرات مهم</div>{mems.map((m) => <div key={m.id} className="text-xs bg-white/5 rounded p-1.5">{m.summary}<div className="text-[10px] text-slate-400">{m.kind} • منبع: {({ experienced: 'تجربه', told: 'شنیده', rumor: 'شایعه', inferred: 'حدس', story: 'داستان', reflection: 'تأمل' } as any)[m.source]} • اطمینان {(m.confidence * 100).toFixed(0)}٪ • سال {Math.floor(m.t / DAYS_PER_YEAR) + 1}</div></div>)}
        <div className="text-xs font-bold">باور دربارهٔ مکان‌ها (نه حقیقت جهان)</div>{Object.entries(h.beliefs).map(([id, b]) => <div key={id} className="text-[11px] bg-white/5 rounded p-1">{s.locations[id]?.name}: غذا~{(b.food * 100).toFixed(0)} خطر~{(b.danger * 100).toFixed(0)} • {b.source} • اطمینان {(b.confidence * 100).toFixed(0)}٪</div>)}
        {e.aiCfg.enabled && h.status === 'alive' && <button className="rounded-lg bg-sky-500/30 hover:bg-sky-500/50 px-3 py-1 text-xs" onClick={() => e.ai.requestRoutine(h)}>🧠 درخواست تصمیم از AI</button>}</>}
      {tab === 'skills' && <><div className="text-xs font-bold">مهارت‌ها</div>{Object.entries(h.skills).sort((a, b) => b[1] - a[1]).map(([k, v]) => <Bar key={k} label={k} v={v} small color="bg-orange-400" />)}<div className="text-xs font-bold mt-2">دانش (فقط آنچه آموخته)</div>{Object.entries(h.knowledge).sort((a, b) => b[1] - a[1]).map(([k, v]) => <Bar key={k} label={TECH_BY_ID[k]?.name ?? k} v={v} small color="bg-cyan-400" />)}{!Object.keys(h.knowledge).length && <div className="text-slate-400 text-xs">هنوز چیزی نیاموخته.</div>}</>}
    </div></div>);
}
function Ticker() { const e = useEngine(); return (<div className="absolute left-64 bottom-20 z-20 space-y-1 pointer-events-none max-w-sm">{e.toasts.slice(-4).map((t) => <div key={t.id} className={cx(glass, 'rounded-lg px-3 py-1.5 text-sm', t.sig >= 0.95 && 'border-amber-400/60')}>📜 {t.text}</div>)}</div>); }

export default function Game() {
  const e = useEngine(); const canvas = useRef<HTMLCanvasElement>(null); const labels = useRef<HTMLDivElement>(null); const wrap = useRef<HTMLDivElement>(null); const [modal, setModal] = useState<string | null>(null);
  useEffect(() => { void engine.init(); }, []);
  useEffect(() => {
    if (!e.ready || !canvas.current || !labels.current) return; engine.attach(canvas.current, labels.current);
    const ro = new ResizeObserver(() => { const r = wrap.current!.getBoundingClientRect(); engine.scene?.resize(r.width, r.height); }); ro.observe(wrap.current!); const r = wrap.current!.getBoundingClientRect(); engine.scene?.resize(r.width, r.height);
    const start = () => { void engine.audio.start(); window.removeEventListener('pointerdown', start); }; window.addEventListener('pointerdown', start);
    return () => { ro.disconnect(); engine.detach(); window.removeEventListener('pointerdown', start); };
  }, [e.ready]);
  const modes: [CamMode, string, string][] = [['free', '🌍', 'نمای جهان'], ['character', '🧍', 'نمای شخصیت'], ['family', '👪', 'نمای خانواده'], ['settlement', '🏘', 'نمای سکونتگاه'], ['top', '🛰', 'از بالا'], ['region', '🗺', 'منطقه']];
  const tools: [string, string, string][] = [['pop', '📊', 'جمعیت'], ['civ', '🏛', 'تمدن'], ['chron', '📜', 'تاریخ‌نامه'], ['gen', '🌳', 'شجره‌نامه'], ['set', '⚙', 'تنظیمات']];
  return (<div ref={wrap} dir="rtl" className="relative w-screen h-screen overflow-hidden bg-slate-950 select-none" style={{ fontFamily: "Vazirmatn, Tahoma, 'Segoe UI', sans-serif" }}>
    <canvas ref={canvas} className="absolute inset-0 w-full h-full block touch-none" /><div ref={labels} className="absolute inset-0 pointer-events-none overflow-hidden" />
    {e.ready && <><HUD /><Roster /><CharacterPanel onGenealogy={() => setModal('gen')} /><Ticker />
      <div className="absolute bottom-3 inset-x-2 z-20 flex flex-wrap justify-center gap-2 pointer-events-none">
        <div className={cx(glass, 'rounded-2xl p-1.5 flex gap-1 pointer-events-auto')}>{modes.map(([m, i, l]) => <button key={m} title={l} onClick={() => e.setMode(m)} className={cx('px-3 py-2 rounded-xl text-sm', e.mode === m ? 'bg-amber-400 text-slate-900 font-bold' : 'bg-white/10 hover:bg-white/20')}>{i}<span className="hidden md:inline"> {l}</span></button>)}</div>
        <div className={cx(glass, 'rounded-2xl p-1.5 flex gap-1 pointer-events-auto')}>{tools.map(([k, i, l]) => <button key={k} onClick={() => setModal(k)} className="px-3 py-2 rounded-xl text-sm bg-white/10 hover:bg-white/20">{i}<span className="hidden md:inline"> {l}</span></button>)}</div></div>
      <div className="absolute bottom-1 left-2 z-10 text-[10px] text-slate-400 pointer-events-none">{e.saveStatus} • WASD/کشیدن/چرخ = حرکت دوربین • کلیک روی انسان = انتخاب • شب‌وروز نمایشی؛ ساعت HUD دقیق است • FPS {e.scene?.fps ?? '-'}</div></>}
    {modal === 'pop' && <Modal title="📊 جمعیت و ژنتیک" onClose={() => setModal(null)}><PopulationPanel /></Modal>}
    {modal === 'civ' && <Modal title="🏛 تمدن" onClose={() => setModal(null)} wide><CivilizationPanel /></Modal>}
    {modal === 'chron' && <Modal title="📜 تاریخ‌نامهٔ جهان (دائمی)" onClose={() => setModal(null)} wide><ChroniclePanel /></Modal>}
    {modal === 'gen' && <Modal title="🌳 شجره‌نامهٔ تعاملی" onClose={() => setModal(null)} wide><GenealogyPanel /></Modal>}
    {modal === 'set' && <Modal title="⚙ تنظیمات" onClose={() => setModal(null)}><SettingsPanel /></Modal>}
    {(e.busy || !e.ready) && <div className="absolute inset-0 z-50 bg-slate-950/90 flex flex-col items-center justify-center gap-4 text-center p-6"><div className="text-3xl font-bold">🌍 پروژهٔ جنسیس</div><div className="text-slate-300 max-w-md">{e.busy ? e.busyText : 'بارگذاری جهان…'}</div>{e.busy && <div className="w-72"><Bar v={e.busyProgress} color="bg-amber-400" /></div>}<div className="text-xs text-slate-500">رویدادمحور • بدون اجرای فریم‌های ازدست‌رفته</div></div>}
    {e.offlineReport && !e.busy && <div className={cx(glass, 'absolute top-24 left-1/2 -translate-x-1/2 z-30 rounded-2xl p-4 max-w-md')}><b>جهان در غیاب شما زندگی کرد</b><div className="text-sm mt-1 text-slate-200">{((e.offlineReport.toTime - e.offlineReport.fromTime) / DAYS_PER_YEAR).toFixed(2)} سال گذشت • {e.offlineReport.births} تولد • {e.offlineReport.deaths} مرگ • {e.offlineReport.events} رویداد زمان‌بندی‌شده</div><div className="text-[11px] text-slate-400 mt-1">{e.offlineReport.note}</div><button className="mt-2 rounded-lg bg-amber-400 text-slate-900 px-3 py-1 text-sm" onClick={() => { e.offlineReport = null; e.notify(); }}>باشه</button></div>}
    {e.extinct && <div className={cx(glass, 'absolute top-1/3 left-1/2 -translate-x-1/2 z-30 rounded-2xl p-5 max-w-md text-center')}><div className="text-xl font-bold mb-2">☠ جمعیت منقرض شد</div><div className="text-sm text-slate-300">تاریخ جهان در تاریخ‌نامه برای همیشه می‌ماند. می‌توانید جهان تازه‌ای بسازید یا پشتیبان را بازیابی کنید.</div><div className="flex gap-2 justify-center mt-3"><button className="rounded-lg bg-white/10 px-3 py-1" onClick={() => setModal('chron')}>📜 تاریخ</button><button className="rounded-lg bg-amber-400 text-slate-900 px-3 py-1" onClick={() => void e.newWorld()}>🌱 جهان تازه</button></div></div>}
  </div>);
}
