import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { HorrorAudio } from '../engine/horrorAudio';
import { RadioVoiceEngine } from '../engine/radioVoice';
import type { BlueTestWorld } from './blueTestWorld';
import type { VioletTestWorld } from './violetTestWorld';
import { SoloWatcher } from './watchers';

export interface SetPieceKit {
  audio: AudioEngine;
  horror: HorrorAudio;
  voice: RadioVoiceEngine;
  glitch: (n: number) => void;
  shake: (n: number) => void;
  /** The whole picture goes for this long. */
  dark: (sec: number) => void;
  lantern: (on: boolean) => void;
}

/**
 * The bunker hall in Blue. Three doors that do not open, and the walk back to the cable afterwards.
 * The doors answer a few seconds late, when you have already moved on.
 */
export class BlueHall {
  public busy = false;
  private answers: Array<{ t: number; door: string }> = [];
  private answered = new Set<string>();
  private figure = new SoloWatcher('man', 0.3);
  private act: 'idle' | 'lamp' | 'gone' | 'walk' | 'ahead' | 'empty' | 'near' | 'done' = 'idle';
  private t = 0;
  private stepIn = 0;
  private stride = 0;
  private timers: number[] = [];

  constructor(private kit: SetPieceKit) {}

  private later(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => {
      const idx = this.timers.indexOf(id);
      if (idx >= 0) this.timers.splice(idx, 1);
      fn();
    }, ms);
    this.timers.push(id);
  }

  public reset(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.length = 0;
    this.answers = [];
    this.answered.clear();
    this.figure.group.removeFromParent();
    this.figure.material.uniforms.uExposure.value = 0.3;
    this.figure.material.uniforms.uKey.value.set(-0.35, 0.62, 0.7);
    this.act = 'idle';
    this.busy = false;
  }

  public tried(door: string): void {
    if (this.answered.has(door)) return;
    this.answered.add(door);
    this.answers.push({ t: door === 'L2' ? 1.1 : 3.4, door });
  }

  private to(act: BlueHall['act']): void {
    this.act = act;
    this.t = 0;
  }

  public update(dt: number, elapsed: number, w: BlueTestWorld, pos: THREE.Vector3, cam: THREE.Camera, moving: boolean, finished: boolean): void {
    const k = this.kit;
    const below = pos.y < -40;
    for (const a of this.answers) {
      a.t -= dt;
      if (a.t > 0 || !below) continue;
      if (a.door === 'R1') {
        const at = new THREE.Vector3(1.6, pos.y + 1.1, -142);
        for (let i = 0; i < 5; i++) {
          this.later(i * 170 + (i > 2 ? 420 : 0), () =>
            k.audio.playOneShot('sfx_clasp', { volume: 0.75, rate: 0.7 + (i % 2) * 0.14, maxDuration: 0.3, position: at })
          );
        }
        k.shake(0.006);
        this.later(1500, () => k.voice.line('blue_r1_handle'));
      } else if (a.door === 'L2') {
        k.horror.breath(-0.6, 1);
        this.later(1900, () => k.horror.breath(-0.6, 0.9, true));
        this.later(900, () => k.voice.line('blue_l2_air'));
      } else {
        k.horror.childHum(new THREE.Vector3(2.4, pos.y + 0.9, -162), 1.5);
      }
    }
    this.answers = this.answers.filter((a) => a.t > 0);

    if (!below || !finished || this.act === 'done') {
      if (this.act !== 'idle' && this.act !== 'done' && !below) {
        this.figure.group.removeFromParent();
        this.to('done');
      }
      this.busy = false;
      return;
    }
    this.t += dt;
    this.busy = this.act !== 'idle';
    this.figure.update(elapsed);
    const floor = pos.y;

    switch (this.act) {
      case 'idle':
        // One of the dead lamps, ahead, with somebody under it who has their back to you
        // (Do NOT gate on !k.voice.busy — blue_all_doors_done plays right as the player walks out!)
        if (this.t > 1.8 && pos.z < -133) {
          const z = pos.z < -150 ? -141.5 : -136;
          w.relight(z, 1);
          this.figure.group.position.set(0.15, floor, z - 0.3);
          this.figure.group.rotation.y = 0;
          w.scene.add(this.figure.group);
          k.audio.playOneShot('sfx_switch', { volume: 0.9, rate: 0.6, position: new THREE.Vector3(0, floor + 2.8, z) });
          k.horror.holdBreath(5);
          if (!k.voice.busy) k.voice.line('blue_lamp');
          this.to('lamp');
        }
        break;
      case 'lamp': {
        const z = this.figure.group.position.z + 0.3;
        const d = Math.abs(z - pos.z);
        const stutter = this.t < 0.5 ? (Math.sin(this.t * 60) > 0 ? 1 : 0.1) : Math.sin(elapsed * 31) * Math.sin(elapsed * 7) > 0.6 ? 0.3 : 1;
        w.relight(z, stutter);
        if (d < 4.6 || this.t > 16) {
          w.relight(z, 0);
          k.audio.playOneShot('sfx_switch', { volume: 0.8, rate: 0.5 });
          k.horror.holdBreath(3);
          this.figure.group.removeFromParent();
          this.to('gone');
        }
        break;
      }
      case 'gone': {
        const z = this.figure.group.position.z + 0.3;
        if (this.t > 1.5) {
          // Same lamp. Nobody under it.
          w.relight(z, this.t < 2.9 ? 1 : 0);
          if (this.t - dt <= 1.5) k.audio.playOneShot('sfx_switch', { volume: 0.7, rate: 0.7 });
        }
        if (this.t > 3.1) {
          k.horror.breath(0.2, 1);
          k.voice.line('blue_two_steps');
          this.to('walk');
        }
        break;
      }
      case 'walk':
        // Somebody in step with you, not quite. Behind, as far as you can tell.
        this.footfall(dt, pos, moving, cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(-2.6));
        if (pos.z > -131) {
          // It was never behind you.
          this.cut(0.75);
          this.figure.material.uniforms.uExposure.value = 0.3;
          this.figure.group.position.set(0.1, floor, pos.z + 6.4);
          this.figure.group.rotation.set(0, 0, 0);
          w.scene.add(this.figure.group);
          this.to('ahead');
        }
        break;
      case 'ahead': {
        const g = this.figure.group;
        if (this.t < 0.75) break;
        if (this.t - dt < 0.75) k.horror.holdBreath(7);
        // Keeps its distance. Stops when you stop. Never turns round.
        const z = THREE.MathUtils.damp(g.position.z, Math.max(g.position.z, pos.z + 5.6), 5, dt);
        if (moving) this.stride += dt * 5.4;
        g.position.set(0.1 + Math.sin(this.stride) * 0.05, floor + Math.abs(Math.sin(this.stride)) * 0.035, z);
        g.rotation.z = Math.sin(this.stride) * 0.022;
        this.footfall(dt, pos, moving, new THREE.Vector3(0, 0, 5.6));
        if (pos.z > -122.5) {
          this.cut(0.7);
          g.removeFromParent();
          this.to('empty');
        }
        break;
      }
      case 'empty':
        if (this.t > 0.7) this.footfall(dt, pos, moving, new THREE.Vector3(0, 0, 3));
        if (pos.z > -117) {
          this.cut(0.95);
          k.horror.holdBreath(3);
          this.to('near');
        }
        break;
      case 'near': {
        const at = 0.95;
        if (this.t > at && this.t - dt <= at) {
          const g = this.figure.group;
          const dir = cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
          g.position.copy(pos).addScaledVector(dir, 1.15);
          g.position.x = THREE.MathUtils.clamp(g.position.x, -0.7, 0.7);
          g.position.y = floor - 0.16;
          g.rotation.set(0, 0, 0);
          this.figure.material.uniforms.uExposure.value = 0.34;
          (this.figure.material.uniforms.uKey.value as THREE.Vector3).copy(dir).multiplyScalar(-0.35).add(new THREE.Vector3(0.75, 0.6, 0));
          this.figure.face(cam.position, 0.42);
          w.scene.add(g);
          k.horror.stinger(1, 1.8);
          k.glitch(0.35);
          k.shake(0.035);
        }
        if (this.t > at + 0.75) {
          k.dark(0.4);
          this.finish(w);
        }
        break;
      }
    }
  }

  /** The lamp in your hand goes out, and comes back by itself. */
  private cut(sec: number): void {
    const k = this.kit;
    k.dark(sec);
    k.lantern(true);
    k.audio.playOneShot('sfx_switch', { volume: 0.7, rate: 0.6 });
    window.setTimeout(() => k.audio.playOneShot('sfx_switch', { volume: 0.6, rate: 0.85 }), sec * 1000 - 60);
  }

  private footfall(dt: number, pos: THREE.Vector3, moving: boolean, from: THREE.Vector3): void {
    this.stepIn -= dt;
    if (this.stepIn <= 0 && (moving || this.stepIn > -0.45)) {
      this.kit.audio.playOneShot('sfx_step_thud', { volume: 0.55, rate: 0.62, lowpassHz: 1100, position: pos.clone().add(from) });
      this.stepIn = moving ? 0.58 : 9;
    } else if (moving && this.stepIn > 1) this.stepIn = 0.3;
  }

  private finish(w: BlueTestWorld): void {
    w.relight(-136, 0);
    w.relight(-141.5, 0);
    this.figure.group.removeFromParent();
    this.kit.glitch(0.3);
    this.to('done');
  }
}

function footTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 48;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20,13,9,0.92)';
  const blob = (x: number, y: number, rx: number, ry: number): void => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, 7);
    g.fill();
  };
  blob(12, 39, 6, 7);
  blob(14, 28, 4, 9);
  blob(11, 17, 7.5, 7);
  [[5, 7, 2.6], [9.5, 4.6, 2], [13.5, 5, 1.8], [17, 7, 1.6], [19.6, 10, 1.4]].forEach(([x, y, r]) => blob(x, y, r, r * 1.2));
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const PRINTS = 96;

/** Wet bare footprints that were already there, and then keep being made, a pace behind you. Nobody is making them. */
export class WetFeet {
  private mesh: THREE.InstancedMesh;
  private n = 0;
  private last = new THREE.Vector3();
  private gap = 0;
  private left = false;
  private said = false;
  private on = false;
  private trail: THREE.Vector3[] = [];

  constructor(private kit: SetPieceKit) {
    const mat = new THREE.MeshBasicMaterial({ map: footTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    const geo = new THREE.PlaneGeometry(0.19, 0.39);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, mat, PRINTS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  public reset(): void {
    this.mesh.removeFromParent();
    this.mesh.count = 0;
    this.n = 0;
    this.on = false;
    this.said = false;
    this.trail = [];
  }

  private stamp(x: number, y: number, z: number, yaw: number): void {
    this.left = !this.left;
    const s = this.left ? -0.11 : 0.11;
    const m = new THREE.Matrix4().makeRotationY(yaw + (this.left ? 0.1 : -0.1));
    m.scale(new THREE.Vector3(this.left ? -1 : 1, 1, 1));
    m.setPosition(x + Math.cos(yaw) * s, y + 0.012, z - Math.sin(yaw) * s);
    this.mesh.setMatrixAt(this.n % PRINTS, m);
    this.n++;
    this.mesh.count = Math.min(PRINTS, this.n);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** `from` is where the trail begins. Call while the player is somewhere the feet can follow. */
  public update(scene: THREE.Scene, from: THREE.Vector3, pos: THREE.Vector3, cam: THREE.Camera): void {
    if (!this.on) {
      this.on = true;
      scene.add(this.mesh);
      // They have already walked up to you by the time you can look down
      const d = Math.hypot(pos.x - from.x, pos.z - from.z);
      const yaw = Math.atan2(-(pos.x - from.x), -(pos.z - from.z));
      for (let i = 0; i < Math.floor((d - 1.3) / 0.62); i++) {
        const t = (i * 0.62) / d;
        this.stamp(THREE.MathUtils.lerp(from.x, pos.x, t), pos.y, THREE.MathUtils.lerp(from.z, pos.z, t), yaw);
      }
      this.last.copy(pos);
    }
    const moved = Math.hypot(pos.x - this.last.x, pos.z - this.last.z);
    if (moved > 4) this.trail = [];
    if (moved > 0.12) {
      this.trail.push(pos.clone());
      this.gap += moved;
      this.last.copy(pos);
      if (this.gap > 0.62 && this.trail.length > 10) {
        this.gap = 0;
        const a = this.trail[this.trail.length - 10];
        const b = this.trail[this.trail.length - 8];
        this.stamp(a.x, pos.y, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z)));
        this.kit.audio.playOneShot('sfx_step_thud', { volume: 0.16, rate: 1.5, lowpassHz: 2600, maxDuration: 0.16, position: new THREE.Vector3(a.x, pos.y, a.z) });
        if (this.trail.length > 40) this.trail.splice(0, 20);
      }
    }
    if (!this.said && this.n > 14 && this.trail.length > 12 && !this.kit.voice.busy) {
      const a = this.trail[this.trail.length - 10];
      const look = cam.getWorldDirection(new THREE.Vector3());
      const back = new THREE.Vector3(a.x, pos.y, a.z).sub(cam.position).normalize().dot(look);
      if (back > 0.55 || this.n > 34) {
        this.said = true;
        this.kit.voice.line('violet_wet_feet');
        this.kit.horror.holdBreath(6);
      }
    }
  }
}

/** Seconds the ride down from 74 takes, with its stop. */
export const THIRTEEN_RIDE = 14.2;

/**
 * The ride down in Violet. There is no thirteenth floor, and the lift stops at it. The doors open on nothing,
 * with somebody standing in it, and shut again. Then there is one more of you than there was.
 */
export class ThirteenthFloor {
  private figure = new SoloWatcher('woman', 0.4);
  private dark: THREE.Mesh;

  constructor(private kit: SetPieceKit) {
    this.dark = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.4, 2.2), new THREE.MeshBasicMaterial({ color: 0x010101, side: THREE.BackSide, fog: false }));
  }

