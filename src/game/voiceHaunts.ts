import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { HorrorAudio } from '../engine/horrorAudio';
import type { CoopEvent } from '../net/protocol';
import type { VoiceAudioManager } from '../net/voiceAudio';
import type { CoopFrame } from './coop';

export type HauntKind = 'wrong' | 'again' | 'extra' | 'lull' | 'whisper';

/** Which stages each scare is still owed in. Kept in the save, so one playthrough over several evenings is still one. */
export interface HauntPlan {
  room: string;
  /** The furthest stage it has been taken to. */
  reached: number;
  left: Record<HauntKind, number[]>;
}

export interface VoiceFrame extends CoopFrame {
  /** 0 when this player is silent, up to 1 when they are shouting. */
  talking: number;
  stage: number;
  reeds: boolean;
  /** The door in Blue that answers, while it is still shut. */
  door: THREE.Vector3 | null;
}

export interface VoiceHooks {
  send: (ev: CoopEvent) => void;
  /** Show a unit on the talk indicator that is not in the lobby. */
  phantom: (slot: number, sec: number) => void;
  loadPlan: () => HauntPlan | null;
  savePlan: (plan: HauntPlan) => void;
}

const KINDS: HauntKind[] = ['wrong', 'again', 'extra', 'lull', 'whisper'];
const STAGES = ['blue', 'green', 'violet', 'yellow'];
const SECOND = 0.6;
const WHISPER_SEC = 4;
const WHISPER_COOL = 40;
/** Seconds before anything in a level, and between any two scares for the same player. */
const FIRST = [70, 180] as const;
const GAP = [150, 270] as const;
/** After one player's scare, how long everybody else is left alone. */
const GROUP_HOLD = 45;
const LULL_FADE = 9;
const between = ([a, b]: readonly [number, number]): number => a + Math.random() * (b - a);

/** One or two of each scare for the whole playthrough, each in a different stage. Red is left out: its doors already do this. */
export function makePlan(room: string, stage: number): HauntPlan {
  const left = {} as Record<HauntKind, number[]>;
  for (const k of KINDS) {
    const open = STAGES.map((_, i) => i).filter((i) => i >= stage);
    const picks: number[] = [];
    while (open.length && picks.length < 2 && (picks.length === 0 || Math.random() < SECOND)) {
      picks.push(open.splice((Math.random() * open.length) | 0, 1)[0]);
    }
    left[k] = picks.sort((a, b) => a - b);
  }
  return { room, reached: stage, left };
}

/**
 * Things that listen to the squad talking, and things that talk back.
 *
 * - The dead can whisper to whoever they are watching, for four seconds, and most of it gets lost.
 * - The wrong friend, say it again, someone extra on the radio, the lull, and a whisper nobody sent.
 *   Rationed by a plan: once or twice each per player in a playthrough, never close together.
 * - The door in Blue that answers in a friend's voice.
 */
export class VoiceHaunts {
  private clock = 0;
  private area = '';
  private next = 0;
  private holdUntil = 0;
  private plan: HauntPlan | null = null;

  private spoke = new Map<string, number>();
  private chatter = 0;
  private wasTalking = false;
  private selfStart = 0;
  private selfEnd = -99;

  private whisperT = 0;
  private whisperCool = 0;

  private lullOn = false;
  private lullT = 0;
  private lullQuiet = 0;
  private lullOffered = false;
  private offer = 0;

  private doorTalk = new Map<string, number>();
  private doorDone = false;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private look = new THREE.Vector3();

  constructor(private audio: AudioEngine, private horror: HorrorAudio, private voice: VoiceAudioManager, private hooks: VoiceHooks) {}

  /** Between levels, or out of the lobby. */
  public leave(): void {
    if (this.area === '') return;
    this.area = '';
    this.endLull();
    this.stopWhisper();
  }

  private enter(f: VoiceFrame): void {
    this.leave();
    this.area = f.area;
    this.clock = 0;
    this.next = between(FIRST);
    this.holdUntil = 0;
    this.spoke.clear();
    this.chatter = 0;
    this.wasTalking = false;
    this.selfEnd = -99;
    this.whisperCool = 0;
    this.doorTalk.clear();
    this.doorDone = false;
    this.plan = null;
    if (!STAGES.includes(f.area)) return;
    // Back in Blue with other people, or after having been to the end: a new playthrough
    const saved = this.hooks.loadPlan();
    const fresh = !saved || (f.stage === 0 && (saved.room !== f.lobby.roomCode || saved.reached >= STAGES.length - 1));
    this.plan = fresh ? makePlan(f.lobby.roomCode, f.stage) : saved;
    this.plan.reached = Math.max(this.plan.reached, f.stage);
    this.hooks.savePlan(this.plan);
  }

