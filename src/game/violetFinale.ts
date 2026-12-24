import * as THREE from 'three';
import { loadGLBWithAnimations } from '../engine/assetLoader';
import { ArmGoal, GiantCrawler, aimHead, giantFace, solveArm } from './giantIK';
import { UncleanGiantRig } from './horrorModels';

/**
 * The way home from X.E.A.: "I sent four. I'm counting five of you walking."
 *
 * It followed you down. While you were in the lift it climbed down the outside of the tower, and it is on the
 * wall over the door when you come out. It drops into the street behind you and drags itself after you on its
 * hands. It is blind. Its own breathing drowns out footsteps, so while it breathes everyone walks; when the
 * breath stops it puts its head down beside you to listen, and nobody may move or speak. Each silence it takes
 * one of the four escorts, by hand. There is no shooting it and no outrunning it.
 * The fifth lamp, at the glass, was never one of ours. It will not go near him.
 *
 * The host owns the clock. Every player judges only their own feet, so latency can never kill anyone.
 */
export type FinalePhase = 'breath' | 'inhale' | 'listen' | 'after';

export interface FinaleSync {
  phase: FinalePhase;
  t: number;
  dur: number;
  cycle: number;
  taken: number;
  gx: number;
  gz: number;
}

export interface FinaleEscort {
  root: THREE.Group;
  lamp: THREE.PointLight;
  setClip: (clip: 'Idle' | 'Walk') => void;
  tick: (dt: number) => void;
}

export interface FinalePlayer {
  id: string;
  pos: THREE.Vector3;
  running?: boolean;
}

export interface FinaleCallbacks {
  onBreath: (sec: number, pos: THREE.Vector3, taken: number, cycle: number) => void;
  onInhale: (pos: THREE.Vector3) => void;
  onHush: (sec: number) => void;
  onLampOut: (pos: THREE.Vector3) => void;
  onDrop: (pos: THREE.Vector3) => void;
  /** This player moved, or spoke, while it was listening. */
  onHeard: (strikes: number) => void;
  /** Something else answered for you. True if it did. */
  onSpared?: () => boolean;
  onSlam: (pos: THREE.Vector3) => void;
  /** One of its hands came down on the road. */
  onHandfall: (pos: THREE.Vector3) => void;
  /** It let go of the tower. */
  onLanded: (pos: THREE.Vector3) => void;
  onTaken: () => void;
  onAllLampsGone: () => void;
  onAfterYou: (pos: THREE.Vector3) => void;
}

const BREATHS = [10, 6.4, 6.2, 5.8, 5.4, 5.4];
const LISTENS = [5.2, 5.6, 6.0, 6.4, 5.4, 5.0];
const INHALE = 1.25;
/** Time to actually stop your feet once it goes quiet. */
const GRACE = 0.85;
/** Where it carries its face while it breathes, and how low it brings it to listen. */
const HIGH_HEAD = 12.5;
const LOW_HEAD = 3.3;
const SCALE = 1.22;
/** The front of the tower, and how high up it is hanging when you come out. */
const WALL_Z = -21.8;
const PERCH_Y = 40;
const DROP = 0.75;
const FIFTH_AT = new THREE.Vector3(-1.25, 0, 71.2);
/** Seconds for a hand to come down on a man, and to take him up into the dark. */
const GRAB = 0.42;
const LIFT = 1.5;
const MARCH: Array<[number, number]> = [
  [-1.0, 9.5],
  [1.4, 7.2],
  [-2.3, 4.0],
  [1.0, -2.8],
];

export class VioletFinale {
  public active = false;
  public phase: FinalePhase = 'breath';
  public taken = 0;
  /** 0..1: how far the street lights and the sky have gone. */
  public darkness = 0;
  /** Set by the app each frame, for this player only. */
  public feet = 0;
  public speaking = false;

