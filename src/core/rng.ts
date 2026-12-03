import type { WorldState } from './types';

/** Deterministic seeded RNG whose state lives inside WorldState (mulberry32). Saved with the world. */
export function nextRand(s: { rng: number }): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export class Rng {
  constructor(public s: { rng: number }) {}
  next() { return nextRand(this.s); }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  chance(p: number) { return this.next() < p; }
  gauss(mean = 0, sd = 1) {
    const u = Math.max(1e-9, this.next()), v = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  weighted<T>(items: T[], w: (t: T) => number): T | undefined {
    let tot = 0; const ws = items.map((i) => { const x = Math.max(0, w(i)); tot += x; return x; });
    if (tot <= 0) return items.length ? items[0] : undefined;
    let r = this.next() * tot;
    for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  }
}
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function rngOf(state: WorldState): Rng { return new Rng(state); }
export function newId(state: WorldState, prefix: string): string { return `${prefix}_${(++state.counters.id).toString(36)}`; }
export function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}
