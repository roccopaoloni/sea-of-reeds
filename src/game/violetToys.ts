import * as THREE from 'three';
import { BoxCollider, makeBoxFromCenter } from './collision';
import { Interactable } from './interactable';
import type { SoundId } from '../engine/audio';

/**
 * Things to play with on the way to the tower.
 *
 * Fourteen of them are on a merchants' stamp card. Three stamps is more film, seven opens Halvorsen's, ten is a pair of
 * comfortable shoes. None of it is needed to finish, all of it is each player's own, and the shop door is everybody's.
 * And there is a gnome.
 */
export interface ToyFx {
  tone(freq: number, o?: { pos?: THREE.Vector3; at?: number; dur?: number; vol?: number; type?: OscillatorType; to?: number }): void;
  shot(id: SoundId, o?: { volume?: number; rate?: number; lowpassHz?: number; maxDuration?: number; position?: THREE.Vector3; refDistance?: number; maxDistance?: number }): void;
  toast(text: string): void;
  note(text: string): void;
  shake(n: number): void;
  glitch(n: number): void;
  film(n: number): void;
  rounds(): void;
  /** Everybody's copy of the shop. */
  openStore(): void;
}

export interface ToyKit {
  root: THREE.Group;
  colliders: BoxCollider[];
  mats: Record<string, THREE.Material>;
  add: (item: Interactable) => void;
  fire: (id: string, pos?: THREE.Vector3) => void;
  fx: () => ToyFx | undefined;
  swings: THREE.Group[];
  ground: (x: number, z: number) => number;
}

type V3 = [number, number, number];
interface Pose {
  bodyLeanZ: number;
  bodyLeanX: number;
  hipShiftX: number;
  torsoPitch: number;
  torsoRoll: number;
  torsoYaw: number;
  legL: [V3, V3];
  legR: [V3, V3];
  armL: [V3, V3];
  armR: [V3, V3];
  head: V3;
}

/** Shop-window poses no shop would choose. */
export const POSES: Pose[] = [
  // Leaning back, one arm dead ahead, the other at the brim of a hat
  { bodyLeanZ: -0.08, bodyLeanX: -0.14, hipShiftX: -0.05, torsoPitch: -0.18, torsoRoll: -0.1, torsoYaw: -0.22, legL: [[-0.18, 0, -0.12], [0.22, 0, 0]], legR: [[0.14, 0, 0.14], [0.06, 0, 0]], armL: [[-2.05, 0.35, -0.45], [-1.35, 0, 0.35]], armR: [[-1.52, -0.18, 0.1], [-0.08, 0, 0]], head: [0.22, 0.25, -0.12] },
  // Back arched, arms flung wide
  { bodyLeanZ: 0, bodyLeanX: -0.34, hipShiftX: 0, torsoPitch: -0.42, torsoRoll: 0.04, torsoYaw: 0.06, legL: [[-0.24, 0, -0.16], [0.46, 0, 0]], legR: [[-0.24, 0, 0.16], [0.46, 0, 0]], armL: [[-2.25, 0, -0.95], [0.75, 0, 0.55]], armR: [[-2.25, 0, 0.95], [0.75, 0, -0.55]], head: [-0.42, 0, 0.18] },
  // Hip out, hand at the collar
  { bodyLeanZ: 0.14, bodyLeanX: -0.06, hipShiftX: 0.08, torsoPitch: -0.1, torsoRoll: -0.24, torsoYaw: 0.28, legL: [[0.06, 0, -0.06], [0.05, 0, 0]], legR: [[-0.22, 0, 0.22], [0.34, 0, 0]], armL: [[-0.92, 0.45, -0.68], [-1.75, 0, 0.65]], armR: [[0.12, 0, 0.72], [-0.25, 0, -1.25]], head: [0.1, -0.32, 0.22] },
  // Hand spread across the face
  { bodyLeanZ: -0.1, bodyLeanX: -0.08, hipShiftX: -0.06, torsoPitch: -0.12, torsoRoll: 0.18, torsoYaw: -0.24, legL: [[-0.16, 0, -0.14], [0.24, 0, 0]], legR: [[0.1, 0, 0.16], [0.08, 0, 0]], armL: [[-1.78, 0.55, -0.42], [-1.62, 0, 0.55]], armR: [[-1.35, -0.45, 0.92], [-0.35, 0, -0.25]], head: [0.08, 0.34, -0.18] },
  // An impossible sideways lean
  { bodyLeanZ: 0.32, bodyLeanX: 0.06, hipShiftX: 0.12, torsoPitch: 0.05, torsoRoll: -0.12, torsoYaw: 0.35, legL: [[-0.12, 0, -0.24], [0.22, 0, 0]], legR: [[0.08, 0, 0.06], [0.1, 0, 0]], armL: [[-1.65, 0.65, -0.78], [-1.15, 0, 0.85]], armR: [[-2.45, -0.2, 0.48], [-0.62, 0, -0.45]], head: [-0.08, -0.38, -0.28] },
  // Flexing. The one without a head carries it in its right hand
  { bodyLeanZ: -0.12, bodyLeanX: -0.15, hipShiftX: -0.05, torsoPitch: -0.22, torsoRoll: 0.15, torsoYaw: 0.16, legL: [[-0.22, 0, -0.2], [0.35, 0, 0]], legR: [[-0.1, 0, 0.22], [0.24, 0, 0]], armL: [[-0.45, 0, -1.25], [-1.75, 0, 0.35]], armR: [[-1.25, -0.25, 0.35], [-0.85, 0, 0.12]], head: [0, 0, 0] },
  // One finger at the ceiling
  { bodyLeanZ: 0.12, bodyLeanX: 0, hipShiftX: 0.12, torsoPitch: -0.05, torsoRoll: -0.2, torsoYaw: 0.2, legL: [[0, 0, -0.34], [0, 0, 0.1]], legR: [[-0.3, 0, 0.18], [0.5, 0, 0]], armL: [[0.1, 0, -0.75], [-0.3, 0, 1.4]], armR: [[-2.7, 0, 0.55], [-0.05, 0, 0]], head: [-0.2, -0.4, 0.1] },
  // Both arms to one side, face in the elbow
  { bodyLeanZ: -0.1, bodyLeanX: 0.05, hipShiftX: -0.08, torsoPitch: 0.16, torsoRoll: 0.16, torsoYaw: 0.1, legL: [[0, 0, -0.2], [0, 0, 0]], legR: [[-0.1, 0, 0.26], [0.2, 0, 0]], armL: [[-1.5, 0.9, -0.2], [-1.9, 0, 0.7]], armR: [[-1.7, 0, 1.5], [-0.05, 0, 0]], head: [0.5, 0.5, -0.25] },
];

export interface MannequinRig {
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Object3D | null;
  /** upper, lower, in the order legL legR armL armR */
  limbs: Array<[THREE.Object3D, THREE.Object3D]>;
}

export function strikePose(r: MannequinRig, i: number): void {
  const p = POSES[((i % POSES.length) + POSES.length) % POSES.length];
  r.pelvis.position.x = p.hipShiftX;
  r.pelvis.rotation.set(p.bodyLeanX, 0, p.bodyLeanZ);
  r.torso.rotation.set(p.torsoPitch, p.torsoYaw, p.torsoRoll);
  for (const [k, pair] of [p.legL, p.legR, p.armL, p.armR].entries()) {
    r.limbs[k][0].rotation.set(...pair[0]);
    r.limbs[k][1].rotation.set(...pair[1]);
  }
  r.head?.rotation.set(...p.head);
}

const STAMPS: Record<string, string> = {
  gnome: 'THE GNOME',
  hoop: 'NOTHING BUT NET',
  toast: 'BREAKFAST',
  duck: 'THE DUCK',
  playground: 'OVER THE TOP',
  icecream: 'VESPER DAIRY',
  coffee: 'THE DINER',
  register: 'NO SALE',
  popcorn: 'THE ORPHEUM',
  tv: 'VESPER TV & RADIO',
  washer: 'WASH-O-MAT',
  coin: 'THE FOUNTAIN',
  piano: 'THE GRAND MERIDIAN',
  glass: "HALVORSEN'S",
};
const TOTAL = Object.keys(STAMPS).length;
const STORE_AT = 7;

