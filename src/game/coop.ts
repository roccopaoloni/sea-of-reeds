import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { HorrorAudio } from '../engine/horrorAudio';
import { RadioVoiceEngine } from '../engine/radioVoice';
import type { CoopEvent, LobbySnapshot, PlayerPose } from '../net/protocol';
import { RemotePlayerAvatar } from './remotePlayerAvatar';
import { SoloWatcher } from './watchers';

/** What the co-op layer may see of the game this frame. */
export interface CoopFrame {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  area: string;
  /** Alive, on their feet, and free to act. */
  active: boolean;
  /** Dead and watching: they get to knock. */
  haunting: boolean;
  spectateId: string | null;
  pos: THREE.Vector3;
  yaw: number;
  lanternOn: boolean;
  /** A set piece is running. Nothing new starts. */
  hush: boolean;
  wireless: boolean;
  holdE: boolean;
  lobby: LobbySnapshot;
  myId: string;
  isHost: boolean;
  avatars: Map<string, RemotePlayerAvatar>;
  myPose: PlayerPose;
  los: (from: THREE.Vector3, to: THREE.Vector3) => boolean;
}

export interface CoopHooks {
  send: (ev: CoopEvent) => void;
  glitch: (n: number) => void;
  shake: (n: number) => void;
  blackout: (sec: number) => void;
  lampCut: (sec: number) => void;
  whisper: (text: string, sec: number) => void;
  /** Say once which key pulls the cable. */
  hint: () => void;
  /** Hauled out: put this player back on their feet at `pos`. */
  onHauledOut: (pos: THREE.Vector3) => void;
  /** Anybody was hauled out. Monsters ignore them for a few seconds. */
  onGrace: (id: string) => void;
}

const REACH = 2.3;
const HAUL_SEC = 5;
const HAUL_MORE = 2.5;
const RIDER_SEC = 27;
const RIDER_GAZE = 3.4;
const DOUBLE_LAG = 9;
const up = new THREE.Vector3(0, 1.5, 0);

/**
 * Everything that only exists because there is somebody else on the cable.
 *
 * - Hauling: a dead teammate's lantern stays lit where they fell. Hold E on it and pull them back out.
 *   It is slow and loud, it gets slower each time, and two people pull faster than one.
 * - The rider: something walks behind one of you. Everyone sees it except the person it is behind.
 *   Watch it and it steps back. If they turn around first, it has them.
 * - The double: your own last nine seconds, following you, in your suit. Only you can see it.
 * - Tugs: pull the cable and the others feel which way you are. Sometimes nobody pulled.
 * - The dead can knock, and touch a lamp. Nobody living can tell that from anything else.
 */
export class CoopLine {
  public prompt: string | null = null;
  public hauling = false;
  /** Metres of cable left while someone is pulling *you* in. */
  public myRescue: number | null = null;

  private haulT = 0;
  private haulTarget = '';
  private ratchet = 0;
  private hauls = new Map<string, number>();
  private pullers = new Map<string, Set<string>>();
  private rescueT = 0;

  private tugCool = 0;
  private knockCool = 0;
  private tugsSeen = 0;
  private falseTug = 170;
  private queuedTugs: Array<{ at: number; from: THREE.Vector3 | null }> = [];

  private rider = new SoloWatcher('man', 0.5);
  private riderOf = '';
  private riderT = 0;
  private riderGaze = 0;
  private riderSent = false;
  private riderStepBack = 0;
  private riderPos = new THREE.Vector3();
  private riderPlaced = false;
  private riderNext = 0;
  private yawTrail: Array<{ t: number; yaw: number }> = [];
  private caughtT = 0;

  private double: RemotePlayerAvatar | null = null;
  private doubleT = -1;
  private doubleSeen = 0;
  private doubleNext = 0;
  private doublesThisLevel = 0;
  private trail: Array<{ t: number; pose: PlayerPose }> = [];

  private clock = 0;
  private area = '';
  private told = new Set<string>();
  private backs = 0;
  private lostCool = 0;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private look = new THREE.Vector3();

  constructor(private audio: AudioEngine, private horror: HorrorAudio, private voice: RadioVoiceEngine, private hooks: CoopHooks) {
    this.rider.group.visible = false;
  }

