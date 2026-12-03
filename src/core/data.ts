import type { ActivityType, LifeStage } from './types';

export interface TechDef { id: string; name: string; domain: string; prereq: string[]; difficulty: number; acts: ActivityType[]; desc: string }
export const TECHS: TechDef[] = [
  { id: 'foraging_lore', name: 'شناخت گیاهان خوراکی', domain: 'طبیعت', prereq: [], difficulty: 150, acts: ['forage'], desc: 'تشخیص گیاهان خوراکی و سمی' },
  { id: 'fire_making', name: 'آتش‌افروزی', domain: 'فناوری', prereq: [], difficulty: 200, acts: ['gather_wood', 'craft'], desc: 'روشن‌کردن و نگهداری آتش' },
  { id: 'stone_tools', name: 'ابزار سنگی', domain: 'ابزارسازی', prereq: [], difficulty: 250, acts: ['gather_stone', 'craft'], desc: 'تراشیدن سنگ برای ابزار' },
  { id: 'shelter_building', name: 'ساخت سرپناه', domain: 'ساخت‌وساز', prereq: [], difficulty: 200, acts: ['build', 'gather_wood'], desc: 'سرپناه چوبی ابتدایی' },
  { id: 'hunting_spears', name: 'نیزه‌ی شکار', domain: 'شکار', prereq: ['stone_tools'], difficulty: 350, acts: ['hunt'], desc: 'شکار هدفمند با نیزه' },
  { id: 'cooking', name: 'پخت‌وپز', domain: 'فناوری', prereq: ['fire_making'], difficulty: 300, acts: ['forage', 'craft'], desc: 'غذای پخته؛ ارزش غذایی و بهداشت بیشتر' },
  { id: 'herbal_medicine', name: 'گیاه‌درمانی', domain: 'پزشکی', prereq: ['foraging_lore'], difficulty: 500, acts: ['tend_sick', 'forage'], desc: 'درمان‌های ابتدایی با گیاهان' },
  { id: 'food_storage', name: 'ذخیره‌ی غذا', domain: 'اقتصاد', prereq: ['fire_making'], difficulty: 600, acts: ['craft', 'forage'], desc: 'خشک‌کردن و دودی‌کردن؛ کاهش فساد' },
  { id: 'weaving', name: 'بافندگی', domain: 'ابزارسازی', prereq: ['foraging_lore'], difficulty: 700, acts: ['craft'], desc: 'پارچه و پوشاک' },
  { id: 'carpentry', name: 'نجاری', domain: 'ساخت‌وساز', prereq: ['stone_tools', 'shelter_building'], difficulty: 800, acts: ['build', 'gather_wood', 'craft'], desc: 'اتصال چوب؛ کلبه و ابزار بهتر' },
  { id: 'pottery', name: 'سفالگری', domain: 'ابزارسازی', prereq: ['fire_making'], difficulty: 900, acts: ['craft'], desc: 'ظروف ذخیره‌ی آب و غذا' },
  { id: 'plant_cultivation', name: 'کشاورزی', domain: 'کشاورزی', prereq: ['foraging_lore', 'food_storage'], difficulty: 1200, acts: ['forage', 'farm'], desc: 'کاشت و برداشت' },
  { id: 'animal_husbandry', name: 'دامداری', domain: 'کشاورزی', prereq: ['hunting_spears', 'plant_cultivation'], difficulty: 1800, acts: ['hunt', 'farm'], desc: 'نگهداری حیوانات اهلی' },
  { id: 'masonry', name: 'سنگ‌کاری', domain: 'ساخت‌وساز', prereq: ['stone_tools', 'carpentry'], difficulty: 1500, acts: ['build', 'gather_stone'], desc: 'خانه و دیوار سنگی' },
  { id: 'irrigation', name: 'آبیاری', domain: 'کشاورزی', prereq: ['plant_cultivation', 'carpentry'], difficulty: 2200, acts: ['farm', 'build'], desc: 'مقاومت در برابر خشکسالی' },
  { id: 'teaching_tradition', name: 'سنت آموزش', domain: 'آموزش', prereq: ['foraging_lore'], difficulty: 1000, acts: ['teach', 'learn', 'socialize'], desc: 'آموزش نظام‌مند به نسل بعد' },
  { id: 'social_organization', name: 'سازمان اجتماعی', domain: 'مدیریت', prereq: ['teaching_tradition'], difficulty: 1800, acts: ['govern', 'socialize'], desc: 'نقش‌ها، شورا و قانون' },
  { id: 'counting', name: 'شمارش', domain: 'ریاضیات', prereq: ['teaching_tradition'], difficulty: 1500, acts: ['research', 'trade'], desc: 'شمارش و اندازه‌گیری' },
  { id: 'trade_practice', name: 'تجارت', domain: 'اقتصاد', prereq: ['social_organization', 'counting'], difficulty: 2000, acts: ['trade'], desc: 'مبادله‌ی منظم کالا' },
  { id: 'writing', name: 'نوشتار', domain: 'مدیریت', prereq: ['counting', 'social_organization', 'pottery'], difficulty: 3000, acts: ['research', 'govern'], desc: 'ثبت دانش؛ حفاظت در برابر فراموشی' },
  { id: 'copper_working', name: 'ذوب مس', domain: 'فلزکاری', prereq: ['fire_making', 'masonry', 'pottery'], difficulty: 4000, acts: ['craft', 'gather_stone'], desc: 'فلز از سنگ معدن' },
  { id: 'boat_building', name: 'قایق‌سازی', domain: 'ساخت‌وساز', prereq: ['carpentry', 'weaving'], difficulty: 3500, acts: ['build', 'fish'], desc: 'عبور از آب؛ گسترش بُرد اکتشاف' },
  { id: 'bronze_working', name: 'برنزکاری', domain: 'فلزکاری', prereq: ['copper_working', 'trade_practice'], difficulty: 6000, acts: ['craft'], desc: 'ابزار و سلاح مقاوم' },
  { id: 'mathematics', name: 'ریاضیات', domain: 'ریاضیات', prereq: ['counting', 'writing'], difficulty: 6000, acts: ['research'], desc: 'هندسه و محاسبه' },
  { id: 'medical_practice', name: 'طب تجربی', domain: 'پزشکی', prereq: ['herbal_medicine', 'writing'], difficulty: 7000, acts: ['tend_sick', 'research'], desc: 'درمان‌های ثبت‌شده' },
];
export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

