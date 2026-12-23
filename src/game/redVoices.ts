import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';

export interface SayOpts {
  volume?: number;
  /** Lowpass in Hz: what is left of a voice after a door. */
  muffle?: number;
  rate?: number;
  /** Seconds from now. */
  delay?: number;
  ref?: number;
}

interface Sleeper {
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: PannerNode;
  level: number;
}

const cache = new Map<string, Promise<AudioBuffer | null>>();

/** People heard in the room and not on the radio: the men in the beds, the men on the stairs, whoever is behind a door. */
export class HotelVoices {
  private sleepers: Sleeper[] = [];
  private live = new Set<AudioBufferSourceNode>();
  private dead = false;

  constructor(private audio: AudioEngine) {}

  private load(id: string): Promise<AudioBuffer | null> {
    let p = cache.get(id);
    if (!p) {
      const url = `./audio/voice/hotel/${id}.mp3`;
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${url}`))))
        .then((b) => this.audio.getContext()?.decodeAudioData(b) ?? null)
        .catch((e) => {
          console.error('[hotel voices]', e);
          cache.delete(id);
          return null;
        });
      cache.set(id, p);
    }
    return p;
  }

  public preload(ids: string[]): void {
    if (!this.audio.getContext()) return;
    for (const id of ids) void this.load(id);
  }

  /** The tone Control's radio makes before Control speaks, coming from a place. */
  public tone(pos: THREE.Vector3, delay: number): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    const len = 0.26;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const t = i / ctx.sampleRate;
      d[i] = Math.sin(2 * Math.PI * 2525 * t) * 0.2 * Math.min(1, t / 0.008, (len - t) / 0.012);
    }
    this.play(buf, pos, { delay, ref: 2.8 });
  }

  /** Resolves with the clip's length in seconds, or 0 if it could not be played. */
  public async say(id: string, pos: THREE.Vector3, o: SayOpts = {}): Promise<number> {
    const at = pos.clone();
    const buf = await this.load(id);
    return buf ? this.play(buf, at, o) : 0;
  }

  public play(buf: AudioBuffer, pos: THREE.Vector3, o: SayOpts = {}): number {
    const ctx = this.audio.getContext();
    const bus = this.audio.getSfxBus();
    if (!ctx || !bus || this.dead) return 0;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const gain = ctx.createGain();
    gain.gain.value = o.volume ?? 1;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = o.ref ?? 2.2;
    pan.rolloffFactor = 1.2;
    pan.positionX.value = pos.x;
    pan.positionY.value = pos.y;
    pan.positionZ.value = pos.z;
    let node: AudioNode = src;
    if (o.muffle) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.muffle;
      lp.Q.value = 0.5;
      node.connect(lp);
      node = lp;
    }
    node.connect(gain);
    gain.connect(pan);
    pan.connect(bus);
    this.live.add(src);
    src.onended = () => {
      this.live.delete(src);
      pan.disconnect();
    };
    src.start(ctx.currentTime + (o.delay ?? 0));
    return buf.duration / (o.rate ?? 1);
  }

  /** Men asleep at each of these places, none of them in step. */
  public breathe(at: THREE.Vector3[]): void {
    const ctx = this.audio.getContext();
    const bus = this.audio.getSfxBus();
    if (!ctx || !bus || this.sleepers.length || this.dead) return;
    const beds = [0, 1, 2].map((k) => this.breathBuffer(ctx, k));
    at.forEach((p, i) => {
      const src = ctx.createBufferSource();
      src.buffer = beds[i % 3];
      src.loop = true;
      src.playbackRate.value = 0.8 + ((i * 37) % 23) / 60;
      const gain = ctx.createGain();
      const level = 0.22 + ((i * 17) % 9) * 0.03;
      gain.gain.value = 0;
      gain.gain.linearRampToValueAtTime(level, ctx.currentTime + 1.5);
      const pan = ctx.createPanner();
      pan.panningModel = 'equalpower';
      pan.distanceModel = 'inverse';
      pan.refDistance = 1.1;
      pan.rolloffFactor = 1.5;
      pan.positionX.value = p.x;
      pan.positionY.value = p.y;
      pan.positionZ.value = p.z;
      src.connect(gain);
      gain.connect(pan);
      pan.connect(bus);
      src.start(0, (i * 1.7) % src.buffer!.duration);
      this.sleepers.push({ src, gain, pan, level });
    });
  }

  /** `sec` 0 stops every one of them for good, in the same instant. Otherwise they hold it that long. */
  public hold(sec = 0): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const s of this.sleepers) {
      s.gain.gain.cancelScheduledValues(t);
      s.gain.gain.setTargetAtTime(0, t, 0.02);
      if (sec > 0) s.gain.gain.setTargetAtTime(s.level, t + sec, 0.7);
      else s.src.stop(t + 0.3);
    }
    if (sec <= 0) {
      const gone = this.sleepers;
      this.sleepers = [];
      window.setTimeout(() => gone.forEach((s) => s.pan.disconnect()), 600);
    }
  }

  /** In through the nose with a catch in it, a wait, out through the mouth. */
  private breathBuffer(ctx: AudioContext, kind: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = [4.3, 5.1, 4.7][kind];
    const buf = ctx.createBuffer(1, Math.floor(len * rate), rate);
    const d = buf.getChannelData(0);
    let a = 0;
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / rate;
      const n = Math.random() * 2 - 1;
      const u = t / len;
      let env = 0;
      let bright = 0.2;
      if (u < 0.36) {
        const k = u / 0.36;
        env = Math.sin(Math.PI * k) * 0.8;
        bright = 0.34;
        // The snore: a slow flutter in the throat
        if (kind !== 1) env *= 0.5 + 0.5 * Math.pow(Math.abs(Math.sin(Math.PI * t * (kind ? 21 : 27))), 3) * (k > 0.3 ? 1.5 : 0.7);
      } else if (u > 0.46 && u < 0.88) {
        const k = (u - 0.46) / 0.42;
        env = Math.pow(Math.sin(Math.PI * Math.sqrt(k)), 1.4) * 0.62;
        bright = 0.16;
      }
      a += (n - a) * bright;
      b += (a - b) * 0.5;
      d[i] = (a - b * 0.45) * env * 1.5;
    }
    return buf;
  }

  public hush(): void {
    for (const s of this.live) {
      try {
        s.stop();
      } catch {
        // had not started
      }
    }
    this.live.clear();
  }

  public dispose(): void {
    this.dead = true;
    this.hold();
    this.hush();
  }
}
