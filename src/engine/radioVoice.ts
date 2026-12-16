import { ANSWERS, SCRIPT } from '../content/script';
import { AudioEngine } from './audio';
import { settingsManager } from './settings';

interface ActiveLine {
  id: string;
  speaker: string;
  text: string;
  ghost: boolean;
  remaining: number;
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

  /** Speak one line, or several in order. `interrupt` cuts off whatever is playing. */
  public line(id: string | string[], interrupt = false): void {
    if (interrupt) this.clear();
    const list = Array.isArray(id) ? id : [id];
    for (let i = 0; i < list.length; i++) {
      let next: string | undefined = list[i];
      // Follow ANSWERS chaining on single calls OR on the final item of an array call (fixes green_tunnel_figure_gone!)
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
    this.audio.stopActiveRadio();
  }

  private startNext(): void {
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
    const est = Math.max(1.9, Math.min(9, words * 0.34 + 1.0));
    this.active = { id, speaker: entry.who, text: entry.text, ghost: !!entry.ghost, remaining: est };
    if (settingsManager.get().radioVoice) void this.playLine(id, est);
  }

  private async playLine(id: string, est: number): Promise<void> {
    const entry = SCRIPT[id];
    const isControl = entry.who === 'CONTROL' && !entry.ghost;
    const still = (): boolean => this.active?.id === id;
    const dur = await this.audio.playUrlRadioVoice(`./audio/voice/lines/${id}.mp3`, {
      volume: entry.ghost ? 0.82 : isControl ? 0.72 : 0.76,
      urgent: entry.urgent,
      isControl,
      ghost: entry.ghost,
      stillWanted: still,
    });
    if (dur !== null) {
      if (this.active && still()) this.active.remaining = dur + (entry.ghost ? 1.1 : 0.45);
      return;
    }
    if (!still()) return;
    const slice = this.radioSlices[this.clipIndex % this.radioSlices.length];
    this.clipIndex++;
    await this.audio.playRadioFallback(slice.id, {
      volume: entry.urgent ? 0.34 : 0.24,
      offset: slice.offset,
      maxDuration: Math.min(2.6, est * 0.55),
    });
  }

  public update(dt: number): { speaker: string; text: string; ghost: boolean } | null {
    if (!this.active) return null;
    this.active.remaining -= dt;
    if (this.active.remaining <= 0) this.startNext();
    return this.active ? { speaker: this.active.speaker, text: this.active.text, ghost: this.active.ghost } : null;
  }
}
