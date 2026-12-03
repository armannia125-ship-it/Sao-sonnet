import type { ScheduledEvent, WorldState } from './types';

// Discrete-event scheduler: a binary min-heap stored inside WorldState (serialisable).
// Order is total & deterministic: (time, priority, id).
const less = (a: ScheduledEvent, b: ScheduledEvent) =>
  a.time !== b.time ? a.time < b.time : a.priority !== b.priority ? a.priority < b.priority : a.id < b.id;

export function schedule(s: WorldState, time: number, type: string, data: Record<string, any> = {}, priority = 5): number {
  const ev: ScheduledEvent = { id: ++s.nextEventId, time, priority, type, data };
  const h = s.events;
  h.push(ev);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (less(h[i], h[p])) { [h[i], h[p]] = [h[p], h[i]]; i = p; } else break;
  }
  return ev.id;
}
export function peekTime(s: WorldState): number { return s.events.length ? s.events[0].time : Infinity; }
export function popDue(s: WorldState, until: number): ScheduledEvent | null {
  const h = s.events;
  if (!h.length || h[0].time > until) return null;
  const top = h[0];
  const last = h.pop()!;
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1; let m = i;
      if (l < h.length && less(h[l], h[m])) m = l;
      if (r < h.length && less(h[r], h[m])) m = r;
      if (m === i) break;
      [h[i], h[m]] = [h[m], h[i]]; i = m;
    }
  }
  return top;
}
export function cancelWhere(s: WorldState, pred: (e: ScheduledEvent) => boolean) {
  const keep = s.events.filter((e) => !pred(e));
  if (keep.length === s.events.length) return;
  s.events = [];
  for (const e of keep) {
    s.events.push(e);
    let i = s.events.length - 1; const h = s.events;
    while (i > 0) { const p = (i - 1) >> 1; if (less(h[i], h[p])) { [h[i], h[p]] = [h[p], h[i]]; i = p; } else break; }
  }
}
