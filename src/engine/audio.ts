import * as THREE from 'three';
import { GameSettings } from './settings';

export type SoundId =
  | 'music_basement'
  | 'music_dyne'
  | 'amb_wind'
  | 'amb_mirror'
  | 'amb_static'
  | 'amb_sludge'
  | 'amb_fluorescent'
  | 'amb_mains'
  | 'sfx_step_gravel'
  | 'sfx_step_thud'
  | 'sfx_switch'
  | 'sfx_dipswitch'
  | 'sfx_phone'
  | 'sfx_creak'
  | 'sfx_clasp'
  | 'sfx_screech'
  | 'sfx_slam'
  | 'sfx_static_burst'
  | 'sfx_whisper'
  | 'sfx_heartbeat'
  | 'sfx_wire_twang'
  | 'sfx_cough'
  | 'voice_nasa_1'
  | 'voice_nasa_2';

const SOUND_PATHS: Record<SoundId, string> = {
  music_basement: './audio/music/dark_basement.ogg',
  music_dyne: './audio/music/dark_dyne.ogg',
  amb_wind: './audio/ambience/plains_wind.ogg',
  amb_mirror: './audio/ambience/mirror_portal.ogg',
  amb_static: './audio/ambience/radio_static.ogg',
  amb_sludge: './audio/ambience/sludge_drip.ogg',
  amb_fluorescent: './audio/ambience/fluorescent_hum.ogg',
  amb_mains: './audio/ambience/mains_hum.ogg',
  sfx_step_gravel: './audio/sfx/step_gravel.mp3',
  sfx_step_thud: './audio/sfx/step_thud.ogg',
  sfx_switch: './audio/sfx/switch_click.ogg',
  sfx_dipswitch: './audio/sfx/dipswitch.ogg',
  sfx_phone: './audio/sfx/phone_ring.ogg',
  sfx_creak: './audio/sfx/door_creak.ogg',
  sfx_clasp: './audio/sfx/metal_clasp.ogg',
  sfx_screech: './audio/sfx/metal_screech.ogg',
  sfx_slam: './audio/sfx/door_slam.wav',
  sfx_static_burst: './audio/sfx/static_burst.wav',
  sfx_whisper: './audio/sfx/whisper.ogg',
  sfx_heartbeat: './audio/sfx/heartbeat.ogg',
  sfx_wire_twang: './audio/sfx/wire_twang.ogg',
  sfx_cough: './audio/sfx/cough.ogg',
  voice_nasa_1: './audio/voice/nasa_quindar_1.mp3',
  voice_nasa_2: './audio/voice/nasa_quindar_2.mp3',
};

interface ActiveLoop {
  id: SoundId;
  source: AudioBufferSourceNode;
  gain: GainNode;
  filter?: BiquadFilterNode;
  panner?: PannerNode;
  category: 'ambience' | 'music';
}

