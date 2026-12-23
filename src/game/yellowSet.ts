import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { batchStatic } from '../engine/batchStatic';
import { BoxCollider } from './collision';
import { Placement, boxCollider, loadProps, propClone, propField, slab, speckle, surface, swatch } from './level';
import { crowdOf } from './yellowCast';
import { CELL, LIFT_COL, Maze, N, PANEL_H, X0, Z0, cellX, cellZ } from './yellowMaze';

/** Cab centre. Every floor hangs off the same shaft, doors to the +Z side. */
export const CAB = { x: X0 + (LIFT_COL + 0.5) * CELL, z: Z0 - 1.9, half: 1.7 };
export const FLOORS = { office: 0, safe: -40, deck: -90 } as const;
export type Floor = keyof typeof FLOORS;
/** Where the lift doors are, and where the floor beyond them begins. */
export const DOOR_Z = CAB.z + CAB.half;
export const LOBBY = { x: 9, z: 8 };
export const STATION = new THREE.Vector3(5.6, 0, 5.0);
/** Where the camera hangs when nobody is flying it. */
export const DOCK = new THREE.Vector3(5.6, 3.1, 1.6);
export const HALL_H = 4.2;

/** Fifty-four. */
export const ARCH = { x0: CAB.x - 12, x1: CAB.x + 12, z0: DOOR_Z, z1: DOOR_Z + 34 };
export const SAFE = new THREE.Vector3(CAB.x, FLOORS.safe, ARCH.z1 - 1.0);
/** Where the tall one stands. */
export const POST = { x: CAB.x, z: ARCH.z1 - 2.6 };
export const WALL_PHONE = new THREE.Vector3(CAB.x + 3.3, FLOORS.safe + 1.4, ARCH.z0 + 0.16);
export const CRATE = new THREE.Vector3(CAB.x - 3.3, FLOORS.safe, ARCH.z0 + 0.5);
const RACKS = [-9.2, -5.6, -2.2, 2.2, 5.6, 9.2];
const RACK_Z: Array<[number, number]> = [[4, 11], [13.4, 20.4], [22.8, 28.6]];

/** One-ten: their walkway, yours, and the platform where both of them stop. */
export const RUN = 84;
export const LANE = 0.95;
export const A_X = CAB.x;
export const B_X = CAB.x - 9;
export const PLAT = { x0: -6, x1: 11, z0: DOOR_Z + RUN, z1: DOOR_Z + RUN + 9 };
export const GLASS = { x: 2.5, z: PLAT.z1 + 0.3 };
export const SIDE = { x1: PLAT.x1 + 22, z: PLAT.z0 + 4.5, w: 2.6 };
export const EXIT = new THREE.Vector3(SIDE.x1 - 1, FLOORS.deck, SIDE.z);
export const ROW = 3;
/** Plates that have fallen out of your side, by row. Lane 0 is the +X edge. */
export const GONE: Record<number, number[]> = {
  3: [1], 5: [0, 1], 7: [2], 8: [2], 10: [0], 12: [1, 2], 13: [1], 16: [0, 1], 18: [1, 2], 20: [1], 22: [0, 1], 23: [0], 25: [1, 2],
};
/** Stretches, in metres along, where something stands between the two walkways. */
export const SCREENS: Array<[number, number]> = [[20, 27], [43, 51], [64, 70]];
export const laneX = (l: number): number => A_X + (1 - l) * LANE;
const VOID = 46;

const C = new THREE.Color();
const DARK = new THREE.MeshStandardMaterial({ color: 0x1c170d, roughness: 0.6, metalness: 0.5 });
DARK.userData.__cachedAsset = true;

/** Many copies of one prop that can be dealt out again. */
class Field {
  public readonly group = new THREE.Group();
  private parts: THREE.InstancedMesh[] = [];
  private at: Placement[] = [];

  constructor(private max: number) {}

