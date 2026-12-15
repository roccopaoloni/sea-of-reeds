import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { HorrorAudio } from '../engine/horrorAudio';
import { RadioVoiceEngine } from '../engine/radioVoice';
import { setPusher } from '../engine/worldFx';
import { SoloWatcher } from './watchers';

export interface DirectorFrame {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  pos: THREE.Vector3;
  moving: boolean;
  sprinting: boolean;
  lanternOn: boolean;
  /** Open ground with reeds or fields: things can walk out there. */
  outdoors: boolean;
  reeds: boolean;
  /** The area and everything in it, for rules that run once per place. */
  area: string;
  /** Something scripted has the stage. Say nothing, do nothing. */
  hush: boolean;
  /** Where feet go at (x, z), or null when nobody could stand there. */
  ground: (x: number, z: number) => number | null;
}

export interface DirectorFx {
  glitch: (n: number) => void;
  shake: (n: number) => void;
  blackout: (sec: number) => void;
  setLantern: (on: boolean) => void;
}

type Beat =
  | 'rustle' | 'far_figure' | 'late_step' | 'breath' | 'knock' | 'hum' | 'silence' | 'lantern' | 'behind' | 'order' | 'whisper';

interface BeatRule {
  beat: Beat;
  /** Tension needed before this can happen, and what it costs. */
  at: number;
  cost: number;
  every: number;
  when: (f: DirectorFrame) => boolean;
}

const RULES: BeatRule[] = [
  { beat: 'rustle', at: 0.2, cost: 0.14, every: 26, when: (f) => f.reeds },
  { beat: 'late_step', at: 0.25, cost: 0.1, every: 40, when: (f) => f.moving },
  { beat: 'far_figure', at: 0.35, cost: 0.22, every: 48, when: (f) => f.outdoors },
  { beat: 'knock', at: 0.3, cost: 0.2, every: 60, when: (f) => !f.outdoors },
  { beat: 'hum', at: 0.4, cost: 0.2, every: 110, when: () => true },
  { beat: 'whisper', at: 0.35, cost: 0.15, every: 70, when: () => true },
  { beat: 'silence', at: 0.45, cost: 0.2, every: 75, when: () => true },
  { beat: 'lantern', at: 0.45, cost: 0.25, every: 80, when: (f) => f.lanternOn },
  { beat: 'breath', at: 0.55, cost: 0.3, every: 65, when: (f) => !f.moving },
  { beat: 'order', at: 0.5, cost: 0.4, every: 95, when: (f) => !f.sprinting },
  { beat: 'behind', at: 0.75, cost: 0.9, every: 170, when: (f) => f.moving },
];

type Order = 'ghost_lantern' | 'ghost_stop' | 'ghost_behind';

/**
 * Decides when nothing should happen, which is most of the time, and what should happen when it does.
 *
 * Tension climbs while the player walks around unbothered and is spent by scares, so quiet stretches buy loud
 * ones. Everything here is local to this player. That keeps co-op honest: nobody else saw it.
 */
export class HorrorDirector {
  public tension = 0;
  /** Extra dread this frame, for the picture and the drone. */
  public dread = 0;
  public breathing = 0;
  private last = new Map<Beat, number>();
  private clock = 0;
  private gap = 14;
  private figure = new SoloWatcher('man', 0.36);
  private figureMode: 'none' | 'far' | 'behind' | 'caught' = 'none';
  private figureAge = 0;
  private figureSeen = 0;
  private mover: { x: number; z: number; tx: number; tz: number; t: number } | null = null;
  private lampTimer = 0;
  private lateStep = 0;
  private orders: Order[] = ['ghost_stop', 'ghost_lantern', 'ghost_behind'];
  private order: { id: Order; age: number; yaw: number; lantern: boolean } | null = null;
  private obeyed = 0;
  private refused = 0;
  private area = '';
  private ray = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private camDir = new THREE.Vector3();

