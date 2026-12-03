type Handler = (payload?: any) => void;
export class EventBus {
  private h = new Map<string, Set<Handler>>();
  on(type: string, fn: Handler) { if (!this.h.has(type)) this.h.set(type, new Set()); this.h.get(type)!.add(fn); return () => this.h.get(type)!.delete(fn); }
  emit(type: string, payload?: any) { this.h.get(type)?.forEach((f) => { try { f(payload); } catch { /* listener errors never break the sim */ } }); this.h.get('*')?.forEach((f) => f({ type, payload })); }
}
