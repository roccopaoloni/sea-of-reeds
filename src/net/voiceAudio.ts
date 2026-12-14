import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { GameSettings } from '../engine/settings';
import { GameArea } from './protocol';

export type MicState = 'idle' | 'ready' | 'denied' | 'unavailable';

interface RemoteVoiceChannel {
  peerId: string;
  stream: MediaStream;
  audioEl: HTMLAudioElement;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  analyserData: Uint8Array<ArrayBuffer>;
  panner: PannerNode;
  proxGain: GainNode;
  radioHp: BiquadFilterNode;
  radioPeak: BiquadFilterNode;
  radioLp: BiquadFilterNode;
  radioShaper: WaveShaperNode;
  radioGain: GainNode;
  isSpeaking: boolean;
  lastRadioMode: boolean;
}

/**
 * WebRTC Voice Audio Engine:
 * - Captures local microphone (with silent dummy fallback stream so mic-less players can still hear teammates)
 * - Gates microphone via Push-to-Talk (V) or Open Mic + Mute toggle (M)
 * - Routes each remote teammate's WebRTC MediaStream through dual Web Audio paths:
 *   1) Crisp 3D spatialized PannerNode when close & at same elevation (proximity voice)
 *   2) 1974 tether-radio bandpass + carbon-mic saturation when far away, separated by the 48m shaft, or spectating
 */
export class VoiceAudioManager {
  private audio: AudioEngine;
  private settings: GameSettings;

  private localMicStream: MediaStream | null = null;
  private localMicSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localAnalyserData: Uint8Array<ArrayBuffer> | null = null;
  private silentFallbackStream: MediaStream | null = null;

  private remoteChannels: Map<string, RemoteVoiceChannel> = new Map();
  private micState: MicState = 'idle';
  private pttHeld = false;
  private localSpeaking = false;

  constructor(audio: AudioEngine, settings: GameSettings) {
    this.audio = audio;
    this.settings = settings;
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.updateLocalMicTrackEnabled();
  }

  public setPttHeld(held: boolean): void {
    if (this.pttHeld === held) return;
    this.pttHeld = held;
    this.updateLocalMicTrackEnabled();
  }

  public getMicState(): MicState {
    return this.micState;
  }

  public isTransmitting(): boolean {
    if (this.micState !== 'ready' || !this.localMicStream) return false;
    if (this.settings.micMuted) return false;
    return this.settings.voiceMode === 'open' || this.pttHeld;
  }

  public isLocalSpeaking(): boolean {
    return this.isTransmitting() && this.localSpeaking;
  }

  public isRemoteSpeaking(peerId: string): boolean {
    return this.remoteChannels.get(peerId)?.isSpeaking ?? false;
  }

  public isRemoteOnRadio(peerId: string): boolean {
    return this.remoteChannels.get(peerId)?.lastRadioMode ?? false;
  }

