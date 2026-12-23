export type ResolutionPreset = 240 | 270 | 360 | 0;
export type VoiceMode = 'ptt' | 'open';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface GameSettings {
  masterVolume: number;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  voiceVolume: number;
  voiceMode: VoiceMode;
  micMuted: boolean;
  /** Let the game repeat short pieces of teammates' voices. Kept in memory only. */
  voiceEcho: boolean;
  radioVoice: boolean;
  ps1Enabled: boolean;
  resolutionHeight: ResolutionPreset;
  scanlines: boolean;
  vignette: boolean;
  analogEffects: boolean;
  flashlightShadows: boolean;
  potatoMode: boolean;
  fov: number;
  mouseSensitivity: number;
  invertY: boolean;
  headBob: boolean;
  subtitles: boolean;
  touchControls: TouchControlsMode;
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
  voiceEcho: true,
  radioVoice: true,
  ps1Enabled: true,
  resolutionHeight: 270,
  scanlines: true,
  vignette: true,
  analogEffects: true,
  flashlightShadows: true,
  potatoMode: false,
  fov: 64,
  mouseSensitivity: 1.0,
  invertY: false,
  headBob: true,
  subtitles: true,
  touchControls: 'auto',
};

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asResolution(v: unknown, fallback: ResolutionPreset): ResolutionPreset {
  return v === 240 || v === 270 || v === 360 || v === 0 ? v : fallback;
}

function sanitizeSettings(raw: Record<string, unknown>): GameSettings {
  return {
    masterVolume: clampNum(raw.masterVolume, DEFAULT_SETTINGS.masterVolume, 0, 1),
    sfxVolume: clampNum(raw.sfxVolume, DEFAULT_SETTINGS.sfxVolume, 0, 1),
    ambienceVolume: clampNum(raw.ambienceVolume, DEFAULT_SETTINGS.ambienceVolume, 0, 1),
    musicVolume: clampNum(raw.musicVolume, DEFAULT_SETTINGS.musicVolume, 0, 1),
    voiceVolume: clampNum(raw.voiceVolume, DEFAULT_SETTINGS.voiceVolume, 0, 1),
    voiceMode: raw.voiceMode === 'open' || raw.voiceMode === 'ptt' ? raw.voiceMode : DEFAULT_SETTINGS.voiceMode,
    micMuted: asBool(raw.micMuted, DEFAULT_SETTINGS.micMuted),
    voiceEcho: asBool(raw.voiceEcho, DEFAULT_SETTINGS.voiceEcho),
    radioVoice: asBool(raw.radioVoice, DEFAULT_SETTINGS.radioVoice),
    ps1Enabled: asBool(raw.ps1Enabled, DEFAULT_SETTINGS.ps1Enabled),
    resolutionHeight: asResolution(raw.resolutionHeight, DEFAULT_SETTINGS.resolutionHeight),
    scanlines: asBool(raw.scanlines, DEFAULT_SETTINGS.scanlines),
    vignette: asBool(raw.vignette, DEFAULT_SETTINGS.vignette),
    analogEffects: asBool(raw.analogEffects, DEFAULT_SETTINGS.analogEffects),
    flashlightShadows: asBool(raw.flashlightShadows, DEFAULT_SETTINGS.flashlightShadows),
    potatoMode: asBool(raw.potatoMode, DEFAULT_SETTINGS.potatoMode),
    fov: clampNum(raw.fov, DEFAULT_SETTINGS.fov, 50, 95),
    mouseSensitivity: clampNum(raw.mouseSensitivity, DEFAULT_SETTINGS.mouseSensitivity, 0.2, 3.0),
    invertY: asBool(raw.invertY, DEFAULT_SETTINGS.invertY),
    headBob: asBool(raw.headBob, DEFAULT_SETTINGS.headBob),
    subtitles: asBool(raw.subtitles, DEFAULT_SETTINGS.subtitles),
    touchControls:
      raw.touchControls === 'on' || raw.touchControls === 'off' || raw.touchControls === 'auto'
        ? raw.touchControls
        : DEFAULT_SETTINGS.touchControls,
  };
}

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
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS };
      return sanitizeSettings(parsed as Record<string, unknown>);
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
    this.settings = sanitizeSettings({ ...this.settings, ...patch } as Record<string, unknown>);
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
