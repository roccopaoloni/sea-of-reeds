import { DiscColor, pickRandomDiscColor } from '../content/intake';

export interface SavedGameState {
  discColor: DiscColor;
  hasGear: boolean;         // lantern + harness + SCP-093 disc picked up in hub
  debriefWatched: boolean;
  handlerTalked: boolean;
  discoveredDocs: string[];
  /** Highest timestamp (seconds) heard per memory echo */
  memoryProgress: Record<string, number>;
  /** Confirmed conclusion IDs on the Hub Evidence Wall */
  confirmedDeductions: string[];
  /** Blue Prologue progress flags */
  visitedPlains: boolean;
  descendedShaft: boolean;
  door7EventSeen: boolean;
  bluePrologueCompleted: boolean;
  lanternBattery: number;   // 0..100
  lastLocation: 'hub' | 'blue_prologue';
  /** Index into the five colours: which one the mirror wants next. */
  stage: number;
  started: boolean;
  toldAboutTone: boolean;
  endings: string[];
}

const SAVE_KEY = 'sea_of_reeds_save_v1';

export function createDefaultState(): SavedGameState {
  return {
    discColor: pickRandomDiscColor(),
    hasGear: false,
    debriefWatched: false,
    handlerTalked: false,
    discoveredDocs: ['hub_agent_note'],
    memoryProgress: {},
    confirmedDeductions: [],
    visitedPlains: false,
    descendedShaft: false,
    door7EventSeen: false,
    bluePrologueCompleted: false,
    lanternBattery: 100,
    lastLocation: 'hub',
    stage: 0,
    started: false,
    toldAboutTone: false,
    endings: [],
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
      return Boolean(parsed.hasGear || parsed.visitedPlains);
    } catch {
      return false;
    }
  }

  private load(): SavedGameState {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return createDefaultState();
      return { ...createDefaultState(), ...JSON.parse(raw) };
    } catch {
      return createDefaultState();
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
    const { endings, toldAboutTone } = this.data;
    this.data = { ...createDefaultState(), endings, toldAboutTone };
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