  public reset(area: string): void {
    this.area = area;
    this.clock = 0;
    this.prompt = null;
    this.stopHaul(false);
    this.hauls.clear();
    this.pullers.clear();
    this.myRescue = null;
    this.endRider();
    this.riderNext = 95 + Math.random() * 55;
    this.endDouble();
    this.doubleNext = 150 + Math.random() * 90;
    this.doublesThisLevel = 0;
    this.trail.length = 0;
    this.yawTrail.length = 0;
    this.queuedTugs.length = 0;
    this.falseTug = 170 + Math.random() * 90;
  }

  /** How long this pull will take. Every rescue of the same person is longer than the last. */
  private haulLen(id: string): number {
    return HAUL_SEC + HAUL_MORE * (this.hauls.get(id) ?? 0);
  }

  public update(dt: number, elapsed: number, f: CoopFrame): void {
    if (f.area !== this.area) this.reset(f.area);
    this.prompt = null;
    if (f.area === 'hub') return;
    this.clock += dt;
    this.tugCool = Math.max(0, this.tugCool - dt);
    this.knockCool = Math.max(0, this.knockCool - dt);
    this.lostCool = Math.max(0, this.lostCool - dt);
    this.caughtT = Math.max(0, this.caughtT - dt);
    f.camera.getWorldDirection(this.look);

    if (this.clock > 14 && f.active && !f.hush && !f.wireless && f.avatars.size > 0 && !this.told.has('coop_ready')) {
      this.once('coop_ready', false);
      window.setTimeout(() => this.hooks.hint(), 5000);
    }
    this.updateHaul(dt, f);
    this.updateTugs(dt, f);
    this.updateRider(dt, elapsed, f);
    this.updateDouble(dt, elapsed, f);
    if (f.isHost) this.direct(f);
  }

  // ------------------------------------------------------------------ hauling

  private updateHaul(dt: number, f: CoopFrame): void {
    let near: { id: string; at: THREE.Vector3 } | null = null;
    if (f.active) {
      let best = REACH;
      for (const [id, av] of f.avatars) {
        const at = av.lanternSpot3();
        if (!at || av.alive || av.extracted) continue;
        const d = Math.hypot(at.x - f.pos.x, at.z - f.pos.z);
        if (d > best || Math.abs(at.y - f.pos.y) > 1.8) continue;
        this.a.set(at.x - f.pos.x, 0, at.z - f.pos.z).normalize();
        this.b.set(this.look.x, 0, this.look.z).normalize();
        if (d > 0.9 && this.a.dot(this.b) < 0.35) continue;
        best = d;
        near = { id, at };
      }
    }
    if (!near) {
      this.stopHaul(true, f);
    } else {
      const info = f.lobby.players.find((p) => p.id === near!.id);
      const unit = `UNIT-${String(info?.slot ?? 0).padStart(2, '0')}`;
      if (f.holdE) {
        if (!this.hauling || this.haulTarget !== near.id) {
          this.stopHaul(true, f);
          this.hauling = true;
          this.haulTarget = near.id;
          this.ratchet = 0;
          this.hooks.send({ kind: 'haul', peerId: f.myId, targetId: near.id, on: true });
          this.once('coop_haul', true);
        }
        const others = (this.pullers.get(near.id)?.size ?? 0) - (this.pullers.get(near.id)?.has(f.myId) ? 1 : 0);
        const len = this.haulLen(near.id);
        this.haulT += dt * (1 + 0.65 * Math.max(0, others));
        this.ratchet -= dt;
        if (this.ratchet <= 0) {
          this.ratchet = 0.62;
          this.horror.cableStrain(near.at, 0.9);
          this.hooks.shake(0.012);
        }
        const left = Math.max(1, Math.ceil((1 - this.haulT / len) * 40));
        this.prompt = `PULLING · ${String(left).padStart(2, '0')} m`;
        if (this.haulT >= len) {
          this.haulT = -1.5;
          this.hooks.send({ kind: 'revive_req', peerId: f.myId, targetId: near.id, pos: [near.at.x, near.at.y, near.at.z] });
        }
      } else {
        this.stopHaul(true, f);
        this.haulT = Math.max(0, this.haulT - dt * 0.5);
        this.prompt = `[E] HOLD · PULL ${unit} OUT`;
      }
    }

    // Being pulled in, seen from the other end of the cable
    const mine = this.pullers.get(f.myId);
    if (f.haunting && mine && mine.size > 0) {
      const len = this.haulLen(f.myId);
      this.rescueT += dt * (1 + 0.65 * (mine.size - 1));
      this.myRescue = Math.max(1, Math.ceil((1 - this.rescueT / len) * 40));
    } else {
      this.rescueT = Math.max(0, this.rescueT - dt * 0.5);
      this.myRescue = null;
    }
    // Everyone else hears it happening
    for (const [id, who] of this.pullers) {
      if (who.size === 0 || (this.hauling && id === this.haulTarget)) continue;
      const at = f.avatars.get(id)?.lanternSpot3();
      if (!at) continue;
      if (Math.floor((this.clock - dt) / 0.62) !== Math.floor(this.clock / 0.62)) this.horror.cableStrain(at, 0.8);
    }
  }