  public update(dt: number, f: VoiceFrame): void {
    if (f.area !== this.area) this.enter(f);
    this.clock += dt;
    this.whisperCool = Math.max(0, this.whisperCool - dt);
    this.offer = Math.max(0, this.offer - dt);
    if (this.whisperT > 0) {
      this.whisperT -= dt;
      if (this.whisperT <= 0 || !f.haunting) this.stopWhisper();
    }
    const talking = this.listen(dt, f);
    this.updateLull(dt, f, talking);
    this.updateDoor(dt, f, talking);
    this.haunt(f, talking);
  }

  /** Who has been talking. The dead do not count. */
  private listen(dt: number, f: VoiceFrame): boolean {
    let any = false;
    if (f.active && f.talking > 0) {
      any = true;
      if (!this.wasTalking && this.clock - this.selfEnd > 0.8) this.selfStart = this.clock;
      this.selfEnd = this.clock;
      this.spoke.set(f.myId, this.clock);
      this.wasTalking = true;
    } else this.wasTalking = false;
    for (const [id, av] of f.avatars) {
      if (!av.alive || av.extracted) this.voice.echo.hold(id, true);
      else {
        this.voice.echo.hold(id, false);
        if (!av.talking) continue;
        any = true;
        this.spoke.set(id, this.clock);
      }
    }
    this.chatter += ((any ? 1 : 0) - this.chatter) * Math.min(1, dt / 25);
    return any;
  }

  private quietFor(id: string): number {
    return this.clock - (this.spoke.get(id) ?? -99);
  }

  // ------------------------------------------------------------- the dead whisper

  /** What the whisper key is doing, for the spectator banner. */
  public get whispering(): number {
    return Math.max(0, Math.ceil(this.whisperT));
  }

  public get whisperReady(): boolean {
    return this.whisperCool <= 0 && this.whisperT <= 0 && this.voice.canTalk();
  }

  public whisper(f: { myId: string; spectateId: string | null }): void {
    if (!f.spectateId || !this.whisperReady) return;
    this.whisperT = WHISPER_SEC;
    this.whisperCool = WHISPER_COOL;
    this.voice.setForcedOpen(true);
    this.hooks.send({ kind: 'whisper', peerId: f.myId, targetId: f.spectateId });
  }

  private stopWhisper(): void {
    this.whisperT = 0;
    this.voice.setForcedOpen(false);
  }

  // ------------------------------------------------------------------- the ration

  private haunt(f: VoiceFrame, talking: boolean): void {
    const plan = this.plan;
    if (!plan || !f.active || f.hush || this.lullOn || !STAGES.includes(f.area)) return;
    if (this.clock < this.next || this.clock < this.holdUntil) return;
    const due = KINDS.filter((k) => (k !== 'lull' || f.isHost) && plan.left[k].some((s) => s <= f.stage));
    if (due.length === 0) return;
    // One at a time, or the easiest to set up would always win
    const kind = due[Math.floor(this.clock / 25) % due.length];
    f.camera.getWorldDirection(this.look);
    if (!this.attempt(kind, f, talking)) return;
    plan.left[kind].shift();
    this.hooks.savePlan(plan);
    this.next = this.clock + between(GAP);
    this.hooks.send({ kind: 'spook', peerId: f.myId });
  }