  constructor(private audio: AudioEngine, private horror: HorrorAudio, private voice: RadioVoiceEngine, private fx: DirectorFx) {}

  public reset(area: string): void {
    this.area = area;
    this.tension = area === 'blue' ? 0 : 0.2;
    this.gap = area === 'blue' ? 30 : 18;
    this.clearFigure();
    this.mover = null;
    this.order = null;
    this.lampTimer = 0;
    this.lateStep = 0;
    this.dread = 0;
    this.breathing = 0;
    setPusher(1, 0, 0, 0, 0);
  }

  private clearFigure(): void {
    this.figure.group.removeFromParent();
    this.figureMode = 'none';
  }

  public update(dt: number, elapsed: number, f: DirectorFrame): void {
    this.clock += dt;
    if (f.area !== this.area) this.reset(f.area);
    f.camera.getWorldPosition(this.camPos);
    f.camera.getWorldDirection(this.camDir);

    this.updateFigure(dt, elapsed, f);
    this.updateMover(dt, f);
    this.updateOrder(dt, f);

    if (this.lampTimer > 0) {
      this.lampTimer -= dt;
      if (this.lampTimer <= 0) {
        this.fx.setLantern(true);
        this.audio.playOneShot('sfx_switch', { volume: 0.3, rate: 1.3 });
        if (this.figureMode === 'behind') this.reveal();
      }
    }
    if (this.lateStep > 0) {
      this.lateStep -= dt;
      if (this.lateStep <= 0 && !f.moving) {
        // You stopped. It took one more step.
        this.audio.playOneShot(f.outdoors ? 'sfx_step_gravel' : 'sfx_step_thud', {
          volume: 0.42,
          rate: 0.72,
          lowpassHz: 1100,
          position: this.offset(-2.6, 0.4),
        });
        this.breathing = 0.35;
      } else if (this.lateStep <= 0) {
        this.lateStep = 0.16;
      }
    }

    this.breathing = Math.max(0, this.breathing - dt * 0.12);
    this.dread = Math.max(0, this.dread - dt * 0.09);

    if (f.hush) {
      this.gap = Math.max(this.gap, 9);
      return;
    }
    this.tension = Math.min(1, this.tension + dt * (f.moving ? 0.011 : 0.0075));
    this.gap -= dt;
    if (this.gap > 0 || this.voice.busy || this.order) return;

    const open = RULES.filter(
      (r) => this.tension >= r.at && this.clock - (this.last.get(r.beat) ?? -999) > r.every && r.when(f)
    );
    if (open.length === 0) {
      this.gap = 2;
      return;
    }
    // Prefer the beat that has waited longest, with a thumb on the scale for the expensive ones
    open.sort((a, b) => this.weight(b) - this.weight(a));
    const pick = open[Math.random() < 0.7 ? 0 : Math.floor(Math.random() * open.length)];
    if (this.play(pick.beat, f)) {
      this.last.set(pick.beat, this.clock);
      this.tension = Math.max(0, this.tension - pick.cost);
      this.gap = 9 + Math.random() * 15;
    } else {
      this.gap = 1.5;
    }
  }

  private weight(r: BeatRule): number {
    return Math.min(300, this.clock - (this.last.get(r.beat) ?? -200)) / r.every + r.cost;
  }

  /** A point `back` metres ahead (negative: behind) and `side` metres right of the player, at ear height. */
  private offset(ahead: number, side: number): THREE.Vector3 {
    const len = Math.hypot(this.camDir.x, this.camDir.z) || 1;
    const dx = this.camDir.x / len;
    const dz = this.camDir.z / len;
    return new THREE.Vector3(this.camPos.x + dx * ahead - dz * side, this.camPos.y - 0.3, this.camPos.z + dz * ahead + dx * side);
  }

  private inView(p: THREE.Vector3, margin = 0.62): boolean {
    this.ray.set(p.x - this.camPos.x, p.y + 1.4 - this.camPos.y, p.z - this.camPos.z).normalize();
    return this.ray.dot(this.camDir) > margin;
  }

