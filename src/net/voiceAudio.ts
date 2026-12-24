import { SpeechGate } from './speechGate';
import { VoiceEcho } from './voiceEcho';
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
  // Path 1: 3D spatialized proximity voice with distance air-absorption & echo
  proxHp: BiquadFilterNode;
  proxAirLp: BiquadFilterNode;
  panner: PannerNode;
  proxGain: GainNode;
  echoDelay: DelayNode;
  echoFb: GainNode;
  echoLp: BiquadFilterNode;
  echoWetGain: GainNode;
  // Path 2: 1974 Foundation tether-radio DSP (distant / shaft-separated)
  radioHp: BiquadFilterNode;
  radioPeak: BiquadFilterNode;
  radioLp1: BiquadFilterNode;
  radioLp2: BiquadFilterNode;
  radioShaper: WaveShaperNode;
  radioGain: GainNode;
  staticSrc: AudioBufferSourceNode;
  staticBp: BiquadFilterNode;
  staticGain: GainNode;
  // Voice activity & radio state
  isSpeaking: boolean;
  speechEnvelope: number;
  lastRadioMode: boolean;
}

/** How much of a dead voice gets through at this moment: it comes and goes, and it is mostly gone. */
function dropout(t: number): number {
  const w = Math.sin(t * 5.3) + Math.sin(t * 8.9 + 1.7) + Math.sin(t * 13.1 + 4);
  return w > 0.1 ? 1 : w > -0.7 ? 0.35 : 0.04;
}

/**
 * WebRTC Voice Audio Engine:
 * - Captures local microphone (with silent dummy fallback stream so mic-less players can still hear teammates)
 * - Spectators listen from the head of whoever they watch, and never lose the rest of the living
 * - Gates microphone via Push-to-Talk (V) or Open Mic + Mute toggle (M)
 * - Routes each remote teammate's WebRTC MediaStream through two strongly differentiated Web Audio paths:
 *   1) True 3D HRTF proximity voice (0..26m):
 *      - Steep, natural distance attenuation (clear 0..2.2m, noticeably quieter at 6m, faint at 15m, gone by 26m)
 *      - Progressive air-absorption lowpass (14kHz -> 950Hz) and bass rolloff (70Hz -> 280Hz)
 *      - Distance-scaled spatial slapback echo (tight concrete corridor bounce underground, wider open-plains echo outdoors)
 *   2) Degraded 1974 Foundation tether-radio (>18m or separated by shaft/floor/area):
 *      - Strict narrowband telephone/walkie-talkie filter (660Hz HP -> 1380Hz nasal peak -> dual 1850Hz LP)
 *      - Carbon-mic saturation with level compensation (NEVER louder than close-up voice!)
 *      - Gated static hiss ONLY while the remote teammate speaks, plus further volume & signal fade at extreme range (>45m)
 */
export class VoiceAudioManager {
  private audio: AudioEngine;
  private settings: GameSettings;

  private localMicStream: MediaStream | null = null;
  private localMicSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localAnalyserData: Uint8Array<ArrayBuffer> | null = null;
  private silentFallbackStream: MediaStream | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  private remoteChannels: Map<string, RemoteVoiceChannel> = new Map();
  private micState: MicState = 'idle';
  /** Set by the player's answer to the microphone notice. Nothing opens the microphone until it is true. */
  public micAllowed = false;
  private opening: Promise<MediaStream | null> | null = null;
  private micSession = 0;
  private pttHeld = false;
  private localSpeaking = false;
  private gate = new SpeechGate();
  /** What the others have said, kept for whatever is behind the doors in Red. */
  public readonly echo = new VoiceEcho();
  private gateAt = 0;
  /** The dead are whispering: the microphone is open whatever the talk key is doing. */
  private forcedOpen = false;
  /** Dead teammates this player can hear, and until when. */
  private whispers = new Map<string, number>();
  private playingUntil = 0;
  public readonly listener = new THREE.Vector3();

  constructor(audio: AudioEngine, settings: GameSettings) {
    this.audio = audio;
    this.settings = settings;
    this.echo.enabled = settings.voiceEcho;
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.echo.enabled = settings.voiceEcho;
    if (!settings.voiceEcho) this.echo.clear();
    this.updateLocalMicTrackEnabled();
  }

  public setPttHeld(held: boolean): void {
    if (this.pttHeld === held) return;
    this.pttHeld = held;
    this.updateLocalMicTrackEnabled();
  }

