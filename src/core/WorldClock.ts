// World Clock — the single source of truth for time. REAL TIME -> SIMULATION TIME.
// 1 real hour == 10 simulated years (mean year = 365.2425 days).
export const DAYS_PER_YEAR = 365.2425;
export const SIMULATION_YEARS_PER_REAL_HOUR = 10;
export const SIMULATION_DAYS_PER_REAL_SECOND = (10 * 365.2425) / 3600;
export const SIMULATION_DAYS_PER_REAL_MINUTE = SIMULATION_DAYS_PER_REAL_SECOND * 60;
export const INITIAL_ABSOLUTE_DAYS = 0.25; // year 1, day 0, 06:00 — early spring

export interface WorldTime {
  absoluteDays: number; year: number; month: number; day: number; hour: number; minute: number; season: string; seasonIndex: number; dayOfYear: number;
}
export interface CharacterAge { birthTime: number; currentAgeDays: number; currentAgeYears: number }

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_FA: Record<string, string> = { spring: 'بهار', summer: 'تابستان', autumn: 'پاییز', winter: 'زمستان' };

export function toWorldTime(abs: number): WorldTime {
  const yIdx = Math.floor(abs / DAYS_PER_YEAR);
  const doy = abs - yIdx * DAYS_PER_YEAR;
  const monthLen = DAYS_PER_YEAR / 12;
  const month = Math.min(11, Math.floor(doy / monthLen));
  const dayF = doy - month * monthLen;
  const day = Math.floor(dayF) + 1;
  const hf = (abs - Math.floor(abs)) * 24;
  const hour = Math.floor(hf);
  const minute = Math.floor((hf - hour) * 60);
  const seasonIndex = Math.min(3, Math.floor(doy / (DAYS_PER_YEAR / 4)));
  return { absoluteDays: abs, year: yIdx + 1, month: month + 1, day, hour, minute, season: SEASONS[seasonIndex], seasonIndex, dayOfYear: doy };
}
export function yearOf(abs: number): number { return Math.floor(abs / DAYS_PER_YEAR) + 1; }
export function ageOf(birthTime: number, now: number): CharacterAge {
  const d = Math.max(0, now - birthTime);
  return { birthTime, currentAgeDays: d, currentAgeYears: d / DAYS_PER_YEAR };
}
export function ageYears(birthTime: number, now: number): number { return Math.max(0, now - birthTime) / DAYS_PER_YEAR; }
export function yearsToDays(y: number): number { return y * DAYS_PER_YEAR; }
export function formatDate(abs: number): string {
  const t = toWorldTime(abs);
  return `سال ${t.year} • ماه ${t.month} • روز ${t.day}`;
}
export function formatClock(abs: number): string {
  const t = toWorldTime(abs);
  return `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
}

export const SPEEDS = [0, 1, 2, 5, 10] as const;

/** Drives world time from a monotonic real clock. Never FPS-dependent, never negative. */
export class WorldClock {
  absoluteDays: number;
  speed = 1;
  private lastRealMs: number | null = null;
  constructor(start = INITIAL_ABSOLUTE_DAYS) { this.absoluteDays = start; }
  /** Converts real elapsed milliseconds to simulated days at the current speed (0 when paused). */
  daysForReal(realMs: number): number {
    if (!(realMs > 0) || this.speed <= 0) return 0;
    return (realMs / 1000) * SIMULATION_DAYS_PER_REAL_SECOND * this.speed;
  }
  /** Uses a monotonic timestamp (performance.now). Returns simulated days elapsed since the last call. */
  tick(monotonicMs: number): number {
    if (this.lastRealMs === null) { this.lastRealMs = monotonicMs; return 0; }
    const d = Math.max(0, monotonicMs - this.lastRealMs);
    this.lastRealMs = monotonicMs;
    return this.daysForReal(d);
  }
  setSpeed(s: number) { this.speed = s; }
  resetReference() { this.lastRealMs = null; }
}

/** Simulated days that elapsed while the browser was closed (wall-clock based, clamped, backwards-safe). */
export function offlineSimDays(lastSavedWallMs: number, nowWallMs: number, capDays: number): number {
  const real = nowWallMs - lastSavedWallMs;
  if (!(real > 0)) return 0; // system clock moved backwards -> no negative time
  return Math.min(capDays, (real / 1000) * SIMULATION_DAYS_PER_REAL_SECOND);
}