  private play(beat: Beat, f: DirectorFrame): boolean {
    const side = Math.random() < 0.5 ? -1 : 1;
    switch (beat) {
      case 'rustle': {
        const a = this.offset(-3, side * 13);
        const b = this.offset(15, side * 5.5);
        this.mover = { x: a.x, z: a.z, tx: b.x, tz: b.z, t: 0 };
        this.horror.rustle(a, 0.8);
        this.dread = Math.max(this.dread, 0.25);
        return true;
      }
      case 'far_figure': {
        for (const [ahead, s] of [[34, 15], [40, -17], [27, 19], [30, -21]]) {
          const p = this.offset(ahead, s * side);
          const y = f.ground(p.x, p.z);
          if (y === null) continue;
          p.y = y;
          this.figure.group.position.copy(p);
          this.figure.face(this.camPos, 0.18);
          f.scene.add(this.figure.group);
          this.figureMode = 'far';
          this.figureAge = 0;
          this.figureSeen = 0;
          return true;
        }
        return false;
      }
      case 'late_step':
        this.lateStep = 0.3;
        return true;
      case 'breath':
        this.horror.breath(side * 0.85, 1);
        window.setTimeout(() => this.horror.breath(side * 0.85, 0.7, true), 1700);
        this.breathing = 0.9;
        this.dread = Math.max(this.dread, 0.5);
        return true;
      case 'knock':
        this.horror.knock(this.offset(-6, side * 2.4), 3, 0.5);
        return true;
      case 'hum':
        this.horror.childHum(this.offset(-11, side * 7), 1);
        this.dread = Math.max(this.dread, 0.3);
        return true;
      case 'whisper':
        void this.horror.reversed('sfx_whisper', { volume: 0.5, rate: 0.8, pos: this.offset(-1.4, side * 0.9) });
        return true;
      case 'silence':
        this.horror.holdBreath(5.5);
        this.dread = Math.max(this.dread, 0.45);
        return true;
      case 'lantern':
        this.fx.setLantern(false);
        this.audio.playOneShot('sfx_switch', { volume: 0.3, rate: 0.8 });
        this.lampTimer = 1.5 + Math.random() * 1.4;
        this.dread = Math.max(this.dread, 0.6);
        // Every so often, when the light comes back, it is not alone
        if (this.tension > 0.8) this.placeAhead(f, 2.4, 'behind');
        return true;
      case 'behind': {
        const p = this.offset(-2.3, side * 0.5);
        const y = f.ground(p.x, p.z);
        if (y === null) return false;
        p.y = y;
        this.figure.group.position.copy(p);
        f.scene.add(this.figure.group);
        this.figureMode = 'behind';
        this.figureAge = 0;
        this.horror.holdBreath(7);
        window.setTimeout(() => this.horror.breath(0, 0.8), 1400);
        return true;
      }
      case 'order': {
        const id = this.orders[(this.obeyed + this.refused) % this.orders.length];
        if ((id === 'ghost_lantern' && !f.lanternOn) || (id === 'ghost_stop' && !f.moving)) {
          this.orders.push(this.orders.shift()!);
          return false;
        }
        this.voice.line(id);
        this.order = { id, age: 0, yaw: Math.atan2(this.camDir.x, this.camDir.z), lantern: f.lanternOn };
        this.dread = Math.max(this.dread, 0.3);
        return true;
      }
    }
  }

  private placeAhead(f: DirectorFrame, dist: number, mode: 'behind' | 'caught'): boolean {
    const p = this.offset(dist, 0);
    const y = f.ground(p.x, p.z);
    if (y === null) return false;
    p.y = y;
    this.figure.group.position.copy(p);
    this.figure.face(this.camPos, 0.35);
    f.scene.add(this.figure.group);
    this.figureMode = mode;
    this.figureAge = 0;
    return true;
  }