  /**
   * Request microphone permission once when hosting/joining a lobby.
   * Returns a MediaStream suitable for PeerJS voice calls (either real mic or silent dummy stream).
   */
  public async ensureLocalStream(): Promise<MediaStream | null> {
    this.audio.unlock();
    if (this.localMicStream) {
      this.updateLocalMicTrackEnabled();
      return this.localMicStream;
    }

    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        this.localMicStream = stream;
        this.micState = 'ready';
        this.setupLocalAnalyser(stream);
        this.updateLocalMicTrackEnabled();
        return stream;
      } catch (err) {
        const name = (err as { name?: string })?.name ?? '';
        this.micState = name === 'NotAllowedError' || name === 'PermissionDeniedError' ? 'denied' : 'unavailable';
      }
    } else {
      this.micState = 'unavailable';
    }

    return this.getSilentFallbackStream();
  }

  private getSilentFallbackStream(): MediaStream | null {
    if (this.silentFallbackStream) return this.silentFallbackStream;
    const ctx = this.audio.getContext();
    if (!ctx) return null;
    try {
      const dest = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      g.gain.value = 0;
      osc.connect(g);
      g.connect(dest);
      osc.start();
      this.silentFallbackStream = dest.stream;
      return dest.stream;
    } catch {
      return null;
    }
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    try {
      this.localMicSource?.disconnect();
      this.localMicSource = ctx.createMediaStreamSource(stream);
      this.localAnalyser = ctx.createAnalyser();
      this.localAnalyser.fftSize = 256;
      this.localAnalyserData = new Uint8Array(new ArrayBuffer(this.localAnalyser.frequencyBinCount));
      this.localMicSource.connect(this.localAnalyser);
    } catch {
      // ignore analyser failure
    }
  }

  private updateLocalMicTrackEnabled(): void {
    if (!this.localMicStream) return;
    const live = !this.settings.micMuted && (this.settings.voiceMode === 'open' || this.pttHeld);
    for (const track of this.localMicStream.getAudioTracks()) {
      track.enabled = live;
    }
  }

  public attachRemoteStream(peerId: string, stream: MediaStream): void {
    this.removeRemoteStream(peerId);
    this.audio.unlock();
    const ctx = this.audio.getContext();
    const voiceBus = this.audio.getVoiceBus();
    if (!ctx || !voiceBus) return;

    // Chromium requires a muted <audio> element attached to the remote WebRTC MediaStream
    // for MediaStreamAudioSourceNode to pull decoded audio frames reliably.
    const audioEl = document.createElement('audio');
    audioEl.srcObject = stream;
    audioEl.muted = true;
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.style.display = 'none';
    document.body.appendChild(audioEl);
    audioEl.play().catch(() => {});

    const source = ctx.createMediaStreamSource(stream);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    const analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    source.connect(analyser);

    // Path 1: 3D spatialized proximity voice
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 2.4;
    panner.maxDistance = 28.0;
    panner.rolloffFactor = 1.25;

    const proxGain = ctx.createGain();
    proxGain.gain.value = 1.0;

    source.connect(panner);
    panner.connect(proxGain);
    proxGain.connect(voiceBus);

    // Path 2: 1974 Foundation tether-radio DSP (for long distance / bunker separation / spectating)
    const radioHp = ctx.createBiquadFilter();
    radioHp.type = 'highpass';
    radioHp.frequency.value = 420;
    radioHp.Q.value = 1.2;

    const radioPeak = ctx.createBiquadFilter();
    radioPeak.type = 'peaking';
    radioPeak.frequency.value = 1320;
    radioPeak.Q.value = 1.4;
    radioPeak.gain.value = 5.5;

    const radioLp = ctx.createBiquadFilter();
    radioLp.type = 'lowpass';
    radioLp.frequency.value = 2150;
    radioLp.Q.value = 1.05;

    const radioShaper = ctx.createWaveShaper();
    radioShaper.curve = this.audio.getSharedRadioDistortionCurve() as Float32Array<ArrayBuffer>;
    radioShaper.oversample = '2x';

    const radioGain = ctx.createGain();
    radioGain.gain.value = 0.0;

    source.connect(radioHp);
    radioHp.connect(radioPeak);
    radioPeak.connect(radioLp);
    radioLp.connect(radioShaper);
    radioShaper.connect(radioGain);
    radioGain.connect(voiceBus);

    this.remoteChannels.set(peerId, {
      peerId,
      stream,
      audioEl,
      source,
      analyser,
      analyserData,
      panner,
      proxGain,
      radioHp,
      radioPeak,
      radioLp,
      radioShaper,
      radioGain,
      isSpeaking: false,
      lastRadioMode: false,
    });
  }

  public removeRemoteStream(peerId: string): void {
    const ch = this.remoteChannels.get(peerId);
    if (!ch) return;
    try {
      ch.source.disconnect();
      ch.analyser.disconnect();
      ch.panner.disconnect();
      ch.proxGain.disconnect();
      ch.radioHp.disconnect();
      ch.radioPeak.disconnect();
      ch.radioLp.disconnect();
      ch.radioShaper.disconnect();
      ch.radioGain.disconnect();
      ch.audioEl.pause();
      ch.audioEl.srcObject = null;
      ch.audioEl.remove();
    } catch {
      // ignore cleanup errors
    }
    this.remoteChannels.delete(peerId);
  }

  public update(
    listenerPos: THREE.Vector3,
    listenerArea: GameArea,
    listenerUnderground: boolean,
    listenerSpectating: boolean,
    getRemoteInfo: (peerId: string) => { pos: THREE.Vector3; area: GameArea; underground: boolean } | null
  ): void {
    // 1. Detect local voice activity
    if (this.isTransmitting() && this.localAnalyser && this.localAnalyserData) {
      this.localAnalyser.getByteTimeDomainData(this.localAnalyserData);
      let peak = 0;
      for (let i = 0; i < this.localAnalyserData.length; i++) {
        const v = Math.abs(this.localAnalyserData[i] - 128) / 128;
        if (v > peak) peak = v;
      }
      this.localSpeaking = peak > 0.045;
    } else {
      this.localSpeaking = false;
    }

    const ctx = this.audio.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 2. Update each remote peer's 3D panner & proximity-vs-radio crossfade
    for (const [peerId, ch] of this.remoteChannels) {
      ch.analyser.getByteTimeDomainData(ch.analyserData);
      let peak = 0;
      for (let i = 0; i < ch.analyserData.length; i++) {
        const v = Math.abs(ch.analyserData[i] - 128) / 128;
        if (v > peak) peak = v;
      }
      ch.isSpeaking = peak > 0.04;

      const info = getRemoteInfo(peerId);
      if (!info) {
        ch.proxGain.gain.setTargetAtTime(0.0, now, 0.08);
        ch.radioGain.gain.setTargetAtTime(0.75, now, 0.08);
        ch.lastRadioMode = true;
        continue;
      }

      // Position panner at remote explorer's head height
      const hx = info.pos.x;
      const hy = info.pos.y + 1.56;
      const hz = info.pos.z;
      if (ch.panner.positionX) {
        ch.panner.positionX.setTargetAtTime(hx, now, 0.04);
        ch.panner.positionY.setTargetAtTime(hy, now, 0.04);
        ch.panner.positionZ.setTargetAtTime(hz, now, 0.04);
      }

      const separated =
        listenerSpectating ||
        info.area !== listenerArea ||
        info.underground !== listenerUnderground;

      let radioBlend = 0;
      if (separated) {
        radioBlend = 1.0;
      } else {
        const dist = Math.hypot(hx - listenerPos.x, hy - (listenerPos.y + 1.56), hz - listenerPos.z);
        // Pure crisp proximity under 12m; smooth crossfade into 1974 tether-radio 12m..22m
        radioBlend = THREE.MathUtils.clamp((dist - 12.0) / 10.0, 0, 1);
      }

      ch.lastRadioMode = radioBlend > 0.55;
      const proxLevel = 1.0 - radioBlend * 0.94;
      const radioLevel = radioBlend * 0.85;
      ch.proxGain.gain.setTargetAtTime(proxLevel, now, 0.08);
      ch.radioGain.gain.setTargetAtTime(radioLevel, now, 0.08);
    }
  }

  public disposeAllRemote(): void {
    for (const id of [...this.remoteChannels.keys()]) {
      this.removeRemoteStream(id);
    }
  }

  public stopLocalMic(): void {
    if (this.localMicStream) {
      for (const t of this.localMicStream.getTracks()) {
        t.stop();
      }
      this.localMicStream = null;
    }
    this.localMicSource?.disconnect();
    this.localMicSource = null;
    this.localAnalyser = null;
    this.localAnalyserData = null;
    this.micState = 'idle';
    this.localSpeaking = false;
  }
}
