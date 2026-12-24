import * as THREE from 'three';
import { computeUncannyTwitch, createNightmareWatcherMaterial, instantiateWatcherHorror, loadAllWatcherProtos, watcherKindFor, WatcherRig } from './horrorModels';

/**
 * Floor 74's waiting room.
 *
 *   waiting   NOW SERVING 081. Every so often the number goes up, and when you next look round there is one more of them,
 *             standing with their face to the wall, waiting.
 *   hall      The white hall has a child in it whenever the lights come back on.
 *   called    You lift the binder. The lift shuts with your guards in it. The number goes to 093, and every one of them turns round.
 *             They only move in the dark, and the lights are failing. 093 is a ticket. Somebody has to take it and hand it in.
 *   served    094. They turn back to the wall. The lift opens.
 *
 * The clock and the ticket belong to the host. Who is standing where is each player's own problem.
 */
export interface WardSync {
  call: number;
  ticket: boolean;
  handed: boolean;
}

export type WardEvent = 'tick' | 'cut' | 'called' | 'dark' | 'lit' | 'near' | 'seized' | 'served' | 'open' | 'blink' | 'child';

export interface WardFrame {
  here: boolean;
  me: THREE.Vector3 | null;
  look: THREE.Vector3;
  playing: boolean;
  leads: boolean;
  /** 0 arrived, 1 the doctor's door is open, 2 the chamber is open, 3 the figures in the chamber are done with you. */
  stage: number;
  binder: boolean;
}

interface Patient {
  root: THREE.Group;
  rig: WatcherRig | null;
  home: THREE.Vector3;
  wall: number;
  at: THREE.Vector3;
  here: boolean;
  yaw: number;
}

const V = THREE.Vector3;
/** Where they wait, and which way the wall is. */
const SPOTS: Array<[number, number, number]> = [
  [-6.35, -20.75, -2.35],
  [6.35, -29.2, 0.75],
  [-3.4, -29.42, Math.PI],
  [6.42, -23.4, Math.PI / 2],
  [-1.9, -20.55, 0],
  [-6.4, -28.9, -2.4],
  [6.42, -26.4, Math.PI / 2],
  [-2.2, -29.42, Math.PI],
  [-4.4, -20.55, 0],
  [2.0, -29.42, Math.PI],
  [-6.42, -24.9, -Math.PI / 2],
  [6.42, -21.6, Math.PI / 2],
];
const FIRST = 81;
const CUT = 2.0;
const CALLED = 4.2;
const PERIOD = 2.5;
const LIT = 1.0;
const DESK = { x0: 2.45, x1: 4.35, z0: -28.2, z1: -24.2 };

export class VioletWard {
  public ticket = false;
  public handed = false;
  /** Seconds since the binder left the desk; -1 before. */
  public call = -1;
  public waitLight = 1;
  public hallLight = 1;

  private servedT = 0;
  private patients: Patient[] = [];
  private child: Patient;
  private childMode = 0;
  private mat = createNightmareWatcherMaterial({ rimStrength: 0.34, farFadeStart: 22, farFadeEnd: 56 });
  private count = 0;
  private clock = 0;
  private wasLit = true;
  private held = 0;
  private hallT = 0;
  private hallSeen = 0;
  private board: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private shown = '';
  private papers = new THREE.Group();
  private tongue: THREE.Mesh;
  private tubes: { wait: THREE.Mesh[]; hall: THREE.Mesh[]; cones: THREE.Object3D[] } = { wait: [], hall: [], cones: [] };