  private updateFigure(dt: number, elapsed: number, f: DirectorFrame): void {
    if (this.figureMode === 'none') return;
    this.figure.update(elapsed);
    this.figureAge += dt;
    const g = this.figure.group;
    const d = Math.hypot(g.position.x - this.camPos.x, g.position.z - this.camPos.z);
    if (this.figureMode === 'far') {
      this.figure.face(this.camPos, 0.18);
      if (this.inView(g.position, 0.9)) this.figureSeen += dt;
      const noticed = this.figureSeen > 0.5;
      // Looked at long enough, or approached, or simply ignored: it is gone between one blink and the next
      if ((noticed && this.figureSeen > 1.5) || d < 15 || this.figureAge > 24) {
        if (noticed) {
          this.fx.blackout(0.09);
          this.fx.glitch(0.35);
          this.dread = Math.max(this.dread, 0.4);
        }
        this.clearFigure();
      }
    } else if (this.figureMode === 'behind') {
      // It keeps exactly to your back until you turn
      if (this.inView(g.position, 0.5) && this.lampTimer <= 0) {
        this.reveal();
      } else if (this.lampTimer <= 0) {
        const p = this.offset(-2.1, 0.15);
        const y = f.ground(p.x, p.z);
        if (y !== null) g.position.set(p.x, y, p.z);
        this.figure.face(this.camPos, 0.3);
        if (this.figureAge > 16) this.clearFigure();
      }
    } else if (this.figureAge > 0.85) {
      this.fx.blackout(0.16);
      this.clearFigure();
    }
  }

  private reveal(): void {
    this.figure.face(this.camPos, 0.4);
    this.figureMode = 'caught';
    this.figureAge = 0;
    this.horror.stinger(1, 1.8);
    this.fx.glitch(0.8);
    this.fx.shake(0.03);
    this.dread = 1;
  }

  private updateMover(dt: number, f: DirectorFrame): void {
    const m = this.mover;
    if (!m) return;
    const before = Math.floor(m.t * 3);
    m.t += dt * 0.3;
    if (m.t >= 1 || f.hush) {
      this.mover = null;
      setPusher(1, 0, 0, 0, 0);
      return;
    }
    const x = THREE.MathUtils.lerp(m.x, m.tx, m.t);
    const z = THREE.MathUtils.lerp(m.z, m.tz, m.t);
    setPusher(1, x, z, 1.5, 1.5 * Math.sin(m.t * Math.PI));
    if (Math.floor(m.t * 3) !== before) this.horror.rustle(new THREE.Vector3(x, this.camPos.y, z), 0.9);
  }

  /** Did they do what the voice without the tone told them to do? */
  private updateOrder(dt: number, f: DirectorFrame): void {
    const o = this.order;
    if (!o) return;
    if (f.hush) {
      this.order = null;
      return;
    }
    o.age += dt;
    if (o.age < 1.6) return;
    let did = false;
    if (o.id === 'ghost_lantern') did = o.lantern && !f.lanternOn && this.lampTimer <= 0;
    else if (o.id === 'ghost_stop') did = o.age > 2.4 && !f.moving;
    else {
      const yaw = Math.atan2(this.camDir.x, this.camDir.z);
      did = Math.cos(yaw - o.yaw) < -0.35;
    }
    if (did) {
      this.order = null;
      this.obeyed++;
      if (this.placeAhead(f, 1.7, 'caught')) {
        this.figureAge = -0.5;
        this.horror.stinger(1.1, 2.1);
      } else {
        this.horror.breath(0, 1.2);
      }
      if (o.id === 'ghost_lantern') this.fx.setLantern(true);
      this.fx.glitch(1);
      this.fx.shake(0.05);
      this.dread = 1;
      window.setTimeout(() => this.voice.line(this.obeyed === 1 ? 'ghost_caught' : 'ghost_first'), 2600);
    } else if (o.age > 7) {
      this.order = null;
      this.refused++;
      if (this.refused === 1) window.setTimeout(() => this.voice.line('ghost_learned'), 900);
    }
  }
}