export interface BuildingDef { id: string; name: string; wood: number; stone: number; labor: number; capacity: number; durYears: number; tech: string | null; size: number; needs?: string[] }
export const BUILDINGS: Record<string, BuildingDef> = {
  shelter: { id: 'shelter', name: 'سرپناه ابتدایی', wood: 12, stone: 0, labor: 8, capacity: 3, durYears: 2.5, tech: 'shelter_building', size: 3 },
  hut: { id: 'hut', name: 'کلبه', wood: 35, stone: 10, labor: 30, capacity: 5, durYears: 14, tech: 'carpentry', size: 4 },
  house: { id: 'house', name: 'خانه‌ی سنگی', wood: 45, stone: 70, labor: 80, capacity: 7, durYears: 45, tech: 'masonry', size: 5 },
  storage: { id: 'storage', name: 'انبار', wood: 25, stone: 5, labor: 20, capacity: 0, durYears: 16, tech: 'food_storage', size: 4 },
  farm: { id: 'farm', name: 'مزرعه', wood: 5, stone: 0, labor: 15, capacity: 0, durYears: 40, tech: 'plant_cultivation', size: 7 },
  pen: { id: 'pen', name: 'آغل', wood: 30, stone: 0, labor: 25, capacity: 0, durYears: 12, tech: 'animal_husbandry', size: 5 },
  workshop: { id: 'workshop', name: 'کارگاه', wood: 30, stone: 25, labor: 40, capacity: 0, durYears: 25, tech: 'carpentry', size: 5 },
  hall: { id: 'hall', name: 'محل اجتماع', wood: 70, stone: 30, labor: 80, capacity: 0, durYears: 30, tech: 'social_organization', size: 7 },
  school: { id: 'school', name: 'مدرسه', wood: 50, stone: 30, labor: 60, capacity: 0, durYears: 30, tech: 'teaching_tradition', size: 5 },
  healer: { id: 'healer', name: 'مرکز درمان', wood: 40, stone: 20, labor: 50, capacity: 0, durYears: 25, tech: 'herbal_medicine', size: 5 },
  market: { id: 'market', name: 'بازار', wood: 60, stone: 40, labor: 90, capacity: 0, durYears: 30, tech: 'trade_practice', size: 8 },
  wall: { id: 'wall', name: 'دیوار دفاعی', wood: 40, stone: 200, labor: 200, capacity: 0, durYears: 80, tech: 'masonry', size: 9 },
  bridge: { id: 'bridge', name: 'پل', wood: 120, stone: 30, labor: 100, capacity: 0, durYears: 30, tech: 'carpentry', size: 6 },
  archive: { id: 'archive', name: 'بایگانی', wood: 40, stone: 80, labor: 100, capacity: 0, durYears: 60, tech: 'writing', size: 5 },
  smithy: { id: 'smithy', name: 'کوره‌ی فلزکاری', wood: 40, stone: 60, labor: 80, capacity: 0, durYears: 40, tech: 'copper_working', size: 5 },
};

