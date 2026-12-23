import { BoxCollider } from './collision';
import { Placement, boxCollider } from './level';

/** The floor is a square of cells. Column 0 is at -X, row 0 is against the lift wall. */
export const N = 14;
export const CELL = 3;
export const X0 = -21;
export const Z0 = -42;
export const LIFT_COL = 9;
/** Taller than a person, so the only way to see over it is to be the camera. */
export const PANEL_H = 2.05;
const LOBBY_COLS = [4, 5, 6, 7, 8, 9];
const LOBBY_GAPS = [4, 6, 9];

export const cellAt = (x: number, z: number): number => {
  const c = Math.min(N - 1, Math.max(0, Math.floor((x - X0) / CELL)));
  const r = Math.min(N - 1, Math.max(0, Math.floor((z - Z0) / CELL)));
  return r * N + c;
};
export const cellX = (i: number): number => X0 + ((i % N) + 0.5) * CELL;
export const cellZ = (i: number): number => Z0 + (Math.floor(i / N) + 0.5) * CELL;

const DIRS: Array<[number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export interface Desk {
  cell: number;
  /** From the middle of the cell towards the desk. */
  dx: number;
  dz: number;
  yaw: number;
}

/** Partition walls between cells. `east[i]` is open between i and the cell on its +X side, `south[i]` on its +Z side. */
export class Maze {
  public east = new Uint8Array(N * N);
  public south = new Uint8Array(N * N);

  public encode(): string {
    let out = '';
    let bits = 0;
    let n = 0;
    for (const a of [this.east, this.south]) {
      for (const v of a) {
        bits = (bits << 1) | v;
        if (++n === 4) {
          out += bits.toString(16);
          bits = n = 0;
        }
      }
    }
    return out;
  }

  public static decode(s: string): Maze {
    const m = new Maze();
    for (let i = 0; i < N * N * 2; i++) {
      const v = (parseInt(s[i >> 2], 16) >> (3 - (i & 3))) & 1;
      if (i < N * N) m.east[i] = v;
      else m.south[i - N * N] = v;
    }
    return m;
  }

  /** A new floor. Cells in `keep` stay exactly as they were in `prev`, so nobody ever sees a wall move. */
  public static make(prev: Maze | null = null, keep: Set<number> = new Set()): Maze {
    const m = new Maze();
    const root = Array.from({ length: N * N }, (_, i) => i);
    const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
    const free: Array<[number, number, Uint8Array]> = [];
    const open = (a: number, b: number, side: Uint8Array): void => {
      side[a] = 1;
      root[find(a)] = find(b);
    };
    for (let i = 0; i < N * N; i++) {
      const c = i % N;
      const links: Array<[number, Uint8Array, Uint8Array | undefined]> = [];
      if (c < N - 1) links.push([i + 1, m.east, prev?.east]);
      if (i < N * (N - 1)) links.push([i + N, m.south, prev?.south]);
      for (const [j, side, was] of links) {
        const lift = i < N && j === i + 1 && (i === LIFT_COL - 1 || i === LIFT_COL);
        if (lift) open(i, j, side);
        else if (was && keep.has(i) && keep.has(j)) {
          if (was[i]) open(i, j, side);
        } else free.push([i, j, side]);
      }
    }
    for (let i = free.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [free[i], free[j]] = [free[j], free[i]];
    }
    const shut: typeof free = [];
    for (const e of free) {
      if (find(e[0]) !== find(e[1])) open(e[0], e[1], e[2]);
      else shut.push(e);
    }
    // Loops: a corridor with one way in is a trap, and too many of those is a chore
    for (const [a, b, side] of shut) {
      const dead = m.ways(a).length === 1 || m.ways(b).length === 1;
      if (Math.random() < (dead ? 0.27 : 0.07)) side[a] = 1;
    }
    return m;
  }

  /** Which of the four sides of a cell are open: indexes into DIRS. */
  public ways(i: number): number[] {
    const out: number[] = [];
    if (i % N < N - 1 && this.east[i]) out.push(0);
    if (i < N * (N - 1) && this.south[i]) out.push(1);
    if (i % N > 0 && this.east[i - 1]) out.push(2);
    if (i >= N && this.south[i - N]) out.push(3);
    return out;
  }

  /** Steps from one cell to every other. */
  public steps(from: number): Int16Array {
    const d = new Int16Array(N * N).fill(-1);
    d[from] = 0;
    const q = [from];
    for (let k = 0; k < q.length; k++) {
      for (const w of this.ways(q[k])) {
        const j = q[k] + DIRS[w][0] + DIRS[w][1] * N;
        if (d[j] >= 0) continue;
        d[j] = d[q[k]] + 1;
        q.push(j);
      }
    }
    return d;
  }

  /** Everybody's desk is at the end of something. */
  public desks(): Desk[] {
    const out: Desk[] = [];
    for (let i = 0; i < N * N; i++) {
      const c = i % N;
      if (i < N && Math.abs(c - LIFT_COL) <= 1) continue;
      if (i >= N * (N - 1) && LOBBY_GAPS.includes(c)) continue;
      const w = this.ways(i);
      if (w.length !== 1) continue;
      const dx = -DIRS[w[0]][0];
      const dz = -DIRS[w[0]][1];
      out.push({ cell: i, dx, dz, yaw: Math.atan2(-dx, -dz) });
    }
    return out;
  }

  /** One placement per closed side, lying along X at yaw 0. */
  public panels(): Placement[] {
    const out: Placement[] = [];
    for (let i = 0; i < N * N; i++) {
      if (i % N < N - 1 && !this.east[i]) out.push({ x: cellX(i) + CELL / 2, y: 0, z: cellZ(i), yaw: Math.PI / 2 });
      if (i < N * (N - 1) && !this.south[i]) out.push({ x: cellX(i), y: 0, z: cellZ(i) + CELL / 2, yaw: 0 });
    }
    for (const c of LOBBY_COLS) if (!LOBBY_GAPS.includes(c)) out.push({ x: X0 + (c + 0.5) * CELL, y: 0, z: 0, yaw: 0 });
    return out;
  }

  public boxes(): BoxCollider[] {
    // A little over 2.1 so the game treats them as walls you cannot reach through
    const out = this.panels().map((p) => boxCollider(p.x, p.z, p.yaw ? 0.1 : CELL + 0.1, p.yaw ? CELL + 0.1 : 0.1, 0, 2.2));
    for (const d of this.desks()) {
      const x = cellX(d.cell) + d.dx * 1.06;
      const z = cellZ(d.cell) + d.dz * 1.06;
      out.push(boxCollider(x, z, d.dx ? 0.75 : 1.5, d.dx ? 1.5 : 0.75, 0, 0.9));
    }
    return out;
  }
}

/** Where a body can walk, on a grid fine enough for doorways. */
export class Nav {
  private free: Uint8Array;
  private from: Int32Array;
  private w: number;
  private h: number;
  private static readonly RES = 0.5;

  constructor(private x0: number, private z0: number, x1: number, z1: number, boxes: BoxCollider[], y = 0, pad = 0.36) {
    const R = Nav.RES;
    this.w = Math.ceil((x1 - x0) / R);
    this.h = Math.ceil((z1 - z0) / R);
    this.free = new Uint8Array(this.w * this.h).fill(1);
    this.from = new Int32Array(this.w * this.h);
    for (const b of boxes) {
      if (b.maxY < y + 0.3 || b.minY > y + 1.8) continue;
      const i0 = Math.max(0, Math.ceil((b.minX - pad - x0) / R - 0.5));
      const i1 = Math.min(this.w - 1, Math.floor((b.maxX + pad - x0) / R - 0.5));
      const j0 = Math.max(0, Math.ceil((b.minZ - pad - z0) / R - 0.5));
      const j1 = Math.min(this.h - 1, Math.floor((b.maxZ + pad - z0) / R - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.free[j * this.w + i] = 0;
    }
  }

  private idx(x: number, z: number): number {
    const i = Math.min(this.w - 1, Math.max(0, Math.floor((x - this.x0) / Nav.RES)));
    const j = Math.min(this.h - 1, Math.max(0, Math.floor((z - this.z0) / Nav.RES)));
    if (this.free[j * this.w + i]) return j * this.w + i;
    let best = -1;
    let bd = 1e9;
    for (let dj = -4; dj <= 4; dj++) {
      for (let di = -4; di <= 4; di++) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= this.w || b >= this.h || !this.free[b * this.w + a]) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = b * this.w + a;
        }
      }
    }
    return best;
  }

  private at(i: number): [number, number] {
    return [this.x0 + ((i % this.w) + 0.5) * Nav.RES, this.z0 + (Math.floor(i / this.w) + 0.5) * Nav.RES];
  }

  public isFree(x: number, z: number): boolean {
    const i = Math.floor((x - this.x0) / Nav.RES);
    const j = Math.floor((z - this.z0) / Nav.RES);
    return i >= 0 && j >= 0 && i < this.w && j < this.h && this.free[j * this.w + i] === 1;
  }

  private clear(ax: number, az: number, bx: number, bz: number): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
    for (let k = 1; k <= n; k++) if (!this.isFree(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return false;
    return true;
  }

  /** The next few straight lines from here to there, or null if there is no way. */
  public path(ax: number, az: number, bx: number, bz: number): Array<[number, number]> | null {
    const s = this.idx(ax, az);
    const t = this.idx(bx, bz);
    if (s < 0 || t < 0) return null;
    const { w, h, free, from } = this;
    from.fill(-1);
    from[t] = t;
    const q = [t];
    for (let k = 0; k < q.length && from[s] < 0; k++) {
      const c = q[k];
      const i = c % w;
      const j = (c / w) | 0;
      for (const [di, dj] of DIRS) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= w || b >= h) continue;
        const n = b * w + a;
        if (!free[n] || from[n] >= 0) continue;
        from[n] = c;
        q.push(n);
      }
    }
    if (from[s] < 0) return null;
    const pts: Array<[number, number]> = [];
    let px = ax;
    let pz = az;
    let c = s;
    while (c !== t && pts.length < 60) {
      // As far along as can be walked in a straight line
      let far = from[c];
      for (let n = far, k = 0; k < 24; k++) {
        const [x, z] = this.at(n);
        if (this.clear(px, pz, x, z)) far = n;
        if (n === t) break;
        n = from[n];
      }
      c = far;
      [px, pz] = this.at(c);
      pts.push([px, pz]);
    }
    return pts;
  }
}
