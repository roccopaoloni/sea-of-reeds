import * as THREE from 'three';
import { AudioEngine, SoundId } from './audio';
import { settingsManager } from './settings';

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
  plains: { seconds: 1.8, decay: 5.5, lowpass: 1500, wet: 0.1, predelay: 0.09, taps: [[0.31, 0.12]] },
  shaft: { seconds: 2.3, decay: 2.4, lowpass: 1900, wet: 0.42, predelay: 0.02, taps: [[0.05, 0.4], [0.11, 0.3], [0.19, 0.2]] },
  concrete: { seconds: 2.1, decay: 2.6, lowpass: 3400, wet: 0.38, predelay: 0.012, taps: [[0.021, 0.5], [0.048, 0.4], [0.102, 0.28]] },
  house: { seconds: 0.65, decay: 5, lowpass: 2400, wet: 0.2, predelay: 0.006, taps: [[0.011, 0.5], [0.019, 0.3]] },
  tower: { seconds: 1.6, decay: 3.2, lowpass: 4200, wet: 0.26, predelay: 0.016, taps: [[0.03, 0.4], [0.07, 0.25]] },
  chamber: { seconds: 2.8, decay: 1.8, lowpass: 2600, wet: 0.52, predelay: 0.04, taps: [[0.08, 0.35], [0.17, 0.3], [0.29, 0.22]] },
  throat: { seconds: 0.45, decay: 4, lowpass: 620, wet: 0.5, predelay: 0.002, taps: [[0.007, 0.6], [0.013, 0.5]] },
  annex: { seconds: 0.8, decay: 4.5, lowpass: 2800, wet: 0.17, predelay: 0.008, taps: [[0.014, 0.4]] },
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
  private convAConnected = false;
  private convBConnected = false;
  private convDisconnectTimer: number | null = null;
  private useA = false;
  private space: AcousticSpace | null = null;
  private pendingSpace: AcousticSpace = 'annex';
  private irCache = new Map<AcousticSpace, AudioBuffer>();
  private reversedCache = new Map<SoundId, AudioBuffer>();

  private bedLow!: GainNode;
  private bedHigh!: GainNode;
  private bedAir!: GainNode;
  private bedStatic!: GainNode;
  private staticFilter!: BiquadFilterNode;
  private airFilter!: BiquadFilterNode;
  private duckUntil = 0;
  private noise!: AudioBuffer;
  private stingerCurve: Float32Array | null = null;
  private lastBedLow = -1;
  private lastBedHigh = -1;
  private lastBedAir = -1;
  private lastBedStatic = -1;

  public get lastHeartbeatTime(): number {
    return this.audio.lastHeartbeatTime;
  }

  public get onHeartbeat(): (() => void) | undefined {
    return this.audio.onHeartbeat;
  }

  public set onHeartbeat(cb: (() => void) | undefined) {
    this.audio.onHeartbeat = cb;
  }

  constructor(private audio: AudioEngine) {}

  private init(): boolean {
    if (this.ready) return true;
    const ctx = this.audio.getContext();
    const sfx = this.audio.getSfxBus();
    const drySfx = this.audio.getDrySfxBus();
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
    this.convA.connect(this.wetA);
    this.convB.connect(this.wetB);
    this.wetA.connect(drySfx ?? master);
    this.wetB.connect(drySfx ?? master);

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

    // Bed 2: soft bandpassed analog tape hiss / cold room air (replaces piercing 2-3kHz sine cluster)
    this.bedHigh = ctx.createGain();
    this.bedHigh.gain.value = 0;
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = this.noise;
    hissSrc.loop = true;
    const hissBp = ctx.createBiquadFilter();
    hissBp.type = 'bandpass';
    hissBp.frequency.value = 1750;
    hissBp.Q.value = 0.9;
    const hissLp = ctx.createBiquadFilter();
    hissLp.type = 'lowpass';
    hissLp.frequency.value = 3400;
    const hissDrift = ctx.createOscillator();
    hissDrift.type = 'sine';
    hissDrift.frequency.value = 0.09;
    const hissDriftG = ctx.createGain();
    hissDriftG.gain.value = 260;
    hissDrift.connect(hissDriftG);
    hissDriftG.connect(hissBp.frequency);
    const hissTrim = ctx.createGain();
    hissTrim.gain.value = 0.26;
    hissSrc.connect(hissBp);
    hissBp.connect(hissLp);
    hissLp.connect(hissTrim);
    hissTrim.connect(this.bedHigh);
    this.bedHigh.connect(amb);
    hissSrc.start();
    hissDrift.start();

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

    // Bed 4: Silent Hill / Signalis diegetic 1974 tether-radio proximity static (no piercing 1085Hz sine, routed via ambience bus!)
    this.bedStatic = ctx.createGain();
    this.bedStatic.gain.value = 0;
    const stSrc = ctx.createBufferSource();
    stSrc.buffer = this.noise;
    stSrc.loop = true;
    this.staticFilter = ctx.createBiquadFilter();
    this.staticFilter.type = 'bandpass';
    this.staticFilter.frequency.value = 1650;
    this.staticFilter.Q.value = 2.2;
    const stLp = ctx.createBiquadFilter();
    stLp.type = 'lowpass';
    stLp.frequency.value = 3100;
    stSrc.connect(this.staticFilter);
    this.staticFilter.connect(stLp);
    stLp.connect(this.bedStatic);
    this.bedStatic.connect(amb);
    stSrc.start();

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
    const sfx = this.audio.getSfxBus()!;
    const now = ctx.currentTime;

    // In Potato Mode or 'dead' space, disconnect heavy stereo FFT convolvers completely!
    if (settingsManager.get().potatoMode || id === 'dead') {
      this.wetA.gain.setTargetAtTime(0, now, 0.2);
      this.wetB.gain.setTargetAtTime(0, now, 0.2);
      try {
        if (this.convAConnected) {
          sfx.disconnect(this.convA);
          this.convAConnected = false;
        }
        if (this.convBConnected) {
          sfx.disconnect(this.convB);
          this.convBConnected = false;
        }
      } catch {
        // ignore
      }
      return;
    }

    this.useA = !this.useA;
    const inc = this.useA ? this.convA : this.convB;
    const out = this.useA ? this.convB : this.convA;
    const incW = this.useA ? this.wetA : this.wetB;
    const outW = this.useA ? this.wetB : this.wetA;

    if (this.useA && !this.convAConnected) {
      sfx.connect(this.convA);
      this.convAConnected = true;
    } else if (!this.useA && !this.convBConnected) {
      sfx.connect(this.convB);
      this.convBConnected = true;
    }
    inc.buffer = this.impulse(id);
    incW.gain.setTargetAtTime(SPACES[id].wet, now, 0.25);
    outW.gain.setTargetAtTime(0, now, 0.3);

    if (this.convDisconnectTimer !== null) window.clearTimeout(this.convDisconnectTimer);
    const disconnectA = !this.useA;
    this.convDisconnectTimer = window.setTimeout(() => {
      this.convDisconnectTimer = null;
      try {
        if (disconnectA && this.convAConnected && !this.useA) {
          sfx.disconnect(out);
          this.convAConnected = false;
        } else if (!disconnectA && this.convBConnected && this.useA) {
          sfx.disconnect(out);
          this.convBConnected = false;
        }
      } catch {
        // ignore if already disconnected
      }
    }, 1400);
  }

  /** Drop every bed and loop to nothing for `sec`. Silence is the loudest thing this engine can do. */
  public holdBreath(sec: number): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    this.duckUntil = ctx.currentTime + sec;
    this.audio.duckAmbience(sec);
  }

  public update(dread: number, breathing: number, proximityStatic = 0): void {
    if (!this.init()) return;
    const ctx = this.audio.getContext()!;
    const now = ctx.currentTime;
    const ducked = now < this.duckUntil ? 0 : 1;
    const d = THREE.MathUtils.clamp(dread, 0, 1);
    const prox = THREE.MathUtils.clamp(proximityStatic, 0, 1);
    const lowTarget = ducked * (0.015 + d * d * 0.5);
    const highTarget = ducked * Math.max(0, d - 0.3) * 0.16;
    const airTarget = ducked * breathing * 0.5;
    // Diegetic radio static cracks and swells as anomalies/entities draw close — snaps silent during holdBreath!
    const staticTarget = ducked * (prox * prox * 0.15 + Math.max(0, d - 0.55) * 0.045);

    if (Math.abs(lowTarget - this.lastBedLow) > 0.002) {
      this.lastBedLow = lowTarget;
      this.bedLow.gain.setTargetAtTime(lowTarget, now, 0.5);
    }
    if (Math.abs(highTarget - this.lastBedHigh) > 0.002) {
      this.lastBedHigh = highTarget;
      this.bedHigh.gain.setTargetAtTime(highTarget, now, 1.2);
    }
    if (Math.abs(airTarget - this.lastBedAir) > 0.002) {
      this.lastBedAir = airTarget;
      this.bedAir.gain.setTargetAtTime(airTarget, now, 0.5);
    }
    if (Math.abs(staticTarget - this.lastBedStatic) > 0.0015) {
      this.lastBedStatic = staticTarget;
      this.bedStatic.gain.setTargetAtTime(staticTarget, now, 0.12);
      this.staticFilter.frequency.setTargetAtTime(1400 + prox * 1700, now, 0.15);
    }
  }

  private out(
    gain: number,
    pos?: THREE.Vector3,
    pan = 0,
    intimate = false,
    dry = false,
    ttlSec = 5.5
  ): GainNode | null {
    if (!this.init()) return null;
    const ctx = this.audio.getContext()!;
    // Dry sounds route through the SFX volume bus (bypassing room reverb while obeying user SFX volume!)
    const bus = dry ? (this.audio.getDrySfxBus() ?? this.audio.getSfxBus()!) : this.audio.getSfxBus()!;
    const g = ctx.createGain();
    g.gain.value = gain;
    let panNode: AudioNode | null = null;
    if (pos) {
      const p = ctx.createPanner();
      p.panningModel = intimate && !settingsManager.get().potatoMode ? 'HRTF' : 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 2;
      p.rolloffFactor = 1.1;
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
      g.connect(p);
      p.connect(bus);
      panNode = p;
    } else if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(bus);
      panNode = p;
    } else {
      g.connect(bus);
    }
    window.setTimeout(() => {
      try {
        g.disconnect();
        panNode?.disconnect();
      } catch {
        // ignore
      }
    }, Math.max(600, Math.round((ttlSec + 0.5) * 1000)));
    return g;
  }

  private getStingerCurve(): Float32Array {
    if (this.stingerCurve) return this.stingerCurve;
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 128) - 1) * 4);
    this.stingerCurve = curve;
    return curve;
  }

  private noiseBurst(dest: AudioNode, t: number, dur: number, amp: number, type: BiquadFilterType, f0: number, f1: number, q = 0.8): void {
    const ctx = this.audio.getContext()!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true; // Prevents EOF hard-cutoff clicks on >1s bursts!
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
    s.onended = () => {
      try {
        s.disconnect();
        f.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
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
    sh.curve = this.getStingerCurve() as Float32Array<ArrayBuffer>;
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

  /** One breath, bone-dry at your ear (bypasses room reverb for claustrophobic intimacy!). pan -1..1. */
  public breath(pan: number, power = 1, inhale = false): void {
    const o = this.out(0.82 * power, undefined, pan, false, true);
    if (!o) return;
    const t = this.audio.getContext()!.currentTime;
    if (inhale) {
      this.noiseBurst(o, t, 0.95, 0.24, 'bandpass', 700, 1900, 1.8);
    } else {
      this.noiseBurst(o, t, 1.35, 0.36, 'bandpass', 1250, 380, 1.6);
      this.noiseBurst(o, t + 0.05, 1.1, 0.14, 'bandpass', 2900, 1400, 2.4);
    }
  }

  /** Something the size of a building, breathing. Slow swells, loud enough to walk under. */
  public colossusBreath(sec: number, pos: THREE.Vector3): void {
    const o = this.out(1.5, pos, 0, false, false, sec + 2);
    if (!o) return;
    const t0 = this.audio.getContext()!.currentTime;
    const each = 3.5;
    for (let t = 0; t < sec - 0.6; t += each) {
      const out = Math.min(2.5, sec - t);
      this.noiseBurst(o, t0 + t, out, 1.5, 'lowpass', 520, 130, 0.7);
      this.noiseBurst(o, t0 + t + 0.1, out * 0.8, 0.4, 'bandpass', 900, 260, 1.4);
      if (t + each < sec) this.noiseBurst(o, t0 + t + 2.5, 0.9, 0.5, 'bandpass', 220, 520, 1.2);
    }
  }

  /** The breath going in, and stopping. The only warning anybody gets. */
  public colossusInhale(pos: THREE.Vector3): void {
    const o = this.out(1.7, pos);
    if (!o) return;
    const t = this.audio.getContext()!.currentTime;
    this.noiseBurst(o, t, 1.15, 1.2, 'bandpass', 180, 1250, 1.1);
    this.noiseBurst(o, t + 0.35, 0.8, 0.5, 'highpass', 900, 3200, 0.8);
  }

  /** Steel cable taking weight: a groan, and one ratchet tooth. */
  public cableStrain(pos: THREE.Vector3, power = 1): void {
    const o = this.out(0.7 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(58 + Math.random() * 14, t);
    osc.frequency.linearRampToValueAtTime(82 + Math.random() * 20, t + 0.34);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    osc.connect(g);
    g.connect(o);
    osc.start(t);
    osc.stop(t + 0.42);
    this.noiseBurst(o, t + 0.36, 0.05, 1.1, 'bandpass', 2600, 1500, 3);
    this.noiseBurst(o, t + 0.36, 0.12, 0.8, 'lowpass', 420, 150, 1);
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

  /** Distant breathy child-like whisper resonance in the dark — eerie formant-filtered air, never chiptune melody. */
  public childHum(pos: THREE.Vector3, power = 1): void {
    const o = this.out(0.28 * power, pos, 0, false, false, 7.2);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t0 = ctx.currentTime + 0.05;
    // Three uneven breathy formant phrases that drift slightly flat like air across a hollow doorway
    const phrases: Array<[number, number, number, number]> = [
      [0.0, 1.55, 580, 1240],
      [1.85, 1.85, 510, 1080],
      [4.0, 2.2, 460, 960],
    ];
    for (const [offset, dur, f1, f2] of phrases) {
      const t = t0 + offset;
      // Whispering breath bed
      this.noiseBurst(o, t, dur, 0.28, 'bandpass', f1, f1 * 0.91, 6.2);
      this.noiseBurst(o, t + 0.06, dur * 0.88, 0.16, 'bandpass', f2, f2 * 0.87, 7.5);
      // Ultra-soft off-pitch ghost cavity resonance (heavily filtered noise, no gameboy oscillators)
      this.noiseBurst(o, t + 0.12, dur * 0.76, 0.11, 'bandpass', f1 * 0.64, f1 * 0.59, 13.0);
    }
  }

  /** Four bars of a hymn from a world that has only the one. Lean formant-filtered choir (22 nodes vs 180!). */
  public hymn(opts: { pos?: THREE.Vector3; power?: number; slow?: number; detune?: number } = {}): number {
    const slow = opts.slow ?? 1;
    const beat = 1.55 * slow;
    const total = beat * 5;
    const o = this.out(0.32 * (opts.power ?? 1), opts.pos, 0, false, false, total + 1.0);
    if (!o) return 0;
    const ctx = this.audio.getContext()!;
    const chords = [[0, 7, 12, 16], [-2, 5, 10, 14], [-4, 3, 8, 12], [-5, 2, 7, 11], [0, 7, 12, 15]];
    const vowels = [[700, 1150], [420, 820], [520, 1600], [420, 820], [620, 1050]];
    const t0 = ctx.currentTime + 0.05;

    const wow = ctx.createOscillator();
    wow.frequency.value = 0.6;
    const wg = ctx.createGain();
    wg.gain.value = 22;
    wow.connect(wg);
    wow.start(t0);
    wow.stop(t0 + total + 0.4);

    // 2 shared vowel formant filters stepping across all 5 bars
    const sumBus = ctx.createGain();
    sumBus.gain.value = 0.28;
    const bp1 = ctx.createBiquadFilter();
    const bp2 = ctx.createBiquadFilter();
    bp1.type = bp2.type = 'bandpass';
    bp1.Q.value = bp2.Q.value = 4.6;
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.value = 0.62;
    g2.gain.value = 0.34;
    sumBus.connect(bp1);
    sumBus.connect(bp2);
    bp1.connect(g1);
    bp2.connect(g2);
    g1.connect(o);
    g2.connect(o);

    // Master breath envelope over bars
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    chords.forEach((_, i) => {
      const t = t0 + i * beat;
      bp1.frequency.setTargetAtTime(vowels[i][0], t, 0.14);
      bp2.frequency.setTargetAtTime(vowels[i][1], t, 0.14);
      env.gain.linearRampToValueAtTime(0.95, t + beat * 0.22);
      env.gain.setValueAtTime(0.92, t + beat * 0.78);
      env.gain.linearRampToValueAtTime(i === chords.length - 1 ? 0.0001 : 0.35, t + beat * 0.99);
    });
    env.connect(sumBus);

    // 4 polyphonic voices × 2 detuned oscillators = 8 oscillators total (instead of 80!)
    for (let v = 0; v < 4; v++) {
      for (const det of [-9, 8]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.detune.value = det + (opts.detune ?? 0);
        wg.connect(osc.detune);
        chords.forEach((ch, i) => {
          osc.frequency.setValueAtTime(146.8 * Math.pow(2, ch[v] / 12), t0 + i * beat);
        });
        osc.connect(env);
        osc.start(t0);
        osc.stop(t0 + total + 0.2);
      }
    }
    return total;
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

  /** Any recorded sound, backwards (cached to prevent buffer allocation churn). */
  public async reversed(id: SoundId, opts: { volume: number; rate?: number; pos?: THREE.Vector3 }): Promise<void> {
    if (!this.init()) return;
    const ctx = this.audio.getContext()!;
    let rev = this.reversedCache.get(id);
    if (!rev) {
      const src = await this.audio.getBuffer(id);
      if (!src) return;
      rev = ctx.createBuffer(1, src.length, src.sampleRate);
      const a = src.getChannelData(0);
      const b = rev.getChannelData(0);
      for (let i = 0; i < a.length; i++) b[i] = a[a.length - 1 - i];
      this.reversedCache.set(id, rev);
    }
    const rate = opts.rate ?? 1;
    const o = this.out(opts.volume, opts.pos, 0, true, false, rev.duration / Math.max(0.2, rate) + 0.6);
    if (!o) return;
    const s = ctx.createBufferSource();
    s.buffer = rev;
    s.playbackRate.value = rate;
    s.connect(o);
    s.onended = () => {
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    };
    s.start();
  }

  /** Wet organic swallow / peristalsis: viscous lowpass bursts, wet crackles & deep resonant sub-thud. */
  public swallow(power = 1): void {
    const o = this.out(0.9 * power, undefined, 0, false, false, 2.0);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Deep sub-bass peristaltic contraction thud
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(76, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.58);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(0.55, t + 0.05);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    sub.connect(sg);
    sg.connect(o);
    sub.start(t);
    sub.stop(t + 0.68);
    // Wet viscous crackles & downward squelch bursts (zero upward bloop sines)
    for (let i = 0; i < 6; i++) {
      const tt = t + i * 0.095 + Math.random() * 0.04;
      this.noiseBurst(o, tt, 0.045 + Math.random() * 0.03, 0.38, 'bandpass', 620 + Math.random() * 380, 190, 3.6);
    }
    this.noiseBurst(o, t, 0.85, 0.64, 'lowpass', 780, 130, 1.1);
  }

  /** Visceral wet mauling / impact crunch + snapping bone + brief radio-squelch distortion. */
  public fleshCrunch(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.95 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Heavy sub-bass thump of colossal impact
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(118, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.42);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.95, t + 0.015);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    sub.connect(sg);
    sg.connect(o);
    sub.start(t);
    sub.stop(t + 0.58);
    // Wet tearing bursts + snapping crack
    this.noiseBurst(o, t, 0.14, 0.95, 'bandpass', 1800, 420, 1.1);
    this.noiseBurst(o, t + 0.08, 0.36, 0.72, 'lowpass', 950, 180, 0.85);
    this.noiseBurst(o, t + 0.22, 0.28, 0.55, 'bandpass', 1100, 260, 1.4);
  }

  /** Overwatcher Eye optical lock-on: cold analog CRT degauss hum + low tape-flutter groan + aperture snap. */
  public eyeLockOn(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.54 * power, pos, 0, false, false, 2.2);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;

    // Cold CRT degauss coil thrum (60Hz + 120Hz saturated transformer decay)
    const sh = ctx.createWaveShaper();
    sh.curve = this.getStingerCurve() as Float32Array<ArrayBuffer>;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(110, t + 1.15);
    sh.connect(lp);
    lp.connect(o);

    for (const [f0, f1, amp] of [
      [62, 54, 0.44],
      [124, 108, 0.24],
    ] as const) {
      const coil = ctx.createOscillator();
      coil.type = 'sawtooth';
      coil.frequency.setValueAtTime(f0, t);
      coil.frequency.exponentialRampToValueAtTime(f1, t + 1.15);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.linearRampToValueAtTime(amp, t + 0.018);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      coil.connect(cg);
      cg.connect(sh);
      coil.start(t);
      coil.stop(t + 1.3);
    }

    // Low tape-flutter groan
    const groan = ctx.createOscillator();
    groan.type = 'sawtooth';
    groan.frequency.setValueAtTime(98, t + 0.04);
    groan.frequency.exponentialRampToValueAtTime(64, t + 1.05);
    const flutter = ctx.createOscillator();
    flutter.frequency.value = 6.5;
    const fg = ctx.createGain();
    fg.gain.value = 32;
    flutter.connect(fg);
    fg.connect(groan.detune);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, t + 0.04);
    bp.frequency.exponentialRampToValueAtTime(160, t + 1.05);
    bp.Q.value = 2.6;
    const gg = ctx.createGain();
    gg.gain.setValueAtTime(0.0001, t + 0.04);
    gg.gain.linearRampToValueAtTime(0.28, t + 0.12);
    gg.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    groan.connect(bp);
    bp.connect(gg);
    gg.connect(o);
    groan.start(t + 0.04);
    flutter.start(t + 0.04);
    groan.stop(t + 1.2);
    flutter.stop(t + 1.2);

    // Crisp brass aperture snap
    this.noiseBurst(o, t, 0.036, 0.68, 'bandpass', 2400, 900, 2.2);
  }

  /** Mechanical brass camera aperture shutter snap on Overwatcher Eye focus shift. */
  public eyeShutterClick(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.36 * power, pos);
    if (!o) return;
    const t = this.audio.getContext()!.currentTime;
    this.noiseBurst(o, t, 0.032, 0.85, 'bandpass', 3400, 1800, 2.4);
    this.noiseBurst(o, t + 0.042, 0.028, 0.65, 'bandpass', 2600, 1100, 2.0);
  }

  /** Shattering thick optical lens glass + sparking short-circuit + dying gyro spool-down when Eye is shot. */
  public eyeShatter(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.72 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Glass shatter shards
    for (let i = 0; i < 6; i++) {
      this.noiseBurst(o, t + i * 0.028, 0.075, 0.65 - i * 0.06, 'highpass', 3800 + Math.random() * 2600, 1900, 1.5);
    }
    // Dying gyro motor spool-down
    const motor = ctx.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(840, t);
    motor.frequency.exponentialRampToValueAtTime(64, t + 1.15);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.34, t);
    mg.gain.exponentialRampToValueAtTime(0.001, t + 1.18);
    motor.connect(lp);
    lp.connect(mg);
    mg.connect(o);
    motor.start(t);
    motor.stop(t + 1.2);
  }

  /** Breached Tears-Husk wet choking shriek: waveshaped vocal tear + cracked rubber mask rasp. */
  public huskScreech(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.66 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    const sh = ctx.createWaveShaper();
    sh.curve = this.getStingerCurve() as Float32Array<ArrayBuffer>;
    sh.connect(o);

    for (const [f0, f1, f2] of [
      [390, 1290, 260],
      [615, 960, 410],
      [195, 540, 130],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + 0.22);
      osc.frequency.exponentialRampToValueAtTime(f2, t + 1.05);
      // Violent vocal-cord vibrato tremor
      const vib = ctx.createOscillator();
      vib.frequency.value = 27 + Math.random() * 9;
      const vg = ctx.createGain();
      vg.gain.value = 38;
      vib.connect(vg);
      vg.connect(osc.detune);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, t);
      bp.frequency.exponentialRampToValueAtTime(620, t + 1.05);
      bp.Q.value = 2.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.28, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.10);
      osc.connect(bp);
      bp.connect(g);
      g.connect(sh);
      osc.start(t);
      vib.start(t);
      osc.stop(t + 1.14);
      vib.stop(t + 1.14);
    }
    this.noiseBurst(o, t, 0.85, 0.65, 'bandpass', 1850, 480, 1.6);
  }

  /** Tears-Husk ragged drowning breath rattling inside cracked rubber breathing mask + wet crackles & bone snap. */
  public huskGurgle(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.55 * power, pos, 0, false, false, 2.2);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Wet rubber-mask inhalation wheeze
    this.noiseBurst(o, t, 0.62, 0.44, 'bandpass', 580, 1280, 3.2);
    this.noiseBurst(o, t + 0.42, 0.55, 0.36, 'bandpass', 980, 320, 2.8);
    // Wet viscous mucus crackles in throat (filtered noise bursts, zero cartoon sine bloops)
    for (let i = 0; i < 6; i++) {
      const tt = t + 0.08 + i * 0.085 + Math.random() * 0.03;
      this.noiseBurst(o, tt, 0.032 + Math.random() * 0.025, 0.34, 'bandpass', 880 + Math.random() * 520, 240, 4.4);
    }
    // Deep muffled chest heave thud
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(84, t + 0.06);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.36);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t + 0.06);
    sg.gain.linearRampToValueAtTime(0.32, t + 0.09);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    sub.connect(sg);
    sg.connect(o);
    sub.start(t + 0.06);
    sub.stop(t + 0.4);
    // Dry cervical bone crack during head seizure!
    this.noiseBurst(o, t + 0.14, 0.038, 0.82, 'bandpass', 2400, 750, 2.2);
  }

  /** Tears-Husk quantum restructuring blink-lunge ("molecules detach and reattach"): static tear + vacuum pop! */
  public huskQuantumBlink(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.62 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Harsh quantum static rip
    this.noiseBurst(o, t, 0.18, 0.95, 'highpass', 2200, 680, 1.1);
    this.noiseBurst(o, t + 0.07, 0.12, 0.78, 'bandpass', 4200, 1200, 2.2);
    // Sub-bass air-displacement thump as flesh snaps back into space
    const pop = ctx.createOscillator();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(190, t + 0.04);
    pop.frequency.exponentialRampToValueAtTime(34, t + 0.28);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.001, t + 0.04);
    pg.gain.linearRampToValueAtTime(0.75, t + 0.055);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    pop.connect(pg);
    pg.connect(o);
    pop.start(t + 0.04);
    pop.stop(t + 0.34);
  }

  /** SeepMass churning tar squelches + faint muffled drowning chorus whispering from inside the brown sludge. */
  public seepWhisper(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.52 * power, pos, 0, false, false, 2.4);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Wet viscous tar squelch crackles & deep sludge thud (zero upward sine bloops)
    for (let i = 0; i < 5; i++) {
      const tt = t + i * 0.14 + Math.random() * 0.07;
      this.noiseBurst(o, tt, 0.055 + Math.random() * 0.04, 0.34, 'bandpass', 540 + Math.random() * 280, 150, 3.8);
    }
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(64, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.72);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(0.32, t + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);
    sub.connect(sg);
    sg.connect(o);
    sub.start(t);
    sub.stop(t + 0.82);
    // Muffled absorbed human chorus groaning through liquid formants
    for (const [f, formant] of [
      [138, 480],
      [174, 720],
      [207, 980],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.linearRampToValueAtTime(f * 0.91, t + 1.15);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = formant;
      bp.Q.value = 5.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      osc.connect(bp);
      bp.connect(g);
      g.connect(o);
      osc.start(t);
      osc.stop(t + 1.28);
    }
    this.noiseBurst(o, t + 0.05, 0.95, 0.36, 'lowpass', 640, 190, 1.4);
  }

  /** SeepMass ankle-snare latch: visceral wet suction grab + heavy sub-bass downward pull! */
  public seepGrab(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.84 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + 0.55);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.82, t + 0.03);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
    sub.connect(sg);
    sg.connect(o);
    sub.start(t);
    sub.stop(t + 0.65);
    this.noiseBurst(o, t, 0.34, 0.85, 'bandpass', 420, 1380, 2.2);
    this.noiseBurst(o, t + 0.14, 0.45, 0.65, 'lowpass', 980, 180, 1.1);
  }

  /** Pitiful wall-trapped amalgam wet unintelligible babbling/whimpering (multiple ruined throats trying to form words). */
  public blobMumble(pos?: THREE.Vector3, power = 1, muffled = false): void {
    const o = this.out((muffled ? 0.28 : 0.56) * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;

    const master = ctx.createBiquadFilter();
    master.type = 'lowpass';
    master.frequency.value = muffled ? 460 : 1450;
    master.connect(o);

    // 4-6 erratic wet syllable pulses swept through human vowel formants so it sounds like garbled speech
    const syllables = muffled ? 3 : 4 + Math.floor(Math.random() * 3);
    const vowelF1 = [320, 440, 560, 680, 390];
    const vowelF2 = [860, 1180, 1480, 960, 1320];
    let cur = t;
    for (let s = 0; s < syllables; s++) {
      const dur = 0.14 + Math.random() * 0.20;
      const baseF = 98 + Math.random() * 68;
      const vIdx = Math.floor(Math.random() * vowelF1.length);

      const src = ctx.createOscillator();
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(baseF * (0.94 + Math.random() * 0.12), cur);
      src.frequency.linearRampToValueAtTime(baseF * (0.78 + Math.random() * 0.20), cur + dur);

      // Trembling sob vibrato
      const vib = ctx.createOscillator();
      vib.frequency.value = 13 + Math.random() * 9;
      const vg = ctx.createGain();
      vg.gain.value = 26;
      vib.connect(vg);
      vg.connect(src.detune);

      // Dual vocal-tract formant resonators
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(vowelF1[vIdx], cur);
      f1.frequency.linearRampToValueAtTime(vowelF1[(vIdx + 1) % vowelF1.length] * 0.85, cur + dur);
      f1.Q.value = 5.2;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(vowelF2[vIdx], cur);
      f2.frequency.linearRampToValueAtTime(vowelF2[(vIdx + 2) % vowelF2.length] * 0.9, cur + dur);
      f2.Q.value = 6.0;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, cur);
      g.gain.linearRampToValueAtTime(0.24, cur + dur * 0.26);
      g.gain.exponentialRampToValueAtTime(0.0001, cur + dur);

      src.connect(f1);
      src.connect(f2);
      f1.connect(g);
      f2.connect(g);
      g.connect(master);

      src.start(cur);
      vib.start(cur);
      src.stop(cur + dur + 0.03);
      vib.stop(cur + dur + 0.03);

      // Wet viscous throat squelch crackle between syllables (replaces upward sine bloop)
      if (!muffled && Math.random() < 0.65) {
        this.noiseBurst(master, cur + dur * 0.5, 0.045, 0.24, 'bandpass', 720 + Math.random() * 280, 210, 4.2);
      }

      cur += dur + 0.04 + Math.random() * 0.14;
    }

    // Ragged trembling exhale underneath
    this.noiseBurst(master, t + 0.04, Math.max(0.7, cur - t), muffled ? 0.18 : 0.34, 'bandpass', 620, 310, 2.2);
  }

  /** Pitiful wall-trapped amalgam agonized screech when flashlight shines directly on it! */
  public blobLightScreech(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.78 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;

    const sh = ctx.createWaveShaper();
    sh.curve = this.getStingerCurve() as Float32Array<ArrayBuffer>;
    sh.connect(o);

    // Three overlapping agonized voices cracking upward then breaking into a wet choke-sob
    for (const [f0, f1, f2, delay] of [
      [340, 1480, 310, 0.0],
      [520, 1160, 440, 0.04],
      [215, 720, 155, 0.02],
    ] as const) {
      const st = t + delay;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, st);
      osc.frequency.exponentialRampToValueAtTime(f1, st + 0.16);
      osc.frequency.exponentialRampToValueAtTime(f1 * 0.88, st + 0.58);
      osc.frequency.exponentialRampToValueAtTime(f2, st + 1.38);

      const vib = ctx.createOscillator();
      vib.frequency.value = 24 + Math.random() * 14;
      const vg = ctx.createGain();
      vg.gain.value = 54;
      vib.connect(vg);
      vg.connect(osc.detune);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1420, st);
      bp.frequency.exponentialRampToValueAtTime(640, st + 1.38);
      bp.Q.value = 2.4;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.32, st + 0.03);
      g.gain.linearRampToValueAtTime(0.26, st + 0.52);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 1.42);

      osc.connect(bp);
      bp.connect(g);
      g.connect(sh);
      osc.start(st);
      vib.start(st);
      osc.stop(st + 1.46);
      vib.stop(st + 1.46);
    }

    // Wet scrabbling hands slapping concrete + choking inhalation sob after the shriek
    this.noiseBurst(o, t, 1.12, 0.72, 'bandpass', 2100, 520, 1.5);
    this.noiseBurst(o, t + 1.08, 0.42, 0.42, 'bandpass', 580, 1280, 3.0);
  }

  /** Hollow Militia heavy stop-motion boot thud + distant tarnished bronze cathedral bell resonance + chain clink! */
  public militiaBellStep(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.58 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Heavy liturgical boot stomp
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(108, t);
    thud.frequency.exponentialRampToValueAtTime(34, t + 0.22);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, t);
    tg.gain.linearRampToValueAtTime(0.72, t + 0.01);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    thud.connect(tg);
    tg.connect(o);
    thud.start(t);
    thud.stop(t + 0.28);
    // Tarnished bronze bell inharmonic partials (cathedral dread)
    const root = 212 + Math.random() * 14;
    for (const [mul, amp, dur] of [
      [1.0, 0.16, 1.45],
      [2.02, 0.10, 1.05],
      [2.76, 0.08, 0.82],
      [4.07, 0.05, 0.55],
    ] as const) {
      const bell = ctx.createOscillator();
      bell.type = 'sine';
      bell.frequency.value = root * mul;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(amp, t + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      bell.connect(bg);
      bg.connect(o);
      bell.start(t);
      bell.stop(t + dur + 0.05);
    }
    // Faint swinging censer chain clink
    this.noiseBurst(o, t + 0.06, 0.07, 0.26, 'highpass', 4200, 2600, 2.2);
  }

  /** Bullet ricochet ping off Hollow Militia's hammered-brass funerary death-mask! */
  public brassRicochet(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.68 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    for (const [f0, f1, amp] of [
      [2180, 1920, 0.34],
      [3520, 3190, 0.24],
      [5180, 2600, 0.18],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + 0.42);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
      osc.connect(g);
      g.connect(o);
      osc.start(t);
      osc.stop(t + 0.52);
    }
    this.noiseBurst(o, t, 0.08, 0.72, 'highpass', 3000, 1400, 1.5);
  }

  /** Hollow Militia magnetic-rail arc lance discharge crackle + reversed detuned liturgical baritone chord! */
  public arcCrack(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.58 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Jacob's-ladder high-voltage lightning snaps
    for (let i = 0; i < 6; i++) {
      this.noiseBurst(o, t + i * 0.038, 0.065, 0.78, 'highpass', 2400 + i * 380, 950, 1.4);
    }
    // 60Hz/120Hz violent rail-transformer buzz
    const hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(120, t);
    hum.frequency.linearRampToValueAtTime(58, t + 0.52);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    hum.connect(g);
    g.connect(o);
    hum.start(t);
    hum.stop(t + 0.58);
    // Swelling ominous liturgical tritone baritone chord (swells IN like backwards tape!)
    for (const f of [110, 155.56, 220]) {
      const ch = ctx.createOscillator();
      ch.type = 'sawtooth';
      ch.frequency.value = f;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 540;
      bp.Q.value = 4.2;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.exponentialRampToValueAtTime(0.16, t + 0.36);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      ch.connect(bp);
      bp.connect(cg);
      cg.connect(o);
      ch.start(t);
      ch.stop(t + 0.76);
    }
  }

  /** Sudden room-pressure vacuum suck-in right before catastrophic reveals! */
  public vacuumDrop(sec = 0.85): void {
    const o = this.out(0.55);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    this.holdBreath(sec + 0.45);
    this.noiseBurst(o, t, sec, 0.52, 'bandpass', 180, 1450, 2.2);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(62, t + sec * 0.72);
    sub.frequency.exponentialRampToValueAtTime(22, t + sec + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + sec * 0.72);
    g.gain.linearRampToValueAtTime(0.65, t + sec * 0.82);
    g.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.38);
    sub.connect(g);
    g.connect(o);
    sub.start(t + sec * 0.72);
    sub.stop(t + sec + 0.4);
  }

  /** Subtle muted tinnitus ring (capped frequency & gain so it is never ear-splitting on headphones). */
  public earRing(intensity = 0.65, dur = 2.6): void {
    const capped = Math.min(0.65, Math.max(0, intensity));
    const o = this.out(0.022 * capped, undefined, 0, false, true, dur + 0.5);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    lp.connect(o);
    for (const f of [2920, 2948]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }

  /** Yellow Test: The Auditor's long porcelain claws raking cubicle metal + hollow vertical mask click. */
  public auditorScrape(pos?: THREE.Vector3, alert = false): void {
    const o = this.out(alert ? 0.62 : 0.42, pos, 0, true);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Metallic dry-bone scrape
    this.noiseBurst(o, t, alert ? 0.55 : 0.36, 0.72, 'bandpass', alert ? 3100 : 2100, alert ? 4400 : 1200, 6.5);
    // Porcelain jaw-split click
    for (let i = 0; i < (alert ? 3 : 1); i++) {
      const tt = t + i * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(alert ? 1480 - i * 190 : 880, tt);
      osc.frequency.exponentialRampToValueAtTime(240, tt + 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.48, tt);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.065);
      osc.connect(g);
      g.connect(o);
      osc.start(tt);
      osc.stop(tt + 0.07);
    }
  }

  /** Red Test: The Harvester's heavy dragged-limb thump + pressurized green-brown Tears fluid hiss. */
  public harvesterDrag(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.55 * power, pos, 0, true);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    // Wet heavy meat-step
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(76, t);
    sub.frequency.exponentialRampToValueAtTime(26, t + 0.22);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.75, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    sub.connect(sg);
    sg.connect(o);
    sub.start(t);
    sub.stop(t + 0.26);
    // Dragged flesh & pressurized fluid hiss
    this.noiseBurst(o, t + 0.05, 0.34, 0.55, 'bandpass', 480, 190, 1.8);
    this.noiseBurst(o, t + 0.10, 0.22, 0.25, 'highpass', 1800, 900, 1.2);
  }

  /** Red Test: The Harvester's guttural distorted respirator-shriek when spotting or staggering. */
  public harvesterRoar(pos?: THREE.Vector3, stagger = false): void {
    const o = this.out(stagger ? 0.65 : 0.78, pos, 0, true);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    const dur = stagger ? 0.95 : 1.45;
    for (const [f0, f1] of stagger ? [[190, 92], [295, 118]] : [[115, 240], [168, 84]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(stagger ? 620 : 880, t);
      bp.frequency.exponentialRampToValueAtTime(260, t + dur);
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.42, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(bp);
      bp.connect(g);
      g.connect(o);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
    this.noiseBurst(o, t, dur * 0.85, 0.55, 'bandpass', 1200, 380, 1.5);
  }

  /** Yellow Test Elevator: spatial unseen breaths shifting around you in pitch darkness (4 balanced panners). */
  public elevatorCrowdBreath(center: THREE.Vector3, duration = 9.0): void {
    const ctx = this.audio.getContext();
    if (!ctx || !this.init()) return;
    const count = 4;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + 0.35;
      const p = new THREE.Vector3(center.x + Math.cos(ang) * 0.95, center.y + 0.1 + (i % 2) * 0.12, center.z + Math.sin(ang) * 0.95);
      const o = this.out(0.28 + (i % 2) * 0.09, p, 0, false, true, duration + 2.0);
      if (!o) continue;
      const t0 = ctx.currentTime + 0.35 + i * 0.85;
      for (let b = 0; b < 3; b++) {
        const bt = t0 + b * (2.4 + (i % 2) * 0.55);
        if (bt > ctx.currentTime + duration) break;
        this.noiseBurst(o, bt, 1.05, 0.68, 'bandpass', 620 + i * 75, 340, 2.6);
      }
    }
  }

  /** Realistic wall/steel-door occluded knocks (lowpass muffled so something feels physically outside). */
  public occludedKnock(pos: THREE.Vector3, count = 3, heavy = false): void {
    const o = this.out(heavy ? 0.85 : 0.62, pos, 0, true);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = heavy ? 380 : 540;
    lp.connect(o);
    const t0 = ctx.currentTime;
    for (let i = 0; i < count; i++) {
      const tt = t0 + i * (heavy ? 0.42 : 0.27);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(heavy ? 95 : 135, tt);
      sub.frequency.exponentialRampToValueAtTime(heavy ? 32 : 48, tt + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.95, tt);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.16);
      sub.connect(g);
      g.connect(lp);
      sub.start(tt);
      sub.stop(tt + 0.18);
      this.noiseBurst(lp, tt, 0.08, 0.65, 'lowpass', 480, 140, 1.0);
    }
  }

  /** Soft dry reed-stalk brush synced to outdoor walking steps. */
  public reedBrush(speed = 1): void {
    const o = this.out(0.11 * Math.min(1.4, speed));
    if (!o) return;
    const ctx = this.audio.getContext()!;
    this.noiseBurst(o, ctx.currentTime, 0.19, 0.65, 'highpass', 2400 + Math.random() * 600, 1400, 1.1);
  }

  /** Heavy rusted pressure bulkhead valve wheel creaking & hissing steam (Red Act 3). */
  public valveCrank(pos?: THREE.Vector3): void {
    const o = this.out(0.65, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    const squeal = ctx.createOscillator();
    squeal.type = 'sawtooth';
    squeal.frequency.setValueAtTime(340, t);
    squeal.frequency.linearRampToValueAtTime(520, t + 0.32);
    squeal.frequency.linearRampToValueAtTime(280, t + 0.72);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 5.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    squeal.connect(bp);
    bp.connect(g);
    g.connect(o);
    squeal.start(t);
    squeal.stop(t + 0.78);
    // Pressurized steam burst
    this.noiseBurst(o, t + 0.18, 0.85, 0.58, 'bandpass', 2200, 780, 1.1);
  }

  /** High-pressure purification steam vent blast (Red Act 3 tactical valve stagger + hiss). */
  public steamBlast(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.76 * power, pos);
    if (!o) return;
    const t = this.audio.getContext()!.currentTime;
    this.noiseBurst(o, t, 1.65, 0.82, 'bandpass', 2800, 620, 0.85);
    this.noiseBurst(o, t + 0.05, 1.2, 0.45, 'highpass', 3600, 1800, 1.0);
  }

  /** Reinforcing glass groaning and spiderweb-cracking under colossal pressure (Yellow 115F / Red Observation). */
  public glassStress(pos?: THREE.Vector3, power = 1): void {
    const o = this.out(0.7 * power, pos);
    if (!o) return;
    const ctx = this.audio.getContext()!;
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const tt = t + i * 0.14 + Math.random() * 0.08;
      this.noiseBurst(o, tt, 0.06, 0.72, 'highpass', 3400 + i * 500, 1400, 2.4);
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1950 + i * 410, tt);
      ping.frequency.exponentialRampToValueAtTime(920, tt + 0.16);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.24, tt);
      pg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.18);
      ping.connect(pg);
      pg.connect(o);
      ping.start(tt);
      ping.stop(tt + 0.2);
    }
  }
}
