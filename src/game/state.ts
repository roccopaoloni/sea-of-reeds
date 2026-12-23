import type { HauntPlan } from './voiceHaunts';
import { DISC_COLORS, DiscColor, pickRandomDiscColor } from '../content/intake';

export interface SavedGameState {
  discColor: DiscColor;
  hasGear: boolean;
  debriefWatched: boolean;
  handlerTalked: boolean;
  discoveredDocs: string[];
  memoryProgress: Record<string, number>;
  confirmedDeductions: string[];
  visitedPlains: boolean;
  descendedShaft: boolean;
  door7EventSeen: boolean;
  bluePrologueCompleted: boolean;
  lanternBattery: number;
  lastLocation: 'hub' | 'blue_prologue';
  /** Index into the five colours: which one the mirror wants next. */
  stage: number;
  /** The same, for the squad this machine last hosted. */
  coopStage: number;
  started: boolean;
  toldAboutTone: boolean;
  endings: string[];
  /** Which voice scares this player is still owed in the current co-op playthrough. */
  haunts: HauntPlan | null;
}

const SAVE_KEY = 'sea_of_reeds_save_v1';

export function createDefaultState(): SavedGameState {
  return {
    discColor: pickRandomDiscColor(),
    hasGear: false,
    debriefWatched: false,
    handlerTalked: false,
    discoveredDocs: [],
    memoryProgress: {},
    confirmedDeductions: [],
    visitedPlains: false,
    descendedShaft: false,
    door7EventSeen: false,
    bluePrologueCompleted: false,
    lanternBattery: 100,
    lastLocation: 'hub',
    stage: 0,
    coopStage: 0,
    started: false,
    toldAboutTone: false,
    endings: [],
    haunts: null,
  };
}

export class GameStateStore {
  public data: SavedGameState;
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.data = this.load();
  }

  public hasExistingSave(): boolean {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<SavedGameState>;
      return Boolean(parsed.started || (typeof parsed.stage === 'number' && parsed.stage > 0));
    } catch {
      return false;
    }
  }

  private load(): SavedGameState {
    const def = createDefaultState();
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw) as Partial<SavedGameState>;
      const merged: SavedGameState = { ...def, ...parsed };
      // Validate critical schema fields so corrupted storage can never crash the game
      if (!(merged.discColor in DISC_COLORS)) merged.discColor = 'blue';
      if (typeof merged.stage !== 'number' || !Number.isFinite(merged.stage)) merged.stage = 0;
      merged.stage = Math.max(0, Math.min(4, Math.floor(merged.stage)));
      merged.coopStage = Math.max(0, Math.min(4, Math.floor(Number(merged.coopStage) || 0)));
      if (!Array.isArray(merged.endings)) merged.endings = [];
      merged.endings = merged.endings.filter((e): e is string => typeof e === 'string');
      if (!Array.isArray(merged.discoveredDocs)) merged.discoveredDocs = [];
      merged.discoveredDocs = merged.discoveredDocs.filter((d): d is string => typeof d === 'string' && d !== 'hub_agent_note');
      merged.started = Boolean(merged.started || merged.stage > 0);
      const left = merged.haunts?.left;
      if (!left || typeof merged.haunts?.reached !== 'number' || !['wrong', 'again', 'extra', 'lull', 'whisper'].every((k) => Array.isArray(left[k as keyof typeof left]))) merged.haunts = null;
      merged.toldAboutTone = Boolean(merged.toldAboutTone);
      return merged;
    } catch {
      return def;
    }
  }

  public save(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      // ignore
    }
    for (const fn of this.listeners) fn();
  }

  public resetNewGame(): void {
    this.data = createDefaultState();
    this.save();
  }

  /** A new subject, for the same people. What they have already seen stays seen. */
  public beginAgain(): void {
    const { endings, toldAboutTone, coopStage, haunts } = this.data;
    this.data = { ...createDefaultState(), endings, toldAboutTone, coopStage, haunts };
    this.save();
  }

  public discoverDoc(docId: string): boolean {
    if (this.data.discoveredDocs.includes(docId)) return false;
    this.data.discoveredDocs.push(docId);
    this.save();
    return true;
  }

  public recordMemoryTime(memoryId: string, sec: number): void {
    const prev = this.data.memoryProgress[memoryId] ?? 0;
    if (sec > prev) {
      this.data.memoryProgress[memoryId] = sec;
      this.save();
    }
  }

  public confirmDeduction(deductionId: string): boolean {
    if (this.data.confirmedDeductions.includes(deductionId)) return false;
    this.data.confirmedDeductions.push(deductionId);
    this.save();
    return true;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