/** Where the gnome is, once you have met it. Always further along than you left it. */
const GNOME_SPOTS: Array<[number, number, number, number]> = [
  [13.6, 0.06, 257.2, -1.2],
  [9.6, 0.06, 242.0, -1.6],
  [9.6, 0.06, 231.5, -2.2],
  [-9.7, 0.06, 205.0, 1.2],
  [-17.3, 0.92, 162.25, 0.4],
  [15.4, 1.1, 163.1, -1.57],
  [-27.7, 0.86, 129.9, 1.3],
  [-24.1, 1.2, 96.6, 1.57],
];

const V = THREE.Vector3;
const HYMN = [659, 587, 523, 523, 440, 440, 392, 523, 659, 587, 659, 587, 523, 523, 440, 440, 392, 523, 494, 587, 523];
const JINGLE = [523, 659, 784, 659, 523, 587, 698, 587, 523, 659, 784, 1047, 988, 784, 880, 784];

interface Roller {
  mesh: THREE.Mesh;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: number;
  bounce: number;
  pitch: number;
  idle: number;
  home: THREE.Vector3;
}

export class VioletToys {
  public readonly stamps = new Set<string>();
  /** It has decided it likes you. */
  public gnomeLoyal = false;
  public storeOpen = false;
  /** Set by the shop, which owns the door. */
  public onStoreOpen: (() => void) | null = null;
  /** The mannequins in the window and the shop. */
  public models: Array<{ rig: MannequinRig; at: THREE.Vector3; pose: number; group: THREE.Group }> = [];
  public show = -1;

  private g: THREE.Group;
  private sets: Array<{ o: THREE.Object3D; x: number; z: number }> = [];
  private t = 0;
  private me = new V();
  private look = new V(0, 0, -1);
  private last = new V();
  private vel = new V();

  private wired = 0;
  private cups = 0;
  private shoes = false;

  private rollers: Roller[] = [];
  private hoop = new V();
  private toastT = -1;
  private slices: THREE.Mesh[] = [];
  private duck!: THREE.Group;
  private duckN = 0;
  private duckT = 9;
  private swingV = [0, 0];
  private swingA = [0, 0.07];
  private swingFree = [false, false];
  private spin = 0;
  private spinner: THREE.Group | null = null;
  private jingleT = -1;
  private jingleN = 0;
  private licks = 0;
  private cone!: THREE.Group;
  private scoop!: THREE.Mesh;
  private brewT = -1;
  private brewItem!: Interactable;
  private cup!: THREE.Group;
  private coffee!: THREE.Mesh;
  private stream!: THREE.Mesh;
  private drawer!: THREE.Group;
  private drawerT = 0;
  private popT = -1;
  private pops = 0;
  private corn!: THREE.Points;
  private cornV = new Float32Array(90 * 3);
  private pile!: THREE.Mesh;
  private washT = -1;
  private soap!: THREE.Mesh;
  private suds!: THREE.Points;
  private coin!: THREE.Mesh;
  private coinT = -1;
  private coins = 0;
  private keys: THREE.Mesh[] = [];
  private keyT = new Float32Array(21);
  private played = 0;
  private solo = -1;
  private gnome = new THREE.Group();
  private gnomeAt = 0;
  private gnomeMet = false;
  private gnomeHop = 9;
  private gnomeNext = false;
  private menace: Array<{ s: THREE.Sprite; t: number; x: number; y: number; z: number }> = [];
  private knock = 9;
  private showT = -1;
  private beat = -1;
  private you: THREE.Group | null = null;
  private queue: Array<{ at: number; run: () => void }> = [];

