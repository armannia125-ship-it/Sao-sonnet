import type { Language, WorldState, Sex } from '../core/types';
import { Rng } from '../core/rng';

// A deliberately small but coherent language model: each language has a phonology and a concept->word lexicon.
// New words are coined when new concepts (techs, buildings, places) appear; sound shifts create dialects.
export const BASE_CONCEPTS = [
  'water', 'fire', 'food', 'sun', 'moon', 'river', 'tree', 'stone', 'mother', 'father', 'child', 'friend', 'home', 'sleep',
  'hunt', 'danger', 'good', 'bad', 'yes', 'no', 'come', 'go', 'give', 'take', 'big', 'small', 'hand', 'eat', 'night', 'day',
  'rain', 'cold', 'warm', 'love', 'name', 'sky', 'earth', 'animal', 'path', 'together', 'remember', 'sorrow', 'joy',
];
export const CONCEPT_FA: Record<string, string> = {
  water: 'آب', fire: 'آتش', food: 'خوراک', sun: 'خورشید', moon: 'ماه', river: 'رود', tree: 'درخت', stone: 'سنگ', mother: 'مادر',
  father: 'پدر', child: 'کودک', friend: 'دوست', home: 'خانه', sleep: 'خواب', hunt: 'شکار', danger: 'خطر', good: 'نیک', bad: 'بد',
  yes: 'آری', no: 'نه', come: 'بیا', go: 'برو', give: 'بده', take: 'بگیر', big: 'بزرگ', small: 'کوچک', hand: 'دست', eat: 'خوردن',
  night: 'شب', day: 'روز', rain: 'باران', cold: 'سرما', warm: 'گرما', love: 'مهر', name: 'نام', sky: 'آسمان', earth: 'زمین',
  animal: 'جانور', path: 'راه', together: 'باهم', remember: 'یاد', sorrow: 'اندوه', joy: 'شادی',
};
const C_SETS = ['ktrlnsmvh', 'ptdrlzmnsy', 'bgrlnvshk', 'tkdlmrnfz'];
const V_SETS = ['aeiou', 'aeiy', 'aeoui', 'aoiue'];

function syll(r: Rng, C: string, V: string) {
  const c = C[Math.floor(r.next() * C.length)], v = V[Math.floor(r.next() * V.length)];
  return r.chance(0.3) ? c + v + C[Math.floor(r.next() * C.length)] : c + v;
}
export function makeWord(r: Rng, lang: Language, syl = 0): string {
  const C = lang.lexicon.__C, V = lang.lexicon.__V;
  const n = syl || (r.chance(0.55) ? 2 : r.chance(0.5) ? 1 : 3);
  let w = ''; for (let i = 0; i < n; i++) w += syll(r, C, V);
  return w;
}
export function createLanguage(s: WorldState, r: Rng, id: string, name: string, parent?: Language): Language {
  const lang: Language = { id, name, parentId: parent?.id, since: s.time, speakers: 0, lexicon: {} };
  if (parent) { lang.lexicon = { ...parent.lexicon }; }
  else {
    lang.lexicon.__C = r.pick(C_SETS); lang.lexicon.__V = r.pick(V_SETS);
    for (const c of BASE_CONCEPTS) lang.lexicon[c] = makeWord(r, lang);
  }
  s.languages[id] = lang;
  return lang;
}
export function word(s: WorldState, r: Rng, langId: string, concept: string): string {
  const lang = s.languages[langId]; if (!lang) return concept;
  if (!lang.lexicon[concept]) lang.lexicon[concept] = makeWord(r, lang);
  return lang.lexicon[concept];
}
export function coinWord(s: WorldState, r: Rng, langId: string, concept: string): string | null {
  const lang = s.languages[langId]; if (!lang || lang.lexicon[concept]) return null;
  return (lang.lexicon[concept] = makeWord(r, lang));
}
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
export function makeName(s: WorldState, r: Rng, langId: string, sex: Sex): string {
  const lang = s.languages[langId] || Object.values(s.languages)[0];
  const C = lang.lexicon.__C, V = lang.lexicon.__V;
  const endF = ['a', 'e', 'ia', 'ya', 'ra'], endM = ['n', 'k', 'r', 'o', 'an', 'is'];
  let w = syll(r, C, V) + (r.chance(0.5) ? syll(r, C, V) : '');
  w += sex === 'female' ? r.pick(endF) : r.pick(endM);
  return cap(w);
}
export function makePlaceName(s: WorldState, r: Rng, langId: string, concept: string): string {
  const lang = s.languages[langId]; if (!lang) return cap(makeWord(r, { id: '', name: '', since: 0, speakers: 0, lexicon: { __C: 'ktrlnsm', __V: 'aeiou' } }));
  return cap(makeWord(r, lang)) + ' ' + cap(word(s, r, langId, concept));
}
/** Annual sound shift: a few words mutate, creating generational change & dialect divergence. */
export function driftLanguage(s: WorldState, r: Rng, rate = 0.02) {
  for (const lang of Object.values(s.languages)) {
    const keys = Object.keys(lang.lexicon).filter((k) => !k.startsWith('__'));
    for (const k of keys) {
      if (!r.chance(rate)) continue;
      const w = lang.lexicon[k]; if (w.length < 2) continue;
      const i = r.int(0, w.length - 1); const ch = w[i];
      const pool = 'aeiouy'.includes(ch) ? lang.lexicon.__V : lang.lexicon.__C;
      lang.lexicon[k] = w.slice(0, i) + pool[Math.floor(r.next() * pool.length)] + w.slice(i + 1);
    }
  }
}
export function similarity(s: WorldState, a: string, b: string): number {
  if (a === b) return 1;
  const A = s.languages[a], B = s.languages[b]; if (!A || !B) return 0;
  const keys = Object.keys(A.lexicon).filter((k) => !k.startsWith('__'));
  let same = 0, tot = 0;
  for (const k of keys) { if (B.lexicon[k] === undefined) continue; tot++; if (A.lexicon[k] === B.lexicon[k]) same++; else if (A.lexicon[k][0] === B.lexicon[k][0]) same += 0.4; }
  return tot ? same / tot : 0;
}