  private stopHaul(tell: boolean, f?: CoopFrame): void {
    if (!this.hauling) return;
    this.hauling = false;
    if (tell && f) this.hooks.send({ kind: 'haul', peerId: f.myId, targetId: this.haulTarget, on: false });
  }

  // --------------------------------------------------------------------- tugs

  /** Pull on the cable. */
  public tug(f: { pos: THREE.Vector3; myId: string; wireless: boolean }): void {
    if (this.tugCool > 0) return;
    this.tugCool = 1.1;
    this.tugsSeen++;
    this.tugSound(null, f.wireless, 0.5);
    this.hooks.shake(0.01);
    this.hooks.send({ kind: 'tug', peerId: f.myId, pos: [f.pos.x, f.pos.y, f.pos.z] });
  }

  private tugSound(pos: THREE.Vector3 | null, wireless: boolean, vol: number): void {
    const opt = pos ? { position: pos, refDistance: 6, maxDistance: 60 } : {};
    if (wireless) {
      for (const d of [0, 210]) {
        window.setTimeout(() => this.audio.playOneShot('sfx_switch', { volume: vol * 0.9, rate: 1.7, highpassHz: 900, ...opt }), d);
      }
    } else {
      this.audio.playOneShot('sfx_wire_twang', { volume: vol, rate: 0.62, lowpassHz: 1500, maxDuration: 0.9, ...opt });
    }
  }

  /** Which way it came from, in words: the cable has no arrow on it. */
  private feelTug(from: THREE.Vector3, f: CoopFrame): void {
    const dx = from.x - f.pos.x;
    const dz = from.z - f.pos.z;
    const dy = from.y - f.pos.y;
    const d = Math.hypot(dx, dz);
    this.a.set(dx, 0, dz).normalize();
    this.b.set(f.pos.x + this.a.x * Math.min(d, 6), f.pos.y + 0.6, f.pos.z + this.a.z * Math.min(d, 6));
    this.tugSound(this.b.clone(), f.wireless, 0.85);
    this.hooks.shake(0.014);
    let where: string;
    if (Math.abs(dy) > 4) where = dy > 0 ? 'From above.' : 'From below.';
    else {
      const ahead = this.a.x * -Math.sin(f.yaw) + this.a.z * -Math.cos(f.yaw);
      const right = this.a.x * Math.cos(f.yaw) + this.a.z * -Math.sin(f.yaw);
      where = Math.abs(ahead) > 0.7 ? (ahead > 0 ? 'Ahead.' : 'Behind you.') : right > 0 ? 'On your right.' : 'On your left.';
    }
    this.hooks.whisper(f.wireless ? `Two clicks on the radio. ${where}` : `The cable pulls. ${where}`, 2.4);
  }

  private updateTugs(dt: number, f: CoopFrame): void {
    for (let i = this.queuedTugs.length - 1; i >= 0; i--) {
      if (this.queuedTugs[i].at > this.clock) continue;
      const q = this.queuedTugs.splice(i, 1)[0];
      if (f.active && q.from) this.feelTug(q.from, f);
    }
    // Once you have learned to trust it
    if (!f.active || f.hush || this.tugsSeen < 2) return;
    this.falseTug -= dt;
    if (this.falseTug > 0) return;
    this.falseTug = 210 + Math.random() * 160;
    // From wherever none of them are
    this.a.set(0, 0, 0);
    let n = 0;
    for (const av of f.avatars.values()) {
      if (!av.alive || av.extracted) continue;
      this.a.add(this.b.copy(av.currentPos).sub(f.pos).setY(0).normalize());
      n++;
    }
    if (n === 0) return;
    this.a.multiplyScalar(-1).normalize();
    if (this.a.lengthSq() < 0.1) this.a.set(Math.sin(f.yaw), 0, Math.cos(f.yaw));
    this.feelTug(f.pos.clone().addScaledVector(this.a, 12), f);
    window.setTimeout(() => this.once('coop_tug', false), 4200);
  }

