import { ANSWERS, SCRIPT } from '../content/script';
import { AudioEngine } from './audio';
import { settingsManager } from './settings';

interface ActiveLine {
  nonce: number;
  id: string;
  speaker: string;
  text: string;
  ghost: boolean;
  remaining: number;
  loading: boolean;
  loadingElapsed: number;
}

export interface RadioCaption {
  speaker: string;
  text: string;
  ghost: boolean;
}

/**
 * 1974 tether-radio voice player. Lines live in content/script.ts and their recordings in
 * public/audio/voice/lines/<id>. Real transmissions are keyed with a carrier tone; ghost lines are not.
 */
export class RadioVoiceEngine {
  private audio: AudioEngine;
  private queue: string[] = [];
  private active: ActiveLine | null = null;
  private clipIndex = 0;
  private nextNonce = 1;
  private multiplayerMode = false;
  private readonly captionOut: RadioCaption = { speaker: '', text: '', ghost: false };

  /**
   * Control talks to a squad as much as to one subject: the story, the warnings and the thing that is not
   * Control all still speak. Only idle remarks about scenery are dropped, and nothing talks over a teammate.
   */
  private static readonly MP_IDLE_PATTERNS: RegExp[] = [/_walk_\d/, /^violet_city_(?!mannequins|blank_house)/, /^photo_(first|nothing)$/];
  /** Set by the app: is a teammate speaking right now? */
  public busyWhile: (() => boolean) | null = null;
  private holding = 0;

  private readonly radioSlices: Array<{ id: 'voice_nasa_1' | 'voice_nasa_2'; offset: number }> = [
    { id: 'voice_nasa_1', offset: 1.4 },
    { id: 'voice_nasa_2', offset: 2.2 },
    { id: 'voice_nasa_1', offset: 8.6 },
    { id: 'voice_nasa_2', offset: 9.4 },
  ];

  constructor(audio: AudioEngine) {
    this.audio = audio;
    settingsManager.subscribe((s) => {
      if (!s.radioVoice) this.audio.stopActiveRadio();
    });
  }

  /** Drop idle remarks, and wait for people to finish talking, while playing with others. */
  public setMultiplayerMode(enabled: boolean): void {
    if (this.multiplayerMode === enabled) return;
    this.multiplayerMode = enabled;
    if (enabled) this.clear();
  }

  private isAllowedInMultiplayer(id: string): boolean {
    return !RadioVoiceEngine.MP_IDLE_PATTERNS.some((re) => re.test(id));
  }

  /** Speak one line, or several in order. `interrupt` cuts off whatever is playing. */
  public line(id: string | string[], interrupt = false): void {
    if (this.multiplayerMode) {
      const list0 = Array.isArray(id) ? id : [id];
      const kept = list0.filter((x) => this.isAllowedInMultiplayer(x));
      if (kept.length === 0) {
        if (interrupt) this.clear();
        return;
      }
      id = kept;
    }
    if (interrupt) this.clear();
    const list = Array.isArray(id) ? id : [id];
    for (let i = 0; i < list.length; i++) {
      let next: string | undefined = list[i];
      const chain = !Array.isArray(id) || i === list.length - 1;
      while (next) {
        this.queue.push(next);
        next = chain ? ANSWERS[next] : undefined;
      }
    }
    if (!this.active) this.startNext();
  }

  public get busy(): boolean {
    return this.active !== null || this.queue.length > 0;
  }

  /** The line on air, so others can react to what is being said. */
  public get current(): string | null {
    return this.active?.id ?? null;
  }

  public clear(): void {
    this.queue = [];
    this.active = null;
    this.holding = 0;
    this.nextNonce++;
    this.audio.stopActiveRadio();
  }

  private startNext(): void {
    const next = this.queue[0];
    if (next && this.multiplayerMode && this.busyWhile?.() && !SCRIPT[next]?.urgent) {
      this.active = null;
      this.holding = 4.5;
      return;
    }
    this.playNext();
  }

  private playNext(): void {
    const id = this.queue.shift();
    if (!id) {
      this.active = null;
      return;
    }
    const entry = SCRIPT[id];
    if (!entry) {
      console.error(`No script line "${id}"`);
      this.startNext();
      return;
    }
    const words = entry.text.split(/\s+/).length;
    const est = Math.max(1.9, Math.min(9.5, words * 0.34 + 1.0));
    const nonce = this.nextNonce++;
    const voiceEnabled = settingsManager.get().radioVoice;
    this.active = {
      nonce,
      id,
      speaker: entry.who,
      text: entry.text,
      ghost: !!entry.ghost,
      remaining: est,
      loading: voiceEnabled,
      loadingElapsed: 0,
    };
    if (voiceEnabled) void this.playLine(nonce, id, est);
  }

  private async playLine(nonce: number, id: string, est: number): Promise<void> {
    const entry = SCRIPT[id];
    const isControl = entry.who === 'CONTROL' && !entry.ghost;
    const still = (): boolean => this.active?.nonce === nonce;
    const dur = await this.audio.playUrlRadioVoice(`./audio/voice/lines/${id}.mp3`, {
      volume: entry.ghost ? 0.84 : isControl ? 0.74 : 0.78,
      urgent: entry.urgent,
      isControl,
      ghost: entry.ghost,
      stillWanted: still,
    });
    if (!still() || !this.active) return;
    this.active.loading = false;
    if (dur !== null) {
      this.active.remaining = dur + (entry.ghost ? 1.1 : 0.85);
      return;
    }
    const slice = this.radioSlices[this.clipIndex % this.radioSlices.length];
    this.clipIndex++;
    await this.audio.playRadioFallback(slice.id, {
      volume: entry.urgent ? 0.34 : 0.24,
      offset: slice.offset,
      maxDuration: Math.min(2.6, est * 0.55),
    });
  }

  public update(dt: number): RadioCaption | null {
    if (this.holding > 0 && !this.active) {
      this.holding -= dt;
      if (this.holding <= 0 || !this.busyWhile?.()) {
        this.holding = 0;
        this.playNext();
      }
    }
    if (!this.active) return null;
    // Pause countdown while fetching/decoding, with a 4.0s timeout so stalled fetches never freeze the queue
    if (this.active.loading) {
      this.active.loadingElapsed += dt;
      if (this.active.loadingElapsed >= 4.0) {
        this.active.loading = false;
      }
    }
    if (!this.active.loading) {
      this.active.remaining -= dt;
      if (this.active.remaining <= 0) this.startNext();
    }
    if (!this.active) return null;
    this.captionOut.speaker = this.active.speaker;
    this.captionOut.text = this.active.text;
    this.captionOut.ghost = this.active.ghost;
    return this.captionOut;
  }
}
