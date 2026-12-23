import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { HorrorAudio } from '../engine/horrorAudio';
import { RadioVoiceEngine } from '../engine/radioVoice';
import { setPusher } from '../engine/worldFx';
import type { DirectorHauntKind } from '../net/protocol';
import { SoloWatcher } from './watchers';

export interface DirectorFrame {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  pos: THREE.Vector3;
  moving: boolean;
  sprinting: boolean;
  lanternOn: boolean;
  outdoors: boolean;
  reeds: boolean;
  area: string;
  hush: boolean;
  online?: boolean;
  pistolDrawn?: boolean;
  ground: (x: number, z: number) => number | null;
  hasLOS?: (from: THREE.Vector3, to: THREE.Vector3) => boolean;
}

export interface DirectorFx {
  glitch: (n: number) => void;
  shake: (n: number) => void;
  blackout: (sec: number) => void;
  setLantern: (on: boolean) => void;
  onRequestHaunt?: (kind: DirectorHauntKind) => void;
}

type Beat =
  | 'rustle'
  | 'far_figure'
  | 'peripheral_peek'
  | 'late_step'
  | 'breath'
  | 'knock'
  | 'hum'
  | 'radio_hijack'
  | 'silence'
  | 'vacuum'
  | 'lantern'
  | 'behind'
  | 'order'
  | 'ghost_hint'
  | 'whisper';

interface BeatRule {
  beat: Beat;
  at: number;
  cost: number;
  every: number;
  when: (f: DirectorFrame) => boolean;
}

const RULES: BeatRule[] = [
  { beat: 'rustle', at: 0.16, cost: 0.08, every: 34, when: (f) => f.reeds },
  { beat: 'late_step', at: 0.22, cost: 0.08, every: 44, when: (f) => f.moving },
  { beat: 'knock', at: 0.26, cost: 0.12, every: 58, when: (f) => !f.outdoors },
  { beat: 'whisper', at: 0.30, cost: 0.10, every: 68, when: () => true },
  { beat: 'far_figure', at: 0.36, cost: 0.12, every: 56, when: (f) => f.outdoors },
  { beat: 'radio_hijack', at: 0.40, cost: 0.11, every: 92, when: () => true },
  { beat: 'hum', at: 0.42, cost: 0.11, every: 105, when: () => true },
  { beat: 'ghost_hint', at: 0.46, cost: 0.14, every: 110, when: (f) => !f.area.startsWith('blue') },
  { beat: 'breath', at: 0.52, cost: 0.15, every: 74, when: (f) => !f.moving },
  { beat: 'silence', at: 0.62, cost: 0.24, every: 340, when: () => true },
  { beat: 'lantern', at: 0.58, cost: 0.20, every: 130, when: (f) => f.lanternOn },
  { beat: 'peripheral_peek', at: 0.60, cost: 0.20, every: 96, when: (f) => f.moving },
  { beat: 'vacuum', at: 0.68, cost: 0.26, every: 380, when: () => true },
  { beat: 'order', at: 0.72, cost: 0.62, every: 360, when: (f) => !f.sprinting },
  { beat: 'behind', at: 0.80, cost: 0.78, every: 420, when: (f) => f.moving },
];

type Order = 'ghost_lantern' | 'ghost_stop' | 'ghost_behind' | 'ghost_slow';

function areaRoot(area: string): string {
  const dash = area.indexOf('-');
  return dash >= 0 ? area.slice(0, dash) : area;
}

/**
 * Psychological Horror Director:
 * - Authentic build -> silence -> peak -> relief wave pacing (tension actually crests to high-tier scares!)
 * - Anchors 'behind' manifestations where you stood so turning slowly genuinely reveals them
 * - Adds peripheral-vision corner peekers, radio hymn hijacks, and real mimic-order consequences
 * - Never leaves the player's lantern stuck OFF across sub-zone transitions
 */
