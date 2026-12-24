import * as THREE from 'three';
import { ArmGoal, aimHead, solveArm } from './giantIK';
import { UncleanGiantRig } from './horrorModels';

/**
 * Floor 114: something climbs a hundred and fourteen storeys because it heard you walking about.
 *
 *   lamps    You look out. Along the avenue you walked, the street lights are going out. From the far end. Toward you.
 *   climb    The lift has left. Something hits the outside of the building, low down. Then again, higher.
 *   reveal   It puts its hands over the sill of whichever window you are standing at, and then its face.
 *   roof     It goes over the top.
 *   hand     It comes in through the other side, one arm, and feels around the room for you.
 *   lift     The lift comes back. The bell brings the hand to the doors. Something else has to be louder.
 *
 * It is blind, the same as in the street. This is where you find that out.
 * The host owns the clock and where the hand wants to be; every player judges only their own feet.
 */
export type TopPhase = 'idle' | 'lamps' | 'climb' | 'reveal' | 'roof' | 'hand' | 'lift' | 'gone';
export type LureId = 'phone' | 'coffee' | 'box';

export interface TopFloorSync {
  phase: TopPhase;
  t: number;
  side: 1 | -1;
  x: number;
  tx: number;
  tz: number;
  lures: Record<LureId, number>;
}

export type TopEvent =
  | 'lamp' | 'liftgone' | 'climb' | 'hush' | 'grip' | 'face' | 'leave' | 'roof' | 'smash' | 'tap' | 'swipe' | 'ding'
  | 'phone' | 'coffee' | 'box' | 'broken' | 'doors';

export interface TopFloorCallbacks {
  onEvent: (id: TopEvent, pos?: THREE.Vector3, n?: number) => void;
  /** This player gave themselves away. The second time, that is all. */
  onCaught: (strikes: number, from: THREE.Vector3) => void;
  onNoise: (pos: THREE.Vector3) => void;
}

export interface TopPlayer {
  id: string;
  pos: THREE.Vector3;
}

export interface TopFrame {
  here: boolean;
  players: TopPlayer[];
  me: THREE.Vector3 | null;
  leads: boolean;
  rig: UncleanGiantRig | null;
  mat: THREE.ShaderMaterial | null;
  cabBusy: boolean;
  northViewed: boolean;
  chandelier: THREE.Object3D | null;
  eye: THREE.Vector3;
}

interface Screen {
  mesh: THREE.Mesh;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  key: string;
}

const Y = 82;
const SOUTH = -22;
const NORTH = -44;
const LAMPS = 26;
const LAMP_GAP = 0.3;
const CLIMB_HITS = [2.2, 4.6, 6.8, 8.8, 10.6, 12.1, 13.3, 14.2];
const CLIMB_FLOORS = [6, 23, 41, 58, 73, 88, 101, 112];
const LIFT_TIME = 30;
/** Which windows it can get an arm through without the TV wall being in the way. */
const LANES = { W: -7.5, C: 1.5, E: 7.6 } as const;
export const LURES: Record<LureId, THREE.Vector3> = {
  phone: new THREE.Vector3(-9.52, Y + 0.92, -35.0),
  coffee: new THREE.Vector3(10.95, Y + 1.05, -38.15),
  box: new THREE.Vector3(-6.0, Y + 0.5, -26.8),
};
const LURE_IDS: LureId[] = ['phone', 'coffee', 'box'];
/** A second or two to get away from it before it goes off. */
const FUSE = 2.4;
const RINGS = 6.5;
const V = THREE.Vector3;

export class VioletTopFloor {
  public phase: TopPhase = 'idle';
  public t = 0;
  /** Set by the app each frame, for this player only. */
  public feet = 0;
  public speaking = false;
  /** Held here so that batching leaves them alone. */
  public breakable: THREE.Object3D[] = [];
  public readonly lures: Record<LureId, number> = { phone: -1, coffee: -1, box: -1 };

