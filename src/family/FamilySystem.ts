import type { Family, Human, WorldState } from '../core/types';
import { newId } from '../core/rng';

export function createFamily(s: WorldState, name: string, founders: Human[]): Family {
  const f: Family = { id: newId(s, 'fam'), name, memberIds: founders.map((x) => x.id), founderIds: founders.map((x) => x.id), createdAt: s.time, generation: Math.max(...founders.map((x) => x.generation)) };
  s.families[f.id] = f;
  for (const h of founders) h.familyId = f.id;
  return f;
}
export function addToFamily(s: WorldState, famId: string | undefined, h: Human) {
  if (!famId || !s.families[famId]) return;
  const f = s.families[famId];
  if (!f.memberIds.includes(h.id)) f.memberIds.push(h.id);
  h.familyId = famId;
}
export function descendants(s: WorldState, id: string, maxDepth = 12): Human[] {
  const out: Human[] = []; let frontier = [id]; const seen = new Set([id]);
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const nx: string[] = [];
    for (const x of frontier) for (const c of s.humans[x]?.childrenIds ?? []) if (!seen.has(c) && s.humans[c]) { seen.add(c); out.push(s.humans[c]); nx.push(c); }
    frontier = nx;
  }
  return out;
}
export function ancestorsOf(s: WorldState, id: string, maxDepth = 12): Human[] {
  const out: Human[] = []; let frontier = [id]; const seen = new Set([id]);
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const nx: string[] = [];
    for (const x of frontier) { const h = s.humans[x]; if (!h) continue; for (const p of [h.motherId, h.fatherId]) if (p && !seen.has(p) && s.humans[p]) { seen.add(p); out.push(s.humans[p]); nx.push(p); } }
    frontier = nx;
  }
  return out;
}
export interface TreeNode { id: string; spouse?: string; children: TreeNode[] }
/** Descendant tree from `rootId` (couples collapsed into one node) for the genealogy viewer. */
export function descendantTree(s: WorldState, rootId: string, depth = 8, seen = new Set<string>()): TreeNode {
  const h = s.humans[rootId]; seen.add(rootId);
  const node: TreeNode = { id: rootId, children: [] };
  if (!h || depth <= 0) return node;
  const spouse = [...h.partnerIds, ...h.exPartnerIds][0];
  if (spouse) { node.spouse = spouse; seen.add(spouse); }
  const kids = new Set<string>(h.childrenIds); if (spouse) for (const c of s.humans[spouse]?.childrenIds ?? []) kids.add(c);
  const sorted = [...kids].filter((c) => s.humans[c]).sort((a, b) => s.humans[a].birthTime - s.humans[b].birthTime);
  for (const c of sorted) if (!seen.has(c)) node.children.push(descendantTree(s, c, depth - 1, seen));
  return node;
}
export function generationStats(s: WorldState) {
  const gens: Record<number, { total: number; alive: number }> = {};
  for (const h of Object.values(s.humans)) { const g = (gens[h.generation] ||= { total: 0, alive: 0 }); g.total++; if (h.status === 'alive') g.alive++; }
  return gens;
}
export function familyKnowledge(s: WorldState, h: Human) {
  const get = (id: string | null) => (id ? s.humans[id] : undefined);
  return {
    mother: get(h.motherId), father: get(h.fatherId), children: h.childrenIds.map((c) => s.humans[c]).filter(Boolean),
    partners: h.partnerIds.map((c) => s.humans[c]).filter(Boolean),
    siblings: Object.values(s.humans).filter((o) => o.id !== h.id && ((h.motherId && o.motherId === h.motherId) || (h.fatherId && o.fatherId === h.fatherId))),
  };
}
