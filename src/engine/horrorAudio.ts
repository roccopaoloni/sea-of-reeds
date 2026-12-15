import * as THREE from 'three';
import { AudioEngine, SoundId } from './audio';

export type AcousticSpace = 'plains' | 'shaft' | 'concrete' | 'house' | 'tower' | 'chamber' | 'throat' | 'annex' | 'dead';

interface SpaceSpec {
  seconds: number;
  decay: number;
  lowpass: number;
  wet: number;
  predelay: number;
  /** Discrete early slaps (s, gain): what makes a corridor a corridor. */
  taps: Array<[number, number]>;
}

const SPACES: Record<AcousticSpace, SpaceSpec> = {
  plains: { seconds: 2.6, decay: 5.5, lowpass: 1500, wet: 0.1, predelay: 0.09, taps: [[0.31, 0.12]] },
  shaft: { seconds: 3.4, decay: 2.4, lowpass: 1900, wet: 0.42, predelay: 0.02, taps: [[0.05, 0.4], [0.11, 0.3], [0.19, 0.2]] },
  concrete: { seconds: 2.8, decay: 2.6, lowpass: 3400, wet: 0.38, predelay: 0.012, taps: [[0.021, 0.5], [0.048, 0.4], [0.102, 0.28]] },
  house: { seconds: 0.7, decay: 5, lowpass: 2400, wet: 0.2, predelay: 0.006, taps: [[0.011, 0.5], [0.019, 0.3]] },
  tower: { seconds: 2.0, decay: 3.2, lowpass: 4200, wet: 0.26, predelay: 0.016, taps: [[0.03, 0.4], [0.07, 0.25]] },
  chamber: { seconds: 6.5, decay: 1.7, lowpass: 2600, wet: 0.55, predelay: 0.04, taps: [[0.08, 0.35], [0.17, 0.3]] },
  throat: { seconds: 0.5, decay: 4, lowpass: 620, wet: 0.5, predelay: 0.002, taps: [[0.007, 0.6], [0.013, 0.5]] },
  annex: { seconds: 0.9, decay: 4.5, lowpass: 2800, wet: 0.17, predelay: 0.008, taps: [[0.014, 0.4]] },
  dead: { seconds: 0.1, decay: 9, lowpass: 800, wet: 0, predelay: 0, taps: [] },
};

/**
 * The half of the soundscape that isn't a recording: the room every sound happens in, a bed of dread that is
 * felt before it is heard, and the things that happen just behind you.
 */
export class HorrorAudio {
  private ready = false;
  private convA!: ConvolverNode;
  private convB!: ConvolverNode;
  private wetA!: GainNode;
  private wetB!: GainNode;
  private useA = false;
  private space: AcousticSpace | null = null;
  private pendingSpace: AcousticSpace = 'annex';
  private irCache = new Map<AcousticSpace, AudioBuffer>();

  private bedLow!: GainNode;
  private bedHigh!: GainNode;
  private bedAir!: GainNode;
  private airFilter!: BiquadFilterNode;
  private duckUntil = 0;
  private noise!: AudioBuffer;

  constructor(private audio: AudioEngine) {}

