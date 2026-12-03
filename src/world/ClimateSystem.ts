import type { WorldState, Weather } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { toWorldTime, DAYS_PER_YEAR } from '../core/WorldClock';

// Seasonal, persistent (Ornstein-Uhlenbeck) climate. Exact discretisation => valid for any dt (frame step or offline chunk).
export function seasonalTemp(abs: number): number {
  const f = (abs / DAYS_PER_YEAR) % 1;
  return 13 + 12 * Math.sin(2 * Math.PI * (f - 0.1));
}
function ou(x: number, mu: number, tau: number, sd: number, dt: number, r: Rng) {
  const k = Math.exp(-dt / tau);
  return mu + (x - mu) * k + sd * Math.sqrt(1 - k * k) * r.gauss();
}
export function initialWeather(): Weather {
  return { temp: 9, humidity: 0.55, rain: 0, snow: 0, wind: 0.2, cloud: 0.3, storm: 0, fog: 0, drought: 0.1, riverFlow: 0.6, tempAnomaly: 0, rainAnomaly: 0 };
}
export function updateWeather(s: WorldState, r: Rng, dt: number) {
  const w = s.weather; const t = toWorldTime(s.time);
  const f = t.dayOfYear / DAYS_PER_YEAR;
  w.tempAnomaly = ou(w.tempAnomaly, 0, 150, 2.2, dt, r);
  w.rainAnomaly = ou(w.rainAnomaly, 0, 400, 0.18, dt, r);
  const diurnal = 4 * Math.sin(2 * Math.PI * (t.hour + t.minute / 60 - 9) / 24);
  const targetT = seasonalTemp(s.time) + w.tempAnomaly + diurnal;
  w.temp = ou(w.temp, targetT, 0.8, 1.5, Math.min(dt, 1), r);
  const wetSeason = 0.5 + 0.25 * Math.cos(2 * Math.PI * (f - 0.9)) - 0.1 * Math.sin(2 * Math.PI * (f - 0.1));
  const humMu = clamp(wetSeason + w.rainAnomaly - 0.2 * w.drought, 0.1, 0.95);
  w.humidity = clamp(ou(w.humidity, humMu, 2.5, 0.25, dt, r), 0, 1);
  const rainDrive = clamp((w.humidity - 0.55) * 2.6 + (w.cloud - 0.5) * 0.4, 0, 1);
  w.cloud = clamp(ou(w.cloud, 0.25 + w.humidity * 0.7, 1.2, 0.2, dt, r), 0, 1);
  w.rain = clamp(ou(w.rain, rainDrive, 0.5, 0.15, Math.min(dt, 3), r), 0, 1);
  w.wind = clamp(ou(w.wind, 0.25 + 0.2 * w.rain, 1, 0.2, dt, r), 0, 1);
  w.storm = clamp(ou(w.storm, w.rain > 0.6 && w.wind > 0.45 ? 0.7 : 0, 0.4, 0.2, Math.min(dt, 2), r), 0, 1);
  w.snow = w.temp < 1.5 ? w.rain : 0;
  w.fog = clamp(w.humidity > 0.7 && w.wind < 0.2 && w.temp < 12 ? 0.6 : 0, 0, 1);
  const dry = w.rain < 0.05 && w.humidity < 0.45;
  w.drought = clamp(w.drought + (dry ? 0.0035 : -0.006 * (0.3 + w.rain)) * dt, 0, 1);
  const melt = f > 0.0 && f < 0.2 ? 0.25 : 0;
  w.riverFlow = clamp(0.35 + 0.35 * w.humidity + 0.25 * melt + 0.3 * w.rain - 0.55 * w.drought, 0.02, 1);
}
export function locationTemp(s: WorldState, offset: number) { return s.weather.temp + offset; }
