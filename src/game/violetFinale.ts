import * as THREE from 'three';
import { loadGLBWithAnimations } from '../engine/assetLoader';
import { animateGiantCrawl } from './giantAnimator';
import { UncleanGiantRig } from './horrorModels';

/**
 * The way home from X.E.A.: "I sent four. I'm counting five of you walking."
 *
 * Something hangs over Vesper Avenue. It is blind. Its own breathing drowns out footsteps, so while it
 * breathes everyone walks; when the breath stops it comes down to listen, and nobody may move or speak.
 * Each silence takes one of the four escort lamps. There is no shooting it and no outrunning it.
 * The fifth lamp, at the glass, was never one of ours.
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
  onSlam: (pos: THREE.Vector3) => void;
  onTaken: () => void;
  onAllLampsGone: () => void;
  onAfterYou: (pos: THREE.Vector3) => void;
}

const BREATHS = [10, 6.4, 6.2, 5.8, 5.4, 5.4];
const LISTENS = [5.2, 5.6, 6.0, 6.4, 5.4, 5.0];
const INHALE = 1.25;
/** Time to actually stop your feet once it goes quiet. */
const GRACE = 0.85;
/** Where the head hangs while it breathes, and how far it bows to listen (its feet never leave the dark). */
const HIGH_HEAD = 27;
const LOW_HEAD = 3.7;
const HIGH_BOW = 0.3;
const LOW_BOW = 1.2;
const NECK = 0.4;
const HEAD = 1.15;
const FIFTH_AT = new THREE.Vector3(-1.25, 0, 71.2);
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
  /** Where its face is. The body follows. */
  private giant = new THREE.Vector3(0, HIGH_HEAD, 6);
  /** x: which end of the street it lies along (+1 ahead of you, -1 behind). z: where it bent down. */
  private goal = new THREE.Vector3(1, 0, 6);
  private bow = HIGH_BOW;
  private face: THREE.Object3D | null = null;
  private noiseAt: THREE.Vector3 | null = null;
  private noiseT = 0;
  private moved = 0;
  private spoke = 0;
  private struck = false;
  private strikes = 0;
  private doomed = -1;
  private crawl = 0;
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
    this.giant.set(0, HIGH_HEAD, 6);
    this.goal.set(1, 0, 6);
    this.bow = HIGH_BOW;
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
    this.cb.onSlam(pos.clone().add(new THREE.Vector3(pos.x > 0 ? -2.6 : 2.6, 0, 1.6)));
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
    this.updateGiant(dt, elapsed, rig, mat, onStreet, me);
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
      if (this.t >= this.dur || (front > 60 && this.t > 2.5)) this.enter('inhale', INHALE, this.cycle, this.taken);
      return;
    }
    if (this.phase === 'inhale') {
      if (this.t < this.dur) return;
      // Ahead of you, then behind you: wherever there is street enough to lie down in
      const ahead = mid < 14 || (mid > 38 && mid < 54);
      this.goal.set(ahead ? 1 : -1, 0, mid);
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
        const y = (this.yanks.get(i) ?? 0) + dt;
        if (!this.yanks.has(i)) {
          this.cb.onLampOut(e.root.position.clone().setY(1.2));
          const m = new THREE.Mesh(this.helmetGeo, this.helmetMat);
          m.position.copy(e.root.position).setY(13);
          m.visible = false;
          this.scene.add(m);
          this.helmets.push({ m, v: 0, done: false, wait: 1.5 });
        }
        this.yanks.set(i, y);
        e.lamp.intensity = 0;
        if (y > 0.4) e.root.position.y += (y - 0.4) * 24 * dt;
        if (e.root.position.y > 13) e.root.visible = false;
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

  private updateGiant(
    dt: number,
    elapsed: number,
    rig: UncleanGiantRig,
    mat: THREE.ShaderMaterial | null,
    players: FinalePlayer[],
    me: THREE.Vector3 | null
  ): void {
    const down = this.phase === 'listen';
    const gone = this.phase === 'after';
    const side = this.goal.x >= 0 ? 1 : -1;
    const ease = (rate: number): number => 1 - Math.exp(-rate * dt);
    this.tmp.set(0, gone ? 70 : HIGH_HEAD, (players[0]?.pos.z ?? 0) + 9);
    if (down) {
      // Face to face with each of you in turn, unless one of you gave it a reason
      const who = this.noiseAt && this.noiseT > 0 ? this.noiseAt : players.length ? players[Math.floor(this.t / 2.1) % players.length].pos : (me ?? this.goal);
      const reach = this.doomed >= 0 ? 2.1 : this.noiseT > 0 ? 3.4 : 6.2;
      this.tmp.set(who.x * 0.8, this.noiseT > 0 ? 2.5 : LOW_HEAD, who.z + side * reach);
    }
    const k = ease(down ? (this.noiseT > 0 ? 4.5 : 1.7) : 0.8);
    this.giant.lerp(this.tmp, k);
    this.bow += ((down ? LOW_BOW : HIGH_BOW) - this.bow) * ease(down ? 2.1 : 0.8);
    const yaw = side > 0 ? 0 : Math.PI;
    let dy = yaw - rig.root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const turn = rig.root.rotation.y + dy * ease(down ? 6 : 0.7);
    rig.root.visible = this.giant.y < 60;
    // Bent at the hips from somewhere far down the street
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.set(-this.bow, turn, 0);
    this.crawl += dt * (down ? 0.05 : 0.55);
    const low = THREE.MathUtils.clamp(1 - (this.giant.y - LOW_HEAD) / (HIGH_HEAD - LOW_HEAD), 0, 1);
    animateGiantCrawl(rig, mat, {
      elapsed,
      phase: this.crawl,
      aggro: this.noiseT > 0 ? 0.95 : 0.08 + low * 0.12,
      rear: 0.12 * (1 - low),
      staggerT: 0,
      headYaw: Math.sin(elapsed * 0.55) * 0.35 * low,
      headPitch: 0,
      elasticStretch: 0.5,
      seed: 3.1,
    });
    // Undo the bow above the shoulders: the arms reach along the road and the face looks straight at you
    const lean = THREE.MathUtils.smoothstep(this.bow, HIGH_BOW, LOW_BOW);
    if (rig.neck) rig.neck.rotation.x -= lean * NECK;
    if (rig.head) rig.head.rotation.x += lean * HEAD;
    for (const arm of [rig.armLU, rig.armRU]) if (arm) arm.rotation.x += this.bow * 1.12;
    if (!this.face && rig.head) {
      this.face = new THREE.Object3D();
      this.face.position.set(0.05, 3.3, -2.78);
      rig.head.add(this.face);
    }
    // It cocks its head, the way you do to hear better
    if (rig.head) rig.head.rotation.z += low * (Math.sin(elapsed * 0.7) * 0.16 + (this.noiseT > 0 ? 0.22 : 0));
    // Measured, not guessed: wherever that pose put its face, slide the body until the face is where it should be
    if (this.face) {
      rig.root.updateMatrixWorld(true);
      this.face.getWorldPosition(this.tmp).sub(rig.root.position);
      rig.root.position.copy(this.giant).sub(this.tmp);
    }
    if (mat) {
      mat.uniforms.uGroundY.value = -1.2;
      mat.uniforms.uBright.value = 0.55 + low * 0.95;
      mat.uniforms.uCloseKill.value = 0.55 + low * 0.35;
      mat.uniforms.uAlert.value = this.noiseT > 0 ? 1 : 0.2 + low * 0.3;
      mat.uniforms.uVisibility.value = 1;
      mat.uniforms.uStagger.value = 0;
    }
    rig.fogShroudMat.uniforms.uIntensity.value = 0.9 - low * 0.6;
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
