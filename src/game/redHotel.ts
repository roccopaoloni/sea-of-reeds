import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { BoxCollider } from './collision';
import { Placement, boxCollider, propClone, slab, speckle, surface, swatch } from './level';

/**
 * The men's hotel. Everything is laid along -Z from the round room:
 *
 *   discs (0,0,0) -> night desk -> 38 cubicles -> landing with five rooms -> stairs -> lobby -> street
 *
 * The stairs are a square spiral that goes down seven floors in a building that had three.
 */
export const DRUM_R = 9;
export const DRUM_H = 24;
export const HALL = { door: -9, desk: -11.4, beds: -14, pitch: 1.9, rows: 19, end: -53.5, half: 1.3, outer: 3.8, high: 3.3 };
export const BEDS_END = HALL.beds - HALL.pitch * HALL.rows;
export const LAND = { x: 4, z0: -53.7, z1: -62, high: 3 };
export const GATE = new THREE.Vector3(2, 0, LAND.z1);
export const STAIR = { x: 3.95, z: -69, half: 2.6, core: 1.3, floor: 3.6, revs: 7 };
export const LOW = -STAIR.floor * STAIR.revs;
export const LOBBY = { x0: -5.5, x1: STAIR.x - STAIR.half, z0: -70.1, z1: -65.1 };
export const STREET_DOOR = new THREE.Vector3(LOBBY.x0, LOW, -67.4);
export const MIRROR = new THREE.Vector3(-23, LOW, -67.4);
export const STREET = { x0: -27, x1: LOBBY.x0 - 0.2, z0: -90, z1: -45 };

export interface Room {
  /** Door centre on the landing side. */
  door: THREE.Vector3;
  /** Points out of the room, into the landing. */
  out: THREE.Vector3;
  box: { x0: number; x1: number; z0: number; z1: number };
  spawn: THREE.Vector3;
}

const side = (s: number, z: number): Room => ({
  door: new THREE.Vector3(s * LAND.x, 0, z),
  out: new THREE.Vector3(-s, 0, 0),
  box: { x0: s > 0 ? LAND.x + 0.2 : -LAND.x - 3.6, x1: s > 0 ? LAND.x + 3.6 : -LAND.x - 0.2, z0: z - 1.65, z1: z + 1.65 },
  spawn: new THREE.Vector3(s * (LAND.x + 1.3), 0, z),
});
export const ROOMS: Room[] = [
  side(-1, -56.0),
  side(-1, -60.0),
  side(1, -56.0),
  side(1, -60.0),
  {
    door: new THREE.Vector3(-1.7, 0, LAND.z1),
    out: new THREE.Vector3(0, 0, 1),
    box: { x0: -3.35, x1: -0.05, z0: LAND.z1 - 3.6, z1: LAND.z1 - 0.2 },
    spawn: new THREE.Vector3(-1.7, 0, LAND.z1 - 1.3),
  },
];

export interface Bed {
  n: number;
  s: 1 | -1;
  z: number;
  cot: THREE.Vector3;
}
/** 1..38, odd on the left. 38 is yours. */
export const BEDS: Bed[] = Array.from({ length: 38 }, (_, i) => {
  const s = i % 2 ? 1 : -1;
  const z = HALL.beds - HALL.pitch * (Math.floor(i / 2) + 0.5);
  return { n: i + 1, s, z, cot: new THREE.Vector3(s * 2.66, 0, z - s * 0.5) };
});

// ------------------------------------------------------------------------------------------------ the spiral

const RISE = STAIR.floor / 4;
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
export const RING = 15.6;

/** Height within one turn, 0 at the first corner and falling, or null off the treads. */
function turnHeight(x: number, z: number): number | null {
  const lx = x - STAIR.x;
  const lz = z - STAIR.z;
  const c = STAIR.core;
  if (Math.abs(lx) > STAIR.half + 0.3 || Math.abs(lz) > STAIR.half + 0.3) return null;
  if (lx < -c && lz > -c) return -RISE * clamp01((c - lz) / (2 * c));
  if (lz < -c && lx < c) return -RISE * (1 + clamp01((lx + c) / (2 * c)));
  if (lx > c && lz < c) return -RISE * (2 + clamp01((lz + c) / (2 * c)));
  if (lz > c) return -RISE * (3 + clamp01((c - lx) / (2 * c)));
  return null;
}

export function stairFloor(x: number, z: number, y: number): number | null {
  const h = turnHeight(x, z);
  if (h === null) return null;
  const k = Math.round((h - y) / STAIR.floor);
  // At the first corner, the top of the next flight up is the same place
  return h - STAIR.floor * Math.min(STAIR.revs, Math.max(0, k));
}

/** Metres walked down the spiral. */
export function stairDist(x: number, y: number, z: number): number {
  const lx = x - STAIR.x;
  const lz = z - STAIR.z;
  const m = (STAIR.half + STAIR.core) / 2;
  const q = (a: number): number => Math.min(2 * m, Math.max(0, a));
  let along: number;
  if (lx < -STAIR.core && lz > -STAIR.core) along = q(m - lz);
  else if (lz < -STAIR.core && lx < STAIR.core) along = 2 * m + q(lx + m);
  else if (lx > STAIR.core && lz < STAIR.core) along = 4 * m + q(lz + m);
  else along = 6 * m + q(m - lx);
  const h = turnHeight(x, z) ?? 0;
  const k = Math.min(STAIR.revs, Math.max(0, Math.round((h - y) / STAIR.floor)));
  return k * RING + along;
}

export function stairPoint(d: number, lane: number, out: THREE.Vector3): THREE.Vector3 {
  const m = (STAIR.half + STAIR.core) / 2;
  const t = ((d % RING) + RING) % RING;
  const leg = Math.min(3, Math.floor(t / (2 * m)));
  const u = t - leg * 2 * m;
  const w = m + lane;
  const p = [
    [-w, m - u],
    [u - m, -w],
    [w, u - m],
    [m - u, w],
  ][leg];
  out.set(STAIR.x + p[0], 0, STAIR.z + p[1]);
  const y = -Math.floor(d / RING) * STAIR.floor - RISE * (leg + clamp01((u - (m - STAIR.core)) / (2 * STAIR.core)));
  out.y = Math.min(d < 0 ? 0 : 99, y);
  return out;
}

