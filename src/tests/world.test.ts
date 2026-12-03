import { describe, it, expect } from 'vitest';
import {
  WorldClock, SIMULATION_DAYS_PER_REAL_SECOND, SIMULATION_DAYS_PER_REAL_MINUTE, DAYS_PER_YEAR, offlineSimDays, toWorldTime, ageOf,
} from '../core/WorldClock';
import { schedule, popDue } from '../core/EventScheduler';
import { createWorld } from '../world/WorldManager';
import { stepWorld, fastForward } from '../simulation/SimulationManager';
import { kinship, mateCheck } from '../family/KinshipRules';
import { conceive, PREGNANCY_DAYS, handleCoupleReview } from '../humans/ReproductionSystem';
import { Rng } from '../core/rng';
import { validateAction } from '../ai/ActionValidator';
import { validateAIDecision, parseAIJson } from '../ai/ActionValidator';
import { buildCache } from '../simulation/SimCache';
import { die } from '../humans/DeathSystem';
import { createHuman } from '../humans/Human';
import { inherit } from '../humans/GeneticsSystem';
import { prereqsMet } from '../civilization/KnowledgeTransfer';
import { populationStats } from '../simulation/Metrics';
import { migrate, validateWorld } from '../storage/MigrationManager';
import type { SimContext } from '../core/types';

const ctx: SimContext = { online: false };
const alive = (s: ReturnType<typeof createWorld>) => Object.values(s.humans).filter((h) => h.status === 'alive');

describe('Time system', () => {
  it('1 real hour == 10 simulated years', () => {
    const c = new WorldClock(0); c.speed = 1;
    expect(c.daysForReal(3600 * 1000)).toBeCloseTo(10 * DAYS_PER_YEAR, 6);
    expect(SIMULATION_DAYS_PER_REAL_SECOND).toBeCloseTo(1.01457, 4);
    expect(SIMULATION_DAYS_PER_REAL_SECOND * 30 * 60 / DAYS_PER_YEAR).toBeCloseTo(5, 6); // 30 min = 5 years
  });
  it('is independent of FPS', () => {
    const run = (fps: number) => { const c = new WorldClock(0); let t = 0, d = 0; c.tick(0); for (let i = 0; i < fps * 10; i++) { t += 1000 / fps; d += c.tick(t); } return d; };
    expect(run(60)).toBeCloseTo(run(7), 6);
  });
  it('pause stops time; speed changes do not jump', () => {
    const c = new WorldClock(0); c.tick(0); c.setSpeed(0); expect(c.tick(5000)).toBe(0);
    c.setSpeed(1); const a = c.tick(6000); c.setSpeed(10); const b = c.tick(7000);
    expect(a).toBeCloseTo(SIMULATION_DAYS_PER_REAL_SECOND, 8); expect(b).toBeCloseTo(10 * SIMULATION_DAYS_PER_REAL_SECOND, 8);
  });
  it('offline time is computed, capped and never negative', () => {
    expect(offlineSimDays(0, 3600 * 1000, 1e9)).toBeCloseTo(3652.425, 3);
    expect(offlineSimDays(1000, 500, 1e9)).toBe(0);
    expect(offlineSimDays(0, 1e12, 100)).toBe(100);
  });
  it('age is continuous', () => {
    const a = ageOf(0, DAYS_PER_YEAR * 1.5); expect(a.currentAgeYears).toBeCloseTo(1.5, 6);
    expect(toWorldTime(0.25).hour).toBe(6);
  });
  it('pregnancy is ~9 months ≈ 4.5 real minutes', () => { expect(PREGNANCY_DAYS / SIMULATION_DAYS_PER_REAL_MINUTE).toBeGreaterThan(4.3); expect(PREGNANCY_DAYS / SIMULATION_DAYS_PER_REAL_MINUTE).toBeLessThan(4.7); });
  it('event order is deterministic (time, priority, id)', () => {
    const s = createWorld(5); s.events = [];
    schedule(s, 10, 'b', {}, 5); schedule(s, 10, 'a', {}, 1); schedule(s, 5, 'c', {}, 9); schedule(s, 10, 'd', {}, 5);
    const order: string[] = []; let e; while ((e = popDue(s, 100))) order.push(e.type);
    expect(order).toEqual(['c', 'a', 'b', 'd']);
  });
});

