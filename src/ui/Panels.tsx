import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { engine } from '../core/GameEngine';
import { DAYS_PER_YEAR, yearOf } from '../core/WorldClock';
import { populationStats, diversityNow } from '../simulation/Metrics';
import { ecosystemSummary } from '../world/Ecosystem';
import { filterChronicle } from '../history/WorldChronicle';
import { descendantTree, generationStats, type TreeNode } from '../family/FamilySystem';
import { techSummary } from '../civilization/TechnologySystem';
import { BUILDINGS, SECTOR_FA } from '../core/data';
import { CONCEPT_FA } from '../civilization/LanguageSystem';
import { stageOf } from '../humans/BiologySystem';
import { STAGE_FA } from '../core/data';
import { relationLabel } from '../family/KinshipRules';

export const useEngine = () => { useSyncExternalStore(engine.subscribe, engine.getVersion); return engine; };
export const cx = (...a: (string | false | undefined | null)[]) => a.filter(Boolean).join(' ');
export const glass = 'bg-slate-950/70 backdrop-blur-md border border-white/10 shadow-2xl text-slate-100';

export function Bar({ v, color = 'bg-emerald-400', label, small }: { v: number; color?: string; label?: string; small?: boolean }) {
  return (<div className="flex items-center gap-2 text-[11px]">{label && <span className="w-20 shrink-0 text-slate-300">{label}</span>}
    <div className={cx('flex-1 rounded-full bg-white/10 overflow-hidden', small ? 'h-1.5' : 'h-2')}><div className={cx('h-full rounded-full transition-all', color)} style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%` }} /></div></div>);
}
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (<div className="absolute inset-0 z-40 flex items-center justify-center p-3 bg-black/40" onClick={onClose}>
    <div className={cx(glass, 'rounded-2xl max-h-[88vh] w-full flex flex-col', wide ? 'max-w-5xl' : 'max-w-3xl')} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10"><h2 className="font-bold text-lg">{title}</h2><button onClick={onClose} className="rounded-lg px-3 py-1 bg-white/10 hover:bg-white/20">✕</button></div>
      <div className="overflow-auto p-4 flex-1">{children}</div></div></div>);
}
export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="flex flex-wrap gap-1 mb-3">{tabs.map(([k, l]) => <button key={k} onClick={() => onChange(k)} className={cx('px-3 py-1 rounded-lg text-sm', value === k ? 'bg-amber-400 text-slate-900 font-bold' : 'bg-white/10 hover:bg-white/20')}>{l}</button>)}</div>;
}
const Stat = ({ l, v }: { l: string; v: ReactNode }) => <div className="rounded-xl bg-white/5 p-3"><div className="text-[11px] text-slate-400">{l}</div><div className="text-xl font-bold">{v}</div></div>;
const nm = (id?: string | null) => (id && engine.state.humans[id] ? `${engine.state.humans[id].name}` : '—');
export const yr = (t: number) => yearOf(t);

// ================= population =================
export function PopulationPanel() {
  const e = useEngine(); const s = e.state; const p = populationStats(s); const dv = diversityNow(s); const eco = ecosystemSummary(s); const gens = generationStats(s);
  const mp = s.culture.counters.matePressure ?? 0;
  const ancestry = Object.entries(dv.founderShare).sort((a, b) => +a[0] - +b[0]);
  const lab = (k: number) => (k < 4 ? ['تارن', 'اورلان', 'ایلیرا', 'سِوها'][k] : `جامعه‌ی ${['کمیرا', 'اوزون', 'تلاریس'][k - 4] ?? k}`);
  return (<div className="space-y-4">
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2"><Stat l="جمعیت زنده" v={p.alive} /><Stat l="کل انسان‌های ثبت‌شده" v={p.total} /><Stat l="تولد" v={p.births} /><Stat l="مرگ" v={p.deaths} />
      <Stat l="کودکان (<12)" v={p.children} /><Stat l="نوجوانان" v={p.teens} /><Stat l="بزرگسالان" v={p.adults} /><Stat l="سالمندان (۶۵+)" v={p.elders} />
      <Stat l="میانگین سن" v={p.meanAge.toFixed(1)} /><Stat l="رشد/سال" v={p.growthPerYear.toFixed(2)} /><Stat l="نسل‌ها" v={p.generations} /><Stat l="خانواده‌ها" v={p.families} /></div>
    <div className="rounded-xl bg-white/5 p-3"><div className="font-bold mb-2">تنوع ژنتیکی و هم‌خونی</div>
      <Bar label="هتروزیگوسیتی" v={dv.heterozygosity * 2} color="bg-sky-400" /><Bar label="هم‌خونی میانگین" v={dv.meanInbreeding * 4} color="bg-rose-400" /><Bar label="فشار نبود شریک" v={mp / 100} color="bg-amber-400" />
      <div className="text-xs text-slate-400 mt-2">تنوع آللی: {dv.allelicRichness.toFixed(2)} • مهاجران وارد‌شده: {s.stats.immigrants} • مانع ازدواج: خویشاوندی ≥ {s.settings.kinBlock}</div>
      <div className="mt-2 space-y-1">{ancestry.map(([k, v]) => <Bar key={k} label={lab(+k)} v={v} color="bg-violet-400" small />)}</div></div>
    <div className="rounded-xl bg-white/5 p-3"><div className="font-bold mb-2">نسل‌ها</div><div className="space-y-1">{Object.entries(gens).map(([g, v]) => <div key={g} className="flex items-center gap-2 text-sm"><span className="w-16">نسل {g}</span><Bar v={v.total ? v.alive / v.total : 0} small /><span className="w-20 text-xs text-slate-300">{v.alive}/{v.total} زنده</span></div>)}</div></div>
    <div className="grid md:grid-cols-2 gap-3"><div className="rounded-xl bg-white/5 p-3"><div className="font-bold mb-2">علل مرگ</div>{Object.entries(s.stats.deathCauses).sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k} className="flex justify-between text-sm"><span>{k}</span><b>{v}</b></div>)}{!Object.keys(s.stats.deathCauses).length && <div className="text-sm text-slate-400">هنوز مرگی ثبت نشده.</div>}</div>
      <div className="rounded-xl bg-white/5 p-3"><div className="font-bold mb-2">اکوسیستم (منطقهٔ آغازین)</div><div className="text-sm grid grid-cols-2 gap-1"><span>خوراک گیاهی</span><b>{eco.plants.toFixed(0)}</b><span>چوب</span><b>{eco.wood.toFixed(0)}</b><span>گوزن</span><b>{eco.deer.toFixed(0)}</b><span>خرگوش</span><b>{eco.hare.toFixed(0)}</b><span>گرگ</span><b>{eco.wolf.toFixed(1)}</b><span>ماهی</span><b>{eco.fish.toFixed(0)}</b><span>حاصل‌خیزی خاک</span><b>{(eco.soil * 100).toFixed(0)}٪</b></div></div></div></div>);
}

// ================= civilization =================
export function CivilizationPanel() {
  const e = useEngine(); const s = e.state; const [tab, setTab] = useState('settle'); const st = Object.values(s.settlements).filter((x) => !x.dead);
  const techs = techSummary(s);
  return (<div><Tabs value={tab} onChange={setTab} tabs={[['settle', 'سکونتگاه'], ['tech', 'فناوری و دانش'], ['culture', 'فرهنگ و زبان'], ['world', 'جهان و همسایگان']]} />
    {tab === 'settle' && st.map((x) => { const pop = Object.values(s.humans).filter((h) => h.status === 'alive' && h.settlementId === x.id).length; const bs = Object.values(s.buildings).filter((b) => b.settlementId === x.id); return (
      <div key={x.id} className="mb-4 rounded-xl bg-white/5 p-3 space-y-2"><div className="flex justify-between"><b className="text-lg">{x.name}</b><span className="text-sm text-slate-300">جمعیت {pop} • تأسیس سال {yr(x.founded)}</span></div>
        <div className="grid grid-cols-3 md:grid-cols-5 gap-2 text-sm">{Object.entries(x.stock).map(([k, v]) => <div key={k} className="rounded-lg bg-black/20 p-2"><div className="text-[11px] text-slate-400">{({ food: 'غذا', wood: 'چوب', stone: 'سنگ', tools: 'ابزار', seeds: 'بذر', ore: 'سنگ معدن', metal: 'فلز', cloth: 'پارچه', herbs: 'گیاه دارویی', records: 'اسناد' } as any)[k]}</div><b>{v.toFixed(1)}</b></div>)}</div>
        <div className="text-sm">حکمرانی: <b>{({ none: 'بدون ساختار', informal_leader: 'رهبر غیررسمی', council: 'شورا', chiefdom: 'ریاست' } as any)[x.governance.form]}</b>{x.governance.leaderId && <> • رهبر: <b>{nm(x.governance.leaderId)}</b> (مشروعیت {(x.governance.legitimacy * 100).toFixed(0)}٪)</>}</div>
        {x.governance.laws.length > 0 && <ul className="text-sm list-disc pr-5 text-amber-200">{x.governance.laws.map((l) => <li key={l.id}>{l.text}</li>)}</ul>}
        <div className="text-sm text-slate-300">قیمت‌های نسبی: غذا {x.prices.food?.toFixed(2)} • چوب {x.prices.wood?.toFixed(2)} • سنگ {x.prices.stone?.toFixed(2)}</div>
        <div className="grid md:grid-cols-2 gap-1">{bs.map((b) => <div key={b.id} className="text-xs flex items-center gap-2 rounded bg-black/20 p-2"><span className="w-24">{BUILDINGS[b.type].name}</span>{b.builtAt === null ? <Bar v={b.progress} color="bg-amber-400" small /> : <Bar v={b.condition} color={b.condition > 0.4 ? 'bg-emerald-400' : 'bg-rose-400'} small />}<span className="w-24 text-slate-400">{b.builtAt === null ? (b.blocked ? 'منتظر مواد' : 'در حال ساخت') : b.farm ? ({ fallow: 'آیش', growing: 'در حال رشد', ready: 'آمادهٔ برداشت' } as any)[b.farm.state] : 'آماده'}</span></div>)}{!bs.length && <div className="text-sm text-slate-400">هنوز ساختمانی نیست؛ ساخت به دانش و مواد نیاز دارد.</div>}</div></div>); })}
    {tab === 'tech' && <div className="grid md:grid-cols-2 gap-2">{techs.map((t) => <div key={t.def.id} className={cx('rounded-xl p-3 text-sm', t.discovered ? 'bg-emerald-500/15' : t.forgotten ? 'bg-rose-500/15' : 'bg-white/5')}><div className="flex justify-between"><b>{t.def.name}</b><span className="text-xs text-slate-400">{t.def.domain}</span></div><div className="text-xs text-slate-300">{t.def.desc}</div>
      {t.discovered ? <div className="text-xs mt-1">کشف در سال {yr(t.discovered.time)} • {nm(t.discovered.by)} • دارندگان زنده: <b>{t.carriers}</b></div> : t.forgotten ? <div className="text-xs mt-1 text-rose-300">فراموش‌شده در سال {yr(t.forgotten)}</div> : <div className="mt-1"><Bar v={t.progress} color="bg-amber-400" small /><div className="text-[11px] text-slate-400">نیازمند: {t.def.prereq.map((p) => techs.find((q) => q.def.id === p)?.def.name).join('، ') || '—'}</div></div>}</div>)}</div>}
    {tab === 'culture' && <div className="space-y-3"><div className="rounded-xl bg-white/5 p-3"><b>ارزش‌های جمعی</b>{Object.entries(s.culture.values).map(([k, v]) => <Bar key={k} label={({ collectivism: 'جمع‌گرایی', tradition: 'سنت', curiosity: 'کنجکاوی', fairness: 'انصاف', ambition: 'جاه‌طلبی', spirituality: 'معنویت' } as any)[k]} v={v} small color="bg-fuchsia-400" />)}</div>
      <div className="rounded-xl bg-white/5 p-3"><b>سنت‌ها</b>{s.culture.traditions.map((t) => <div key={t.id} className="text-sm">• {t.name} <span className="text-slate-400">(از سال {yr(t.since)})</span></div>)}{!s.culture.traditions.length && <div className="text-sm text-slate-400">هنوز سنتی شکل نگرفته؛ سنت‌ها از تکرار رویدادها پدید می‌آیند.</div>}</div>
      <div className="rounded-xl bg-white/5 p-3"><b>آثار هنری</b>{s.culture.arts.map((a) => <div key={a.id} className="text-sm">• {a.name} — {nm(a.by)} (سال {yr(a.since)})</div>)}{!s.culture.arts.length && <div className="text-sm text-slate-400">هنوز اثری نیست.</div>}</div>
      <div className="rounded-xl bg-white/5 p-3"><b>زبان‌ها و لهجه‌ها</b>{Object.values(s.languages).filter((l) => l.speakers > 0 || !l.id.startsWith('lang_r')).map((l) => <div key={l.id} className="text-sm mt-2"><span className="font-bold">{l.name}</span> <span className="text-slate-400">({l.speakers} گویشور{l.parentId ? ' • لهجهٔ منشعب' : ''})</span><div className="text-xs text-slate-300 ltr" dir="ltr">{['water', 'fire', 'food', 'mother', 'friend', 'home'].map((c) => `${CONCEPT_FA[c]}: ${l.lexicon[c]}`).join(' • ')}</div></div>)}</div></div>}
    {tab === 'world' && <div className="space-y-3"><div className="rounded-xl bg-white/5 p-3"><b>شعاع اکتشاف (روز راه) در هر جهت</b><div className="grid grid-cols-4 gap-2 mt-2 text-sm">{s.exploration.map((r, i) => <div key={i} className="rounded bg-black/20 p-2">{SECTOR_FA[i]}: <b>{r.toFixed(0)}</b></div>)}</div></div>
      <div className="rounded-xl bg-white/5 p-3"><b>جاهای شناخته‌شده</b><div className="grid md:grid-cols-2 gap-1 mt-2 text-sm">{Object.values(s.locations).map((l) => <div key={l.id} className="flex justify-between rounded bg-black/20 p-2"><span>{l.discovered ? l.name : '؟؟؟ ناشناخته'}</span><span className="text-slate-400">{l.discovered ? l.kind : `${l.distanceDays} روز راه`}</span></div>)}</div></div>
      <div className="rounded-xl bg-white/5 p-3"><b>جوامع دیگر</b>{Object.values(s.remote).map((r) => <div key={r.id} className="text-sm mt-2 rounded bg-black/20 p-2">{r.discovered ? <><b>{r.name}</b> ({SECTOR_FA[r.sector]}) • جمعیت ≈ {r.population} • فناوری‌ها {r.techs.length} • رابطه {(r.relation * 100).toFixed(0)}٪ • مهاجران: {r.migrantsSent}</> : <span className="text-slate-400">جامعه‌ای ناشناخته… (در جهان وجود دارد اما هنوز کشف نشده)</span>}</div>)}</div></div>}
  </div>);
}

// ================= chronicle =================
export function ChroniclePanel() {
  const e = useEngine(); const s = e.state; const [cat, setCat] = useState(''); const [sig, setSig] = useState(0.3); const [q, setQ] = useState(''); const [gen, setGen] = useState(''); const [fam, setFam] = useState(''); const [year, setYear] = useState('');
  const cats = useMemo(() => Array.from(new Set(s.chronicle.map((c) => c.category))), [s.chronicle.length]);
  const list = filterChronicle(s, { category: cat || undefined, minSig: sig, q: q || undefined, generation: gen === '' ? undefined : +gen, familyId: fam || undefined, year: year === '' ? undefined : +year }).slice(-300).reverse();
  return (<div><div className="flex flex-wrap gap-2 mb-3 text-sm">
    <select value={cat} onChange={(x) => setCat(x.target.value)} className="bg-slate-800 rounded px-2 py-1"><option value="">همهٔ انواع</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
    <select value={fam} onChange={(x) => setFam(x.target.value)} className="bg-slate-800 rounded px-2 py-1"><option value="">همهٔ خانواده‌ها</option>{Object.values(s.families).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
    <input value={gen} onChange={(x) => setGen(x.target.value)} placeholder="نسل" className="bg-slate-800 rounded px-2 py-1 w-16" /><input value={year} onChange={(x) => setYear(x.target.value)} placeholder="سال" className="bg-slate-800 rounded px-2 py-1 w-20" />
    <input value={q} onChange={(x) => setQ(x.target.value)} placeholder="جست‌وجو…" className="bg-slate-800 rounded px-2 py-1 flex-1 min-w-24" />
    <label className="flex items-center gap-1">اهمیت ≥ {sig.toFixed(2)}<input type="range" min={0} max={1} step={0.05} value={sig} onChange={(x) => setSig(+x.target.value)} /></label></div>
    <div className="text-xs text-slate-400 mb-2">{list.length} رویداد • تاریخ‌نامه دائمی است؛ رویدادهای کم‌اهمیت قدیمی فقط در آمار سالانه ثبت می‌مانند.</div>
    <div className="space-y-2">{list.map((c) => <div key={c.id} className={cx('rounded-xl p-3 border', c.significance >= 0.9 ? 'bg-amber-400/10 border-amber-400/40' : 'bg-white/5 border-white/5')}>
      <div className="flex justify-between text-xs text-slate-400"><span>سال {yr(c.time)} • روز {Math.floor((c.time % DAYS_PER_YEAR))} • {c.category}</span><span>{'★'.repeat(Math.ceil(c.significance * 5))}</span></div>
      <div className="font-bold">{c.title}</div><div className="text-sm text-slate-200">{c.text}</div><div className="text-xs text-slate-400 mt-1">علت: {c.cause}{c.consequence ? ` • نتیجه: ${c.consequence}` : ''}</div>
      <div className="flex flex-wrap gap-1 mt-1">{c.actors.slice(0, 5).map((a) => <button key={a} onClick={() => e.select(a)} className="text-[11px] rounded bg-white/10 px-2 py-0.5 hover:bg-white/20">{nm(a)}</button>)}</div></div>)}</div></div>);
}

// ================= genealogy =================
interface Pos { id: string; spouse?: string; x: number; y: number }
function layout(n: TreeNode, depth = 0, cursor = { x: 0 }, out: Pos[] = [], edges: [number, number, number, number][] = []): { x: number; out: Pos[]; edges: [number, number, number, number][] } {
  const W = 170, H = 120; const kids = n.children.map((c) => layout(c, depth + 1, cursor, out, edges));
  let x: number; if (!kids.length) { x = cursor.x; cursor.x += W; } else x = (kids[0].x + kids[kids.length - 1].x) / 2;
  out.push({ id: n.id, spouse: n.spouse, x, y: depth * H }); for (const k of kids) edges.push([x + 40, depth * H + 50, k.x + 40, (depth + 1) * H]);
  return { x, out, edges };
}
export function GenealogyPanel() {
  const e = useEngine(); const s = e.state; const roots = Object.values(s.humans).filter((h) => !h.motherId && !h.fatherId && h.partnerIds.length + h.exPartnerIds.length + h.childrenIds.length > 0);
  const [rootId, setRoot] = useState(e.selectedId && s.humans[e.selectedId] ? s.humans[e.selectedId].id : roots[0]?.id ?? Object.keys(s.humans)[0]);
  const [view, setView] = useState({ x: 20, y: 20, k: 0.9 }); const drag = useRef<{ x: number; y: number } | null>(null);
  const tree = descendantTree(s, rootId); const { out, edges } = layout(tree);
  const age = (id: string) => { const h = s.humans[id]; return (((h.deathTime ?? s.time) - h.birthTime) / DAYS_PER_YEAR).toFixed(0); };
  const Node = ({ id, x, y, w = 80 }: { id: string; x: number; y: number; w?: number }) => { const h = s.humans[id]; if (!h) return null; const sel = e.selectedId === id; return (
    <g transform={`translate(${x},${y})`} onClick={(ev) => { ev.stopPropagation(); e.select(id); }} className="cursor-pointer"><rect width={w} height={52} rx={8} fill={h.sex === 'male' ? '#1e3a5f' : '#5f1e45'} stroke={sel ? '#fbbf24' : h.status === 'dead' ? '#64748b' : '#94a3b8'} strokeWidth={sel ? 3 : 1} opacity={h.status === 'dead' ? 0.6 : 1} />
      <text x={w / 2} y={20} textAnchor="middle" fill="#fff" fontSize={12} fontWeight={700}>{h.name}</text><text x={w / 2} y={36} textAnchor="middle" fill="#cbd5e1" fontSize={10}>{h.status === 'dead' ? `† ${age(id)}` : `${age(id)} سال`} • نسل {h.generation}</text><text x={w / 2} y={48} textAnchor="middle" fill="#94a3b8" fontSize={9}>{h.occupation ?? ''}</text></g>); };
  return (<div><div className="flex flex-wrap gap-2 mb-2 text-sm items-center"><span>ریشه:</span><select value={rootId} onChange={(x) => setRoot(x.target.value)} className="bg-slate-800 rounded px-2 py-1">{roots.map((h) => <option key={h.id} value={h.id}>{h.name} {h.surname} ({h.status === 'dead' ? '†' : 'زنده'})</option>)}</select>
    {e.selectedId && <button className="bg-white/10 rounded px-2 py-1" onClick={() => setRoot(e.selectedId!)}>درخت نوادگان فرد انتخابی</button>}<button className="bg-white/10 rounded px-2 py-1" onClick={() => setView({ x: 20, y: 20, k: 0.9 })}>بازنشانی نما</button><span className="text-xs text-slate-400">چرخ ماوس = زوم • کشیدن = حرکت • کلیک روی فرد = انتخاب</span></div>
    <svg className="w-full h-[56vh] rounded-xl bg-black/30 touch-none" onWheel={(ev) => setView((v) => ({ ...v, k: Math.max(0.25, Math.min(2.5, v.k * (ev.deltaY < 0 ? 1.1 : 0.9))) }))}
      onPointerDown={(ev) => { drag.current = { x: ev.clientX, y: ev.clientY }; (ev.target as Element).setPointerCapture?.(ev.pointerId); }} onPointerMove={(ev) => { if (drag.current) { const dx = ev.clientX - drag.current.x, dy = ev.clientY - drag.current.y; drag.current = { x: ev.clientX, y: ev.clientY }; setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })); } }} onPointerUp={() => { drag.current = null; }}>
      <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>{edges.map((ed, i) => <path key={i} d={`M${ed[0]},${ed[1] + 4} C${ed[0]},${(ed[1] + ed[3]) / 2} ${ed[2]},${(ed[1] + ed[3]) / 2} ${ed[2]},${ed[3]}`} stroke="#64748b" fill="none" />)}
        {out.map((p) => <g key={p.id}><Node id={p.id} x={p.x} y={p.y} />{p.spouse && <><line x1={p.x + 80} x2={p.x + 92} y1={p.y + 26} y2={p.y + 26} stroke="#f472b6" strokeWidth={2} /><Node id={p.spouse} x={p.x + 92} y={p.y} /></>}</g>)}</g></svg>
    {e.selectedId && s.humans[e.selectedId] && <div className="text-xs text-slate-300 mt-2">نسبت‌ها با {s.humans[e.selectedId].name}: {Object.values(s.humans).filter((h) => h.id !== e.selectedId).slice(0, 14).map((h) => `${h.name}=${relationLabel(s, e.selectedId!, h.id)}`).join(' • ')}</div>}</div>);
}
export { stageOf, STAGE_FA };
