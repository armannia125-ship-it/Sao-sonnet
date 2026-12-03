// Project Genesis — core data model. Everything here is plain JSON-serialisable data
// (so it can be saved to IndexedDB, exported, and shipped to a Web Worker).

export type Sex = 'male' | 'female';
export type LifeStage =
  | 'infancy' | 'early_childhood' | 'childhood' | 'adolescence'
  | 'young_adult' | 'adult' | 'middle_age' | 'old_age';

export type NeedId =
  | 'food' | 'water' | 'sleep' | 'safety' | 'health'
  | 'social' | 'belonging' | 'activity' | 'rest' | 'purpose';
export const NEED_IDS: NeedId[] = [
  'food', 'water', 'sleep', 'safety', 'health', 'social', 'belonging', 'activity', 'rest', 'purpose',
];

export type ActivityType =
  | 'idle' | 'sleep' | 'forage' | 'hunt' | 'fish' | 'fetch_water' | 'gather_wood' | 'gather_stone'
  | 'build' | 'craft' | 'farm' | 'rest' | 'socialize' | 'explore' | 'expedition' | 'tend_child'
  | 'tend_sick' | 'teach' | 'learn' | 'play' | 'research' | 'govern' | 'trade' | 'being_cared';

export interface Genome { id: string; a: number[]; o: number[] }

export interface Phenotype {
  eye: number; hair: number; skin: number; hairCurl: number; face: number;
  heightPot: number; build: number; cognition: number; immunity: number;
  fertility: number; longevity: number; athletic: number; geneticLoad: number;
}

export interface Big5 { openness: number; conscientiousness: number; extraversion: number; agreeableness: number; neuroticism: number }
export interface Behavior {
  riskTaking: number; curiosity: number; patience: number; persistence: number; empathy: number;
  independence: number; competitiveness: number; trustfulness: number; adaptability: number;
  cooperativeness: number; threatSensitivity: number;
}
export interface Cognition {
  learning: number; memory: number; problemSolving: number; creativity: number;
  planning: number; attention: number; pressure: number;
}
export interface Emotions {
  joy: number; sadness: number; fear: number; anger: number; anxiety: number; interest: number;
  trust: number; belonging: number; loneliness: number; jealousy: number; contentment: number;
}

export type MemoryKind = 'working' | 'episodic' | 'semantic' | 'social' | 'emotional' | 'family' | 'procedural' | 'longterm';
export type MemorySource = 'experienced' | 'told' | 'rumor' | 'inferred' | 'story' | 'reflection';
export interface Memory {
  id: string; kind: MemoryKind; t: number; summary: string; importance: number; confidence: number;
  source: MemorySource; subjects: string[]; locationId?: string; key?: string; count: number; valence: number;
}

export type RelStatus = 'stranger' | 'acquaintance' | 'friend' | 'close_friend' | 'partner' | 'rival' | 'family';
export interface Relationship {
  familiarity: number; trust: number; affection: number; attraction: number; romance: number;
  conflict: number; interactions: number; shared: number; lastTime: number; since: number;
  status: RelStatus; debt: number;
}

export interface Goal { id: string; kind: string; horizon: 'short' | 'long'; priority: number; createdAt: number; target?: string; source: 'local' | 'ai' }

export interface Condition {
  id: string; kind: 'fever' | 'infection' | 'gut_illness' | 'cold_illness' | 'injury' | 'exhaustion';
  start: number; severity: number; contagious: boolean; cause: string; treated: boolean;
}

export interface Pregnancy { fatherId: string; start: number; due: number; trimester: number; risk: number }

export interface PlaceBelief { food: number; wood: number; stone: number; danger: number; water: number; seen: number; confidence: number; source: MemorySource }

export interface Intent { type: string; target?: string; until: number; source: 'ai' | 'local'; reason: string }

export interface DecisionRecord { t: number; action: string; target?: string; why: string; source: 'ai' | 'local'; outcome?: string }

export interface Human {
  id: string; name: string; surname: string; sex: Sex; birthTime: number; deathTime?: number; deathCause?: string;
  generation: number; origin: number;
  motherId: string | null; fatherId: string | null; childrenIds: string[]; partnerIds: string[]; exPartnerIds: string[];
  familyId?: string; guardianId?: string | null;
  genome: Genome; phenotype: Phenotype; orientation: { male: number; female: number };
  body: {
    height: number; weight: number; health: number; energy: number; nutrition: number; hydration: number; sleep: number;
    immunity: number; growth: number; vigor: number; fertility: number; care: number;
    starving: number; thirsty: number; injuryLoad: number;
    pregnancy?: Pregnancy; lastBirth?: number; conditions: Condition[];
  };
  needs: Record<NeedId, number>;
  personality: Big5; behavior: Behavior; cognition: Cognition; emotions: Emotions;
  skills: Record<string, number>; knowledge: Record<string, number>;
  values: Record<string, number>;
  beliefs: Record<string, PlaceBelief>;
  facts: { text: string; source: MemorySource; confidence: number; t: number }[];
  goals: Goal[]; memories: Memory[]; relationships: Record<string, Relationship>;
  childDesire: number; childPlan: 'wants' | 'wait' | 'none';
  settlementId: string; locationId: string; activity: ActivityType; target?: string; intent?: Intent;
  actSince: number; nextDecision: number; away?: { until: number; sector: number; kind: string };
  actHistory: Record<string, number>; occupation?: string; reputation: number;
  languageId: string; fluency: number; vocab: number;
  decisions: DecisionRecord[]; lastAI: number; status: 'alive' | 'dead';
  lastWords?: string;
}