  private attempt(kind: HauntKind, f: VoiceFrame, talking: boolean): boolean {
    if (kind === 'lull') {
      const voices = [...this.spoke.values()].filter((t) => this.clock - t < 60).length;
      if (this.chatter < 0.3 || voices < 2) return false;
      this.hooks.send({ kind: 'lull', state: 'on' });
      return true;
    }
    if (talking) return false;
    if (kind === 'again') return this.sayAgain();
    const friends = [...f.avatars].filter(([, av]) => !av.extracted && av.currentArea === f.area);
    if (kind === 'whisper') {
      const gone = friends.filter(([, av]) => !av.alive);
      const clip = this.voice.echo.clip(gone.map(([id]) => id));
      if (!clip) return false;
      this.whisperNoise();
      this.voice.playClip(clip, { whisper: true, volume: 0.9 });
      return true;
    }
    const living = friends.filter(([id, av]) => av.alive && this.quietFor(id) > 10);
    const far = living.filter(([, av]) => av.currentPos.distanceTo(f.pos) > (kind === 'extra' ? 20 : 12));
    if (kind === 'extra') {
      if (far.length === 0) return false;
      const clip = this.voice.echo.clip(living.map(([id]) => id));
      if (!clip) return false;
      const sec = this.voice.playClip(clip, { radio: true, volume: 0.8 });
      this.hooks.phantom(Math.max(...f.lobby.players.map((p) => p.slot)) + 1, sec + 0.3);
      return true;
    }
    for (const [id, av] of far) {
      this.a.copy(av.currentPos).sub(f.pos).setY(0).normalize();
      if (this.a.dot(this.look) > 0.5 && f.los(f.camera.position, this.b.copy(av.currentPos).setY(av.currentPos.y + 1.5))) continue;
      const clip = this.voice.echo.clip([id]);
      if (!clip) continue;
      // Near, out of sight, and not where they are
      let found = false;
      for (let i = 0; i < 12 && !found; i++) {
        const way = Math.random() * Math.PI * 2;
        this.b.set(Math.sin(way), 0, Math.cos(way));
        found = this.b.dot(this.a) < 0.3 && this.b.dot(this.look) < 0.3;
      }
      if (!found) return false;
      const at = f.pos.clone().addScaledVector(this.b, 7).setY(f.pos.y + 1.5);
      const open = f.los(f.camera.position, at);
      this.voice.playClip(clip, { pos: at, volume: 0.85, muffle: open ? 3800 : 1000 });
      return true;
    }
    return false;
  }

  /** The end of what you just said, from behind you. */
  private sayAgain(): boolean {
    const since = this.clock - this.selfEnd;
    if (since < 1.3 || since > 3.2 || this.selfEnd - this.selfStart < 0.8) return false;
    const clip = this.voice.echo.latest(SELF_EAR, 6);
    if (!clip) return false;
    const at = this.look.clone().setY(0).normalize().multiplyScalar(-4.5);
    this.voice.playClip(clip, {
      pos: at.add(this.voice.listener).setY(this.voice.listener.y), volume: 0.5, muffle: 1500, rate: 0.93, offset: Math.max(0, clip.duration - 1.6),
    });
    return true;
  }

  private whisperNoise(): void {
    this.audio.playOneShot('sfx_static_burst', { volume: 0.12, lowpassHz: 1500, maxDuration: 0.3 });
  }

  // --------------------------------------------------------------------- the lull

  /** Dead, and the room has gone quiet: the knock is theirs to give. */
  public get knockOffered(): boolean {
    return this.offer > 0 && this.lullOn;
  }

  public takeKnock(f: { myId: string; spectateId: string | null }): void {
    if (!this.knockOffered || !f.spectateId) return;
    this.offer = 0;
    this.hooks.send({ kind: 'lull_knock', peerId: f.myId, targetId: f.spectateId });
  }

  private endLull(): void {
    if (!this.lullOn) return;
    this.lullOn = false;
    this.offer = 0;
    this.horror.lull(false, 3);
  }

  private updateLull(dt: number, f: VoiceFrame, talking: boolean): void {
    if (!this.lullOn) return;
    this.lullT += dt;
    if (this.lullT > 45) this.endLull();
    // Below zero, the knock has been given and the quiet is only waiting to end
    if (!f.isHost || !this.lullOn || this.lullT < 0) return;
    // A set piece has begun, or nobody noticed. It is still owed.
    if (this.lullT > 36 || f.hush) {
      this.plan?.left.lull.unshift(f.stage);
      if (this.plan) this.hooks.savePlan(this.plan);
      this.hooks.send({ kind: 'lull', state: 'off' });
      return;
    }
    this.lullQuiet = talking ? 0 : this.lullQuiet + dt;
    if (this.lullT < LULL_FADE - 1) return;
    const dead = f.lobby.players.some((p) => !p.alive && !p.extracted);
    if (dead && !this.lullOffered && this.lullQuiet > 1) {
      this.lullOffered = true;
      this.hooks.send({ kind: 'lull', state: 'offer' });
    }
    if (this.lullQuiet < (dead ? 4.5 : 2.1)) return;
    const living = f.lobby.players.filter((p) => p.alive && !p.extracted);
    if (living.length === 0) return;
    this.lullQuiet = -9;
    this.hooks.send({ kind: 'lull_knock', peerId: f.myId, targetId: living[(Math.random() * living.length) | 0].id });
  }