  constructor(private k: ToyKit) {
    this.g = new THREE.Group();
    k.root.add(this.g);
    this.buildHomeToys();
    this.buildStreetToys();
    this.buildPark();
    this.buildTruck();
    this.buildDiner();
    this.buildMidtown();
    this.buildDowntown();
    this.buildGnome();
    // Everything here moves, or might
    this.g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) o.frustumCulled = false;
    });
  }

  // ---- little helpers -----------------------------------------------------------------------------------------------

  private set(x: number, z: number, rot = 0): THREE.Group {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    s.rotation.y = rot;
    this.g.add(s);
    this.sets.push({ o: s, x, z });
    return s;
  }

  private mesh(to: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    to.add(m);
    return m;
  }

  private box(to: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
    return this.mesh(to, new THREE.BoxGeometry(sx, sy, sz), mat, x, y, z);
  }

  private flat(color: number, roughness = 0.7): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness });
  }

  private world(s: THREE.Object3D, x: number, y: number, z: number): THREE.Vector3 {
    s.updateMatrixWorld(true);
    return s.localToWorld(new V(x, y, z));
  }

  private use(id: string, label: string, pos: THREE.Vector3, size: V3, radius: number, run: (item: Interactable) => void, enabled?: () => boolean): Interactable {
    const item: Interactable = { id: `toy_${id}`, label, position: pos, size, radius, enabled, onInteract: () => run(item) };
    this.k.add(item);
    return item;
  }

  private later(sec: number, run: () => void): void {
    this.queue.push({ at: this.t + sec, run });
  }

  private get fx(): ToyFx | undefined {
    return this.k.fx();
  }

  private stamp(id: string): void {
    if (this.stamps.has(id)) return;
    this.stamps.add(id);
    const n = this.stamps.size;
    this.fx?.shot('sfx_dipswitch', { volume: 0.5, rate: 1.3 });
    this.fx?.toast(`STAMP ${n} OF ${TOTAL} · ${STAMPS[id]}`);
    if (n === 1) this.later(1.2, () => this.fx?.note("There is a card in your pocket. VESPER MERCHANTS. SEVEN STAMPS AND HALVORSEN'S WILL OPEN FOR YOU."));
    else if (n === 3) {
      this.later(2.6, () => {
        this.fx?.film(6);
        this.fx?.toast('THREE STAMPS · SIX MORE PICTURES');
      });
    } else if (n === STORE_AT) {
      this.later(2.6, () => {
        this.fx?.toast("SEVEN STAMPS · HALVORSEN'S IS OPEN");
        this.fx?.note("Somewhere downtown a shop door unlocks. You heard it from here.");
        this.fx?.openStore();
      });
    } else if (n === 10) {
      this.later(2.6, () => {
        this.shoes = true;
        this.fx?.toast('TEN STAMPS · COMFORTABLE SHOES');
        this.fx?.note('Your shoes fit better than they did.');
      });
    } else if (n === TOTAL) {
      this.later(2.6, () => {
        this.fx?.toast('EVERY STAMP · THE CITY THANKS YOU');
        this.clap(5, 46);
      });
    }
  }

  /** From nobody, a long way off. */
  private clap(sec: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const at = this.me.clone().add(new V(Math.cos(a) * 14, 3, Math.sin(a) * 14));
      this.later((i / n) * sec + Math.random() * 0.2, () => this.fx?.shot('sfx_clasp', { volume: 0.3, rate: 0.8 + Math.random() * 0.5, lowpassHz: 1800, maxDuration: 0.12, position: at, refDistance: 6 }));
    }
  }

  /** How fast you walk, all told. */
  public get speed(): number {
    return (this.shoes ? 1.08 : 1) * (this.wired > 0 ? 1.2 : 1);
  }

  // ---- the house ----------------------------------------------------------------------------------------------------

  private buildHomeToys(): void {
    const s = this.set(19.6, 260.5, -Math.PI / 2);
    const crumb = this.flat(0x8a5a2b, 0.95);
    for (const z of [-3.955, -3.885]) {
      const b = this.box(s, crumb, -2.45, 1.2, z, 0.17, 0.17, 0.028);
      b.visible = false;
      this.slices.push(b);
    }
    this.use('toaster', 'E · TOASTER', this.world(s, -2.45, 1.12, -3.9), [0.5, 0.45, 0.5], 2.4, () => {
      if (this.toastT >= 0) return;
      this.toastT = 0;
      this.fx?.shot('sfx_dipswitch', { volume: 0.5, rate: 0.7 });
    });

    // In the kitchen sink
    const yellow = this.flat(0xe0b21c, 0.45);
    const beak = this.flat(0xc4501c, 0.6);
    this.duck = new THREE.Group();
    this.duck.position.set(1.125, 1.0, -3.95);
    s.add(this.duck);
    const body = this.mesh(this.duck, new THREE.SphereGeometry(0.085, 9, 7), yellow, 0, 0.07, 0);
    body.scale.set(0.9, 0.78, 1.25);
    this.mesh(this.duck, new THREE.SphereGeometry(0.055, 8, 6), yellow, 0, 0.17, 0.05);
    this.mesh(this.duck, new THREE.ConeGeometry(0.025, 0.05, 5), beak, 0, 0.165, 0.115).rotation.x = Math.PI / 2;
    const tail = this.mesh(this.duck, new THREE.ConeGeometry(0.035, 0.08, 5), yellow, 0, 0.11, -0.11);
    tail.rotation.x = -0.9;
    for (const x of [-0.03, 0.03]) this.box(this.duck, this.k.mats.trim, x, 0.185, 0.093, 0.012, 0.016, 0.01);
    const at = this.world(s, 1.125, 1.1, -3.95);
    this.use('duck', 'E · SQUEEZE', at, [0.5, 0.45, 0.6], 2.4, () => {
      this.duckN++;
      this.duckT = 0;
      const f = 780 + Math.random() * 260;
      this.fx?.tone(f, { pos: at, dur: 0.1, vol: 0.32, type: 'square', to: f * 1.7 });
      this.fx?.tone(f * 1.5, { pos: at, at: 0.12, dur: 0.12, vol: 0.24, type: 'square', to: f * 0.9 });
      this.stamp('duck');
      // The fifth time, something upstairs has one too
      if (this.duckN % 5 === 0) {
        const up = this.world(s, -1, 4.6, 1);
        this.later(1.3, () => {
          this.fx?.tone(f * 0.5, { pos: up, dur: 0.16, vol: 0.5, type: 'square', to: f * 0.8 });
          this.fx?.tone(f * 0.72, { pos: up, at: 0.19, dur: 0.2, vol: 0.4, type: 'square', to: f * 0.42 });
        });
      }
    });
  }

  private runToast(dt: number): void {
    if (this.toastT < 0) return;
    const was = this.toastT;
    this.toastT += dt;
    const POP = 2.6;
    if (was < POP && this.toastT >= POP) {
      const at = this.slices[0].getWorldPosition(new V());
      this.fx?.shot('sfx_clasp', { volume: 0.8, rate: 1.5, maxDuration: 0.2, position: at });
      this.fx?.tone(2093, { pos: at, dur: 0.7, vol: 0.2 });
      this.stamp('toast');
    }
    const u = this.toastT - POP;
    for (const [i, b] of this.slices.entries()) {
      b.visible = u >= 0 && this.toastT < 9;
      if (u < 0) continue;
      const fly = Math.min(u, 0.98);
      b.position.set(-2.45 + (i ? 0.5 : -0.35) * fly, Math.max(1.0, 1.2 + fly * 4.2 - fly * fly * 4.6), (i ? -3.885 : -3.955) + 0.22 * fly);
      b.rotation.set(fly * 9 * (i ? 1 : -0.7), 0, u > 0.98 ? 0 : fly * 5);
      if (u > 0.98) b.rotation.x = Math.PI / 2;
    }
    if (this.toastT > 9.2) this.toastT = -1;
  }

  // ---- the street ---------------------------------------------------------------------------------------------------

  private buildStreetToys(): void {
    // A hoop on somebody's kerb
    const pole = this.set(10.4, 251.6, 0);
    this.box(pole, this.k.mats.iron, 0.3, 1.6, 0, 0.12, 3.2, 0.12);
    this.box(pole, this.k.mats.iron, 0.1, 3.0, 0, 0.5, 0.08, 0.08);
    this.box(pole, this.k.mats.intWhite, -0.12, 3.15, 0, 0.06, 0.95, 1.35);
    this.box(pole, this.k.mats.awningRed, -0.16, 3.0, 0, 0.02, 0.42, 0.56);
    this.box(pole, this.k.mats.intWhite, -0.175, 3.0, 0, 0.02, 0.34, 0.48);
    const ring = this.mesh(pole, new THREE.TorusGeometry(0.31, 0.022, 5, 16), this.k.mats.trafficCone, -0.5, 2.78, 0);
    ring.rotation.x = Math.PI / 2;
    const net = this.mesh(pole, new THREE.CylinderGeometry(0.3, 0.2, 0.42, 9, 3, true), new THREE.MeshBasicMaterial({ color: 0xb9b3a4, wireframe: true }), -0.5, 2.56, 0);
    net.renderOrder = 1;
    this.hoop.set(9.9, 2.78, 251.6);
    this.k.colliders.push(makeBoxFromCenter(10.7, 1.6, 251.6, 0.2, 3.2, 0.2), makeBoxFromCenter(10.3, 3.15, 251.6, 0.1, 0.95, 1.35));

    const roll = (color: number, x: number, z: number, r: number, bounce: number, pitch: number, can = false): Roller => {
      const mat = this.flat(color, 0.6);
      const m = this.mesh(this.g, can ? new THREE.CylinderGeometry(r, r, r * 2.6, 9) : new THREE.IcosahedronGeometry(r, 1), mat, x, r, z);
      if (!can) {
        const seam = this.mesh(m, new THREE.TorusGeometry(r * 1.0, 0.012, 4, 18), this.k.mats.trim, 0, 0, 0);
        seam.rotation.y = 0.4;
        this.mesh(m, new THREE.TorusGeometry(r * 1.0, 0.012, 4, 18), this.k.mats.trim, 0, 0, 0).rotation.x = Math.PI / 2;
      }
      const o: Roller = { mesh: m, p: new V(x, r + 0.02, z), v: new V(), r, bounce, pitch, idle: 0, home: new V(x, r, z) };
      this.rollers.push(o);
      return o;
    };
    const ball = roll(0xb4511f, 7.3, 252.4, 0.2, 0.68, 1);
    roll(0x8c2320, 3.4, 238.5, 0.075, 0.35, 2.1, true);
    roll(0x4c6b5a, -3.0, 196.4, 0.075, 0.35, 2.4, true);
    const item: Interactable = {
      id: 'toy_ball',
      label: 'E · THROW',
      position: ball.p,
      size: [0.5, 0.5, 0.5],
      radius: 2.3,
      onInteract: () => {
        // Off the ground and away from the hip, in whatever direction you are looking
        ball.p.copy(this.me).addScaledVector(this.look, 0.5).setY(this.me.y + 1.3);
        ball.v.copy(this.look).multiplyScalar(7.6).add(new V(0, 2.6, 0));
        ball.idle = 0;
        this.fx?.shot('sfx_step_thud', { volume: 0.35, rate: 1.4, maxDuration: 0.2 });
      },
    };
    this.k.add(item);
  }

  private hitWorld(o: Roller, axis: 'x' | 'y' | 'z'): boolean {
    for (const c of this.k.colliders) {
      if (o.p.x > c.minX - o.r && o.p.x < c.maxX + o.r && o.p.z > c.minZ - o.r && o.p.z < c.maxZ + o.r && o.p.y > c.minY - o.r && o.p.y < c.maxY + o.r) {
        const lo = axis === 'x' ? c.minX : axis === 'y' ? c.minY : c.minZ;
        const hi = axis === 'x' ? c.maxX : axis === 'y' ? c.maxY : c.maxZ;
        o.p[axis] = o.p[axis] - lo < hi - o.p[axis] ? lo - o.r - 0.002 : hi + o.r + 0.002;
        return true;
      }
    }
    return false;
  }

  private runRollers(dt: number): void {
    const ball = this.rollers[0];
    for (const o of this.rollers) {
      const far = Math.hypot(o.p.x - this.me.x, o.p.z - this.me.z);
      o.mesh.visible = far < 60;
      if (far > 60) {
        o.v.set(0, 0, 0);
        continue;
      }
      // Walk into it
      if (far < 0.34 + o.r && Math.abs(o.p.y - this.me.y) < 0.8) {
        const sp = this.vel.length();
        if (sp > 0.6) {
          const n = new V(o.p.x - this.me.x, 0, o.p.z - this.me.z).normalize();
          o.v.set(this.vel.x * 1.5 + n.x * 1.6, 0.9 + sp * 0.34, this.vel.z * 1.5 + n.z * 1.6);
          o.p.x = this.me.x + n.x * (0.36 + o.r);
          o.p.z = this.me.z + n.z * (0.36 + o.r);
          o.idle = 0;
          this.fx?.shot(o === ball ? 'sfx_step_thud' : 'sfx_clasp', { volume: 0.5, rate: 0.9 * o.pitch, maxDuration: 0.25, position: o.p.clone() });
        }
      }
      const speed = o.v.length();
      const floor = this.k.ground(o.p.x, o.p.z) + o.r;
      const air = o.p.y > floor + 0.02;
      if (speed > 0.03 || air) {
        const steps = Math.max(1, Math.ceil((speed * dt) / 0.12));
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
          const py = o.p.y;
          if (o === ball && o.v.y < 1 && o.p.y > this.hoop.y - 0.05 && o.p.y < this.hoop.y + 0.9) {
            // A little help from whoever is watching
            const hx = this.hoop.x - o.p.x;
            const hz = this.hoop.z - o.p.z;
            if (Math.hypot(hx, hz) < 0.75) {
              o.v.x += (hx * 7 - o.v.x) * Math.min(1, h * 9);
              o.v.z += (hz * 7 - o.v.z) * Math.min(1, h * 9);
            }
          }
          o.v.y -= 9.8 * h;
          for (const a of ['x', 'z', 'y'] as const) {
            o.p[a] += o.v[a] * h;
            if (this.hitWorld(o, a)) {
              if (Math.abs(o.v[a]) > 1.2) this.bounce(o, Math.abs(o.v[a]));
              o.v[a] *= -o.bounce;
            }
          }
          if (o === ball && py > this.hoop.y && o.p.y <= this.hoop.y && Math.hypot(o.p.x - this.hoop.x, o.p.z - this.hoop.z) < 0.3) {
            o.v.x *= 0.15;
            o.v.z *= 0.15;
            this.fx?.shot('sfx_whisper', { volume: 0.25, rate: 2.2, maxDuration: 0.2, position: this.hoop });
            this.stamp('hoop');
            this.later(0.7, () => this.clap(2.2, 18));
          }
          const f = this.k.ground(o.p.x, o.p.z) + o.r;
          if (o.p.y < f) {
            o.p.y = f;
            if (o.v.y < -1.1) this.bounce(o, -o.v.y);
            o.v.y = o.v.y < -0.7 ? -o.v.y * o.bounce : 0;
          }
        }
        const drag = Math.exp(-(air ? 0.1 : o === ball ? 0.55 : 1.1) * dt);
        o.v.x *= drag;
        o.v.z *= drag;
        const roll = Math.hypot(o.v.x, o.v.z);
        if (roll > 0.02) o.mesh.rotateOnWorldAxis(new V(o.v.z / roll, 0, -o.v.x / roll), (roll * dt) / o.r);
      }
      o.mesh.position.copy(o.p);
      if (o !== ball) continue;
      // Leave it alone and it comes and finds you
      o.idle += dt;
      const seen = new V(o.p.x - this.me.x, 0, o.p.z - this.me.z).normalize().dot(this.look) > 0.4;
      if (o.idle > 7 && far > 11 && far < 55 && !seen) {
        o.idle = 0;
        const n = new V(this.me.x - o.p.x, 0, this.me.z - o.p.z).normalize();
        o.v.set(n.x * Math.min(9, far * 0.62), 0.6, n.z * Math.min(9, far * 0.62));
        this.bounce(o, 3);
      }
    }
  }

  private bounce(o: Roller, v: number): void {
    const ball = o === this.rollers[0];
    this.fx?.shot(ball ? 'sfx_step_thud' : 'sfx_clasp', { volume: Math.min(0.75, 0.12 * v), rate: (ball ? 1.15 : 1.0) * o.pitch, maxDuration: 0.22, position: o.p.clone(), refDistance: 4 });
  }

  // ---- the playground -----------------------------------------------------------------------------------------------

  public adoptSpinner(o: THREE.Group | null): void {
    this.spinner = o;
  }

  private buildPark(): void {
    for (const [i, x] of [-93.7, -91.5].entries()) {
      const at = new V(x, 1.0, 236.8);
      this.use(`swing${i}`, 'E · PUSH', at, [1.1, 1.7, 1.3], 2.8, () => {
        this.swingFree[i] = true;
        this.swingV[i] += (this.swingV[i] >= 0 ? 1 : -1) * 1.55;
        this.fx?.shot('sfx_creak', { volume: 0.4, rate: 1.3 + Math.random() * 0.2, maxDuration: 0.7, position: at });
        this.k.fire('park_swing', at);
      });
    }
    const hub = new V(-95.2, 0.9, 232.5);
    this.use('spinner', 'E · SPIN', hub, [2.4, 1.2, 2.4], 3.2, () => {
      this.spin = Math.min(16, this.spin + 2.6);
      this.fx?.shot('sfx_creak', { volume: 0.45, rate: 0.9 + this.spin * 0.06, maxDuration: 0.9, position: hub });
      if (this.spin > 11) this.fx?.toast('SOMETHING LAUGHS');
      if (this.spin > 11) for (let i = 0; i < 4; i++) this.fx?.tone(900 + Math.random() * 500, { pos: hub, at: 0.3 + i * 0.13, dur: 0.1, vol: 0.12, type: 'triangle', to: 1500 });
    });
  }

  private runPark(dt: number, elapsed: number): void {
    if (this.spinner) this.spinner.rotation.y += this.spin * dt;
    this.spin *= Math.exp(-0.22 * dt);
    for (const [i, s] of this.k.swings.entries()) {
      if (!this.swingFree[i]) continue;
      // A pendulum. Push it hard enough and there is nothing to stop it
      const steps = 3;
      for (let k = 0; k < steps; k++) {
        this.swingV[i] += (-5.4 * Math.sin(this.swingA[i]) - this.swingV[i] * 0.1) * (dt / steps);
        this.swingA[i] += this.swingV[i] * (dt / steps);
      }
      if (Math.abs(this.swingA[i]) > Math.PI) {
        this.swingA[i] -= Math.sign(this.swingA[i]) * Math.PI * 2;
        this.fx?.shot('sfx_wire_twang', { volume: 0.5, rate: 1.2, maxDuration: 1, position: new V(-92.6, 2.4, 236.8) });
        this.stamp('playground');
        // And the one beside it, which nobody has touched
        const j = 1 - i;
        if (!this.swingFree[j]) this.later(2.5, () => {
          this.swingFree[j] = true;
          this.swingV[j] = 3.4;
        });
      }
      s.rotation.x = this.swingA[i] + Math.sin(elapsed * 1.5) * 0.02;
    }
  }

  // ---- the van ------------------------------------------------------------------------------------------------------

  private buildTruck(): void {
    const s = this.set(-5.8, 262.2);
    this.cone = new THREE.Group();
    this.cone.position.set(1.48, 1.98, 0.2);
    s.add(this.cone);
    const wafer = this.mesh(this.cone, new THREE.ConeGeometry(0.055, 0.2, 7), this.flat(0xb98242, 0.9), 0, 0.12, 0);
    wafer.rotation.x = Math.PI;
    this.scoop = this.mesh(this.cone, new THREE.SphereGeometry(0.075, 8, 6), this.flat(0xe9e0cb, 0.5), 0, 0.26, 0);
    this.cone.visible = false;
    const at = new V(-4.4, 2.2, 262.6);
    this.use('icecream', 'E · RING THE BELL', at, [0.9, 1.1, 2.2], 2.9, (item) => {
      if (this.jingleT < 0 && !this.cone.visible) {
        this.jingleT = 0;
        this.jingleN = 0;
        this.licks = 0;
        this.k.fire('icecream_truck', at);
        this.later(3.2, () => {
          this.cone.visible = true;
          this.scoop.scale.setScalar(1);
          this.scoop.visible = true;
          item.label = 'E · LICK';
          this.fx?.shot('sfx_clasp', { volume: 0.5, rate: 1.4, maxDuration: 0.2, position: at });
        });
        return;
      }
      if (!this.cone.visible) return;
      this.licks++;
      this.fx?.shot('sfx_whisper', { volume: 0.22, rate: 1.9, maxDuration: 0.22 });
      this.scoop.scale.setScalar(Math.max(0.01, 1 - this.licks * 0.27));
      if (this.licks === 1) {
        this.fx?.note('Vanilla. It has been out here for seventy years and it has not melted.');
        this.stamp('icecream');
      }
      if (this.licks >= 4) {
        this.cone.visible = false;
        item.label = 'E · RING THE BELL';
      }
    });
  }

  private runTruck(dt: number): void {
    if (this.jingleT < 0) return;
    this.jingleT += dt;
    const at = new V(-5.8, 3.1, 262.2);
    // Running down as it goes
    const beat = 0.2 + (this.jingleN / 32) * 0.3;
    if (this.jingleT > beat) {
      this.jingleT = 0;
      const n = this.jingleN++;
      const sag = n > 20 ? 1 - (n - 20) * 0.022 : 1;
      const f = JINGLE[n % JINGLE.length] * sag;
      this.fx?.tone(f * 2, { pos: at, dur: 0.5, vol: 0.3, type: 'triangle' });
      this.fx?.tone(f * 4.02, { pos: at, dur: 0.22, vol: 0.07 });
      if (n >= 32) this.jingleT = -1;
    }
  }

  // ---- the diner ----------------------------------------------------------------------------------------------------

  private buildDiner(): void {
    const s = this.set(-18.65, 165.3, Math.PI / 2);
    const white = this.k.mats.intWhite;
    this.cup = new THREE.Group();
    this.cup.position.set(3.94, 1.15, -2.95);
    s.add(this.cup);
    this.mesh(this.cup, new THREE.CylinderGeometry(0.075, 0.062, 0.15, 11, 1, true), new THREE.MeshStandardMaterial({ color: 0xe8e2d4, side: THREE.DoubleSide, roughness: 0.4 }), 0, 0.08, 0);
    this.mesh(this.cup, new THREE.CylinderGeometry(0.062, 0.062, 0.01, 11), white, 0, 0.01, 0);
    const ear = this.mesh(this.cup, new THREE.TorusGeometry(0.036, 0.011, 5, 9), white, 0, 0.08, 0.09);
    ear.rotation.y = Math.PI / 2;
    this.coffee = this.mesh(this.cup, new THREE.CylinderGeometry(0.068, 0.062, 0.01, 11), this.flat(0x23120a, 0.25), 0, 0.02, 0);
    this.stream = this.mesh(this.cup, new THREE.CylinderGeometry(0.008, 0.008, 0.3, 5), this.flat(0x2c170c, 0.3), 0, 0.2, 0);
    this.cup.visible = false;
    this.stream.visible = false;
    // The spout reaches over the cup
    this.box(s, this.k.mats.chrome, 4.0, 1.53, -2.95, 0.22, 0.045, 0.045);
    this.box(s, this.k.mats.chrome, 3.94, 1.5, -2.95, 0.04, 0.07, 0.04);
    this.box(s, this.k.mats.neonRed, 4.03, 1.62, -2.88, 0.03, 0.03, 0.03);

    const at = this.world(s, 4.05, 1.36, -2.95);
    this.brewItem = this.use('coffee', 'E · MAKE COFFEE', at, [0.75, 0.75, 0.8], 3.1, () => {
      if (this.brewT < 0) {
        this.brewT = 0;
        this.cup.visible = true;
        this.fx?.shot('sfx_clasp', { volume: 0.5, rate: 1.5, maxDuration: 0.15, position: at });
        this.fx?.shot('sfx_switch', { volume: 0.5, rate: 0.9, position: at });
      } else if (this.brewT > 3.6) this.drink();
    }, () => this.brewT < 0 || this.brewT > 3.6);

    // NO SALE
    this.drawer = new THREE.Group();
    this.drawer.position.set(4.15, 1.22, 1.7);
    s.add(this.drawer);
    this.box(this.drawer, this.k.mats.chrome, 0, 0, 0, 0.42, 0.11, 0.38);
    this.box(this.drawer, this.k.mats.intShadow, 0, 0.058, 0, 0.36, 0.01, 0.32);
    for (let i = 0; i < 4; i++) this.box(this.drawer, this.k.mats.leaf, -0.02, 0.07, -0.12 + i * 0.08, 0.2, 0.012, 0.06);
    const flag = this.box(this.drawer, this.k.mats.intWhite, 0.02, 0.62, 0, 0.02, 0.12, 0.34);
    flag.visible = false;
    const till = this.world(s, 4.1, 1.42, 1.7);
    let rung = 0;
    this.use('register', 'E · CASH REGISTER', till, [0.7, 0.7, 0.7], 3.0, () => {
      this.drawerT = this.drawerT > 0 ? 0 : 1;
      flag.visible = this.drawerT > 0;
      this.fx?.shot('sfx_clasp', { volume: 0.55, rate: 0.9, maxDuration: 0.3, position: till });
      if (this.drawerT === 0) return;
      this.fx?.tone(2349, { pos: till, dur: 1.1, vol: 0.3 });
      this.fx?.tone(3520, { pos: till, dur: 0.7, vol: 0.12 });
      this.stamp('register');
      if (rung++ === 0) {
        this.later(0.9, () => {
          this.fx?.film(3);
          this.fx?.note('Nobody\'s face on any of the money. Under the tray, a half roll of film.');
        });
      }
    });

    // Two stools worth spinning
    const top = new THREE.CylinderGeometry(0.245, 0.205, 0.115, 10);
    for (const [i, z] of [-3.05, 0.25].entries()) {
      const st = this.mesh(s, top, this.k.mats.vinylRed, 3.05, 0.863, z);
      this.box(st, this.k.mats.chrome, 0.12, 0.062, 0, 0.1, 0.012, 0.05);
      let v = 0;
      const p = this.world(s, 3.05, 0.86, z);
      this.use(`stool${i}`, 'E · SPIN', p, [0.5, 0.35, 0.5], 2.0, () => {
        v += 9;
        this.fx?.shot('sfx_creak', { volume: 0.2, rate: 1.8, maxDuration: 0.4, position: p });
      });
      this.spinners.push((dt) => {
        st.rotation.y += v * dt;
        v *= Math.exp(-0.7 * dt);
      });
    }
  }

  private spinners: Array<(dt: number) => void> = [];

  private drink(): void {
    this.brewT = -1;
    this.cup.visible = false;
    this.cups++;
    this.wired = 80;
    this.stamp('coffee');
    this.fx?.shot('sfx_whisper', { volume: 0.25, rate: 1.5, maxDuration: 0.35 });
    this.fx?.toast(this.cups > 1 ? `COFFEE · CUP ${this.cups}` : 'COFFEE');
    const said = [
      'Hot. Somebody has kept this machine filled. You feel quicker.',
      'It is better than the first one.',
      'Your hands have started shaking.',
      'You can hear the paint.',
      'You can hear them in the kitchen. They are saying: slow down.',
    ];
    this.fx?.note(said[Math.min(said.length, this.cups) - 1]);
    if (this.cups >= 4) this.fx?.shot('sfx_heartbeat', { volume: 0.7, rate: 1.5, maxDuration: 6 });
    if (this.cups === 5) {
      const door = new V(-23.9, 1.4, 163.9);
      for (let i = 0; i < 3; i++) this.later(4.5 + i * 0.4, () => this.fx?.shot('sfx_step_thud', { volume: 0.9, rate: 0.8, lowpassHz: 900, maxDuration: 0.3, position: door, refDistance: 5 }));
    }
  }

  private runDiner(dt: number): void {
    if (this.brewT >= 0) {
      const was = this.brewT;
      this.brewT += dt;
      const u = THREE.MathUtils.clamp((this.brewT - 0.5) / 2.9, 0, 1);
      this.stream.visible = u > 0 && u < 1;
      this.coffee.position.y = 0.02 + u * 0.115;
      if (u > 0 && u < 1 && Math.floor(this.brewT * 7) !== Math.floor(was * 7)) {
        const at = this.cup.getWorldPosition(new V());
        this.fx?.shot('sfx_static_burst', { volume: 0.1 + u * 0.05, rate: 0.7 + u * 0.7, lowpassHz: 2400, maxDuration: 0.16, position: at });
      }
      if (was < 3.6 && this.brewT >= 3.6) this.fx?.tone(1568, { dur: 0.5, vol: 0.16, pos: this.cup.getWorldPosition(new V()) });
      this.brewItem.label = this.brewT > 3.6 ? 'E · DRINK' : 'E · MAKE COFFEE';
    } else this.brewItem.label = 'E · MAKE COFFEE';
    const open = this.drawerT > 0 ? -0.34 : 0;
    this.drawer.position.x += (4.15 + open - this.drawer.position.x) * Math.min(1, dt * 14);
    for (const f of this.spinners) f(dt);
  }

  // ---- the cinema and the laundromat --------------------------------------------------------------------------------

  private points(to: THREE.Object3D, n: number, color: number, size: number, opacity = 1): THREE.Points {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-40), 3));
    const p = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: opacity < 1, opacity }));
    to.add(p);
    return p;
  }

  private buildMidtown(): void {
    const c = this.set(19.65, 159.8, -Math.PI / 2);
    this.corn = this.points(c, 90, 0xf2e2ac, 0.016);
    this.pile = this.mesh(c, new THREE.ConeGeometry(0.5, 0.35, 9), this.flat(0xe6d49a, 0.95), 2.95, 0.1, 5.3);
    this.pile.visible = false;
    const pop = this.world(c, 3.55, 1.6, 5.15);
    this.use('popcorn', 'E · POPCORN', pop, [0.9, 0.9, 1.0], 2.8, () => {
      if (this.popT >= 0) return;
      this.popT = 0;
      this.pops++;
      this.fx?.shot('sfx_switch', { volume: 0.5, position: pop });
      if (this.pops === 2) {
        // The auditorium is locked, and there is somebody in it
        const inside = this.world(c, 2.55, 1.4, 1.5);
        for (let i = 0; i < 14; i++) this.later(5 + i * 0.33 + Math.random() * 0.15, () => this.fx?.shot('sfx_static_burst', { volume: 0.4, rate: 0.5 + Math.random() * 0.2, lowpassHz: 700, maxDuration: 0.12, position: inside, refDistance: 3 }));
        this.later(5.5, () => this.fx?.note('Behind the auditorium doors, chewing.'));
      }
    });

    const w = this.set(81.4, 159.8, Math.PI);
    this.soap = this.box(w, this.k.mats.awningRed, 4.95, 1.62, -0.6, 0.2, 0.28, 0.1);
    this.suds = this.points(w, 70, 0xdfe9f6, 0.022, 0.6);
    const wash = this.world(w, 4.6, 1.1, -0.6);
    this.use('washer', 'E · START', wash, [1.0, 1.4, 1.0], 2.7, () => {
      if (this.washT >= 0) return;
      this.washT = 0;
      this.fx?.shot('sfx_dipswitch', { volume: 0.6, position: wash });
    });
  }

  private runMidtown(dt: number): void {
    if (this.popT >= 0) {
      const was = this.popT;
      this.popT += dt;
      const a = this.corn.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        const born = 1.4 + (i / a.count) * 3.4;
        if (was < born && this.popT >= born) {
          a.setXYZ(i, 3.8, 1.75, 5.15);
          this.cornV[i * 3] = -0.6 - Math.random() * 2.2;
          this.cornV[i * 3 + 1] = 1.6 + Math.random() * 2.2;
          this.cornV[i * 3 + 2] = (Math.random() - 0.5) * 1.6;
          if (i % 2 === 0) this.fx?.shot('sfx_clasp', { volume: 0.35, rate: 1.9 + Math.random() * 0.8, maxDuration: 0.06, position: this.world(this.corn.parent!, 3.8, 1.7, 5.15) });
        } else if (this.popT > born && a.getY(i) > 0.12) {
          this.cornV[i * 3 + 1] -= 9.8 * dt;
          a.setXYZ(i, a.getX(i) + this.cornV[i * 3] * dt, Math.max(0.12, a.getY(i) + this.cornV[i * 3 + 1] * dt), a.getZ(i) + this.cornV[i * 3 + 2] * dt);
        }
      }
      a.needsUpdate = true;
      if (was < 4.4 && this.popT >= 4.4) {
        this.stamp('popcorn');
        this.pile.visible = true;
        this.pile.scale.setScalar(Math.min(2.2, 0.5 + this.pops * 0.35));
      }
      if (this.popT > 7) this.popT = -1;
    }

    if (this.washT >= 0) {
      const was = this.washT;
      this.washT += dt;
      const t = this.washT;
      const go = t < 9 ? Math.min(1, t / 2) : 0;
      this.soap.position.x = 4.95 - Math.min(0.55, t * 0.06) + Math.sin(t * 47) * 0.012 * go;
      this.soap.position.y = t > 9 ? Math.max(0.25, 1.62 - (t - 9) * (t - 9) * 5) : 1.62 + Math.abs(Math.sin(t * 31)) * 0.03 * go;
      if (t > 9) this.soap.rotation.z = Math.min(1.57, (t - 9) * 5);
      if (Math.floor(t * 4) !== Math.floor(was * 4) && t < 9) {
        this.fx?.shot('sfx_step_thud', { volume: 0.3 + go * 0.4, rate: 0.7 + go * 0.5, lowpassHz: 900, maxDuration: 0.2, position: this.world(this.soap.parent!, 4.9, 0.8, -0.6), refDistance: 3 });
        if (go > 0.8) this.fx?.shake(0.004);
      }
      if (was < 9 && t >= 9) {
        this.stamp('washer');
        this.fx?.note('One sock, dry and folded. It is one of yours.');
      }
      const a = this.suds.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        const born = 2 + (i / a.count) * 6;
        const u = t - born;
        if (u < 0 || u > 7) a.setY(i, -40);
        else a.setXYZ(i, 4.3 - u * (0.35 + (i % 5) * 0.13) + Math.sin(u * 2 + i) * 0.2, 0.9 + u * (0.22 + (i % 7) * 0.05), -0.6 + Math.sin(i * 7.7) * u * 0.42);
      }
      a.needsUpdate = true;
      if (t > 16) {
        this.washT = -1;
        this.soap.position.set(4.95, 1.62, -0.6);
        this.soap.rotation.z = 0;
      }
    }
  }

  /** One turn of the dial. Returns true on the channel with you on it. */
  public channel = 0;
  public turnDial(at: THREE.Vector3): boolean {
    this.channel = (this.channel + 1) % 5;
    this.fx?.shot('sfx_switch', { volume: 0.6, rate: 1.1, position: at });
    this.fx?.shot('sfx_static_burst', { volume: 0.25, rate: 0.8 + this.channel * 0.2, lowpassHz: 3000, maxDuration: 0.3, position: at });
    if (this.channel === 4) {
      this.stamp('tv');
      return true;
    }
    this.fx?.toast(['CHANNEL 2', 'CHANNEL 4 · WEATHER', 'CHANNEL 7 · THE HAPPY HOUR', 'CHANNEL 9 · SERMON'][this.channel]);
    return false;
  }

  // ---- downtown -----------------------------------------------------------------------------------------------------

  private buildDowntown(): void {
    const f = this.set(-31.5, 129.0);
    this.coin = this.mesh(f, new THREE.CylinderGeometry(0.035, 0.035, 0.008, 9), this.flat(0xd6a94a, 0.3), 0, -5, 0);
    const rim = new V(-28.2, 1.0, 129.0);
    this.use('coin', 'E · TOSS A COIN', rim, [1.0, 0.9, 3.2], 3.2, () => {
      if (this.coinT >= 0) return;
      this.coinT = 0;
      this.coins++;
      this.fx?.tone(2637, { dur: 0.4, vol: 0.14, to: 2800 });
    });

    // Somebody has been keeping it in tune
    const h = this.set(-24.8, 95.9, Math.PI / 2);
    const p = new THREE.Group();
    p.position.set(-7.55, 0.1, 1.3);
    p.rotation.y = Math.PI / 2;
    h.add(p);
    const wood = this.k.mats.woodDoor;
    this.box(p, wood, 0, 0.62, -0.18, 1.5, 1.24, 0.36);
    this.box(p, wood, 0, 0.66, 0.16, 1.5, 0.1, 0.42);
    for (const x of [-0.7, 0.7]) this.box(p, wood, x, 0.32, 0.28, 0.09, 0.64, 0.09);
    this.box(p, this.k.mats.brass, 0, 1.0, 0.012, 0.5, 0.02, 0.02);
    this.box(p, this.k.mats.intWhite, 0, 1.06, 0.02, 0.34, 0.26, 0.012);
    this.box(p, this.k.mats.lampGlow, 0.58, 1.33, -0.1, 0.05, 0.14, 0.05);
    this.box(p, this.k.mats.lampGlow, -0.58, 1.31, -0.1, 0.05, 0.1, 0.05);
    const ivory = this.flat(0xe6dfcb, 0.4);
    for (let i = 0; i < 21; i++) {
      this.keys.push(this.box(p, ivory, -0.65 + i * 0.065, 0.735, 0.2, 0.058, 0.03, 0.26));
      if (![2, 6].includes(i % 7)) this.box(p, this.k.mats.trim, -0.618 + i * 0.065, 0.757, 0.14, 0.03, 0.03, 0.15);
    }
    this.box(p, wood, 0, 0.46, 0.82, 0.8, 0.08, 0.34);
    for (const x of [-0.34, 0.34]) this.box(p, wood, x, 0.21, 0.82, 0.07, 0.42, 0.26);
    const c = this.world(p, 0, 0.6, 0.15);
    this.k.colliders.push(makeBoxFromCenter(c.x, 0.7, c.z, 1.55, 1.3, 1.0));
    const at = this.world(p, 0, 0.85, 0.2);
    this.use('piano', 'E · PLAY', at, [1.6, 0.8, 0.8], 2.8, () => {
      if (this.solo >= 0) return;
      this.pluck(this.played, at);
      this.played++;
      if (this.played === 11) {
        this.stamp('piano');
        // It knows the rest
        this.later(3.4, () => {
          this.solo = 0;
          this.fx?.note('You have taken your hands away.');
        });
      }
    });

    // ゴゴゴゴ
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const x = cv.getContext('2d')!;
    for (const [w2, col] of [[13, '#120620'], [7, '#b06cff']] as Array<[number, string]>) {
      x.strokeStyle = col;
      x.lineWidth = w2;
      x.lineCap = 'square';
      x.beginPath();
      x.moveTo(12, 20);
      x.lineTo(44, 18);
      x.lineTo(43, 54);
      x.moveTo(10, 53);
      x.lineTo(46, 52);
      x.moveTo(50, 6);
      x.lineTo(53, 13);
      x.moveTo(58, 4);
      x.lineTo(61, 11);
      x.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog: false, depthWrite: false, toneMapped: false }));
      s.visible = false;
      this.g.add(s);
      this.menace.push({ s, t: 9, x: 0, y: 0, z: 0 });
    }
  }

  private pluck(n: number, at: THREE.Vector3, slow = false): void {
    const f = HYMN[n % HYMN.length];
    for (const [m, v] of [[1, 0.34], [2.003, 0.1], [0.5, 0.12]]) this.fx?.tone(f * m, { pos: at, dur: slow ? 2.6 : 1.7, vol: v, type: 'triangle' });
    const key = Math.round(12 * Math.log2(f / 392) * 0.58) + 6;
    this.keyT[THREE.MathUtils.clamp(key, 0, 20)] = 0.35;
  }

  private runDowntown(dt: number): void {
    if (this.coinT >= 0) {
      const was = this.coinT;
      this.coinT += dt;
      const back = this.coins % 3 === 0;
      const from = this.world(this.coin.parent!, 0, 0, 0);
      const throwU = this.coinT / 0.95;
      if (throwU <= 1) this.coin.position.set(3.6 - throwU * 1.5, 1.4 + throwU * 2.2 - throwU * throwU * 2.7, 0);
      if (was < 0.95 && this.coinT >= 0.95) {
        this.fx?.tone(1975, { pos: from, dur: 1.4, vol: 0.4 });
        this.fx?.tone(2960, { pos: from, at: 0.09, dur: 1.0, vol: 0.2 });
        this.stamp('coin');
      }
      if (back && this.coinT > 3.2) {
        const u = (this.coinT - 3.2) / 0.95;
        this.coin.position.set(2.1 + Math.min(1, u) * 2.3, Math.max(0.2, 0.9 + u * 2.4 - u * u * 3.1), 0);
        if (was < 3.25 && this.coinT >= 3.25) this.fx?.tone(2637, { pos: from, dur: 0.4, vol: 0.3 });
        if (was < 4.15 && this.coinT >= 4.15) {
          this.fx?.tone(2349, { dur: 0.8, vol: 0.25 });
          this.fx?.note('It has come back. It is wet, and the fountain is dry.');
        }
      }
      this.coin.rotation.x += dt * 21;
      if (this.coinT > (back ? 9 : 1.2)) this.coinT = -1;
    }
    for (const [i, k] of this.keys.entries()) {
      this.keyT[i] = Math.max(0, this.keyT[i] - dt);
      k.position.y = 0.735 - Math.min(1, this.keyT[i] * 8) * 0.016;
    }
    if (this.solo >= 0) {
      const was = this.solo;
      this.solo += dt;
      const n = Math.floor(this.solo / 0.95);
      if (n !== Math.floor(was / 0.95) || was === 0) {
        if (this.played < HYMN.length) this.pluck(this.played++, this.keys[10].getWorldPosition(new V()), true);
        else {
          this.solo = -1;
          this.played = 0;
        }
      }
    }
  }

  // ---- the mannequins -----------------------------------------------------------------------------------------------

  /** Somebody taps the glass. The lights go, and they have all moved. */
  public rap(at: THREE.Vector3): void {
    if (this.knock < 2.4) return;
    this.knock = 0;
    for (let i = 0; i < 3; i++) this.fx?.shot('sfx_clasp', { volume: 0.5, rate: 0.75, maxDuration: 0.12, position: at });
    this.later(0.75, () => {
      for (const m of this.models) if (m.at.distanceTo(at) < 14) strikePose(m.rig, (m.pose = this.other(m.pose)));
      for (const [f, d] of [[196, 0], [233, 0.02], [147, 0.04]]) this.fx?.tone(f, { at: d, dur: 1.5, vol: 0.2, type: 'sawtooth' });
      this.fx?.shot('sfx_slam', { volume: 0.6, rate: 0.7, lowpassHz: 900, maxDuration: 0.5 });
      this.fx?.shake(0.02);
      this.menaceAt(at);
      this.stamp('glass');
    });
  }

  /** 0 when the shop has just gone dark. */
  public get shopLight(): number {
    if (this.showT >= 0 && this.showT < 1.1) return 0.02;
    return this.knock < 0.95 ? 0.02 : 1;
  }

  private other(p: number): number {
    return (p + 1 + Math.floor(Math.random() * (POSES.length - 1))) % POSES.length;
  }

  public repose(i: number): void {
    const m = this.models[i];
    if (m) strikePose(m.rig, (m.pose = this.other(m.pose)));
  }

  private menaceAt(at: THREE.Vector3): void {
    const near = this.models.filter((m) => m.group.visible && m.at.distanceTo(at) < 11);
    if (!near.length) return;
    for (const [i, q] of this.menace.entries()) {
      const m = near[i % near.length];
      q.t = -i * 0.12;
      const to = new V(this.me.x - m.at.x, 0, this.me.z - m.at.z).normalize();
      q.x = m.at.x + to.x * 0.35 + (Math.random() - 0.5) * 0.9 * Math.abs(to.z);
      q.y = 1.7 + Math.random() * 1.1;
      q.z = m.at.z + to.z * 0.35 + (Math.random() - 0.5) * 1.3;
    }
  }

  private runMenace(dt: number, elapsed: number): void {
    for (const [i, q] of this.menace.entries()) {
      if (q.t > 3) {
        q.s.visible = false;
        continue;
      }
      q.t += dt;
      q.s.visible = q.t > 0;
      const u = Math.max(0, q.t);
      q.s.position.set(q.x + Math.sin(elapsed * 31 + i) * 0.012, q.y + u * 0.16, q.z + Math.sin(elapsed * 27 + i * 2) * 0.012);
      q.s.scale.setScalar(Math.min(1, u * 5) * (0.36 + (i % 3) * 0.08));
      (q.s.material as THREE.SpriteMaterial).opacity = THREE.MathUtils.clamp((3 - u) * 1.4, 0, 1);
    }
  }

  /** The empty plinth in Halvorsen's. */
  public setStage(you: THREE.Group, at: THREE.Vector3): void {
    this.you = you;
    you.visible = false;
    this.use('stage', 'E · STRIKE A POSE', at.clone().setY(1.0), [1.4, 1.8, 1.4], 3.0, () => {
      if (this.showT >= 0) return;
      this.showT = 0;
      this.beat = -1;
      this.fx?.shot('sfx_switch', { volume: 0.8, rate: 0.6, position: at });
    }, () => this.storeOpen);
  }

  private runShow(dt: number): void {
    if (this.showT < 0) return;
    const was = this.showT;
    this.showT += dt;
    const t = this.showT - 1.1;
    if (was < 1.1 && t >= 0) {
      const first = !this.you!.visible;
      this.you!.visible = true;
      if (first) this.fx?.note('There is one of you.');
      this.fx?.shake(0.02);
    }
    if (t < 0) return;
    // Sixteen bars, and they know the routine
    const STEP = 0.24;
    const n = Math.floor(t / STEP);
    if (n !== this.beat) {
      this.beat = n;
      const bass = [98, 0, 98, 117, 0, 98, 131, 0, 87, 0, 87, 104, 0, 87, 117, 110];
      const f = bass[n % 16];
      if (n < 96) {
        if (f) this.fx?.tone(f, { dur: 0.2, vol: 0.42, type: 'sawtooth' });
        if (n % 4 === 0) this.fx?.shot('sfx_step_thud', { volume: 0.6, rate: 0.8, lowpassHz: 700, maxDuration: 0.16 });
        if (n % 4 === 2) this.fx?.shot('sfx_clasp', { volume: 0.35, rate: 1.7, maxDuration: 0.07 });
        if (n >= 32 && n % 8 < 5) this.fx?.tone([392, 466, 523, 466, 587][n % 8], { dur: 0.16, vol: 0.13, type: 'square' });
        if (n % 8 === 0) {
          const at = this.you!.getWorldPosition(new V());
          for (const m of this.models) if (m.at.distanceTo(at) < 13) strikePose(m.rig, (m.pose = this.other(m.pose)));
          if (n % 32 === 0) this.menaceAt(at);
        }
      }
      if (n === 98) this.clap(3, 30);
      if (n === 112) {
        this.fx?.film(6);
        this.fx?.rounds();
        this.fx?.toast('BEST DRESSED · FILM AND A FULL CYLINDER');
      }
      if (n > 118) this.showT = -1;
    }
  }

  // ---- the gnome ----------------------------------------------------------------------------------------------------

  private buildGnome(): void {
    const red = this.flat(0xa3231c, 0.7);
    const blue = this.flat(0x2f4c7a, 0.8);
    const skin = this.flat(0xd59b7a, 0.7);
    const white = this.flat(0xe4ded0, 0.9);
    const G = this.gnome;
    this.mesh(G, new THREE.CylinderGeometry(0.1, 0.15, 0.24, 8), blue, 0, 0.14, 0);
    this.mesh(G, new THREE.CylinderGeometry(0.152, 0.152, 0.03, 8), this.k.mats.trim, 0, 0.12, 0);
    this.mesh(G, new THREE.SphereGeometry(0.095, 8, 6), skin, 0, 0.32, 0);
    const beard = this.mesh(G, new THREE.ConeGeometry(0.09, 0.2, 7), white, 0, 0.22, 0.05);
    beard.rotation.x = Math.PI;
    this.mesh(G, new THREE.ConeGeometry(0.105, 0.27, 8), red, 0, 0.48, 0).rotation.x = -0.08;
    this.mesh(G, new THREE.SphereGeometry(0.024, 6, 5), skin, 0, 0.315, 0.1);
    for (const x of [-0.035, 0.035]) this.box(G, this.k.mats.trim, x, 0.35, 0.088, 0.014, 0.018, 0.01);
    for (const x of [-0.07, 0.07]) this.box(G, this.k.mats.trim, x, 0.03, 0.05, 0.08, 0.06, 0.14);
    for (const x of [-0.13, 0.13]) this.mesh(G, new THREE.SphereGeometry(0.035, 6, 5), skin, x, 0.18, 0.05);
    this.g.add(G);
    const [x, y, z, r] = GNOME_SPOTS[0];
    G.position.set(x, y, z);
    G.rotation.y = r;
    const item: Interactable = {
      id: 'toy_gnome',
      label: 'E · BOOP',
      position: G.position,
      size: [0.6, 0.9, 0.6],
      radius: 2.7,
      onInteract: () => {
        if (this.gnomeNext) return;
        this.gnomeHop = 0;
        const f = 620 + this.gnomeAt * 40;
        this.fx?.tone(f, { pos: G.position.clone(), dur: 0.09, vol: 0.34, type: 'square', to: f * 1.9 });
        this.gnomeNext = true;
        if (!this.gnomeMet) {
          this.gnomeMet = true;
          this.stamp('gnome');
        } else {
          const said = ['', 'It was not here when you walked past.', 'You are fairly sure it is the same gnome.', 'It has walked further than you have.', 'It has a seat. It has ordered.', 'It is waiting for the picture to start.', 'It is standing where it can see the tower.', 'It has checked in under your name.'];
          this.fx?.note(said[this.gnomeAt] ?? 'It is still smiling.');
          if (this.gnomeAt >= 3 && !this.gnomeLoyal) {
            this.gnomeLoyal = true;
            this.later(2.4, () => {
              this.fx?.toast('THE GNOME WILL REMEMBER THIS');
            });
          }
        }
      },
    };
    this.k.add(item);
  }

  /** It pays its debts. Moves the gnome into the road, and makes a noise there. */
  public gnomeSteps(at: THREE.Vector3): void {
    this.gnomeLoyal = false;
    this.gnomeNext = false;
    this.gnomeAt = GNOME_SPOTS.length;
    this.gnome.visible = true;
    this.gnome.position.copy(at);
    this.gnome.rotation.y = 0;
    this.gnomeHop = 0;
    for (let i = 0; i < 4; i++) this.fx?.tone(700 + i * 90, { pos: at.clone(), at: i * 0.22, dur: 0.12, vol: 0.9, type: 'square', to: 1500 });
  }

  private runGnome(dt: number): void {
    const G = this.gnome;
    this.gnomeHop += dt;
    const h = this.gnomeHop;
    G.scale.y = h < 0.5 ? 1 + Math.sin(h * 25) * 0.25 * (1 - h * 2) : 1;
    const dx = this.me.x - G.position.x;
    const dz = this.me.z - G.position.z;
    const d = Math.hypot(dx, dz) || 1;
    if (this.gnomeAt >= GNOME_SPOTS.length) return;
    G.visible = d < 60;
    const unseen = -(dx * this.look.x + dz * this.look.z) / d < 0.35;
    if (!unseen || h < 1) return;
    // It faces you. It is never seen turning
    if (d < 25) G.rotation.y = Math.atan2(dx, dz);
    const at = GNOME_SPOTS[this.gnomeAt];
    if ((this.gnomeNext && d > 2.4) || (this.gnomeMet && this.me.z < at[2] - 22 && this.gnomeAt < GNOME_SPOTS.length - 1)) {
      // On ahead, to somewhere you have not got to yet
      let i = this.gnomeAt + 1;
      while (i < GNOME_SPOTS.length - 1 && GNOME_SPOTS[i][2] > this.me.z - 3) i++;
      if (i >= GNOME_SPOTS.length) {
        this.gnomeNext = false;
        return;
      }
      this.gnomeNext = false;
      this.gnomeAt = i;
      const [x, y, z, r] = GNOME_SPOTS[i];
      G.position.set(x, y, z);
      G.rotation.y = r;
    }
  }

  // ---- every frame --------------------------------------------------------------------------------------------------

  /** Keeps going when the city is out of sight. */
  public tick(dt: number): void {
    this.wired = Math.max(0, this.wired - dt);
  }

  public update(dt: number, elapsed: number, me: THREE.Vector3, camera?: THREE.Camera | null): void {
    this.t += dt;
    this.vel.set((me.x - this.last.x) / Math.max(dt, 0.001), 0, (me.z - this.last.z) / Math.max(dt, 0.001));
    if (this.vel.length() > 12) this.vel.set(0, 0, 0);
    this.last.copy(me);
    this.me.copy(me);
    camera?.getWorldDirection(this.look);
    for (const s of this.sets) s.o.visible = Math.hypot(s.x - me.x, s.z - me.z) < 46;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].at > this.t) continue;
      const [q] = this.queue.splice(i, 1);
      q.run();
    }
    this.duckT += dt;
    this.duck.scale.set(1, this.duckT < 0.3 ? 1 - Math.sin((this.duckT / 0.3) * Math.PI) * 0.45 : 1, 1);
    this.knock += dt;
    this.runToast(dt);
    this.runRollers(dt);
    this.runPark(dt, elapsed);
    this.runTruck(dt);
    this.runDiner(dt);
    this.runMidtown(dt);
    this.runDowntown(dt);
    this.runShow(dt);
    this.runMenace(dt, elapsed);
    this.runGnome(dt);
    if (this.cups >= 3 && this.wired > 0) this.fx?.shake(0.0025 * (this.cups - 2));
  }

  public openStore(): void {
    if (this.storeOpen) return;
    this.storeOpen = true;
    this.onStoreOpen?.();
  }
}
