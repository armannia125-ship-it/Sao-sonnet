import type { Human, WorldState } from '../core/types';
import { Rng } from '../core/rng';
import { word } from '../civilization/LanguageSystem';
import { ageYears } from '../core/WorldClock';

// Local (free) dialogue generation: grounded in topic, age, personality, relationship. Complex/important talk can use the AI instead.
export type Topic =
  | 'first_meeting' | 'food_info' | 'ask_help' | 'comfort' | 'friendly' | 'flirt' | 'plan' | 'quarrel' | 'apologize'
  | 'news' | 'story' | 'worry' | 'child_care' | 'teach' | 'discovery' | 'celebrate' | 'grief' | 'decision' | 'farewell';

const L: Record<Topic, string[]> = {
  first_meeting: ['سلام! من {me} هستم. تو کی هستی؟', '{you}… درست گفتم؟ خوشحالم که تنها نیستیم.', 'تا حالا کسی را این اطراف ندیده بودم. اسمم {me}ست.'],
  food_info: ['توی {place} کلی خوراکی دیدم؛ فردا با هم برویم؟', 'یادت باشد، {place} هنوز غذا دارد. حواست به گرگ‌ها باشد.', 'اگر از {place} بروی، دست خالی برنمی‌گردی.'],
  ask_help: ['{you}، می‌شود کمکم کنی؟ به یک جفت دست دیگر نیاز دارم.', 'به تنهایی از پسش برنمی‌آیم؛ همراهم می‌آیی؟', 'کمکت را می‌خواهم، قول می‌دهم جبران کنم.'],
  comfort: ['ناراحت به نظر می‌رسی. من اینجا هستم.', 'می‌گذرد، {you}. با هم از پسش برمی‌آییم.', 'بیا کنار آتش بنشینیم و حرف بزنیم.'],
  friendly: ['امروز هوا چه خوب است!', 'دیشب ستاره‌ها را دیدی؟ انگار نزدیک بودند.', 'چقدر کار کرده‌ایم! کمی استراحت لازم است.', 'یادت هست اولین باری که همدیگر را دیدیم؟'],
  flirt: ['وقتی کنارت هستم، دلم آرام می‌شود، {you}.', 'دوست دارم بیشتر با تو وقت بگذرانم.', 'خنده‌هایت را از هرچیزی بیشتر دوست دارم.'],
  plan: ['باید پیش از زمستان یک سرپناه محکم‌تر بسازیم.', 'اگر چوب و سنگ جمع کنیم، تا ماه بعد کار تمام می‌شود.', 'به نظرم باید ذخیرهٔ غذا بیشتر کنیم.'],
  quarrel: ['این بار هم سهم خودت را انجام ندادی!', 'من صبح تا شب کار کرده‌ام و تو فقط نشسته‌ای!', 'به حرف من گوش نمی‌دهی، {you}.'],
  apologize: ['تندی کردم، ببخش مرا.', 'نمی‌خواستم ناراحتت کنم. دوباره شروع کنیم؟', 'حق با تو بود؛ اشتباه کردم.'],
  news: ['شنیده‌ام آن طرف رود ردپای عجیبی دیده شده.', 'حواست باشد، می‌گویند در {place} خطری هست؛ البته مطمئن نیستم.', 'خبر خوب دارم!'],
  story: ['برایت از روزهای اول می‌گویم… وقتی هنوز کسی را نمی‌شناختیم.', 'پدربزرگت اینجا آتش را روشن کرد؛ این داستان را به یادگار بسپار.', 'این را از بزرگ‌ترها شنیده‌ام: اگر مراقب زمین باشیم، زمین هم مراقبمان است.'],
  worry: ['ذخیرهٔ غذا ته می‌کشد؛ باید فکری بکنیم.', 'نگرانم، آب رود کم شده.', 'این زمستان سخت می‌شود، حس می‌کنم.'],
  child_care: ['بچه گرسنه است؛ اول او را سیر کنیم.', 'مراقب باش دور از رود نرود.', 'امروز چیز تازه‌ای یاد گرفت!'],
  teach: ['ببین، این‌طوری دست‌هایت را بگیر و آرام فشار بده.', 'دوباره امتحان کن؛ اشتباه کردن بخشی از یادگرفتن است.', 'این راز را از من یاد بگیر تا فراموش نشود.'],
  discovery: ['فهمیدم! اگر این‌طور انجامش بدهیم، خیلی بهتر می‌شود.', 'باورنکردنی است… امتحان کن!'],
  celebrate: ['امشب جشن می‌گیریم!', 'به یاد همهٔ کسانی که ما را به اینجا رساندند.'],
  grief: ['جای او همیشه خالی می‌ماند.', 'یادش را زنده نگه می‌داریم.'],
  decision: ['بگذار با هم تصمیم بگیریم.', 'فکرهایم را کردم؛ نظرت چیست؟'],
  farewell: ['به‌زودی برمی‌گردم.', 'مراقب خودت باش.'],
};
const CHILD: Record<string, string[]> = {
  any: ['مامان! ببین!', 'من گرسنه‌ام!', 'بیا بازی کنیم!', 'اون چیه؟', 'چرا؟', 'خوابم میاد…', 'پیش تو می‌مونم.'],
  teen: ['خودم بلدم، لازم نیست کمکم کنید.', 'می‌خوام برم کاوش کنم.', 'یه روز خودم یه خونه می‌سازم.'],
};
const SHY = ['…سلام.', 'نمی‌دانم چه بگویم…', 'آره.', 'باشه.'];

export function line(s: WorldState, r: Rng, a: Human, b: Human | undefined, topic: Topic, placeName = 'آنجا'): string {
  const ageA = ageYears(a.birthTime, s.time);
  if (ageA < 3) return r.pick(['آ… آ…', 'ماما…', '*گریه می‌کند*', '*می‌خندد*']);
  if (ageA < 12) return r.pick(CHILD.any);
  if (ageA < 16 && r.chance(0.5)) return r.pick(CHILD.teen);
  if (a.personality.extraversion < 0.3 && r.chance(0.35) && topic !== 'quarrel') return r.pick(SHY);
  let t = r.pick(L[topic]);
  t = t.replace('{me}', a.name).replace('{you}', b?.name ?? 'دوست من').replace('{place}', placeName);
  if (r.chance(0.12)) { const c = r.pick(['water', 'fire', 'food', 'friend', 'home']); const w = word(s, r, a.languageId, c); t += ` («${w}»)`; }
  if (ageA > 60 && r.chance(0.2)) t = 'در جوانی‌ام… ' + t;
  return t;
}
export function say(s: WorldState, r: Rng, a: Human, b: Human | undefined, topic: Topic, placeName?: string, text?: string, source: 'local' | 'ai' = 'local') {
  const t = text ?? line(s, r, a, b, topic, placeName);
  s.conversations.push({ t: s.time, speakerId: a.id, listenerId: b?.id, text: t, topic, source });
  if (s.conversations.length > 80) s.conversations.splice(0, s.conversations.length - 80);
  a.lastWords = t;
  return t;
}
