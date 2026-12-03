import type { WorldState } from '../core/types';
import { migrate, validateWorld } from './MigrationManager';

// IndexedDB persistence: two alternating slots (crash-safe: a half-written slot never replaces the last good one), backups, export/import.
const DB = 'genesis-world', VER = 1;
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const d = r.result; for (const n of ['slots', 'backups', 'settings']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((res, rej) => { const t = db.transaction(store, mode); const rq = fn(t.objectStore(store)); t.oncomplete = () => { res(rq.result); db.close(); }; t.onerror = () => { rej(t.error); db.close(); }; t.onabort = () => { rej(t.error); db.close(); }; });
}
interface Slot { seq: number; savedAt: number; wallMs: number; ok: true; world: WorldState }
export async function saveWorld(s: WorldState): Promise<void> {
  s.meta.lastSavedMs = Date.now();
  const slots = await Promise.all(['A', 'B'].map((k) => tx<Slot | undefined>('slots', 'readonly', (st) => st.get(k)).catch(() => undefined)));
  const seq = Math.max(0, ...slots.map((x) => x?.seq ?? 0)) + 1;
  const target = (slots[0]?.seq ?? 0) <= (slots[1]?.seq ?? 0) ? 'A' : 'B'; // overwrite the OLDER slot
  const data = JSON.parse(JSON.stringify(s)) as WorldState;
  await tx('slots', 'readwrite', (st) => st.put({ seq, savedAt: s.time, wallMs: Date.now(), ok: true, world: data } satisfies Slot, target));
}
export async function loadWorld(): Promise<WorldState | null> {
  try {
    const slots = (await Promise.all(['A', 'B'].map((k) => tx<Slot | undefined>('slots', 'readonly', (st) => st.get(k)).catch(() => undefined)))).filter(Boolean) as Slot[];
    slots.sort((a, b) => b.seq - a.seq);
    for (const sl of slots) { try { const w = migrate(sl.world); if (validateWorld(w).ok) return w; } catch { /* try the older slot (crash recovery) */ } }
  } catch { /* no IndexedDB */ }
  return null;
}
export async function backupWorld(s: WorldState): Promise<string> {
  const key = 'backup_' + new Date().toISOString(); await tx('backups', 'readwrite', (st) => st.put(JSON.parse(JSON.stringify(s)), key));
  const keys = (await tx<IDBValidKey[]>('backups', 'readonly', (st) => st.getAllKeys())).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - 5))) await tx('backups', 'readwrite', (st) => st.delete(k));
  return key;
}
export async function listBackups(): Promise<string[]> { try { return (await tx<IDBValidKey[]>('backups', 'readonly', (st) => st.getAllKeys())).map(String).sort().reverse(); } catch { return []; } }
export async function restoreBackup(key: string): Promise<WorldState> { const w = await tx<any>('backups', 'readonly', (st) => st.get(key)); const m = migrate(w); if (!validateWorld(m).ok) throw new Error('پشتیبان معتبر نیست'); return m; }
export async function resetStorage() { await tx('slots', 'readwrite', (st) => st.clear()); }
export async function saveSetting(k: string, v: unknown) { try { await tx('settings', 'readwrite', (st) => st.put(v, k)); } catch { /* ignore */ } }
export async function loadSetting<T>(k: string): Promise<T | undefined> { try { return await tx<T | undefined>('settings', 'readonly', (st) => st.get(k)); } catch { return undefined; } }

export function exportWorld(s: WorldState) {
  const blob = new Blob([JSON.stringify({ app: 'project-genesis', version: s.version, exportedAt: new Date().toISOString(), world: s })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `genesis-${s.name}-year${Math.floor(s.time / 365.2425) + 1}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export async function importWorld(file: File): Promise<WorldState> {
  const txt = await file.text(); const j = JSON.parse(txt); const w = migrate(j.world ?? j);
  const v = validateWorld(w); if (!v.ok) throw new Error(v.error); return w;
}