describe('Founders', () => {
  const s = createWorld(42);
  it('exactly four adults, two men and two women, unrelated, healthy, with distinct identities', () => {
    const hs = Object.values(s.humans);
    expect(hs.length).toBe(4);
    expect(hs.filter((h) => h.sex === 'male').length).toBe(2); expect(hs.filter((h) => h.sex === 'female').length).toBe(2);
    expect(hs.map((h) => Math.round((s.time - h.birthTime) / DAYS_PER_YEAR))).toEqual([24, 22, 23, 21]);
    for (const a of hs) { expect(a.body.health).toBeGreaterThan(80); expect(a.partnerIds.length).toBe(0); for (const b of hs) if (a !== b) expect(kinship(s, a.id, b.id)).toBe(0); }
    expect(new Set(hs.map((h) => h.genome.id)).size).toBe(4);
    expect(new Set(hs.map((h) => JSON.stringify(h.knowledge))).size).toBe(4);
  });
  it('no remote society is part of the starting population', () => { expect(Object.values(s.remote).every((r) => !r.discovered)).toBe(true); expect(alive(s).length).toBe(4); });
});

describe('Reproduction & genetics', () => {
  it('pregnancy -> birth at due time with parents recorded and inherited alleles', () => {
    const s = createWorld(7); const r = new Rng(s);
    const F = Object.values(s.humans).find((h) => h.sex === 'female')!, M = Object.values(s.humans).find((h) => h.sex === 'male')!;
    F.partnerIds.push(M.id); M.partnerIds.push(F.id);
    conceive(s, r, ctx, F, M, s.time);
    const due = F.body.pregnancy!.due;
    expect(due - s.time).toBeGreaterThan(250); expect(due - s.time).toBeLessThan(295);
    // keep the parents alive and fed for the test
    let guard = 0; while (s.time < due + 1 && guard++ < 2000) { for (const h of alive(s)) { h.body.nutrition = 90; h.body.hydration = 90; h.body.health = 95; } stepWorld(s, ctx, 2); }
    const child = Object.values(s.humans).find((h) => h.motherId === F.id);
    expect(child).toBeTruthy();
    expect(child!.fatherId).toBe(M.id); expect(Math.abs(child!.birthTime - due)).toBeLessThan(1e-6);
    expect(s.chronicle.some((c) => c.kind === 'first_birth' || c.kind === 'stillbirth')).toBe(true);
    if (child!.status === 'alive') for (let i = 0; i < child!.genome.a.length; i++) expect([F.genome.a[2 * Math.floor(i / 2)], F.genome.a[2 * Math.floor(i / 2) + 1], M.genome.a[2 * Math.floor(i / 2)], M.genome.a[2 * Math.floor(i / 2) + 1]]).toContain(child!.genome.a[i]);
  });
  it('close kin are blocked; unrelated founders are allowed; inbreeding is computed', () => {
    const s = createWorld(9); const r = new Rng(s); const [A, B, C, D] = Object.values(s.humans);
    const m = A.sex === 'male' ? A : B, f = C.sex === 'female' ? C : D;
    const mk = (mo: any, fa: any) => { const h = createHuman(s, r, { sex: r.chance(0.5) ? 'male' : 'female', genome: inherit(r, 'x', mo.genome, fa.genome), ageYears: 0, generation: 1, origin: 0, mother: mo, father: fa, languageId: 'lang_0', settlementId: 's0', locationId: 'loc_camp' }); s.humans[h.id] = h; mo.childrenIds.push(h.id); fa.childrenIds.push(h.id); return h; };
    const k1 = mk(f, m), k2 = mk(f, m);
    expect(kinship(s, k1.id, k2.id)).toBeCloseTo(0.25, 6);
    expect(mateCheck(s, k1, k2).ok).toBe(false);
    expect(mateCheck(s, A, C).ok || mateCheck(s, A, D).ok).toBe(true);
    expect(mateCheck(s, k1, m).ok).toBe(false);
  });
  it('minors and non-consenting adults never conceive', () => {
    const s = createWorld(11); const r = new Rng(s);
    const F = Object.values(s.humans).find((h) => h.sex === 'female')!, M = Object.values(s.humans).find((h) => h.sex === 'male')!;
    F.partnerIds.push(M.id); M.partnerIds.push(F.id);
    F.birthTime = s.time - 15 * DAYS_PER_YEAR; // minor
    for (let i = 0; i < 300; i++) handleCoupleReview(s, r, ctx, F.id, M.id, s.time);
    expect(F.body.pregnancy).toBeUndefined();
    F.birthTime = s.time - 25 * DAYS_PER_YEAR; F.childPlan = 'none'; M.childPlan = 'wants'; F.lastAI = M.lastAI = s.time; // AI-set plan is respected
    for (let i = 0; i < 300; i++) handleCoupleReview(s, r, ctx, F.id, M.id, s.time);
    expect(F.body.pregnancy).toBeUndefined();
  });
});

