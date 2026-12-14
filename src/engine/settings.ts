export type ResolutionPreset = 240 | 270 | 360 | 0;
export type VoiceMode = 'ptt' | 'open';

export interface GameSettings {
  masterVolume: number;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  voiceVolume: number;
  voiceMode: VoiceMode;
  micMuted: boolean;
  radioVoice: boolean;
  ps1Enabled: boolean;
  resolutionHeight: ResolutionPreset;
  scanlines: boolean;
  vignette: boolean;
  analogEffects: boolean;
  fov: number;
  mouseSensitivity: number;
  invertY: boolean;
  headBob: boolean;
  subtitles: boolean;
}

const STORAGE_KEY = 'sea_of_reeds_settings_v2';

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.85,
  sfxVolume: 0.9,
  ambienceVolume: 0.85,
  musicVolume: 0.45,
  voiceVolume: 0.9,
  voiceMode: 'ptt',
  micMuted: false,
  radioVoice: true,
  ps1Enabled: true,
  resolutionHeight: 270,
  scanlines: true,
  vignette: true,
  analogEffects: true,
  fov: 64,
  mouseSensitivity: 1.0,
  invertY: false,
  headBob: true,
  subtitles: true,
};

type Listener = (settings: GameSettings) => void;

class SettingsManager {
  private settings: GameSettings;
  private listeners: Set<Listener> = new Set();

  constructor() {
    this.settings = this.load();
  }

  private load(): GameSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
  }

  get(): GameSettings {
    return this.settings;
  }

  update(patch: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.save();
    for (const fn of this.listeners) fn(this.settings);
  }

  reset(): void {
    this.settings = { ...DEFAULT_SETTINGS };
    this.save();
    for (const fn of this.listeners) fn(this.settings);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const settingsManager = new SettingsManager();