  private t = 0;
  private dur = BREATHS[0];
  private cycle = 0;
  /** Where its face is. */
  private giant = new THREE.Vector3(0, PERCH_Y - 18, -17);
  /** x: which side of you it puts its head down on. z: where the squad was. */
  private goal = new THREE.Vector3(1, 0, 6);
  private crawler: GiantCrawler;
  /** -1 on the wall, 0..1 falling, 2 on the road. */
  private fall = -1;
  private perchY = PERCH_Y;
  private wallHands = { L: { y: 0, from: 0, to: 0, t: 1 }, R: { y: 0, from: 0, to: 0, t: 1 } };
  private slammed = false;
  private swing = 0;
  private noiseAt: THREE.Vector3 | null = null;
  private noiseT = 0;
  private moved = 0;
  private spoke = 0;
  private struck = false;
  private strikes = 0;
  private doomed = -1;
  private yanks = new Map<number, number>();
  private helmets: Array<{ m: THREE.Mesh; v: number; done: boolean; wait: number }> = [];
  private fifth: THREE.Group | null = null;
  private fifthHead: THREE.Object3D | null = null;
  private fifthMixer: THREE.AnimationMixer | null = null;
  private fifthActions: Record<string, THREE.AnimationAction> = {};
  private fifthLamp = new THREE.PointLight(0xffb862, 0, 11, 1.6);
  private fifthLens: THREE.Mesh;
  private headTurn = 0;
  private spokeAfterYou = false;
  private helmetGeo = new THREE.SphereGeometry(0.15, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
  private helmetMat = new THREE.MeshStandardMaterial({ color: 0x23241d, roughness: 0.9, flatShading: true });
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private cb: FinaleCallbacks) {
    this.crawler = new GiantCrawler((pos) => {
      if (this.slammed) this.cb.onSlam(pos);
      else this.cb.onHandfall(pos);
      this.slammed = false;
    });
    this.fifthLens = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  }