/**
 * Clean, restrained horror Web Audio engine.
 * - Zero short-sample loop clicking (only long continuous recordings loop, with optional lowpass shaping)
 * - Clean fade-in/fade-out on every sound
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  public limiter: DynamicsCompressorNode | null = null;
  private sfxVolumeBus: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  /** The earpiece. Kept off the sfx bus so the room's reverb never touches it. */
  private radioGain: GainNode | null = null;
  private ambienceDuck: GainNode | null = null;
  /** Optional heartbeat sync callback and timestamp (seconds via performance.now) for visual vignette pulse. */
  public onHeartbeat?: () => void;
  public lastHeartbeatTime = -1;
  private lastControlLineEndAt = -10;

  private buffers: Map<SoundId, AudioBuffer> = new Map();
  private loading: Map<SoundId, Promise<AudioBuffer | null>> = new Map();
  private loops: Map<string, ActiveLoop> = new Map();
  private settings: GameSettings;
  private unlocked = false;

  constructor(settings: GameSettings) {
    this.settings = settings;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.sfxVolumeBus = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambienceGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.voiceGain = this.ctx.createGain();
      this.radioGain = this.ctx.createGain();
      this.radioGain.connect(this.masterGain);
      this.ambienceDuck = this.ctx.createGain();
      this.ambienceDuck.connect(this.masterGain);

      this.sfxGain.connect(this.sfxVolumeBus);
      this.sfxVolumeBus.connect(this.masterGain);
      this.ambienceGain.connect(this.ambienceDuck);
      this.musicGain.connect(this.ambienceDuck);
      this.voiceGain.connect(this.masterGain);
      // The loud moments stack a bellow, a sub drop and a hit. Catch the peaks so they never clip.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -5;
      limiter.knee.value = 3;
      limiter.ratio.value = 18;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.16;
      this.masterGain.connect(limiter);
      limiter.connect(this.ctx.destination);
      this.limiter = limiter;
      this.applySettings(this.settings);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
  }

  public isUnlocked(): boolean {
    return this.unlocked && this.ctx !== null && this.ctx.state === 'running';
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.ambienceGain || !this.musicGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const clampVol = (v: number, fallback: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback);
    const master = clampVol(settings.masterVolume, 0.85);
    const sfx = clampVol(settings.sfxVolume, 0.9);
    const amb = clampVol(settings.ambienceVolume, 0.8);
    const mus = clampVol(settings.musicVolume, 0.7);
    const vox = clampVol(settings.voiceVolume, 0.9);
    this.masterGain.gain.setTargetAtTime(master, now, 0.04);
    this.sfxVolumeBus?.gain.setTargetAtTime(sfx, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(1.0, now, 0.04);
    // A radio in your ear, not a narrator: it has to sit under the things that want to hurt you
    this.radioGain?.gain.setTargetAtTime(sfx * 0.62, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(amb, now, 0.04);
    this.musicGain.gain.setTargetAtTime(mus, now, 0.04);
    if (this.voiceGain) {
      this.voiceGain.gain.setTargetAtTime(vox, now, 0.04);
    }
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public getSfxBus(): GainNode | null {
    return this.sfxGain;
  }

  /** Dry SFX bus controlled by the user's SFX volume slider without entering the room convolver. */
  public getDrySfxBus(): GainNode | null {
    return this.sfxVolumeBus ?? this.sfxGain;
  }

  public getMasterBus(): GainNode | null {
    return this.masterGain;
  }

  public getAmbienceBus(): GainNode | null {
    return this.ambienceGain;
  }

  public getAmbienceDuckBus(): GainNode | null {
    return this.ambienceDuck;
  }

  public getBuffer(id: SoundId): Promise<AudioBuffer | null> {
    return this.loadBuffer(id);
  }

  /** Cut wind, hum and music to nothing for a while, then let them creep back. */
  public duckAmbience(sec: number): void {
    if (!this.ctx || !this.ambienceDuck) return;
    const g = this.ambienceDuck.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0.0001, now, 0.06);
    g.setTargetAtTime(this.ambienceRest, now + sec, 0.9);
  }

  /** Where the wind and hum settle when nothing else is holding them down. */
  private ambienceRest = 1;
  public restAmbience(level: number, sec: number): void {
    if (!this.ctx || !this.ambienceDuck) return;
    this.ambienceRest = Math.max(0.0001, level);
    const g = this.ambienceDuck.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(this.ambienceRest, now, sec / 3);
  }

  public getVoiceBus(): GainNode | null {
    return this.voiceGain;
  }

  public getSharedRadioDistortionCurve(): Float32Array {
    return this.getRadioDistortionCurve();
  }

  private loadBuffer(id: SoundId): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(id);
    if (existing) return Promise.resolve(existing);
    const pending = this.loading.get(id);
    if (pending) return pending;
    if (!this.ctx) return Promise.resolve(null);

    const ctx = this.ctx;
    const p = fetch(SOUND_PATHS[id])
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.buffers.set(id, decoded);
        this.loading.delete(id);
        return decoded;
      })
      .catch(() => {
        this.loading.delete(id);
        return null;
      });
    this.loading.set(id, p);
    return p;
  }

  private radioUrlCache: Map<string, AudioBuffer> = new Map();
  private radioUrlLoading: Map<string, Promise<AudioBuffer | null>> = new Map();
  private loopGen: Map<string, number> = new Map();
  private radioCurve: Float32Array | null = null;
  private sharedNoiseBuf: AudioBuffer | null = null;
  private sharedBrownBuf: AudioBuffer | null = null;
  private activeRadioNodes: AudioNode[] = [];
  private readonly _lPos = new THREE.Vector3();
  private readonly _lFwd = new THREE.Vector3();
  private readonly _lUp = new THREE.Vector3();
  private readonly _lQuat = new THREE.Quaternion();
  private readonly _prevLPos = new THREE.Vector3(NaN, NaN, NaN);
  private readonly _prevLFwd = new THREE.Vector3(NaN, NaN, NaN);

  private getSharedNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.sharedNoiseBuf) return this.sharedNoiseBuf;
    const len = Math.floor(this.ctx.sampleRate * 1.4);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    this.sharedNoiseBuf = buf;
    return buf;
  }

  private getSharedBrownBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.sharedBrownBuf) return this.sharedBrownBuf;
    const len = Math.floor(this.ctx.sampleRate * 1.4);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      ch[i] = last * 3.8;
    }
    this.sharedBrownBuf = buf;
    return buf;
  }

  private getRadioDistortionCurve(): Float32Array {
    if (this.radioCurve) return this.radioCurve;
    const n = 256;
    const curve = new Float32Array(n);
    const drive = 3.2;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    this.radioCurve = curve;
    return curve;
  }

  public stopActiveRadio(): void {
    for (const node of this.activeRadioNodes) {
      try {
        if ('stop' in node && typeof (node as AudioBufferSourceNode).stop === 'function') {
          (node as AudioBufferSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeRadioNodes = [];
  }

  public async playUrlRadioVoice(
    url: string,
    opts?: { volume?: number; urgent?: boolean; isControl?: boolean; ghost?: boolean; stillWanted?: () => boolean }
  ): Promise<number | null> {
    if (!this.ctx || !this.radioGain) return null;
    let buffer: AudioBuffer | null | undefined = this.radioUrlCache.get(url);
    if (buffer === undefined) {
      let pending = this.radioUrlLoading.get(url);
      if (!pending) {
        const ctx = this.ctx;
        pending = fetch(url)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.arrayBuffer();
          })
          .then((arr) => ctx.decodeAudioData(arr))
          .then((decoded) => {
            this.radioUrlCache.set(url, decoded);
            this.radioUrlLoading.delete(url);
            return decoded;
          })
          .catch(() => {
            this.radioUrlLoading.delete(url);
            return null;
          });
        this.radioUrlLoading.set(url, pending);
      }
      buffer = await pending;
    }
    if (!buffer) return null;
    if (opts?.stillWanted && !opts.stillWanted()) return null;
    this.playAnalogMissionControlVoice(buffer, opts);
    return opts?.ghost ? buffer.duration / 0.94 : buffer.duration;
  }

  /**
   * 1969 NASA / 1974 Foundation Tether-Radio Analog DSP Chain:
   * - Carbon-mic narrowband filter (HP 360Hz -> presence peak 1200Hz -> LP 2250Hz)
   * - Subtle warm analog saturation (WaveShaper)
   * - Subtle recorded radio static floor ONLY while the mic is keyed
   * - Subtle NASA Quindar carrier tones (2525Hz key-in, 2475Hz key-out) for Control
   */
  private playAnalogMissionControlVoice(
    buffer: AudioBuffer,
    opts?: { volume?: number; urgent?: boolean; isControl?: boolean; ghost?: boolean }
  ): void {
    if (!this.ctx || !this.radioGain) return;
    this.stopActiveRadio();

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const ghost = !!opts?.ghost;
    const dur = ghost ? buffer.duration / 0.94 : buffer.duration;
    const isControl = opts?.isControl !== false;
    const vol = (opts?.volume ?? 0.75) * (opts?.urgent ? 1.1 : 1.0);

    // Master radio bus for this transmission
    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(vol, now);
    outGain.connect(this.radioGain);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (ghost) {
      // Uncanny bone-dry mimic: slightly slow, NO carrier tone, NO radio bandpass — right behind your ear!
      src.playbackRate.value = 0.94;
      const gHp = ctx.createBiquadFilter();
      gHp.type = 'highpass';
      gHp.frequency.value = 90;
      const gLp = ctx.createBiquadFilter();
      gLp.type = 'lowpass';
      gLp.frequency.value = 5600;
      const gPresence = ctx.createBiquadFilter();
      gPresence.type = 'peaking';
      gPresence.frequency.value = 2800;
      gPresence.gain.value = 3.5;
      const ghostDrift = ctx.createOscillator();
      ghostDrift.type = 'sine';
      ghostDrift.frequency.value = 0.45;
      const driftAmt = ctx.createGain();
      driftAmt.gain.value = 14;
      ghostDrift.connect(driftAmt);
      driftAmt.connect(src.detune);
      // Subtle hollow whisper double slightly offset for skin-crawling intimacy
      const whisperDelay = ctx.createDelay(0.1);
      whisperDelay.delayTime.value = 0.021;
      const whisperGain = ctx.createGain();
      whisperGain.gain.value = 0.22;
      src.connect(gHp);
      gHp.connect(gPresence);
      gPresence.connect(gLp);
      gLp.connect(outGain);
      gLp.connect(whisperDelay);
      whisperDelay.connect(whisperGain);
      whisperGain.connect(outGain);
      const t0 = now + 0.03;
      ghostDrift.start(t0);
      ghostDrift.stop(t0 + dur + 0.15);
      src.start(t0);
      this.activeRadioNodes.push(src, ghostDrift, outGain);
      return;
    }

    // Subtle analog magnetic tape wow/flutter (breaks clean digital TTS sheen!)
    const wowLfo = ctx.createOscillator();
    wowLfo.type = 'sine';
    wowLfo.frequency.value = opts?.urgent ? 3.2 : 1.7;
    const wowGain = ctx.createGain();
    wowGain.gain.value = opts?.urgent ? 18 : 11; // cents
    wowLfo.connect(wowGain);
    wowGain.connect(src.detune);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = isControl ? 420 : 300;
    hp.Q.value = 1.25;

    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.value = isControl ? 1320 : 1080;
    peak.Q.value = 1.4;
    peak.gain.value = isControl ? 6.0 : 3.2;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = isControl ? 2100 : 2650;
    lp.Q.value = 1.05;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getRadioDistortionCurve() as Float32Array<ArrayBuffer>;
    shaper.oversample = '2x';

    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 1.18;

    src.connect(hp);
    hp.connect(peak);
    peak.connect(lp);
    lp.connect(shaper);
    shaper.connect(voiceGain);
    voiceGain.connect(outGain);

    // Subtle concrete-booth console reflection for Control (makes it feel recorded in a real room!)
    if (isControl) {
      const slapDelay = ctx.createDelay(0.1);
      slapDelay.delayTime.value = 0.034;
      const slapGain = ctx.createGain();
      slapGain.gain.value = 0.16;
      const slapLp = ctx.createBiquadFilter();
      slapLp.type = 'lowpass';
      slapLp.frequency.value = 1400;
      shaper.connect(slapDelay);
      slapDelay.connect(slapLp);
      slapLp.connect(slapGain);
      slapGain.connect(outGain);
    }

    const startOffset = isControl ? 0.14 : 0.04;
    wowLfo.start(now + startOffset);
    wowLfo.stop(now + startOffset + dur + 0.1);
    src.start(now + startOffset);
    this.activeRadioNodes.push(src, wowLfo, outGain);

    // 2. Subtle NASA Quindar intro/outro carrier tones routed through the radio bandpass chain
    if (isControl) {
      const addQuindar = (freq: number, tStart: number, tLen: number, amp: number) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, tStart);
        g.gain.linearRampToValueAtTime(amp, tStart + 0.012);
        g.gain.setValueAtTime(amp, tStart + tLen - 0.015);
        g.gain.linearRampToValueAtTime(0.0001, tStart + tLen);
        osc.connect(g);
        g.connect(hp);
        osc.start(tStart);
        osc.stop(tStart + tLen + 0.02);
        this.activeRadioNodes.push(osc);
      };
      const isNewTransmission = now - this.lastControlLineEndAt > 1.5;
      if (isNewTransmission) {
        addQuindar(2525, now, 0.13, 0.035);
      }
      addQuindar(2475, now + startOffset + dur + 0.04, 0.10, 0.026);
      this.lastControlLineEndAt = now + startOffset + dur + 0.14;
    }

    // 3. Subtle recorded static bed under the keyed transmission ONLY
    const staticBuf = this.buffers.get('amb_static');
    if (staticBuf) {
      const stSrc = ctx.createBufferSource();
      stSrc.buffer = staticBuf;
      stSrc.loop = true;
      const stBp = ctx.createBiquadFilter();
      stBp.type = 'bandpass';
      stBp.frequency.value = 1350;
      stBp.Q.value = 1.1;
      const stGain = ctx.createGain();
      const totalDur = startOffset + dur + 0.14;
      stGain.gain.setValueAtTime(0.0001, now);
      stGain.gain.linearRampToValueAtTime(isControl ? 0.048 : 0.022, now + 0.05);
      stGain.gain.setValueAtTime(isControl ? 0.048 : 0.022, now + totalDur - 0.06);
      stGain.gain.linearRampToValueAtTime(0.0001, now + totalDur);
      stSrc.connect(stBp);
      stBp.connect(stGain);
      stGain.connect(outGain);
      const maxStart = Math.max(0, staticBuf.duration - 0.5);
      stSrc.start(now, Math.random() * Math.min(5, maxStart), totalDur + 0.02);
      this.activeRadioNodes.push(stSrc);
    } else {
      void this.loadBuffer('amb_static');
    }
  }

  public async playRadioFallback(
    id: 'voice_nasa_1' | 'voice_nasa_2',
    opts?: { volume?: number; offset?: number; maxDuration?: number; muffled?: boolean }
  ): Promise<void> {
    if (!this.ctx || !this.radioGain) return;
    this.stopActiveRadio();
    const buffer = await this.loadBuffer(id);
    if (!buffer || !this.ctx || !this.radioGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 440;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1450;
    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    const dur = Math.max(0.25, opts?.maxDuration ?? 2.2);
    const vol = opts?.volume ?? 0.3;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.08);
    gain.gain.setValueAtTime(vol, now + Math.max(0.09, dur - 0.14));
    gain.gain.linearRampToValueAtTime(0.0001, now + dur);
    src.connect(hp);
    hp.connect(lp);
    lp.connect(gain);
    gain.connect(this.radioGain);
    src.start(now, Math.min(opts?.offset ?? 1.4, Math.max(0, buffer.duration - dur)), dur);
    this.activeRadioNodes.push(src, gain);
  }

  public async playOneShot(
    id: SoundId,
    opts?: {
      volume?: number;
      rate?: number;
      lowpassHz?: number;
      highpassHz?: number;
      position?: THREE.Vector3;
      refDistance?: number;
      maxDistance?: number;
      maxDuration?: number;
      offset?: number;
    }
  ): Promise<void> {
    if (!this.ctx || !this.sfxGain) return;
    const buffer = await this.loadBuffer(id);
    if (!buffer || !this.ctx || !this.sfxGain) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = opts?.rate ?? 1.0;

    let node: AudioNode = src;
    if (opts?.highpassHz) {
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = opts.highpassHz;
      node.connect(hp);
      node = hp;
    }
    if (opts?.lowpassHz) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = opts.lowpassHz;
      node.connect(lp);
      node = lp;
    }

    if (id === 'sfx_heartbeat') {
      this.lastHeartbeatTime = performance.now() * 0.001;
      this.onHeartbeat?.();
    }

    const gain = this.ctx.createGain();
    const vol = opts?.volume ?? 0.6;
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, vol), now + 0.002);

    const dur = opts?.maxDuration ?? Math.max(0.05, buffer.duration / (opts?.rate ?? 1.0));
    if (opts?.maxDuration !== undefined) {
      const fadeOut = Math.min(0.08, dur * 0.35);
      gain.gain.setValueAtTime(vol, now + Math.max(0.004, dur - fadeOut));
      gain.gain.linearRampToValueAtTime(0.0001, now + dur);
    }

    node.connect(gain);

    let panner: PannerNode | null = null;
    if (opts?.position) {
      panner = this.ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = opts.refDistance ?? 2.4;
      panner.maxDistance = opts.maxDistance ?? 32;
      panner.rolloffFactor = 1.25;
      panner.positionX.value = opts.position.x;
      panner.positionY.value = opts.position.y;
      panner.positionZ.value = opts.position.z;
      gain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      gain.connect(this.sfxGain);
    }

    src.onended = () => {
      try {
        src.disconnect();
        gain.disconnect();
        panner?.disconnect();
      } catch {
        // ignore
      }
    };

    const offset = opts?.offset ?? 0;
    if (opts?.maxDuration !== undefined) {
      src.start(now, offset, opts.maxDuration);
    } else {
      src.start(now, offset);
    }
  }

  private seamlessBeds = new Map<SoundId, AudioBuffer>();

  private seamless(id: SoundId, src: AudioBuffer): AudioBuffer {
    const done = this.seamlessBeds.get(id);
    if (done) return done;
    const sr = src.sampleRate;
    const isLongMusic = src.duration > 120;
    const from = Math.floor((isLongMusic ? Math.min(14, src.duration * 0.1) : Math.min(0.06, src.duration * 0.02)) * sr);
    const tailTrim = Math.floor((isLongMusic ? Math.min(44, src.duration * 0.22) : Math.min(0.06, src.duration * 0.02)) * sr);
    const fold = Math.floor((isLongMusic ? Math.min(8, src.duration * 0.08) : Math.min(1.2, src.duration * 0.16)) * sr);
    const len = src.length - tailTrim - from - fold;
    if (len <= fold || fold < 32) return src;
    const out = this.ctx!.createBuffer(src.numberOfChannels, len, sr);
    for (let c = 0; c < src.numberOfChannels; c++) {
      const a = src.getChannelData(c);
      const b = out.getChannelData(c);
      b.set(a.subarray(from, from + len));
      for (let i = 0; i < fold; i++) {
        const t = (i / fold) * Math.PI * 0.5;
        b[i] = a[from + i] * Math.sin(t) + a[from + len + i] * Math.cos(t);
      }
    }
    this.seamlessBeds.set(id, out);
    return out;
  }

  public async startLoop(
    key: string,
    id: SoundId,
    opts: {
      volume: number;
      category: 'ambience' | 'music';
      fadeInSec?: number;
      rate?: number;
      lowpassHz?: number;
      position?: THREE.Vector3;
      refDistance?: number;
      maxDistance?: number;
    }
  ): Promise<void> {
    if (!this.ctx) return;
    if (this.loops.has(key)) {
      this.setLoopVolume(key, opts.volume, opts.fadeInSec ?? 0.6);
      return;
    }
    const gen = (this.loopGen.get(key) ?? 0) + 1;
    this.loopGen.set(key, gen);
    let buffer = await this.loadBuffer(id);
    // Abort if stopLoop/stopAllLoops or a newer startLoop superseded this async load
    if (!buffer || !this.ctx || this.loops.has(key) || this.loopGen.get(key) !== gen) return;
    if (buffer.duration > 2.0) buffer = this.seamless(id, buffer);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = opts.rate ?? 1.0;

    let node: AudioNode = src;
    let filter: BiquadFilterNode | undefined;
    if (opts.lowpassHz) {
      filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = opts.lowpassHz;
      node.connect(filter);
      node = filter;
    }

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    const fade = opts.fadeInSec ?? 0.9;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, opts.volume), now + fade);
    node.connect(gain);

    const bus = opts.category === 'music' ? this.musicGain! : this.ambienceGain!;
    let panner: PannerNode | undefined;
    if (opts.position) {
      panner = this.ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = opts.refDistance ?? 2.2;
      panner.maxDistance = opts.maxDistance ?? 22;
      panner.rolloffFactor = 1.4;
      panner.positionX.value = opts.position.x;
      panner.positionY.value = opts.position.y;
      panner.positionZ.value = opts.position.z;
      gain.connect(panner);
      panner.connect(bus);
    } else {
      gain.connect(bus);
    }

    src.start(now, 0);
    this.loops.set(key, { id, source: src, gain, filter, panner, category: opts.category });
  }

  public setLoopVolume(key: string, volume: number, rampSec = 0.5): void {
    const loop = this.loops.get(key);
    if (!loop || !this.ctx) return;
    loop.gain.gain.setTargetAtTime(Math.max(0.0001, volume), this.ctx.currentTime, Math.max(0.03, rampSec / 3));
  }

  public setLoopPosition(key: string, pos: THREE.Vector3): void {
    const loop = this.loops.get(key);
    if (!loop?.panner || !this.ctx) return;
    const t = this.ctx.currentTime;
    loop.panner.positionX.setValueAtTime(pos.x, t);
    loop.panner.positionY.setValueAtTime(pos.y, t);
    loop.panner.positionZ.setValueAtTime(pos.z, t);
  }

  public stopLoop(key: string, fadeOutSec = 0.45): void {
    // Bump generation so any in-flight startLoop for this key aborts cleanly
    this.loopGen.set(key, (this.loopGen.get(key) ?? 0) + 1);
    const loop = this.loops.get(key);
    if (!loop || !this.ctx) return;
    this.loops.delete(key);
    const now = this.ctx.currentTime;
    try {
      const gParam = loop.gain.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
      if (typeof gParam.cancelAndHoldAtTime === 'function') {
        gParam.cancelAndHoldAtTime(now);
      } else {
        gParam.cancelScheduledValues(now);
        gParam.setValueAtTime(Math.max(0.0001, gParam.value), now);
      }
      gParam.linearRampToValueAtTime(0.0001, now + fadeOutSec);
      loop.source.onended = () => {
        try {
          loop.source.disconnect();
          loop.filter?.disconnect();
          loop.gain.disconnect();
          loop.panner?.disconnect();
        } catch {
          // ignore
        }
      };
      loop.source.stop(now + fadeOutSec + 0.05);
    } catch {
      // ignore
    }
  }

  public stopAllLoops(fadeOutSec = 0.4): void {
    for (const key of Array.from(this.loopGen.keys())) {
      this.loopGen.set(key, (this.loopGen.get(key) ?? 0) + 1);
    }
    for (const key of Array.from(this.loops.keys())) {
      this.stopLoop(key, fadeOutSec);
    }
  }

  /**
   * Raw 1970s camcorder-clipped service revolver gunshot:
   * - Instant transient crack + saturated low-end punch + open-plains slap echo tail
   */
  public playGunshot(position?: THREE.Vector3): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    let panner: PannerNode | null = null;
    let outDest: AudioNode = this.sfxGain;
    if (position) {
      panner = ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = 4.0;
      panner.maxDistance = 120.0;
      panner.rolloffFactor = 1.0;
      panner.positionX.setValueAtTime(position.x, now);
      panner.positionY.setValueAtTime(position.y, now);
      panner.positionZ.setValueAtTime(position.z, now);
      panner.connect(this.sfxGain);
      outDest = panner;
    }

    // 1. White-noise explosive transient + reverb tail (reuses shared noise buffer — zero allocation!)
    const noiseBuf = this.getSharedNoiseBuffer();
    if (noiseBuf) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.setValueAtTime(3400, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.55);
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.getRadioDistortionCurve() as Float32Array<ArrayBuffer>;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(position ? 0.72 : 0.95, now);
      nGain.gain.exponentialRampToValueAtTime(0.18, now + 0.14);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
      noiseSrc.connect(bp);
      bp.connect(shaper);
      shaper.connect(nGain);
      nGain.connect(outDest);
      noiseSrc.onended = () => {
        try {
          noiseSrc.disconnect();
          bp.disconnect();
          shaper.disconnect();
          nGain.disconnect();
          panner?.disconnect();
        } catch {
          // ignore
        }
      };
      noiseSrc.start(now, Math.random() * 0.25, 0.95);
    } else if (panner) {
      window.setTimeout(() => {
        try {
          panner?.disconnect();
        } catch {
          // ignore
        }
      }, 450);
    }

    // 2. Chest-thumping sub punch
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.19);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(position ? 0.56 : 0.88, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(oGain);
    oGain.connect(outDest);
    osc.onended = () => {
      try {
        osc.disconnect();
        oGain.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(now);
    osc.stop(now + 0.26);
  }

  /** Dry empty revolver hammer click when out of rounds: crisp mechanical impulse, never chiptune square wave. */
  public playDryClick(): void {
    if (!this.ctx || !this.sfxGain) return;
    if (this.buffers.has('sfx_switch')) {
      void this.playOneShot('sfx_switch', { volume: 0.36, rate: 1.95, highpassHz: 1100, maxDuration: 0.065 });
      return;
    }
    const buf = this.getSharedNoiseBuffer();
    if (!buf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Two tight steel impulses: sear release + firing pin strike on empty chamber
    for (const [delay, freq, q, dur, amp] of [
      [0.0, 2900, 3.2, 0.014, 0.34],
      [0.016, 4400, 2.4, 0.018, 0.42],
    ] as const) {
      const t = now + delay;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t);
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxGain);
      src.onended = () => {
        try {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      src.start(t, Math.random() * 0.5, dur + 0.008);
    }
  }

  /** Helper: route a node to sfxGain either directly or via a self-cleaning 3D PannerNode. */
  private spatializeSfx(position?: THREE.Vector3, refDist = 5.0, maxDist = 90.0, ttlSec = 4.5): AudioNode {
    if (!this.ctx || !this.sfxGain) throw new Error('Audio not initialized');
    if (!position) return this.sfxGain;
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = 1.05;
    p.positionX.value = position.x;
    p.positionY.value = position.y;
    p.positionZ.value = position.z;
    p.connect(this.sfxGain);
    window.setTimeout(() => {
      try {
        p.disconnect();
      } catch {
        // ignore
      }
    }, Math.max(400, Math.round((ttlSec + 0.4) * 1000)));
    return p;
  }

  /** Deep analog horror sub-bass impact drop (Door 7, hand yank, Unclean lurch) */
  public playSubDrop(intensity = 0.8, durationSec = 1.35, position?: THREE.Vector3): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.spatializeSfx(position, 6, 80, durationSec + 0.2);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(86, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + durationSec);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(64, now);
    osc2.frequency.exponentialRampToValueAtTime(22, now + durationSec);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 135;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.85, intensity * 0.66), now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(lp);
    osc2.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + durationSec + 0.05);
    osc2.stop(now + durationSec + 0.05);
  }

  /** Heavy, sickening scraping/dragging sound (loops shared brown noise so 2.4s cues never truncate!). */
  public playWetDrag(volume = 0.55, durationSec = 1.1, position?: THREE.Vector3): void {
    if (!this.ctx || !this.sfxGain) return;
    const buf = this.getSharedBrownBuffer();
    if (!buf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = Math.max(0.2, durationSec);
    const dest = this.spatializeSfx(position, 4, 70, dur + 0.2);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(240, now);
    bp.frequency.linearRampToValueAtTime(110, now + dur);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(volume, now + dur * 0.42);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.2);
    src.stop(now + dur + 0.04);
  }

  /** Eerie 1950s 'Faithful OS' retro two-tone standby bell chime */
  public playFaithfulOSChime(): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [587.33, 440.0, 329.63]; // D5 -> A4 -> E4 hollow liturgical triad
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.24;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.05);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t0);
      osc.stop(t0 + 1.1);
    });
  }

  /** Colossal low-frequency groaning vibration (canon Green Test egress) */
  public playSubterraneanGroan(durationSec = 4.6): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(46, now);
    oscA.frequency.linearRampToValueAtTime(34, now + durationSec * 0.65);
    oscA.frequency.exponentialRampToValueAtTime(22, now + durationSec);

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(69, now);
    oscB.frequency.linearRampToValueAtTime(50, now + durationSec);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, now);
    lp.frequency.linearRampToValueAtTime(88, now + durationSec);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.65, now + 0.55);
    g.gain.setValueAtTime(0.60, now + durationSec * 0.62);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    oscA.connect(lp);
    oscB.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + durationSec + 0.1);
    oscB.stop(now + durationSec + 0.1);
  }

  /** Capacitive flat-panel touch tone for X.E.A. Faithful OS keyboard & elevator touch keypad */
  public playTouchKeyBeep(error = false): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = error ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(error ? 210 : 880, now);
    if (error) {
      osc.frequency.linearRampToValueAtTime(140, now + 0.22);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(error ? 0.22 : 0.10, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + (error ? 0.28 : 0.08));
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + (error ? 0.3 : 0.09));
  }

  /** Vintage elevator brass arrival ding or eerie hollow shaft drag past missing floors 13 / 113 */
  public playElevatorCue(kind: 'ding' | 'missing_floor_drag'): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (kind === 'ding') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046.5, now); // C6 brass bell
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(2093.0, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.08, now);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(g);
      osc2.connect(g2);
      g.connect(this.sfxGain);
      g2.connect(this.sfxGain);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 1.4);
      osc2.stop(now + 0.6);
      return;
    }
    // Hollow metallic shaft resonance drag as elevator passes empty floor 13 / 113
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(78, now);
    osc.frequency.linearRampToValueAtTime(52, now + 0.7);
    osc.frequency.linearRampToValueAtTime(72, now + 1.45);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 180;
    bp.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.55);
  }

  /** C4 breaching charge detonation on Floor 74's key-coded security door (zero buffer allocation!). */
  public playC4Detonation(position?: THREE.Vector3): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.spatializeSfx(position, 6, 80, 1.9);

    const buf = this.getSharedNoiseBuffer();
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 1.45);
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.getRadioDistortionCurve() as Float32Array<ArrayBuffer>;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.92, now);
      g.gain.exponentialRampToValueAtTime(0.24, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
      src.connect(lp);
      lp.connect(shaper);
      shaper.connect(g);
      g.connect(dest);
      src.start(now, Math.random() * 0.3);
      src.stop(now + 1.65);
    }

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.88, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(og);
    og.connect(dest);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  /** Terrifying skyward resonant bellow emitted by the colossal Unclean (supports 3D position!). */
  public playUncleanBellow(durationSec = 3.8, position?: THREE.Vector3): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.spatializeSfx(position, 14, 180, durationSec + 0.3);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(74, now);
    osc1.frequency.linearRampToValueAtTime(118, now + 0.55);
    osc1.frequency.linearRampToValueAtTime(92, now + durationSec * 0.68);
    osc1.frequency.exponentialRampToValueAtTime(38, now + durationSec);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(77.5, now);
    osc2.frequency.linearRampToValueAtTime(123.5, now + 0.55);
    osc2.frequency.exponentialRampToValueAtTime(36, now + durationSec);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(310, now);
    formant.frequency.linearRampToValueAtTime(520, now + 0.65);
    formant.frequency.linearRampToValueAtTime(210, now + durationSec);
    formant.Q.value = 2.6;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getRadioDistortionCurve() as Float32Array<ArrayBuffer>;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.66, now + 0.35);
    g.gain.setValueAtTime(0.60, now + durationSec * 0.62);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc1.connect(formant);
    osc2.connect(formant);
    formant.connect(shaper);
    shaper.connect(g);
    g.connect(dest);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + durationSec + 0.1);
    osc2.stop(now + durationSec + 0.1);
  }

  public updateListener(camera: THREE.Camera): void {
    if (!this.ctx) return;
    const pos = this._lPos;
    const fwd = this._lFwd;
    const up = this._lUp;
    camera.getWorldPosition(pos);
    camera.getWorldDirection(fwd);
    if (pos.distanceToSquared(this._prevLPos) < 1e-6 && fwd.distanceToSquared(this._prevLFwd) < 1e-6) {
      return;
    }
    this._prevLPos.copy(pos);
    this._prevLFwd.copy(fwd);
    camera.getWorldQuaternion(this._lQuat);
    up.set(0, 1, 0).applyQuaternion(this._lQuat);
    const listener = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(pos.x, t);
      listener.positionY.setValueAtTime(pos.y, t);
      listener.positionZ.setValueAtTime(pos.z, t);
      listener.forwardX.setValueAtTime(fwd.x, t);
      listener.forwardY.setValueAtTime(fwd.y, t);
      listener.forwardZ.setValueAtTime(fwd.z, t);
      listener.upX.setValueAtTime(up.x, t);
      listener.upY.setValueAtTime(up.y, t);
      listener.upZ.setValueAtTime(up.z, t);
    } else if (typeof listener.setPosition === 'function' && typeof listener.setOrientation === 'function') {
      listener.setPosition(pos.x, pos.y, pos.z);
      listener.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }
}