  constructor(root: THREE.Group, private y: number, private onEvent: (id: WardEvent, pos?: THREE.Vector3) => void) {
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a181d, roughness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: 0x7c1f1a, roughness: 0.55 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x77757c, roughness: 0.4, metalness: 0.4 });
    const paper = new THREE.MeshStandardMaterial({ color: 0xcfc4a4, roughness: 0.95 });
    const box = (m: THREE.Material, x: number, py: number, z: number, sx: number, sy: number, sz: number, to: THREE.Object3D = root): THREE.Mesh => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
      b.position.set(x, py, z);
      to.add(b);
      return b;
    };

    // The board, over the doctor's door and again over the wall you will be looking at when you come back
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 112;
    this.ctx = c.getContext('2d')!;
    this.board = new THREE.CanvasTexture(c);
    this.board.colorSpace = THREE.SRGBColorSpace;
    this.board.magFilter = THREE.NearestFilter;
    const face = new THREE.MeshBasicMaterial({ map: this.board, toneMapped: false, fog: false });
    for (const [x, z, ry] of [[0, -29.72, 0], [-0.6, -20.28, Math.PI]] as const) {
      const n = Math.cos(ry);
      box(dark, x, 2.88, z - n * 0.05, 1.56, 0.74, 0.08);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.63), face);
      p.position.set(x, 2.88, z + n * 0.01);
      p.rotation.y = ry;
      p.frustumCulled = false;
      root.add(p);
    }
    this.draw(String(FIRST).padStart(3, '0'));

    // Take a number
    box(steel, 1.0, 0.5, -20.75, 0.07, 1.0, 0.07);
    box(steel, 1.0, 0.02, -20.75, 0.34, 0.04, 0.34);
    box(red, 1.0, 1.16, -20.75, 0.24, 0.34, 0.22);
    this.tongue = box(paper, 1.0, 1.06, -20.9, 0.09, 0.015, 0.12);

    // And the spike they end up on
    box(dark, 3.62, 1.075, -24.85, 0.26, 0.03, 0.2);
    box(steel, 3.62, 1.2, -24.85, 0.012, 0.24, 0.012);
    for (let i = 0; i < 5; i++) {
      const s = box(paper, 3.62, 1.1 + i * 0.012, -24.85, 0.1, 0.004, 0.07, this.papers);
      s.rotation.y = i * 1.3;
    }
    root.add(this.papers);

    const make = (x: number, z: number, wall: number): Patient => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = wall;
      g.visible = false;
      root.add(g);
      return { root: g, rig: null, home: new V(x, 0, z), at: new V(x, 0, z), wall, yaw: wall, here: false };
    };
    this.patients = SPOTS.map(([x, z, w]) => make(x, z, w));
    this.child = make(0, -43, Math.PI);
    void loadAllWatcherProtos()
      .then((protos) => {
        this.patients.forEach((p, i) => {
          p.rig = instantiateWatcherHorror(protos[watcherKindFor(i + 3)], this.mat);
          p.rig.group.scale.setScalar(0.94 + ((i * 37) % 10) * 0.012);
          p.root.add(p.rig.group);
        });
        this.child.rig = instantiateWatcherHorror(protos.child, this.mat);
        this.child.root.add(this.child.rig.group);
      })
      .catch(() => {});
  }

  public setTubes(wait: THREE.Mesh[], hall: THREE.Mesh[], cones: THREE.Object3D[]): void {
    const own = (list: THREE.Mesh[]): void => {
      for (const m of list) m.material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    };
    own(wait);
    own(hall);
    this.tubes = { wait, hall, cones };
  }

  /** The room has come for its number. */
  public get called(): boolean {
    return this.call >= CUT;
  }

  public get liftHere(): boolean {
    return !this.called || this.servedT > 2.2;
  }

  /** From the moment it shuts, your guards are the lift's problem. */
  public get guardsInLift(): boolean {
    return this.called;
  }

  public get canTakeTicket(): boolean {
    return !this.ticket;
  }

  public get canHandIn(): boolean {
    return this.ticket && !this.handed && this.call >= CALLED;
  }

  public get hint(): string | null {
    if (this.call < 0 || this.liftHere) return null;
    if (this.call < CALLED) return 'THE LIGHTS';
    if (this.handed) return 'YOU HAVE BEEN SEEN';
    return this.ticket ? 'HAND IN YOUR NUMBER. THE DESK' : 'TAKE A NUMBER. BY THE LIFT';
  }

  public get dread(): number {
    return this.called && !this.liftHere ? 0.95 : 0;
  }

  public getSync(): WardSync {
    return { call: this.call, ticket: this.ticket, handed: this.handed };
  }

  public applySync(s: WardSync): void {
    this.ticket = s.ticket;
    this.handed = s.handed;
    if (Math.abs(this.call - s.call) > 0.6) this.call = s.call;
  }

  private draw(text: string): void {
    if (text === this.shown) return;
    this.shown = text;
    const g = this.ctx;
    g.fillStyle = '#0a0707';
    g.fillRect(0, 0, 256, 112);
    g.textAlign = 'center';
    g.fillStyle = '#b9ad93';
    g.font = '700 20px Arial, sans-serif';
    g.fillText('NOW SERVING', 128, 24);
    g.fillStyle = '#ff3b22';
    g.font = '900 84px "Courier New", monospace';
    g.fillText(text, 128, 98);
    this.board.needsUpdate = true;
  }

  /** Nobody is looking at that spot. */
  private unseen(at: THREE.Vector3, o: WardFrame): boolean {
    if (!o.me) return true;
    const dx = at.x - o.me.x;
    const dz = at.z - o.me.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d < 1.4) return false;
    const n = Math.hypot(o.look.x, o.look.z) || 1;
    return (dx * o.look.x + dz * o.look.z) / (d * n) < 0.35 || o.me.z < -30.4;
  }

  public update(dt: number, elapsed: number, o: WardFrame): void {
    if (o.binder && this.call < 0) this.call = 0;
    const was = this.call;
    if (this.call >= 0 && o.playing) this.call += dt;
    const past = (s: number): boolean => was < s && this.call >= s && was >= 0;
    if (past(CUT)) this.onEvent('cut', new V(3.5, this.y + 1.4, -20));
    if (past(CALLED) && !this.handed) this.onEvent('called', new V(0, this.y + 2.8, -29.7));
    if (this.handed) {
      const w = this.servedT;
      this.servedT += dt;
      if (w === 0) this.onEvent('served', new V(3.6, this.y + 1.2, -24.85));
      if (w < 2.2 && this.servedT >= 2.2) this.onEvent('open', new V(3.5, this.y + 1.5, -20));
    }
    this.papers.visible = true;
    this.tongue.visible = !this.ticket;

    const lit = this.lights(elapsed);
    if (!o.here) return;
    this.mat.uniforms.uTime.value = elapsed;
    const now = this.handed ? FIRST + 13 : this.call >= CALLED ? FIRST + 12 : FIRST + Math.min(11, this.count);
    this.draw(this.called && this.call < CALLED ? '---' : String(now).padStart(3, '0'));

    if (!this.called) this.wait(dt, o);
    else this.crowd(dt, o, lit);
    this.hall(dt, o);
    this.wasLit = lit;

    for (const [i, p] of [...this.patients, this.child].entries()) {
      p.root.visible = p.here;
      if (!p.here || !p.rig) continue;
      p.root.position.copy(p.at);
      p.root.rotation.y = p.yaw;
      p.rig.head.rotation.set(this.called && !this.handed ? 0.12 : 0.22, 0, computeUncannyTwitch(elapsed, i + 40));
      const near = this.called && !this.handed && o.me ? THREE.MathUtils.clamp(2.6 - Math.hypot(p.at.x - o.me.x, p.at.z - o.me.z), 0, 1) : 0;
      const reach = i % 3 === 2 ? 0 : -near * (1.0 + (i % 4) * 0.12);
      p.rig.armR.rotation.x = reach + Math.sin(elapsed * 0.9 + i) * 0.04;
      p.rig.armL.rotation.x = (i % 2 ? reach : 0) + Math.sin(elapsed * 0.8 + i * 2) * 0.04;
    }
    // Your own lamp does not find them. Only the room's does.
    const bright = o.me && o.me.z < -30.2 ? this.hallLight : this.waitLight;
    this.mat.uniforms.uExposure.value = 0.05 + 0.46 * Math.min(1, bright);
  }

  /** The tubes, for whichever half of the floor. Returns whether the waiting room can see itself. */
  private lights(elapsed: number): boolean {
    let lit = true;
    const buzz = Math.sin(elapsed * 61) * Math.sin(elapsed * 23) > -0.55 ? 1 : 0.35;
    if (this.called) {
      if (this.handed) this.waitLight = this.servedT < 0.9 ? 0.02 : 0.85;
      else if (this.call < CALLED) this.waitLight = this.call < CUT + 0.35 ? buzz * 0.6 : 0.02;
      else {
        const u = (this.call - CALLED) % PERIOD;
        lit = u < LIT;
        this.waitLight = lit ? (u < 0.12 || u > LIT - 0.12 ? 0.4 : buzz * 1.5) : 0.02;
      }
      if (this.call < CALLED) lit = false;
    } else this.waitLight = 1;
    this.hallLight = this.hallT > 0 ? 0.02 : this.called ? 0.25 : 1;
    const paint = (list: THREE.Mesh[], v: number): void => {
      for (const m of list) (m.material as THREE.MeshBasicMaterial).color.setScalar(0.03 + 0.95 * v);
    };
    paint(this.tubes.wait, this.waitLight);
    paint(this.tubes.hall, this.hallLight);
    for (const cone of this.tubes.cones) cone.visible = this.hallLight > 0.5;
    return lit;
  }

  /** One at a time, and never while you are looking. */
  private wait(dt: number, o: WardFrame): void {
    if (o.playing) this.clock += dt;
    const cap = [3, 6, 8, 12][o.stage] ?? 12;
    const due = Math.min(cap, o.stage === 3 ? 12 : Math.floor(this.clock / 9) + o.stage);
    if (this.count >= due) return;
    const p = this.patients[this.count];
    if (!this.unseen(p.home, o)) return;
    p.here = true;
    this.count++;
    this.onEvent('tick', new V(0, this.y + 2.8, -29.7));
  }

  private reset(p: Patient): void {
    p.at.copy(p.home);
    p.yaw = p.wall;
    p.here = true;
  }

  private crowd(dt: number, o: WardFrame, lit: boolean): void {
    if (this.handed) {
      // Seen to. Back to the wall, in the one second nobody can see.
      if (this.servedT > 0.4) for (const p of this.patients) this.reset(p);
      return;
    }
    if (this.call < CALLED) {
      for (const p of this.patients) this.reset(p);
      return;
    }
    const me = o.me;
    if (!me || me.z < -30.2) return;
    if (lit !== this.wasLit) this.onEvent(lit ? 'lit' : 'dark', me);
    const turn = this.call < CALLED + LIT;
    let close = 0;
    for (const [i, p] of this.patients.entries()) {
      const dx = me.x - p.at.x;
      const dz = me.z - p.at.z;
      const d = Math.hypot(dx, dz) || 0.01;
      const gap = 1.05 + (i % 4) * 0.42;
      if (!lit && !turn) {
        // In the dark they come on: quickly, and then not at all
        const v = Math.min(Math.max(0, d - gap), dt * 1.15);
        p.at.x += (dx / d) * v;
        p.at.z += (dz / d) * v;
        for (const q of this.patients) {
          if (q === p) continue;
          const ox = p.at.x - q.at.x;
          const oz = p.at.z - q.at.z;
          const s = Math.hypot(ox, oz) || 0.01;
          if (s < 0.75) {
            p.at.x += (ox / s) * (0.75 - s) * 0.5;
            p.at.z += (oz / s) * (0.75 - s) * 0.5;
          }
        }
        p.yaw = Math.atan2(dx, dz);
      }
      // They give way, but only just
      if (d < 0.62) {
        p.at.x -= (dx / d) * (0.62 - d);
        p.at.z -= (dz / d) * (0.62 - d);
      }
      p.at.x = THREE.MathUtils.clamp(p.at.x, -6.45, 6.45);
      p.at.z = THREE.MathUtils.clamp(p.at.z, -29.45, -20.6);
      if (p.at.x > DESK.x0 && p.at.x < DESK.x1 && p.at.z > DESK.z0 && p.at.z < DESK.z1) {
        p.at.x = p.at.x - DESK.x0 < DESK.x1 - p.at.x ? DESK.x0 : DESK.x1;
      }
      if (d < 2.4) close++;
    }
    if (turn) for (const p of this.patients) p.yaw = Math.atan2(me.x - p.at.x, me.z - p.at.z);
    if (lit && !this.wasLit && close >= 3) this.onEvent('near', me);
    this.held = close >= 8 ? this.held + dt : Math.max(0, this.held - dt * 0.5);
    if (this.held > 5.5) {
      this.held = 0;
      for (const p of this.patients) this.reset(p);
      for (const p of this.patients) p.yaw = Math.atan2(-5.2 - p.at.x, -25.8 - p.at.z);
      this.onEvent('seized', new V(-5.0, this.y, -25.8));
    }
  }

  private blink(sec: number, mode: number, x: number, z: number, yaw: number): void {
    this.hallT = sec;
    this.hallSeen++;
    this.childMode = mode;
    this.child.at.set(x, 0, z);
    this.child.yaw = yaw;
    this.child.here = false;
    this.onEvent('blink', new V(0, this.y + 3, z));
  }

  /** The same child, never where it was. */
  private hall(dt: number, o: WardFrame): void {
    if (this.hallT > 0) {
      this.hallT -= dt;
      // It is there before the light is
      if (this.hallT <= 0.12) this.child.here = this.childMode > 0;
      if (this.hallT <= 0 && this.childMode > 0) this.onEvent('child', this.child.at.clone().setY(this.y + 1));
      return;
    }
    const me = o.me;
    if (!me || Math.abs(me.x) > 1.7 || me.z > -30.4 || me.z < -44) return;
    if (o.stage === 1) {
      if (this.hallSeen === 0 && me.z < -34.5) this.blink(0.7, 1, 0.1, -43.2, Math.PI);
      else if (this.hallSeen === 1 && me.z < -39.3) this.blink(0.45, 0, 0, -43, 0);
    } else if (o.stage >= 3 && !o.binder) {
      if (this.hallSeen < 3 && me.z > -42.6) {
        this.hallSeen = 2;
        this.blink(0.8, 1, 0, -31.0, 0);
      } else if (this.hallSeen === 3 && me.z > -38.4) this.blink(0.7, 1, me.x * 0.5, me.z - 1.9, 0);
      else if (this.hallSeen === 4 && me.z > -33.6) this.blink(0.5, 0, 0, -37, 0);
    }
  }
}