  private side: 1 | -1 = -1;
  private x = 0;
  private target = new THREE.Vector3(6, 0, -25);
  private wrist = new THREE.Vector3(1.5, Y + 2.4, -18);
  private noiseT = 0;
  private wander = 0;
  private strikes = 0;
  private moved = 0;
  private spoke = 0;
  private struckT = 0;
  private tapT = 0;
  private hits = 0;
  private broken = false;
  private lampPoints: THREE.Points;
  private lampsLit = LAMPS;
  private skyline = new THREE.Group();
  private dust: THREE.Points;
  private dustV: Float32Array;
  private shards: THREE.Points;
  private shardV: Float32Array;
  private shardT = 9;
  private screen: Screen;
  private liftSign: Screen;
  private box = new THREE.Group();
  private boxLid = new THREE.Group();
  private espresso = new THREE.Group();
  private sway = 0;
  private swayV = 0;

  constructor(root: THREE.Group, scene: THREE.Scene, private cb: TopFloorCallbacks) {
    // The street lights of Vesper Avenue, seen from up here. Nearest first, so the far end can go out first.
    const pts: number[] = [];
    for (let i = 0; i < LAMPS; i++) for (const sx of [-9.5, 9.5]) pts.push(sx, 6.2, 24 + i * 9.6);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.lampPoints = new THREE.Points(
      lg,
      new THREE.PointsMaterial({ color: 0xffc27a, size: 3.4, sizeAttenuation: false, fog: false, toneMapped: false })
    );
    this.lampPoints.frustumCulled = false;
    this.lampPoints.visible = false;
    scene.add(this.lampPoints);

    // The rest of the city, a long way off, so that there is something out there to look at
    const count = 130;
    const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ fog: false }), count);
    const haze = new THREE.Color().setRGB(0.169, 0.133, 0.231);
    const ink = new THREE.Color().setRGB(0.026, 0.02, 0.04);
    const m = new THREE.Matrix4();
    const lit: number[] = [];
    const rnd = (n: number): number => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
    for (let i = 0; i < count; i++) {
      const south = i % 3 === 0;
      const far = rnd(i + 0.3);
      const h = 26 + Math.pow(rnd(i + 0.7), 2) * 78;
      const wx = 11 + rnd(i + 0.1) * 20;
      const bx = (rnd(i + 0.5) - 0.5) * (260 + far * 380);
      const bz = south ? 300 + far * 130 : -110 - far * 270;
      m.makeScale(wx, h, 14).setPosition(bx, h / 2, bz);
      blocks.setMatrixAt(i, m);
      blocks.setColorAt(i, ink.clone().lerp(haze, 0.25 + far * 0.6));
      if (rnd(i + 0.9) > 0.62) for (let k = 0; k < 3; k++) lit.push(bx + (rnd(i + k) - 0.5) * wx * 0.8, h * (0.3 + rnd(i * 3 + k) * 0.6), bz + (south ? -7.3 : 7.3));
    }
    blocks.frustumCulled = false;
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(lit, 3));
    const windows = new THREE.Points(wg, new THREE.PointsMaterial({ color: 0xa98a5e, size: 2, sizeAttenuation: false, fog: false }));
    windows.frustumCulled = false;
    this.skyline.add(blocks, windows);
    this.skyline.visible = false;
    scene.add(this.skyline);

    const cloud = (n: number, color: number, size: number, opacity: number): THREE.Points => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-50), 3));
      const p = new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity }));
      p.frustumCulled = false;
      root.add(p);
      return p;
    };
    this.dust = cloud(90, 0xb9ab97, 0.05, 0.8);
    this.dustV = new Float32Array(90);
    this.shards = cloud(160, 0xcdd6ea, 0.09, 0.95);
    this.shardV = new Float32Array(160 * 3);

    this.screen = this.makeScreen(512, 288, 2.1, 1.18);
    this.screen.mesh.position.set(1.2, 1.85, -27.895);
    this.screen.mesh.rotation.y = Math.PI;
    this.liftSign = this.makeScreen(256, 72, 1.24, 0.28);
    this.liftSign.mesh.position.set(3.5, 3.02, -32.255);
    root.add(this.screen.mesh, this.liftSign.mesh);

    // A music box somebody left on the coffee table
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a2417, roughness: 0.5 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb98a3e, roughness: 0.35, metalness: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.24), wood);
    body.position.y = 0.08;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.24), wood);
    lid.position.set(0, 0.015, 0.12);
    this.boxLid.add(lid);
    this.boxLid.position.set(0, 0.16, -0.12);
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.1), brass);
    key.position.set(0.2, 0.08, 0);
    this.box.add(body, this.boxLid, key);
    this.box.position.set(LURES.box.x, 0.38, LURES.box.z);
    root.add(this.box);

    // An espresso machine for people who never had to make their own
    const chrome = new THREE.MeshStandardMaterial({ color: 0x9a9aa4, roughness: 0.3, metalness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x17161b, roughness: 0.6 });
    const add = (m: THREE.Material, px: number, py: number, pz: number, sx: number, sy: number, sz: number): void => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
      b.position.set(px, py, pz);
      this.espresso.add(b);
    };
    add(chrome, 0.06, 0.23, 0, 0.34, 0.46, 0.56);
    add(dark, -0.14, 0.05, 0, 0.12, 0.05, 0.5);
    add(chrome, -0.15, 0.32, 0, 0.14, 0.14, 0.52);
    add(brass, 0.06, 0.5, 0, 0.26, 0.05, 0.46);
    for (const pz of [-0.14, 0.14]) {
      add(dark, -0.2, 0.22, pz, 0.16, 0.04, 0.05);
      add(chrome, -0.16, 0.1, pz, 0.06, 0.07, 0.06);
    }
    this.espresso.position.set(11.05, 0.93, -38.15);
    root.add(this.espresso);
  }

  private makeScreen(w: number, h: number, sx: number, sy: number): Screen {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }));
    mesh.frustumCulled = false;
    return { mesh, ctx, tex, key: '' };
  }

  /** Is it up here? */
  public get active(): boolean {
    return this.phase !== 'idle' && this.phase !== 'gone';
  }

  public get listening(): boolean {
    return (this.phase === 'reveal' && this.t > 2) || this.phase === 'hand' || this.phase === 'lift';
  }

  /** The lift is standing there with its doors open. */
  public get liftHere(): boolean {
    return this.phase === 'idle' || this.phase === 'lamps' || this.phase === 'lift' || this.phase === 'gone';
  }

  public get hint(): string | null {
    switch (this.phase) {
      case 'lamps':
        return 'THE STREET LIGHTS';
      case 'climb':
        return this.t < 6 ? 'THE OTHER WINDOWS' : 'IT IS CLIMBING';
      case 'reveal':
        return 'DO NOT MOVE';
      case 'roof':
        return 'IT IS ON THE ROOF';
      case 'hand':
        return 'QUIET. THE LIFT IS COMING BACK';
      case 'lift':
        return LURE_IDS.every((k) => this.lures[k] >= 0) ? 'GET IN' : 'MAKE A NOISE SOMEWHERE ELSE';
      default:
        return null;
    }
  }

  public start(): void {
    if (this.phase === 'idle') this.enter('lamps');
  }

  /** Taken once already: back to the arm in the room. */
  public retry(): void {
    this.strikes = 0;
    this.moved = this.spoke = 0;
    for (const k of LURE_IDS) this.lures[k] = -1;
    if (this.active) this.enter('hand');
    this.struckT = 3;
  }

  public forgive(): void {
    this.strikes = 0;
    this.struckT = 3;
  }

  /** The doors are closing on you. It wants to come too. */
  public departed(): void {
    if (this.phase === 'lift') this.enter('gone');
  }

  public useLure(id: LureId): void {
    if (this.lures[id] < 0) this.lures[id] = 0;
  }

  public canUseLure(id: LureId): boolean {
    return (this.phase === 'hand' || this.phase === 'lift') && this.lures[id] < 0;
  }

  /** Somebody walked too near it, or spoke, or fired a gun. */
  public hear(pos: THREE.Vector3): void {
    if (this.phase !== 'hand' && this.phase !== 'lift') return;
    this.target.copy(pos);
    this.noiseT = 2.6;
  }

  public getSync(): TopFloorSync {
    return { phase: this.phase, t: this.t, side: this.side, x: this.x, tx: this.target.x, tz: this.target.z, lures: { ...this.lures } };
  }

  public applySync(s: TopFloorSync): void {
    this.side = s.side;
    this.x = s.x;
    if (s.phase !== this.phase) this.enter(s.phase, s.t);
    // Only when it matters: a hard set every packet would replay the sounds either side of it
    if (Math.abs(this.t - s.t) > 0.5) this.t = s.t;
    this.target.x = s.tx;
    this.target.z = s.tz;
    for (const k of LURE_IDS) if (Math.abs(this.lures[k] - s.lures[k]) > 0.8) this.lures[k] = s.lures[k];
  }

  private enter(p: TopPhase, at = 0): void {
    this.phase = p;
    this.t = at;
    this.hits = 0;
    if (p === 'climb') {
      while (this.hits < CLIMB_HITS.length && CLIMB_HITS[this.hits] < at - 1) this.hits++;
      this.cb.onEvent('liftgone', new V(3.5, Y + 1.5, -33.3));
    } else if (p === 'hand') {
      this.wrist.set(LANES.E, Y + 2.6, -17);
      this.target.set(7, 0, -26);
      this.wander = 3;
      this.smash();
    } else if (p === 'lift') {
      this.smash();
      this.cb.onEvent('ding', new V(3.5, Y + 2.4, -33));
      this.target.set(4.6, 0, -30.4);
      this.noiseT = 0;
      this.wander = 5;
    } else if (p === 'gone') {
      this.cb.onEvent('doors', new V(3.5, Y + 1.4, -32.6));
    }
  }

  private smash(): void {
    if (this.broken) return;
    this.broken = true;
    for (const o of this.breakable) o.visible = false;
    const a = this.shards.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      a.setXYZ(i, (i % 3 === 0 ? LANES.W : LANES.E) + (Math.random() - 0.5) * 3.4, 0.8 + Math.random() * 3.2, SOUTH);
      this.shardV[i * 3] = (Math.random() - 0.5) * 3;
      this.shardV[i * 3 + 1] = Math.random() * 2;
      this.shardV[i * 3 + 2] = -2 - Math.random() * 7;
    }
    a.needsUpdate = true;
    this.shardT = 0;
    this.cb.onEvent('smash', new V(LANES.E, Y + 2, SOUTH));
  }

  private shakeRoom(power: number, at?: THREE.Vector3): void {
    this.swayV += power * 1.1;
    const a = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      if (Math.random() > 0.35 + power * 0.5) continue;
      const near = at && Math.random() < 0.6;
      a.setXYZ(
        i,
        near ? at.x + (Math.random() - 0.5) * 5 : (Math.random() - 0.5) * 21,
        4.25,
        near ? at.z + (Math.random() - 0.5) * 5 : -23 - Math.random() * 20
      );
      this.dustV[i] = 0;
    }
    a.needsUpdate = true;
  }

  private drawScreen(): void {
    const p = this.phase;
    const contact = p === 'climb' ? (this.hits ? CLIMB_FLOORS[this.hits - 1] : 0) : p === 'roof' ? 115 : 114;
    const on = this.active && p !== 'lamps';
    const blink = Math.floor(this.t * 2) % 2;
    const key = `${on}${contact}${blink}`;
    if (key === this.screen.key) return;
    this.screen.key = key;
    const { ctx, tex } = this.screen;
    ctx.fillStyle = on ? '#0a0f18' : '#060507';
    ctx.fillRect(0, 0, 512, 288);
    if (on) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7f95b8';
      ctx.font = '700 20px "Courier New", monospace';
      ctx.fillText('X.E.A. BUILDING SYSTEMS', 24, 38);
      ctx.fillText('FACADE LOAD', 24, 66);
      // The tower, and what is on it
      ctx.strokeStyle = '#50617e';
      ctx.lineWidth = 2;
      ctx.strokeRect(404, 24, 62, 240);
      ctx.fillStyle = '#1d2a40';
      for (let i = 0; i < 19; i++) ctx.fillRect(410, 32 + i * 12, 50, 5);
      if (contact) {
        ctx.fillStyle = '#ff4326';
        ctx.fillRect(396, 255 - contact * 2.05, 78, 13);
        ctx.font = '900 118px "Courier New", monospace';
        ctx.fillText(contact > 114 ? 'ROOF' : String(contact).padStart(3, '0'), 20, 200);
        ctx.font = '700 22px "Courier New", monospace';
        if (blink) ctx.fillText('EXTERIOR CONTACT', 24, 248);
      } else {
        ctx.fillStyle = '#9fb4d6';
        ctx.font = '700 26px "Courier New", monospace';
        ctx.fillText('NO LOAD', 24, 160);
      }
    }
    tex.needsUpdate = true;
  }

  private drawLiftSign(): void {
    const p = this.phase;
    let text = '114';
    if (p === 'climb') text = String(Math.max(74, Math.round(114 - this.t * 4)));
    else if (p === 'reveal' || p === 'roof') text = '74';
    else if (p === 'hand') text = `▲ ${Math.min(113, Math.round(74 + (this.t / LIFT_TIME) * 40))}`;
    else if (p === 'gone') text = '▼';
    if (text === this.liftSign.key) return;
    this.liftSign.key = text;
    const { ctx, tex } = this.liftSign;
    ctx.fillStyle = '#120706';
    ctx.fillRect(0, 0, 256, 72);
    ctx.fillStyle = '#ff6a3c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 52px "Courier New", monospace';
    ctx.fillText(text, 128, 40);
    tex.needsUpdate = true;
  }

  public update(dt: number, elapsed: number, o: TopFrame): void {
    this.lampPoints.visible = this.skyline.visible = o.here;
    if (this.phase !== 'idle') this.t += dt;
    this.noiseT = Math.max(0, this.noiseT - dt);
    this.struckT = Math.max(0, this.struckT - dt);
    this.runEvents();
    if (o.leads) this.lead(dt, o);
    this.runLures(dt);
    if (o.here) {
      this.drawScreen();
      this.drawLiftSign();
      this.runParticles(dt);
      this.swayV = (this.swayV - this.sway * 9 * dt) * Math.exp(-0.5 * dt);
      this.sway += this.swayV * dt;
      if (o.chandelier) o.chandelier.rotation.set(0.06 + this.sway * 0.5, 0, -0.14 + this.sway);
      this.boxLid.rotation.x = THREE.MathUtils.lerp(this.boxLid.rotation.x, this.lures.box >= FUSE ? -1.7 : 0, Math.min(1, dt * 6));
      this.box.visible = this.lures.box < FUSE + RINGS;
      this.espresso.visible = this.lures.coffee < FUSE + RINGS;
    }
    if (o.rig) {
      o.rig.root.visible = o.here && this.phase !== 'idle' && this.phase !== 'lamps';
      if (o.rig.root.visible) this.pose(dt, elapsed, o.rig, o);
    }
    if (o.mat) {
      o.mat.uniforms.uTime.value = elapsed;
      o.mat.uniforms.uGroundY.value = 40;
      o.mat.uniforms.uMistScale.value = 0.002;
      o.mat.uniforms.uBright.value = this.phase === 'reveal' ? 2.1 : 1.5;
      o.mat.uniforms.uAlert.value = this.noiseT > 0 ? 0.9 : 0.25;
      o.mat.uniforms.uCloseKill.value = 0.6;
    }
    if (o.me && o.here) this.judge(dt, o.me);
  }

  /** Things everybody hears at the same point on the clock. */
  private runEvents(): void {
    if (this.phase === 'lamps') {
      const lit = THREE.MathUtils.clamp(LAMPS - Math.floor((this.t - 1.2) / LAMP_GAP), 0, LAMPS);
      if (lit !== this.lampsLit) {
        this.lampsLit = lit;
        this.cb.onEvent('lamp', new V(0, 6, 24 + lit * 9.6), lit);
      }
    } else if (this.phase !== 'idle') this.lampsLit = 0;
    this.lampPoints.geometry.setDrawRange(0, this.lampsLit * 2);

    if (this.phase === 'climb') {
      while (this.hits < CLIMB_HITS.length && this.t >= CLIMB_HITS[this.hits]) {
        const p = (this.hits + 1) / CLIMB_HITS.length;
        this.cb.onEvent('climb', new V(this.hits % 2 ? 4 : -4, Y - 60 * (1 - p), NORTH - 2), p);
        this.shakeRoom(0.15 + p * 0.5);
        this.hits++;
        if (this.hits === CLIMB_HITS.length) this.cb.onEvent('hush');
      }
    } else if (this.phase === 'reveal') {
      const marks = [0.7, 1.5, 2.6, 8.4];
      while (this.hits < marks.length && this.t >= marks[this.hits]) {
        const z = this.side > 0 ? SOUTH : NORTH;
        const i = this.hits++;
        if (i < 2) {
          this.cb.onEvent('grip', new V(this.x + (i ? 4 : -4), Y + 1, z), i);
          this.shakeRoom(0.3);
        } else this.cb.onEvent(i === 2 ? 'face' : 'leave', new V(this.x, Y + 2, z));
      }
    } else if (this.phase === 'roof') {
      while (this.hits < 6 && this.t >= 0.6 + this.hits * 0.75) {
        const u = this.hits / 5;
        const at = new V(this.x + (this.hits % 2 ? 3 : -3), Y + 4.6, THREE.MathUtils.lerp(this.side > 0 ? SOUTH : NORTH, SOUTH, u));
        this.cb.onEvent('roof', at, u);
        this.shakeRoom(0.6, at);
        this.hits++;
      }
    }
  }

  private lead(dt: number, o: TopFrame): void {
    const someone = o.players[Math.floor(Math.random() * o.players.length)]?.pos;
    if (this.phase === 'lamps') {
      if (this.t > 1.2 + LAMPS * LAMP_GAP + 1.2 && !o.cabBusy) this.enter('climb');
    } else if (this.phase === 'climb') {
      const done = CLIMB_HITS[CLIMB_HITS.length - 1] + 2.2;
      if (this.t > done && (o.northViewed || this.t > done + 9)) {
        // It comes up at the window you are nearest to
        const p = someone ?? new V(0, Y, -41);
        this.side = p.z < -33 ? -1 : 1;
        // Square in a pane, so no window post crosses its eyes
        this.x = THREE.MathUtils.clamp(Math.round((p.x - 1.5) / 3) * 3 + 1.5, -4.5, 4.5);
        this.enter('reveal');
      }
    } else if (this.phase === 'reveal') {
      if (this.t > 9.2) this.enter('roof');
    } else if (this.phase === 'roof') {
      if (this.t > 6.4) this.enter('hand');
    } else if (this.phase === 'hand' || this.phase === 'lift') {
      if (this.phase === 'hand' && this.t >= LIFT_TIME) this.enter('lift');
      this.wander -= dt;
      const lure = LURE_IDS.find((k) => this.lures[k] >= FUSE && this.lures[k] < FUSE + RINGS + 1.6);
      if (lure) this.target.copy(LURES[lure]);
      else if (this.noiseT <= 0 && this.wander <= 0) {
        // Nothing to go on: pat about, somewhere in the direction of somebody, and once the lift is here, there
        this.wander = 4.6;
        if (this.phase === 'lift') this.target.set(4.6, 0, -30.4);
        else {
          const spots = [[-7.5, -25], [-7.8, -29.5], [7.2, -26.5], [7.4, -31], [5, -30], [1.4, -24.6], [-8, -33], [8.2, -35]];
          const near = spots
            .map((s) => ({ s, d: someone ? Math.hypot(s[0] - someone.x, s[1] - someone.z) : Math.random() * 9 }))
            .sort((a, b) => a.d - b.d);
          const pick = near[1 + Math.floor(Math.random() * 3)].s;
          this.target.set(pick[0], 0, pick[1]);
        }
      }
    }
  }

  private runLures(dt: number): void {
    for (const k of LURE_IDS) {
      const was = this.lures[k];
      if (was < 0) continue;
      const now = was + dt;
      this.lures[k] = now;
      const every = k === 'phone' ? 1.9 : k === 'coffee' ? 1.1 : 100;
      const beat = (v: number): number => Math.floor((v - FUSE) / every);
      if (now >= FUSE && now < FUSE + RINGS && (was < FUSE || beat(now) !== beat(was))) this.cb.onEvent(k, LURES[k].clone());
      if (was < FUSE + RINGS && now >= FUSE + RINGS) {
        this.cb.onEvent('broken', LURES[k].clone());
        this.shakeRoom(0.35, LURES[k]);
      }
    }
  }

  private runParticles(dt: number): void {
    const a = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      const y = a.getY(i);
      if (y < 0) continue;
      this.dustV[i] = Math.min(2.2, this.dustV[i] + dt * 3);
      a.setY(i, y - this.dustV[i] * dt);
    }
    a.needsUpdate = true;
    if (this.shardT >= 3) return;
    this.shardT += dt;
    const s = this.shards.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < s.count; i++) {
      if (s.getY(i) <= 0.03) continue;
      this.shardV[i * 3 + 1] -= 9.8 * dt;
      s.setXYZ(
        i,
        s.getX(i) + this.shardV[i * 3] * dt,
        Math.max(0.03, s.getY(i) + this.shardV[i * 3 + 1] * dt),
        s.getZ(i) + this.shardV[i * 3 + 2] * dt
      );
    }
    s.needsUpdate = true;
  }

  private arm(wrist: THREE.Vector3, pole: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3, curl: number): ArmGoal {
    return { wrist, pole, fingers, palm, curl };
  }

  private pose(dt: number, elapsed: number, rig: UncleanGiantRig, o: TopFrame): void {
    rig.root.scale.setScalar(1);
    rig.bodyPivot.position.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.fogShroud.visible = false;
    rig.viscera?.rotation.set(0.1, 0, 0);
    if (this.phase === 'climb' || this.phase === 'reveal' || this.phase === 'roof') this.poseOutside(elapsed, rig, o);
    else this.poseReaching(dt, elapsed, rig);
  }

  /** Hanging off the outside of the building by its hands. */
  private poseOutside(elapsed: number, rig: UncleanGiantRig, o: TopFrame): void {
    const out = this.side; // +1 south, -1 north
    const wall = out > 0 ? SOUTH : NORTH;
    const t = this.t;
    const reveal = this.phase === 'reveal';
    const roof = this.phase === 'roof';
    // Up over the sill, then up over the roof
    const rise = reveal ? THREE.MathUtils.smoothstep(t, 2.0, 4.6) : roof ? 1 : 0;
    const over = roof ? 1.5 + Math.pow(Math.min(1, t / 2.4), 2) * 34 : reveal ? THREE.MathUtils.smoothstep(t, 8.4, 9.2) * 1.5 : 0;
    const climb = this.phase === 'climb' ? -60 + (this.hits / CLIMB_HITS.length) * 44 : 0;
    let near = o.eye;
    for (const p of o.players) if (Math.abs(p.pos.x - this.x) + Math.abs(p.pos.z - wall) < Math.abs(near.x - this.x) + Math.abs(near.z - wall)) near = p.pos;
    const press = reveal ? THREE.MathUtils.smoothstep(t, 5, 8) * 0.5 : 0;
    rig.root.rotation.set(0, out > 0 ? 0 : Math.PI, 0);
    rig.torso?.rotation.set(-0.1, 0, Math.sin(elapsed * 0.7) * 0.03);
    rig.root.position.set(this.x, Y - 17.1 - (1 - rise) * 9 + over + climb, wall + out * (6.4 - press));
    rig.root.updateMatrixWorld(true);
    aimHead(rig, new V(near.x, near.y + 1.5, near.z), Math.sin(elapsed * 0.5) * 0.2, 0.5);
    for (const k of ['L', 'R'] as const) {
      const sx = (k === 'L' ? -1 : 1) * out;
      const from = k === 'L' ? 0.4 : 1.2;
      const grip = reveal ? THREE.MathUtils.smoothstep(t, from, from + 0.3) : roof ? 1 : 0;
      const wrist = new V(this.x + sx * 4.9, Y + 2.5 - (1 - grip) * 7 + over * 1.2 + climb, wall + out * (4.7 + (1 - grip) * 1.5));
      const tap = reveal && t > 4 ? Math.max(0, Math.sin(elapsed * 5 + (k === 'L' ? 0 : 2))) * 0.12 : 0;
      solveArm(rig, k, this.arm(wrist, new V(sx, -0.5, out * 0.6), new V(-sx * 0.12, -0.02, -out), new V(0, -1, 0), 0.26 - tap));
    }
  }

  /** One arm, in through the glass. It has the length to reach the lift. */
  private poseReaching(dt: number, elapsed: number, rig: UncleanGiantRig): void {
    const gone = this.phase === 'gone';
    const speed = gone ? 16 : this.noiseT > 0 ? 9.5 : 5.2;
    const tx = gone ? 3.9 : this.target.x;
    const tz = gone ? (this.t < 1.5 ? -33 : -18) : this.target.z;
    const lane = tx < -1.5 ? LANES.W : tx > 3 ? LANES.E : LANES.C;
    const w = this.wrist;
    const inLane = Math.abs(w.x - lane) < 3.4;
    const goal = new V();
    if (this.struckT > 1.2 && !gone) goal.set(w.x, 0, -16);
    // Out, along, and in again: it cannot reach through the TV wall
    else if (!inLane) goal.set(w.z < -22.5 ? w.x : lane, 0, -21.6);
    // The wrist stops a hand's length short, so it is the fingers that find you
    else goal.set(THREE.MathUtils.clamp(tx, lane - 3, lane + 3), 0, THREE.MathUtils.clamp(tz + 4.6, -34, -12));
    const dx = goal.x - w.x;
    const dz = goal.z - w.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const v = Math.min(d, speed * dt * (0.55 + 0.45 * Math.abs(Math.sin(elapsed * 1.7))));
      w.x += (dx / d) * v;
      w.z += (dz / d) * v;
    }
    // It walks on its fingertips
    this.tapT -= dt * (d > 0.3 ? 1.7 : 1);
    if (this.tapT <= 0 && w.z < -19) {
      this.tapT = 0.75;
      this.cb.onEvent(this.noiseT > 0 ? 'swipe' : 'tap', new V(w.x, Y + 0.2, w.z - 5));
    }
    const pat = Math.sin(elapsed * 4.2);
    w.y = Y + 2.55 + Math.abs(pat) * 0.18 + (this.noiseT > 0 ? Math.abs(Math.sin(elapsed * 9)) * 0.35 : 0);
    const sx = lane < 0 ? -1 : 1;
    // Shoulder outside, far enough back to leave the elbow room
    const shoulder = new V(w.x * 0.8 + lane * 0.2, Y + 3.0, Math.max(-19.5, w.z + 17.4));
    rig.root.rotation.set(0, 0, 0);
    rig.torso?.rotation.set(-0.06, 0, 0);
    rig.root.position.set(shoulder.x - 6.1, shoulder.y - 9.05, shoulder.z + 0.9);
    rig.root.updateMatrixWorld(true);
    aimHead(rig, new V(w.x, Y + 1, w.z), 0.4, 0.4, 0.5);
    const yaw = (tx - w.x) * 0.09 + Math.sin(elapsed * 1.3) * 0.22;
    solveArm(rig, 'R', this.arm(w.clone(), new V(sx, 0.05, 0), new V(yaw, 0.04 - Math.abs(pat) * 0.06, -1), new V(0, -1, 0), 0.12 + pat * 0.12));
    // The other one is holding on to the building
    solveArm(rig, 'L', this.arm(new V(shoulder.x - 11, Y + 6, SOUTH + 3.2), new V(-1, -0.4, 0.6), new V(0.1, 0.5, -1), new V(0, -0.6, -1), 0));
  }

  /** The middle of where its fingers are, on the floor. */
  public fingersAt(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.wrist.x, Y, this.wrist.z - 5.4);
  }

  private judge(dt: number, me: THREE.Vector3): void {
    if (!this.listening || this.struckT > 0 || Math.abs(me.y - Y) > 3) {
      this.moved = this.spoke = 0;
      return;
    }
    this.spoke = this.speaking ? this.spoke + dt : Math.max(0, this.spoke - dt * 0.4);
    if (this.phase === 'reveal') {
      if (this.t < 3.2 || this.t > 8.6) return;
      this.moved = this.feet > 0.12 ? this.moved + dt : Math.max(0, this.moved - dt * 0.5);
      if (this.moved > 0.45 || this.spoke > 1.4) this.strike(new V(this.x, Y, this.side > 0 ? SOUTH : NORTH));
      return;
    }
    const f = this.fingersAt();
    const d = Math.hypot(me.x - f.x, me.z - f.z);
    const inCab = me.x > 1.5 && me.x < 5.5 && me.z < -33.4 && me.z > -37.2;
    // Running carries. Walking carries a little way. Standing still does not carry at all.
    const carries = this.feet > 0.8 ? 30 : this.feet > 0.12 ? 6.2 : 0;
    this.moved = d < carries ? this.moved + dt : Math.max(0, this.moved - dt);
    if (this.moved > 0.35 || this.spoke > 1.2) {
      this.moved = this.spoke = 0;
      this.cb.onNoise(me.clone());
    }
    if (d < 2.5 && this.feet > 0.12 && !inCab) this.strike(f);
  }

  private strike(from: THREE.Vector3): void {
    this.strikes++;
    this.struckT = 4.2;
    this.moved = this.spoke = 0;
    this.cb.onCaught(this.strikes, from);
  }
}