  private knock(targetId: string, f: VoiceFrame): void {
    const mine = targetId === f.myId;
    const at = mine ? f.pos : f.avatars.get(targetId)?.currentPos;
    if (at) {
      const yaw = mine ? f.yaw : (f.avatars.get(targetId)?.currentYaw ?? 0);
      const from = new THREE.Vector3(at.x + Math.sin(yaw) * 3, at.y + 1.2, at.z + Math.cos(yaw) * 3);
      if (f.reeds) {
        // Nothing to knock on. Somebody takes three steps, and stops when you do.
        for (let i = 0; i < 3; i++) {
          window.setTimeout(() => {
            this.horror.rustle(from, 1.4);
            this.audio.playOneShot('sfx_step_gravel', { volume: 0.7, rate: 0.7, position: from, refDistance: 5, maxDistance: 40 });
          }, i * 620);
        }
      } else {
        for (let i = 0; i < 3; i++) window.setTimeout(() => this.horror.occludedKnock(from, 1, true), i * 850);
      }
    }
    window.setTimeout(() => this.endLull(), 4200);
  }

  // -------------------------------------------------------------- the door in Blue

  private updateDoor(dt: number, f: VoiceFrame, talking: boolean): void {
    if (!f.isHost || !f.door || this.doorDone) return;
    const hear = (id: string, pos: THREE.Vector3, on: boolean): void => {
      if (on && pos.distanceTo(f.door!) < 5.5) this.doorTalk.set(id, (this.doorTalk.get(id) ?? 0) + dt);
    };
    if (f.active) hear(f.myId, f.pos, f.talking > 0);
    for (const [id, av] of f.avatars) if (av.alive && !av.extracted) hear(id, av.currentPos, av.talking);
    if (talking) return;
    for (const [id, sec] of this.doorTalk) {
      if (sec < 0.8 || this.quietFor(id) < 2.2) continue;
      // They have walked away while it was thinking about it
      if (this.quietFor(id) > 9) {
        this.doorTalk.delete(id);
        continue;
      }
      const others = f.lobby.players.filter((p) => p.alive && !p.extracted && p.id !== id);
      if (others.length === 0) return;
      this.doorDone = true;
      this.hooks.send({ kind: 'door', voiceOf: others[(Math.random() * others.length) | 0].id });
      return;
    }
  }

  // ----------------------------------------------------------------------- events

  public handle(ev: CoopEvent, f: VoiceFrame): void {
    switch (ev.kind) {
      case 'whisper':
        if (ev.targetId !== f.myId || !f.active) return;
        this.whisperNoise();
        this.voice.openWhisper(ev.peerId, WHISPER_SEC + 0.6);
        break;
      case 'spook':
        if (ev.peerId !== f.myId) this.holdUntil = this.clock + GROUP_HOLD;
        break;
      case 'lull':
        if (ev.state === 'on') {
          this.lullOn = true;
          this.lullT = 0;
          this.lullQuiet = 0;
          this.lullOffered = false;
          this.horror.lull(true, LULL_FADE);
        } else if (ev.state === 'off') this.endLull();
        else if (f.haunting) this.offer = 3.2;
        break;
      case 'lull_knock':
        if (!this.lullOn || this.lullT < 0) return;
        // Whichever knock arrives first is the only one
        this.lullT = -99;
        this.knock(ev.targetId, f);
        break;
      case 'door': {
        this.doorDone = true;
        if (!f.door || f.pos.distanceTo(f.door) > 40) return;
        const at = f.door.clone();
        const clip = this.voice.echo.clip([ev.voiceOf === f.myId ? SELF_EAR : ev.voiceOf]);
        if (clip) this.voice.playClip(clip, { pos: at, volume: 1, muffle: 620, rate: 0.96 });
        else this.horror.seepWhisper(at, 0.9);
        break;
      }
      default:
        break;
    }
  }
}

/** The ear that listens to this player's own microphone. */
export const SELF_EAR = 'self';
