/// <reference lib="webworker" />
import { fastForward } from './SimulationManager';
import type { WorldState } from '../core/types';
// Heavy catch-up (offline gap / long tab suspension) runs off the main thread so the UI never freezes.
self.onmessage = (e: MessageEvent<{ state: WorldState; days: number }>) => {
  const { state, days } = e.data;
  const report = fastForward(state, { online: false }, days, (f) => (self as any).postMessage({ type: 'progress', f }));
  (self as any).postMessage({ type: 'done', state, report });
};