export interface FloraDef { id: string; name: string; kind: 'food' | 'tree' | 'medic' | 'fiber'; rate: number; tmin: number; tmax: number; water: number; light: number; foodValue: number; woodValue: number; seasonBoost: number[]; lifeYears: number; spread: number; habitats: string[] }
export const FLORA: FloraDef[] = [
  { id: 'berry_bush', name: 'بوته‌ی توت', kind: 'food', rate: 0.03, tmin: 2, tmax: 32, water: 0.5, light: 0.6, foodValue: 1, woodValue: 0, seasonBoost: [1, 1.3, 1.2, 0.25], lifeYears: 20, spread: 0.2, habitats: ['meadow', 'forest', 'hill', 'camp', 'valley'] },
  { id: 'wild_tuber', name: 'غده‌ی وحشی', kind: 'food', rate: 0.02, tmin: 0, tmax: 30, water: 0.4, light: 0.5, foodValue: 1.1, woodValue: 0, seasonBoost: [1, 0.8, 1, 0.7], lifeYears: 6, spread: 0.1, habitats: ['meadow', 'forest', 'marsh', 'valley', 'camp'] },
  { id: 'wild_grain', name: 'غله‌ی وحشی', kind: 'food', rate: 0.025, tmin: 5, tmax: 34, water: 0.45, light: 0.8, foodValue: 1.2, woodValue: 0, seasonBoost: [1.2, 1.1, 0.8, 0], lifeYears: 3, spread: 0.3, habitats: ['meadow', 'valley', 'camp', 'hill'] },
  { id: 'nut_oak', name: 'بلوط', kind: 'tree', rate: 0.006, tmin: -2, tmax: 32, water: 0.5, light: 0.5, foodValue: 0, woodValue: 1, seasonBoost: [1, 1.2, 1, 0.1], lifeYears: 200, spread: 0.04, habitats: ['forest', 'valley', 'camp', 'hill'] },
  { id: 'pine', name: 'کاج', kind: 'tree', rate: 0.005, tmin: -12, tmax: 28, water: 0.35, light: 0.55, foodValue: 0, woodValue: 1, seasonBoost: [1, 1, 0.9, 0.3], lifeYears: 250, spread: 0.03, habitats: ['forest', 'mountain', 'hill'] },
  { id: 'medicinal_herb', name: 'گیاه دارویی', kind: 'medic', rate: 0.015, tmin: 4, tmax: 30, water: 0.5, light: 0.5, foodValue: 0, woodValue: 0, seasonBoost: [1.2, 1, 0.7, 0], lifeYears: 4, spread: 0.1, habitats: ['forest', 'meadow', 'marsh', 'valley'] },
  { id: 'reed', name: 'نی', kind: 'fiber', rate: 0.03, tmin: 3, tmax: 35, water: 0.9, light: 0.7, foodValue: 0.2, woodValue: 0, seasonBoost: [1, 1.2, 0.7, 0.1], lifeYears: 5, spread: 0.2, habitats: ['river', 'lake', 'marsh', 'coast'] },
  { id: 'wild_legume', name: 'حبوبات وحشی', kind: 'food', rate: 0.02, tmin: 6, tmax: 30, water: 0.4, light: 0.7, foodValue: 1.15, woodValue: 0, seasonBoost: [1, 1.2, 0.6, 0], lifeYears: 3, spread: 0.2, habitats: ['meadow', 'valley', 'hill'] },
];