// ------------------------------------------------------------------------------------------------- movable parts

/** A leaf on a hinge. Closed at 0. */
export class Leaf {
  public readonly pivot = new THREE.Group();
  public open = 0;
  public target = 0;
  public readonly collider: BoxCollider;

  constructor(
    parent: THREE.Object3D,
    mat: THREE.Material,
    at: THREE.Vector3,
    /** Which way the closed leaf runs from its hinge. */
    private along: 'x' | 'z',
    public readonly width: number,
    public readonly height: number,
    private swing: number,
    private rate = 3.4
  ) {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.055), mat);
    leaf.position.set(width / 2, height / 2, 0);
    leaf.castShadow = true;
    this.pivot.add(leaf);
    if (along === 'x') this.pivot.position.set(at.x - width / 2, at.y, at.z);
    else this.pivot.position.set(at.x, at.y, at.z + width / 2);
    parent.add(this.pivot);
    this.collider = along === 'x' ? boxCollider(at.x, at.z, width, 0.24, at.y, at.y + height) : boxCollider(at.x, at.z, 0.24, width, at.y, at.y + height);
    this.pose();
  }

  public update(dt: number): void {
    this.open += (this.target - this.open) * Math.min(1, dt * this.rate * (this.target < this.open ? 2.6 : 1));
    this.pose();
  }

  public get shut(): boolean {
    return this.open < 0.35;
  }

  private pose(): void {
    this.pivot.rotation.y = (this.along === 'z' ? Math.PI / 2 : 0) + this.open * this.swing;
  }
}

export interface Hotel {
  discs: THREE.Group;
  hall: THREE.Group;
  landing: THREE.Group;
  stairs: THREE.Group;
  street: THREE.Group;
  boxes: BoxCollider[];
  pillar: THREE.MeshStandardMaterial;
  /** The disc wall where the door is going to be. */
  fill: THREE.Mesh;
  frame: THREE.Group;
  door38: Leaf;
  stairDoor: Leaf;
  gate: Leaf;
  rooms: Leaf[];
  roomGlass: THREE.MeshBasicMaterial[];
  streetDoor: Leaf;
  windows: THREE.MeshBasicMaterial;
  smokeMat: THREE.ShaderMaterial;
  smokes: Record<'hall' | 'landing' | 'stairs' | 'lobby', THREE.Object3D>;
  hallLamps: THREE.PointLight[];
  lampGlow: THREE.MeshBasicMaterial;
}

function plate(text: string, fg = '#cbb98a', bg = '#1d1712', w = 32, h = 24, size = 17): THREE.MeshBasicMaterial {
  const t = swatch(w, h, 7, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.font = `bold ${size}px "Courier New", monospace`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 1);
  });
  return new THREE.MeshBasicMaterial({ map: t, color: 0x8a8478 });
}

function smokeSheet(mat: THREE.ShaderMaterial, x0: number, x1: number, z0: number, z1: number, y: number): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, y + i * 0.24, (z0 + z1) / 2);
    m.renderOrder = 5 + i;
    g.add(m);
  }
  g.visible = false;
  return g;
}