describe('Rules & AI safety', () => {
  it('invalid actions are rejected by the world engine', () => {
    const s = createWorld(3); const h = Object.values(s.humans)[0]; const cache = buildCache(s);
    expect(validateAction(s, h, { type: 'build', target: 'nope' }, cache).ok).toBe(false);
    expect(validateAction(s, h, { type: 'forage', target: 'loc_cave' }, cache).ok).toBe(false); // unknown place
    expect(validateAction(s, h, { type: 'farm', target: 'x' }, cache).ok).toBe(false);
    expect(validateAction(s, h, { type: 'forage', target: 'loc_meadow' }, cache).ok).toBe(true);
    expect(validateAction(s, h, { type: 'fly' as any }, cache).ok).toBe(false);
  });
  it('buildings need materials and knowledge', async () => {
    const s = createWorld(3); const { startProject } = await import('../civilization/ConstructionSystem'); const r = new Rng(s);
    const orlan = Object.values(s.humans).find((h) => h.name === 'اورلان')!;
    const b = startProject(s, r, ctx, 's0', 'shelter', orlan); const cache = buildCache(s);
    expect(validateAction(s, orlan, { type: 'build', target: b.id }, cache).reason).toBe('lacks_materials');
    s.settlements.s0.stock.wood = 30;
    expect(validateAction(s, orlan, { type: 'build', target: b.id }, buildCache(s)).ok).toBe(true);
    const taren = Object.values(s.humans).find((h) => h.name === 'تارن')!;
    const h2 = startProject(s, r, ctx, 's0', 'house', orlan);
    expect(validateAction(s, taren, { type: 'build', target: h2.id }, buildCache(s)).ok).toBe(false);
  });
  it('AI output is schema-validated: unknown actions, wrong ids and direct state edits are rejected', () => {
    const ok = { characterId: 'h1', currentSituation: 'x', reasoningSummary: 'y', proposedGoals: ['find_food', 'Bad Goal!'], proposedAction: { type: 'forage', target: 'loc_meadow' }, emotionalState: { fear: 2, stress: 0.4, age: 99 }, memoryCandidates: [{ summary: 'a', importance: 5 }], health: 100 };
    const v = validateAIDecision(ok, 'h1', ['forage', 'rest']); expect(v.ok).toBe(true);
    if (v.ok) { expect(v.value.proposedGoals).toEqual(['find_food']); expect(v.value.emotionalState.fear).toBe(1); expect((v.value.emotionalState as any).age).toBeUndefined(); expect(v.value.memoryCandidates[0].importance).toBeLessThanOrEqual(0.8); expect((v.value as any).health).toBeUndefined(); }
    expect(validateAIDecision({ ...ok, proposedAction: { type: 'kill_everyone' } }, 'h1', ['forage']).ok).toBe(false);
    expect(validateAIDecision(ok, 'h2', ['forage']).ok).toBe(false);
    expect(() => parseAIJson('no json here')).toThrow();
  });
  it('the world keeps running with no AI available (fallback brain)', () => {
    const s = createWorld(21); const t0 = s.time; for (let i = 0; i < 400; i++) stepWorld(s, ctx, 0.5);
    expect(s.time).toBeGreaterThan(t0 + 190); expect(alive(s).length).toBeGreaterThan(0);
  });
});

