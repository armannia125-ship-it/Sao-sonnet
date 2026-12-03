import type { Genome, Phenotype, Sex, WorldState, Human } from '../core/types';
import { Rng, clamp } from '../core/rng';

// Diploid genome: for every locus two alleles (a[2i], a[2i+1]) with a numeric effect value and an origin tag
// (index of the founder group the allele descends from: 0-3 = the four founders, 4+ = remote societies).
// Traits are polygenic; personality is NOT encoded here — only biological tendencies.
interface LocusGroup { name: string; n: number; dom?: boolean }
export const LOCI: LocusGroup[] = [
  { name: 'eye', n: 2, dom: true }, { name: 'hair', n: 3 }, { name: 'skin', n: 4 }, { name: 'hairCurl', n: 2 },
  { name: 'face', n: 3 }, { name: 'height', n: 8 }, { name: 'build', n: 3 }, { name: 'cognition', n: 6 },
  { name: 'immunity', n: 5 }, { name: 'fertility', n: 3 }, { name: 'longevity', n: 4 }, { name: 'athletic', n: 4 },
  { name: 'load', n: 8 },
];
const OFFSET: Record<string, number> = {}; let TOTAL = 0;
for (const l of LOCI) { OFFSET[l.name] = TOTAL; TOTAL += l.n; }
export const LOCUS_COUNT = TOTAL;
export interface PopTraits { skin: number; hair: number; eye: number; heightMod: number }
export const DEFAULT_TRAITS: PopTraits = { skin: 0.5, hair: 0.5, eye: 0.5, heightMod: 0 };
const LOAD_FREQ = 0.1;
const MUT_RATE = 0.0008; // realistic tiny per-allele drift; never used to "solve" diversity

export function createFounderGenome(r: Rng, id: string, origin: number, t: PopTraits = DEFAULT_TRAITS): Genome {
  const a: number[] = [], o: number[] = [];
  for (const l of LOCI) {
    for (let k = 0; k < l.n; k++) for (let c = 0; c < 2; c++) {
      let v: number;
      if (l.name === 'load') v = r.chance(LOAD_FREQ) ? 1 : 0;
      else {
        const mean = l.name === 'skin' ? t.skin : l.name === 'hair' ? t.hair : l.name === 'eye' ? t.eye : l.name === 'height' ? 0.5 + t.heightMod : 0.5;
        v = clamp(r.gauss(mean, 0.22));
      }
      a.push(v); o.push(origin);
    }
  }
  return { id, a, o };
}

function locusMean(g: Genome, name: string): number {
  const l = LOCI.find((x) => x.name === name)!; const off = OFFSET[name] * 2; let s = 0;
  if (l.dom) {
    for (let k = 0; k < l.n; k++) { const x = g.a[off + 2 * k], y = g.a[off + 2 * k + 1]; s += 0.65 * Math.max(x, y) + 0.35 * Math.min(x, y); }
    return s / l.n;
  }
  for (let k = 0; k < l.n * 2; k++) s += g.a[off + k];
  return s / (l.n * 2);
}
export function geneticLoad(g: Genome): number {
  const off = OFFSET.load * 2; let n = 0;
  for (let k = 0; k < 8; k++) if (g.a[off + 2 * k] === 1 && g.a[off + 2 * k + 1] === 1) n++;
  return n;
}
export function carrierLoad(g: Genome): number {
  const off = OFFSET.load * 2; let n = 0;
  for (let k = 0; k < 16; k++) if (g.a[off + k] === 1) n++;
  return n;
}
/** Genotype -> phenotype (before environment, which is applied in BiologySystem growth). */
export function phenotypeOf(g: Genome, sex: Sex): Phenotype {
  const h = locusMean(g, 'height');
  return {
    eye: locusMean(g, 'eye'), hair: locusMean(g, 'hair'), skin: locusMean(g, 'skin'), hairCurl: locusMean(g, 'hairCurl'), face: locusMean(g, 'face'),
    heightPot: sex === 'male' ? 160 + 30 * h : 148 + 28 * h, build: locusMean(g, 'build'), cognition: locusMean(g, 'cognition'),
    immunity: locusMean(g, 'immunity'), fertility: locusMean(g, 'fertility'), longevity: locusMean(g, 'longevity'),
    athletic: locusMean(g, 'athletic'), geneticLoad: geneticLoad(g),
  };
}
export function inherit(r: Rng, id: string, mother: Genome, father: Genome): Genome {
  const a: number[] = [], o: number[] = [];
  for (let i = 0; i < LOCUS_COUNT; i++) {
    for (const p of [mother, father]) {
      const idx = 2 * i + (r.chance(0.5) ? 1 : 0);
      let v = p.a[idx];
      if (r.chance(MUT_RATE)) v = LOCI.find((l) => OFFSET[l.name] <= i && i < OFFSET[l.name] + l.n)!.name === 'load' ? (v === 1 ? 0 : 1) : clamp(v + r.gauss(0, 0.04));
      a.push(v); o.push(p.o[idx]);
    }
  }
  return { id, a, o };
}

export interface DiversityReport { heterozygosity: number; allelicRichness: number; founderShare: Record<number, number>; meanInbreeding: number; n: number }
export function diversity(people: Human[], inbreeding: (id: string) => number): DiversityReport {
  const n = people.length;
  if (!n) return { heterozygosity: 0, allelicRichness: 0, founderShare: {}, meanInbreeding: 0, n: 0 };
  let het = 0; const share: Record<number, number> = {}; let tot = 0; let F = 0;
  const distinct: Set<string>[] = Array.from({ length: LOCUS_COUNT }, () => new Set());
  for (const h of people) {
    const g = h.genome;
    for (let i = 0; i < LOCUS_COUNT; i++) {
      const x = g.a[2 * i], y = g.a[2 * i + 1];
      if (x !== y) het++;
      distinct[i].add(`${x.toFixed(2)}:${g.o[2 * i]}`); distinct[i].add(`${y.toFixed(2)}:${g.o[2 * i + 1]}`);
    }
    for (const oo of g.o) { share[oo] = (share[oo] || 0) + 1; tot++; }
    F += inbreeding(h.id);
  }
  for (const k of Object.keys(share)) share[+k] /= tot;
  return { heterozygosity: het / (n * LOCUS_COUNT), allelicRichness: distinct.reduce((s, d) => s + d.size, 0) / LOCUS_COUNT, founderShare: share, meanInbreeding: F / n, n };
}
export function genomeSummary(_s: WorldState, h: Human): string {
  return `ژنوم ${h.genome.id} • بار ژنتیکی نهان: ${carrierLoad(h.genome)} • بار بیان‌شده: ${h.phenotype.geneticLoad}`;
}
