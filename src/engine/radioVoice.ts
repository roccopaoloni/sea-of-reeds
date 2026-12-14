import { AudioEngine } from './audio';
import { settingsManager } from './settings';

export interface RadioCall {
  id: string;
  speaker: 'CONTROL' | 'SUBJECT';
  text: string;
  urgent?: boolean;
  durationSec?: number;
  fallbackOnly?: boolean;
}

/**
 * 1974 Foundation / NASA Mission Control analog tether-radio voice player.
 * Plays exact spoken voice files (`public/audio/voice/lines/<id>.mp3|.ogg|.wav`)
 * routed through a real Web Audio 1969 analog radio DSP chain (carbon-mic bandpass,
 * warm saturation, recorded static floor, and NASA Quindar carrier tones).
 */
export class RadioVoiceEngine {
  private audio: AudioEngine;
  private queue: RadioCall[] = [];
  private active: { id: string; speaker: string; text: string; remaining: number } | null = null;
  private clipIndex = 0;

  private readonly radioSlices: Array<{ id: 'voice_nasa_1' | 'voice_nasa_2'; offset: number }> = [
    { id: 'voice_nasa_1', offset: 1.4 },
    { id: 'voice_nasa_2', offset: 2.2 },
    { id: 'voice_nasa_1', offset: 8.6 },
    { id: 'voice_nasa_2', offset: 9.4 },
  ];

  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  public say(call: RadioCall, interrupt = false): void {
    if (interrupt) this.clear();
    this.queue.push(call);
    if (!this.active) this.startNext();
  }

  public saySequence(calls: RadioCall[], interrupt = false): void {
    if (interrupt) this.clear();
    for (const c of calls) this.queue.push(c);
    if (!this.active) this.startNext();
  }

  public clear(): void {
    this.queue = [];
    this.active = null;
    this.audio.stopActiveRadio();
  }

  private startNext(): void {
    const next = this.queue.shift();
    if (!next) {
      this.active = null;
      return;
    }

    const s = settingsManager.get();
    const wordCount = next.text.split(/\s+/).length;
    const estDur = next.durationSec ?? Math.max(2.6, Math.min(6.2, wordCount * 0.36 + 1.2));
    this.active = {
      id: next.id,
      speaker: next.speaker,
      text: next.text,
      remaining: estDur,
    };

    if (!s.radioVoice) return;
    void this.playLine(next, estDur);
  }

  private async playLine(call: RadioCall, fallbackDur: number): Promise<void> {
    const isControl = call.speaker === 'CONTROL';
    if (!call.fallbackOnly) {
      // Allow custom drop-in .wav/.ogg (e.g. Chatterbox or live mic) to override built-in .mp3 fallbacks
      for (const ext of ['wav', 'ogg', 'mp3']) {
        const dur = await this.audio.playUrlRadioVoice(`./audio/voice/lines/${call.id}.${ext}`, {
          volume: isControl ? 0.72 : 0.76,
          urgent: call.urgent,
          isControl,
        });
        if (dur !== null) {
          if (this.active && this.active.id === call.id) {
            this.active.remaining = dur + 0.55;
          }
          return;
        }
      }
    }

    // Fallback to muffled NASA Mission Control radio clip if line file missing
    const slice = this.radioSlices[this.clipIndex % this.radioSlices.length];
    this.clipIndex++;
    await this.audio.playRadioFallback(slice.id, {
      volume: call.urgent ? 0.34 : 0.24,
      offset: slice.offset,
      maxDuration: Math.min(2.6, fallbackDur * 0.55),
    });
  }

  public update(dt: number): { speaker: string; text: string } | null {
    if (!this.active) return null;
    this.active.remaining -= dt;
    if (this.active.remaining <= 0) {
      this.startNext();
    }
    return this.active ? { speaker: this.active.speaker, text: this.active.text } : null;
  }
}