export class HorrorDirector {
  public tension = 0;
  public dread = 0;
  public breathing = 0;
  private last = new Map<Beat, number>();
  private clock = 0;
  private levelAge = 0;
  private behindCountThisLevel = 0;
  private orderCountThisLevel = 0;
  private silenceCountThisLevel = 0;
  private totalBehindSession = 0;
  private totalOrderSession = 0;
  private gap = 14;
  private figure = new SoloWatcher('man', 0.38);
  private figureMode: 'none' | 'far' | 'peek' | 'behind' | 'caught' | 'silent_stare' = 'none';
  private figureAge = 0;
  private figureSeen = 0;
  private silentAwayAge = 0;
  private mover: { x: number; z: number; tx: number; tz: number; t: number } | null = null;
  private lampTimer = 0;
  private lateStep = 0;
  private lateStepCount = 0;
  private orders: Order[] = ['ghost_stop', 'ghost_lantern', 'ghost_behind', 'ghost_slow'];
  private order: { id: Order; age: number; yaw: number; lantern: boolean } | null = null;
  private obeyed = 0;
  private refused = 0;
  private ghostHintsSpoken = new Set<string>();
  private timers: number[] = [];
  private area = '';
  private root = '';
  private ray = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private camDir = new THREE.Vector3();

  constructor(private audio: AudioEngine, private horror: HorrorAudio, private voice: RadioVoiceEngine, private fx: DirectorFx) {}