  public setForcedOpen(open: boolean): void {
    if (this.forcedOpen === open) return;
    this.forcedOpen = open;
    this.updateLocalMicTrackEnabled();
  }

  public canTalk(): boolean {
    return this.micState === 'ready' && this.localMicStream !== null && !this.settings.micMuted;
  }

  /** 0 when silent, up to 1 when shouting. */
  public localLoudness(): number {
    return this.isLocalSpeaking() ? Math.max(0.05, this.gate.loudness) : 0;
  }

  /** For a few seconds this player can hear one of the dead. */
  public openWhisper(peerId: string, sec: number): void {
    this.whispers.set(peerId, performance.now() + sec * 1000);
  }

  /**
   * Play back something somebody said. `radio` is the far end of the cable, `whisper` is what is left of the dead.
   * Returns its length in seconds.
   */
  public playClip(
    buf: AudioBuffer,
    o: { pos?: THREE.Vector3; volume?: number; muffle?: number; rate?: number; offset?: number; radio?: boolean; whisper?: boolean }
  ): number {
    const ctx = this.audio.getContext();
    const bus = this.audio.getVoiceBus();
    if (!ctx || !bus) return 0;
    const rate = o.rate ?? 1;
    const offset = o.offset ?? 0;
    const sec = (buf.duration - offset) / rate;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = o.volume ?? 1;
    const used: AudioNode[] = [src, gain];
    let node: AudioNode = src;
    const filter = (type: BiquadFilterType, hz: number, q = 0.7): void => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      node.connect(f);
      node = f;
      used.push(f);
    };
    if (o.radio || o.whisper) {
      filter('highpass', o.radio ? 660 : 420, 1.2);
      filter('lowpass', o.radio ? 1700 : 1180, 1.1);
      const hiss = ctx.createBufferSource();
      hiss.buffer = this.getNoiseBuffer(ctx);
      const level = ctx.createGain();
      level.gain.value = o.radio ? 0.05 : 0.035;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1350;
      hiss.connect(band).connect(level).connect(bus);
      hiss.start(now, Math.random());
      hiss.stop(now + sec + 0.15);
      hiss.onended = () => level.disconnect();
    }
    if (o.muffle) filter('lowpass', o.muffle, 0.5);
    if (o.whisper) {
      const v = gain.gain.value;
      for (let t = 0; t < sec; t += 0.09) gain.gain.setTargetAtTime(v * dropout(t + now), now + t, 0.03);
    }
    node.connect(gain);
    if (o.pos) {
      const pan = ctx.createPanner();
      pan.panningModel = 'HRTF';
      pan.distanceModel = 'inverse';
      pan.refDistance = 3;
      pan.positionX.value = o.pos.x;
      pan.positionY.value = o.pos.y;
      pan.positionZ.value = o.pos.z;
      gain.connect(pan).connect(bus);
      used.push(pan);
    } else gain.connect(bus);
    src.onended = () => used.forEach((n) => n.disconnect());
    src.start(now, offset);
    this.playingUntil = performance.now() + sec * 1000 + 250;
    return sec;
  }

  public getMicState(): MicState {
    return this.micState;
  }

  public isTransmitting(): boolean {
    if (this.micState !== 'ready' || !this.localMicStream) return false;
    if (this.settings.micMuted) return false;
    return this.settings.voiceMode === 'open' || this.pttHeld || this.forcedOpen;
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
    if (!this.micAllowed) {
      this.stopLocalMic();
      this.micState = 'denied';
      return this.getSilentFallbackStream();
    }
    // One request at a time, or a slow answer to the browser's prompt opens the microphone twice
    this.opening ??= this.openMic().finally(() => (this.opening = null));
    return this.opening;
  }

  private async openMic(): Promise<MediaStream | null> {
    if (this.localMicStream) {
      this.updateLocalMicTrackEnabled();
      return this.localMicStream;
    }

    const session = this.micSession;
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
        if (session !== this.micSession) {
          // They left while the browser was still asking
          for (const t of stream.getTracks()) t.stop();
          return null;
        }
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

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.sharedNoiseBuffer && this.sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.sharedNoiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 2.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      // Slightly gritty radio crackle + white noise hiss
      const crackle = Math.random() < 0.0025 ? (Math.random() * 2 - 1) * 2.2 : 0;
      data[i] = Math.max(-1, Math.min(1, (Math.random() * 2 - 1) * 0.45 + crackle));
    }
    this.sharedNoiseBuffer = buf;
    return buf;
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    try {
      this.localMicSource?.disconnect();
      this.localMicSource = ctx.createMediaStreamSource(stream);
      this.localAnalyser = ctx.createAnalyser();
      this.localAnalyser.fftSize = 1024;
      this.localAnalyserData = new Uint8Array(new ArrayBuffer(this.localAnalyser.fftSize));
      this.localMicSource.connect(this.localAnalyser);
      this.echo.attach('self', ctx, this.localMicSource);
    } catch {
      // ignore analyser failure
    }
  }

  private updateLocalMicTrackEnabled(): void {
    if (!this.localMicStream) return;
    const live = !this.settings.micMuted && (this.settings.voiceMode === 'open' || this.pttHeld || this.forcedOpen);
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
    audioEl.volume = 0;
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
    this.echo.attach(peerId, ctx, source);

    // ---- Path 1: 3D spatialized proximity voice + air absorption + distance echo ----
    const proxHp = ctx.createBiquadFilter();
    proxHp.type = 'highpass';
    proxHp.frequency.value = 70;
    proxHp.Q.value = 0.7;

    const proxAirLp = ctx.createBiquadFilter();
    proxAirLp.type = 'lowpass';
    proxAirLp.frequency.value = 14000;
    proxAirLp.Q.value = 0.65;

    // Pure HRTF directionality; distance attenuation is driven explicitly by proxGain
    // so our curve is steep, unmistakable, and actually reaches silence at 26m.
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1.0;
    panner.maxDistance = 1000.0;
    panner.rolloffFactor = 0.0;

    const proxGain = ctx.createGain();
    proxGain.gain.value = 0.0;

    // Spatial distance slapback echo (bounces off concrete walls underground / open plains outdoors)
    const echoDelay = ctx.createDelay(0.35);
    echoDelay.delayTime.value = 0.075;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 1600;
    const echoFb = ctx.createGain();
    echoFb.gain.value = 0.34;
    const echoWetGain = ctx.createGain();
    echoWetGain.gain.value = 0.0;

    source.connect(proxHp);
    proxHp.connect(proxAirLp);
    // Dry spatial send
    proxAirLp.connect(panner);
    // Wet echo loop also spatialized at the remote speaker's 3D position
    proxAirLp.connect(echoDelay);
    echoDelay.connect(echoLp);
    echoLp.connect(echoFb);
    echoFb.connect(echoDelay);
    echoLp.connect(echoWetGain);
    echoWetGain.connect(panner);

    panner.connect(proxGain);
    proxGain.connect(voiceBus);

    // ---- Path 2: 1974 Foundation tether-radio DSP (strictly narrowband, quieter & static-laced) ----
    const radioHp = ctx.createBiquadFilter();
    radioHp.type = 'highpass';
    radioHp.frequency.value = 660;
    radioHp.Q.value = 1.45;

    const radioPeak = ctx.createBiquadFilter();
    radioPeak.type = 'peaking';
    radioPeak.frequency.value = 1380;
    radioPeak.Q.value = 1.8;
    radioPeak.gain.value = 3.8;

    const radioLp1 = ctx.createBiquadFilter();
    radioLp1.type = 'lowpass';
    radioLp1.frequency.value = 1850;
    radioLp1.Q.value = 1.4;

    const radioLp2 = ctx.createBiquadFilter();
    radioLp2.type = 'lowpass';
    radioLp2.frequency.value = 2050;
    radioLp2.Q.value = 0.9;

    const radioShaper = ctx.createWaveShaper();
    radioShaper.curve = this.audio.getSharedRadioDistortionCurve() as Float32Array<ArrayBuffer>;
    radioShaper.oversample = '2x';

    const radioGain = ctx.createGain();
    radioGain.gain.value = 0.0;

    source.connect(radioHp);
    radioHp.connect(radioPeak);
    radioPeak.connect(radioLp1);
    radioLp1.connect(radioLp2);
    radioLp2.connect(radioShaper);
    radioShaper.connect(radioGain);
    radioGain.connect(voiceBus);

    // Gated tether-radio static hiss (audible ONLY while remote peer is speaking on radio!)
    const staticSrc = ctx.createBufferSource();
    staticSrc.buffer = this.getNoiseBuffer(ctx);
    staticSrc.loop = true;
    const staticBp = ctx.createBiquadFilter();
    staticBp.type = 'bandpass';
    staticBp.frequency.value = 1350;
    staticBp.Q.value = 1.1;
    const staticGain = ctx.createGain();
    staticGain.gain.value = 0.0;

    staticSrc.connect(staticBp);
    staticBp.connect(staticGain);
    staticGain.connect(voiceBus);
    staticSrc.start(ctx.currentTime, Math.random() * 1.5);

    this.remoteChannels.set(peerId, {
      peerId,
      stream,
      audioEl,
      source,
      analyser,
      analyserData,
      proxHp,
      proxAirLp,
      panner,
      proxGain,
      echoDelay,
      echoFb,
      echoLp,
      echoWetGain,
      radioHp,
      radioPeak,
      radioLp1,
      radioLp2,
      radioShaper,
      radioGain,
      staticSrc,
      staticBp,
      staticGain,
      isSpeaking: false,
      speechEnvelope: 0,
      lastRadioMode: false,
    });
  }

  public removeRemoteStream(peerId: string): void {
    const ch = this.remoteChannels.get(peerId);
    if (!ch) return;
    this.echo.detach(peerId);
    try {
      ch.staticSrc.stop();
      ch.staticSrc.disconnect();
      ch.staticBp.disconnect();
      ch.staticGain.disconnect();
      ch.source.disconnect();
      ch.analyser.disconnect();
      ch.proxHp.disconnect();
      ch.proxAirLp.disconnect();
      ch.echoDelay.disconnect();
      ch.echoFb.disconnect();
      ch.echoLp.disconnect();
      ch.echoWetGain.disconnect();
      ch.panner.disconnect();
      ch.proxGain.disconnect();
      ch.radioHp.disconnect();
      ch.radioPeak.disconnect();
      ch.radioLp1.disconnect();
      ch.radioLp2.disconnect();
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

  /** Chilling 0.85s analog radio-cutoff static + carrier drop when a teammate dies. */
  public playTeammateRadioCutoff(): void {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const dur = 0.88;
    try {
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        d[i] = (Math.random() * 2 - 1) * (i < d.length * 0.65 ? 0.95 : 0.35);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + dur);
      bp.Q.value = 2.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.03);
      gain.gain.setValueAtTime(0.19, now + 0.52);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      // Dying carrier-tone pitch drop right as the channel cuts dead
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(980, now + 0.42);
      carrier.frequency.exponentialRampToValueAtTime(190, now + dur);
      const carrierGain = ctx.createGain();
      carrierGain.gain.setValueAtTime(0.0001, now);
      carrierGain.gain.setValueAtTime(0.055, now + 0.42);
      carrierGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      const dest = this.audio.getDrySfxBus?.() ?? ctx.destination;
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      carrier.connect(carrierGain);
      carrierGain.connect(dest);

      noise.start(now);
      noise.stop(now + dur + 0.02);
      carrier.start(now + 0.42);
      carrier.stop(now + dur + 0.02);
      window.setTimeout(() => {
        try {
          noise.disconnect();
          bp.disconnect();
          gain.disconnect();
          carrier.disconnect();
          carrierGain.disconnect();
        } catch {
          // ignore
        }
      }, 1100);
    } catch {
      // ignore WebAudio startup edge cases
    }
  }

  public update(
    listenerHeadPos: THREE.Vector3,
    listenerArea: GameArea,
    listenerUnderground: boolean,
    listenerSpectating: boolean,
    getRemoteInfo: (peerId: string) => {
      pos: THREE.Vector3;
      area: GameArea;
      underground: boolean;
      alive?: boolean;
      occluded?: boolean;
      /** The one this spectator is watching. */
      watched?: boolean;
    } | null
  ): void {
    this.listener.copy(listenerHeadPos);
    // 1. Detect local voice activity
    if (this.isTransmitting() && this.localAnalyser && this.localAnalyserData) {
      this.localAnalyser.getByteTimeDomainData(this.localAnalyserData);
      const t = performance.now();
      const dt = Math.min(0.1, (t - this.gateAt) / 1000);
      this.gateAt = t;
      let echo = t < this.playingUntil;
      for (const ch of this.remoteChannels.values()) echo ||= ch.isSpeaking;
      this.localSpeaking = this.gate.update(this.localAnalyserData, dt, echo);
    } else {
      this.gate.close();
      this.localSpeaking = false;
    }

    const ctx = this.audio.getContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    // 2. Update each remote peer's 3D proximity, air absorption, echo & 1974 tether-radio DSP
    for (const [peerId, ch] of this.remoteChannels) {
      ch.analyser.getByteTimeDomainData(ch.analyserData);
      let peak = 0;
      for (let i = 0; i < ch.analyserData.length; i++) {
        const v = Math.abs(ch.analyserData[i] - 128) / 128;
        if (v > peak) peak = v;
      }
      ch.isSpeaking = peak > 0.036;
      // Smooth envelope for gating radio static cleanly when remote peer speaks
      const envTarget = ch.isSpeaking ? Math.min(1, peak * 3.8) : 0;
      ch.speechEnvelope += (envTarget - ch.speechEnvelope) * (envTarget > ch.speechEnvelope ? 0.45 : 0.14);

      const info = getRemoteInfo(peerId);
      if (!info) {
        ch.proxGain.gain.setTargetAtTime(0.0, now, 0.06);
        ch.echoWetGain.gain.setTargetAtTime(0.0, now, 0.06);
        ch.radioGain.gain.setTargetAtTime(0.14, now, 0.06);
        ch.staticGain.gain.setTargetAtTime(ch.speechEnvelope * 0.022, now, 0.05);
        ch.lastRadioMode = true;
        continue;
      }

      // Dead-player isolation: living explorers NEVER hear dead spectators backseating!
      // Dead spectators can whisper softly to each other on a ghostly dead-carrier channel.
      const remoteDead = info.alive === false;
      if (remoteDead) {
        ch.proxGain.gain.setTargetAtTime(0.0, now, 0.05);
        ch.echoWetGain.gain.setTargetAtTime(0.0, now, 0.05);
        const until = this.whispers.get(peerId) ?? 0;
        if (!listenerSpectating && performance.now() < until) {
          // Four seconds, and half the words do not make it. Nothing on screen says who it was, or that it happened.
          ch.radioGain.gain.setTargetAtTime(0.2 * dropout(now), now, 0.03);
          ch.radioLp1.frequency.setTargetAtTime(1050, now, 0.05);
          ch.staticGain.gain.setTargetAtTime(0.02, now, 0.05);
          ch.isSpeaking = false;
        } else if (!listenerSpectating) {
          ch.radioGain.gain.setTargetAtTime(0.0, now, 0.05);
          ch.staticGain.gain.setTargetAtTime(0.0, now, 0.05);
          ch.isSpeaking = false;
        } else {
          ch.radioGain.gain.setTargetAtTime(0.11, now, 0.07);
          ch.radioLp1.frequency.setTargetAtTime(1180, now, 0.08);
          ch.staticGain.gain.setTargetAtTime(ch.speechEnvelope * 0.024, now, 0.04);
        }
        ch.lastRadioMode = true;
        continue;
      }

      // Position panner at remote explorer's head height
      const hx = info.pos.x;
      const hy = info.pos.y + 1.56;
      const hz = info.pos.z;
      if (ch.panner.positionX) {
        ch.panner.positionX.setTargetAtTime(hx, now, 0.03);
        ch.panner.positionY.setTargetAtTime(hy, now, 0.03);
        ch.panner.positionZ.setTargetAtTime(hz, now, 0.03);
      } else if (typeof ch.panner.setPosition === 'function') {
        ch.panner.setPosition(hx, hy, hz);
      }

      const dist = Math.hypot(hx - listenerHeadPos.x, hy - listenerHeadPos.y, hz - listenerHeadPos.z);
      const verticalFloorSep = Math.abs(hy - listenerHeadPos.y) > 4.2;

      const separated =
        !info.watched &&
        (info.area !== listenerArea || info.underground !== listenerUnderground || verticalFloorSep);

      if (separated) {
        // Separated by shaft, floor or area -> pure quiet gritty 1974 tether-radio
        // (radioShaper applies ~3x small-signal drive, so 0.13 post-shaper sits clearly quieter than close proximity)
        ch.proxGain.gain.setTargetAtTime(0.0, now, 0.06);
        ch.echoWetGain.gain.setTargetAtTime(0.0, now, 0.06);
        // Slightly weaker & static-heavier if across a huge distance/shaft
        const sepAtten = THREE.MathUtils.clamp(1.0 - (dist - 35.0) / 140.0, 0.52, 1.0);
        ch.radioGain.gain.setTargetAtTime((listenerSpectating ? 0.26 : 0.13) * sepAtten, now, 0.07);
        ch.radioLp1.frequency.setTargetAtTime(1620, now, 0.08);
        ch.staticGain.gain.setTargetAtTime(ch.speechEnvelope * (0.032 + (1.0 - sepAtten) * 0.03), now, 0.04);
        ch.lastRadioMode = true;
        continue;
      }

      // ---- Same area & elevation: steep, dramatic 3D proximity attenuation ----
      // Close (0..2.2m): 1.00 | 6m: ~0.46 | 10m: ~0.22 | 16m: ~0.08 | 24m: ~0.015 | >=26m: 0.0
      let proxLevel = 1.0;
      if (dist > 2.0) {
        const dEff = dist - 2.0;
        const rawCurve = 1.0 / (1.0 + Math.pow(dEff / 3.4, 1.65));
        const cutoffFade = 1.0 - THREE.MathUtils.smoothstep(dist, 20.0, 26.5);
        proxLevel = rawCurve * cutoffFade;
      }

      // Air absorption & proximity-bass loss: crisp 14kHz right beside you -> muffled 950Hz far away
      // Wall/door occlusion drops lowpass to ~720Hz, cuts proximity gain 55%, and boosts concrete echo
      const occluded = info.occluded === true;
      const airT = THREE.MathUtils.clamp((dist - 2.2) / 18.0, 0, 1);
      let airLpHz = 14000 * Math.pow(950 / 14000, airT); // perceptual logarithmic sweep
      const bodyHpHz = THREE.MathUtils.lerp(70, 290, airT);
      if (occluded) {
        airLpHz = Math.min(airLpHz, 720);
        proxLevel *= 0.45;
      }
      if (listenerSpectating) {
        // Whoever is out of it can still follow everybody
        proxLevel = Math.max(proxLevel, 0.4);
        airLpHz = Math.max(airLpHz, 2600);
      }

      // Spatial slapback echo grows with distance (tight concrete bounce underground, wider plains echo outside)
      const echoT = THREE.MathUtils.clamp((dist - 3.0) / 13.0, 0, 1);
      const echoDelaySec = listenerUnderground ? 0.058 : 0.112;
      const echoFbVal = listenerUnderground ? 0.38 : 0.24;
      const echoWet = Math.min(0.75, echoT * (listenerUnderground ? 0.52 : 0.34) * (occluded ? 1.45 : 1.0));

      ch.proxAirLp.frequency.setTargetAtTime(airLpHz, now, 0.06);
      ch.proxHp.frequency.setTargetAtTime(bodyHpHz, now, 0.06);
      ch.echoDelay.delayTime.setTargetAtTime(echoDelaySec, now, 0.08);
      ch.echoFb.gain.setTargetAtTime(echoFbVal, now, 0.08);
      ch.echoWetGain.gain.setTargetAtTime(echoWet, now, 0.06);

      // 1974 Tether-radio ONLY fades in once truly far away (>18m..28m), and stays MUCH quieter & tinnier than close voice!
      // (Compensates for radioShaper's ~3x small-signal overdrive so distant radio never sounds loud like close proximity.)
      const radioBlend = THREE.MathUtils.smoothstep(dist, 18.0, 28.0);
      const farRadioFade = THREE.MathUtils.clamp(1.0 - (dist - 40.0) / 100.0, 0.45, 1.0);
      const radioLevel = radioBlend * 0.125 * farRadioFade;
      const radioLpHz = THREE.MathUtils.lerp(1850, 1360, THREE.MathUtils.clamp((dist - 25.0) / 70.0, 0, 1));
      const staticLevel = radioBlend * ch.speechEnvelope * (0.028 + (1.0 - farRadioFade) * 0.036);

      ch.proxGain.gain.setTargetAtTime(proxLevel, now, 0.05);
      ch.radioGain.gain.setTargetAtTime(radioLevel, now, 0.08);
      ch.radioLp1.frequency.setTargetAtTime(radioLpHz, now, 0.08);
      ch.staticGain.gain.setTargetAtTime(staticLevel, now, 0.04);
      ch.lastRadioMode = radioBlend > 0.5;
    }
  }

  public disposeAllRemote(): void {
    for (const id of [...this.remoteChannels.keys()]) {
      this.removeRemoteStream(id);
    }
  }

  public stopLocalMic(): void {
    this.micSession++;
    this.echo.detach('self');
    this.forcedOpen = false;
    this.whispers.clear();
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
