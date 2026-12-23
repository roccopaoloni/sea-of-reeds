import { ANSWERS, COOP_ALWAYS, COOP_ESSENTIAL, SCRIPT } from '../content/script';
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

  /** Essential lines already heard to the end this session. Nobody needs a rule explained twice. */
  private heard = new Set<string>();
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

  /** With others on the line: essential lines only, once each, and wait for people to finish talking. */
  public setMultiplayerMode(enabled: boolean): void {
    if (this.multiplayerMode === enabled) return;
    this.multiplayerMode = enabled;
    this.heard.clear();
    if (enabled) this.clear();
  }

  private isAllowed(id: string): boolean {
    if (!this.multiplayerMode || COOP_ALWAYS.test(id)) return true;
    return COOP_ESSENTIAL.has(id) && !this.heard.has(id);
  }

  /**
   * Speak one line, or several in order. `interrupt` cuts off whatever is playing.
   * Returns false if nothing will be said, in which case whatever is playing carries on.
   */
  public line(id: string | string[], interrupt = false): boolean {
    const list = Array.isArray(id) ? id : [id];
    const wanted: string[] = [];
    for (const first of list) {
      let next: string | undefined = first;
      while (next) {
        if (this.isAllowed(next)) wanted.push(next);
        // An answer can matter when the line it answers does not
        next = !Array.isArray(id) || first === list[list.length - 1] ? ANSWERS[next] : undefined;
      }
    }
    if (wanted.length === 0) return false;
    if (interrupt) this.clear();
    this.queue.push(...wanted);
    if (!this.active) this.startNext();
    return true;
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
      if (this.active.remaining <= 0) {
        this.heard.add(this.active.id);
        this.startNext();
      }
    }
    if (!this.active) return null;
    this.captionOut.speaker = this.active.speaker;
    this.captionOut.text = this.active.text;
    this.captionOut.ghost = this.active.ghost;
    return this.captionOut;
  }
}