export interface Family { id: string; name: string; memberIds: string[]; founderIds: string[]; createdAt: number; generation: number; homeBuildingId?: string }

export interface Law { id: string; kind: string; text: string; enactedAt: number; by: string }
export interface Governance { form: 'none' | 'informal_leader' | 'council' | 'chiefdom'; leaderId?: string; councilIds: string[]; laws: Law[]; since: number; legitimacy: number; history: { t: number; leaderId: string; reason: string }[] }

export interface Stock { food: number; wood: number; stone: number; tools: number; seeds: number; ore: number; metal: number; cloth: number; herbs: number; records: number }

export interface Settlement {
  id: string; name: string; locationId: string; x: number; z: number; founded: number; stock: Stock;
  governance: Governance; languageId: string; shortages: number; harvests: number; dead: boolean;
  prices: Record<string, number>; surplusYears: number; faminesYears: number; waterStore: number;
}

export interface Building {
  id: string; type: string; settlementId: string; x: number; z: number; rot: number; progress: number;
  condition: number; startedAt: number; builtAt: number | null;
  need: { wood: number; stone: number; labor: number }; have: { wood: number; stone: number; labor: number };
  initiatorId: string; builders: string[]; owners: string[];
  farm?: { crop: 'grain' | 'tuber' | 'legume'; state: 'fallow' | 'growing' | 'ready'; plantedAt: number; readyAt: number; care: number };
  blocked?: string;
}

export interface Location {
  id: string; name: string; kind: string; x: number; z: number; radius: number; distanceDays: number;
  discovered: boolean; soil: number; flora: Record<string, number>; fauna: Record<string, number>;
  stone: number; stoneCap: number; ore: number; water: number; waterQuality: number; danger: number;
  climateOffset: number; degradation: number;
}

export interface Weather {
  temp: number; humidity: number; rain: number; snow: number; wind: number; cloud: number; storm: number; fog: number;
  drought: number; riverFlow: number; tempAnomaly: number; rainAnomaly: number;
}

export interface ScheduledEvent { id: number; time: number; priority: number; type: string; data: Record<string, any> }

export interface ChronicleEntry {
  id: number; time: number; category: string; kind: string; title: string; text: string; locationId?: string;
  actors: string[]; familyIds: string[]; cause: string; consequence?: string; significance: number; generation?: number;
}

export interface Tradition { id: string; name: string; kind: string; since: number; settlementId: string; strength: number; lastHeld: number }
export interface Language { id: string; name: string; parentId?: string; lexicon: Record<string, string>; since: number; speakers: number }

export interface RemoteSociety {
  id: string; name: string; sector: number; distanceDays: number; population: number; techs: string[];
  languageId: string; origin: number; discovered: boolean; contactTime?: number; relation: number;
  traits: { skin: number; hair: number; eye: number; heightMod: number };
  values: Record<string, number>; hostile: number; history: string[]; waterCrossing: boolean; migrantsSent: number;
}

export interface Culture { values: Record<string, number>; traditions: Tradition[]; arts: { id: string; kind: string; name: string; since: number; by: string }[]; counters: Record<string, number> }

export interface TechState { discovered: Record<string, { time: number; by: string; how: string }>; progress: Record<string, number>; forgotten: Record<string, number> }

export interface Conversation { t: number; speakerId: string; listenerId?: string; text: string; topic: string; source: 'local' | 'ai' }

export interface SimSettings {
  kinBlock: number; offlineCapDays: number; aiFrequency: number; startAges: number[];
}

export interface WorldState {
  version: number; id: string; name: string; seed: number; rng: number; time: number; startTime: number;
  humans: Record<string, Human>; families: Record<string, Family>; locations: Record<string, Location>;
  settlements: Record<string, Settlement>; buildings: Record<string, Building>;
  events: ScheduledEvent[]; nextEventId: number; chronicle: ChronicleEntry[]; nextChronicleId: number;
  annals: Record<number, Record<string, number>>;
  weather: Weather; tech: TechState; culture: Culture; languages: Record<string, Language>;
  remote: Record<string, RemoteSociety>;
  exploration: number[]; // explored radius (travel days) per 8 sectors
  conversations: Conversation[];
  stats: {
    births: number; deaths: number; maxGeneration: number; peak: number; conceptions: number; migrations: number;
    deathCauses: Record<string, number>; harvests: number; immigrants: number;
  };
  counters: { id: number };
  meta: { createdAtMs: number; lastSavedMs: number; lastSimTick: number; offlineReports: OfflineReport[] };
  settings: SimSettings;
}

export interface OfflineReport {
  fromTime: number; toTime: number; realMs: number; births: number; deaths: number; events: number; note: string; at: number;
}

export interface SimContext {
  online: boolean;
  trigger?: (t: AITrigger) => void;
  events?: { emit: (type: string, payload?: any) => void };
}

export interface AIOption { id: string; label: string }
export interface AITrigger {
  kind: string; priority: number; characterId: string; otherId?: string; situation: string;
  options: AIOption[]; stateTime: number; payload?: Record<string, any>;
}