  // --------------------------------------------------------------- the dead

  public knock(f: { myId: string; spectateId: string | null }, trick: 'knock' | 'lamp'): boolean {
    if (this.knockCool > 0 || !f.spectateId) return false;
    this.knockCool = trick === 'lamp' ? 16 : 11;
    this.hooks.send({ kind: 'knock', peerId: f.myId, targetId: f.spectateId, trick });
    return true;
  }

  public get knockReady(): boolean {
    return this.knockCool <= 0;
  }

  // ----------------------------------------------------------------- directing

  private direct(f: CoopFrame): void {
    if (f.hush) {
      this.riderNext = Math.max(this.riderNext, this.clock + 25);
      this.doubleNext = Math.max(this.doubleNext, this.clock + 25);
      return;
    }
    const living: Array<{ id: string; pos: THREE.Vector3 }> = [];
    for (const p of f.lobby.players) {
      if (!p.alive || p.extracted) continue;
      const pos = p.id === f.myId ? f.pos : f.avatars.get(p.id)?.currentPos;
      if (pos) living.push({ id: p.id, pos });
    }
    if (living.length < 2) return;
    if (this.clock > this.riderNext && !this.riderOf) {
      // Needs a witness near enough to see it
      const pairs = living.filter((x) => living.some((y) => y !== x && y.pos.distanceTo(x.pos) < 13 && Math.abs(y.pos.y - x.pos.y) < 2));
      if (pairs.length > 0) {
        this.riderNext = this.clock + 170 + Math.random() * 110;
        this.hooks.send({ kind: 'rider', targetId: pairs[Math.floor(Math.random() * pairs.length)].id, state: 'on' });
      } else {
        this.riderNext = this.clock + 6;
      }
    } else if (this.clock > this.doubleNext && this.doublesThisLevel < 1 && !this.riderOf) {
      this.doublesThisLevel++;
      this.hooks.send({ kind: 'double', targetId: living[Math.floor(Math.random() * living.length)].id });
    }
  }

  // ----------------------------------------------------------------- the rider

  private endRider(): void {
    this.riderOf = '';
    this.riderPlaced = false;
    this.riderStepBack = 0;
    this.rider.group.visible = false;
    this.rider.group.removeFromParent();
  }

  private updateRider(dt: number, elapsed: number, f: CoopFrame): void {
    if (this.caughtT > 0) {
      this.rider.update(elapsed);
      if (this.caughtT - dt <= 0) {
        this.hooks.blackout(0.18);
        this.endRider();
      }
      return;
    }
    if (!this.riderOf) return;
    this.riderT += dt;
    const mine = this.riderOf === f.myId;

    if (mine) {
      // The one person who cannot see it. If they turn around while it is close, that is that.
      this.yawTrail.push({ t: this.clock, yaw: f.yaw });
      while (this.yawTrail.length && this.clock - this.yawTrail[0].t > 1.1) this.yawTrail.shift();
      const swing = Math.abs(Math.atan2(Math.sin(f.yaw - this.yawTrail[0].yaw), Math.cos(f.yaw - this.yawTrail[0].yaw)));
      if (!f.active) {
        if (f.isHost || !f.haunting) this.finishRider('gone', f);
      } else if ((swing > 1.9 && this.riderT > 9) || this.riderT > RIDER_SEC) {
        this.finishRider('caught', f);
      }
      return;
    }

    const av = f.avatars.get(this.riderOf);
    if (!av || !av.alive || av.extracted) {
      this.endRider();
      return;
    }
    const k = Math.min(1, this.riderT / RIDER_SEC);
    let d = THREE.MathUtils.lerp(6.5, 0.85, Math.pow(k, 0.75)) + this.riderStepBack * 7;
    const sx = Math.sin(av.currentYaw);
    const sz = Math.cos(av.currentYaw);
    this.a.copy(av.currentPos).add(up);
    for (let i = 0; i < 4; i++) {
      this.b.set(av.currentPos.x + sx * (d + 0.3), av.currentPos.y + 1.5, av.currentPos.z + sz * (d + 0.3));
      if (f.los(this.a, this.b)) break;
      d *= 0.6;
    }
    this.b.set(av.currentPos.x + sx * d, av.currentPos.y, av.currentPos.z + sz * d);
    if (!this.riderPlaced || this.riderPos.distanceToSquared(this.b) > 60) {
      this.riderPos.copy(this.b);
      this.riderPlaced = true;
    } else this.riderPos.lerp(this.b, Math.min(1, dt * 3.2));
    const g = this.rider.group;
    if (g.parent !== f.scene) f.scene.add(g);
    g.position.copy(this.riderPos);
    g.visible = d > 0.6 && this.riderStepBack < 1;
    this.rider.face(this.a, 0.3);
    this.rider.update(elapsed);

    if (this.riderStepBack > 0) {
      this.riderStepBack += dt * 0.9;
      if (this.riderStepBack >= 1) this.endRider();
      return;
    }
    if (!f.active || !g.visible) return;
    this.a.copy(this.riderPos).add(up).sub(f.camera.position);
    const far = this.a.length();
    const seen = far < 18 && this.a.normalize().dot(this.look) > 0.9 && f.los(f.camera.position, this.b.copy(this.riderPos).add(up));
    if (seen) {
      const before = this.riderGaze;
      this.riderGaze += dt * (f.lanternOn ? 1.25 : 0.8);
      if (before < 0.4 && this.riderGaze >= 0.4) {
        this.horror.holdBreath(3);
        this.once('coop_rider', true);
      }
      this.hooks.glitch(0.12);
    } else {
      this.riderGaze = Math.max(this.riderGaze >= 0.4 ? 0.4 : 0, this.riderGaze - dt * 0.6);
    }
    if (this.riderGaze > RIDER_GAZE && !this.riderSent) {
      this.riderSent = true;
      this.hooks.send({ kind: 'rider', targetId: this.riderOf, state: 'seen' });
    }
  }