  public reset(): void {
    this.figure.group.removeFromParent();
    this.dark.removeFromParent();
  }

  /** Returns the number to show. `t` is seconds since the lift began to move. */
  public update(t: number, dt: number, elapsed: number, w: VioletTestWorld, cam: THREE.Camera): number {
    const k = this.kit;
    const past = (a: number): boolean => t - dt < a && t >= a;
    const cab = w.getElevatorCabInfo(74);
    const out = Math.sign(cab.doorZ - cab.centerZ);
    const g = this.figure.group;
    this.figure.update(elapsed);

    if (past(3.2)) {
      k.dark(0.22);
      k.shake(0.03);
      k.audio.playOneShot('sfx_slam', { volume: 0.7, rate: 0.6, lowpassHz: 900, maxDuration: 0.6 });
      k.audio.playElevatorCue('missing_floor_drag');
      k.voice.clear();
      this.dark.position.set(cab.centerX, cab.floorY + 1.73, cab.doorZ + out * 1.24);
      g.position.set(cab.centerX + 0.06, cab.floorY, cab.doorZ + out * 1.05);
      this.figure.material.uniforms.uExposure.value = 0.2;
      (this.figure.material.uniforms.uKey.value as THREE.Vector3).set(0.8, 0.55, -out * 0.5);
      this.figure.face(cam.position, 0);
      w.scene.add(this.dark, g);
    }
    if (past(3.9)) k.voice.line('violet_thirteen', true);
    if (past(5.4)) {
      k.audio.playElevatorCue('ding');
      w.setElevatorDoorsTarget(74, 0.55);
      k.horror.holdBreath(5);
    }
    if (t > 5.4 && t < 9) this.figure.face(cam.position, THREE.MathUtils.smoothstep(t, 6.8, 8.2) * 0.5);
    if (past(8.1)) {
      w.setElevatorDoorsTarget(74, 0);
      k.audio.playOneShot('sfx_clasp', { volume: 0.6, rate: 0.7 });
    }
    if (past(9.4)) {
      k.audio.playElevatorCue('missing_floor_drag');
      k.shake(0.014);
      k.voice.line('violet_thirteen_2', true);
    }
    if (past(10.4)) {
      // In with the rest of you, at the back, facing the doors like everyone else
      k.dark(0.5);
      this.dark.removeFromParent();
      g.position.set(cab.centerX, cab.floorY, cab.centerZ - out * 0.93);
      g.rotation.set(0, out > 0 ? 0 : Math.PI, 0);
      this.figure.rig?.head.rotation.set(0, 0, 0);
      this.figure.material.uniforms.uExposure.value = 0.26;
    }
    if (t > 12.6) this.figure.face(cam.position, 0.3);
    if (past(13.5)) {
      k.dark(0.8);
      k.horror.breath(0.3, 1);
      this.reset();
    }
    if (t < 3.2) return Math.round(THREE.MathUtils.lerp(74, 13, THREE.MathUtils.smoothstep(t, 0, 3.2)));
    if (t < 9.4) return 13;
    return Math.round(THREE.MathUtils.lerp(12, 1, THREE.MathUtils.clamp((t - 9.4) / 4.6, 0, 1)));
  }
}