export function buildHotel(scene: THREE.Scene): Hotel {
  const discs = new THREE.Group();
  const hall = new THREE.Group();
  const landing = new THREE.Group();
  const stairs = new THREE.Group();
  const street = new THREE.Group();
  scene.add(discs, hall, landing, stairs, street);
  const boxes: BoxCollider[] = [];
  const solid = (g: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, tile = 2): THREE.Mesh => {
    const m = slab(mat, x, y, z, sx, sy, sz, tile);
    g.add(m);
    boxes.push(boxCollider(x, z, sx, sz, y - sy / 2, y + sy / 2));
    return m;
  };

  // ---------------------------------------------------------------- materials
  const plaster = surface(swatch(64, 64, 61, (c, w, h, r) => {
    speckle('#5d5644', ['#4d4738', '#6b634e', '#554b38'], 0.9)(c, w, h, r);
    c.fillStyle = '#2f3a31';
    c.fillRect(0, 40, w, 24);
    c.globalAlpha = 0.35;
    for (let i = 0; i < 60; i++) {
      c.fillStyle = r() > 0.5 ? '#26302a' : '#3b463b';
      c.fillRect(r() * w, 40 + r() * 24, 2, 1 + r() * 3);
    }
    c.globalAlpha = 1;
    c.fillStyle = '#17130e';
    c.fillRect(0, 39, w, 1);
    c.fillStyle = 'rgba(48,34,16,0.4)';
    for (let i = 0; i < 4; i++) c.fillRect(r() * w, 0, 1 + r() * 2, 12 + r() * 26);
  }));
  const boards = surface(swatch(64, 64, 62, (c, w, h, r) => {
    speckle('#46402f', ['#3a3426', '#524a37', '#40382a'], 1)(c, w, h, r);
    for (let x = 0; x < w; x += 11) {
      c.fillStyle = '#1d1911';
      c.fillRect(x, 0, 1, h);
      c.fillStyle = 'rgba(120,108,80,0.22)';
      c.fillRect(x + 1, 0, 1, h);
    }
    c.fillStyle = 'rgba(20,14,8,0.5)';
    c.fillRect(0, 54, w, 10);
  }));
  const lino = surface(swatch(64, 64, 63, (c, w, h, r) => {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      c.fillStyle = (x + y) % 2 ? '#38302a' : '#241f1c';
      c.fillRect(x * 16, y * 16, 16, 16);
    }
    for (let i = 0; i < 260; i++) {
      c.globalAlpha = 0.3;
      c.fillStyle = r() > 0.5 ? '#16120f' : '#4a4036';
      c.fillRect(r() * w, r() * h, 1 + r() * 4, 1);
    }
    c.globalAlpha = 1;
  }));
  const tin = surface(swatch(32, 32, 64, (c, w, h, r) => {
    speckle('#28241d', ['#1e1b15', '#332e25'], 1)(c, w, h, r);
    c.strokeStyle = '#14110c';
    c.strokeRect(1.5, 1.5, 29, 29);
    c.strokeStyle = '#3c362b';
    c.strokeRect(5.5, 5.5, 21, 21);
  }));
  const iron = surface(swatch(32, 32, 65, speckle('#1e1c1b', ['#141312', '#2a2726', '#33231a'], 1.1)), { metalness: 0.25, roughness: 0.72 });
  const treads = surface(swatch(32, 32, 66, (c, w, h, r) => {
    speckle('#38352f', ['#2a2823', '#45413a'], 1.1)(c, w, h, r);
    c.fillStyle = '#6a6455';
    c.fillRect(0, 0, w, 2);
    c.fillStyle = '#171511';
    c.fillRect(0, 2, w, 2);
  }));
  const brick = surface(swatch(64, 64, 67, (c, w, h, r) => {
    c.fillStyle = '#15110f';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = -1; x < 5; x++) {
      const v = 26 + r() * 16;
      c.fillStyle = `rgb(${v + 14},${v * 0.72},${v * 0.6})`;
      c.fillRect(x * 16 + (y % 2) * 8, y * 8, 15, 7);
    }
  }));
  // The stairwell was never painted
  const well = surface(swatch(64, 64, 80, (c, w, h, r) => {
    speckle('#4a4338', ['#3b352c', '#585043', '#423b31'], 1)(c, w, h, r);
    c.strokeStyle = '#2b261f';
    for (let y = 8; y < h; y += 16) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(w, y + 0.5);
      c.stroke();
    }
    for (let i = 0; i < 9; i++) {
      c.fillStyle = `rgba(22,17,12,${0.15 + r() * 0.3})`;
      c.fillRect(r() * w, 0, 1 + r() * 4, h);
    }
  }));
  const leafMat = (glass: boolean, label = ''): THREE.MeshStandardMaterial =>
    surface(swatch(48, 96, glass ? 69 : 68, (c, w, h, r) => {
      speckle(glass ? '#3a2d22' : '#3f2c1d', ['#2c2017', '#4c3726', '#33251a'], 1)(c, w, h, r);
      c.strokeStyle = '#1b130d';
      c.lineWidth = 2;
      if (!glass) c.strokeRect(7, 8, w - 14, 34);
      c.strokeRect(7, 52, w - 14, 36);
      c.fillStyle = '#8a7440';
      c.fillRect(w - 9, 47, 5, 5);
      if (glass) {
        c.fillStyle = '#0a0908';
        c.fillRect(9, 9, w - 18, 34);
      }
      if (label) {
        c.fillStyle = '#c9b680';
        c.fillRect(w / 2 - 9, 12, 18, 12);
        c.fillStyle = '#1a130c';
        c.font = 'bold 12px "Courier New", monospace';
        c.textAlign = 'center';
        c.fillText(label, w / 2, 22);
      }
    }));

  // ---------------------------------------------------------------- the round room
  const stone = surface(swatch(64, 64, 21, speckle('#4a2a24', ['#3a1f1a', '#5c362d', '#2c1512'], 1.1)));
  stone.map!.repeat.set(8, 8);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(DRUM_R + 0.3, 40), stone);
  floor.rotation.x = -Math.PI / 2;
  discs.add(floor);
  const tile = swatch(48, 48, 22, (c, w, h, r) => {
    speckle('#2a1310', ['#1d0c0a', '#371a15'], 1)(c, w, h, r);
    for (const [rad, col] of [[21, '#120605'], [19, '#8c4234'], [14, '#4a1f18'], [13, '#7c3a2e'], [8, '#3f1a14'], [7, '#94493a'], [2, '#1a0806']] as const) {
      c.fillStyle = col;
      c.beginPath();
      c.arc(w / 2, h / 2, rad, 0, 7);
      c.fill();
    }
    c.fillStyle = '#b9624e';
    c.fillRect(15, 6, 9, 1);
  });
  tile.repeat.set(112, DRUM_H / 0.5);
  const gap = 0.145;
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(DRUM_R, DRUM_R, DRUM_H, 56, 1, true, Math.PI + gap, Math.PI * 2 - gap * 2),
    surface(tile, { side: THREE.BackSide })
  );
  wall.position.y = DRUM_H / 2;
  const flat = -DRUM_R * Math.cos(gap);
  const over = tile.clone();
  over.repeat.set(5, (DRUM_H - 2.7) / 0.5);
  const lintel = new THREE.Mesh(new THREE.PlaneGeometry(2.7, DRUM_H - 2.7), surface(over));
  lintel.position.set(0, 2.7 + (DRUM_H - 2.7) / 2, flat);
  const under = tile.clone();
  under.repeat.set(5, 5.4);
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 2.7), surface(under));
  fill.position.set(0, 1.35, flat);
  const lid = new THREE.Mesh(new THREE.CircleGeometry(DRUM_R + 0.2, 32), new THREE.MeshBasicMaterial({ color: 0x060101, fog: false }));
  lid.rotation.x = Math.PI / 2;
  lid.position.y = DRUM_H;
  const pillar = surface(
    swatch(64, 64, 20, (c, w, h, r) => {
      speckle('#261310', ['#180a08', '#341a15', '#1e0d0a'], 1.1)(c, w, h, r);
      for (let i = 0; i < 6; i++) {
        const x = 6 + i * 10 + ((r() * 3) | 0);
        c.fillStyle = '#c84a22';
        c.fillRect(x, 0, 2, h);
        c.fillStyle = '#ff9852';
        c.fillRect(x, (r() * 14) | 0, 1, h - 10);
      }
    }),
    { roughness: 0.78, emissive: new THREE.Color(0xc83a1a), emissiveIntensity: 0.72 }
  );
  pillar.emissiveMap = pillar.map;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, DRUM_H, 10), pillar);
  post.position.y = DRUM_H / 2;
  discs.add(wall, lintel, fill, lid, post);
  boxes.push(boxCollider(0, 0, 1.4, 1.4, 0, 4));

  // Lath and plaster where the discs were, and a door in it
  const frame = new THREE.Group();
  const fz = flat - 0.06;
  frame.add(slab(plaster, -0.92, 1.35, fz, 0.86, 2.7, 0.16, 2.7), slab(plaster, 0.92, 1.35, fz, 0.86, 2.7, 0.16, 2.7), slab(plaster, 0, 2.42, fz, 1.0, 0.56, 0.16, 2.7));
  for (const x of [-0.53, 0.53]) frame.add(slab(iron, x, 1.07, fz + 0.02, 0.08, 2.14, 0.22));
  frame.visible = false;
  discs.add(frame);
  const door38 = new Leaf(frame, leafMat(false, '38'), new THREE.Vector3(0, 0.01, fz), 'x', 0.98, 2.12, 1.75, 1.5);

  // ---------------------------------------------------------------- the dormitory
  const zMid = (HALL.door + HALL.end) / 2;
  const len = HALL.door - HALL.end;
  hall.add(slab(lino, 0, -0.1, zMid, HALL.outer * 2, 0.2, len, 2.6), slab(tin, 0, HALL.high + 0.1, zMid, HALL.outer * 2, 0.2, len, 1.1));
  for (const s of [-1, 1]) solid(hall, plaster, s * (HALL.outer + 0.1), HALL.high / 2, zMid, 0.2, HALL.high, len, 2.7);
  // Back of the drum, and the far wall with the stair door in it
  for (const s of [-1, 1]) {
    solid(hall, plaster, s * 2.15, HALL.high / 2, HALL.door - 0.12, 3.3, HALL.high, 0.2, 2.7);
    solid(hall, plaster, s * 2.18, HALL.high / 2, HALL.end - 0.1, 3.24, HALL.high, 0.2, 2.7);
  }
  hall.add(slab(plaster, 0, 2.72, HALL.door - 0.12, 1.02, 1.16, 0.2, 2.7), slab(plaster, 0, 2.72, HALL.end - 0.1, 1.12, 1.16, 0.2, 2.7));
  const parts = 2.1;
  for (const s of [-1, 1]) {
    for (let i = 0; i <= HALL.rows; i++) {
      const z = HALL.beds - i * HALL.pitch;
      solid(hall, boards, s * (HALL.half + HALL.outer) / 2, parts / 2, z, HALL.outer - HALL.half, parts, 0.06, 2.1);
    }
  }
  for (const b of BEDS) {
    // A short return beside the cot, and the rail the curtain used to hang from
    const zr = b.z - b.s * (HALL.pitch / 2 - 0.14);
    solid(hall, boards, b.s * HALL.half, parts / 2, zr, 0.05, parts, 0.28, 2.1);
    hall.add(slab(iron, b.s * HALL.half, parts - 0.03, b.z, 0.04, 0.05, HALL.pitch));
    boxes.push(boxCollider(b.cot.x, b.cot.z, 2.0, 0.74, 0, 0.9));
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.12), plate(String(b.n)));
    n.position.set(b.s * (HALL.half - 0.035), 1.62, zr);
    n.rotation.y = -b.s * Math.PI / 2;
    hall.add(n);
  }
  const wireTex = swatch(32, 32, 71, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = '#8d8a80';
    c.lineWidth = 1.4;
    c.beginPath();
    for (const o of [-32, -16, 0, 16, 32]) {
      c.moveTo(o, 0);
      c.lineTo(o + 32, 32);
      c.moveTo(o + 32, 0);
      c.lineTo(o, 32);
    }
    c.stroke();
  });
  wireTex.repeat.set(9, 130);
  const wire = new THREE.MeshStandardMaterial({ map: wireTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 });
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HALL.outer - HALL.half, HALL.pitch * HALL.rows), wire);
    m.rotation.x = -Math.PI / 2;
    m.position.set(s * (HALL.half + HALL.outer) / 2, parts + 0.03, (HALL.beds + BEDS_END) / 2);
    hall.add(m);
  }
  boxes.push(boxCollider(2.45, HALL.desk, 0.8, 2.4, 0, 1.12));
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), new THREE.MeshBasicMaterial({
    color: 0x9a917a,
    map: swatch(32, 32, 72, (c) => {
      c.fillStyle = '#c9bd9a';
      c.fillRect(0, 0, 32, 32);
      c.strokeStyle = '#17120c';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(16, 16, 14, 0, 7);
      c.moveTo(16, 16);
      c.lineTo(16, 5);
      c.moveTo(16, 16);
      c.lineTo(22.5, 20);
      c.stroke();
    }),
  }));
  clock.position.set(-HALL.outer + 0.02, 2.1, HALL.desk);
  clock.rotation.y = Math.PI / 2;
  hall.add(clock);

  const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffc878 });
  const hallLamps: THREE.PointLight[] = [];
  for (const z of [HALL.desk, -20.5, -29, -37.5, -46, -52]) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), lampGlow);
    bulb.position.set(0, HALL.high - 0.52, z);
    hall.add(bulb);
    const l = new THREE.PointLight(0xffb46a, 0, 12, 1.25);
    l.position.set(0, HALL.high - 0.7, z);
    hallLamps.push(l);
    hall.add(l);
  }
  const stairMat = leafMat(true);
  const stairDoor = new Leaf(hall, stairMat, new THREE.Vector3(0, 0.01, HALL.end - 0.1), 'x', 1.06, 2.12, 1.7, 2.2);

  // ---------------------------------------------------------------- the landing and its five rooms
  const lz = (LAND.z0 + LAND.z1) / 2;
  const ld = LAND.z0 - LAND.z1;
  landing.add(slab(lino, 0, -0.1, lz - 0.1, LAND.x * 2 + 0.4, 0.2, ld + 0.4, 2.6), slab(tin, 0, LAND.high + 0.1, lz - 0.1, LAND.x * 2 + 0.4, 0.2, ld + 0.4, 1.1));
  const dw = 0.98;
  const doorway = (along: 'x' | 'z', cx: number, cz: number, a0: number, a1: number, doors: number[]): void => {
    let from = a0;
    const run = (p: number, q: number, y: number, h: number, hard: boolean): void => {
      if (q - p < 0.02) return;
      const m = along === 'x' ? ([(p + q) / 2, cz, q - p, 0.2] as const) : ([cx, (p + q) / 2, 0.2, q - p] as const);
      if (hard) solid(landing, plaster, m[0], y, m[1], m[2], h, m[3], 2.7);
      else landing.add(slab(plaster, m[0], y, m[1], m[2], h, m[3], 2.7));
    };
    for (const d of doors) {
      run(from, d - dw / 2, LAND.high / 2, LAND.high, true);
      run(d - dw / 2, d + dw / 2, (2.12 + LAND.high) / 2, LAND.high - 2.12, false);
      from = d + dw / 2;
    }
    run(from, a1, LAND.high / 2, LAND.high, true);
  };
  doorway('z', -LAND.x - 0.1, 0, LAND.z1 - 0.2, LAND.z0, [-60, -56]);
  doorway('z', LAND.x + 0.1, 0, LAND.z1 - 0.2, LAND.z0, [-60, -56]);
  doorway('x', 0, LAND.z1 - 0.1, -LAND.x, LAND.x, [-1.7, GATE.x]);
  for (const s of [-1, 1]) solid(landing, plaster, s * 2.28, LAND.high / 2, LAND.z0 - 0.06, 3.44, LAND.high, 0.12, 2.7);
  landing.add(slab(plaster, 0, 2.56, LAND.z0 - 0.06, 1.12, 0.88, 0.12, 2.7));

  const night = swatch(48, 64, 73, (c, w, h, r) => {
    // The street from three floors up: one lamp, and a man under it looking at this window
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#04060a');
    g.addColorStop(1, '#10151c');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#171b20';
    c.fillRect(0, 44, w, 20);
    for (let i = 14; i > 0; i--) {
      c.globalAlpha = 0.09;
      c.fillStyle = '#e8c27c';
      c.beginPath();
      c.ellipse(27, 50, i * 1.3, i * 0.6, 0, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#e9d3a0';
    c.fillRect(31, 26, 3, 2);
    c.fillStyle = '#0a0b0d';
    c.fillRect(33, 26, 1, 24);
    c.fillStyle = '#08080a';
    c.fillRect(25, 45, 3, 7);
    c.fillStyle = '#b79f80';
    c.fillRect(25, 43, 3, 2);
    c.fillStyle = '#1b1713';
    c.fillRect(0, 30, w, 2);
    c.fillRect(w / 2 - 1, 0, 2, h);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = 'rgba(180,190,200,0.10)';
      c.fillRect(r() * w, r() * h, 1, 2);
    }
  });
  const nightMat = new THREE.MeshBasicMaterial({ map: night });
  const rooms: Leaf[] = [];
  const roomGlass: THREE.MeshBasicMaterial[] = [];
  ROOMS.forEach((r, i) => {
    const { x0, x1, z0, z1 } = r.box;
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    landing.add(slab(lino, mx, -0.1, mz, x1 - x0 + 0.4, 0.2, z1 - z0 + 0.4, 2.6), slab(tin, mx, LAND.high + 0.1, mz, x1 - x0 + 0.4, 0.2, z1 - z0 + 0.4, 1.1));
    const back = r.out.x !== 0 ? 'x' : 'z';
    if (back === 'x') {
      const far = r.out.x < 0 ? x1 : x0;
      solid(landing, plaster, far - r.out.x * 0.1, LAND.high / 2, mz, 0.2, LAND.high, z1 - z0 + 0.4, 2.7);
      solid(landing, plaster, mx, LAND.high / 2, z0 - 0.1, x1 - x0, LAND.high, 0.2, 2.7);
      solid(landing, plaster, mx, LAND.high / 2, z1 + 0.1, x1 - x0, LAND.high, 0.2, 2.7);
    } else {
      solid(landing, plaster, mx, LAND.high / 2, z0 - 0.1, x1 - x0 + 0.4, LAND.high, 0.2, 2.7);
      solid(landing, plaster, x0 - 0.1, LAND.high / 2, mz, 0.2, LAND.high, z1 - z0, 2.7);
      solid(landing, plaster, x1 + 0.1, LAND.high / 2, mz, 0.2, LAND.high, z1 - z0, 2.7);
    }
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2), nightMat);
    const edge = back === 'x' ? new THREE.Vector3(r.out.x < 0 ? x1 - 0.01 : x0 + 0.01, 1.62, mz) : new THREE.Vector3(mx, 1.62, z0 + 0.01);
    win.position.copy(edge);
    win.rotation.y = Math.atan2(r.out.x, r.out.z);
    landing.add(win);
    const leaf = new Leaf(landing, leafMat(true, String(311 + i * 2)), new THREE.Vector3(r.door.x - r.out.x * 0.1, 0.01, r.door.z - r.out.z * 0.1), back === 'x' ? 'z' : 'x', dw, 2.12, back === 'x' ? r.out.x * 1.6 : 1.6, 4.2);
    rooms.push(leaf);
    // Wired glass, lit from inside by whatever is burning
    const gm = new THREE.MeshBasicMaterial({
      color: 0x4a2512,
      map: swatch(32, 32, 74, (c, w, h, rr) => {
        speckle('#b0a898', ['#8d8678', '#cbc4b4'], 1)(c, w, h, rr);
        c.fillStyle = '#3a352c';
        for (let k = 0; k < 32; k += 6) {
          c.fillRect(k, 0, 1, h);
          c.fillRect(0, k, w, 1);
        }
      }),
    });
    roomGlass.push(gm);
    for (const f of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.74), gm);
      g.position.set(dw / 2, 1.55, f * 0.031);
      if (f < 0) g.rotation.y = Math.PI;
      leaf.pivot.add(g);
    }
  });
  const gate = new Leaf(landing, stairMat, new THREE.Vector3(GATE.x, 0.01, LAND.z1 - 0.1), 'x', dw, 2.12, 1.65, 2.4);

  // ---------------------------------------------------------------- the stairs
  const S = STAIR;
  const passZ1 = S.z + S.half;
  const passX = S.x - (S.half + S.core) / 2;
  stairs.add(slab(lino, passX, -0.1, (LAND.z1 + passZ1) / 2 - 0.1, 1.5, 0.2, LAND.z1 - passZ1, 2.6), slab(tin, passX, 2.7, (LAND.z1 + passZ1) / 2 - 0.1, 1.5, 0.2, LAND.z1 - passZ1, 1.1));
  for (const s of [-1, 1]) solid(stairs, plaster, passX + s * 0.75, 1.3, (LAND.z1 + passZ1) / 2 - 0.1, 0.2, 2.8, LAND.z1 - passZ1 - 0.2, 2.7);
  const y1 = 3;
  const y0 = LOW - 0.4;
  const wallH = y1 - y0;
  const wallY = (y0 + y1) / 2;
  const w2 = S.half + 0.1;
  solid(stairs, well, S.x + w2, wallY, S.z, 0.2, wallH, S.half * 2 + 0.4, 3.6);
  solid(stairs, well, S.x, wallY, S.z - w2, S.half * 2 + 0.4, wallH, 0.2, 3.6);
  // Entry in the near wall at the top, exit in the left wall at the bottom
  solid(stairs, well, S.x + S.core / 2 + 0.05, wallY, S.z + w2, S.half * 2 - S.core + 0.1, wallH, 0.2, 3.6);
  solid(stairs, well, passX, (y0 - 0.1) / 2, S.z + w2, S.core, -0.1 - y0, 0.2, 3.6);
  solid(stairs, well, S.x - w2, wallY, S.z - S.core / 2 - 0.05, 0.2, wallH, S.half * 2 - S.core + 0.1, 3.6);
  solid(stairs, well, S.x - w2, (LOW + 2.3 + y1) / 2, S.z + S.half - S.core / 2, 0.2, y1 - LOW - 2.3, S.core, 3.6);
  // You cannot go up from the top, or on from the bottom
  solid(stairs, boards, S.x - S.core + 0.05, 1.2, S.z + (S.half + S.core) / 2, 0.1, 3.0, S.core, 2.1);
  solid(stairs, boards, S.x - (S.half + S.core) / 2, LOW + 1.2, S.z + S.core - 0.05, S.core, 3.0, 0.1, 2.1);
  boxes.push(boxCollider(S.x, S.z, S.core * 2 - 0.1, S.core * 2 - 0.1, y0, y1));
  const step = (x: number, y: number, z: number, sx: number, sz: number): void => {
    const m = slab(treads, x, y - 0.12, z, sx, 0.24, sz, 1.3);
    stairs.add(m);
  };
  const mid = (S.half + S.core) / 2;
  const n = 6;
  for (let k = 0; k <= S.revs; k++) {
    const base = -k * S.floor;
    step(S.x - mid, base, S.z + mid, S.core, S.core);
    if (k === S.revs) break;
    step(S.x - mid, base - RISE, S.z - mid, S.core, S.core);
    step(S.x + mid, base - RISE * 2, S.z - mid, S.core, S.core);
    step(S.x + mid, base - RISE * 3, S.z + mid, S.core, S.core);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const a = S.core - t * 2 * S.core;
      const d = (2 * S.core) / n;
      step(S.x - mid, base - RISE * t + 0.02, S.z + a, S.core, d);
      step(S.x - a, base - RISE * (1 + t) + 0.02, S.z - mid, d, S.core);
      step(S.x + mid, base - RISE * (2 + t) + 0.02, S.z - a, S.core, d);
      step(S.x + a, base - RISE * (3 + t) + 0.02, S.z + mid, d, S.core);
    }
    // Rails round the open well: you can look down it, and up
    const rail = (x: number, z: number, drop: number, alongX: boolean, dir: number): void => {
      const L = 2 * S.core;
      const ang = Math.atan2(RISE, L);
      for (const h of [0.52, 0.98]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(alongX ? L / Math.cos(ang) : 0.05, 0.05, alongX ? 0.05 : L / Math.cos(ang)), iron);
        m.position.set(x, base - RISE * (drop + 0.5) + h, z);
        if (alongX) m.rotation.z = -dir * ang;
        else m.rotation.x = dir * ang;
        stairs.add(m);
      }
      for (let q = 0; q < 4; q++) {
        const u = (q + 0.5) / 4;
        const off = (u - 0.5) * L * dir;
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.95, 0.03), iron);
        m.position.set(x + (alongX ? off : 0), base - RISE * (drop + u) + 0.5, z + (alongX ? 0 : off));
        stairs.add(m);
      }
    };
    rail(S.x - S.core, S.z, 0, false, -1);
    rail(S.x, S.z - S.core, 1, true, 1);
    rail(S.x + S.core, S.z, 2, false, 1);
    rail(S.x, S.z + S.core, 3, true, -1);
    // Every landing says the same thing
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), plate('3', '#b9a773', '#201812', 32, 24, 22));
    sign.position.set(S.x + S.half - 0.01, base - RISE * 2 + 1.7, S.z - mid);
    sign.rotation.y = -Math.PI / 2;
    stairs.add(sign);
  }

  // ---------------------------------------------------------------- the lobby
  const L = LOBBY;
  const lx = (L.x0 + L.x1) / 2;
  const lm = (L.z0 + L.z1) / 2;
  const lh = 3.1;
  street.add(slab(lino, lx, LOW - 0.1, lm, L.x1 - L.x0 + 0.4, 0.2, L.z1 - L.z0, 2.6), slab(tin, lx, LOW + lh + 0.1, lm, L.x1 - L.x0 + 0.4, 0.2, L.z1 - L.z0, 1.1));
  solid(street, plaster, lx, LOW + lh / 2, L.z0 - 0.1, L.x1 - L.x0, lh, 0.2, 2.7);
  solid(street, plaster, lx, LOW + lh / 2, L.z1 + 0.1, L.x1 - L.x0, lh, 0.2, 2.7);
  const sd = STREET_DOOR;
  const half = 0.62;
  const faceH = 15;
  // The street wall: plaster inside, brick outside
  for (const [a, b] of [[L.z0, sd.z - half], [sd.z + half, L.z1]] as const) {
    solid(street, plaster, L.x0 - 0.06, LOW + lh / 2, (a + b) / 2, 0.12, lh, b - a, 2.7);
  }
  street.add(slab(plaster, L.x0 - 0.06, LOW + 2.68, sd.z, 0.12, 0.84, half * 2, 2.7));
  for (const [a, b] of [[STREET.z0, sd.z - half], [sd.z + half, STREET.z1]] as const) {
    solid(street, brick, L.x0 - 0.2, LOW + faceH / 2, (a + b) / 2, 0.16, faceH, b - a, 2.2);
  }
  street.add(slab(brick, L.x0 - 0.2, LOW + (2.26 + faceH) / 2, sd.z, 0.16, faceH - 2.26, half * 2, 2.2));
  const streetDoor = new Leaf(street, stairMat, new THREE.Vector3(L.x0 - 0.12, LOW + 0.01, sd.z), 'z', half * 2, 2.24, -1.5, 3.0);
  const bar = slab(iron, half, 1.02, 0.05, half * 1.7, 0.07, 0.05);
  streetDoor.pivot.add(bar);

  // ---------------------------------------------------------------- the street
  const asphalt = surface(swatch(64, 64, 75, speckle('#17181b', ['#101113', '#212327', '#1b1d20'], 1.2)));
  const curb = surface(swatch(32, 32, 76, speckle('#33343a', ['#292a2f', '#3e4046'], 1)));
  const sx = (STREET.x0 + STREET.x1) / 2;
  const sz = (STREET.z0 + STREET.z1) / 2;
  street.add(slab(asphalt, sx, LOW - 0.1, sz, STREET.x1 - STREET.x0, 0.2, STREET.z1 - STREET.z0, 4));
  street.add(slab(curb, STREET.x1 - 1.4, LOW - 0.04, sz, 2.8, 0.14, STREET.z1 - STREET.z0, 1.6), slab(curb, STREET.x0 + 1.8, LOW - 0.04, sz, 3.6, 0.14, STREET.z1 - STREET.z0, 1.6));
  solid(street, brick, STREET.x0 - 0.1, LOW + 5, sz, 0.2, 10, STREET.z1 - STREET.z0, 2.2);
  for (const z of [STREET.z0, STREET.z1]) boxes.push(boxCollider(sx, z, STREET.x1 - STREET.x0, 0.3, LOW - 1, LOW + 5));
  const windows = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: swatch(24, 32, 77, (c, w, h, r) => {
      const g = c.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, '#ff9a3c');
      g.addColorStop(0.6, '#a23a10');
      g.addColorStop(1, '#2c0c05');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      // Somebody at every one of them
      c.fillStyle = '#120503';
      c.fillRect(8, 11, 8, 21);
      c.beginPath();
      c.arc(12, 9, 3.4, 0, 7);
      c.fill();
      c.fillRect(4, 14 + r() * 2, 4, 2);
      c.fillRect(0, 0, w, 1);
      c.fillRect(0, 15, w, 1);
      c.fillRect(0, 0, 1, h);
      c.fillRect(w - 1, 0, 1, h);
    }),
  });
  // Somebody is standing on the other side of the glass
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.76), windows);
  pane.position.set(half, 1.63, -0.032);
  pane.rotation.y = Math.PI;
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.76), new THREE.MeshBasicMaterial({ map: night, color: 0x8a8a8a }));
  inner.position.set(half, 1.63, 0.032);
  streetDoor.pivot.add(pane, inner);
  for (let f = 1; f <= 3; f++) {
    for (let i = -5; i <= 5; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.5), windows);
      m.position.set(L.x0 - 0.295, LOW + 1.4 + f * 3.4, sd.z + i * 2.5);
      m.rotation.y = -Math.PI / 2;
      street.add(m);
    }
  }
  const lampPost = new THREE.Vector3(-17, LOW, MIRROR.z - 4.6);
  street.add(slab(iron, lampPost.x, LOW + 2.4, lampPost.z, 0.12, 4.8, 0.12), slab(iron, lampPost.x + 0.5, LOW + 4.75, lampPost.z, 1.1, 0.08, 0.1));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe0a8 }));
  bulb.position.set(lampPost.x + 1, LOW + 4.62, lampPost.z);
  street.add(bulb);
  // The one somebody went out for
  const ember = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, 0.014), new THREE.MeshBasicMaterial({ color: 0xff7a30 }));
  ember.position.set(L.x0 - 1.3, LOW + 0.045, sd.z - 0.5);
  street.add(ember, slab(new THREE.MeshBasicMaterial({ color: 0xa8a294 }), ember.position.x + 0.045, ember.position.y, ember.position.z, 0.07, 0.012, 0.012));
  // Across the road, nobody has put a light on
  const shut = surface(swatch(32, 48, 81, (c, w, h) => {
    c.fillStyle = '#0c0c0f';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#26262c';
    c.fillRect(0, 0, w, 3);
    c.fillRect(0, h - 4, w, 4);
    c.fillRect(w / 2 - 1, 0, 2, h);
    c.fillRect(0, h / 2, w, 2);
  }), { roughness: 0.35 });
  for (let f = 0; f < 2; f++) {
    for (let i = -6; i <= 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.7), shut);
      m.position.set(STREET.x0 + 0.02, LOW + 2.1 + f * 3.4, sd.z + i * 2.7);
      m.rotation.y = Math.PI / 2;
      street.add(m);
    }
  }

  // ---------------------------------------------------------------- smoke
  const smokeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uGlow: { value: new THREE.Color(0x5a2a12) } },
    vertexShader: `varying vec3 vP; varying float vD; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vP=w.xyz; vec4 mv=viewMatrix*w; vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `
      varying vec3 vP; varying float vD; uniform float uTime; uniform float uAmount; uniform vec3 uGlow;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){
        vec2 q=vP.xz*0.8+vec2(uTime*0.12,uTime*0.31)+vP.y*3.1;
        float a=n(q)*0.6+n(q*2.3-uTime*0.2)*0.4;
        a=smoothstep(0.30,0.78,a)*uAmount*0.62;
        a*=smoothstep(0.15,1.0,vD)*(1.0-smoothstep(9.0,20.0,vD));
        gl_FragColor=vec4(mix(vec3(0.05,0.026,0.016),uGlow,a*0.45),a);
      }`,
  });
  const smokes = {
    hall: smokeSheet(smokeMat, -HALL.outer, HALL.outer, HALL.end, HALL.door - 0.3, 2.2),
    landing: smokeSheet(smokeMat, -LAND.x - 3.6, LAND.x + 3.6, LAND.z1 - 3.6, LAND.z0, 1.62),
    stairs: new THREE.Group(),
    lobby: smokeSheet(smokeMat, L.x0, L.x1, L.z0, L.z1, LOW + 1.9),
  };
  for (const g of Object.values(smokes)) scene.add(g);

  return {
    discs, hall, landing, stairs, street, boxes, pillar, fill, frame, door38, stairDoor, gate, rooms, roomGlass, streetDoor, windows,
    smokeMat, smokes, hallLamps, lampGlow,
  };
}

// ------------------------------------------------------------------------------------------------- instanced men

/** Copies of one model that can be shown and moved one at a time. */
export class Copies {
  public readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private at: Placement[] = [];
  private on: boolean[] = [];
  private d = new THREE.Object3D();

  constructor(private count: number) {
    this.at = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0 }));
    this.on = Array.from({ length: count }, () => false);
  }

  public attach(src: THREE.Group, names: string[]): void {
    for (const name of names) {
      const proto = propClone(src, name);
      const own = src.getObjectByName(name)!;
      proto.position.copy(own.position);
      proto.updateMatrixWorld(true);
      proto.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const im = new THREE.InstancedMesh(m.geometry, m.material, this.count);
        im.userData.local = m.matrixWorld.clone();
        im.frustumCulled = false;
        im.receiveShadow = true;
        this.meshes.push(im);
        this.group.add(im);
      });
    }
    for (let i = 0; i < this.count; i++) this.write(i);
  }

  public place(i: number, p: Placement, on = this.on[i]): void {
    this.at[i] = p;
    this.on[i] = on;
    this.write(i);
  }

  public show(i: number, on: boolean): void {
    if (this.on[i] === on) return;
    this.on[i] = on;
    this.write(i);
  }

  public showAll(on: boolean): void {
    for (let i = 0; i < this.count; i++) this.show(i, on);
  }

  private write(i: number): void {
    const p = this.at[i];
    const d = this.d;
    d.position.set(p.x, p.y, p.z);
    d.rotation.set(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, 'YXZ');
    d.scale.setScalar(this.on[i] ? p.scale ?? 1 : 0.0001);
    d.updateMatrix();
    const m = new THREE.Matrix4();
    for (const im of this.meshes) {
      im.setMatrixAt(i, m.multiplyMatrices(d.matrix, im.userData.local as THREE.Matrix4));
      im.instanceMatrix.needsUpdate = true;
    }
  }
}

export interface Man {
  x: number;
  y: number;
  z: number;
  /** 0 faces +Z. */
  yaw: number;
}

/** The thirty-seven on their feet. They do not have a walk: they are in one position, and then they are in the next. */
export class Men {
  public readonly group = new THREE.Group();
  public readonly members: Man[];
  /** How fast bodies turn to face the target. 0 pins them. */
  public turnRate = 0;
  /** How much of the way round the head goes. Past 1 it goes all the way. */
  public headLead = 0;
  private bodies: THREE.InstancedMesh[] = [];
  private head: THREE.InstancedMesh | null = null;
  private pose: Int8Array;
  private gone: Float32Array;
  private last: THREE.Vector3[];
  private still: Float32Array;
  private d = new THREE.Object3D();

  constructor(private count: number) {
    this.members = Array.from({ length: count }, () => ({ x: 0, y: -80, z: 0, yaw: 0 }));
    this.pose = new Int8Array(count);
    this.gone = new Float32Array(count);
    this.still = new Float32Array(count).fill(1);
    this.last = this.members.map((m) => new THREE.Vector3(m.x, m.y, m.z));
  }

  public attach(src: THREE.Group): void {
    const make = (name: string): THREE.InstancedMesh => {
      const m = src.getObjectByName(name) as THREE.Mesh;
      const im = new THREE.InstancedMesh(m.geometry, m.material, this.count);
      im.frustumCulled = false;
      im.castShadow = true;
      im.receiveShadow = true;
      this.group.add(im);
      return im;
    };
    this.bodies = ['Stand', 'StepA', 'StepB'].map(make);
    this.head = make('SitUp_Head');
  }

  public update(target: THREE.Vector3, elapsed: number, dt: number): void {
    if (!this.head || !this.group.visible) return;
    const d = this.d;
    for (let i = 0; i < this.count; i++) {
      const m = this.members[i];
      const l = this.last[i];
      const step = Math.hypot(m.x - l.x, m.z - l.z);
      l.set(m.x, m.y, m.z);
      if (step > 0.2 * dt && step < 1) {
        this.gone[i] += step;
        this.still[i] = 0;
        if (this.gone[i] > 0.52 + (i % 5) * 0.03) {
          this.gone[i] = 0;
          this.pose[i] = this.pose[i] === 1 ? 2 : 1;
        } else if (this.pose[i] === 0) this.pose[i] = 1 + (i % 2);
      } else {
        this.still[i] += dt;
        if (this.still[i] > 0.3) this.pose[i] = 0;
      }
      const diff = Math.atan2(Math.sin(Math.atan2(target.x - m.x, target.z - m.z) - m.yaw), Math.cos(Math.atan2(target.x - m.x, target.z - m.z) - m.yaw));
      m.yaw += diff * this.turnRate;
      const size = 0.95 + ((i * 7) % 6) * 0.018;
      d.rotation.set(0, m.yaw + Math.PI, 0);
      for (let b = 0; b < 3; b++) {
        d.position.set(m.x, m.y, m.z);
        d.scale.setScalar(this.pose[i] === b ? size : 0.0001);
        d.updateMatrix();
        this.bodies[b].setMatrixAt(i, d.matrix);
      }
      const most = this.headLead > 1.1 ? Math.PI : 1.35;
      const turn = Math.max(-most, Math.min(most, diff * Math.min(1, this.headLead)));
      const f = 0.09 * size;
      d.position.set(m.x + Math.sin(m.yaw) * f, m.y + 1.475 * size, m.z + Math.cos(m.yaw) * f);
      const far = Math.max(1, Math.hypot(target.x - m.x, target.z - m.z));
      const nod = Math.max(-0.5, Math.min(0.6, Math.atan2(target.y - m.y - 1.6, far))) * Math.min(1, this.headLead);
      const tilt = Math.sin(i * 5.3) * 0.13 + (Math.sin(elapsed * 0.7 + i * 2.1) > 0.985 ? 0.2 : 0);
      d.rotation.set(nod, m.yaw + Math.PI + turn, tilt, 'YXZ');
      d.scale.setScalar(size);
      d.updateMatrix();
      this.head.setMatrixAt(i, d.matrix);
    }
    for (const b of this.bodies) b.instanceMatrix.needsUpdate = true;
    this.head.instanceMatrix.needsUpdate = true;
  }
}

let hotelPromise: Promise<THREE.Group> | null = null;
export function loadHotelProps(): Promise<THREE.Group> {
  hotelPromise ??= loadGLBModel('./models/red_hotel.glb');
  return hotelPromise;
}