  private finishRider(state: 'caught' | 'gone', f: CoopFrame): void {
    const id = this.riderOf;
    if (state === 'caught') {
      // It was right there
      this.caughtT = 0.75;
      const g = this.rider.group;
      f.scene.add(g);
      g.visible = true;
      g.position.set(f.pos.x - Math.sin(f.yaw) * 1.05, f.pos.y, f.pos.z - Math.cos(f.yaw) * 1.05);
      this.rider.face(f.camera.position, 0.45);
      this.horror.stinger(1.1, 1.7);
      this.horror.earRing(0.5, 2.6);
      this.horror.breath(0, 1.3);
      this.hooks.glitch(0.9);
      this.hooks.shake(0.05);
      this.hooks.lampCut(4.5);
      this.riderOf = '';
    } else this.endRider();
    this.hooks.send({ kind: 'rider', targetId: id, state });
  }

  // ---------------------------------------------------------------- the double

  private endDouble(): void {
    this.doubleT = -1;
    if (this.double) this.double.detach();
    this.double = null;
  }

  private updateDouble(dt: number, elapsed: number, f: CoopFrame): void {
    if (f.active) {
      if (this.trail.length === 0 || this.clock - this.trail[this.trail.length - 1].t > 0.05) {
        this.trail.push({ t: this.clock, pose: { ...f.myPose } });
      }
      while (this.trail.length && this.clock - this.trail[0].t > DOUBLE_LAG + 1) this.trail.shift();
    }
    if (this.doubleT < 0) return;
    this.doubleT += dt;
    if (!f.active || f.hush || this.doubleT > 55) {
      this.endDouble();
      return;
    }
    if (this.trail.length < 2 || this.clock - this.trail[0].t < DOUBLE_LAG) return;
    const past = this.trail[0].pose;
    this.a.set(past.x, past.y, past.z);
    const gap = this.a.distanceTo(f.pos);
    if (!this.double) {
      // Wait until you have walked far enough to have left something behind
      if (gap < 11) return;
      this.double = new RemotePlayerAvatar('double', 9, 'blue');
      this.double.setHollow();
      this.double.setAudioCallbacks((pos, running) => {
        this.audio.playOneShot('sfx_step_thud', { volume: running ? 0.5 : 0.36, rate: 0.72, lowpassHz: 700, position: pos, refDistance: 3, maxDistance: 26 });
      });
      this.double.attachTo(f.scene);
    }
    const dbl = this.double;
    if (gap > 6.5) dbl.applyPose({ ...past, id: 'double', area: f.myPose.area, lanternOn: true, pistolDrawn: false, speaking: false });
    dbl.update(dt, elapsed, f.myPose.area, f.camera, false, false);
    this.a.copy(dbl.currentPos).add(up);
    const away = this.b.copy(this.a).sub(f.camera.position);
    const dist = away.length();
    const seen = dist < 17 && away.normalize().dot(this.look) > 0.86 && f.los(f.camera.position, this.a);
    if (seen) this.doubleSeen += dt;
    if (this.doubleSeen > 2.3 || (dist < 6 && seen)) {
      // It puts its lamp out. When yours finds the spot there is nobody there.
      this.audio.playOneShot('sfx_switch', { volume: 0.6, position: this.a.clone(), refDistance: 5, maxDistance: 40 });
      this.hooks.blackout(0.09);
      this.hooks.glitch(0.3);
      this.endDouble();
      window.setTimeout(() => this.once('coop_double', false), 1700);
    }
  }

