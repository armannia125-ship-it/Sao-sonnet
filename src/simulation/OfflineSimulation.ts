import type { OfflineReport, WorldState } from '../core/types';
import Worker from './simulation.worker?worker&inline';
import { fastForward } from './SimulationManager';

/** Fast-forwards the world by `days`. Uses a Web Worker when available; falls back to chunked main-thread execution. */
export function runOffline(state: WorldState, days: number, onProgress?: (f: number) => void): Promise<{ state: WorldState; report: OfflineReport }> {
  if (days < 20) { const report = fastForward(state, { online: false }, days); return Promise.resolve({ state, report }); }
  return new Promise((resolve) => {
    try {
      const w = new Worker();
      w.onmessage = (e: MessageEvent) => { if (e.data.type === 'progress') onProgress?.(e.data.f); else { w.terminate(); resolve({ state: e.data.state, report: e.data.report }); } };
      w.onerror = () => { w.terminate(); const report = fastForward(state, { online: false }, days); resolve({ state, report }); };
      w.postMessage({ state, days });
    } catch { const report = fastForward(state, { online: false }, days); resolve({ state, report }); }
  });
}