  private schedule(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => {
      const idx = this.timers.indexOf(id);
      if (idx >= 0) this.timers.splice(idx, 1);
      fn();
    }, ms);
    this.timers.push(id);
  }

  private clearTimers(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.length = 0;
  }

  public reset(area: string, preserveTension = false): void {
    this.clearTimers();
    // Never leave the player's lantern stuck off if a sub-zone transition interrupts a lantern blackout!
    if (this.lampTimer > 0) {
      this.lampTimer = 0;
      this.fx.setLantern(true);
    }
    this.area = area;
    this.root = areaRoot(area);
    if (!preserveTension) {
      this.tension = this.root === 'blue' ? 0.08 : 0.22;
      this.gap = this.root === 'blue' ? 20 : 14;
      this.levelAge = 0;
      this.behindCountThisLevel = 0;
      this.orderCountThisLevel = 0;
      this.silenceCountThisLevel = 0;
    } else {
      this.gap = Math.max(this.gap, 5);
    }
    this.clearFigure();
    this.mover = null;
    this.order = null;
    this.lateStep = 0;
    this.lateStepCount = 0;
    this.dread = preserveTension ? this.dread * 0.55 : 0;
    this.breathing = 0;
    setPusher(1, 0, 0, 0, 0);
  }

  private clearFigure(): void {
    this.figure.group.removeFromParent();
    this.figureMode = 'none';
    this.silentAwayAge = 0;
  }

  public update(dt: number, elapsed: number, f: DirectorFrame): void {
    this.clock += dt;
    this.levelAge += dt;
    if (f.area !== this.area) {
      const sameLevel = areaRoot(f.area) === this.root && this.root !== '';
      this.reset(f.area, sameLevel);
    }
    f.camera.getWorldPosition(this.camPos);
    f.camera.getWorldDirection(this.camDir);

    this.updateFigure(dt, elapsed, f);
    this.updateMover(dt, f);
    this.updateOrder(dt, f);

    if (this.lampTimer > 0) {
      this.lampTimer -= dt;
      if (this.lampTimer <= 0) {
        // Never forcibly holster the player's revolver if they drew it during the blackout!
        if (!f.pistolDrawn) {
          this.fx.setLantern(true);
          this.audio.playOneShot('sfx_switch', { volume: 0.32, rate: 1.3 });
        }
        if (this.figureMode === 'behind') {
          const d = Math.hypot(this.figure.group.position.x - this.camPos.x, this.figure.group.position.z - this.camPos.z);
          if (d < 4.5 && this.inView(this.figure.group.position, 0.35) && (!f.hasLOS || f.hasLOS(this.camPos, this.figure.group.position))) {
            this.reveal();
          } else {
            this.clearFigure();
          }
        }
      }
    }

    if (this.lateStep > 0) {
      this.lateStep -= dt;
      if (this.lateStep <= 0 && !f.moving) {
        const distBack = Math.max(1.1, 2.9 - this.lateStepCount * 0.65);
        this.audio.playOneShot(f.outdoors ? 'sfx_step_gravel' : 'sfx_step_thud', {
          volume: 0.46 + this.lateStepCount * 0.08,
          rate: 0.7 + Math.random() * 0.08,
          lowpassHz: 1100,
          position: this.offset(-distBack, 0.35),
        });
        this.lateStepCount++;
        this.breathing = 0.42;
        if (this.lateStepCount < 2) {
          this.lateStep = 0.55;
        }
      } else if (this.lateStep <= 0) {
        this.lateStep = 0.16;
      }
    }

    this.breathing = Math.max(0, this.breathing - dt * 0.12);
    this.dread = Math.max(0, this.dread - dt * 0.085);

    if (f.hush) {
      this.gap = Math.max(this.gap, 6);
      return;
    }
    // Steady tension build so atmospheric beats carry the dread and high-tier scares stay rare
    this.tension = Math.min(1, this.tension + dt * (f.moving ? 0.014 : 0.009));
    this.gap -= dt;
    if (this.gap > 0 || this.voice.busy || this.order) return;

    const open = RULES.filter(
      (r) =>
        this.tension >= r.at &&
        this.clock - (this.last.get(r.beat) ?? -999) > r.every &&
        (r.beat !== 'behind' || (this.levelAge >= 110 && this.behindCountThisLevel < 1 && this.totalBehindSession < 2)) &&
        (r.beat !== 'order' || (this.levelAge >= 55 && this.orderCountThisLevel < 1 && this.totalOrderSession < 2)) &&
        ((r.beat !== 'silence' && r.beat !== 'vacuum') || (this.levelAge >= 45 && this.silenceCountThisLevel < 1)) &&
        r.when(f)
    );
    if (open.length === 0) {
      this.gap = 2.5;
      return;
    }
    open.sort((a, b) => this.weight(b) - this.weight(a));
    const pick = open[Math.random() < 0.55 ? 0 : Math.floor(Math.random() * open.length)];
    if (this.play(pick.beat, f)) {
      this.last.set(pick.beat, this.clock);
      this.tension = Math.max(0, this.tension - pick.cost);
      // True relief valley after peak beats vs shorter build gaps
      this.gap = pick.cost >= 0.3 ? 22 + Math.random() * 16 : 12 + Math.random() * 14;
    } else {
      this.gap = 1.8;
    }
  }

  private weight(r: BeatRule): number {
    const waitFactor = Math.min(2.0, (this.clock - (this.last.get(r.beat) ?? -120)) / r.every);
    // Keep signature scares (mimic 'order', 'behind', 'silence', 'vacuum') low-priority & seldom!
    if (r.beat === 'behind' || r.beat === 'order') return waitFactor * 0.45 + 0.35;
    if (r.beat === 'silence' || r.beat === 'vacuum') return waitFactor * 0.65 + 0.45;
    return waitFactor + r.at * 1.15 + r.cost * 0.55;
  }

  private offset(ahead: number, side: number): THREE.Vector3 {
    const len = Math.hypot(this.camDir.x, this.camDir.z) || 1;
    const dx = this.camDir.x / len;
    const dz = this.camDir.z / len;
    return new THREE.Vector3(this.camPos.x + dx * ahead - dz * side, this.camPos.y - 0.3, this.camPos.z + dz * ahead + dx * side);
  }

  private inView(p: THREE.Vector3, margin = 0.62): boolean {
    this.ray.set(p.x - this.camPos.x, p.y + 1.35 - this.camPos.y, p.z - this.camPos.z).normalize();
    return this.ray.dot(this.camDir) > margin;
  }

  private play(beat: Beat, f: DirectorFrame): boolean {
    const side = Math.random() < 0.5 ? -1 : 1;
    switch (beat) {
      case 'rustle': {
        const a = this.offset(-3, side * 12);
        const b = this.offset(14, side * 5);
        this.mover = { x: a.x, z: a.z, tx: b.x, tz: b.z, t: 0 };
        this.horror.rustle(a, 0.9);
        this.dread = Math.max(this.dread, 0.3);
        return true;
      }
      case 'far_figure': {
        // Stay inside outdoor fog visibility range (16-24m) so the player actually spots the silhouette!
        for (const [ahead, s] of [[18, 8], [22, -9], [16, 11], [24, -12]]) {
          const p = this.offset(ahead, s * side);
          const y = f.ground(p.x, p.z);
          if (y === null) continue;
          p.y = y;
          this.figure.group.position.copy(p);
          this.figure.face(this.camPos, 0.22);
          f.scene.add(this.figure.group);
          this.figureMode = 'far';
          this.figureAge = 0;
          this.figureSeen = 0;
          return true;
        }
        return false;
      }
      case 'peripheral_peek': {
        // Uncanny silhouette watching from the edge of peripheral vision — snaps away the instant you look!
        for (const [ahead, s] of [[6.8, 4.4], [8.2, -5.0], [5.6, 3.6]]) {
          const p = this.offset(ahead, s * side);
          const y = f.ground(p.x, p.z);
          if (y === null) continue;
          p.y = y;
          if (f.hasLOS && !f.hasLOS(this.camPos, p)) continue;
          this.figure.group.position.copy(p);
          this.figure.face(this.camPos, side * 0.36);
          f.scene.add(this.figure.group);
          this.figureMode = 'peek';
          this.figureAge = 0;
          this.dread = Math.max(this.dread, 0.38);
          return true;
        }
        return false;
      }
      case 'late_step':
        this.lateStep = 0.32;
        this.lateStepCount = 0;
        return true;
      case 'breath':
        this.horror.breath(side * 0.88, 1.05);
        this.schedule(1650, () => this.horror.breath(side * 0.88, 0.78, true));
        this.breathing = 0.92;
        this.dread = Math.max(this.dread, 0.52);
        return true;
      case 'knock':
        this.horror.occludedKnock(this.offset(-5.0, side * 2.5), 3, Math.random() < 0.4);
        this.dread = Math.max(this.dread, 0.36);
        return true;
      case 'radio_hijack': {
        this.horror.hymn({ pos: this.offset(-7, side * 4.5), power: 0.42, slow: 1.38, detune: -34 });
        this.fx.glitch(0.24);
        this.dread = Math.max(this.dread, 0.42);
        return true;
      }
      case 'hum':
        this.horror.childHum(this.offset(-9, side * 5.5), 1);
        this.dread = Math.max(this.dread, 0.36);
        return true;
      case 'whisper':
        void this.horror.reversed('sfx_whisper', { volume: 0.56, rate: 0.76, pos: this.offset(-1.4, side * 0.9) });
        return true;
      case 'silence': {
        if (Math.random() > 0.42) {
          this.last.set('silence', this.clock - 240);
          return false;
        }
        if (f.online) {
          this.last.set('silence', this.clock - 260);
          this.fx.onRequestHaunt?.('silence');
          return false;
        }
        this.silenceCountThisLevel++;
        this.horror.holdBreath(5.5);
        this.dread = Math.max(this.dread, 0.48);
        return true;
      }
      case 'vacuum': {
        if (Math.random() > 0.42) {
          this.last.set('vacuum', this.clock - 260);
          return false;
        }
        if (f.online) {
          this.last.set('vacuum', this.clock - 280);
          this.fx.onRequestHaunt?.('silence');
          return false;
        }
        this.silenceCountThisLevel++;
        this.horror.vacuumDrop(0.85);
        this.dread = Math.max(this.dread, 0.58);
        return true;
      }
      case 'ghost_hint': {
        const pool =
          this.root === 'green'
            ? ['ghost_unclip', 'ghost_name']
            : this.root === 'violet'
              ? ['ghost_count', 'ghost_name']
              : ['ghost_key', 'ghost_count'];
        const pick = pool.find((id) => !this.ghostHintsSpoken.has(id));
        if (!pick) return false;
        this.ghostHintsSpoken.add(pick);
        this.horror.holdBreath(3.5);
        this.voice.line(pick);
        this.dread = Math.max(this.dread, 0.46);
        return true;
      }
      case 'lantern':
        this.fx.setLantern(false);
        this.audio.playOneShot('sfx_switch', { volume: 0.34, rate: 0.78 });
        this.lampTimer = 1.35 + Math.random() * 1.1;
        this.dread = Math.max(this.dread, 0.56);
        if (!f.online && this.levelAge >= 140 && this.behindCountThisLevel < 1 && this.totalBehindSession < 2 && this.tension > 0.90 && Math.random() < 0.16) {
          this.placeAhead(f, 3.2, 'behind');
        }
        return true;
      case 'behind': {
        // Seldom trigger gate so the sudden-silence + watcher jumpscare stays genuinely unsettling
        if (Math.random() > 0.34) {
          this.last.set('behind', this.clock - 360);
          return false;
        }
        // In multiplayer, ask the host to grant the scare to strictly ONE player at a time
        if (f.online) {
          this.last.set('behind', this.clock - 380);
          this.fx.onRequestHaunt?.('behind');
          return false;
        }
        return this.executeBehind(f, side);
      }
      case 'order': {
        // Gate so the mimic voice ("Look behind you" / not said by Control) stays chilling yet encounterable
        if (Math.random() > 0.55) {
          this.last.set('order', this.clock - 340);
          return false;
        }
        // In multiplayer, ask the host to grant the mimic voice order to strictly ONE player at a time!
        if (f.online) {
          this.last.set('order', this.clock - 340);
          this.fx.onRequestHaunt?.('order');
          return false;
        }
        return this.executeOrder(f);
      }
    }
  }

  /** Triggered exclusively on the single host-selected target player in multiplayer. */
  public triggerHauntFromHost(kind: DirectorHauntKind, f: DirectorFrame): boolean {
    if (f.hush || this.voice.busy) return false;
    f.camera.getWorldPosition(this.camPos);
    f.camera.getWorldDirection(this.camDir);
    if (kind === 'order') {
      if (this.order || this.orderCountThisLevel >= 1 || this.totalOrderSession >= 2) return false;
      if (!this.executeOrder(f)) return false;
      this.last.set('order', this.clock);
      this.tension = Math.max(0, this.tension - 0.68);
      this.gap = Math.max(this.gap, 28 + Math.random() * 14);
      return true;
    }
    if (kind === 'silence') {
      if (this.silenceCountThisLevel >= 1) return false;
      this.silenceCountThisLevel++;
      if (Math.random() < 0.5) {
        this.horror.holdBreath(5.5);
        this.last.set('silence', this.clock);
      } else {
        this.horror.vacuumDrop(0.85);
        this.last.set('vacuum', this.clock);
      }
      this.dread = Math.max(this.dread, 0.52);
      this.tension = Math.max(0, this.tension - 0.30);
      this.gap = Math.max(this.gap, 24 + Math.random() * 12);
      return true;
    }
    if (this.figureMode !== 'none' || this.behindCountThisLevel >= 1 || this.totalBehindSession >= 2) return false;
    const side = Math.random() < 0.5 ? -1 : 1;
    if (!this.executeBehind(f, side)) return false;
    this.last.set('behind', this.clock);
    this.tension = Math.max(0, this.tension - 0.86);
    this.gap = Math.max(this.gap, 30 + Math.random() * 14);
    return true;
  }

  private executeOrder(f: DirectorFrame): boolean {
    const id = this.orders[(this.obeyed + this.refused) % this.orders.length];
    if ((id === 'ghost_lantern' && !f.lanternOn) || ((id === 'ghost_stop' || id === 'ghost_slow') && !f.moving)) {
      this.orders.push(this.orders.shift()!);
      return false;
    }
    this.orderCountThisLevel++;
    this.totalOrderSession++;
    this.voice.line(id);
    this.order = { id, age: 0, yaw: Math.atan2(this.camDir.x, this.camDir.z), lantern: f.lanternOn };
    this.dread = Math.max(this.dread, 0.36);
    return true;
  }

  private executeBehind(f: DirectorFrame, side: number): boolean {
    // Anchor the figure physically behind you — NO orbiting away when you turn to look!
    const p = this.offset(-2.5, side * 0.35);
    const y = f.ground(p.x, p.z);
    if (y === null) return false;
    p.y = y;
    if (f.hasLOS && !f.hasLOS(this.camPos, p)) return false;
    this.figure.group.position.copy(p);
    this.figure.face(this.camPos, 0.28);
    f.scene.add(this.figure.group);
    this.figureMode = 'behind';
    this.figureAge = 0;
    this.behindCountThisLevel++;
    this.totalBehindSession++;
    this.horror.holdBreath(5.8);
    this.schedule(1100, () => {
      if (this.figureMode === 'behind') this.horror.breath(side * 0.4, 0.9);
    });
    return true;
  }

  private placeAhead(f: DirectorFrame, dist: number, mode: 'behind' | 'caught'): boolean {
    const p = this.offset(dist, 0);
    const y = f.ground(p.x, p.z);
    if (y === null) return false;
    p.y = y;
    if (f.hasLOS && !f.hasLOS(this.camPos, p)) return false;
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
    const clearLOS = !f.hasLOS || f.hasLOS(this.camPos, g.position);

    if (this.figureMode === 'far') {
      this.figure.face(this.camPos, 0.2);
      if (this.inView(g.position, 0.78) && clearLOS) this.figureSeen += dt;
      const noticed = this.figureSeen > 0.35;
      if ((noticed && this.figureSeen > 1.35) || d < 10 || this.figureAge > 20) {
        if (noticed) {
          this.fx.blackout(0.08);
          this.fx.glitch(0.28);
          this.dread = Math.max(this.dread, 0.42);
        }
        this.clearFigure();
      }
    } else if (this.figureMode === 'peek') {
      this.figure.face(this.camPos, 0.35);
      // The instant your crosshair swings near it with clear LOS, it snaps away silently — pure paranoia!
      if ((this.inView(g.position, 0.90) && clearLOS) || d < 2.6 || this.figureAge > 6.5) {
        if (this.inView(g.position, 0.90) && clearLOS) {
          this.fx.glitch(0.22);
          this.audio.playOneShot('sfx_static_burst', { volume: 0.24, lowpassHz: 1800, maxDuration: 0.14 });
        }
        this.clearFigure();
      }
    } else if (this.figureMode === 'behind') {
      this.figure.face(this.camPos, 0.3);
      if (this.inView(g.position, 0.56) && clearLOS && this.lampTimer <= 0) {
        this.reveal();
      } else if (d > 14 || this.figureAge > 14) {
        this.clearFigure();
      }
    } else if (this.figureMode === 'silent_stare') {
      // Motionless silent dread: watches you in dead silence until you look away, then is simply gone
      this.figure.face(this.camPos, 0.22);
      if (!this.inView(g.position, 0.24)) {
        this.silentAwayAge += dt;
        if (this.silentAwayAge >= 0.22) {
          this.clearFigure();
        }
      } else {
        this.silentAwayAge = 0;
        if (d < 1.15 || this.figureAge > 16) {
          this.clearFigure();
        }
      }
    } else if (this.figureAge > 0.82) {
      this.fx.blackout(0.14);
      this.clearFigure();
    }
  }

  private reveal(): void {
    // Break the repetitive jumpscare macro: ~45% of reveals use dead silence + zero stinger + zero shake
    if (Math.random() < 0.45) {
      this.figure.face(this.camPos, 0.22);
      this.figureMode = 'silent_stare';
      this.figureAge = 0;
      this.silentAwayAge = 0;
      this.horror.holdBreath(4.2);
      this.dread = Math.max(this.dread, 0.72);
      return;
    }
    this.figure.face(this.camPos, 0.42);
    this.figureMode = 'caught';
    this.figureAge = 0;
    this.horror.stinger(0.95, 1.7);
    this.horror.earRing(0.45, 2.2);
    this.fx.glitch(0.78);
    this.fx.shake(0.032);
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

  /** Did they obey the mimic voice that spoke without a carrier tone? */
  private updateOrder(dt: number, f: DirectorFrame): void {
    const o = this.order;
    if (!o) return;
    if (f.hush) {
      this.order = null;
      return;
    }
    o.age += dt;
    if (o.age < 1.5) return;
    let did = false;
    if (o.id === 'ghost_lantern') did = o.lantern && !f.lanternOn && this.lampTimer <= 0;
    else if (o.id === 'ghost_stop' || o.id === 'ghost_slow') did = o.age > 2.3 && !f.moving;
    else {
      const yaw = Math.atan2(this.camDir.x, this.camDir.z);
      did = Math.cos(yaw - o.yaw) < -0.35;
    }
    if (did) {
      this.order = null;
      this.obeyed++;
      // Real consequence: plunges you into darkness briefly while the mimic presses in close
      this.fx.setLantern(false);
      this.lampTimer = 2.1;
      if (this.placeAhead(f, 1.8, 'caught')) {
        this.figureAge = -0.4;
        this.horror.stinger(1.05, 1.9);
      }
      this.horror.breath(0, 1.2);
      this.horror.earRing(0.55, 2.6);
      this.fx.glitch(0.95);
      this.fx.shake(0.045);
      this.dread = 1;
      this.schedule(2700, () => this.voice.line(this.obeyed === 1 ? 'ghost_caught' : 'ghost_first'));
    } else if (o.age > 6.8) {
      this.order = null;
      this.refused++;
      // Refusing triggers an angry distorted static snarl as the mimic breaks disguise
      this.audio.playOneShot('sfx_static_burst', { volume: 0.34, lowpassHz: 1600, maxDuration: 0.25 });
      this.fx.glitch(0.28);
      if (this.refused === 1) this.schedule(900, () => this.voice.line('ghost_learned'));
    }
  }
}
