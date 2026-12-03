// Continuous terrain model shared by simulation (location layout) and rendering (3D mesh). Pure functions only.
function hash2(ix: number, iz: number): number {
  let h = ix * 374761393 + iz * 668265263; h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const sm = (t: number) => t * t * (3 - 2 * t);
export function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  const u = sm(fx), v = sm(fz);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, z: number, oct = 4): number {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2; a *= 0.5; }
  return s;
}
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const WORLD_SIZE = 640;
export const RIVER: [number, number][] = [[-80, -310], [-50, -220], [-10, -130], [30, -55], [30, 8], [14, 80], [42, 160], [70, 240], [80, 320]];
export const LAKE = { x: -170, z: 120, r: 48 };
export const SEA_X = 232;
export const CAMP = { x: -5, z: 10 };

export function distToRiver(x: number, z: number): { d: number; t: number; px: number; pz: number } {
  let best = 1e9, bt = 0, bx = 0, bz = 0;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [x1, z1] = RIVER[i], [x2, z2] = RIVER[i + 1];
    const dx = x2 - x1, dz = z2 - z1; const l2 = dx * dx + dz * dz;
    let t = ((x - x1) * dx + (z - z1) * dz) / l2; t = Math.max(0, Math.min(1, t));
    const px = x1 + dx * t, pz = z1 + dz * t; const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; bt = (i + t) / (RIVER.length - 1); bx = px; bz = pz; }
  }
  return { d: best, t: bt, px: bx, pz: bz };
}
export function heightAt(x: number, z: number): number {
  const n = fbm(x * 0.006 + 10, z * 0.006 + 10, 5);
  let h = (n - 0.45) * 26 + 4;
  const dc = Math.hypot(x - CAMP.x, z - CAMP.z);
  h += smoothstep(230, 340, dc) * 26 * (0.6 + n);
  h += 85 * Math.exp(-((x + 40) ** 2 + (z + 270) ** 2) / (2 * 75 * 75));
  h += 38 * Math.exp(-((x + 250) ** 2 + (z + 20) ** 2) / (2 * 70 * 70));
  h += 22 * Math.exp(-((x - 100) ** 2 + (z + 80) ** 2) / (2 * 45 * 45));
  h -= smoothstep(SEA_X - 30, SEA_X + 40, x) * 24;
  h -= 30 * Math.exp(-((x - LAKE.x) ** 2 + (z - LAKE.z) ** 2) / (2 * (LAKE.r * 0.7) ** 2));
  const flat = 1 - smoothstep(30, 110, dc);
  h = h * (1 - flat) + (3.2 + (n - 0.5) * 2) * flat;
  const rv = distToRiver(x, z);
  h -= (1 - smoothstep(2, 11, rv.d)) * 4.2;
  return h;
}
export const WATER_LEVEL = 0.0;
export function slopeAt(x: number, z: number): number {
  const e = 2; return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
export function biomeColorAt(x: number, z: number, h: number, slope: number): [number, number, number] {
  const n = fbm(x * 0.03, z * 0.03, 3);
  if (h < 0.6) return [0.74 + n * 0.05, 0.68 + n * 0.05, 0.5]; // sand / shore
  if (slope > 0.9 || h > 38) return [0.42 + n * 0.1, 0.4 + n * 0.08, 0.38];
  if (h > 55) return [0.88, 0.9, 0.93];
  const dd = Math.hypot(x + 240, z - 230);
  if (dd < 100) return [0.76, 0.66 + n * 0.08, 0.42];
  return [0.26 + n * 0.12, 0.45 + n * 0.16, 0.2 + n * 0.05];
}