  private init(): boolean {
    if (this.ready) return true;
    const ctx = this.audio.getContext();
    const sfx = this.audio.getSfxBus();
    const master = this.audio.getMasterBus();
    const amb = this.audio.getAmbienceBus();
    if (!ctx || !sfx || !master || !amb) return false;
    this.ready = true;

    this.convA = ctx.createConvolver();
    this.convB = ctx.createConvolver();
    this.wetA = ctx.createGain();
    this.wetB = ctx.createGain();
    this.wetA.gain.value = 0;
    this.wetB.gain.value = 0;
    sfx.connect(this.convA);
    sfx.connect(this.convB);
    this.convA.connect(this.wetA);
    this.convB.connect(this.wetB);
    this.wetA.connect(master);
    this.wetB.connect(master);

    const len = ctx.sampleRate * 4;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    // Bed 1: four detuned lows that beat against each other at the rate of slow breathing
    this.bedLow = ctx.createGain();
    this.bedLow.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 170;
    lp.Q.value = 2.2;
    for (const f of [36.7, 36.95, 55.4, 58.3]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.22;
      o.connect(g);
      g.connect(lp);
      o.start();
    }
    lp.connect(this.bedLow);
    this.bedLow.connect(amb);

    // Bed 2: a cluster at the edge of hearing. You notice it when it stops.
    this.bedHigh = ctx.createGain();
    this.bedHigh.gain.value = 0;
    [2093, 2117, 2217, 3136, 3171].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.05;
      const l = ctx.createOscillator();
      l.frequency.value = 0.07 + i * 0.043;
      const lg = ctx.createGain();
      lg.gain.value = 0.045;
      l.connect(lg);
      lg.connect(g.gain);
      o.connect(g);
      g.connect(this.bedHigh);
      o.start();
      l.start();
    });
    this.bedHigh.connect(amb);

    // Bed 3: breath. Not yours.
    this.bedAir = ctx.createGain();
    this.bedAir.gain.value = 0;
    const ns = ctx.createBufferSource();
    ns.buffer = this.noise;
    ns.loop = true;
    this.airFilter = ctx.createBiquadFilter();
    this.airFilter.type = 'bandpass';
    this.airFilter.frequency.value = 460;
    this.airFilter.Q.value = 1.5;
    const bl = ctx.createOscillator();
    bl.frequency.value = 0.21;
    const blg = ctx.createGain();
    blg.gain.value = 190;
    bl.connect(blg);
    blg.connect(this.airFilter.frequency);
    const am = ctx.createGain();
    am.gain.value = 0.5;
    const alg = ctx.createGain();
    alg.gain.value = 0.5;
    bl.connect(alg);
    alg.connect(am.gain);
    ns.connect(this.airFilter);
    this.airFilter.connect(am);
    am.connect(this.bedAir);
    this.bedAir.connect(amb);
    ns.start();
    bl.start();

    this.applySpace(this.pendingSpace);
    return true;
  }

  private impulse(id: AcousticSpace): AudioBuffer {
    const hit = this.irCache.get(id);
    if (hit) return hit;
    const ctx = this.audio.getContext()!;
    const s = SPACES[id];
    const n = Math.max(64, Math.floor(ctx.sampleRate * s.seconds));
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    const a = Math.exp((-2 * Math.PI * s.lowpass) / ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let y = 0;
      const pre = Math.floor(s.predelay * ctx.sampleRate);
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / ctx.sampleRate;
        y = y * a + (Math.random() * 2 - 1) * (1 - a);
        d[i] = y * Math.exp(-t * s.decay) * 3.2;
      }
      for (const [t, g] of s.taps) {
        const k = Math.floor((t + c * 0.0023) * ctx.sampleRate);
        for (let j = 0; j < 90 && k + j < n; j++) d[k + j] += (Math.random() * 2 - 1) * g * Math.exp(-j / 22);
      }
    }
    this.irCache.set(id, buf);
    return buf;
  }

  public setSpace(id: AcousticSpace): void {
    if (this.pendingSpace === id && this.space === id) return;
    this.pendingSpace = id;
    if (this.init()) this.applySpace(id);
  }

  private applySpace(id: AcousticSpace): void {
    if (this.space === id) return;
    this.space = id;
    const ctx = this.audio.getContext()!;
    const now = ctx.currentTime;
    this.useA = !this.useA;
    const inc = this.useA ? this.convA : this.convB;
    const incW = this.useA ? this.wetA : this.wetB;
    const outW = this.useA ? this.wetB : this.wetA;
    inc.buffer = this.impulse(id);
    incW.gain.setTargetAtTime(SPACES[id].wet, now, 0.25);
    outW.gain.setTargetAtTime(0, now, 0.35);
  }

  /** Drop every bed and loop to nothing for `sec`. Silence is the loudest thing this engine can do. */
  public holdBreath(sec: number): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    this.duckUntil = ctx.currentTime + sec;
    this.audio.duckAmbience(sec);
  }

  public update(dread: number, breathing: number): void {
    if (!this.init()) return;
    const ctx = this.audio.getContext()!;
    const now = ctx.currentTime;
    const ducked = now < this.duckUntil ? 0 : 1;
    const d = THREE.MathUtils.clamp(dread, 0, 1);
    this.bedLow.gain.setTargetAtTime(ducked * (0.02 + d * d * 0.5), now, 0.5);
    this.bedHigh.gain.setTargetAtTime(ducked * Math.max(0, d - 0.3) * 0.16, now, 1.2);
    this.bedAir.gain.setTargetAtTime(ducked * breathing * 0.5, now, 0.5);
  }

  private out(gain: number, pos?: THREE.Vector3, pan = 0): GainNode | null {
    if (!this.init()) return null;
    const ctx = this.audio.getContext()!;
    const sfx = this.audio.getSfxBus()!;
    const g = ctx.createGain();
    g.gain.value = gain;
    if (pos) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 2;
      p.rolloffFactor = 1.1;
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
      g.connect(p);
      p.connect(sfx);
    } else if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(sfx);
    } else {
      g.connect(sfx);
    }
    return g;
  }

  private noiseBurst(dest: AudioNode, t: number, dur: number, amp: number, type: BiquadFilterType, f0: number, f1: number, q = 0.8): void {
    const ctx = this.audio.getContext()!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + Math.min(0.02, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random() * 3);
    s.stop(t + dur + 0.05);
  }

  /** Bowed-metal cluster. Short, ugly, over before you can place it. */
  public stinger(power = 1, dur = 1.6): void {
    const o = this.out(0.34 * power);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const now = ctx.currentTime;
    const sh = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 128) - 1) * 4);
    sh.curve = curve;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + dur);
    bp.Q.value = 0.7;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.5, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const root = 233 * (0.92 + Math.random() * 0.2);
    for (const r of [1, 1.06, 1.414, 1.498, 2.03, 2.14, 2.83, 3.01]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(root * r * 1.02, now);
      osc.frequency.linearRampToValueAtTime(root * r * (0.94 + Math.random() * 0.14), now + dur);
      const v = ctx.createOscillator();
      v.frequency.value = 5 + Math.random() * 5;
      const vg = ctx.createGain();
      vg.gain.value = 9;
      v.connect(vg);
      vg.connect(osc.detune);
      const g = ctx.createGain();
      g.gain.value = 0.11;
      osc.connect(g);
      g.connect(sh);
      osc.start(now);
      v.start(now);
      osc.stop(now + dur);
      v.stop(now + dur);
    }
    sh.connect(bp);
    bp.connect(env);
    env.connect(o);
    this.noiseBurst(o, now, 0.16, 1.1, 'highpass', 1200, 400);
  }

  /** Someone moving through reeds. */
  public rustle(pos: THREE.Vector3, power = 1): void {
    const o = this.out(0.5 * power, pos);
    if (!o) return;
    const t = this.audio.getContext()!.currentTime;
    for (let i = 0; i < 7; i++) {
      this.noiseBurst(o, t + i * 0.055 + Math.random() * 0.05, 0.10 + Math.random() * 0.13, 0.35 + Math.random() * 0.5, 'bandpass', 2400 + Math.random() * 3400, 1700, 1.1);
    }
  }

  /** One breath, at your ear. pan -1..1. */
  public breath(pan: number, power = 1, inhale = false): void {
    const o = this.out(0.9 * power, undefined, pan);
    if (!o) return;
    const t = this.audio.getContext()!.currentTime;
    if (inhale) {
      this.noiseBurst(o, t, 0.95, 0.22, 'bandpass', 700, 1900, 1.8);
    } else {
      this.noiseBurst(o, t, 1.35, 0.34, 'bandpass', 1250, 380, 1.6);
      this.noiseBurst(o, t + 0.05, 1.1, 0.12, 'bandpass', 2900, 1400, 2.4);
    }
  }

  public knock(pos: THREE.Vector3, count = 3, gap = 0.42): void {
    const o = this.out(1.1, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * gap;
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(62, t + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(o);
      osc.start(t);
      osc.stop(t + 0.2);
      this.noiseBurst(o, t, 0.05, 0.6, 'bandpass', 900, 500, 1.2);
    }
  }

  /** A child, humming something. The tune never resolves. */
  public childHum(pos: THREE.Vector3, power = 1): void {
    const o = this.out(0.22 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const notes = [0, 3, 2, 0, -2, 0, 3, 5, 3, 2];
    const lens = [0.5, 0.5, 0.5, 0.9, 0.5, 0.5, 0.5, 0.9, 0.5, 1.3];
    let t = ctx.currentTime + 0.05;
    notes.forEach((n, i) => {
      const f = 392 * Math.pow(2, n / 12) * (0.985 + Math.random() * 0.02);
      for (const [mul, amp] of [[1, 0.5], [2, 0.1], [3, 0.05]] as const) {
        const osc = ctx.createOscillator();
        osc.type = mul === 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f * mul * 0.97, t);
        osc.frequency.linearRampToValueAtTime(f * mul, t + 0.09);
        const vib = ctx.createOscillator();
        vib.frequency.value = 5.4;
        const vg = ctx.createGain();
        vg.gain.value = 14;
        vib.connect(vg);
        vg.connect(osc.detune);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.08);
        g.gain.setValueAtTime(amp, t + lens[i] * 0.7);
        g.gain.linearRampToValueAtTime(0.0001, t + lens[i]);
        osc.connect(g);
        g.connect(o);
        osc.start(t);
        vib.start(t);
        osc.stop(t + lens[i] + 0.05);
        vib.stop(t + lens[i] + 0.05);
      }
      t += lens[i] * 0.95;
    });
  }

  /** Four bars of a hymn from a world that has only the one. Formant-filtered saws through bad tape. */
  public hymn(opts: { pos?: THREE.Vector3; power?: number; slow?: number; detune?: number } = {}): number {
    const o = this.out(0.3 * (opts.power ?? 1), opts.pos);
    if (!o) return 0;
    const ctx = this.audio.getContext()!;
    const slow = opts.slow ?? 1;
    const chords = [[0, 7, 12, 16], [-2, 5, 10, 14], [-4, 3, 8, 12], [-5, 2, 7, 11], [0, 7, 12, 15]];
    const vowels = [[700, 1150], [420, 820], [520, 1600], [420, 820], [620, 1050]];
    const beat = 1.55 * slow;
    const t0 = ctx.currentTime + 0.05;
    const wow = ctx.createOscillator();
    wow.frequency.value = 0.6;
    const wg = ctx.createGain();
    wg.gain.value = 22;
    wow.connect(wg);
    wow.start(t0);
    wow.stop(t0 + beat * chords.length + 0.5);
    chords.forEach((ch, i) => {
      const t = t0 + i * beat;
      for (const [k, v] of vowels[i].entries()) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = v;
        bp.Q.value = 5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(k === 0 ? 0.55 : 0.3, t + beat * 0.25);
        g.gain.setValueAtTime(k === 0 ? 0.55 : 0.3, t + beat * 0.75);
        g.gain.linearRampToValueAtTime(0.0001, t + beat * 1.08);
        bp.connect(g);
        g.connect(o);
        for (const n of ch) {
          for (const det of [-9, 8]) {
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.value = 146.8 * Math.pow(2, n / 12);
            osc.detune.value = det + (opts.detune ?? 0);
            wg.connect(osc.detune);
            const og = ctx.createGain();
            og.gain.value = 0.13;
            osc.connect(og);
            og.connect(bp);
            osc.start(t);
            osc.stop(t + beat * 1.15);
          }
        }
      }
    });
    return beat * chords.length;
  }

  /** Land camera: bulb, mirror slap, then the motor pushing the print out. */
  public cameraShot(): void {
    const o = this.out(0.8);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    this.noiseBurst(o, t, 0.05, 1.0, 'highpass', 2600, 1300);
    this.noiseBurst(o, t + 0.055, 0.09, 0.7, 'bandpass', 900, 420, 1.2);
    const m = ctx.createOscillator();
    m.type = 'sawtooth';
    m.frequency.setValueAtTime(118, t + 0.22);
    m.frequency.linearRampToValueAtTime(142, t + 0.85);
    const mf = ctx.createBiquadFilter();
    mf.type = 'bandpass';
    mf.frequency.value = 1150;
    mf.Q.value = 1.4;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.0001, t + 0.2);
    mg.gain.linearRampToValueAtTime(0.26, t + 0.25);
    mg.gain.setValueAtTime(0.26, t + 0.82);
    mg.gain.linearRampToValueAtTime(0.0001, t + 0.9);
    m.connect(mf);
    mf.connect(mg);
    mg.connect(o);
    m.start(t + 0.2);
    m.stop(t + 0.95);
    // Capacitor whining back up
    const c = ctx.createOscillator();
    c.frequency.setValueAtTime(2300, t + 0.3);
    c.frequency.exponentialRampToValueAtTime(9400, t + 2.4);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.012, t + 0.3);
    cg.gain.linearRampToValueAtTime(0.0001, t + 2.5);
    c.connect(cg);
    cg.connect(o);
    c.start(t + 0.3);
    c.stop(t + 2.55);
  }

  /** Any recorded sound, backwards. */
  public async reversed(id: SoundId, opts: { volume: number; rate?: number; pos?: THREE.Vector3 }): Promise<void> {
    const o = this.out(opts.volume, opts.pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const src = await this.audio.getBuffer(id);
    if (!src) return;
    const rev = ctx.createBuffer(1, src.length, src.sampleRate);
    const a = src.getChannelData(0);
    const b = rev.getChannelData(0);
    for (let i = 0; i < a.length; i++) b[i] = a[a.length - 1 - i];
    const s = ctx.createBufferSource();
    s.buffer = rev;
    s.playbackRate.value = opts.rate ?? 1;
    s.connect(o);
    s.start();
  }

  /** Wet organic swallow / peristalsis. */
  public swallow(power = 1): void {
    const o = this.out(0.9 * power);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    for (let i = 0; i < 9; i++) {
      const tt = t + i * 0.07 + Math.random() * 0.05;
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(90 + Math.random() * 130, tt);
      osc.frequency.exponentialRampToValueAtTime(260 + Math.random() * 320, tt + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.26, tt + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, tt + 0.09);
      osc.connect(g);
      g.connect(o);
      osc.start(tt);
      osc.stop(tt + 0.1);
    }
    this.noiseBurst(o, t, 0.8, 0.6, 'lowpass', 900, 140, 0.9);
  }
}