export interface FaunaDef { id: string; name: string; role: 'herbivore' | 'predator' | 'aquatic'; habitats: string[]; meat: number }
export const FAUNA: FaunaDef[] = [
  { id: 'deer', name: 'گوزن', role: 'herbivore', habitats: ['meadow', 'forest', 'valley', 'hill', 'camp'], meat: 14 },
  { id: 'hare', name: 'خرگوش', role: 'herbivore', habitats: ['meadow', 'forest', 'valley', 'hill', 'camp'], meat: 1.2 },
  { id: 'wolf', name: 'گرگ', role: 'predator', habitats: ['forest', 'hill', 'mountain', 'meadow', 'valley'], meat: 0 },
  { id: 'fish', name: 'ماهی', role: 'aquatic', habitats: ['river', 'lake', 'coast'], meat: 0.8 },
];

export const STAGE_YEARS: Record<LifeStage, [number, number]> = {
  infancy: [0, 2], early_childhood: [2, 5], childhood: [5, 12], adolescence: [12, 18],
  young_adult: [18, 30], adult: [30, 50], middle_age: [50, 65], old_age: [65, 200],
};
export const STAGE_ORDER: LifeStage[] = ['infancy', 'early_childhood', 'childhood', 'adolescence', 'young_adult', 'adult', 'middle_age', 'old_age'];
export const STAGE_FA: Record<LifeStage, string> = {
  infancy: 'نوزاد', early_childhood: 'خردسال', childhood: 'کودک', adolescence: 'نوجوان',
  young_adult: 'جوان', adult: 'بزرگسال', middle_age: 'میانسال', old_age: 'سالمند',
};
export const ACTIVITY_FA: Record<string, string> = {
  idle: 'بیکار', sleep: 'خواب', forage: 'جمع‌آوری خوراک', hunt: 'شکار', fish: 'ماهیگیری', fetch_water: 'آوردن آب',
  gather_wood: 'گردآوری چوب', gather_stone: 'گردآوری سنگ', build: 'ساخت‌وساز', craft: 'ابزارسازی', farm: 'کشاورزی',
  rest: 'استراحت', socialize: 'معاشرت', explore: 'کاوش اطراف', expedition: 'سفر اکتشافی', tend_child: 'مراقبت از کودک',
  tend_sick: 'مراقبت از بیمار', teach: 'آموزش‌دادن', learn: 'یادگیری', play: 'بازی', research: 'آزمایش و پژوهش',
  govern: 'مدیریت جمع', trade: 'مبادله', being_cared: 'تحت مراقبت',
};
export const NEED_FA: Record<string, string> = {
  food: 'غذا', water: 'آب', sleep: 'خواب', safety: 'امنیت', health: 'سلامت', social: 'ارتباط اجتماعی',
  belonging: 'تعلق خانوادگی', activity: 'فعالیت', rest: 'استراحت', purpose: 'هدف و معنا',
};
export const SECTOR_FA = ['شمال', 'شمال‌شرق', 'شرق', 'جنوب‌شرق', 'جنوب', 'جنوب‌غرب', 'غرب', 'شمال‌غرب'];