  // -------------------------------------------------------------------- events

  private once(id: string, urgent: boolean): void {
    if (this.told.has(id)) return;
    this.told.add(id);
    this.voice.line(id, urgent);
  }

  public teammateDied(still: () => boolean): void {
    if (this.lostCool > 0) return;
    this.lostCool = 45;
    window.setTimeout(() => still() && this.voice.line('coop_lost', true), 1300);
  }

  public handle(ev: CoopEvent, f: CoopFrame): void {
    switch (ev.kind) {
      case 'tug':
        if (ev.peerId === f.myId) return;
        this.tugsSeen++;
        this.queuedTugs.push({ at: this.clock + 0.12, from: new THREE.Vector3(...ev.pos) });
        break;
      case 'haul': {
        const set = this.pullers.get(ev.targetId) ?? new Set<string>();
        if (ev.on) set.add(ev.peerId);
        else set.delete(ev.peerId);
        this.pullers.set(ev.targetId, set);
        break;
      }
      case 'knock': {
        const at = ev.targetId === f.myId ? f.pos : f.avatars.get(ev.targetId)?.currentPos;
        if (!at || !(f.active || f.haunting)) return;
        const yaw = ev.targetId === f.myId ? f.yaw : (f.avatars.get(ev.targetId)?.currentYaw ?? 0);
        const from = new THREE.Vector3(at.x + Math.sin(yaw) * 3.2, at.y + 1.1, at.z + Math.cos(yaw) * 3.2);
        if (ev.trick === 'knock') this.horror.occludedKnock(from, 3, false);
        else if (ev.targetId === f.myId && f.active) this.hooks.lampCut(0.9);
        else this.audio.playOneShot('sfx_switch', { volume: 0.4, position: at.clone(), refDistance: 3, maxDistance: 20 });
        break;
      }
      case 'revived': {
        this.hauls.set(ev.targetId, (this.hauls.get(ev.targetId) ?? 0) + 1);
        this.pullers.delete(ev.targetId);
        this.hauling = false;
        this.haulT = 0;
        this.rescueT = 0;
        this.hooks.onGrace(ev.targetId);
        const at = new THREE.Vector3(...ev.pos);
        this.audio.playOneShot('sfx_cough', { volume: 0.8, rate: 0.9, position: at, refDistance: 4, maxDistance: 30 });
        if (ev.targetId === f.myId) this.hooks.onHauledOut(at);
        this.backs = (this.backs % 3) + 1;
        const n = this.backs;
        window.setTimeout(() => this.voice.line(`coop_back_${n}`), 1600);
        break;
      }
      case 'rider':
        if (ev.state === 'on') {
          this.endRider();
          this.riderOf = ev.targetId;
          this.riderT = 0;
          this.riderGaze = 0;
          this.riderSent = false;
          this.yawTrail.length = 0;
        } else if (this.riderOf === ev.targetId) {
          if (ev.targetId === f.myId) {
            if (ev.state === 'seen') this.horror.breath(Math.random() < 0.5 ? -0.7 : 0.7, 0.8);
            this.endRider();
          } else if (ev.state === 'seen') {
            this.riderStepBack = 0.01;
            this.once('coop_rider_gone', false);
          } else {
            if (ev.state === 'caught') {
              this.hooks.blackout(0.12);
              this.hooks.glitch(0.6);
              this.horror.stinger(0.7, 1.2);
            }
            this.endRider();
          }
        }
        break;
      case 'double':
        if (ev.targetId === f.myId && f.active) {
          this.endDouble();
          this.doubleT = 0;
          this.doubleSeen = 0;
        }
        break;
      default:
        break;
    }
  }
}