describe('Knowledge & life cycle', () => {
  it('research requires prerequisite knowledge held by the individual', () => {
    const s = createWorld(4); const sevha = Object.values(s.humans).find((h) => h.name === 'سِوها')!;
    expect(prereqsMet(sevha, 'pottery', 0.4)).toBe(true); expect(prereqsMet(sevha, 'masonry', 0.4)).toBe(false);
  });
  it('knowledge is lost when its last carrier dies', () => {
    const s = createWorld(4); const sevha = Object.values(s.humans).find((h) => h.name === 'سِوها')!;
    expect(s.tech.discovered.fire_making).toBeTruthy();
    die(s, ctx, sevha, 'حادثه یا ضعف جسمی');
    expect(s.tech.discovered.fire_making).toBeUndefined(); expect(s.tech.forgotten.fire_making).toBeTruthy();
    expect(s.chronicle.some((c) => c.kind === 'knowledge_lost')).toBe(true);
    expect(s.humans[sevha.id].status).toBe('dead'); expect(s.humans[sevha.id].name).toBe('سِوها'); // identity preserved forever
  });
});

describe('Multi-decade simulation (offline fast-forward)', () => {
  it('is deterministic for the same seed and keeps invariants', () => {
    const a = createWorld(1234), b = createWorld(1234);
    fastForward(a, ctx, 30 * DAYS_PER_YEAR); fastForward(b, ctx, 30 * DAYS_PER_YEAR);
    expect(JSON.stringify(a.stats)).toEqual(JSON.stringify(b.stats));
    expect(alive(a).length).toBe(alive(b).length);
    const stillborn = Object.values(a.humans).filter((h) => h.deathCause === 'مرده‌زایی').length;
    expect(Object.keys(a.humans).length).toBe(4 + a.stats.births + a.stats.immigrants + stillborn);
    for (const h of Object.values(a.humans)) { expect(Number.isFinite(h.body.health)).toBe(true); expect(h.body.nutrition).toBeGreaterThanOrEqual(0); expect(h.body.nutrition).toBeLessThanOrEqual(100); }
    for (const l of Object.values(a.locations)) for (const v of Object.values(l.flora)) expect(Number.isFinite(v) && v >= 0).toBe(true);
  });
  it('population changes only through births/deaths/immigration; resources are produced and consumed', () => {
    const s = createWorld(77); const before = alive(s).length; fastForward(s, ctx, 25 * DAYS_PER_YEAR);
    const st = populationStats(s);
    const stillborn = Object.values(s.humans).filter((h) => h.deathCause === 'مرده‌زایی').length;
    expect(st.alive).toBe(before + s.stats.births + stillborn + s.stats.immigrants - s.stats.deaths);
    expect(s.chronicle.length).toBeGreaterThan(10);
    expect(Object.values(s.locations).some((l) => (l.fauna.deer || 0) > 0)).toBe(true);
  });
  it('save format migrates and validates', () => { const s = createWorld(1); expect(validateWorld(s).ok).toBe(true); expect(validateWorld({}).ok).toBe(false); expect(migrate(JSON.parse(JSON.stringify(s))).version).toBe(1); });
});

describe('Diagnostics', () => {
  it('prints a 80-year summary', () => {
    const s = createWorld(2025); const marks: string[] = [];
    for (let y = 0; y < 80; y += 10) {
      fastForward(s, ctx, 10 * DAYS_PER_YEAR);
      const st = populationStats(s); const stock = s.settlements.s0.stock;
      marks.push(`y${y + 10}: alive=${st.alive} births=${st.births} deaths=${st.deaths} gen=${st.generations - 1} food=${stock.food.toFixed(0)} wood=${stock.wood.toFixed(0)} tools=${stock.tools.toFixed(1)} bld=${Object.values(s.buildings).filter((b) => b.builtAt !== null).length} techs=${Object.keys(s.tech.discovered).length} causes=${JSON.stringify(s.stats.deathCauses)}`);
    }
    console.log(marks.join('\n')); console.log(s.chronicle.filter((c) => c.significance >= 0.8).slice(0, 40).map((c) => `${((c.time / DAYS_PER_YEAR) | 0) + 1}: ${c.title}`).join(' | '));
    expect(true).toBe(true);
  });
});