  public attach(proto: THREE.Object3D): void {
    proto.updateMatrixWorld(true);
    proto.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const im = new THREE.InstancedMesh(m.geometry, m.material, this.max);
      im.userData.local = m.matrixWorld.clone();
      im.frustumCulled = false;
      im.receiveShadow = true;
      this.parts.push(im);
      this.group.add(im);
    });
    this.set(this.at);
  }

  public set(at: Placement[]): void {
    this.at = at;
    const d = new THREE.Object3D();
    const m = new THREE.Matrix4();
    const n = Math.min(at.length, this.max);
    for (const im of this.parts) {
      for (let i = 0; i < n; i++) {
        const p = at[i];
        d.position.set(p.x, p.y, p.z);
        d.rotation.set(0, p.yaw ?? 0, 0);
        d.updateMatrix();
        im.setMatrixAt(i, m.multiplyMatrices(d.matrix, im.userData.local as THREE.Matrix4));
        // Never quite the same green twice
        im.setColorAt(i, C.setScalar(0.72 + ((i * 37) % 17) / 45));
      }
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}

function label(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Everything in Yellow that is only a place. */
export class YellowSet {
  public readonly office = new THREE.Group();
  public readonly archive = new THREE.Group();
  public readonly deck = new THREE.Group();
  public readonly walls: Record<Floor, BoxCollider[]> = { office: [], safe: [], deck: [] };
  public readonly cab = new THREE.Group();
  public readonly cabDoors: THREE.Mesh[] = [];
  public readonly cabLight = new THREE.PointLight(0xffe2a0, 7, 8, 1.5);
  public readonly marks = new THREE.Group();
  public ownMark: THREE.Mesh | null = null;
  public readonly hallLights: THREE.PointLight[] = [];
  public readonly panelMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  public readonly archLights: THREE.PointLight[] = [];
  public shutter!: THREE.Mesh;
  public readonly beacon = new THREE.PointLight(0xffb040, 0, 15, 1.2);
  public readonly liftSign = new THREE.MeshBasicMaterial({ color: 0x3a2f1a });
  public readonly ringer = new THREE.Group();
  private ringLight = new THREE.PointLight(0xff4a26, 0, 13, 1.1);
  private ringBulb = new THREE.MeshBasicMaterial({ color: 0x40100a });
  public safeDoor: THREE.Object3D | null = null;
  public gun: THREE.Object3D | null = null;
  public readonly dialFace = new THREE.Group();
  /** Along the way out, for when there is one. */
  public readonly wayOut: THREE.PointLight[] = [];
  private wayBulb = new THREE.MeshBasicMaterial({ color: 0x2a1408 });

  private staticOffice = new THREE.Group();
  private staticArchive = new THREE.Group();
  private staticDeck = new THREE.Group();
  private panels = new Field(N * N * 2);
  private caps = new Field(N * N * 2);
  private desks = new Field(90);
  private chairs = new Field(90);
  private screens = new Field(90);
  private phones = new Field(90);
  private cabinets = new Field(90);

  private copyStage = new THREE.Group();
  private copyInterior = new THREE.Group();
  private copyDarkBacking: THREE.Mesh | null = null;
  private copyOfficeLight: THREE.PointLight | null = null;
  private copyRows: THREE.Group[] = [];
  private copyLampMats: THREE.MeshBasicMaterial[] = [];
  private copyWindowMat!: THREE.MeshBasicMaterial;
  private copyCrackMesh: THREE.Mesh | null = null;
  private seated: THREE.InstancedMesh[][] = [];
  private standing: THREE.InstancedMesh[][] = [];
  private risen = -1;
  private pane!: THREE.Mesh;
  private board = document.createElement('canvas');
  private boardTex = new THREE.CanvasTexture(this.board);

  constructor(scene: THREE.Scene) {
    scene.add(this.office, this.archive, this.deck);
    this.office.add(this.staticOffice);
    this.archive.add(this.staticArchive);
    this.deck.add(this.staticDeck);
    this.buildOffice();
    this.buildCab(scene);
    this.buildArchive();
    this.buildDeck();
    this.buildCopyStage();
    for (const g of [this.staticOffice, this.staticArchive, this.staticDeck]) batchStatic(g, {});
  }

  /** Put the partitions, and everybody's desk, where this floor plan says. */
  public lay(m: Maze): void {
    const at = m.panels();
    this.panels.set(at);
    this.caps.set(at);
    const desks: Placement[] = [];
    const chairs: Placement[] = [];
    const screens: Placement[] = [];
    const phones: Placement[] = [];
    const cabs: Placement[] = [];
    for (const d of m.desks()) {
      const x = cellX(d.cell);
      const z = cellZ(d.cell);
      const rx = Math.cos(d.yaw);
      const rz = -Math.sin(d.yaw);
      const p = (f: number, r: number, y: number, yaw = d.yaw): Placement => ({ x: x + d.dx * f + rx * r, y, z: z + d.dz * f + rz * r, yaw });
      desks.push(p(1.06, 0, 0));
      chairs.push(p(0.34, 0, 0));
      screens.push(p(1.1, -0.25, 0.75));
      phones.push(p(0.98, 0.48, 0.75, d.yaw + 0.3));
      if (d.cell % 3 === 0) cabs.push(p(1.05, 1.1, 0));
    }
    this.desks.set(desks);
    this.chairs.set(chairs);
    this.screens.set(screens);
    this.phones.set(phones);
    this.cabinets.set(cabs);
  }

  /** The telephone that is ringing, or nothing. */
  public ring(at: { x: number; z: number } | null, on: number): void {
    this.ringer.visible = at !== null;
    this.ringLight.intensity = at ? 26 * on : 0;
    this.ringBulb.color.setHex(0x40100a).lerp(C.setHex(0xff6038), on);
    if (at) this.ringer.position.set(at.x, 0, at.z);
  }

  private hallShell(): void {
    const s = this.staticOffice;
    const carpet = surface(swatch(64, 64, 1, speckle('#5d4f2b', ['#4a3d20', '#6f5f36', '#3d331c'], 1.2)));
    const wall = surface(swatch(64, 64, 2, (c, w, h, r) => {
      speckle('#8d7a45', ['#7c6b3b', '#9a864f'], 0.5)(c, w, h, r);
      c.fillStyle = 'rgba(50,38,14,0.5)';
      for (let i = 0; i < 9; i++) c.fillRect((r() * w) | 0, 0, 1 + ((r() * 3) | 0), 10 + r() * 44);
      c.fillStyle = '#4c3f20';
      c.fillRect(0, h - 5, w, 5);
    }));
    const ceil = surface(swatch(64, 64, 3, (c, w, h, r) => {
      speckle('#857648', ['#6f6239', '#94855a'], 0.8, 1)(c, w, h, r);
      c.strokeStyle = '#4d4325';
      c.strokeRect(0.5, 0.5, w, h);
      c.strokeRect(32.5, 0.5, 0, h);
      c.fillStyle = 'rgba(60,40,12,0.35)';
      c.beginPath();
      c.ellipse(16, 40, 9, 5, 0.6, 0, 7);
      c.fill();
    }));
    const W = N * CELL;
    const H = HALL_H;
    const zn = DOOR_Z + 0.1;
    s.add(slab(carpet, 0, -0.1, Z0 / 2, W + 0.6, 0.2, W + 0.6, 2), slab(ceil, 0, H + 0.1, Z0 / 2, W + 0.6, 0.2, W + 0.6, 2.4));
    s.add(slab(carpet, 0, -0.1, LOBBY.z / 2 + 0.15, LOBBY.x * 2, 0.2, LOBBY.z, 2), slab(ceil, 0, H + 0.1, LOBBY.z / 2 + 0.15, LOBBY.x * 2, 0.2, LOBBY.z, 2.4));
    const put = (x: number, z: number, sx: number, sz: number): void => {
      s.add(slab(wall, x, H / 2, z, sx, H, sz, H));
      this.walls.office.push(boxCollider(x, z, sx, sz, 0, H));
    };
    put(-W / 2 - 0.1, Z0 / 2, 0.2, W + 0.4);
    put(W / 2 + 0.1, Z0 / 2, 0.2, W + 0.4);
    const left = CAB.x - 1.7 + W / 2;
    put(-W / 2 + left / 2, zn, left, 0.2);
    const right = W / 2 - CAB.x - 1.7;
    put(W / 2 - right / 2, zn, right, 0.2);
    s.add(slab(wall, CAB.x, (H + 2.56) / 2, zn, 3.4, H - 2.56, 0.2, H));
    const wing = W / 2 - LOBBY.x;
    put(-W / 2 + wing / 2, 0.1, wing, 0.2);
    put(W / 2 - wing / 2, 0.1, wing, 0.2);
    put(-LOBBY.x - 0.1, LOBBY.z / 2, 0.2, LOBBY.z);
    put(LOBBY.x + 0.1, LOBBY.z / 2, 0.2, LOBBY.z);
    put(0, LOBBY.z + 0.1, LOBBY.x * 2 + 0.4, 0.2);

    const lamps: THREE.Vector3[] = [];
    for (let x = -18; x <= 18; x += 6) for (let z = -39; z <= 5; z += 6) if (z < 0 || Math.abs(x) < LOBBY.x) lamps.push(new THREE.Vector3(x, H - 0.02, z));
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.05, 0.5), this.panelMat, lamps.length);
    const m = new THREE.Matrix4();
    lamps.forEach((p, i) => {
      im.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      const base = (i * 7) % 5 === 0 ? 0.1 : (i * 3) % 7 === 0 ? 0.5 : 1;
      im.setColorAt(i, C.setScalar(base));
      if (Math.round(p.x / 6 + (p.z + 39) / 6) % 2 === 0) {
        const l = new THREE.PointLight(0xffdc86, 16, 15, 1.4);
        l.position.set(p.x, H - 0.7, p.z);
        l.userData.base = base > 0.3 ? 16 : 5;
        this.hallLights.push(l);
        this.office.add(l);
      }
    });
    im.computeBoundingSphere();
    this.office.add(im);

    // Letters over the floor, so you can at least know where you are lost
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        const tex = label(128, 48, (c) => {
          c.fillStyle = '#2b2413';
          c.fillRect(0, 0, 128, 48);
          c.strokeStyle = '#8d7a45';
          c.strokeRect(2, 2, 124, 44);
          c.fillStyle = '#d8c078';
          c.font = 'bold 30px Georgia';
          c.textAlign = 'center';
          c.fillText(`ROW ${'ABCD'[3 - j]}${i + 1}`, 64, 34);
        });
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissiveMap: tex, emissive: 0x9a8250 });
        const q = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.48, 0.05), mat);
        q.position.set(-15.75 + i * 10.5, 3.1, -36.75 + j * 10.5);
        s.add(q, slab(DARK, q.position.x, 3.78, q.position.z, 0.03, 0.9, 0.03));
      }
    }
  }

  private buildOffice(): void {
    this.hallShell();
    const s = this.staticOffice;
    const cloth = surface(swatch(64, 64, 14, (c, w, h, r) => {
      speckle('#6f7048', ['#5e5f3c', '#7f8055', '#54552f'], 1.1, 1)(c, w, h, r);
      c.fillStyle = 'rgba(30,26,10,0.35)';
      for (let i = 0; i < 4; i++) c.fillRect((r() * w) | 0, 20 + r() * 30, 3 + r() * 9, 2);
      c.fillStyle = '#3b3420';
      c.fillRect(0, h - 4, w, 4);
    }));
    const metal = new THREE.MeshStandardMaterial({ color: 0x4a4028, roughness: 0.5, metalness: 0.4 });
    const body = new THREE.Group();
    body.add(slab(cloth, 0, PANEL_H / 2 - 0.02, 0, CELL - 0.06, PANEL_H - 0.08, 0.07, 1.5));
    this.panels.attach(body);
    const trim = new THREE.Group();
    trim.add(slab(metal, 0, PANEL_H - 0.03, 0, CELL + 0.06, 0.06, 0.1), slab(metal, CELL / 2, PANEL_H / 2, 0, 0.09, PANEL_H, 0.11), slab(metal, -CELL / 2, PANEL_H / 2, 0, 0.09, PANEL_H, 0.11));
    this.caps.attach(trim);
    this.office.add(...[this.panels, this.caps, this.desks, this.chairs, this.screens, this.phones, this.cabinets].map((f) => f.group));

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), this.ringBulb);
    bulb.position.y = 2.62;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.85, 5), DARK);
    stem.position.y = 1.7;
    this.ringLight.position.y = 2.95;
    this.ringer.add(bulb, stem, this.ringLight);
    this.ringer.visible = false;
    this.office.add(this.ringer);

    const shutTex = swatch(32, 64, 5, (c, w, h, r) => {
      speckle('#524835', ['#403828', '#645842'], 0.8)(c, w, h, r);
      c.fillStyle = '#241f15';
      for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 2);
      c.fillStyle = '#8b7342';
      c.fillRect(0, h - 5, w, 5);
    });
    this.shutter = slab(surface(shutTex, { metalness: 0.35, roughness: 0.58 }), CAB.x, 1.28, DOOR_Z + 0.18, 3.4, 2.56, 0.08, 2.56);
    this.office.add(this.shutter);
    this.facade(this.office, CAB.x, 0, DOOR_Z + 0.22, '115');
    this.beacon.position.set(CAB.x, 3.7, Z0 + 2.4);
    this.office.add(this.beacon);
    this.liftSign.map = label(128, 42, (c) => {
      c.fillStyle = '#120c04';
      c.fillRect(0, 0, 128, 42);
      c.fillStyle = '#ffc45c';
      c.font = 'bold 32px Georgia';
      c.textAlign = 'center';
      c.fillText('LIFT', 64, 32);
    });
    for (const g of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.55), this.liftSign);
      sign.position.set(CAB.x, 3.35, Z0 + 1.6 + g * 0.05);
      sign.rotation.y = g > 0 ? 0 : Math.PI;
      this.office.add(sign);
    }
    s.add(slab(DARK, CAB.x, 3.35, Z0 + 1.6, 1.8, 0.63, 0.08));

    // Whoever ran the floor sat here and never had to walk it
    const olive = new THREE.MeshStandardMaterial({ color: 0x3d3a26, roughness: 0.6, metalness: 0.35 });
    const st = STATION;
    s.add(slab(olive, st.x, 0.42, st.z - 0.75, 2.6, 0.84, 0.7), slab(olive, st.x, 1.2, st.z - 0.98, 2.6, 0.75, 0.24));
    for (const o of [-0.85, 0, 0.85]) {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.5), new THREE.MeshBasicMaterial({ color: o === 0 ? 0xc9b06a : 0x4a4022 }));
      glass.position.set(st.x + o, 1.22, st.z - 0.855);
      s.add(glass);
    }
    this.walls.office.push(boxCollider(st.x, st.z - 0.8, 2.6, 0.8, 0, 1.55));
    const name = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 0.36),
      new THREE.MeshBasicMaterial({ map: label(256, 42, (c) => {
        c.fillStyle = '#1b160a';
        c.fillRect(0, 0, 256, 42);
        c.fillStyle = '#d9b45c';
        c.font = 'bold 26px Georgia';
        c.textAlign = 'center';
        c.fillText('OVERWATCH', 128, 31);
      }) })
    );
    name.position.set(st.x, 1.78, st.z - 0.84);
    s.add(name, slab(DARK, st.x, 1.78, st.z - 0.88, 2.3, 0.44, 0.06));
    const memo = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.36), new THREE.MeshStandardMaterial({ color: 0xe6d8ab, roughness: 0.92, emissive: 0x2a2412 }));
    memo.rotation.x = -Math.PI / 2;
    memo.position.set(-5.6, 0.77, 3.4);
    s.add(memo);
    this.walls.office.push(boxCollider(-5.6, 3.4, 1.5, 0.75, 0, 0.9));
  }

  /** Art-Deco brushed-bronze elevator doorway surround, semicircular floor dial & hall call button. */
  private facade(parent: THREE.Object3D, cx: number, floorY: number, zFace: number, floorText: string): void {
    const bronze = new THREE.MeshStandardMaterial({ color: 0x5d4b29, roughness: 0.38, metalness: 0.72 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb6924a, roughness: 0.30, metalness: 0.82 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x221d14, roughness: 0.62, metalness: 0.55 });
    const g = new THREE.Group();
    g.position.set(cx, floorY, zFace);
    parent.add(g);

    // Fluted bronze architrave jambs & heavy stepped Art-Deco lintel cornice
    for (const sx of [-1.72, 1.72]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.74, 0.22), bronze);
      jamb.position.set(sx, 1.37, 0.04);
      const flute = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.62, 0.25), brass);
      flute.position.set(sx - Math.sign(sx) * 0.06, 1.37, 0.05);
      g.add(jamb, flute);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(3.84, 0.30, 0.28), bronze);
    header.position.set(0, 2.66, 0.06);
    const headerTrim = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.06, 0.32), brass);
    headerTrim.position.set(0, 2.52, 0.08);
    g.add(header, headerTrim);

    // Grooved metal floor threshold plate
    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(3.48, 0.03, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x3b3428, roughness: 0.52, metalness: 0.68, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
    );
    sill.position.set(0, 0.015, 0.02);
    g.add(sill);

    // Illuminated semicircular Art-Deco floor indicator dial above the doors
    const dialC = document.createElement('canvas');
    dialC.width = 256;
    dialC.height = 96;
    const dctx = dialC.getContext('2d')!;
    dctx.fillStyle = '#1a140a';
    dctx.fillRect(0, 0, 256, 96);
    dctx.strokeStyle = '#c89e4c';
    dctx.lineWidth = 6;
    dctx.strokeRect(4, 4, 248, 88);
    dctx.fillStyle = '#ffd984';
    dctx.font = 'bold 46px Georgia, serif';
    dctx.textAlign = 'center';
    dctx.textBaseline = 'middle';
    dctx.fillText(`FL  ${floorText}`, 128, 50);
    const dialTex = new THREE.CanvasTexture(dialC);
    dialTex.magFilter = THREE.NearestFilter;
    dialTex.minFilter = THREE.NearestFilter;
    const dialBox = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.34, 0.08), darkMetal);
    dialBox.position.set(0, 2.66, 0.19);
    const dialFace = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.26), new THREE.MeshBasicMaterial({ map: dialTex }));
    dialFace.position.set(0, 2.66, 0.235);
    g.add(dialBox, dialFace);

    // Brass hall call-button plate on the right jamb
    const callPlate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.035), brass);
    callPlate.position.set(1.94, 1.24, 0.04);
    const callBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.04, 10), new THREE.MeshBasicMaterial({ color: 0xffc864 }));
    callBtn.rotation.x = Math.PI / 2;
    callBtn.position.set(1.94, 1.24, 0.062);
    g.add(callPlate, callBtn);
  }

  private buildCab(scene: THREE.Scene): void {
    // Rich 1950s Art-Deco Corporate Brass & Walnut Elevator Cab (replaces crude flat beige cube!)
    const floorTex = swatch(64, 64, 61, (c, w, h, r) => {
      speckle('#252017', ['#1b1710', '#312b1f'], 0.7)(c, w, h, r);
      c.fillStyle = '#3d3321';
      c.fillRect(0, 0, w / 2, h / 2);
      c.fillRect(w / 2, h / 2, w / 2, h / 2);
      c.strokeStyle = '#14110b';
      c.lineWidth = 1;
      c.strokeRect(0.5, 0.5, w / 2, h / 2);
      c.strokeRect(w / 2 + 0.5, h / 2 + 0.5, w / 2, h / 2);
    });
    const cabFloorMat = surface(floorTex, { roughness: 0.52, metalness: 0.15 });
    const walnutMat = surface(
      swatch(64, 64, 62, (c, w, h, r) => {
        speckle('#402818', ['#331e11', '#4d321f', '#2b180d'], 0.8)(c, w, h, r);
        c.fillStyle = 'rgba(20, 10, 4, 0.42)';
        for (let x = 0; x < w; x += 16) c.fillRect(x, 0, 2, h);
      }),
      { roughness: 0.48, metalness: 0.10 }
    );
    const bronzeWallMat = surface(
      swatch(64, 64, 63, (c, w, h, r) => {
        speckle('#5e4e33', ['#4f412a', '#6d5b3c'], 0.65)(c, w, h, r);
        c.fillStyle = '#332918';
        for (let x = 0; x < w; x += 8) c.fillRect(x, 0, 1, h);
      }),
      { metalness: 0.52, roughness: 0.46 }
    );
    const doorMat = surface(
      swatch(64, 64, 64, (c, w, h, r) => {
        speckle('#6c5a38', ['#5b4b2e', '#7e6a44'], 0.55)(c, w, h, r);
        c.strokeStyle = '#2d2415';
        c.lineWidth = 3;
        c.strokeRect(5, 5, w - 10, h - 10);
        c.strokeStyle = '#997f4c';
        c.lineWidth = 1;
        c.strokeRect(9, 9, w - 18, h - 18);
      }),
      { metalness: 0.62, roughness: 0.36 }
    );
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xb89348, roughness: 0.30, metalness: 0.82 });
    const darkBronzeMat = new THREE.MeshStandardMaterial({ color: 0x2c2417, roughness: 0.52, metalness: 0.62 });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x161410, roughness: 0.94 });

    const k = CAB.half;
    // Floor, Coffered Ceiling & Outer Shell Walls
    this.cab.add(
      slab(cabFloorMat, 0, -0.06, 0, k * 2, 0.12, k * 2, 0.85),
      slab(darkBronzeMat, 0, 2.58, 0, k * 2, 0.12, k * 2, 1.7),
      slab(bronzeWallMat, -k, 1.26, 0, 0.1, 2.6, k * 2, 1.4),
      slab(bronzeWallMat, k, 1.26, 0, 0.1, 2.6, k * 2, 1.4),
      slab(bronzeWallMat, 0, 1.26, -k, k * 2, 2.6, 0.1, 1.4)
    );
    // Lower Mahogany/Walnut Wainscot Panels + Brass Kickplates + Brass Chair Rail + Wrap-Around Handrails!
    const wIn = k - 0.062;
    this.cab.add(
      // Walnut wainscot panels (y = 0.08..1.08)
      slab(walnutMat, -wIn, 0.58, 0, 0.03, 1.0, k * 1.94, 1.2),
      slab(walnutMat, wIn, 0.58, 0, 0.03, 1.0, k * 1.94, 1.2),
      slab(walnutMat, 0, 0.58, -wIn, k * 1.94, 1.0, 0.03, 1.2),
      // Tarnished brass floor kickplates
      slab(brassMat, -wIn + 0.015, 0.06, 0, 0.02, 0.12, k * 1.94, 1),
      slab(brassMat, wIn - 0.015, 0.06, 0, 0.02, 0.12, k * 1.94, 1),
      slab(brassMat, 0, 0.06, -wIn + 0.015, k * 1.94, 0.12, 0.02, 1),
      // Brass chair rail molding at wainscot top (y = 1.09)
      slab(brassMat, -wIn + 0.02, 1.09, 0, 0.04, 0.055, k * 1.94, 1),
      slab(brassMat, wIn - 0.02, 1.09, 0, 0.04, 0.055, k * 1.94, 1),
      slab(brassMat, 0, 1.09, -wIn + 0.02, k * 1.94, 0.055, 0.04, 1),
      // Crown molding at ceiling perimeter (y = 2.48)
      slab(brassMat, -wIn + 0.02, 2.48, 0, 0.05, 0.07, k * 1.94, 1),
      slab(brassMat, wIn - 0.02, 2.48, 0, 0.05, 0.07, k * 1.94, 1),
      slab(brassMat, 0, 2.48, -wIn + 0.02, k * 1.94, 0.07, 0.05, 1)
    );
    // Cylindrical brushed-brass handrails along back & side walls (y = 0.94)
    const railBack = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, k * 1.72, 8), brassMat);
    railBack.rotation.z = Math.PI / 2;
    railBack.position.set(0, 0.94, -k + 0.14);
    this.cab.add(railBack);
    for (const sx of [-1, 1]) {
      const railSide = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, k * 1.56, 8), brassMat);
      railSide.rotation.x = Math.PI / 2;
      railSide.position.set(sx * (k - 0.14), 0.94, -0.06);
      this.cab.add(railSide);
    }

    // Paneled brushed-brass sliding elevator doors with vertical rubber safety edges & recessed trim
    for (const sgn of [-1, 1]) {
      const d = slab(doorMat, sgn * (k / 2), 1.26, k, k, 2.54, 0.07, 1.7);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.54, 0.085), rubberMat);
      bumper.position.set(-sgn * (k / 2 - 0.018), 0, 0);
      d.add(bumper);
      this.cabDoors.push(d);
      this.cab.add(d);
    }

    // Recessed Art-Deco ceiling frosted-glass luminaire framed by bronze lattice bars
    this.cabLight.position.set(0, 2.22, 0);
    const lampFrame = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.08, 1.32), darkBronzeMat);
    lampFrame.position.y = 2.51;
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.03, 1.14), new THREE.MeshBasicMaterial({ color: 0xffe4a0 }));
    bulb.position.y = 2.485;
    const barX = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.04, 0.04), brassMat);
    barX.position.y = 2.47;
    const barZ = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.20), brassMat);
    barZ.position.y = 2.47;
    this.cab.add(this.cabLight, lampFrame, bulb, barX, barZ);

    // Detailed recessed brass elevator control console (right wall near doors)
    const padFrame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 0.34), darkBronzeMat);
    padFrame.position.set(k - 0.08, 1.32, 0.62);
    const padPlate = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.70, 0.28), brassMat);
    padPlate.position.set(k - 0.105, 1.32, 0.62);
    const padGlow = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.22), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    padGlow.position.set(k - 0.115, 1.56, 0.62);
    this.cab.add(padFrame, padPlate, padGlow);
    // 3x2 tactile brass floor buttons + glowing active floor button + red emergency stop knob
    const btnOffMat = new THREE.MeshStandardMaterial({ color: 0x453924, roughness: 0.4, metalness: 0.7 });
    const btnLitMat = new THREE.MeshBasicMaterial({ color: 0xffbe4a });
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.03, 10), r === 1 && c === 0 ? btnLitMat : btnOffMat);
        b.rotation.z = Math.PI / 2;
        b.position.set(k - 0.12, 1.38 - r * 0.10, 0.56 + c * 0.12);
        this.cab.add(b);
      }
    }
    const eStop = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.045, 10), new THREE.MeshStandardMaterial({ color: 0x9e1f1c, roughness: 0.38 }));
    eStop.rotation.z = Math.PI / 2;
    eStop.position.set(k - 0.125, 1.04, 0.62);
    this.cab.add(eStop);
    this.cab.position.set(CAB.x, 0, CAB.z);
    scene.add(this.cab);

    // Greasy human silhouettes that bleed onto the cab walls after the pitch-black invisible crowd ride!
    const stain = (hat: boolean, seed: number): THREE.MeshBasicMaterial => {
      const tex = swatch(56, 128, seed, (c, w, h, r) => {
        c.clearRect(0, 0, w, h);
        const body = (grow: number, alpha: number): void => {
          c.fillStyle = `rgba(18,11,3,${alpha})`;
          c.beginPath();
          c.ellipse(28, 23, 7.5 + grow, 10.5 + grow, 0, 0, 7);
          c.fill();
          if (hat) {
            c.beginPath();
            c.ellipse(28, 15.5, 14 + grow, 2.4 + grow * 0.5, (r() - 0.5) * 0.12, 0, 7);
            c.ellipse(28, 11, 8 + grow, 6 + grow, 0, 0, 7);
            c.fill();
          }
          c.beginPath();
          c.moveTo(24 - grow, 32);
          c.lineTo(32 + grow, 32);
          c.quadraticCurveTo(44 + grow, 37, 46 + grow, 46);
          c.lineTo(48 + grow, 78);
          c.lineTo(43 + grow, 80);
          c.lineTo(41 + grow, 56);
          c.lineTo(42 + grow, 92);
          c.lineTo(37 + grow, 126);
          c.lineTo(19 - grow, 126);
          c.lineTo(14 - grow, 92);
          c.lineTo(15 - grow, 56);
          c.lineTo(13 - grow, 80);
          c.lineTo(8 - grow, 78);
          c.lineTo(10 - grow, 46);
          c.quadraticCurveTo(12 - grow, 37, 24 - grow, 32);
          c.fill();
        };
        body(3, 0.16);
        body(1.2, 0.26);
        body(-0.4, 0.42);
        for (let i = 0; i < 9; i++) {
          c.fillStyle = `rgba(18,11,3,${0.15 + r() * 0.3})`;
          c.fillRect(10 + ((r() * 36) | 0), 70 + ((r() * 20) | 0), 1, 20 + ((r() * 34) | 0));
        }
        const px = c.getImageData(0, 0, w, h);
        for (let i = 3; i < px.data.length; i += 4) {
          const y = ((i / 4) | 0) / w / h;
          px.data[i] *= (1 - (0.6 * Math.max(0, y - 0.55)) / 0.45) * (0.72 + r() * 0.28);
        }
        c.putImageData(px, 0, 0);
      });
      return new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -6,
      });
    };
    const mats = [stain(true, 31), stain(true, 32), stain(true, 33)];
    const geo = new THREE.PlaneGeometry(0.78, 1.82);
    const put = (m: THREE.Material, side: number, u: number, y = 0.93): THREE.Mesh => {
      const e = k - 0.095;
      const q = new THREE.Mesh(geo, m);
      q.position.set(side === 0 ? u : side === 1 ? -e : e, y, side === 0 ? -e : u);
      q.rotation.y = side === 0 ? 0 : side === 1 ? Math.PI / 2 : -Math.PI / 2;
      return q;
    };
    for (let i = 0; i < 10; i++) {
      const side = i < 4 ? 0 : i < 7 ? 1 : 2;
      const u = side === 0 ? [-1.2, -0.66, 0.66, 1.2][i] : -0.85 + ((i - 4) % 3) * 0.75;
      this.marks.add(put(mats[i % 3], side, u));
    }
    this.ownMark = put(stain(false, 34), 0, 0, 0.9);
    this.marks.visible = this.ownMark.visible = false;
    this.cab.add(this.marks, this.ownMark);
  }

  private buildArchive(): void {
    const s = this.staticArchive;
    const y = FLOORS.safe;
    const wall = surface(swatch(64, 64, 7, (c, w, h, r) => {
      speckle('#5b5232', ['#4b4328', '#6b613d'], 0.9)(c, w, h, r);
      c.fillStyle = 'rgba(20,16,6,0.55)';
      for (let i = 0; i < 5; i++) c.fillRect(0, (r() * h) | 0, w, 1);
    }));
    const tiles = surface(swatch(32, 32, 8, (c, w, h, r) => {
      speckle('#5e5532', ['#50482a', '#6d633c'], 0.8)(c, w, h, r);
      c.strokeStyle = '#2e2814';
      c.strokeRect(0.5, 0.5, w, h);
    }));
    const drawers = surface(swatch(64, 64, 17, (c, w, h, r) => {
      speckle('#5a5436', ['#4d482d', '#676040'], 0.7, 1)(c, w, h, r);
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 4; j++) {
          c.strokeStyle = '#1d190d';
          c.strokeRect(i * 32 + 1.5, j * 16 + 1.5, 29, 13);
          c.fillStyle = r() < 0.12 ? '#0c0a05' : '#b9a86e';
          c.fillRect(i * 32 + 10, j * 16 + 4, 12, 3);
          c.fillStyle = '#2a2514';
          c.fillRect(i * 32 + 12, j * 16 + 9, 8, 2);
        }
      }
    }), { metalness: 0.25, roughness: 0.6 });
    const w = ARCH.x1 - ARCH.x0;
    const d = ARCH.z1 - ARCH.z0;
    const cz = (ARCH.z0 + ARCH.z1) / 2;
    const H = 3.1;
    s.add(slab(tiles, CAB.x, y - 0.1, cz, w, 0.2, d, 0.8), slab(wall, CAB.x, y + H + 0.1, cz, w, 0.2, d, 2.5));
    const put = (m: THREE.Material, x: number, z: number, sx: number, sz: number, h: number, tile: number): void => {
      s.add(slab(m, x, y + h / 2, z, sx, h, sz, tile));
      this.walls.safe.push(boxCollider(x, z, sx, sz, y, y + h));
    };
    put(wall, ARCH.x0 - 0.1, cz, 0.2, d, H, 2.5);
    put(wall, ARCH.x1 + 0.1, cz, 0.2, d, H, 2.5);
    put(wall, CAB.x, ARCH.z1 + 0.1, w, 0.2, H, 2.5);
    for (const g of [-1, 1]) put(wall, CAB.x + g * (w / 4 + 0.85), ARCH.z0 - 0.02, w / 2 - 1.7, 0.2, H, 2.5);
    s.add(slab(wall, CAB.x, y + 2.83, ARCH.z0 - 0.02, 3.4, 0.54, 0.2, 2.5));
    for (const x of RACKS) for (const [a, b] of RACK_Z) put(drawers, CAB.x + x, ARCH.z0 + (a + b) / 2, 1.1, b - a, 2.5, 1.25);
    this.facade(s, CAB.x, y, ARCH.z0 + 0.1, '-54');
    const lamp = new THREE.MeshBasicMaterial({ color: 0xd8b060 });
    for (const [x, z, k] of [[0, 2.2, 8], [-3.9, 12.2, 6], [3.9, 12.2, 6], [0, 21.6, 6], [-10.6, 21.6, 5], [10.6, 21.6, 5], [0, 31.2, 9]]) {
      const l = new THREE.PointLight(0xffcf70, k, 14, 1.35);
      l.position.set(CAB.x + x, y + 2.7, ARCH.z0 + z);
      l.userData.base = k;
      this.archLights.push(l);
      this.archive.add(l);
      s.add(slab(lamp, CAB.x + x, y + H - 0.03, ARCH.z0 + z, 0.9, 0.05, 0.2));
    }
    this.walls.safe.push(boxCollider(SAFE.x, SAFE.z + 0.2, 0.95, 1.1, y, y + 1.4));
    s.add(slab(DARK, WALL_PHONE.x, WALL_PHONE.y, WALL_PHONE.z, 0.34, 0.6, 0.1));
    const crate = new THREE.MeshStandardMaterial({ color: 0x3b3324, roughness: 0.9 });
    s.add(slab(crate, CRATE.x, y + 0.4, CRATE.z, 0.6, 0.8, 0.6));
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.026, 0.27), new THREE.MeshStandardMaterial({ color: 0x8a5a30, emissive: 0x1a0e04 }));
    book.position.set(CRATE.x, y + 0.815, CRATE.z);
    book.rotation.y = 0.3;
    s.add(book);
    this.walls.safe.push(boxCollider(CRATE.x, CRATE.z, 0.6, 0.6, y, y + 0.85));
    // The dial, big enough to read
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.05, 20), new THREE.MeshStandardMaterial({ color: 0xb49a58, metalness: 0.7, roughness: 0.35 }));
    ring.rotation.x = Math.PI / 2;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.09, 0.02), DARK);
    tick.position.set(0, 0.07, -0.03);
    this.dialFace.add(ring, tick);
    this.dialFace.position.set(SAFE.x - 0.05, y + 0.72, SAFE.z - 0.42);
    this.archive.add(this.dialFace);
  }

  private buildDeck(): void {
    const y = FLOORS.deck;
    const s = this.staticDeck;
    const grate = surface(swatch(32, 32, 9, (c, w, h) => {
      c.fillStyle = '#14110a';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#8a7a4a';
      for (let i = 0; i < w; i += 4) c.fillRect(i, 0, 1, h);
      for (let i = 0; i < h; i += 8) c.fillRect(0, i, w, 2);
      c.fillStyle = '#b09a58';
      c.fillRect(0, 0, w, 1);
      c.fillRect(0, 0, 1, h);
    }), { metalness: 0.2 });
    const rail = surface(swatch(8, 8, 10, speckle('#8b7433', ['#5a4a20'], 0.6)));
    const rust = surface(swatch(64, 64, 19, (c, w, h, r) => {
      speckle('#4a3c1e', ['#392d15', '#5c4b26', '#2a200e'], 1.1)(c, w, h, r);
      c.fillStyle = '#1c150a';
      for (let i = 0; i < 4; i++) c.fillRect(0, i * 16, w, 2);
    }), { metalness: 0.4, roughness: 0.7 });
    for (let r = 0; r < RUN / ROW; r++) {
      for (let l = 0; l < 3; l++) {
        if (GONE[r]?.includes(l)) continue;
        s.add(slab(grate, laneX(l), y - 0.05, DOOR_Z + (r + 0.5) * ROW, LANE - 0.03, 0.1, ROW - 0.04, 0.95));
      }
      s.add(slab(rail, A_X, y - 0.16, DOOR_Z + r * ROW, LANE * 3, 0.1, 0.12, 1));
    }
    const rails = (x: number, z: number, sx: number, sz: number): void => {
      for (const h of [0.55, 1.05]) s.add(slab(rail, x, y + h, z, Math.max(sx, 0.05), 0.05, Math.max(sz, 0.05), 1));
    };
    for (const g of [-1, 1]) {
      const x = A_X + g * LANE * 1.5;
      rails(x, DOOR_Z + RUN / 2, 0, RUN);
      for (let z = 0; z <= RUN; z += 6) s.add(slab(rail, x, y + 0.5, DOOR_Z + z, 0.07, 1.1, 0.07, 1));
      rails(B_X + g * 0.75, DOOR_Z + RUN / 2, 0, RUN);
    }
    s.add(slab(grate, B_X, y - 0.05, DOOR_Z + RUN / 2, 1.5, 0.1, RUN, 0.95));
    for (const [a, b] of SCREENS) {
      const x = A_X - LANE * 1.5 - 0.45;
      s.add(slab(rust, x, y + 1.2, DOOR_Z + (a + b) / 2, 0.5, 3.4, b - a, 2));
      this.walls.deck.push(boxCollider(x, DOOR_Z + (a + b) / 2, 0.5, b - a, y - 1, y + 2.9));
    }
    const pw = PLAT.x1 - PLAT.x0;
    const pz = (PLAT.z0 + PLAT.z1) / 2;
    s.add(slab(grate, (PLAT.x0 + PLAT.x1) / 2, y - 0.05, pz, pw, 0.1, 9, 0.95));
    s.add(slab(grate, (PLAT.x1 + SIDE.x1) / 2, y - 0.05, SIDE.z, SIDE.x1 - PLAT.x1, 0.1, SIDE.w, 0.95));
    for (const g of [-1, 1]) rails((PLAT.x1 + SIDE.x1) / 2, SIDE.z + (g * SIDE.w) / 2, SIDE.x1 - PLAT.x1, 0);
    rails(PLAT.x0, pz, 0, 9);
    for (const g of [-1, 1]) rails(PLAT.x1, SIDE.z + g * (SIDE.w / 2 + 1.6), 0, 3.2);
    const span = (a: number, b: number): void => rails((a + b) / 2, PLAT.z0, b - a, 0);
    span(PLAT.x0, B_X - 0.75);
    span(B_X + 0.75, A_X - LANE * 1.5);
    span(A_X + LANE * 1.5, PLAT.x1);
    const bulb = new THREE.MeshBasicMaterial({ color: 0xffd68a });
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffc860, 9, 15, 1.4);
      l.position.set(A_X + 1.9, y + 2.4, DOOR_Z + 6 + i * 15);
      const k = new THREE.PointLight(0xd8a040, 5, 12, 1.4);
      k.position.set(B_X - 1.2, y + 2.4, DOOR_Z + 12 + i * 15);
      this.deck.add(l, k);
      s.add(slab(rail, A_X + 1.9, y + 1.1, l.position.z, 0.08, 2.4, 0.08, 1), slab(bulb, A_X + 1.9, y + 2.32, l.position.z, 0.2, 0.12, 0.2));
    }
    [GLASS.x, PLAT.x1 + 1, PLAT.x1 + 8, PLAT.x1 + 15].forEach((x, i) => {
      const l = new THREE.PointLight(i ? 0xff9a3c : 0xff5a28, 0, 17, 1.2);
      l.position.set(x, y + 3.1, i ? SIDE.z + SIDE.w / 2 + 0.2 : GLASS.z - 1.2);
      this.wayOut.push(l);
      this.deck.add(l);
      if (i) s.add(slab(rail, x, y + 1.5, SIDE.z + SIDE.w / 2 + 0.3, 0.08, 3, 0.08, 1), slab(this.wayBulb, x, y + 3, SIDE.z + SIDE.w / 2 + 0.3, 0.26, 0.16, 0.26));
    });
    this.facade(this.deck, CAB.x, y, DOOR_Z + 0.04, '-110');
  }

  /** The glass at the end, and the same office on the far side of it. */
  private buildCopyStage(): void {
    const y = FLOORS.deck;
    const wx = GLASS.x;
    const zGlass = GLASS.z;
    const floorY = y + 0.42;
    // Fog-enabled industrial dark bulkhead facade around the observation window (NO bright floating billboard in the mist!)
    const darkBulkhead = new THREE.MeshStandardMaterial({ color: 0x18140c, roughness: 0.92, metalness: 0.25, fog: true });
    const frame = new THREE.Group();
    const addBox = (w: number, h: number, d: number, x: number, yc: number, z: number, m: THREE.Material = darkBulkhead): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, yc, z);
      frame.add(mesh);
      return mesh;
    };
    addBox(12.2, 1.4, 0.75, wx, y - 0.15, zGlass);
    addBox(12.2, 1.4, 0.75, wx, y + 6.4, zGlass);
    addBox(1.2, 7.6, 0.75, wx - 5.45, y + 3.15, zGlass);
    addBox(1.2, 7.6, 0.75, wx + 5.45, y + 3.15, zGlass);
    addBox(0.09, 5.2, 0.12, wx - 1.65, y + 3.15, zGlass + 0.02);
    addBox(0.09, 5.2, 0.12, wx + 1.65, y + 3.15, zGlass + 0.02);
    // Dark exterior shell backing so from 60m away on the gantry it looms as a dark shadowed monolith until reveal,
    // then hides cleanly in startReveal() so the copies & reflection behind the glass are 100% unobstructed!
    this.copyDarkBacking = addBox(12.2, 7.6, 0.35, wx, y + 3.15, zGlass + 0.55);
    this.copyStage.add(frame);

    // Window pane starts dark & fog-affected until startReveal() snaps the copy office lights ON!
    this.copyWindowMat = new THREE.MeshBasicMaterial({ color: 0x2a2110, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 5.2), this.copyWindowMat);
    glass.position.set(wx, y + 3.15, zGlass + 0.03);
    this.pane = glass;
    this.copyStage.add(glass);

    // Spiderweb fracture overlay on the glass (snaps visible on gunshot OR cracks progressively if your double pounds on it!)
    {
      const crackC = document.createElement('canvas');
      crackC.width = 256;
      crackC.height = 256;
      const cctx = crackC.getContext('2d')!;
      cctx.clearRect(0, 0, 256, 256);
      cctx.strokeStyle = 'rgba(245, 240, 224, 0.92)';
      const cx = 128, cy = 128;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.09;
        const len = 48 + ((i * 37) % 74);
        cctx.lineWidth = i % 3 === 0 ? 2.2 : 1.2;
        cctx.beginPath();
        cctx.moveTo(cx, cy);
        const mx = cx + Math.cos(a + 0.08) * (len * 0.55);
        const my = cy + Math.sin(a + 0.08) * (len * 0.55);
        cctx.lineTo(mx, my);
        cctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        cctx.stroke();
      }
      for (const rad of [18, 38, 66]) {
        cctx.lineWidth = 1.2;
        cctx.beginPath();
        cctx.arc(cx, cy, rad, 0, Math.PI * 2);
        cctx.stroke();
      }
      cctx.fillStyle = 'rgba(255, 250, 232, 0.95)';
      cctx.beginPath();
      cctx.arc(cx, cy, 5, 0, Math.PI * 2);
      cctx.fill();
      const crackTex = new THREE.CanvasTexture(crackC);
      const crackMat = new THREE.MeshBasicMaterial({
        map: crackTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const crackMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1), crackMat);
      crackMesh.position.set(wx, y + 1.95, zGlass - 0.06);
      crackMesh.renderOrder = 4;
      crackMesh.visible = false;
      this.copyCrackMesh = crackMesh;
      this.copyStage.add(crackMesh);
    }

    // Copy office interior hidden until startReveal() so it NEVER floats as a bright tan billboard 60m away!
    this.copyInterior.visible = false;
    this.copyStage.add(this.copyInterior);
    const shell = new THREE.MeshBasicMaterial({ color: 0x6b5424, fog: false });
    const shellDark = new THREE.MeshBasicMaterial({ color: 0x8d6d2c, fog: false });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 22), shell);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(wx, floorY, zGlass + 11.05);
    this.copyInterior.add(floor);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(24, 7.5), shellDark);
    back.position.set(wx, floorY + 3.2, zGlass + 21.65);
    this.copyInterior.add(back);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(22, 0.14), new THREE.MeshBasicMaterial({ color: 0xc29338, fog: false }));
    strip.position.set(wx, floorY + 4.9, zGlass + 21.55);
    this.copyInterior.add(strip);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(22, 7.5), shellDark);
      side.rotation.y = sx * Math.PI * 0.5;
      side.position.set(wx + sx * 12, floorY + 3.2, zGlass + 11.05);
      this.copyInterior.add(side);
    }
    const copyOfficeLight = new THREE.PointLight(0xffd880, 0, 24, 1.2);
    copyOfficeLight.position.set(wx, floorY + 3.6, zGlass + 4.5);
    this.copyOfficeLight = copyOfficeLight;
    this.copyInterior.add(copyOfficeLight);

    const screenMat = new THREE.MeshBasicMaterial({ color: 0xe6bb54, fog: false });
    const deskMat = new THREE.MeshBasicMaterial({ color: 0x261d0d, fog: false });
    const geoDesk = new THREE.BoxGeometry(2.05, 0.08, 0.9);
    const geoLeg = new THREE.BoxGeometry(0.08, 0.82, 0.08);
    const geoScreen = new THREE.BoxGeometry(0.64, 0.42, 0.05);
    const cols = [-7.6, -3.8, 0.0, 3.8, 7.6].map((o) => wx + o);
    const rowsZ = [1.9, 5.0, 8.4, 12.2].map((o) => zGlass + o);
    for (let r = 0; r < rowsZ.length; r++) {
      const row = new THREE.Group();
      row.visible = false;
      const rz = rowsZ[r];
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x181308, fog: false });
      this.copyLampMats.push(lampMat);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.12, 0.42), lampMat);
      lamp.position.set(wx, floorY + 4.55, rz + 0.75);
      row.add(lamp);
      for (const cx of cols) {
        const desk = new THREE.Mesh(geoDesk, deskMat);
        desk.position.set(cx, floorY + 0.84, rz + 0.12);
        const legA = new THREE.Mesh(geoLeg, deskMat);
        legA.position.set(cx - 0.86, floorY + 0.42, rz + 0.12);
        const legB = new THREE.Mesh(geoLeg, deskMat);
        legB.position.set(cx + 0.86, floorY + 0.42, rz + 0.12);
        const screen = new THREE.Mesh(geoScreen, screenMat);
        screen.position.set(cx + 0.62, floorY + 1.2, rz - 0.1);
        row.add(desk, legA, legB, screen);
      }
      this.copyRows.push(row);
      this.copyStage.add(row);
    }
    this.board.width = 512;
    this.board.height = 96;
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.5), new THREE.MeshBasicMaterial({ map: this.boardTex, fog: false }));
    sign.position.set(wx, y + 6.35, zGlass - 0.4);
    sign.rotation.y = Math.PI;
    this.copyStage.add(sign);
    this.attendance(0, 0, 614);
    rowsZ.forEach((rz, r) => {
      // One desk in the front row has nobody at it yet
      const at = cols.filter((_, i) => r > 0 || i !== 2).map((x) => ({ x, y: floorY, z: rz + 0.72, yaw: Math.PI }));
      void Promise.all([crowdOf(at, 'Sit', 0.13), crowdOf(at, 'Idle', 0.13)]).then(([sit, stand]) => {
        this.seated[r] = sit;
        this.standing[r] = stand;
        for (const m of [...sit, ...stand]) {
          (m.material as THREE.MeshStandardMaterial).fog = false;
          this.copyRows[r].add(m);
        }
        this.rise(this.risen);
      });
    });
    this.glassReset();
    this.deck.add(this.copyStage);
  }

  /** What it says over the glass. */
  public attendance(present: number, absent: number, still: number): void {
    const c = this.board.getContext('2d')!;
    c.fillStyle = '#100c05';
    c.fillRect(0, 0, 512, 96);
    c.strokeStyle = '#8a7238';
    c.lineWidth = 4;
    c.strokeRect(4, 4, 504, 88);
    c.fillStyle = '#ffce6a';
    c.font = 'bold 23px Georgia';
    c.textAlign = 'center';
    ([['PRESENT', present], ['ABSENT', absent], ['STILL HERE', still]] as const).forEach(([k, v], i) => {
      c.fillText(k, 92 + i * 165, 40);
      c.fillText(String(v), 92 + i * 165, 74);
    });
    this.boardTex.needsUpdate = true;
  }

  public glassReset(): void {
    this.glassLight(0);
    this.copyInterior.visible = false;
    if (this.copyDarkBacking) this.copyDarkBacking.visible = true;
    this.crack(0);
    this.lead(0);
    this.pane.visible = true;
    this.copyWindowMat.opacity = 0.88;
    this.copyWindowMat.color.setHex(0x2a2110);
    this.rise(-1);
  }

  /** The room behind the glass, a row of lamps at a time. */
  public glassLight(rows: number): void {
    if (rows > 0) {
      this.copyInterior.visible = true;
      if (this.copyDarkBacking) this.copyDarkBacking.visible = false;
      this.copyWindowMat.opacity = 0.006;
      this.copyWindowMat.color.setHex(0xffd98a);
    }
    if (this.copyOfficeLight) this.copyOfficeLight.intensity = rows * 5;
    this.copyRows.forEach((r, i) => {
      r.visible = i < rows;
      this.copyLampMats[i].color.setHex(i < rows ? 0xffdc86 : 0x181308);
    });
  }

  /** Everybody up to and including this row is on their feet. */
  public rise(row: number): void {
    this.risen = row;
    this.seated.forEach((ms, r) => ms.forEach((m) => (m.visible = r > row)));
    this.standing.forEach((ms, r) => ms.forEach((m) => (m.visible = r <= row)));
  }

  public crack(k: number): void {
    if (!this.copyCrackMesh) return;
    this.copyCrackMesh.visible = k > 0;
    (this.copyCrackMesh.material as THREE.MeshBasicMaterial).opacity = k;
    this.copyCrackMesh.scale.setScalar(0.7 + k * 1.6);
  }

  public lead(on: number): void {
    this.wayOut.forEach((l, i) => (l.intensity = on * (i ? 24 : 40)));
    this.wayBulb.color.setHex(0x2a1408).lerp(C.setHex(0xffb050), on);
  }

  /** The glass is gone, and so is whoever was sitting behind it. */
  public shatter(): void {
    this.glassLight(0);
    this.crack(0);
    this.pane.visible = false;
    this.copyInterior.visible = true;
    if (this.copyDarkBacking) this.copyDarkBacking.visible = false;
  }

  public async furnish(): Promise<void> {
    const src = await loadProps();
    this.desks.attach(propClone(src, 'P_Desk'));
    this.chairs.attach(propClone(src, 'P_Chair'));
    this.screens.attach(propClone(src, 'P_Terminal'));
    this.phones.attach(propClone(src, 'P_Phone'));
    this.cabinets.attach(propClone(src, 'P_Cabinet'));
    this.office.add(
      propField(src, 'P_Desk', [{ x: -5.6, y: 0, z: 3.4 }]),
      propField(src, 'P_Chair', [{ x: STATION.x, y: 0, z: STATION.z + 0.35 }, { x: -5.2, y: 0, z: 4.2, yaw: 0.6 }]),
      propField(src, 'P_Cabinet', [0, 0.5, 1].map((o) => ({ x: -8.6, y: 0, z: 1.2 + o * 1.1, yaw: Math.PI / 2 }))),
      propField(src, 'P_Cooler', [{ x: -8.6, y: 0, z: 6 }, { x: 2.6, y: 0, z: 7.6 }])
    );
    const donut = propClone(src, 'P_Donut');
    donut.position.set(-5.05, 0.755, 3.5);
    this.office.add(donut);

    const y = FLOORS.safe;
    const safe = propClone(src, 'P_Safe');
    safe.position.set(SAFE.x, y, SAFE.z);
    safe.rotation.y = Math.PI;
    const door = propClone(src, 'P_SafeDoor');
    door.position.set(SAFE.x + 0.36, y + 0.55, SAFE.z - 0.3);
    door.rotation.y = Math.PI;
    this.safeDoor = door;
    const phone = propClone(src, 'P_Phone');
    phone.position.set(WALL_PHONE.x, WALL_PHONE.y - 0.05, WALL_PHONE.z + 0.08);
    phone.rotation.x = Math.PI / 2;
    this.archive.add(safe, door, phone);

    const tanks: Placement[] = [];
    const broken: Placement[] = [];
    const base = FLOORS.deck - VOID;
    for (let ix = -9; ix <= 9; ix++) {
      for (let iz = -10; iz <= 12; iz++) {
        const h = Math.abs(Math.sin(ix * 12.9 + iz * 78.2) * 43758.5) % 1;
        (h < 0.6 ? broken : tanks).push({ x: ix * 8.8, y: base, z: iz * 8.8 + 8, scale: 1.7, roll: h < 0.22 ? 0.5 + h : 0, yaw: h * 6 });
      }
    }
    this.deck.add(propField(src, 'P_Tank', [...tanks, ...broken]));
    const lit = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.42, 1.42, 5.8, 8), new THREE.MeshBasicMaterial({ color: 0xa47a1c }), tanks.length);
    const m = new THREE.Matrix4();
    tanks.forEach((p, i) => lit.setMatrixAt(i, m.makeTranslation(p.x, p.y + 5.4, p.z)));
    lit.computeBoundingSphere();
    const mud = surface(swatch(64, 64, 11, speckle('#3a3014', ['#2a220d', '#4d401d'], 1)));
    mud.map!.repeat.set(40, 40);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mud);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = base;
    this.deck.add(lit, ground);

    const gun = await loadGLBModel('./models/strange_revolver.glb', true);
    gun.position.set(SAFE.x - 0.08, y + 0.56, SAFE.z - 0.1);
    gun.rotation.set(0, Math.PI * 0.45, Math.PI * 0.5);
    gun.scale.setScalar(1.35);
    this.gun = gun;
    this.archive.add(gun);
  }
}