  public async load(): Promise<void> {
    const { scene: model, animations } = await loadGLBWithAnimations('./models/player.glb', true);
    const g = new THREE.Group();
    model.rotation.y = Math.PI;
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone && o.name === 'Head') this.fifthHead = o;
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.frustumCulled = false;
      if (m.name.includes('PAC_HeldDisc')) m.visible = false;
    });
    this.fifthMixer = new THREE.AnimationMixer(model);
    for (const c of animations) this.fifthActions[c.name] = this.fifthMixer.clipAction(c);
    this.fifthActions['Idle']?.play();
    this.fifthLamp.position.set(0.24, 1.0, -0.4);
    this.fifthLens.position.copy(this.fifthLamp.position);
    g.add(model, this.fifthLamp, this.fifthLens);
    g.visible = false;
    this.fifth = g;
    this.scene.add(g);
    this.placeFifth(this.active);
  }

  private placeFifth(show: boolean): void {
    const f = this.fifth;
    if (!f) return;
    f.visible = show;
    f.position.copy(FIFTH_AT);
    f.rotation.set(0, Math.PI, 0); // his back is to you
    this.fifthLamp.intensity = show ? 7 : 0;
    this.fifthLens.visible = show;
    this.headTurn = 0;
  }

  public start(): void {
    this.active = true;
    this.phase = 'breath';
    this.t = 0;
    this.dur = BREATHS[0];
    this.cycle = 0;
    this.taken = 0;
    this.giant.set(0, PERCH_Y - 18, -17);
    this.goal.set(1, 0, 6);
    this.fall = -1;
    this.perchY = PERCH_Y;
    this.slammed = false;
    this.swing = 0;
    this.wallHands.L = { y: PERCH_Y - 15, from: 0, to: 0, t: 1 };
    this.wallHands.R = { y: PERCH_Y - 19, from: 0, to: 0, t: 1 };
    this.noiseAt = null;
    this.strikes = 0;
    this.doomed = -1;
    this.moved = this.spoke = 0;
    this.struck = false;
    this.spokeAfterYou = false;
    this.yanks.clear();
    for (const h of this.helmets) h.m.removeFromParent();
    this.helmets = [];
    this.placeFifth(true);
    this.cb.onBreath(this.dur, this.giant.clone(), 0, 0);
  }

  public stop(): void {
    this.active = false;
    this.placeFifth(false);
  }

  /** Pulled back onto your feet by a teammate: one clean slate. */
  public forgive(): void {
    this.strikes = 0;
    this.doomed = -1;
    this.moved = this.spoke = 0;
    this.struck = true;
  }

  /** It has this player. Where its face is, so the camera can be made to look. */
  public get grabbing(): THREE.Vector3 | null {
    return this.active && this.doomed >= 0 ? this.giant : null;
  }

  public get listening(): boolean {
    return this.active && (this.phase === 'listen' || this.phase === 'inhale');
  }

  public getSync(): FinaleSync {
    return { phase: this.phase, t: this.t, dur: this.dur, cycle: this.cycle, taken: this.taken, gx: this.goal.x, gz: this.goal.z };
  }

  public applySync(s: FinaleSync): void {
    if (s.phase !== this.phase || s.cycle !== this.cycle) this.enter(s.phase, s.dur, s.cycle, s.taken);
    this.t = s.t;
    this.dur = s.dur;
    this.taken = s.taken;
    this.goal.x = s.gx;
    this.goal.z = s.gz;
  }

  /** Somebody made a noise it can place: a gun, a footstep in the silence. */
  public hear(pos: THREE.Vector3, leads: boolean): void {
    if (!this.active || this.phase === 'after') return;
    this.noiseAt = pos.clone();
    this.noiseT = 2.4;
    if (this.fall >= 2) {
      this.slammed = true;
      this.crawler.slam(pos.clone().setY(0).add(new THREE.Vector3(pos.x > 0 ? -3.4 : 3.4, 0, 1.2)));
    }
    if (!leads) return;
    if (this.phase === 'breath') this.enter('inhale', 0.45, this.cycle, this.taken);
    else if (this.phase === 'listen') this.dur = Math.min(this.dur + 1.8, 10);
  }

  private enter(phase: FinalePhase, dur: number, cycle: number, taken: number): void {
    const before = this.taken;
    this.phase = phase;
    this.dur = dur;
    this.cycle = cycle;
    this.taken = taken;
    this.t = 0;
    if (phase === 'breath') {
      // A clean silence slowly buys back a mistake
      if (!this.struck && this.strikes > 0 && cycle % 2 === 0) this.strikes--;
      this.cb.onBreath(dur, this.giant.clone(), before, cycle);
    } else if (phase === 'inhale') {
      this.cb.onInhale(this.giant.clone());
    } else if (phase === 'listen') {
      this.moved = this.spoke = 0;
      this.struck = false;
      this.cb.onHush(dur);
    } else {
      this.cb.onAllLampsGone();
    }
  }

  public update(
    dt: number,
    elapsed: number,
    rig: UncleanGiantRig,
    mat: THREE.ShaderMaterial | null,
    escorts: FinaleEscort[],
    players: FinalePlayer[],
    me: THREE.Vector3 | null,
    leads: boolean
  ): void {
    if (!this.active) return;
    this.t += dt;
    this.noiseT = Math.max(0, this.noiseT - dt);
    const onStreet = players.filter((p) => p.pos.y < 3 && p.pos.z > -24);
    let front = -20;
    let mid = 0;
    for (const p of onStreet) {
      front = Math.max(front, p.pos.z);
      mid += p.pos.z;
    }
    mid = onStreet.length ? mid / onStreet.length : -18;

    if (leads) this.lead(dt, front, mid, escorts, onStreet);
    this.updateEscorts(dt, mid, escorts);
    this.updateGiant(dt, elapsed, rig, mat, escorts, onStreet, me);
    this.updateFifth(dt, onStreet);
    if (me) this.judge(dt, me);

    const dark = this.phase === 'listen' ? 1 : this.phase === 'inhale' ? 0.92 : this.phase === 'after' ? 0.85 : 0.72;
    this.darkness += (dark - this.darkness) * Math.min(1, dt * 1.8);
  }

  private lead(dt: number, front: number, mid: number, escorts: FinaleEscort[], players: FinalePlayer[]): void {
    if (this.phase === 'after') return;
    if (this.phase === 'breath') {
      // Running is louder than it is: the breath gives out early
      if (players.some((p) => p.running)) this.t += dt * 1.7;
      // It stays on the wall until there is room to come down behind you
      if (this.fall === -1 && this.t >= this.dur - 0.1 && front < 1) {
        this.enter('breath', this.dur, 0, this.taken);
        return;
      }
      if (this.t >= this.dur || (front > 60 && this.t > 2.5)) this.enter('inhale', INHALE, this.cycle, this.taken);
      return;
    }
    if (this.phase === 'inhale') {
      if (this.t < this.dur) return;
      this.goal.set(this.cycle % 2 ? -1 : 1, 0, mid);
      this.enter('listen', LISTENS[Math.min(this.cycle, LISTENS.length - 1)], this.cycle, this.taken);
      return;
    }
    // Listening. Two and a half seconds in, a lamp goes out.
    const left = escorts.length - this.taken;
    const want = left > 0 ? (front > 52 ? left : 1) : 0;
    if (want > 0 && this.t > 2.4 && this.t - dt <= 2.4) this.taken += want;
    if (this.t >= this.dur) {
      if (this.taken >= escorts.length && front > 50) this.enter('after', 9999, this.cycle + 1, this.taken);
      else this.enter('breath', BREATHS[Math.min(this.cycle + 1, BREATHS.length - 1)], this.cycle + 1, this.taken);
    }
  }

  private updateEscorts(dt: number, mid: number, escorts: FinaleEscort[]): void {
    escorts.forEach((e, i) => {
      // Rear man first: that one you only hear
      const lostAt = escorts.length - i;
      if (this.taken >= lostAt) {
        // Two hands. If it wants more than that it has to come back for them.
        const first = !this.yanks.has(i);
        const before = this.yanks.get(i) ?? -0.95 * [...this.yanks.values()].filter((v) => v < GRAB).length;
        const y = before + dt;
        this.yanks.set(i, y);
        if (first) e.setClip('Idle');
        if (y < GRAB) return;
        if (before < GRAB) {
          this.cb.onLampOut(e.root.position.clone().setY(1.2));
          const m = new THREE.Mesh(this.helmetGeo, this.helmetMat);
          m.position.copy(e.root.position).setY(13);
          m.visible = false;
          this.scene.add(m);
          this.helmets.push({ m, v: 0, done: false, wait: 1.5 });
        }
        e.lamp.intensity = 0;
        // From here he goes where the hand goes (see carry)
        if (y > GRAB + LIFT) e.root.visible = false;
        return;
      }
      e.root.visible = true;
      e.lamp.intensity = 5.5;
      const walking = this.phase === 'breath';
      const tx = MARCH[i % 4][0];
      const tz = Math.min(mid + MARCH[i % 4][1], 66 - i * 1.5);
      const dx = tx - e.root.position.x;
      const dz = tz - e.root.position.z;
      const d = Math.hypot(dx, dz);
      e.root.position.y = 0;
      if (walking && d > 0.5) {
        const v = Math.min(d, (d > 4 ? 4 : 2.9) * dt);
        e.root.position.x += (dx / d) * v;
        e.root.position.z += (dz / d) * v;
        e.root.rotation.set(0, Math.atan2(dx, dz), 0);
        e.setClip('Walk');
        e.tick(dt);
      } else {
        e.setClip('Idle');
        // In the silence they do not even sway
        e.tick(walking ? dt : dt * 0.1);
      }
    });
    for (const h of this.helmets) {
      if (h.done) continue;
      h.wait -= dt;
      if (h.wait > 0) continue;
      h.m.visible = true;
      h.v += 12 * dt;
      h.m.position.y -= h.v * dt;
      h.m.rotation.x += dt * 5;
      if (h.m.position.y < 0.08) {
        h.m.position.y = 0.08;
        h.m.rotation.set(2.6, 0.4, 0.2);
        h.done = true;
        this.cb.onDrop(h.m.position.clone());
      }
    }
  }

  private arm(wrist: THREE.Vector3, pole: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3, curl: number): ArmGoal {
    return { wrist, pole, fingers, palm, curl };
  }

  /** Head down on the front of the tower, one hand under the other. */
  private poseOnWall(dt: number, rig: UncleanGiantRig, look: THREE.Vector3, drop: number): void {
    const V = THREE.Vector3;
    // It only comes down when a hand has somewhere new to hold
    for (const k of ['L', 'R'] as const) {
      const h = this.wallHands[k];
      const o = this.wallHands[k === 'L' ? 'R' : 'L'];
      const want = this.perchY - 16;
      if (h.t >= 1 && o.t >= 1 && h.y - want > 1.6 && this.fall < 0) {
        h.from = h.y;
        h.to = want - 2.4;
        h.t = 0;
      } else if (h.t < 1) {
        h.t = Math.min(1, h.t + dt / 0.8);
        h.y = THREE.MathUtils.lerp(h.from, h.to, h.t * h.t * (3 - 2 * h.t));
        if (h.t >= 1) this.cb.onHandfall(new V(k === 'L' ? -7.5 : 7.5, h.y, WALL_Z));
      }
    }
    const settled = this.wallHands.L.t >= 1 && this.wallHands.R.t >= 1;
    if (this.fall < 0 && settled && this.perchY > 27) this.perchY -= dt * 0.9;

    // Swings out from the wall and lands facing the way you are walking
    const swing = THREE.MathUtils.smoothstep(drop, 0.05, 0.95);
    rig.root.rotation.set(0, 0, 0);
    rig.root.quaternion
      .setFromAxisAngle(new V(1, 0, 0), -Math.PI * swing)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), Math.PI));
    rig.root.position.set(0, THREE.MathUtils.lerp(this.perchY, 4.2, drop * drop), THREE.MathUtils.lerp(WALL_Z + 5.8, -14.5, swing));
    rig.bodyPivot.position.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.torso?.rotation.set(-0.12 - swing * 0.6, 0, 0);
    rig.viscera?.rotation.set(0.1, 0, 0);
    rig.root.updateMatrixWorld(true);
    aimHead(rig, look, 0.22, 0.6);
    for (const k of ['L', 'R'] as const) {
      const h = this.wallHands[k];
      // Upside down, its left is on your left
      const right = k === 'L';
      const x = right ? 7.6 : -7.6;
      const lift = h.t < 1 ? Math.sin(h.t * Math.PI) : 0;
      const wrist = new V(x, h.y, WALL_Z + 2.6 + lift * 4);
      // Letting go: the hands reach for the road
      wrist.lerp(new V(x, 3.2, 2.5), swing);
      solveArm(rig, k, this.arm(
        wrist,
        new V(right ? 1 : -1, 0.2, 1),
        new V(right ? 0.25 : -0.25, -1 + swing * 0.9, swing),
        new V(0, -swing, -1 + swing).normalize(),
        0.25
      ));
    }
  }

  /** The men it has hold of go up with the hand. */
  private carry(escorts: FinaleEscort[]): void {
    this.crawler.held.L = this.crawler.held.R = null;
    if (this.fall < 2) return;
    const V = THREE.Vector3;
    this.yanks.forEach((y, i) => {
      const e = escorts[i];
      if (!e || y < 0 || y > GRAB + LIFT + 0.4) return;
      const k = i % 2 ? 'L' : 'R';
      if (this.crawler.held[k]) return;
      const at = e.root.position;
      const rest = this.crawler.handAt(k);
      const back = this.crawler.base;
      if (y < GRAB) {
        const u = y / GRAB;
        const wrist = rest.clone().setY(3).lerp(at.clone().setY(3.6), u);
        wrist.y += Math.sin(u * Math.PI) * 5;
        this.crawler.held[k] = this.arm(wrist, new V(k === 'L' ? 1 : -1, 1, 0), new V(0, -0.7, 0.7), new V(0, -0.8, -0.4), 0.5 - u * 0.9);
        return;
      }
      const u = THREE.MathUtils.clamp((y - GRAB) / LIFT, 0, 1);
      const e2 = u * u * (3 - 2 * u);
      const x = THREE.MathUtils.lerp(at.x, back.x + (k === 'L' ? 5 : -5), 0.04);
      const wrist = new V(x, 3.6 + e2 * 13, THREE.MathUtils.lerp(at.z, back.z + 9, 0.05));
      this.crawler.held[k] = this.arm(wrist, new V(k === 'L' ? 1 : -1, 0.6, 0), new V(0, -0.7, 0.7), new V(0, -0.8, -0.4), -0.55);
      if (y < GRAB + LIFT) at.set(wrist.x, wrist.y - 3.6, wrist.z);
    });
  }

  private updateGiant(
    dt: number,
    elapsed: number,
    rig: UncleanGiantRig,
    mat: THREE.ShaderMaterial | null,
    escorts: FinaleEscort[],
    players: FinalePlayer[],
    me: THREE.Vector3 | null
  ): void {
    const down = this.phase === 'listen';
    rig.root.visible = true;
    rig.root.scale.setScalar(SCALE);
    const eyes = this.tmp.set(0, 1.5, 6);
    let who = players.length ? players[Math.floor(this.t / 2.1) % players.length].pos : me;
    if (this.noiseAt && this.noiseT > 0) who = this.noiseAt;
    if (who) eyes.copy(who).setY(1.5);

    // Whoever joins late, or reads a later page of the tape, finds it already down
    if (this.fall < 0 && (this.phase !== 'breath' || this.cycle > 0)) this.fall = 0;
    if (this.fall >= 0 && this.fall < 1) {
      this.fall = Math.min(1, this.fall + dt / DROP);
      if (this.fall >= 1) {
        this.fall = 2;
        this.crawler.place(0, -14.5, Math.PI, 0.75);
        this.cb.onLanded(new THREE.Vector3(0, 0, -8));
      }
    }
    let low = 0;
    if (this.fall < 2) {
      this.poseOnWall(dt, rig, eyes, Math.max(0, this.fall));
    } else {
      this.carry(escorts);
      let rear = players.length ? Infinity : (me?.z ?? 0);
      for (const p of players) rear = Math.min(rear, p.pos.z);
      const face = new THREE.Vector3(Math.sin(elapsed * 0.35) * 3.2, HIGH_HEAD, rear - 8);
      const look = eyes.clone();
      let speed = 5.4;
      let cant = Math.sin(elapsed * 0.6) * 0.12;
      if (down && who) {
        // It lays its head on the road next to you, a little in front, where you can see it without turning
        const noise = this.noiseT > 0;
        const near = this.doomed >= 0 ? 2.4 : noise ? 3.6 : 5.6;
        const side = this.doomed >= 0 || noise ? Math.sign(this.giant.x - who.x || 1) : Math.abs(who.x) > 3 ? -Math.sign(who.x) : this.goal.x;
        face.set(who.x + side * near * 0.78, noise ? 2.3 : LOW_HEAD, who.z + near * 0.95);
        speed = noise ? 13 : 11;
        cant = side * (0.85 + Math.sin(elapsed * 0.7) * 0.18);
      } else if (this.phase === 'after') {
        // Not one step nearer to him
        look.copy(FIFTH_AT).setY(1.6);
        face.set(0, 9, this.crawler.base.z + 4);
        speed = 4;
      }
      // Whatever its shoulders cannot reach for want of room, it turns to reach
      this.swing = THREE.MathUtils.clamp(this.swing * (1 - dt * 0.15) + (face.x - this.giant.x) * dt * 0.16, -0.42, 0.42);
      const under = this.crawler.base.z > 14 && this.crawler.base.z < 46;
      this.crawler.update(dt, rig, {
        face,
        look,
        yaw: Math.PI + this.swing,
        groundY: 0,
        minLean: under ? 0.86 : 0.3,
        speed,
        leanRate: down ? 1.3 : 0.45,
        cant,
        dip: down ? 1 : 0,
        avoid: players.map((p) => p.pos),
      });
      low = THREE.MathUtils.clamp(1 - (this.giant.y - LOW_HEAD) / (HIGH_HEAD - LOW_HEAD), 0, 1);
    }
    giantFace(rig).getWorldPosition(this.giant);
    if (mat) {
      mat.uniforms.uGroundY.value = -1.2;
      mat.uniforms.uBright.value = 0.7 + low * 1.35;
      mat.uniforms.uCloseKill.value = 0.55 + low * 0.35;
      mat.uniforms.uAlert.value = this.noiseT > 0 ? 1 : 0.2 + low * 0.3;
      mat.uniforms.uVisibility.value = 1;
      mat.uniforms.uStagger.value = 0;
      mat.uniforms.uBreath.value = this.phase === 'breath' ? Math.sin((this.t / Math.max(1, this.dur)) * Math.PI * 6) * 0.7 : 0;
    }
    rig.fogShroudMat.uniforms.uIntensity.value = 0.5 - low * 0.4;
  }

  private updateFifth(dt: number, players: FinalePlayer[]): void {
    const f = this.fifth;
    if (!f) return;
    this.fifthMixer?.update(this.phase === 'after' ? 0 : dt * 0.6);
    if (this.phase !== 'after') return;
    let near: THREE.Vector3 | null = null;
    let nd = Infinity;
    for (const p of players) {
      const d = p.pos.distanceTo(f.position);
      if (d < nd) {
        nd = d;
        near = p.pos;
      }
    }
    if (nd < 13 && this.fifthLens.visible) {
      this.fifthLens.visible = false;
      this.fifthLamp.intensity = 0;
      this.cb.onLampOut(f.position.clone().setY(1.1));
    }
    if (near && nd < 5.5) {
      if (!this.spokeAfterYou) {
        this.spokeAfterYou = true;
        this.cb.onAfterYou(f.position.clone().setY(1.6));
      }
      // Only the head. Further round than a head goes.
      const want = Math.atan2(near.x - f.position.x, near.z - f.position.z);
      this.headTurn += (THREE.MathUtils.clamp(want, -2.9, 2.9) - this.headTurn) * Math.min(1, dt * 1.5);
    }
    this.applyHead();
  }

  private applyHead(): void {
    if (!this.fifthHead) return;
    this.fifthActions['Idle']?.getMixer().update(0);
    this.fifthHead.rotation.y += this.headTurn;
  }

  /** Did *you* move? */
  private judge(dt: number, me: THREE.Vector3): void {
    if (this.doomed >= 0) {
      this.doomed -= dt;
      if (this.doomed < 0) this.cb.onTaken();
      return;
    }
    if (this.phase !== 'listen' || this.t < GRACE || this.struck || me.y > 3 || me.z < -21) return;
    if (this.feet > 0.12) this.moved += dt;
    else this.moved = Math.max(0, this.moved - dt * 0.5);
    // A word or two. A cough or a chair is forgiven.
    if (this.speaking) this.spoke += dt;
    else this.spoke = Math.max(0, this.spoke - dt * 0.4);
    if (this.moved < 0.3 && this.spoke < 1.3) return;
    this.struck = true;
    if (this.cb.onSpared?.()) return;
    this.strikes++;
    this.cb.onHeard(this.strikes);
    if (this.strikes >= 2) this.doomed = 1.15;
  }

  /** Recovered camera, sixty-five seconds later: the street is empty and he is still at the glass. */
  public epilogue(e: number, dt: number): void {
    const f = this.fifth;
    if (!f) return;
    f.visible = e < 11.2;
    this.fifthLamp.intensity = 0;
    this.fifthLens.visible = false;
    const walk = THREE.MathUtils.clamp((e - 8.4) / 2.6, 0, 1);
    f.position.set(THREE.MathUtils.lerp(-0.7, 0, walk), 0, THREE.MathUtils.lerp(73.6, 78.1, walk));
    f.rotation.set(0, Math.PI, 0);
    if (walk > 0 && !this.fifthActions['Walk']?.isRunning()) {
      this.fifthActions['Idle']?.stop();
      this.fifthActions['Walk']?.play();
    }
    this.fifthMixer?.update(dt);
    const look = THREE.MathUtils.smoothstep(e, 5.6, 7.0) * (1 - THREE.MathUtils.smoothstep(e, 7.9, 8.4));
    this.headTurn = look * 2.95;
    if (this.fifthHead) this.fifthHead.rotation.y += this.headTurn;
  }
}
