import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { BoxCollider, hasLineOfSight, makeBoxFromCenter } from './collision';
import { Interactable } from './interactable';
import { slab, speckle, surface, swatch } from './level';

export type OuterDistrict = 'residential' | 'midtown' | 'downtown';

export interface OuterCityCallbacks {
  onCityEvent?: (id: string, pos?: THREE.Vector3) => void;
}

/**
 * The Expanded Outer City south of the raised expressway:
 *   Z 188..274  Residential  — Vesper Heights: detached houses, a small park with a playground
 *                               that moves on its own, a church + walled cemetery, one enterable home.
 *   Z 138..188  Midtown      — brick/limestone 4–7 storey blocks, diner, cinema, TV shop, laundromat.
 *   Z  84..138   Downtown    — Vesper Square (statue, fountain, sealed subway) and the tower core,
 *                               art-deco hotels & trust towers rising into the violet fog.
 *
 * The player walks north (decreasing Z) from spawn at Z=264 to the arrival block at Z=82 and onward
 * to the X.E.A. tower exactly as before. Everything here is pure eerie liminal exploration: blank
 * interiors, blank signs, a city built from somebody's half-remembered downtown — plus pale porcelain
 * heads that peek, tilt and stare around building corners, then vanish when approached.
 */
export class VioletOuterCity {
  public readonly root = new THREE.Group();
  public readonly colliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];

  // --- City grid constants ---
  public static readonly X_MIN = -150;
  public static readonly X_MAX = 150;
  public static readonly Z_MIN = 84;
  public static readonly Z_MAX = 274;
  public static readonly VESPER_ROAD = 8.2;
  public static readonly VESPER_WALK = 12.2;

  private cb: OuterCityCallbacks;
  private mats!: OuterMats;
  private signs: Record<string, THREE.Material> = {};
  private cornerCands: CornerCand[] = [];
  private outerLights: Array<{ light: THREE.PointLight; x: number; z: number }> = [];
  private peekers: Peeker[] = [];
  private peekerFirstSeen = false;
  private peekerModel: THREE.Object3D | null = null;
  private peekerActive: Peeker | null = null;
  private peekerSightings = 0;
  private peekerCooldownUntil = 0;
  private peekerGleamMat = new THREE.MeshBasicMaterial({ color: 0xd8d2f4 });
  private camDirTmp = new THREE.Vector3();
  private enterables: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; id: string; fired: boolean }> = [];
  private midtownAnnounced = false;
  private coreAnnounced = false;

  // Animated set pieces (held so batchStatic leaves them alone)
  private swings: THREE.Group[] = [];
  private spinner: THREE.Group | null = null;
  private flickerPanes: THREE.Mesh[] = [];
  private tickerTextures: THREE.Texture[] = [];
  private halvorsenMannequins: Array<{
    group: THREE.Group;
    head: THREE.Object3D | null;
    baseYaw: number;
    targetYaw: number;
    targetHeadYaw: number;
    worldPos: THREE.Vector3;
  }> = [];
  private menacingSprites: THREE.Mesh[] = [];
  private menacingBoost = 0;

  // Interactive town toys & rewards (stored on instance so batchStatic preserves them!)
  private kickableCone: {
    group: THREE.Group;
    vel: THREE.Vector3;
    angVel: THREE.Vector3;
    grounded: boolean;
  } | null = null;
  private homeTvScreen: THREE.Mesh | null = null;
  private homeTvMode = 0;
  private homeToastSlices: THREE.Mesh[] = [];
  private homeToastTimer = 0;
  private gnomeGroup: THREE.Group[] = [];
  private duckGroup: THREE.Group | null = null;
  private duckSquash = 0;
  private spinnerBoost = 0;
  private coffeeState: 'idle' | 'brewing' | 'ready' = 'idle';
  private coffeeTimer = 0;
  private coffeeCupsDrunk = 0;
  private coffeeCarafeFill: THREE.Mesh | null = null;
  private coffeeLedMat: THREE.MeshBasicMaterial | null = null;
  private coffeeMugGroup: THREE.Group | null = null;
  private coffeeSteamPuffs: THREE.Mesh[] = [];
  private coffeeInteractable: Interactable | null = null;
  private jukeboxArchMat: THREE.MeshBasicMaterial | null = null;
  private jukeboxPlaying = 0;
  private registerDrawer: THREE.Group | null = null;
  private registerOpen = false;
  private popcornKernels: THREE.Mesh[] = [];
  private popcornActive = 0;
  private tvWallChannel = 0;
  private washerDrum: THREE.Group | null = null;
  private washerSpin = 0;
  private hotelBellBtn: THREE.Mesh | null = null;
  private hotelBellBounce = 0;
  private roofGeom: THREE.BufferGeometry | null = null;
  private treeCanopyGeo: THREE.BufferGeometry | null = null;
  private treeTrunkGeo: THREE.BufferGeometry | null = null;
  private treeBranchGeo: THREE.BufferGeometry | null = null;
  private yewBodyGeo: THREE.BufferGeometry | null = null;

  // Shared peeker materials (the sculpted head itself comes from models/peeker_head.glb)
  private voidBlackMat!: THREE.MeshBasicMaterial;

  // Street layout tables
  private readonly streets: Array<{ name: string; z: number; road: number; walk: number; roadKey: string }> = [
    { name: '9th', z: 114, road: 4.0, walk: 2.6, roadKey: 'Ninth' },
    { name: '11th', z: 146, road: 5.0, walk: 3.0, roadKey: 'Eleventh' },
    { name: 'Foundry', z: 181, road: 4.4, walk: 2.8, roadKey: 'Foundry' },
    { name: 'Orchard', z: 214, road: 4.4, walk: 2.8, roadKey: 'Orchard' },
    { name: 'Maple', z: 248, road: 4.4, walk: 2.8, roadKey: 'Maple' },
  ];
  private readonly avenues: Array<{ name: string; x: number; road: number; walk: number }> = [
    { name: 'Meridian W', x: -58, road: 4.6, walk: 2.6 },
    { name: 'Vesper', x: 0, road: 8.2, walk: 4.0 },
    { name: 'Meridian E', x: 58, road: 4.6, walk: 2.6 },
    { name: 'Outer W', x: -107, road: 4.4, walk: 2.8 },
    { name: 'Outer E', x: 107, road: 4.4, walk: 2.8 },
  ];

  constructor(cb: OuterCityCallbacks) {
    this.cb = cb;
    this.buildMaterials();
    this.buildGroundAndRoads();
    this.buildResidentialDistrict();
    this.buildMidtownDistrict();
    this.buildDowntownDistrict();
    this.buildPerimeterAndInfill();
    this.buildPeekers();
    void this.loadPeekerModel();
    void this.flickerPanes;
    // Cache world positions of all OuterCity PointLights for 24m proximity culling (prevents 49 lights starving WebGL!)
    this.root.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    for (const entry of this.outerLights) {
      entry.light.getWorldPosition(wp);
      entry.x = wp.x;
      entry.z = wp.z;
    }
  }

  // =========================================================================
  // GROUND HEIGHT (new city area: Z >= 82)
  // =========================================================================

  /** Road = 0.0, sidewalk/plaza = 0.06, enterable interiors = 0.10, park/square layered paving, plaza subway stairs slope down. */
  public groundHeightAt(x: number, z: number): number {
    // Vesper Square sealed subway stairwell (west block of Vesper Square): descends northward
    if (x > -20.9 && x < -18.1 && z > 123.4 && z < 128.6) {
      const t = THREE.MathUtils.clamp((128.6 - z) / 5.2, 0, 1);
      return 0.06 - 1.51 * t;
    }
    // Vesper Heights Park layered surfaces (prevent foot-sinking on lawn 0.115, paths 0.15, central circle 0.19)
    if (x >= -99.3 && x <= -65.7 && z >= 221.8 && z <= 240.2) {
      const dr = Math.hypot(x + 82.5, z - 231.0);
      if (dr <= 2.25) return 0.21;
      if (dr <= 3.05) return 0.19;
      if (Math.abs(x + 82.5) <= 1.05 || Math.abs(z - 231.0) <= 1.05) return 0.15;
      return 0.115;
    }
    // Vesper Square layered paving (0.10 plaza, 0.135 stone paths, 0.17 fountain disc)
    if (x >= -50.8 && x <= -12.2 && z >= 120.6 && z <= 138.0) {
      const inCut = x >= -21.2 && x <= -17.8 && z >= 123.1 && z <= 128.8;
      if (!inCut) {
        if (Math.hypot(x + 31.5, z - 129.0) <= 5.65) return 0.17;
        const onEwPath = Math.abs(z - 129.0) <= 1.3 && x >= -46.6 && x <= -14.2;
        const onNsPath = Math.abs(x + 31.5) <= 1.3 && z >= 122.6 && z <= 135.6;
        if (onEwPath || onNsPath) return 0.135;
        return 0.10;
      }
    }
    for (const av of this.avenues) {
      if (Math.abs(x - av.x) <= av.road) return 0.0;
    }
    for (const st of this.streets) {
      if (Math.abs(z - st.z) <= st.road) return 0.0;
    }
    for (const e of this.enterables) {
      if (x >= e.minX && x <= e.maxX && z >= e.minZ && z <= e.maxZ) return 0.1;
    }
    return 0.06;
  }

  public districtAt(z: number): OuterDistrict {
    if (z >= 186) return 'residential';
    if (z >= 138) return 'midtown';
    return 'downtown';
  }

  // =========================================================================
  // MATERIALS
  // =========================================================================

  private makeSignMat(text: string, opts: { bg?: string; fg?: string; accent?: string; seed?: number; w?: number; h?: number; font?: number } = {}): THREE.MeshStandardMaterial {
    const W = opts.w ?? 512;
    const H = opts.h ?? 96;
    const bg = opts.bg ?? '#17131e';
    const fg = opts.fg ?? '#d8c9ef';
    const accent = opts.accent ?? '#6f5c8f';
    const tex = swatch(W, H, opts.seed ?? (text.length * 37 + 5), (c, w, h) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = accent;
      c.lineWidth = Math.max(3, h * 0.055);
      c.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
      c.fillStyle = fg;
      let fs = opts.font ?? Math.floor(h * (text.length > 13 ? 0.46 : 0.58));
      c.font = `bold ${fs}px Georgia, "Times New Roman", serif`;
      const maxW = w - h * 0.36;
      const mw = c.measureText(text).width;
      if (mw > maxW) {
        fs = Math.max(8, Math.floor((fs * maxW) / mw));
        c.font = `bold ${fs}px Georgia, "Times New Roman", serif`;
      }
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, w / 2, h / 2 + fs * 0.05);
    });
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.04, emissive: new THREE.Color(fg), emissiveMap: tex, emissiveIntensity: 0.10 });
  }

  private sign(key: string, text: string, opts: Parameters<VioletOuterCity['makeSignMat']>[1] = {}): THREE.Material {
    let m = this.signs[key];
    if (!m) {
      m = this.makeSignMat(text, opts);
      this.signs[key] = m;
    }
    return m;
  }

  private buildMaterials(): void {
    const tex = (seed: number, draw: (c: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void, opts: THREE.MeshStandardMaterialParameters = {}) =>
      surface(swatch(64, 64, seed, draw), opts);

    const asphalt = tex(301, speckle('#23212b', ['#1a1820', '#2c2a36', '#201e28'], 1.0, 2));
    const sidewalk = tex(302, (c, w, h, r) => {
      speckle('#56545c', ['#494750', '#63606b', '#4f4d57'], 0.75)(c, w, h, r);
      c.fillStyle = '#3a3842';
      for (let y = 0; y < h; y += 32) c.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 1, h);
    });
    const brickRed = tex(303, (c, w, h, r) => {
      speckle('#5d3a3f', ['#4b2c33', '#6d474d'], 0.95)(c, w, h, r);
      c.fillStyle = '#2b1d22';
      for (let y = 0; y < h; y += 8) {
        c.fillRect(0, y, w, 1);
        const off = (y / 8) % 2 === 0 ? 0 : 8;
        for (let x = off; x < w; x += 16) c.fillRect(x, y, 1, 8);
      }
    });
    const brickDark = tex(304, (c, w, h, r) => {
      speckle('#46343d', ['#382932', '#55414c'], 0.95)(c, w, h, r);
      c.fillStyle = '#20171c';
      for (let y = 0; y < h; y += 8) {
        c.fillRect(0, y, w, 1);
        const off = (y / 8) % 2 === 0 ? 0 : 8;
        for (let x = off; x < w; x += 16) c.fillRect(x, y, 1, 8);
      }
    });
    const limestone = tex(305, (c, w, h, r) => {
      speckle('#716c73', ['#5e595f', '#807b82'], 0.8)(c, w, h, r);
      c.fillStyle = '#413e45';
      for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 1, h);
    });
    const stoneDark = tex(306, (c, w, h, r) => {
      speckle('#514d57', ['#43404a', '#5e5a65'], 0.8)(c, w, h, r);
      c.fillStyle = '#2e2b34';
      for (let y = 0; y < h; y += 21) c.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 42) c.fillRect(x, 0, 1, h);
    });
    const concrete = tex(307, (c, w, h, r) => {
      speckle('#64616c', ['#57545e', '#716e79'], 0.65)(c, w, h, r);
      c.fillStyle = '#45424b';
      for (let y = 0; y < h; y += 32) c.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 16) c.fillRect(x, 0, 1, h);
    }, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const stuccoTan = tex(308, speckle('#7a6c5f', ['#6b5e53', '#897a6c'], 0.8, 3));
    const slateBlue = tex(309, (c, w, h, r) => {
      speckle('#4f5d6b', ['#42505d', '#5c6a78'], 0.7)(c, w, h, r);
      c.fillStyle = '#2f3a45';
      for (let y = 0; y < h; y += 10) c.fillRect(0, y, w, 1);
    });
    const lawn = tex(310, (c, w, h, r) => {
      speckle('#354439', ['#2b382f', '#405044', '#37473b'], 1.1, 2)(c, w, h, r);
      c.fillStyle = '#28342c';
      for (let i = 0; i < 14; i++) c.fillRect((r() * w) | 0, 0, 1, h);
    }, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const gravel = tex(311, speckle('#4b4750', ['#403c45', '#57525d', '#36333b'], 1.2, 2));

    this.mats = {
      asphalt,
      sidewalk,
      paint: new THREE.MeshStandardMaterial({
        color: 0x7d7686, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      }),
      paintYellow: new THREE.MeshStandardMaterial({
        color: 0x7d6c4b, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      }),
      brickRed,
      brickDark,
      limestone,
      stoneDark,
      concrete,
      stuccoTan,
      slateBlue,
      lawn,
      gravel,
      roof: new THREE.MeshStandardMaterial({ color: 0x221e28, roughness: 0.88 }),
      roofMoss: new THREE.MeshStandardMaterial({ color: 0x252a28, roughness: 0.92 }),
      // Oppressive dead charcoal glass with only rare, eerie, dim phosphor-grey or pale-amber curtains/blinds
      windowDark: new THREE.MeshStandardMaterial({ color: 0x0c0e15, roughness: 0.24, metalness: 0.26 }),
      windowLit: new THREE.MeshBasicMaterial({ color: 0x4b4658 }),
      windowAmber: new THREE.MeshBasicMaterial({ color: 0x6b5136 }),
      windowRed: new THREE.MeshBasicMaterial({ color: 0x52262e }),
      glass: new THREE.MeshStandardMaterial({ color: 0x7c849e, roughness: 0.16, metalness: 0.12, transparent: true, opacity: 0.24 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x191820, roughness: 0.58, metalness: 0.30 }),
      brass: new THREE.MeshStandardMaterial({ color: 0x7a6842, roughness: 0.40, metalness: 0.68 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0x757884, roughness: 0.32, metalness: 0.72 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x3b281e, roughness: 0.80 }),
      woodDoor: new THREE.MeshStandardMaterial({ color: 0x482f23, roughness: 0.72 }),
      hedge: new THREE.MeshStandardMaterial({ color: 0x1e2522, roughness: 0.96 }),
      leaf: new THREE.MeshStandardMaterial({ color: 0x2b302e, roughness: 0.96 }),
      leafDark: new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.96 }),
      leafRust: new THREE.MeshStandardMaterial({ color: 0x3d302c, roughness: 0.95 }),
      bark: new THREE.MeshStandardMaterial({ color: 0x231c1a, roughness: 0.94 }),
      iron: new THREE.MeshStandardMaterial({ color: 0x18181f, roughness: 0.54, metalness: 0.48 }),
      awningRed: new THREE.MeshStandardMaterial({ color: 0x4a202a, roughness: 0.88 }),
      awningGreen: new THREE.MeshStandardMaterial({ color: 0x1e3530, roughness: 0.88 }),
      awningViolet: new THREE.MeshStandardMaterial({ color: 0x312642, roughness: 0.88 }),
      awningCream: new THREE.MeshStandardMaterial({ color: 0x736858, roughness: 0.90 }),
      carTeal: new THREE.MeshStandardMaterial({ color: 0x293e44, roughness: 0.58, metalness: 0.24 }),
      carMaroon: new THREE.MeshStandardMaterial({ color: 0x45242c, roughness: 0.58, metalness: 0.24 }),
      carOchre: new THREE.MeshStandardMaterial({ color: 0x5c4e32, roughness: 0.58, metalness: 0.24 }),
      carCream: new THREE.MeshStandardMaterial({ color: 0x706c62, roughness: 0.58, metalness: 0.24 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x121116, roughness: 0.96 }),
      trafficCone: new THREE.MeshStandardMaterial({ color: 0x8f4324, roughness: 0.92, metalness: 0.0 }),
      lampGlow: new THREE.MeshBasicMaterial({ color: 0xd4b57e }),
      neonViolet: new THREE.MeshStandardMaterial({ color: 0x382c4a, emissive: 0x6a5490, emissiveIntensity: 0.14, roughness: 0.76 }),
      neonPink: new THREE.MeshStandardMaterial({ color: 0x452c38, emissive: 0x7a4c64, emissiveIntensity: 0.12, roughness: 0.78 }),
      neonRed: new THREE.MeshStandardMaterial({ color: 0x422026, emissive: 0x702c34, emissiveIntensity: 0.14, roughness: 0.76 }),
      water: new THREE.MeshStandardMaterial({ color: 0x232f40, roughness: 0.12, metalness: 0.55 }),
      // Interiors — pale, institutional, never textured with a past
      intWall: new THREE.MeshStandardMaterial({ color: 0x8f9a8c, roughness: 0.93 }),
      intWallCream: new THREE.MeshStandardMaterial({ color: 0xa59d88, roughness: 0.93 }),
      intWallRose: new THREE.MeshStandardMaterial({ color: 0x8b7078, roughness: 0.93 }),
      intFloor: new THREE.MeshStandardMaterial({ color: 0x5f4a3c, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
      intTileLight: new THREE.MeshStandardMaterial({ color: 0x9a958a, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
      intTileDark: new THREE.MeshStandardMaterial({ color: 0x3a3338, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
      intCarpet: new THREE.MeshStandardMaterial({ color: 0x4f2b33, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
      intProp: new THREE.MeshStandardMaterial({ color: 0xa9987c, roughness: 0.86 }),
      intWhite: new THREE.MeshStandardMaterial({ color: 0xbdb8ae, roughness: 0.88, emissive: 0x1a1820, emissiveIntensity: 0.3 }),
      intShadow: new THREE.MeshStandardMaterial({ color: 0x3d3735, roughness: 0.88 }),
      vinylRed: new THREE.MeshStandardMaterial({ color: 0x6a2c34, roughness: 0.62 }),
      porcelain: tex(312, speckle('#c9c2cf', ['#b5aeba', '#d6d0dc'], 0.5, 2), { roughness: 0.62, metalness: 0.02, emissive: new THREE.Color(0x221c2c), emissiveIntensity: 0.5 }),
    } as OuterMats;

    this.voidBlackMat = new THREE.MeshBasicMaterial({ color: 0x050407 });
  }

  // =========================================================================
  // LOW-LEVEL HELPERS
  // =========================================================================

  private rnd(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  private fire(id: string, pos?: THREE.Vector3): void {
    this.cb.onCityEvent?.(id, pos);
  }

  private grp(x: number, z: number, rotY = 0): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.root.add(g);
    return g;
  }

  private box(
    parent: THREE.Object3D,
    mat: THREE.Material,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    tile = 2
  ): THREE.Mesh {
    const m = slab(mat, lx, ly, lz, sx, sy, sz, tile);
    parent.add(m);
    return m;
  }

  private wbox(mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, tile = 2): THREE.Mesh {
    return this.box(this.root, mat, x, y, z, sx, sy, sz, tile);
  }

  private l2w(g: THREE.Group, lx: number, lz: number): [number, number] {
    const c = Math.cos(g.rotation.y);
    const s = Math.sin(g.rotation.y);
    return [g.position.x + lx * c + lz * s, g.position.z - lx * s + lz * c];
  }

  private local(g: THREE.Group, lx: number, ly: number, lz: number): THREE.Vector3 {
    const [x, z] = this.l2w(g, lx, lz);
    return new THREE.Vector3(x, ly, z);
  }

  private col(cx: number, cz: number, sx: number, sz: number, y0: number, y1: number): void {
    this.colliders.push(makeBoxFromCenter(cx, (y0 + y1) / 2, cz, sx, y1 - y0, sz));
  }

  private colLocal(g: THREE.Group, lx: number, lz: number, sx: number, sz: number, y0: number, y1: number): void {
    const [wx, wz] = this.l2w(g, lx, lz);
    const c = Math.abs(Math.cos(g.rotation.y));
    const s = Math.abs(Math.sin(g.rotation.y));
    this.col(wx, wz, c * sx + s * sz, s * sx + c * sz, y0, y1);
  }

  private addInteractable(
    id: string,
    label: string,
    position: THREE.Vector3,
    size: [number, number, number],
    radius: number,
    eventId: string,
    opts?: { repeatable?: boolean; onUse?: (item: Interactable) => void; target?: THREE.Object3D }
  ): Interactable {
    let used = false;
    const item: Interactable = {
      id,
      label,
      position,
      size,
      radius,
      target: opts?.target,
      enabled: () => (opts?.repeatable ? true : !used),
      onInteract: () => {
        if (!opts?.repeatable) used = true;
        opts?.onUse?.(item);
        const firePos = opts?.target ? opts.target.getWorldPosition(new THREE.Vector3()) : position.clone();
        this.fire(eventId, firePos);
      },
    };
    this.interactables.push(item);
    return item;
  }

  private addEnterable(minX: number, maxX: number, minZ: number, maxZ: number, autoEventId?: string): void {
    this.enterables.push({ minX, maxX, minZ, maxZ, id: autoEventId ?? '', fired: !autoEventId });
  }

  private light(parent: THREE.Object3D, x: number, y: number, z: number, color: number, intensity: number, dist: number, decay = 1.5): THREE.PointLight {
    const l = new THREE.PointLight(color, intensity, dist, decay);
    l.position.set(x, y, z);
    parent.add(l);
    this.outerLights.push({ light: l, x, z });
    return l;
  }

  private registerCorners(g: THREE.Group, w: number, d: number, h: number, inset = 0): void {
    const c = Math.cos(g.rotation.y);
    const s = Math.sin(g.rotation.y);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * (w / 2 - inset);
        const lz = sz * (d / 2 - inset);
        const [x, z] = this.l2w(g, lx, lz);
        const rawNx = sx * c + sz * s;
        const rawNz = -sx * s + sz * c;
        const inv = 1 / (Math.hypot(rawNx, rawNz) || 1);
        this.cornerCands.push({ x, z, nx: rawNx * inv, nz: rawNz * inv, h });
      }
    }
  }

  // =========================================================================
  // GROUND, ROADS, SIDEWALKS, MARKINGS
  // =========================================================================

  private buildGroundAndRoads(): void {
    const m = this.mats;
    const X0 = VioletOuterCity.X_MIN, X1 = VioletOuterCity.X_MAX;
    const Z0 = VioletOuterCity.Z_MIN, Z1 = VioletOuterCity.Z_MAX;

    // Catch-all dark base well below every road/sidewalk surface (top y = -0.20, zero grazing Z-fighting!)
    this.wbox(m.gravel, (X0 + X1) / 2 - 1, -0.32, (Z0 + Z1) / 2, X1 - X0 + 6, 0.24, Z1 - Z0 + 6, 4);

    // --- N-S avenues: continuous road slabs (top y = 0.0) from Z=82 to Z=274 ---
    const zRoadCenter = 178.0;
    const zRoadLen = 192.0;
    for (const av of this.avenues) {
      this.wbox(m.asphalt, av.x, -0.12, zRoadCenter, av.road * 2, 0.24, zRoadLen, 3);
    }
    // --- E-W streets: road segments between the N-S road corridors (no overlapping slabs) ---
    const xSegments: Array<[number, number]> = [
      [-150, -111.4],
      [-102.6, -62.6],
      [-53.4, -8.2],
      [8.2, 53.4],
      [62.6, 102.6],
      [111.4, 150],
    ];
    for (const st of this.streets) {
      for (const [xa, xb] of xSegments) {
        this.wbox(m.asphalt, (xa + xb) / 2, -0.12, st.z, xb - xa, 0.24, st.road * 2, 3);
      }
    }

    // --- Sidewalk slabs (top y = 0.06, 0.26 thick centered at -0.07) ---
    const walkSlab = (x0: number, x1: number, z0: number, z1: number) => {
      this.wbox(m.sidewalk, (x0 + x1) / 2, -0.07, (z0 + z1) / 2, x1 - x0, 0.26, z1 - z0, 2);
    };
    // 1) Building blocks (full rectangles between street corridors)
    const blockXs: Array<[number, number]> = [
      [-150, -114.2],
      [-99.8, -65.2],
      [-50.8, -12.2],
      [12.2, 50.8],
      [65.2, 99.8],
      [114.2, 150],
    ];
    const blockZs: Array<[number, number]> = [
      [84, 107.4],
      [120.6, 138.0],
      [154.0, 173.8],
      [188.2, 206.8],
      [221.2, 240.8],
      [255.2, 274.0],
    ];
    for (const [bx0, bx1] of blockXs) {
      for (const [bz0, bz1] of blockZs) {
        if (bx0 === -50.8 && bz0 === 120.6) continue; // Vesper Square: built in pieces around the subway stairwell opening
        walkSlab(bx0, bx1, bz0, bz1);
      }
    }
    // Vesper Square block (W0 / B4) with a rectangular opening for the sealed subway stairs
    {
      const hx0 = -21.2, hx1 = -17.8, hz0 = 123.1, hz1 = 128.8;
      walkSlab(-50.8, hx0, 120.6, 138.0);
      walkSlab(hx1, -12.2, 120.6, 138.0);
      walkSlab(hx0, hx1, 120.6, hz0);
      walkSlab(hx0, hx1, hz1, 138.0);
    }
    // 2) E-W street sidewalk strips (between N-S road corridors)
    for (const st of this.streets) {
      const za = st.z - st.road - st.walk;
      const zb = st.z + st.road + st.walk;
      // Block intervals only: the corner squares belong exclusively to the N-S strips below, so no
      // two sidewalk slabs ever cover the same ground (they used to be exactly coplanar at corners).
      for (const [xa, xb] of blockXs) {
        walkSlab(xa, xb, za, st.z - st.road);
        walkSlab(xa, xb, st.z + st.road, zb);
      }
    }
    // 3) N-S avenue sidewalk strips (between E-W road corridors)
    const ewRoadBands: Array<[number, number]> = this.streets.map((s) => [s.z - s.road, s.z + s.road]);
    const zSegments: Array<[number, number]> = [];
    {
      let cursor = Z0;
      for (const [za, zb] of [...ewRoadBands].sort((a, b) => a[0] - b[0])) {
        if (za > cursor) zSegments.push([cursor, za]);
        cursor = Math.max(cursor, zb);
      }
      if (cursor < Z1) zSegments.push([cursor, Z1]);
    }
    for (const av of this.avenues) {
      for (const [za, zb] of zSegments) {
        walkSlab(av.x - av.road - av.walk, av.x - av.road, za, zb);
        walkSlab(av.x + av.road, av.x + av.road + av.walk, za, zb);
      }
    }

    // --- Faded lane dashes ---
    // Single-sided horizontal paint quads at y = 0.022 with strong negative polygonOffset & renderOrder = 2:
    // completely eliminates grazing-angle depth fighting between paint, road, and sidewalks!
    const dash = (x: number, z: number, sx: number, sz: number, mat: THREE.Material = m.paint) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), mat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.position.set(x, 0.022, z);
      mesh.renderOrder = 2;
      this.root.add(mesh);
    };
    const curbGutterMat = new THREE.MeshStandardMaterial({
      color: 0x3b3842,
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const inEwRoad = (z: number) => this.streets.some((s) => Math.abs(z - s.z) < s.road + 2.2);
    const inNsRoad = (x: number) => this.avenues.some((a) => Math.abs(x - a.x) < a.road + 2.2);
    for (const av of this.avenues) {
      for (let z = 87; z < 271; z += 7.5) {
        if (inEwRoad(z)) continue;
        // Avoid overlapping the yellow double center-line stretch at the south residential entrance of Vesper
        if (av.x === 0 && z >= 255.5) continue;
        dash(av.x, z, 0.13, 2.2);
      }
      // Segmented curb gutter lines ONLY between E-W street intersections (never cutting through crosswalks!)
      for (const [za, zb] of zSegments) {
        const gLen = zb - za - 0.16;
        if (gLen <= 1.0) continue;
        const gMid = (za + zb) * 0.5;
        for (const side of [-1, 1]) {
          const gMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, gLen), curbGutterMat);
          gMesh.rotation.x = -Math.PI * 0.5;
          gMesh.position.set(av.x + side * (av.road - 0.12), 0.014, gMid);
          gMesh.renderOrder = 1;
          this.root.add(gMesh);
        }
      }
    }
    for (const st of this.streets) {
      for (let x = -146; x < 148; x += 8.0) {
        if (inNsRoad(x)) continue;
        dash(x, st.z, 2.3, 0.13);
      }
    }

    // --- Crosswalks across Vesper at each E-W street ---
    for (const st of this.streets) {
      for (const side of [-1, 1]) {
        const zc = st.z + side * (st.road + 0.95);
        for (let x = -6.3; x <= 6.31; x += 2.1) {
          dash(x, zc, 0.78, 1.7, m.paint);
        }
      }
      // Crosswalks across the E-W street right at Vesper's sidewalks
      for (const side of [-1, 1]) {
        const xc = side * (VioletOuterCity.VESPER_ROAD + 0.95);
        for (let z = st.z - st.road + 0.75; z <= st.z + st.road - 0.74; z += 1.75) {
          dash(xc, z, 1.7, 0.78, m.paint);
        }
      }
    }
    // Faded Manhattan-style double centre lines on Vesper residential stretch (cleanly clear of white dashes!)
    for (let z = 258; z < 273; z += 3.2) {
      dash(-0.14, z, 0.09, 2.0, m.paintYellow);
      dash(0.14, z, 0.09, 2.0, m.paintYellow);
    }
  }

  // =========================================================================
  // SHARED PROPS & SET-DRESSING
  // =========================================================================

  private roofGeo(): THREE.BufferGeometry {
    if (!this.roofGeom) {
      const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
      g.rotateY(Math.PI / 4);
      g.translate(0, 0.5, 0);
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      this.roofGeom = flat;
    }
    return this.roofGeom;
  }

  private addTree(x: number, z: number, s = 1, leaf?: THREE.Material, collide = false, y = 0.06): void {
    const m = this.mats;
    const lm = leaf ?? m.leaf;
    const lm2 = lm === m.leaf ? m.leafDark : m.leaf;
    if (!this.treeTrunkGeo) {
      this.treeTrunkGeo = new THREE.CylinderGeometry(0.11, 0.25, 3.4, 5);
      this.treeBranchGeo = new THREE.CylinderGeometry(0.035, 0.09, 1.75, 4);
      const canopy = new THREE.DodecahedronGeometry(1.0, 0).toNonIndexed();
      canopy.computeVertexNormals();
      this.treeCanopyGeo = canopy;
    }
    const trunkGeo = this.treeTrunkGeo;
    const branchGeo = this.treeBranchGeo!;
    const canopyGeo = this.treeCanopyGeo!;
    const seed = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
    const yaw = (seed % 1) * Math.PI * 2;
    const lean = ((seed * 7.3) % 1 - 0.5) * 0.14;

    // Gnarled slightly leaning dead-winter trunk
    const trunk = new THREE.Mesh(trunkGeo, m.bark);
    trunk.position.set(x, y + 1.65 * s, z);
    trunk.scale.set(s, s, s);
    trunk.rotation.set(lean, yaw, -lean * 0.8);
    this.root.add(trunk);

    // Three jagged crooked winter branches jutting asymmetrically from the upper fork
    for (let bi = 0; bi < 3; bi++) {
      const ang = yaw + bi * 2.15 + ((seed * (bi + 3)) % 0.6);
      const br = new THREE.Mesh(branchGeo, m.bark);
      const bh = (2.6 + bi * 0.32) * s;
      br.position.set(x + Math.cos(ang) * 0.42 * s, y + bh, z + Math.sin(ang) * 0.42 * s);
      br.scale.set(s, (0.85 + (bi % 2) * 0.28) * s, s);
      br.rotation.set(Math.sin(ang) * 0.72, ang, -Math.cos(ang) * 0.72);
      this.root.add(br);
    }

    // Weathered jagged low-poly sparse canopy clusters (never smooth cartoon lollipop spheres!)
    const clusters: Array<[number, number, number, number, number, number, THREE.Material]> = [
      [0.0, 4.15, 0.0, 1.48, 0.82, 1.25, lm],
      [0.85, 3.65, -0.45, 1.05, 0.64, 0.92, lm2],
      [-0.78, 3.85, 0.52, 0.96, 0.58, 1.08, lm],
      [0.25, 4.75, 0.22, 0.82, 0.52, 0.76, lm2],
    ];
    for (let ci = 0; ci < clusters.length; ci++) {
      const [ox, oy, oz, sx2, sy2, sz2, cm] = clusters[ci];
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cl = new THREE.Mesh(canopyGeo, cm);
      cl.position.set(x + (ox * cosY - oz * sinY) * s, y + oy * s, z + (ox * sinY + oz * cosY) * s);
      cl.scale.set(sx2 * s, sy2 * s, sz2 * s);
      cl.rotation.set(ci * 0.7 + lean, yaw + ci * 1.1, ci * 0.45);
      this.root.add(cl);
    }
    if (collide) this.col(x, z, 0.46 * s, 0.46 * s, y, y + 4.0 * s);
  }

  /** Narrow dark jagged upright yew / cypress for churchyards and cemeteries. */
  private addYew(x: number, z: number, s = 1, collide = false): void {
    const m = this.mats;
    if (!this.yewBodyGeo) {
      const g = new THREE.ConeGeometry(0.76, 3.6, 5, 1).toNonIndexed();
      g.computeVertexNormals();
      this.yewBodyGeo = g;
    }
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.19 * s, 1.5 * s, 5), m.bark);
    trunk.position.set(x, 0.75 * s + 0.06, z);
    this.root.add(trunk);
    const low = new THREE.Mesh(this.yewBodyGeo, m.leafDark);
    low.position.set(x, 2.75 * s, z);
    low.scale.set(1.05 * s, 0.82 * s, 0.95 * s);
    low.rotation.y = (x * 1.7 + z * 0.9) % 6.28;
    this.root.add(low);
    const high = new THREE.Mesh(this.yewBodyGeo, m.leafDark);
    high.position.set(x + 0.06 * s, 4.15 * s, z - 0.04 * s);
    high.scale.set(0.72 * s, 0.78 * s, 0.68 * s);
    high.rotation.set(0.06, (x * 2.9 + z * 1.3) % 6.28, -0.05);
    this.root.add(high);
    if (collide) this.col(x, z, 0.5 * s, 0.5 * s, 0.06, 4.0 * s);
  }

  private addHedge(x0: number, x1: number, z0: number, z1: number, h = 0.95, opts: { collide?: boolean; y?: number; mat?: THREE.Material } = {}): void {
    const y = opts.y ?? 0.06;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const sx = Math.abs(x1 - x0) || 0.45;
    const sz = Math.abs(z1 - z0) || 0.45;
    this.box(this.root, opts.mat ?? this.mats.hedge, cx, y + h / 2, cz, sx, h, sz, 1.4);
    if (opts.collide) this.col(cx, cz, sx, sz, y, y + h);
  }

  private addFenceLine(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    openings: Array<[number, number]> = [],
    h = 1.1,
    y = 0.06,
    mat: THREE.Material = this.mats.iron,
    collide = true
  ): void {
    const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const a0 = horiz ? Math.min(x0, x1) : Math.min(z0, z1);
    const a1 = horiz ? Math.max(x0, x1) : Math.max(z0, z1);
    const fixed = horiz ? z0 : x0;
    const ops = [...openings].sort((p, q) => p[0] - q[0]);
    const segs: Array<[number, number]> = [];
    let cur = a0;
    for (const [oa, ob] of ops) {
      if (oa > cur) segs.push([cur, Math.min(oa, a1)]);
      cur = Math.max(cur, ob);
    }
    if (cur < a1) segs.push([cur, a1]);
    const put = (m2: THREE.Material, p: number, py: number, along: number, sy: number, across: number) => {
      if (horiz) this.box(this.root, m2, p, py, fixed, along, sy, across, 1);
      else this.box(this.root, m2, fixed, py, p, across, sy, along, 1);
    };
    for (const [sa, sb] of segs) {
      const len = sb - sa;
      if (len < 0.15) continue;
      put(mat, (sa + sb) / 2, y + h - 0.12, len, 0.09, 0.09);
      put(mat, (sa + sb) / 2, y + 0.32, len, 0.08, 0.08);
      const n = Math.max(1, Math.round(len / 2.1));
      for (let i = 0; i <= n; i++) {
        put(mat, sa + (len * i) / n, y + h / 2, 0.1, h, 0.1);
      }
      if (collide) {
        if (horiz) this.col((sa + sb) / 2, fixed, len, 0.24, y, y + h);
        else this.col(fixed, (sa + sb) / 2, 0.24, len, y, y + h);
      }
    }
    for (const [oa, ob] of ops) {
      for (const p of [oa, ob]) {
        if (p >= a0 && p <= a1) put(mat, p, y + (h + 0.4) / 2, 0.27, h + 0.4, 0.27);
      }
    }
  }

  private addBench(x: number, z: number, rot = 0, collide = true): void {
    const m = this.mats;
    const g = this.grp(x, z, rot);
    this.box(g, m.wood, 0, 0.46, 0, 1.9, 0.09, 0.56, 1.2);
    this.box(g, m.wood, 0, 0.82, -0.25, 1.9, 0.5, 0.08, 1.2);
    this.box(g, m.iron, -0.8, 0.27, 0, 0.09, 0.46, 0.52, 1);
    this.box(g, m.iron, 0.8, 0.27, 0, 0.09, 0.46, 0.52, 1);
    this.box(g, m.iron, -0.8, 0.72, -0.25, 0.07, 0.62, 0.07, 1);
    this.box(g, m.iron, 0.8, 0.72, -0.25, 0.07, 0.62, 0.07, 1);
    if (collide) this.colLocal(g, 0, 0, 1.9, 0.6, 0.06, 0.9);
  }

  private addStreetLamp(x: number, z: number, rot = 0, opts: { lit?: boolean; real?: boolean; color?: number; intensity?: number; collide?: boolean } = {}): void {
    const m = this.mats;
    const g = this.grp(x, z, rot);
    this.box(g, m.iron, 0, 0.3, 0, 0.36, 0.6, 0.36, 1);
    this.box(g, m.iron, 0, 3.0, 0, 0.13, 5.6, 0.13, 1);
    this.box(g, m.iron, 0.55, 5.72, 0, 1.3, 0.1, 0.1, 1);
    if (opts.lit !== false) {
      this.box(g, m.lampGlow, 1.1, 5.56, 0, 0.46, 0.22, 0.3, 1);
    } else {
      this.box(g, m.trim, 1.1, 5.56, 0, 0.46, 0.22, 0.3, 1);
    }
    if (opts.real) {
      this.light(g, 1.1, 5.2, 0, opts.color ?? 0xffd6a0, opts.intensity ?? 8, 22, 1.5);
    }
    if (opts.collide !== false) this.colLocal(g, 0, 0, 0.4, 0.4, 0.06, 5.6);
  }

  private addCar(x: number, z: number, rot: number, mat: THREE.Material, collide = true): void {
    const m = this.mats;
    const g = this.grp(x, z, rot);
    this.box(g, mat, 0, 0.68, 0, 1.86, 0.56, 4.45, 1.6);
    this.box(g, mat, 0, 1.2, -0.18, 1.7, 0.54, 2.15, 1.6);
    this.box(g, m.windowDark, 0, 1.22, 0.91, 1.46, 0.38, 0.06, 1);
    this.box(g, m.windowDark, 0, 1.22, -1.28, 1.46, 0.38, 0.06, 1);
    this.box(g, m.windowDark, 0.86, 1.22, -0.18, 0.06, 0.34, 1.72, 1);
    this.box(g, m.windowDark, -0.86, 1.22, -0.18, 0.06, 0.34, 1.72, 1);
    this.box(g, m.chrome, 0, 0.48, 2.24, 1.9, 0.14, 0.14, 1);
    this.box(g, m.chrome, 0, 0.48, -2.24, 1.9, 0.14, 0.14, 1);
    // Dead parked cars — dark unlit glass lenses, never glowing headlights/taillights!
    this.box(g, m.windowDark, 0.62, 0.72, 2.25, 0.32, 0.2, 0.06, 1);
    this.box(g, m.windowDark, -0.62, 0.72, 2.25, 0.32, 0.2, 0.06, 1);
    this.box(g, m.awningRed, 0.62, 0.74, -2.25, 0.3, 0.16, 0.05, 1);
    this.box(g, m.awningRed, -0.62, 0.74, -2.25, 0.3, 0.16, 0.05, 1);
    for (const sx of [-0.92, 0.92]) {
      for (const sz of [-1.42, 1.42]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10), m.rubber);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(sx, 0.34, sz);
        g.add(wheel);
      }
    }
    if (collide) this.colLocal(g, 0, 0, 2.0, 4.6, 0.0, 1.5);
  }

  private addHydrant(x: number, z: number): void {
    const m = this.mats;
    this.wbox(m.awningRed, x, 0.34, z, 0.3, 0.56, 0.3, 1);
    this.wbox(m.awningRed, x, 0.68, z, 0.2, 0.16, 0.2, 1);
    this.wbox(m.awningRed, x, 0.44, z, 0.52, 0.14, 0.16, 1);
    this.wbox(m.trim, x, 0.1, z, 0.42, 0.08, 0.42, 1);
    this.col(x, z, 0.38, 0.38, 0.06, 0.78);
  }

  private addMailbox(x: number, z: number, rot = 0): void {
    const m = this.mats;
    const g = this.grp(x, z, rot);
    this.box(g, m.wood, 0, 0.55, 0, 0.12, 1.1, 0.12, 1);
    this.box(g, m.carTeal, 0, 1.2, 0, 0.34, 0.28, 0.56, 1);
    this.box(g, m.awningRed, 0.2, 1.32, 0.05, 0.04, 0.2, 0.14, 1);
  }

  private addTrashCan(x: number, z: number): void {
    const m = this.mats;
    const g = this.grp(x, z, 0);
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.9, 8), m.trim);
    can.position.set(0, 0.5, 0);
    g.add(can);
    this.box(g, m.iron, 0, 0.98, 0, 0.74, 0.08, 0.74, 1);
    this.col(x, z, 0.62, 0.62, 0.06, 1.0);
  }

  /** Adds a flat sign board in world space facing local +Z (rotate with rot, Math.PI/2 faces +X). */
  private addSignBoard(key: string, text: string, x: number, y: number, z: number, rot: number, w: number, h: number, opts: Parameters<VioletOuterCity['makeSignMat']>[1] = {}): void {
    this.signPlate(this.root, key, text, opts, x, y, z, w, h, 0.1, rot);
  }

  /**
   * Sign panel built from a raw BoxGeometry: its UVs run 0..1 on every face, so the painted canvas maps
   * exactly once across the board (unlike slab(), which tiles textures every `tile` metres).
   */
  private signPlate(
    parent: THREE.Object3D,
    key: string,
    text: string,
    opts: Parameters<VioletOuterCity['makeSignMat']>[1],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    depth = 0.08,
    rotY = 0
  ): THREE.Mesh {
    // Only apply the painted canvas to the front (+Z, material index 4) so back/sides never show mirrored text!
    const sideMat = this.mats.trim;
    const faceMat = this.sign(key, text, opts);
    const s = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), [sideMat, sideMat, sideMat, sideMat, faceMat, sideMat]);
    s.position.set(x, y, z);
    s.rotation.y = rotY;
    s.receiveShadow = true;
    parent.add(s);
    return s;
  }

  private addCornerCandLocal(g: THREE.Group, lx: number, lz: number, lnx: number, lnz: number, h: number): void {
    const c = Math.cos(g.rotation.y);
    const s = Math.sin(g.rotation.y);
    const [x, z] = this.l2w(g, lx, lz);
    this.cornerCands.push({ x, z, nx: lnx * c + lnz * s, nz: -lnx * s + lnz * c, h });
  }

  /** Window on one face of a building group. (px,py,pz) lies on the wall surface — strictly layered to avoid Z-fighting! */
  private addWin(g: THREE.Group, px: number, py: number, pz: number, face: 'x+' | 'x-' | 'z+' | 'z-', pane: THREE.Material, ww = 0.95, wh = 1.42): void {
    const m = this.mats;
    if (face === 'z+' || face === 'z-') {
      const s = face === 'z+' ? 1 : -1;
      // Outer casing frame sits cleanly on the exterior face (pz + 0.00..0.06)
      this.box(g, m.trim, px, py, pz + s * 0.03, ww + 0.24, wh + 0.24, 0.06, 1);
      // Glass pane sits strictly outside frame front (pz + 0.065..0.085)
      this.box(g, pane, px, py, pz + s * 0.075, ww, wh, 0.02, 1);
      // Sill protrudes beneath the casing
      this.box(g, m.trim, px, py - wh / 2 - 0.14, pz + s * 0.07, ww + 0.38, 0.09, 0.18, 1);
      // Vertical & horizontal mullions staggered cleanly in front of the pane (zero coplanar intersection!)
      this.box(g, m.trim, px, py, pz + s * 0.098, 0.06, wh, 0.02, 1);
      this.box(g, m.trim, px, py, pz + s * 0.114, ww, 0.06, 0.016, 1);
    } else {
      const s = face === 'x+' ? 1 : -1;
      this.box(g, m.trim, px + s * 0.03, py, pz, 0.06, wh + 0.24, ww + 0.24, 1);
      this.box(g, pane, px + s * 0.075, py, pz, 0.02, wh, ww, 1);
      this.box(g, m.trim, px + s * 0.07, py - wh / 2 - 0.14, pz, 0.18, 0.09, ww + 0.38, 1);
      this.box(g, m.trim, px + s * 0.098, py, pz, 0.02, wh, 0.06, 1);
      this.box(g, m.trim, px + s * 0.114, py, pz, 0.016, 0.06, ww, 1);
    }
  }

  /** Lightweight tower window: one pane + a sill, for tall buildings. */
  private addPane(g: THREE.Group, px: number, py: number, pz: number, face: 'x+' | 'x-' | 'z+' | 'z-', pane: THREE.Material, ww = 1.12, wh = 1.72, sill = true): void {
    const m = this.mats;
    if (face === 'z+' || face === 'z-') {
      const s = face === 'z+' ? 1 : -1;
      this.box(g, pane, px, py, pz + s * 0.04, ww, wh, 0.05, 1);
      if (sill) this.box(g, m.trim, px, py - wh / 2 - 0.1, pz + s * 0.09, ww + 0.24, 0.1, 0.14, 1);
    } else {
      const s = face === 'x+' ? 1 : -1;
      this.box(g, pane, px + s * 0.04, py, pz, 0.05, wh, ww, 1);
      if (sill) this.box(g, m.trim, px + s * 0.09, py - wh / 2 - 0.1, pz, 0.14, 0.1, ww + 0.24, 1);
    }
  }

  // =========================================================================
  // DOWNTOWN TOWER BUILDER (art-deco setbacks, slab blocks, brick warehouses)
  // =========================================================================

  private makeTower(
    x: number,
    z: number,
    rot: number,
    w: number,
    d: number,
    h: number,
    opts: {
      wall?: THREE.Material;
      trimMat?: THREE.Material;
      style?: 'deco' | 'slab' | 'brick';
      seed?: number;
      litChance?: number;
      register?: boolean;
      fins?: boolean;
      crown?: boolean;
    } = {}
  ): THREE.Group {
    const m = this.mats;
    const g = this.grp(x, z, rot);
    const hw = w / 2, hd = d / 2;
    const wall = opts.wall ?? m.limestone;
    const trimMat = opts.trimMat ?? m.stoneDark;
    const style = opts.style ?? 'deco';
    const litChance = Math.min(opts.litChance ?? 0.13, 0.14);
    const r = this.rnd(opts.seed ?? Math.round(Math.abs(x) * 73.3 + Math.abs(z) * 191.1 + h * 13.7 + w * 5.1 + 17));

    // Plinth + podium (two-storey base with glazed lobby band)
    this.box(g, trimMat, 0, 0.45, 0, w + 0.5, 0.9, d + 0.5, 2.2);
    const podTop = 4.8;
    this.box(g, trimMat, 0, (0.9 + podTop) / 2, 0, w + 0.34, podTop - 0.9, d + 0.34, 2.6);
    const zf0 = hd + 0.19;
    const cols = THREE.MathUtils.clamp(Math.round(w / 5.2), 3, 8);
    const span = w - 0.9;
    const bay = span / cols;
    const mid = Math.floor(cols / 2);
    for (let i = 0; i < cols; i++) {
      const px = -span / 2 + bay * (i + 0.5);
      const pane = (i === mid && r() < 0.35) ? m.windowAmber : r() < 0.10 ? m.windowAmber : r() < 0.08 ? m.windowLit : m.windowDark;
      this.box(g, pane, px, 2.62, zf0 + 0.02, bay - 0.34, 2.72, 0.05, 1);
    }
    for (let i = 0; i <= cols; i++) this.box(g, trimMat, -span / 2 + bay * i, 2.62, zf0 + 0.03, 0.16, 2.86, 0.12, 1);
    this.box(g, trimMat, 0, 4.14, zf0 + 0.03, span + 0.22, 0.22, 0.14, 1);
    this.box(g, trimMat, 0, 1.08, zf0 + 0.03, span + 0.22, 0.24, 0.14, 1);
    this.box(g, trimMat, 0, podTop - 0.14, 0, w + 0.58, 0.36, d + 0.58, 2);
    // Podium side bays (tall dark display panes)
    for (const sx of [-1, 1] as const) {
      const nSide = Math.max(1, Math.round(d / 7.5));
      for (let i = 0; i < nSide; i++) {
        const pz = -d / 2 + ((i + 0.5) * d) / nSide;
        this.box(g, r() < 0.10 ? m.windowAmber : m.windowDark, sx * (hw + 0.2), 2.62, pz, 0.05, 2.6, Math.min(4.2, d / nSide - 1.4), 1);
        this.box(g, trimMat, sx * (hw + 0.22), 2.62, pz, 0.12, 2.86, 0.16, 1);
      }
      this.box(g, trimMat, sx * (hw + 0.22), 4.14, 0, 0.14, 0.22, d - 0.6, 1);
      this.box(g, trimMat, sx * (hw + 0.22), 1.08, 0, 0.14, 0.24, d - 0.6, 1);
    }

    // Shaft segments (with setbacks for deco / slab styles)
    const y0 = podTop;
    const spanH = h - y0;
    const segs: Array<{ sw: number; sd: number; yTop: number; hh: number; yc: number }> = [];
    if (style === 'deco' && spanH > 22) {
      const yA = y0 + spanH * 0.64, yB = y0 + spanH * 0.88;
      const s1 = { sw: w, sd: d, yTop: yA, hh: yA - y0, yc: (y0 + yA) / 2 };
      const s2 = { sw: w * 0.78, sd: d * 0.78, yTop: yB, hh: yB - yA, yc: (yA + yB) / 2 };
      const s3 = { sw: Math.max(6.2, w * 0.5), sd: Math.max(6.2, d * 0.5), yTop: h, hh: h - yB, yc: (yB + h) / 2 };
      this.box(g, wall, 0, s1.yc, 0, s1.sw, s1.hh, s1.sd, 2.8);
      this.box(g, trimMat, 0, yA + 0.14, 0, s1.sw + 0.36, 0.4, s1.sd + 0.36, 2);
      this.box(g, wall, 0, s2.yc, 0, s2.sw, s2.hh, s2.sd, 2.8);
      this.box(g, trimMat, 0, yB + 0.14, 0, s2.sw + 0.36, 0.42, s2.sd + 0.36, 2);
      this.box(g, wall, 0, s3.yc, 0, s3.sw, s3.hh, s3.sd, 2.8);
      this.box(g, trimMat, 0, h + 0.16, 0, s3.sw + 0.44, 0.5, s3.sd + 0.44, 2);
      segs.push(s1, s2, s3);
    } else if (style === 'slab' && spanH > 18) {
      const yA = y0 + spanH * 0.72;
      const s1 = { sw: w, sd: d, yTop: yA, hh: yA - y0, yc: (y0 + yA) / 2 };
      const s2 = { sw: w * 0.82, sd: d * 0.82, yTop: h, hh: h - yA, yc: (yA + h) / 2 };
      this.box(g, wall, 0, s1.yc, 0, s1.sw, s1.hh, s1.sd, 2.8);
      this.box(g, trimMat, 0, yA + 0.12, 0, s1.sw + 0.34, 0.36, s1.sd + 0.34, 2);
      this.box(g, wall, 0, s2.yc, 0, s2.sw, s2.hh, s2.sd, 2.8);
      this.box(g, trimMat, 0, h + 0.16, 0, s2.sw + 0.42, 0.5, s2.sd + 0.42, 2);
      segs.push(s1, s2);
    } else {
      this.box(g, wall, 0, y0 + spanH / 2, 0, w, spanH, d, 2.8);
      this.box(g, trimMat, 0, h + 0.16, 0, w + 0.42, 0.5, d + 0.42, 2);
      segs.push({ sw: w, sd: d, yTop: h, hh: spanH, yc: y0 + spanH / 2 });
    }

    // Window grids on all four faces of every segment
    for (let si = 0; si < segs.length; si++) {
      const s = segs[si];
      const usable = s.hh - 1.5;
      const rows = Math.max(1, Math.floor(usable / 3.1));
      const pitch = usable / rows;
      const wh = Math.min(1.84, pitch * 0.56);
      const nX = Math.max(2, Math.floor((s.sw - 1.3) / 2.55));
      const nZ = Math.max(2, Math.floor((s.sd - 1.3) / 2.9));
      for (let k = 0; k < rows; k++) {
        const wy = s.yc - s.hh / 2 + 0.75 + pitch * (k + 0.5);
        for (let i = 0; i < nX; i++) {
          const px = -s.sw / 2 + ((i + 0.5) * s.sw) / nX;
          this.addPane(g, px, wy, s.sd / 2, 'z+', this.pickPane(r, litChance), 1.12, wh, k % 2 === 0);
          this.addPane(g, px, wy, -s.sd / 2, 'z-', this.pickPane(r, litChance), 1.12, wh, k % 2 === 0);
        }
        for (let j = 0; j < nZ; j++) {
          const pz = -s.sd / 2 + ((j + 0.5) * s.sd) / nZ;
          this.addPane(g, s.sw / 2, wy, pz, 'x+', this.pickPane(r, litChance), 1.12, wh, k % 2 === 0);
          this.addPane(g, -s.sw / 2, wy, pz, 'x-', this.pickPane(r, litChance), 1.12, wh, k % 2 === 0);
        }
      }
    }

    // Art-deco vertical fins on the first shaft (front & sides)
    if (style === 'deco' && opts.fins !== false) {
      const s1 = segs[0];
      const nf = Math.max(3, Math.floor((s1.sw - 1.0) / 2.7));
      for (let i = 0; i <= nf; i++) {
        const fx = -s1.sw / 2 + (i * s1.sw) / nf;
        this.box(g, trimMat, fx, (y0 + s1.yTop) / 2, s1.sd / 2 + 0.17, 0.32, s1.yTop - y0 - 0.1, 0.36, 2);
      }
      for (const sx of [-1, 1]) this.box(g, trimMat, sx * (s1.sw / 2 + 0.17), (y0 + s1.yTop) / 2, 0, 0.36, s1.yTop - y0 - 0.1, 0.5, 2);
    }

    // Crown / roof clutter
    const top = segs[segs.length - 1];
    const ty = top.yTop;
    if (opts.crown !== false) {
      if (style === 'deco') {
        const cw = Math.max(2.4, top.sw * 0.42), cd = Math.max(2.4, top.sd * 0.42);
        this.box(g, trimMat, 0, ty + 0.66, 0, cw + 0.3, 0.48, cd + 0.3, 1.6);
        this.box(g, wall, 0, ty + 1.68, 0, cw, 1.7, cd, 2);
        this.box(g, trimMat, 0, ty + 2.68, 0, cw * 0.64, 0.44, cd * 0.64, 1.6);
        this.box(g, wall, 0, ty + 3.6, 0, cw * 0.42, 1.5, cd * 0.42, 2);
        const sp = new THREE.Mesh(new THREE.ConeGeometry(Math.min(cw, cd) * 0.26, 5.2, 6), trimMat);
        sp.position.set(0, ty + 6.95, 0);
        g.add(sp);
        this.box(g, m.iron, 0, ty + 11.0, 0, 0.09, 3.0, 0.09, 1);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.17, 6, 5), m.neonRed);
        tip.position.set(0, ty + 12.5, 0);
        g.add(tip);
      } else {
        const cw = top.sw * 0.38, cd = top.sd * 0.4;
        this.box(g, wall, 0, ty + 1.55, 0, cw, 2.3, cd, 2);
        this.box(g, trimMat, 0, ty + 2.85, 0, cw + 0.3, 0.28, cd + 0.3, 1.8);
        const tx = top.sw * 0.3, tz = -top.sd * 0.18;
        for (const [lx, lz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) this.box(g, m.iron, tx + lx, ty + 0.9, tz + lz, 0.11, 1.8, 0.11, 1);
        this.cyl(g, m.wood, tx, ty + 2.4, tz, 1.05, 1.05, 1.9, 10);
        const cap = new THREE.Mesh(this.roofGeo(), m.roof);
        cap.scale.set(2.4, 0.7, 2.4);
        cap.position.set(tx, ty + 3.35, tz);
        g.add(cap);
        this.box(g, m.iron, -top.sw * 0.24, ty + 2.6, top.sd * 0.1, 0.07, 4.4, 0.07, 1);
        for (const cy of [ty + 2.6, ty + 3.4, ty + 4.1]) this.box(g, m.iron, -top.sw * 0.24, cy, top.sd * 0.1, 0.9, 0.05, 0.05, 1);
      }
    }

    this.colLocal(g, 0, 0, w + 0.5, d + 0.5, 0.06, h + 0.5);
    if (opts.register !== false) this.registerCorners(g, w, d, h + 1);
    return g;
  }

  // =========================================================================
  // RESIDENTIAL BUILDINGS
  // =========================================================================

  private buildHouse(
    x: number,
    z: number,
    rot: number,
    w: number,
    d: number,
    opts: {
      floors?: number;
      wall?: THREE.Material;
      roof?: THREE.Material;
      porch?: boolean;
      lit?: boolean;
      seed?: number;
      chimney?: boolean;
      flat?: boolean;
      balcony?: boolean;
      register?: boolean;
    } = {}
  ): THREE.Group {
    const m = this.mats;
    const seed = opts.seed ?? Math.round(Math.abs(x * 131.7 + z * 977.3) + w * 53.1);
    const r = this.rnd(seed);
    const floors = opts.floors ?? 1;
    const floorH = 2.95;
    const base = 0.34;
    const h = floors * floorH;
    const wall = opts.wall ?? m.stuccoTan;
    const roofMat = opts.roof ?? m.roof;
    const g = this.grp(x, z, rot);

    // Foundation + body + belt courses
    this.box(g, m.concrete, 0, 0.2, 0, w + 0.22, 0.4, d + 0.22, 2);
    this.box(g, wall, 0, base + h / 2, 0, w, h, d, 2.4);
    this.box(g, m.trim, 0, base + 0.16, 0, w + 0.12, 0.22, d + 0.12, 1.5);
    for (let f = 1; f < floors; f++) {
      this.box(g, m.trim, 0, base + f * floorH, 0, w + 0.12, 0.13, d + 0.12, 1.5);
    }
    this.box(g, m.intWhite, 0, 0.43, 0, w + 0.28, 0.06, d + 0.28, 1.6);

    // Roof
    const roofH = Math.max(1.7, Math.min(w, d) * 0.42);
    if (opts.flat) {
      this.box(g, m.trim, 0, base + h + 0.2, 0, w + 0.34, 0.42, d + 0.34, 1.6);
      this.box(g, roofMat, 0, base + h + 0.55, 0, w - 0.24, 0.5, d - 0.24, 2);
      this.box(g, wall, -w * 0.18, base + h + 1.25, -d * 0.14, 2.0, 1.2, 1.7, 2);
      if (r() < 0.4) this.box(g, m.wood, w * 0.2, base + h + 1.1, d * 0.12, 1.2, 1.6, 1.2, 1);
    } else {
      this.box(g, roofMat, 0, base + h + 0.05, 0, w + 0.95, 0.17, d + 0.95, 2);
      const roof = new THREE.Mesh(this.roofGeo(), roofMat);
      roof.scale.set(w + 0.86, roofH, d + 0.86);
      roof.position.set(0, base + h + 0.1, 0);
      g.add(roof);
      if (opts.chimney !== false) {
        this.box(g, m.brickDark, w * 0.24, base + h + roofH * 0.55 + 0.5, -d * 0.1, 0.62, roofH + 1.0, 0.62, 1.2);
        this.box(g, m.concrete, w * 0.24, base + h + roofH * 0.55 + 1.03, -d * 0.1, 0.76, 0.12, 0.76, 1);
      }
    }

    const litHouse = opts.lit ?? r() < 0.14;
    const pickPane = (): THREE.Material => {
      const roll = r();
      if (roll < 0.87) return m.windowDark;
      if (roll < 0.94) return m.windowAmber;
      return m.windowLit;
    };

    // --- Front (+Z) ---
    const zf = d / 2;
    const porch = opts.porch ?? true;
    const wide = w >= 10.2;
    const upperXs = wide ? [-0.31 * w, -0.15 * w, 0.15 * w, 0.31 * w] : w >= 9.2 ? [-0.3 * w, 0, 0.3 * w] : [-0.3 * w, 0.3 * w];
    const groundXs = wide ? [-0.31 * w, -0.15 * w, 0.15 * w, 0.31 * w] : [-0.31 * w, 0.31 * w];
    for (let f = 0; f < floors; f++) {
      const y = base + f * floorH + (f === 0 ? 1.72 : 1.62);
      for (const fx of f === 0 ? groundXs : upperXs) {
        this.addWin(g, fx, y, zf, 'z+', pickPane(), f === 0 ? 1.02 : 0.95, f === 0 ? 1.5 : 1.3);
      }
    }
    // Door
    const dy = base + 1.2;
    this.box(g, m.trim, 0, dy, zf, 1.3, 2.42, 0.14, 1);
    this.box(g, m.woodDoor, 0, dy, zf + 0.05, 1.0, 2.16, 0.08, 1.2);
    this.box(g, m.brass, 0.33, base + 1.12, zf + 0.11, 0.09, 0.09, 0.08, 1);
    if (litHouse) {
      this.box(g, r() > 0.5 ? m.windowAmber : m.windowLit, 0, base + 2.5, zf + 0.06, 0.86, 0.24, 0.05, 1);
    }
    // Stoop steps
    this.box(g, m.concrete, 0, 0.16, zf + 0.78, 1.9, 0.2, 0.5, 1.6);
    this.box(g, m.concrete, 0, 0.3, zf + 0.48, 1.9, 0.24, 0.48, 1.6);

    if (porch) {
      const pz0 = zf + 0.12;
      const pl = 1.42;
      this.box(g, m.wood, 0, 0.36, pz0 + pl / 2, w * 0.62, 0.14, pl, 1.4);
      this.box(g, m.concrete, 0, 0.12, pz0 + pl / 2, w * 0.62, 0.24, pl, 2);
      for (const sx of [-1, 1]) {
        this.box(g, m.trim, sx * w * 0.29, 1.72, pz0 + pl - 0.1, 0.16, 2.66, 0.16, 1);
        this.box(g, m.trim, sx * w * 0.29, 1.36, pz0 + 0.08, 0.13, 1.95, 0.13, 1);
      }
      this.box(g, m.trim, 0, 1.0, pz0 + pl - 0.1, w * 0.58, 0.08, 0.08, 1);
      const proof = slab(roofMat, 0, base + floorH + 0.2, pz0 + (pl + 0.35) / 2, w * 0.68, 0.15, pl + 0.5, 2);
      proof.rotation.x = 0.16;
      g.add(proof);
      this.box(g, m.trim, 0, base + floorH + 0.12, pz0 + pl + 0.08, w * 0.68, 0.2, 0.12, 1);
      this.box(g, m.concrete, 0, 0.2, pz0 + pl + 0.25, 1.9, 0.16, 0.42, 1.6);
      this.box(g, m.brass, 0.95, base + 1.86, zf + 0.06, 0.26, 0.18, 0.05, 1);
    } else {
      this.box(g, m.trim, 0, base + 2.62, zf + 0.4, 2.15, 0.14, 0.85, 1);
      for (const sx of [-1, 1]) this.box(g, m.trim, sx * 0.92, base + 1.45, zf + 0.72, 0.13, 2.3, 0.13, 1);
    }

    // --- Rear (-Z) ---
    for (let f = 0; f < floors; f++) {
      const y = base + f * floorH + 1.66;
      this.addWin(g, -w * 0.25, y, -zf, 'z-', pickPane(), 0.9, 1.3);
      this.addWin(g, w * 0.25, y, -zf, 'z-', pickPane(), 0.9, 1.3);
    }
    this.box(g, m.trim, 0, base + 1.1, -zf, 1.08, 2.2, 0.12, 1);
    this.box(g, m.woodDoor, 0, base + 1.08, -zf - 0.045, 0.82, 1.98, 0.07, 1.2);
    this.box(g, m.concrete, 0, 0.16, -zf - 0.32, 1.4, 0.2, 0.46, 1.6);

    // --- Sides ---
    for (let f = 0; f < floors; f++) {
      const y = base + f * floorH + 1.66;
      for (const sx of [-1, 1]) {
        const face = sx > 0 ? 'x+' : 'x-';
        this.addWin(g, sx * (w / 2), y, -d * 0.2, face, pickPane(), 0.85, 1.3);
        if (d >= 7.2) this.addWin(g, sx * (w / 2), y, d * 0.2, face, pickPane(), 0.85, 1.3);
      }
    }

    // Iron balcony on some rowhouses
    if (opts.balcony) {
      this.box(g, m.iron, 0, base + floorH + 0.5, zf + 0.42, 2.4, 0.08, 0.84, 1);
      this.box(g, m.iron, 0, base + floorH + 1.38, zf + 0.83, 2.4, 0.07, 0.07, 1);
      for (const sx of [-1.15, -0.4, 0.4, 1.15]) {
        this.box(g, m.iron, sx, base + floorH + 0.95, zf + 0.83, 0.06, 0.9, 0.06, 1);
      }
      this.box(g, m.iron, 1.0, base + floorH - 1.0, zf + 0.42, 0.07, 2.9, 0.07, 1);
    }

    // Colliders
    this.colLocal(g, 0, 0, w, d, 0.06, base + h + (opts.flat ? 0.8 : roofH * 0.5));
    if (porch) {
      this.colLocal(g, -w * 0.29, zf + 1.3, 0.22, 0.22, 0.06, 2.9);
      this.colLocal(g, w * 0.29, zf + 1.3, 0.22, 0.22, 0.06, 2.9);
    }
    if (opts.register !== false) this.registerCorners(g, w, d, base + h + 1.2);
    return g;
  }

  /** Lays a row of houses/rowhouses along X, skipping reserved X ranges. */
  private fillHouseRow(
    x0: number,
    x1: number,
    zCenter: number,
    rot: number,
    depth: number,
    cfg: {
      floors?: number;
      walls?: THREE.Material[];
      roofs?: THREE.Material[];
      porch?: boolean;
      flat?: boolean;
      balcony?: boolean;
      gap?: number;
      pitch?: number;
      skip?: Array<[number, number]>;
      seed?: number;
      lotHedge?: boolean;
    } = {}
  ): THREE.Group[] {
    const r = this.rnd(cfg.seed ?? Math.round(x0 * 31 + x1 * 17 + zCenter * 7 + rot * 13 + 1000));
    const walls = cfg.walls ?? [this.mats.stuccoTan, this.mats.slateBlue, this.mats.limestone, this.mats.brickRed];
    const roofs = cfg.roofs ?? [this.mats.roof, this.mats.roofMoss];
    const gap = cfg.gap ?? 1.15;
    const segs: Array<[number, number]> = [];
    let cur = x0;
    for (const [a, b] of [...(cfg.skip ?? [])].sort((p, q) => p[0] - q[0])) {
      if (a > cur) segs.push([cur, Math.min(a, x1)]);
      cur = Math.max(cur, b);
    }
    if (cur < x1) segs.push([cur, x1]);
    const out: THREE.Group[] = [];
    for (const [sa, sb] of segs) {
      const len = sb - sa;
      if (len < 4.4) continue;
      const pitch = cfg.pitch ?? (cfg.flat ? 6.8 : 9.6);
      const n = Math.max(1, Math.round((len + gap) / (pitch + gap)));
      const hw = (len - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const hx = sa + i * (hw + gap) + hw / 2;
        const flats = cfg.floors ?? (r() < 0.45 ? 2 : 1);
        out.push(
          this.buildHouse(hx, zCenter, rot, hw, depth, {
            floors: flats,
            wall: walls[(r() * walls.length) | 0],
            roof: roofs[(r() * roofs.length) | 0],
            porch: cfg.porch ?? true,
            flat: cfg.flat,
            balcony: !!cfg.balcony && r() < 0.5,
            lit: r() < 0.42,
            seed: (r() * 0x7fffffff) | 0,
          })
        );
        if (cfg.lotHedge !== false && !cfg.flat && i < n - 1) {
          const bx = sa + (i + 1) * (hw + gap) - gap / 2;
          const front = Math.abs(rot) < 0.1 ? 1 : -1;
          const zf = zCenter + front * (depth / 2);
          const zt = zf + front * 1.45;
          const roll = r();
          if (roll < 0.62) {
            this.addHedge(bx - 0.2, bx + 0.2, Math.min(zf, zt), Math.max(zf, zt), 0.92, { collide: true, y: 0.06 });
          } else if (roll < 0.86) {
            this.addTree(bx, zf + front * 0.92, 0.78 + r() * 0.32, r() < 0.35 ? this.mats.leafRust : undefined, true);
          }
        }
      }
    }
    return out;
  }

  private cyl(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, rt: number, rb: number, h: number, seg = 8): THREE.Mesh {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    c.position.set(x, y, z);
    parent.add(c);
    return c;
  }

  // -------------------------------------------------------------------------
  // The enterable family home (B0/E0: world X 14.8..24.4, Z 255.3..265.7)
  // Exterior faces Vesper Avenue to the west; inside: pale living room, kitchen,
  // and a staircase that simply runs up into the ceiling.
  // -------------------------------------------------------------------------
  private buildFamilyHome(): void {
    const m = this.mats;
    const g = this.grp(19.6, 260.5, -Math.PI / 2);
    const w = 10.4, d = 9.6, hw = w / 2, hd = d / 2, t = 0.5;
    const wallMat = m.slateBlue;
    const wallH = 6.28, wallY = 3.2; // shell from y 0.06 to 6.34
    const top = 6.34;

    // Base slab (top 0.085) + interior floor (top 0.10)
    this.box(g, m.concrete, 0, -0.015, 0, w + 0.3, 0.2, d + 0.3, 2);
    this.box(g, m.intFloor, 0, 0.085, 0, w - 2 * t, 0.03, d - 2 * t, 1.8);

    // Hollow exterior shell
    this.box(g, wallMat, -(hw - t / 2), wallY, 0, t, wallH, d, 2.4);
    this.box(g, wallMat, hw - t / 2, wallY, 0, t, wallH, d, 2.4);
    this.box(g, wallMat, 0, wallY, -(hd - t / 2), w - 2 * t, wallH, t, 2.4);
    this.box(g, wallMat, -2.725, wallY, hd - t / 2, 3.95, wallH, t, 2.4);
    this.box(g, wallMat, 2.725, wallY, hd - t / 2, 3.95, wallH, t, 2.4);
    this.box(g, wallMat, 0, 4.345, hd - t / 2, 1.5, 3.99, t, 2.4);
    // Exterior-only trim bands & water table (NEVER solid boxes cutting through the open doorway & living room!)
    for (const sx of [-1, 1]) {
      this.box(g, m.trim, sx * (hw + 0.035), 0.44, 0, 0.07, 0.20, d + 0.14, 1.5);
      this.box(g, m.intWhite, sx * (hw + 0.055), 0.48, 0, 0.07, 0.06, d + 0.22, 1.6);
      this.box(g, m.trim, sx * (hw + 0.035), 3.29, 0, 0.07, 0.14, d + 0.14, 1.5);
    }
    this.box(g, m.trim, 0, 0.44, -(hd + 0.035), w + 0.14, 0.20, 0.07, 1.5);
    this.box(g, m.intWhite, 0, 0.48, -(hd + 0.055), w + 0.22, 0.06, 0.07, 1.6);
    this.box(g, m.trim, 0, 3.29, -(hd + 0.035), w + 0.14, 0.14, 0.07, 1.5);
    // Front wall trim stops cleanly at the open doorway jambs (|x| > 0.92)
    for (const sx of [-1, 1]) {
      this.box(g, m.trim, sx * 3.08, 0.44, hd + 0.035, 4.32, 0.20, 0.07, 1.5);
      this.box(g, m.intWhite, sx * 3.08, 0.48, hd + 0.055, 4.38, 0.06, 0.07, 1.6);
    }
    this.box(g, m.trim, 0, 3.29, hd + 0.035, w + 0.14, 0.14, 0.07, 1.5);

    // Hip roof + chimney
    this.box(g, m.roofMoss, 0, top + 0.08, 0, w + 0.95, 0.17, d + 0.95, 2);
    const roof = new THREE.Mesh(this.roofGeo(), m.roofMoss);
    roof.scale.set(w + 0.86, 3.6, d + 0.86);
    roof.position.set(0, top + 0.14, 0);
    g.add(roof);
    this.box(g, m.brickDark, 2.6, top + 2.35, -1.4, 0.64, 4.5, 0.64, 1.2);
    this.box(g, m.concrete, 2.6, top + 4.62, -1.4, 0.78, 0.12, 0.78, 1);

    // Exterior windows
    for (const fx of [-3.6, -1.85, 1.85, 3.6]) this.addWin(g, fx, 1.72, hd, 'z+', fx < 0 ? m.windowDark : m.windowAmber, 1.02, 1.5);
    for (const fx of [-3.6, -1.85, 0, 1.85, 3.6]) this.addWin(g, fx, 4.92, hd, 'z+', fx === 0 ? m.windowLit : m.windowDark, 0.95, 1.3);
    for (const sx of [-1, 1]) {
      for (const pz of [-2.2, 2.2]) {
        this.addWin(g, sx * hw, 1.72, pz, sx > 0 ? 'x+' : 'x-', pz < 0 ? m.windowDark : m.windowAmber, 0.95, 1.4);
        this.addWin(g, sx * hw, 4.92, pz, sx > 0 ? 'x+' : 'x-', m.windowDark, 0.9, 1.3);
      }
    }
    for (const bx of [-2.2, 0, 2.2]) this.addWin(g, bx, 1.72, -hd, 'z-', m.windowDark, 1.0, 1.4);
    for (const bx of [-2.2, 2.2]) this.addWin(g, bx, 4.92, -hd, 'z-', m.windowDark, 0.9, 1.3);

    // Porch (top at 0.10) with posts and pitched roof
    this.box(g, m.concrete, 0, -0.02, hd + 0.74, 4.9, 0.16, 1.5, 2);
    this.box(g, m.wood, 0, 0.07, hd + 0.74, 4.86, 0.06, 1.46, 1.4);
    for (const sx of [-2.28, 2.28]) {
      this.box(g, m.trim, sx, 1.55, hd + 1.34, 0.17, 2.9, 0.17, 1);
      this.box(g, m.trim, sx, 0.98, hd + 0.86, 0.09, 0.1, 1.0, 1);
      this.box(g, m.trim, sx, 0.5, hd + 0.86, 0.07, 0.07, 1.0, 1);
    }
    const proof = slab(m.roofMoss, 0, 3.16, hd + 0.74, 5.3, 0.16, 2.05, 2);
    proof.rotation.x = 0.16;
    g.add(proof);
    this.box(g, m.trim, 0, 2.94, hd + 1.7, 5.3, 0.2, 0.12, 1);
    // Open door leaf (swung inward) + frame
    this.box(g, m.trim, -0.83, 1.24, hd - t / 2, 0.16, 2.36, t + 0.08, 1);
    this.box(g, m.trim, 0.83, 1.24, hd - t / 2, 0.16, 2.36, t + 0.08, 1);
    this.box(g, m.trim, 0, 2.4, hd - t / 2, 1.82, 0.16, t + 0.08, 1);
    const leaf = slab(m.woodDoor, 0.72, 1.17, hd - 0.62, 0.07, 2.14, 0.92, 1.2);
    leaf.rotation.y = 0.95;
    g.add(leaf);
    this.box(g, m.brass, 0.86, 1.08, hd - 0.92, 0.08, 0.08, 0.08, 1);

    // --- Interior linings ---
    this.box(g, m.intWallCream, -(hw - t - 0.025), 1.44, 0, 0.05, 2.68, d - 2 * t, 2);
    this.box(g, m.intWallCream, hw - t - 0.025, 1.44, 0, 0.05, 2.68, d - 2 * t, 2);
    this.box(g, m.intWallCream, 0, 1.44, -(hd - t - 0.025), w - 2 * t, 2.68, 0.05, 2);
    this.box(g, m.intWallCream, -2.7125, 1.44, hd - t - 0.025, 3.925, 2.68, 0.05, 2);
    this.box(g, m.intWallCream, 2.7125, 1.44, hd - t - 0.025, 3.925, 2.68, 0.05, 2);
    this.box(g, m.intWallCream, 0, 2.6, hd - t - 0.025, 1.5, 0.36, 0.05, 2);
    this.box(g, m.intWhite, 0, 2.9, 0, w - 2 * t, 0.24, d - 2 * t, 3); // ceiling, underside 2.78
    // Interior baseboards
    this.box(g, m.wood, -(hw - t - 0.06), 0.18, 0, 0.06, 0.16, d - 2 * t, 1);
    this.box(g, m.wood, hw - t - 0.06, 0.18, 0, 0.06, 0.16, d - 2 * t, 1);
    this.box(g, m.wood, 0, 0.18, -(hd - t - 0.06), w - 2 * t, 0.16, 0.06, 1);

    // Checkerboard kitchen floor (sits cleanly 1.2cm above interior wood floor at 0.10, zero overlap!)
    for (let ix = 0; ix < 10; ix++) {
      for (let iz = 0; iz < 7; iz++) {
        const tx = -4.7 + 0.34 + ix * 0.68;
        const tz = -4.3 + 0.34 + iz * 0.68;
        if (tz > 0.2) continue;
        this.box(g, (ix + iz) % 2 === 0 ? m.intTileLight : m.intTileDark, tx, 0.112, tz, 0.675, 0.014, 0.675, 1);
      }
    }

    // --- Living room (front half) ---
    this.box(g, m.intCarpet, 0.1, 0.122, 2.2, 5.2, 0.016, 3.1, 1.5); // rug
    // Sofa facing +X
    this.box(g, m.intCarpet, -3.55, 0.34, 2.2, 0.94, 0.36, 2.6, 1.5);
    this.box(g, m.intCarpet, -3.95, 0.76, 2.2, 0.24, 0.66, 2.72, 1.5);
    this.box(g, m.intCarpet, -3.55, 0.58, 0.86, 0.96, 0.46, 0.22, 1.5);
    this.box(g, m.intCarpet, -3.55, 0.58, 3.54, 0.96, 0.46, 0.22, 1.5);
    this.box(g, m.intProp, -3.42, 0.56, 1.55, 0.74, 0.14, 1.14, 1.2);
    this.box(g, m.intProp, -3.42, 0.56, 2.86, 0.74, 0.14, 1.14, 1.2);
    this.colLocal(g, -3.6, 2.2, 1.06, 2.8, 0.06, 0.95);
    // Coffee table
    this.box(g, m.wood, 0.15, 0.5, 2.2, 0.95, 0.07, 1.7, 1.3);
    for (const [lx, lz] of [[-0.24, 1.46], [0.54, 1.46], [-0.24, 2.94], [0.54, 2.94]]) this.box(g, m.wood, lx, 0.28, lz, 0.08, 0.42, 0.08, 1);
    this.colLocal(g, 0.15, 2.2, 1.0, 1.75, 0.06, 0.56);
    // A single blank mug on the table
    this.cyl(g, m.intWhite, 0.3, 0.61, 1.85, 0.075, 0.065, 0.15, 8);
    // TV console + interactive television (smack it to jolt static channels back to life!)
    this.box(g, m.wood, 4.28, 0.37, 2.2, 0.6, 0.54, 2.05, 1.3);
    this.box(g, m.intShadow, 4.3, 0.96, 2.2, 0.5, 0.64, 1.08, 1);
    const tvScrMat = new THREE.MeshBasicMaterial({ color: 0x10131a });
    const tvScr = this.box(g, tvScrMat, 4.02, 0.97, 2.2, 0.03, 0.46, 0.84, 1);
    tvScr.frustumCulled = false;
    this.homeTvScreen = tvScr;
    this.box(g, m.brass, 4.02, 1.13, 1.72, 0.05, 0.07, 0.07, 1);
    this.box(g, m.brass, 4.02, 0.99, 1.72, 0.05, 0.07, 0.07, 1);
    this.colLocal(g, 4.28, 2.2, 0.64, 2.1, 0.06, 1.3);
    this.addInteractable('home_tv', 'E · SMACK TV', this.local(g, 4.2, 1.0, 2.2), [0.8, 0.9, 1.2], 2.6, 'home_tv', {
      repeatable: true,
      onUse: () => {
        this.homeTvMode = (this.homeTvMode + 1) % 4;
      },
    });
    // Floor lamp
    this.box(g, m.iron, -4.2, 0.14, 4.0, 0.36, 0.06, 0.36, 1);
    this.box(g, m.iron, -4.2, 0.92, 4.0, 0.06, 1.56, 0.06, 1);
    this.cyl(g, m.intWallCream, -4.2, 1.8, 4.0, 0.15, 0.28, 0.32, 10);
    this.box(g, m.lampGlow, -4.2, 1.72, 4.0, 0.14, 0.14, 0.14, 1);
    this.light(g, -4.2, 1.72, 4.0, 0xffd9a8, 5.5, 11, 1.6);
    // Blank framed pictures
    this.box(g, m.trim, -2.6, 1.7, 4.265, 0.92, 1.04, 0.05, 1);
    this.box(g, m.intWhite, -2.6, 1.7, 4.24, 0.74, 0.86, 0.03, 1);
    this.box(g, m.trim, -4.665, 1.72, 2.2, 0.05, 0.82, 1.12, 1);
    this.box(g, m.intWhite, -4.64, 1.72, 2.2, 0.03, 0.64, 0.94, 1);

    // --- Kitchen (back half, z < 0.2) ---
    // Pendant lamp over the table
    this.box(g, m.iron, -1.2, 2.36, -1.95, 0.035, 0.85, 0.035, 1);
    this.cyl(g, m.intWallCream, -1.2, 1.83, -1.95, 0.13, 0.34, 0.32, 10);
    this.box(g, m.lampGlow, -1.2, 1.69, -1.95, 0.15, 0.13, 0.15, 1);
    this.light(g, -1.2, 1.62, -1.95, 0xffe4bd, 4.6, 10, 1.6);
    // Back-wall counter run
    this.box(g, m.intProp, -2.0, 0.51, -3.98, 2.6, 0.82, 0.62, 1.2);
    this.box(g, m.intShadow, -2.0, 0.95, -3.98, 2.68, 0.06, 0.68, 1);
    this.box(g, m.intProp, 1.125, 0.51, -3.98, 1.55, 0.82, 0.62, 1.2);
    this.box(g, m.intShadow, 1.125, 0.95, -3.98, 1.63, 0.06, 0.68, 1);
    // Cabinet doors + handles (offset cleanly forward of counter face so zero Z-fighting!)
    for (const dx of [-2.95, -2.17, -1.4, -0.93, 0.65, 1.55]) {
      this.box(g, m.intWallCream, dx, 0.51, -3.65, 0.68, 0.7, 0.03, 1);
      this.box(g, m.brass, dx + 0.24, 0.62, -3.62, 0.05, 0.05, 0.04, 1);
    }
    // Retro Chrome 2-Slice Toaster on the counter (press E to pop charred toast straight up!)
    this.box(g, m.chrome, -2.45, 1.09, -3.92, 0.34, 0.22, 0.20, 1);
    this.box(g, m.trim, -2.45, 1.205, -3.92, 0.26, 0.015, 0.10, 1);
    for (const oz of [-0.032, 0.032]) {
      const toast = this.box(g, m.woodDoor, -2.45, 1.14, -3.92 + oz, 0.20, 0.14, 0.022, 1);
      toast.frustumCulled = false;
      toast.userData.baseY = 1.14;
      this.homeToastSlices.push(toast);
    }
    this.addInteractable('home_toaster', 'E · POP TOAST', this.local(g, -2.45, 1.15, -3.92), [0.5, 0.45, 0.45], 2.4, 'home_toaster', {
      repeatable: true,
      onUse: () => {
        this.homeToastTimer = 1.6;
      },
    });
    // Stove
    this.box(g, m.intWhite, -0.2, 0.53, -3.98, 0.62, 0.86, 0.64, 1);
    this.box(g, m.intShadow, -0.2, 0.975, -3.98, 0.64, 0.03, 0.66, 1);
    for (const [bx, bz] of [[-0.35, -4.13], [-0.05, -4.13], [-0.35, -3.83], [-0.05, -3.83]]) this.box(g, m.trim, bx, 0.995, bz, 0.16, 0.02, 0.16, 1);
    this.box(g, m.windowDark, -0.2, 0.55, -3.655, 0.46, 0.36, 0.03, 1);
    this.box(g, m.chrome, -0.2, 0.8, -3.635, 0.5, 0.045, 0.05, 1);
    for (const kx of [-0.4, -0.26, -0.12, 0.02]) this.box(g, m.trim, kx, 0.9, -3.635, 0.07, 0.07, 0.04, 1);
    // Sink + faucet
    this.box(g, m.intTileDark, 1.125, 0.985, -3.98, 0.66, 0.02, 0.46, 1);
    this.box(g, m.chrome, 1.125, 1.13, -4.2, 0.05, 0.28, 0.05, 1);
    this.box(g, m.chrome, 1.125, 1.26, -4.09, 0.05, 0.05, 0.24, 1);
    // Upper cabinets
    this.box(g, m.intWallCream, -1.4, 2.15, -4.1, 3.6, 0.72, 0.36, 1.5);
    this.box(g, m.wood, -1.4, 1.78, -4.1, 3.64, 0.05, 0.4, 1);
    for (const dx of [-2.55, -1.4, -0.25]) this.box(g, m.brass, dx + 0.15, 1.92, -3.91, 0.05, 0.12, 0.04, 1);
    // Fridge
    this.box(g, m.intWhite, -4.12, 1.1, -3.8, 0.9, 2.0, 0.86, 1.4);
    this.box(g, m.intShadow, -4.12, 1.42, -3.365, 0.9, 0.025, 0.02, 1);
    this.box(g, m.chrome, -3.85, 1.72, -3.33, 0.05, 0.5, 0.06, 1);
    this.box(g, m.chrome, -3.85, 0.92, -3.33, 0.05, 0.42, 0.06, 1);
    this.colLocal(g, -1.05, -3.98, 5.3, 0.68, 0.06, 0.98);
    this.colLocal(g, -4.12, -3.8, 0.94, 0.9, 0.06, 2.15);
    // Kitchen table + chairs + single place setting
    this.box(g, m.wood, -1.2, 0.86, -1.95, 1.78, 0.07, 1.06, 1.3);
    for (const [lx, lz] of [[-2.0, -2.4], [-0.4, -2.4], [-2.0, -1.5], [-0.4, -1.5]]) this.box(g, m.wood, lx, 0.47, lz, 0.09, 0.76, 0.09, 1);
    this.colLocal(g, -1.2, -1.95, 1.84, 1.12, 0.06, 0.9);
    for (const [cx, cz, back] of [[-1.55, -0.95, 1], [-0.85, -2.95, -1]] as Array<[number, number, number]>) {
      this.box(g, m.intProp, cx, 0.55, cz, 0.48, 0.07, 0.46, 1);
      this.box(g, m.intProp, cx, 0.86, cz + back * 0.2, 0.48, 0.56, 0.07, 1);
      for (const [ox, oz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) this.box(g, m.trim, cx + ox, 0.3, cz + oz, 0.05, 0.42, 0.05, 1);
    }
    this.box(g, m.intWhite, -1.6, 0.91, -2.05, 0.32, 0.025, 0.32, 1);
    this.cyl(g, m.intWhite, -0.82, 1.03, -1.82, 0.07, 0.085, 0.27, 8);
    this.cyl(g, m.water, -0.82, 1.15, -1.82, 0.06, 0.06, 0.03, 8);

    // --- Staircase to nowhere (east side, rising cleanly into the ceiling!) ---
    const sx0 = 2.32, sxc = 3.5, sw = 2.34;
    for (let i = 0; i < 10; i++) {
      const yt = 0.1 + (i + 1) * 0.268;
      this.box(g, m.wood, sxc, (0.1 + yt) / 2, 0.55 - i * 0.4 - 0.2, sw, yt - 0.1, 0.4, 1.2);
    }
    // Bottom newel post
    this.box(g, m.wood, sx0 + 0.06, 0.66, 0.66, 0.14, 1.12, 0.14, 1);
    this.box(g, m.brass, sx0 + 0.06, 1.25, 0.66, 0.18, 0.08, 0.18, 1);
    // Correctly pitched handrail (+rotation.x rises as z decreases!) from newel top (z=0.66, y=1.24) to ceiling (z=-1.64, y=2.78)
    const rZ0 = 0.66, rY0 = 1.24;
    const rZ1 = -1.64, rY1 = 2.78;
    const rDz = rZ0 - rZ1;
    const rDy = rY1 - rY0;
    const railLen = Math.hypot(rDz, rDy);
    const rail = slab(m.wood, sx0 + 0.06, (rY0 + rY1) * 0.5, (rZ0 + rZ1) * 0.5, 0.09, 0.08, railLen, 1);
    rail.rotation.x = Math.atan2(rDy, rDz); // positive X rotation lifts -Z end UP!
    g.add(rail);
    for (let i = 0; i < 6; i++) {
      const z = 0.55 - i * 0.4 - 0.2;
      const stepTop = 0.1 + (i + 1) * 0.268;
      const railY = rY0 + ((rZ0 - z) / rDz) * rDy;
      const bH = Math.max(0.1, railY - stepTop);
      this.box(g, m.trim, sx0 + 0.06, stepTop + bH * 0.5, z, 0.05, bH, 0.05, 1);
    }
    this.colLocal(g, 3.52, -1.5, 2.38, 4.3, 0.06, 2.8);

    // --- Suspicious Front-Lawn Garden Gnome Conspiracy (3 gnomes staring intensely at a coffee mug!) ---
    const gnomeHatMat = new THREE.MeshStandardMaterial({ color: 0x9e2a2b, roughness: 0.72 });
    const gnomeCoatMat = new THREE.MeshStandardMaterial({ color: 0x2a5470, roughness: 0.78 });
    const gnomeBeardMat = new THREE.MeshStandardMaterial({ color: 0xdcd6c8, roughness: 0.90 });
    const gnomeCenter = this.local(g, -3.4, 0.06, hd + 1.45);
    this.cyl(this.root, m.intWhite, gnomeCenter.x, 0.135, gnomeCenter.z, 0.06, 0.055, 0.13, 8);
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI * 2 + 0.4;
      const gx = gnomeCenter.x + Math.cos(ang) * 0.52;
      const gz = gnomeCenter.z + Math.sin(ang) * 0.52;
      const gn = new THREE.Group();
      gn.position.set(gx, 0.06, gz);
      gn.rotation.y = Math.atan2(gnomeCenter.x - gx, gnomeCenter.z - gz);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.34, 8), gnomeCoatMat);
      body.position.y = 0.17;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), m.intProp);
      head.position.y = 0.40;
      const beard = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.22, 7), gnomeBeardMat);
      beard.rotation.x = Math.PI;
      beard.position.set(0, 0.28, 0.06);
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 8), gnomeHatMat);
      hat.position.y = 0.58;
      gn.add(body, head, beard, hat);
      gn.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.frustumCulled = false;
      });
      this.root.add(gn);
      this.gnomeGroup.push(gn);
    }
    this.addInteractable('garden_gnomes', 'E · GARDEN GNOMES', new THREE.Vector3(gnomeCenter.x, 0.42, gnomeCenter.z), [1.3, 0.9, 1.3], 2.8, 'garden_gnomes', {
      repeatable: true,
      onUse: () => {
        // Every time you inspect them, all 3 gnomes snap to stare straight at the road!
        for (const gn of this.gnomeGroup) {
          gn.rotation.y += Math.PI * 0.65;
        }
      },
    });

    // (Room lit purely by the living room floor lamp + kitchen pendant to keep PointLights tight)

    // Wall colliders
    this.colLocal(g, -(hw - t / 2), 0, t, d, 0.0, 6.6);
    this.colLocal(g, hw - t / 2, 0, t, d, 0.0, 6.6);
    this.colLocal(g, 0, -(hd - t / 2), w - 2 * t, t, 0.0, 6.6);
    this.colLocal(g, -2.725, hd - t / 2, 3.95, t, 0.0, 6.6);
    this.colLocal(g, 2.725, hd - t / 2, 3.95, t, 0.0, 6.6);
    this.colLocal(g, -2.28, hd + 1.34, 0.24, 0.24, 0.06, 3.0);
    this.colLocal(g, 2.28, hd + 1.34, 0.24, 0.24, 0.06, 3.0);

    // Ground height + auto discovery: porch + whole interior at 0.10, event fires when properly inside
    this.addEnterable(13.15, 24.42, 255.28, 265.72);
    this.addEnterable(15.0, 24.0, 256.0, 265.0, 'home_interior');
  }

  // -------------------------------------------------------------------------
  // Abandoned 1950s Cold-Storage / Delivery Van (parked on Vesper, residential end)
  // -------------------------------------------------------------------------
  private buildIceCreamTruck(): void {
    const m = this.mats;
    const g = this.grp(-5.8, 262.2, 0);
    this.box(g, m.rubber, 0, 0.36, 0, 2.1, 0.24, 5.0, 1.6);
    this.box(g, m.carCream, 0, 1.05, 0, 2.34, 1.3, 5.15, 2);
    this.box(g, m.carCream, 0, 2.35, 0.55, 2.4, 1.42, 3.72, 2);
    this.box(g, m.carCream, 0, 2.1, -1.9, 2.28, 0.66, 1.3, 2);
    this.box(g, m.windowDark, 0, 2.24, -2.56, 1.96, 0.56, 0.08, 1);
    this.box(g, m.windowDark, 1.145, 2.22, -1.86, 0.06, 0.52, 0.86, 1);
    this.box(g, m.windowDark, -1.145, 2.22, -1.86, 0.06, 0.52, 0.86, 1);
    // Recessed dark cargo/service hatch on the road side (+X)
    this.box(g, m.intShadow, 1.215, 2.48, 0.55, 0.08, 0.92, 2.0, 1);
    this.box(g, m.wood, 1.4, 1.94, 0.55, 0.5, 0.08, 2.2, 1.2);
    const awn = slab(m.slateBlue, 0, 0, 0, 0.92, 0.07, 2.4, 1.5);
    awn.position.set(1.52, 3.12, 0.55);
    awn.rotation.z = -0.34;
    g.add(awn);
    this.box(g, m.slateBlue, 0, 1.32, 0, 2.36, 0.34, 5.2, 2.5);
    this.box(g, m.chrome, 0, 0.62, -2.62, 2.4, 0.16, 0.16, 1);
    this.box(g, m.chrome, 0, 0.62, 2.62, 2.4, 0.16, 0.16, 1);
    this.box(g, m.trim, 0, 1.05, -2.59, 1.1, 0.26, 0.06, 1);
    // Dead unlit headlamps & taillights
    this.box(g, m.windowDark, 0.78, 0.96, -2.58, 0.26, 0.2, 0.06, 1);
    this.box(g, m.windowDark, -0.78, 0.96, -2.58, 0.26, 0.2, 0.06, 1);
    this.box(g, m.awningRed, 0.82, 0.98, 2.58, 0.24, 0.18, 0.06, 1);
    this.box(g, m.awningRed, -0.82, 0.98, 2.58, 0.24, 0.18, 0.06, 1);
    // Weathered roof refrigeration compressor unit (replaces whimsical giant ice cream cone!)
    this.box(g, m.trim, 0, 3.22, 0.85, 1.15, 0.36, 1.25, 1);
    this.box(g, m.iron, 0, 3.24, 0.20, 0.85, 0.24, 0.06, 1);
    for (const sx of [-1.12, 1.12]) {
      for (const sz of [-1.72, 1.72]) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.28, 12), m.rubber);
        wh.rotation.z = Math.PI / 2;
        wh.position.set(sx, 0.44, sz);
        g.add(wh);
      }
    }
    this.addSignBoard('frostee', 'VESPER DAIRY', -4.55, 1.32, 262.75, Math.PI / 2, 2.3, 0.52, { bg: '#222429', fg: '#b8b2a2', accent: '#5a5850' });
    this.addSignBoard('icecream_roof', 'COLD DELIVERY', -5.8, 2.72, 260.82, Math.PI, 2.2, 0.52, { bg: '#202226', fg: '#a8a396', accent: '#4e4c46' });
    this.light(g, 2.3, 2.5, 0.55, 0xb89668, 1.6, 8, 1.7);
    this.colLocal(g, 0, 0, 2.55, 5.4, 0.0, 3.0);
    // Grounded traffic cones — the front cone is physically KICKABLE down Vesper Avenue!
    {
      const coneG = new THREE.Group();
      coneG.position.set(-3.85, 0.0, 259.2);
      const base = this.box(coneG, m.trafficCone, 0, 0.03, 0, 0.42, 0.06, 0.42, 1);
      base.frustumCulled = false;
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.62, 8), m.trafficCone);
      body.position.set(0, 0.34, 0);
      body.frustumCulled = false;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.12, 0.12, 8), m.intWhite);
      stripe.position.set(0, 0.42, 0);
      stripe.frustumCulled = false;
      coneG.add(body, stripe);
      this.root.add(coneG);
      this.kickableCone = {
        group: coneG,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        grounded: true,
      };
      this.addInteractable('kick_cone', 'E · KICK CONE', new THREE.Vector3(-3.85, 0.35, 259.2), [0.55, 0.72, 0.55], 2.7, 'kick_cone', {
        repeatable: true,
        target: coneG,
        onUse: () => {
          if (!this.kickableCone) return;
          // Punt forward down the street with tumble spin!
          this.kickableCone.vel.set((Math.random() - 0.5) * 4.5, 4.2 + Math.random() * 1.4, -7.2 - Math.random() * 2.5);
          this.kickableCone.angVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 14);
          this.kickableCone.grounded = false;
        },
      });
    }
    this.box(this.root, m.trafficCone, -3.95, 0.03, 265.3, 0.42, 0.06, 0.42, 1);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.62, 8), m.trafficCone);
    c2.position.set(-3.95, 0.34, 265.3);
    this.root.add(c2);
    this.addInteractable('icecream_truck', 'E · LOOK INSIDE', new THREE.Vector3(-4.55, 1.7, 262.75), [1.2, 1.5, 2.4], 2.9, 'icecream_truck');
  }

  // -------------------------------------------------------------------------
  // Vesper Heights Park (B1 west: X -99.8..-65.2, Z 221.2..240.8)
  // -------------------------------------------------------------------------
  private buildPark(): void {
    const m = this.mats;
    const cx = -82.5, cz = 231.0;
    const X0 = -99.8, X1 = -65.2, Z0 = 221.2, Z1 = 240.8;

    // Ground is stacked in well-separated layers (sidewalk 0.06 -> lawn 0.115 -> paths 0.15 ->
    // stone circle 0.19 -> inner ring 0.212), and the path arms stop at the circle instead of crossing.
    // Before, every layer sat only 1-1.6 cm above the next and the two crossing paths were coplanar,
    // which shimmered from across the street once the camera moved.
    this.wbox(m.lawn, cx, 0.05, cz, 33.2, 0.13, 18.2, 3); // top 0.115
    {
      const half = 9.2, arm = 2.6, reach = 16.8; // the r=3.0 circle pad hides the arm ends (r=2.79 at corner)
      this.wbox(m.sidewalk, cx, 0.135, cz + (half + arm) / 2, 2.0, 0.03, half - arm, 2);
      this.wbox(m.sidewalk, cx, 0.135, cz - (half + arm) / 2, 2.0, 0.03, half - arm, 2);
      this.wbox(m.sidewalk, cx + (reach + arm) / 2, 0.135, cz, reach - arm, 0.03, 2.0, 2);
      this.wbox(m.sidewalk, cx - (reach + arm) / 2, 0.135, cz, reach - arm, 0.03, 2.0, 2);
    }
    this.cyl(this.root, m.concrete, cx, 0.16, cz, 3.0, 3.0, 0.06, 20); // 0.13..0.19
    this.cyl(this.root, m.sidewalk, cx, 0.202, cz, 2.25, 2.25, 0.02, 18); // 0.192..0.212

    // Perimeter iron fence with four gates
    const FX0 = X0 + 0.12, FX1 = X1 - 0.12, FZ0 = Z0 + 0.12, FZ1 = Z1 - 0.12;
    this.addFenceLine(FX0, FZ1, FX1, FZ1, [[cx - 1.15, cx + 1.15]], 1.15);
    this.addFenceLine(FX0, FZ0, FX1, FZ0, [[cx - 1.15, cx + 1.15]], 1.15);
    this.addFenceLine(FX0, FZ0, FX0, FZ1, [[cz - 1.05, cz + 1.05]], 1.15);
    this.addFenceLine(FX1, FZ0, FX1, FZ1, [[cz - 1.05, cz + 1.05]], 1.15);

    // Gate arches with the park name
    const gate = (x: number, z: number, rot: number) => {
      const g = this.grp(x, z, rot);
      for (const sx of [-1.55, 1.55]) {
        this.box(g, m.concrete, sx, 1.1, 0, 0.56, 2.2, 0.56, 1.4);
        this.box(g, m.limestone, sx, 2.27, 0, 0.72, 0.14, 0.72, 1);
        this.colLocal(g, sx, 0, 0.62, 0.62, 0.06, 2.32);
      }
      this.box(g, m.iron, 0, 2.86, 0, 3.8, 0.09, 0.09, 1);
      this.signPlate(g, 'park_heights', 'VESPER HEIGHTS PARK', { bg: '#1b2a25', fg: '#dfe8d2', accent: '#7d9c86', w: 768 }, 0, 2.38, 0.03, 3.3, 0.56, 0.1);
    };
    gate(cx, FZ1, 0);
    gate(cx, FZ0, Math.PI);
    gate(FX0, cz, -Math.PI / 2);
    gate(FX1, cz, Math.PI / 2);

    // --- Playground (SW quadrant) ---
    // Swings
    const sg = this.grp(-92.6, 236.8, 0);
    this.box(sg, m.iron, 0, 2.45, 0, 4.8, 0.11, 0.11, 1);
    for (const sx of [-2.25, 2.25]) {
      for (const sz of [-1, 1]) {
        const leg = slab(m.iron, sx, 1.255, sz * 0.45, 0.1, 2.56, 0.1, 1);
        leg.rotation.x = -sz * 0.36;
        sg.add(leg);
      }
      this.box(sg, m.iron, sx, 0.1, 0, 0.22, 0.08, 2.2, 1);
    }
    for (const [px, amp, speed, phase, rest] of [[-1.1, 0.4, 1.5, 0.0, 0], [1.1, 0, 0, 0, 0.07]] as Array<[number, number, number, number, number]>) {
      const pivot = new THREE.Group();
      pivot.position.set(px, 2.4, 0);
      pivot.userData.amp = amp;
      pivot.userData.speed = speed;
      pivot.userData.phase = phase;
      pivot.userData.rest = rest;
      pivot.rotation.x = rest;
      sg.add(pivot);
      for (const cxo of [-0.24, 0.24]) {
        const chain = slab(m.chrome, cxo, -0.875, 0, 0.032, 1.75, 0.032, 1);
        chain.frustumCulled = false;
        pivot.add(chain);
      }
      const seat = slab(m.rubber, 0, -1.78, 0, 0.56, 0.07, 0.26, 1);
      seat.frustumCulled = false;
      pivot.add(seat);
      const lip = slab(m.rubber, 0, -1.72, -0.11, 0.56, 0.12, 0.05, 1);
      lip.frustumCulled = false;
      pivot.add(lip);
      this.swings.push(pivot);
    }
    this.col(-92.6 - 2.25, 236.8, 0.26, 2.0, 0.06, 2.45);
    this.col(-92.6 + 2.25, 236.8, 0.26, 2.0, 0.06, 2.45);
    this.addInteractable('park_swing', 'E · SWING', new THREE.Vector3(-92.6, 1.25, 236.8), [3.9, 1.9, 1.3], 2.9, 'park_swing');

    // Slide
    const sl = this.grp(-88.1, 236.3, 0);
    for (const sx of [-0.62, 0.62]) {
      for (const sz of [-0.62, 0.62]) this.box(sl, m.iron, sx, 0.98, sz, 0.12, 1.92, 0.12, 1);
    }
    this.box(sl, m.wood, 0, 1.88, 0, 1.5, 0.12, 1.5, 1.4);
    for (const sx of [-0.66, 0.66]) {
      for (const sz of [-0.66, 0.66]) this.box(sl, m.carTeal, sx, 2.6, sz, 0.09, 1.34, 0.09, 1);
    }
    this.box(sl, m.carTeal, 0, 3.32, 0, 1.68, 0.1, 1.68, 1.4);
    // chute toward +X
    const chute = slab(m.carOchre, 1.95, 1.12, 0, 2.86, 0.08, 0.72, 1.6);
    chute.rotation.z = -0.586;
    sl.add(chute);
    for (const sz of [-0.4, 0.4]) {
      const rail = slab(m.carOchre, 1.95, 1.24, sz, 2.86, 0.2, 0.07, 1.6);
      rail.rotation.z = -0.586;
      sl.add(rail);
    }
    // ladder on the -X side
    for (const sz of [-0.3, 0.3]) this.box(sl, m.wood, -0.88, 0.98, sz, 0.07, 1.84, 0.07, 1);
    for (let i = 0; i < 5; i++) this.box(sl, m.wood, -0.88, 0.34 + i * 0.34, 0, 0.06, 0.06, 0.64, 1);
    this.colLocal(sl, 0, 0, 1.52, 1.52, 0.06, 1.96);
    this.colLocal(sl, 2.9, 0, 1.4, 0.7, 0.06, 0.5);

    // Merry-go-round (slowly turns on its own)
    const sp = this.grp(-95.2, 232.5, 0);
    sp.position.y = 0.06;
    this.cyl(sp, m.carMaroon, 0, 0.2, 0, 1.75, 1.78, 0.12, 18);
    this.cyl(sp, m.intTileLight, 0, 0.27, 0, 1.52, 1.52, 0.02, 18);
    this.cyl(sp, m.iron, 0, 0.62, 0, 0.13, 0.13, 0.72, 8);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const bar = slab(m.carOchre, Math.cos(a) * 0.86, 0.98, Math.sin(a) * 0.86, 1.5, 0.08, 0.08, 1);
      bar.rotation.y = -a;
      sp.add(bar);
      this.cyl(sp, m.carOchre, Math.cos(a) * 1.42, 0.68, Math.sin(a) * 1.42, 0.05, 0.05, 0.64, 6);
      this.cyl(sp, m.carMaroon, Math.cos(a) * 0.72, 0.68, Math.sin(a) * 0.72, 0.045, 0.045, 0.64, 6);
    }
    this.spinner = sp;
    this.col(-95.2, 232.5, 3.15, 3.15, 0.06, 0.42);
    this.addInteractable('park_spinner', 'E · SPIN FASTER', new THREE.Vector3(-95.2, 0.72, 232.5), [3.0, 1.2, 3.0], 3.2, 'park_spinner', {
      repeatable: true,
      onUse: () => {
        this.spinnerBoost = Math.min(11.0, this.spinnerBoost + 4.8);
      },
    });

    // Inexplicable Oversized Glossy Yellow Rubber Duck sitting dead-center in Vesper Heights Park!
    {
      const dg = new THREE.Group();
      dg.position.set(cx, 0.212, cz);
      const duckYellow = new THREE.MeshStandardMaterial({ color: 0xe8c426, roughness: 0.32, metalness: 0.05 });
      const duckOrange = new THREE.MeshStandardMaterial({ color: 0xd96b1c, roughness: 0.42 });
      const duckEye = new THREE.MeshBasicMaterial({ color: 0x111114 });
      const dBody = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), duckYellow);
      dBody.scale.set(1.0, 0.78, 1.28);
      dBody.position.set(0, 0.21, 0);
      const dHead = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), duckYellow);
      dHead.position.set(0, 0.46, 0.19);
      const dBeak = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 8), duckOrange);
      dBeak.rotation.x = Math.PI / 2;
      dBeak.scale.set(1.3, 1.0, 0.55);
      dBeak.position.set(0, 0.44, 0.37);
      const dTail = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.18, 7), duckYellow);
      dTail.rotation.x = -1.1;
      dTail.position.set(0, 0.30, -0.32);
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), duckEye);
      eyeL.position.set(-0.085, 0.50, 0.32);
      const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), duckEye);
      eyeR.position.set(0.085, 0.50, 0.32);
      dg.add(dBody, dHead, dBeak, dTail, eyeL, eyeR);
      dg.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.frustumCulled = false;
      });
      this.root.add(dg);
      this.duckGroup = dg;
      this.addInteractable('park_duck', 'E · SQUEAK DUCK', new THREE.Vector3(cx, 0.52, cz), [0.8, 0.8, 0.9], 2.8, 'park_duck', {
        repeatable: true,
        onUse: () => {
          this.duckSquash = 1.0;
        },
      });
    }

    // Sandbox
    const sb = this.grp(-87.9, 232.1, 0.18);
    this.box(sb, m.wood, 0, 0.24, 0, 3.5, 0.34, 0.16, 1.2);
    this.box(sb, m.wood, 0, 0.24, 2.6, 3.5, 0.34, 0.16, 1.2);
    this.box(sb, m.wood, -1.68, 0.24, 1.3, 0.16, 0.34, 2.6, 1.2);
    this.box(sb, m.wood, 1.68, 0.24, 1.3, 0.16, 0.34, 2.6, 1.2);
    this.box(sb, m.stuccoTan, 0, 0.28, 1.3, 3.2, 0.1, 2.4, 1.5);
    this.cyl(sb, m.intProp, 0.7, 0.43, 0.8, 0.14, 0.11, 0.22, 8);
    this.box(sb, m.intProp, -0.5, 0.36, 1.1, 0.08, 0.05, 0.5, 1);
    this.box(sb, m.awningRed, -0.5, 0.37, 1.38, 0.2, 0.05, 0.22, 1);

    // Benches around the circle + playground
    this.addBench(cx, cz - 3.45, 0);
    this.addBench(cx, cz + 3.45, Math.PI);
    this.addBench(cx - 3.45, cz, Math.PI / 2);
    this.addBench(cx + 3.45, cz, -Math.PI / 2);
    this.addBench(-90.6, 234.9, -Math.PI / 2);

    // Trees
    const trees: Array<[number, number, number, THREE.Material?]> = [
      [-97.0, 223.5, 1.15], [-68.0, 223.6, 1.05], [-96.6, 238.5, 1.0], [-67.8, 238.6, 1.1],
      [-72.7, 226.4, 0.9], [-74.0, 236.2, 1.0], [-89.2, 225.8, 0.95], [-76.2, 227.6, 0.85, this.mats.leafRust],
      [-77.4, 236.4, 0.95], [-70.8, 236.6, 0.9], [-90.2, 223.6, 0.85], [-70.4, 227.8, 0.9],
    ];
    for (const [tx, tz, ts, lm] of trees) this.addTree(tx, tz, ts, lm, true, 0.09);

    // Lamps (single eerie playground PointLight; emissive bulbs elsewhere)
    const lampToward = (lx: number, lz: number, tx: number, tz: number, real: boolean, color?: number, intensity?: number) => {
      const rot = Math.atan2(-(tz - lz), tx - lx);
      this.addStreetLamp(lx, lz, rot, { real, color, intensity });
    };
    lampToward(cx - 1.9, cz - 3.0, cx, cz, false);
    lampToward(cx + 1.9, cz + 3.0, cx, cz, false);
    lampToward(-84.1, 238.6, cx, 238.6, false);
    lampToward(-80.9, 223.4, cx, 223.4, false);
    lampToward(-95.0, 232.5, -92.0, 235.0, true, 0x9da4cf, 4.2);
    lampToward(-73.0, 229.6, -73.0, 231.0, false);
  }

  // -------------------------------------------------------------------------
  // Church of the Blank Bell + walled cemetery (B2 west: X -50.8..-12.2, Z 188.2..206.8)
  // -------------------------------------------------------------------------
  private buildChurchCemetery(): void {
    const m = this.mats;
    const g = this.grp(-21.6, 195.2, Math.PI / 2);

    // --- Nave ---
    this.box(g, m.concrete, 0, 0.35, -1.6, 10.9, 0.6, 12.9, 2.5);
    this.box(g, m.stoneDark, 0, 5.31, -1.6, 10.4, 10.5, 12.4, 3);
    // Buttresses
    for (const sx of [-1, 1]) {
      for (const bz of [-7.2, -4.5, -1.5, 1.5, 4.2]) {
        this.box(g, m.stoneDark, sx * 5.45, 3.15, bz, 0.55, 6.2, 0.85, 2);
        this.box(g, m.limestone, sx * 5.45, 6.32, bz, 0.62, 0.18, 0.95, 1.6);
      }
      // Tall stained-glass windows
      for (let i = 0; i < 4; i++) {
        const wz = -6.0 + i * 3.0;
        this.addWin(g, sx * 5.2, 5.75, wz, sx > 0 ? 'x+' : 'x-', i % 2 === 1 ? m.windowLit : m.windowDark, 1.0, 3.1);
        this.box(g, m.intWhite, sx * 5.24, 7.42, wz, 0.14, 0.2, 1.25, 1);
      }
    }
    // Pitched nave roof
    const rAng = 0.568;
    const roofL = slab(m.roof, -2.9, 12.41, -1.6, 6.98, 0.22, 13.0, 2);
    roofL.rotation.z = rAng;
    g.add(roofL);
    const roofR = slab(m.roof, 2.9, 12.41, -1.6, 6.98, 0.22, 13.0, 2);
    roofR.rotation.z = -rAng;
    g.add(roofR);
    this.box(g, m.roofMoss, 0, 14.38, -1.6, 0.42, 0.22, 13.1, 1.5);
    // Stepped gable fills
    for (const gz of [4.5, -7.7]) {
      const arr: Array<[number, number]> = [[8.6, 0.95], [6.6, 0.95], [4.6, 0.95], [2.6, 0.95], [0.7, 0.6]];
      arr.forEach(([gw, gh], i) => this.box(g, m.stoneDark, 0, 11.02 + i * 0.95, gz, gw, gh, 0.24, 2));
    }

    // --- Front tower + belfry + spire ---
    this.box(g, m.limestone, 0, 6.73, 6.2, 3.8, 13.34, 3.6, 2.6);
    for (const sx of [-1, 1]) {
      this.box(g, m.stoneDark, sx * 2.06, 2.02, 7.78, 0.55, 4.1, 0.55, 2);
      this.box(g, m.stoneDark, sx * 1.96, 7.3, 7.94, 0.42, 3.2, 0.42, 2);
      this.box(g, m.stoneDark, sx * 1.96, 10.7, 7.94, 0.42, 3.2, 0.42, 2);
    }
    this.box(g, m.limestone, 0, 13.52, 6.2, 4.25, 0.34, 4.05, 2);
    // Belfry piers + beams
    for (const sx of [-1.62, 1.62]) {
      for (const sz of [4.68, 7.72]) this.box(g, m.limestone, sx, 14.95, sz, 0.58, 2.9, 0.58, 1.6);
    }
    for (const sz of [4.68, 7.72]) this.box(g, m.limestone, 0, 15.98, sz, 3.82, 0.44, 0.52, 1.6);
    for (const sx of [-1.62, 1.62]) this.box(g, m.limestone, sx, 15.98, 6.2, 0.52, 0.44, 2.6, 1.6);
    // Bell
    this.box(g, m.wood, 0, 15.45, 6.2, 1.3, 0.18, 0.34, 1);
    this.cyl(g, m.brass, 0, 14.66, 6.2, 0.42, 0.82, 1.15, 10);
    this.cyl(g, m.brass, 0, 14.04, 6.2, 0.86, 0.86, 0.1, 10);
    this.cyl(g, m.iron, 0, 13.94, 6.2, 0.07, 0.07, 0.28, 6);
    this.cyl(g, m.iron, 0, 13.78, 6.2, 0.13, 0.13, 0.12, 6);
    // Belfry cornice + spire + cross
    this.box(g, m.limestone, 0, 16.56, 6.2, 4.35, 0.34, 4.15, 2);
    const spire = new THREE.Mesh(this.roofGeo(), m.roof);
    spire.scale.set(4.3, 6.6, 4.1);
    spire.position.set(0, 16.72, 6.2);
    g.add(spire);
    this.box(g, m.iron, 0, 24.3, 6.2, 0.14, 1.9, 0.14, 1);
    this.box(g, m.iron, 0, 24.62, 6.2, 0.92, 0.14, 0.14, 1);
    this.cyl(g, m.brass, 0, 23.55, 6.2, 0.12, 0.26, 0.42, 8);

    // Tower openings and front portal
    this.addWin(g, 0, 4.38, 8.0, 'z+', m.windowAmber, 1.5, 0.72);
    this.addWin(g, 0, 7.3, 8.0, 'z+', m.windowDark, 0.55, 1.8);
    this.addWin(g, 0, 9.9, 8.0, 'z+', m.windowLit, 1.7, 1.7);
    for (const sx of [-1, 1]) {
      this.addWin(g, sx * 1.9, 8.9, 6.2, sx > 0 ? 'x+' : 'x-', m.windowDark, 0.5, 1.7);
      this.addWin(g, sx * 1.9, 11.6, 6.2, sx > 0 ? 'x+' : 'x-', m.windowDark, 0.5, 1.5);
    }
    // Portal
    this.box(g, m.stoneDark, 0, 2.05, 8.04, 3.1, 4.05, 0.16, 2);
    this.box(g, m.trim, 0, 1.94, 8.1, 2.44, 3.76, 0.14, 1);
    this.box(g, m.woodDoor, 0, 1.82, 8.14, 1.96, 3.36, 0.1, 1.4);
    this.box(g, m.trim, 0, 1.82, 8.2, 0.07, 3.3, 0.05, 1);
    for (const sx of [-0.22, 0.22]) this.box(g, m.brass, sx, 1.62, 8.24, 0.1, 0.26, 0.09, 1);
    for (const sx of [-0.62, 0.62]) this.box(g, m.woodDoor, sx, 2.5, 8.215, 0.74, 0.98, 0.04, 1);
    // Steps
    this.box(g, m.concrete, 0, 0.28, 8.42, 4.3, 0.44, 0.52, 2);
    this.box(g, m.concrete, 0, 0.16, 8.82, 4.3, 0.2, 0.5, 2);
    this.box(g, m.concrete, 0, 0.09, 9.22, 4.3, 0.06, 0.56, 2);

    // Colliders + peeker corners (front tower)
    this.colLocal(g, 0, -1.6, 10.9, 12.9, 0.06, 12);
    this.colLocal(g, 0, 6.2, 3.8, 3.6, 0.06, 16.5);
    this.colLocal(g, 0, 6.2, 4.3, 4.1, 13.4, 23);
    this.addCornerCandLocal(g, 1.9, 8.0, 0.7071, 0.7071, 14);
    this.addCornerCandLocal(g, -1.9, 8.0, -0.7071, 0.7071, 14);
    this.light(g, 0, 3.7, 9.1, 0x9a89bf, 3.2, 15, 1.6);

    // --- Walled cemetery ---
    const CX0 = -50.72, CX1 = -30.28, CZ0 = 189.38, CZ1 = 206.32;
    this.wbox(m.lawn, (CX0 + CX1) / 2, 0.03, (CZ0 + CZ1) / 2, CX1 - CX0 - 0.5, 0.12, CZ1 - CZ0 - 0.5, 2.4);
    const wall = (horiz: boolean, fixed: number, a: number, b: number) => {
      const len = b - a;
      const mid = (a + b) / 2;
      if (horiz) {
        this.wbox(m.stoneDark, mid, 0.72, fixed, len, 1.4, 0.4, 1.8);
        this.wbox(m.concrete, mid, 1.46, fixed, len, 0.1, 0.54, 1.6);
        this.col(mid, fixed, len, 0.46, 0.06, 1.46);
      } else {
        this.wbox(m.stoneDark, fixed, 0.72, mid, 0.4, 1.4, len, 1.8);
        this.wbox(m.concrete, fixed, 1.46, mid, 0.54, 0.1, len, 1.6);
        this.col(fixed, mid, 0.46, len, 0.06, 1.46);
      }
    };
    wall(false, CX0, CZ0, CZ1);
    wall(false, CX1, CZ0, CZ1);
    wall(true, CZ0, CX0, CX1);
    wall(true, CZ1, CX0, -41.75);
    wall(true, CZ1, -39.25, CX1);
    // Gate piers + arch sign
    for (const gx of [-41.75, -39.25]) {
      this.wbox(m.limestone, gx, 1.15, CZ1, 0.66, 2.3, 0.66, 1.5);
      this.wbox(m.concrete, gx, 2.36, CZ1, 0.82, 0.14, 0.82, 1.4);
      this.col(gx, CZ1, 0.72, 0.72, 0.06, 2.42);
      // open iron gate leaves
      const leaf = this.grp(gx + (gx < -40.5 ? -0.3 : 0.3), CZ1 + 0.65, gx < -40.5 ? 0.9 : -0.9);
      for (let i = 0; i < 5; i++) this.box(leaf, m.iron, -0.44 + i * 0.22, 0.74, 0, 0.05, 1.25, 0.05, 1);
      this.box(leaf, m.iron, 0, 1.32, 0, 1.02, 0.06, 0.06, 1);
      this.box(leaf, m.iron, 0, 0.3, 0, 1.02, 0.06, 0.06, 1);
    }
    this.addSignBoard('cemetery_arch', 'CEMETERY', -40.5, 2.86, CZ1 + 0.04, 0, 2.5, 0.5, { bg: '#1c1a22', fg: '#cfc8da', accent: '#5f5a70' });
    this.wbox(m.iron, -40.5, 2.44, CZ1, 2.9, 0.07, 0.07, 1);

    // Mausoleum at the far end
    const mg = this.grp(-40.5, 192.35, 0);
    this.box(mg, m.concrete, 0, 0.16, 1.95, 4.3, 0.2, 0.9, 2);
    this.box(mg, m.concrete, 0, 0.3, 1.64, 3.9, 0.3, 0.8, 2);
    this.box(mg, m.limestone, 0, 1.86, 0, 3.5, 3.1, 2.7, 2.2);
    this.box(mg, m.limestone, 0, 3.5, 0, 3.95, 0.26, 3.15, 2);
    const ped = new THREE.Mesh(this.roofGeo(), m.limestone);
    ped.scale.set(3.95, 1.25, 3.2);
    ped.position.set(0, 3.63, 0);
    mg.add(ped);
    for (const sx of [-1.28, 1.28]) {
      this.box(mg, m.limestone, sx, 1.82, 1.4, 0.38, 3.0, 0.38, 1.6);
      this.box(mg, m.stoneDark, sx, 3.24, 1.4, 0.52, 0.2, 0.52, 1.4);
    }
    this.box(mg, m.trim, 0, 1.58, 1.365, 1.78, 2.7, 0.1, 1);
    this.box(mg, this.voidBlackMat, 0, 1.5, 1.375, 1.38, 2.42, 0.06, 1);
    this.box(mg, m.intWhite, 0, 2.98, 1.37, 1.5, 0.4, 0.06, 1.2);
    const gateLeaf = slab(m.woodDoor, -0.5, 1.48, 1.82, 0.1, 2.3, 1.2, 1.2);
    gateLeaf.rotation.y = 0.72;
    mg.add(gateLeaf);
    this.colLocal(mg, 0, 0, 3.5, 2.7, 0.06, 3.7);
    this.colLocal(mg, -1.28, 1.4, 0.42, 0.42, 0.06, 3.3);
    this.colLocal(mg, 1.28, 1.4, 0.42, 0.42, 0.06, 3.3);
    this.addCornerCandLocal(mg, 1.75, 1.35, 0.7071, 0.7071, 3.4);
    this.addCornerCandLocal(mg, -1.75, 1.35, -0.7071, 0.7071, 3.4);
    this.light(mg, 0, 2.2, 2.2, 0x9c7fe0, 3.4, 12, 1.6);

    // Blank headstones
    const r = this.rnd(0xc0ffee);
    const stones: THREE.Material[] = [m.intWhite, m.limestone, m.concrete, m.intWhite, m.limestone];
    for (let row = 0; row < 5; row++) {
      const bz = 193.3 + row * 2.75;
      for (let col = 0; col < 7; col++) {
        const bx = -48.9 + col * 2.6 + (r() - 0.5) * 0.9 + (row % 2) * 0.7;
        const sz = bz + (r() - 0.5) * 0.9;
        if (bx < CX0 + 1.0 || bx > CX1 - 1.0) continue;
        if (Math.abs(bx + 40.5) < 1.55 && sz > 199.0) continue; // gate path
        if (Math.abs(bx + 40.5) < 2.4 && sz < 194.6) continue; // mausoleum apron
        if (r() < 0.14) continue;
        const kindR = r();
        const mat = stones[(r() * stones.length) | 0];
        if (kindR > 0.86) {
          // flat ledger slab
          const st = this.grp(bx, sz, r() * 0.5);
          st.position.y = 0.09;
          this.box(st, mat, 0, 0.08, 0, 0.72, 0.14, 1.55, 1.2);
          this.box(st, m.concrete, 0, 0.16, 0.3, 0.4, 0.03, 0.5, 1);
          continue;
        }
        this.wbox(m.concrete, bx, 0.15, sz, 0.68, 0.11, 0.46, 1.4);
        const st = new THREE.Group();
        st.position.set(bx, 0.2, sz);
        const heavy = r() < 0.12;
        st.rotation.set((r() - 0.5) * (heavy ? 0.34 : 0.2), (r() - 0.5) * 0.5, (r() - 0.5) * (heavy ? 0.62 : 0.36));
        this.root.add(st);
        if (kindR < 0.56) {
          this.box(st, mat, 0, 0.5, 0, 0.62, 0.96, 0.16, 1);
          this.box(st, mat, 0, 0.99, 0, 0.5, 0.09, 0.16, 1);
          this.box(st, m.concrete, 0, 0.56, 0.085, 0.36, 0.42, 0.02, 1);
          this.box(st, m.concrete, 0, 0.82, 0.085, 0.26, 0.045, 0.02, 1);
        } else if (kindR < 0.73) {
          this.box(st, mat, 0, 0.7, 0, 0.2, 1.42, 0.15, 1);
          this.box(st, mat, 0, 0.96, 0, 0.8, 0.2, 0.15, 1);
        } else {
          this.box(st, mat, 0, 0.5, 0, 0.42, 1.0, 0.4, 1);
          this.box(st, mat, 0, 1.12, 0, 0.33, 0.26, 0.31, 1);
          const tip = new THREE.Mesh(this.roofGeo(), mat);
          tip.scale.set(0.32, 0.3, 0.3);
          tip.position.set(0, 1.25, 0);
          st.add(tip);
        }
      }
    }

    // Yews inside the walls + a few along the church lawn
    for (const [yx, yz, ys] of [[-49.3, 190.5, 1.15], [-31.5, 190.5, 1.0], [-49.4, 204.8, 1.12], [-31.7, 204.9, 1.02], [-45.9, 205.2, 0.92], [-35.4, 205.0, 0.9], [-46.6, 195.2, 0.85], [-34.5, 193.2, 0.88]] as Array<[number, number, number]>) {
      this.addYew(yx, yz, ys, ys > 0.95);
    }
    this.addYew(-31.2, 201.6, 1.05, true);
    this.addYew(-12.9, 188.6, 0.85, true);

    // Lamps inside the cemetery (emissive-only; mausoleum holds the sole PointLight)
    for (const [lx, lz] of [[-42.4, 204.6], [-38.4, 194.6], [-42.6, 197.2]] as Array<[number, number]>) {
      const rot = Math.atan2(-(199.5 - lz), -40.5 - lx);
      this.addStreetLamp(lx, lz, rot, { real: false });
    }

    // Interactable at the cemetery gate
    this.addInteractable('cemetery', 'E · GATE', new THREE.Vector3(-40.5, 1.35, CZ1 + 0.55), [2.6, 2.0, 0.9], 3.0, 'cemetery');
  }

  // -------------------------------------------------------------------------
  // RESIDENTIAL DISTRICT (Z 188.2..274): Vesper Heights
  // -------------------------------------------------------------------------
  private buildResidentialDistrict(): void {
    const m = this.mats;
    const cols: Array<[number, number]> = [
      [-150, -114.2],
      [-99.8, -65.2],
      [-50.8, -12.2],
      [12.2, 50.8],
      [65.2, 99.8],
      [114.2, 150],
    ];
    const resWalls = [m.stuccoTan, m.slateBlue, m.limestone, m.brickRed, m.brickDark];
    const resRoofs = [m.roof, m.roofMoss];
    const rowWalls = [m.brickRed, m.brickDark, m.limestone, m.stoneDark, m.brickRed];
    const rowRoofs = [m.roof, m.roofMoss];
    const r = this.rnd(0x5eed01);
    let seed = 5000;

    // ---------------- B0 (Z 255.2..274): detached houses facing Maple St ----------------
    {
      const bz0 = 255.2, bz1 = 274.0, d = 6.3, set = 1.4;
      const zN = bz0 + set + d / 2;
      const zS = bz1 - set - d / 2;
      for (const [bx0, bx1] of cols) {
        const skipN: Array<[number, number]> = [];
        const skipS: Array<[number, number]> = [];
        if (bx0 === 12.2) { skipN.push([13.0, 26.4]); skipS.push([13.0, 27.4]); }
        if (bx0 === -50.8) skipS.push([-26.6, -14.2]);
        this.fillHouseRow(bx0 + 0.7, bx1 - 0.7, zN, Math.PI, d, { walls: resWalls, roofs: resRoofs, seed: seed++, skip: skipN });
        this.fillHouseRow(bx0 + 0.7, bx1 - 0.7, zS, 0, d, { walls: resWalls, roofs: resRoofs, seed: seed++, skip: skipS });
      }
      // Vesper-facing house (front toward the avenue) + the enterable family home + ice-cream truck
      this.buildHouse(-18.7, 267.2, Math.PI / 2, 7.2, 6.6, { floors: 2, wall: m.brickRed, roof: m.roof, lit: true, seed: 5121 });
      this.buildFamilyHome();
      this.buildIceCreamTruck();
    }

    // ---------------- B1 (Z 221.2..240.8) & B2 (Z 188.2..206.8) rows ----------------
    for (const [bx0, bx1] of cols) {
      if (!(bx0 === -99.8 && bx1 === -65.2)) {
        const bz0 = 221.2, bz1 = 240.8, d = 7.0, set = 1.5;
        this.fillHouseRow(bx0 + 0.7, bx1 - 0.7, bz0 + set + d / 2, Math.PI, d, { walls: resWalls, roofs: resRoofs, seed: seed++ });
        this.fillHouseRow(bx0 + 0.7, bx1 - 0.7, bz1 - set - d / 2, 0, d, { walls: resWalls, roofs: resRoofs, seed: seed++ });
      }
      if (!(bx0 === -50.8 && bx1 === -12.2)) {
        const bz0 = 188.2, bz1 = 206.8, d = 7.6, set = 1.15;
        const rc = { floors: 3, flat: true, walls: rowWalls, roofs: rowRoofs, gap: 0.14, pitch: 6.9, balcony: true, lotHedge: false };
        this.fillHouseRow(bx0 + 0.35, bx1 - 0.35, bz0 + set + d / 2, Math.PI, d, { ...rc, seed: seed++ });
        this.fillHouseRow(bx0 + 0.35, bx1 - 0.35, bz1 - set - d / 2, 0, d, { ...rc, seed: seed++ });
      }
    }
    this.buildPark();
    this.buildChurchCemetery();

    // ---------------- Street furniture: corner lamps, hydrants, street trees ----------------
    const bands: Array<[number, number, boolean, boolean, boolean]> = [
      [255.2, 274.0, true, false, false],
      [221.2, 240.8, true, true, false],
      [188.2, 206.8, true, true, true],
    ];
    for (const [bx0, bx1] of cols) {
      for (const [bz0, bz1, north, south, rowHouse] of bands) {
        const bw = bx1 - bx0;
        if (north) {
          this.addStreetLamp(bx0 + 0.55, bz0 + 0.55, Math.PI / 2, { real: false });
          this.addStreetLamp(bx1 - 0.55, bz0 + 0.55, Math.PI / 2, { real: false });
          this.addHydrant(bx1 - 2.2, bz0 + 0.42);
          if (rowHouse) {
            this.addTree(bx0 + 1.55, bz0 + 0.42, 0.85, undefined, true);
          } else {
            for (let i = 0; i < 2; i++) {
              const tx = bx0 + 5.5 + r() * (bw - 11);
              const tz = bz0 + 0.45;
              // Never plant a tree inside or clipping through the enterable Family Home (X: 14.8..24.4, Z: 255.3..265.7)!
              if (tx > 12.8 && tx < 26.8 && tz > 253.2 && tz < 267.8) continue;
              this.addTree(tx, tz, 0.82 + r() * 0.25, r() < 0.3 ? m.leafRust : undefined, true);
            }
          }
        }
        if (south) {
          this.addStreetLamp(bx0 + 0.55, bz1 - 0.55, -Math.PI / 2, { real: false });
          this.addStreetLamp(bx1 - 0.55, bz1 - 0.55, -Math.PI / 2, { real: false });
          this.addHydrant(bx0 + 2.2, bz1 - 0.42);
          this.addTrashCan(bx0 + 1.6, bz1 - 1.25);
          if (rowHouse) {
            this.addTree(bx1 - 1.55, bz1 - 0.42, 0.85, undefined, true);
          } else {
            for (let i = 0; i < 2; i++) this.addTree(bx0 + 5.5 + r() * (bw - 11), bz1 - 0.45, 0.82 + r() * 0.25, undefined, true);
          }
        }
      }
    }

    // Vesper Avenue residential stretch: sparse sodium pools + storytelling beats breaking up the straight walk
    for (const sx of [-1, 1]) {
      this.addStreetLamp(sx * 11.65, 259.2, sx < 0 ? 0 : Math.PI, { real: sx > 0, color: 0xdba96e, intensity: 6.5 });
      this.addStreetLamp(sx * 11.65, 270.6, sx < 0 ? 0 : Math.PI, { real: false });
      this.addStreetLamp(sx * 11.65, 232.0, sx < 0 ? 0 : Math.PI, { real: sx < 0, color: 0xd9a468, intensity: 6.2 });
      this.addStreetLamp(sx * 11.65, 198.0, sx < 0 ? 0 : Math.PI, { real: sx > 0, color: 0xd9a468, intensity: 6.2 });
      this.addTree(sx * 10.65, sx > 0 ? 253.8 : 255.6, 0.90, sx < 0 ? m.leafRust : undefined, true);
    }
    // Abandoned 1950s sedan slewed diagonally across Vesper Ave near B1 + weathered Park signpost at Orchard St
    this.addCar(-2.6, 232.4, 0.46, m.carTeal, true);
    this.addCar(4.8, 204.2, -0.18, m.carMaroon, true);
    this.wbox(m.iron, -10.8, 1.45, 219.8, 0.10, 2.9, 0.10, 1);
    this.addSignBoard('park_dir', '← VESPER HEIGHTS PARK', -10.8, 2.55, 219.8, Math.PI / 4, 2.2, 0.42, {
      bg: '#161e1b', fg: '#c8d1c2', accent: '#566b5e',
    });

    // ---------------- Southern edge of the city: high hedge, dark dead-winter trees behind ----------------
    this.wbox(m.hedge, 0, 1.36, 275.05, 303, 2.72, 1.6, 2.4);
    this.col(0, 275.05, 306, 1.8, 0.06, 2.85);
    this.wbox(m.stoneDark, 0, 2.86, 275.08, 303, 0.18, 1.5, 2);
    for (let i = 0; i < 25; i++) {
      const x = -144 + i * 12 + ((i * 7) % 5) * 0.5;
      const s = 1.2 + ((i * 5) % 7) * 0.045;
      this.addTree(x, 276.3, s, i % 3 === 0 ? m.leafDark : i % 5 === 0 ? m.leafRust : undefined, false, 0.0);
    }
  }

  // =========================================================================
  // MIDTOWN (Z 138..188): midrise blocks, diner, cinema, TV shop, laundromat
  // =========================================================================

  private pickPane(r: () => number, litChance = 0.13): THREE.Material {
    const roll = r();
    const lc = Math.min(litChance, 0.15);
    if (roll < lc * 0.45) return this.mats.windowLit;
    if (roll < lc * 0.85) return this.mats.windowAmber;
    if (roll < lc) return this.mats.windowRed;
    return this.mats.windowDark;
  }

  private addEnterableLocal(g: THREE.Group, lx0: number, lx1: number, lz0: number, lz1: number, autoEventId?: string): void {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [lx, lz] of [[lx0, lz0], [lx0, lz1], [lx1, lz0], [lx1, lz1]]) {
      const [wx, wz] = this.l2w(g, lx, lz);
      minX = Math.min(minX, wx);
      maxX = Math.max(maxX, wx);
      minZ = Math.min(minZ, wz);
      maxZ = Math.max(maxZ, wz);
    }
    this.addEnterable(minX, maxX, minZ, maxZ, autoEventId);
  }

  private makeMidrise(
    x: number,
    z: number,
    rot: number,
    w: number,
    d: number,
    h: number,
    opts: {
      wall?: THREE.Material;
      trimMat?: THREE.Material;
      seed?: number;
      shop?: boolean;
      awning?: THREE.Material;
      signKey?: string;
      signText?: string;
      signOpts?: Parameters<VioletOuterCity['makeSignMat']>[1];
      litChance?: number;
      waterTower?: boolean;
      fireEscape?: boolean;
      register?: boolean;
    } = {}
  ): THREE.Group {
    const m = this.mats;
    const r = this.rnd(opts.seed ?? Math.round(x * 73.1 + z * 191.7 + h * 13.3 + w * 7));
    const wall = opts.wall ?? m.brickRed;
    const trimMat = opts.trimMat ?? m.stoneDark;
    const g = this.grp(x, z, rot);
    const groundH = 3.9;
    const nF = Math.max(3, Math.round((h - groundH) / 3.05) + 1);
    const upperH = (h - groundH) / (nF - 1);
    const litChance = Math.min(opts.litChance ?? 0.14, 0.16);

    // Plinth, shaft, cornice, roof
    this.box(g, m.stoneDark, 0, 0.42, 0, w + 0.14, 0.84, d + 0.14, 2.2);
    this.box(g, wall, 0, 0.8 + (h - 0.8) / 2, 0, w, h - 0.8, d, 2.8);
    this.box(g, trimMat, 0, h - 0.1, 0, w + 0.18, 0.3, d + 0.18, 1.8);
    this.box(g, trimMat, 0, h + 0.28, 0, w + 0.55, 0.5, d + 0.55, 1.8);
    this.box(g, m.roof, 0, h + 0.62, 0, w - 0.5, 0.34, d - 0.5, 2);
    this.box(g, wall, -w * 0.16, h + 1.3, -d * 0.12, 2.7, 1.3, 2.2, 2);
    this.box(g, m.roof, -w * 0.16, h + 2.0, -d * 0.12, 3.0, 0.14, 2.5, 2);
    if (opts.waterTower ?? r() < 0.45) {
      const tx = w * 0.22, tz = d * 0.1;
      for (const [lx, lz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) {
        this.box(g, m.iron, tx + lx, h + 1.55, tz + lz, 0.11, 1.7, 0.11, 1);
      }
      this.cyl(g, m.wood, tx, h + 3.1, tz, 1.05, 1.05, 1.9, 10);
      const cap = new THREE.Mesh(this.roofGeo(), m.roof);
      cap.scale.set(2.4, 0.7, 2.4);
      cap.position.set(tx, h + 4.05, tz);
      g.add(cap);
    } else {
      this.box(g, m.concrete, w * 0.18, h + 1.0, -d * 0.05, 1.6, 0.8, 1.3, 1.4);
      this.box(g, m.trim, w * 0.12, h + 1.42, d * 0.14, 2.0, 0.42, 1.7, 1.4);
    }

    // ---- Ground-floor storefront ----
    const zf = d / 2;
    this.box(g, m.trim, 0, 2.05, zf + 0.03, w - 0.5, 2.55, 0.14, 1.5);
    const bays = Math.max(2, Math.round((w - 1.4) / 3.3));
    const bayW = (w - 1.4) / bays;
    const doorBay = Math.floor(bays / 2);
    for (let i = 0; i < bays; i++) {
      const bx = -((w - 1.4) / 2) + bayW * (i + 0.5);
      const wide = bayW - 0.5;
      if (i === doorBay) {
        this.box(g, m.windowDark, bx, 2.0, zf + 0.1, wide, 2.1, 0.05, 1);
        this.box(g, m.woodDoor, bx, 1.86, zf + 0.14, 1.05, 2.15, 0.09, 1.2);
        this.box(g, m.brass, bx + 0.38, 1.78, zf + 0.2, 0.08, 0.14, 0.07, 1);
        this.box(g, m.windowLit, bx, 3.05, zf + 0.15, 1.1, 0.2, 0.05, 1);
      } else {
        const pane = r() < litChance * 0.85 ? (r() < 0.5 ? m.windowAmber : m.windowLit) : m.windowDark;
        this.box(g, pane, bx, 2.02, zf + 0.11, wide, 1.95, 0.05, 1);
        this.box(g, m.trim, bx, 2.02, zf + 0.145, 0.07, 1.98, 0.03, 1);
        this.box(g, m.trim, bx, 2.4, zf + 0.145, wide, 0.07, 0.03, 1);
        if (r() < 0.5) {
          for (let k = 0; k < 3; k++) {
            this.box(g, k % 2 ? m.intProp : m.intShadow, bx - wide * 0.28 + k * wide * 0.27, 1.3, zf + 0.13, wide * 0.16, 0.42 + r() * 0.25, 0.06, 1);
          }
        }
      }
    }
    if (opts.shop !== false) {
      if (opts.signText) {
        this.signPlate(g, opts.signKey ?? `ms_${opts.signText}`, opts.signText, { w: 640, h: 96, ...(opts.signOpts ?? {}) }, 0, 3.62, zf + 0.16, Math.min(w - 1.6, 9.2), 0.56, 0.1);
      } else {
        this.box(g, opts.awning ?? m.awningCream, 0, 3.62, zf + 0.13, Math.min(w - 1.4, 8.6), 0.46, 0.08, 1);
      }
      if (opts.awning) {
        const aw = slab(opts.awning, 0, 3.28, zf + 0.72, w - 0.7, 0.12, 1.45, 1.6);
        aw.rotation.x = 0.3;
        g.add(aw);
        this.box(g, opts.awning, 0, 3.02, zf + 1.4, w - 0.7, 0.3, 0.06, 1.6);
      }
    }

    // ---- Upper floors ----
    const winW = 1.06, winH = 1.62;
    const nFront = Math.max(2, Math.floor((w - 1.2) / 2.7));
    const nSide = Math.max(1, Math.floor((d - 1.4) / 3.2));
    for (let f = 0; f < nF - 1; f++) {
      const wy = groundH + f * upperH + upperH * 0.52;
      for (let i = 0; i < nFront; i++) {
        const wx = -((nFront - 1) * 2.7) / 2 + i * 2.7;
        this.addWin(g, wx, wy, zf, 'z+', this.pickPane(r, litChance), winW, winH);
      }
      for (let i = 0; i < nFront; i++) {
        const wx = -((nFront - 1) * 2.7) / 2 + i * 2.7;
        if (i === Math.floor(nFront / 2) && f < 2) continue;
        this.addWin(g, wx, wy, -zf, 'z-', this.pickPane(r, litChance), winW, winH);
      }
      for (const sx of [-1, 1]) {
        for (let i = 0; i < nSide; i++) {
          const wz = -((nSide - 1) * 3.2) / 2 + i * 3.2;
          if (i === Math.floor(nSide / 2) && f < 2) continue;
          this.addWin(g, sx * (w / 2), wy, wz, sx > 0 ? 'x+' : 'x-', this.pickPane(r, litChance), winW, winH);
        }
      }
      this.box(g, trimMat, 0, groundH + f * upperH - 0.02, 0, w + 0.1, 0.14, d + 0.1, 1.5);
    }
    // Fire escape on the front
    if (opts.fireEscape ?? r() < 0.32) {
      const fx = (r() < 0.5 ? -1 : 1) * w * 0.16;
      for (let f = 0; f < nF - 1; f++) {
        const fy = groundH + f * upperH + 0.08;
        this.box(g, m.iron, fx, fy, zf + 0.42, 2.3, 0.07, 0.82, 1);
        this.box(g, m.iron, fx, fy + 0.92, zf + 0.82, 2.3, 0.06, 0.06, 1);
        for (const bx of [-1.12, -0.56, 0, 0.56, 1.12]) this.box(g, m.iron, fx + bx, fy + 0.48, zf + 0.82, 0.05, 0.88, 0.05, 1);
        if (f < nF - 2) {
          for (const bx of [-0.5, 0.5]) this.box(g, m.iron, fx + bx, fy + upperH * 0.5, zf + 0.5, 0.06, upperH, 0.06, 1);
          for (let s = 1; s < 5; s++) this.box(g, m.iron, fx - 0.5, fy + (upperH * s) / 5, zf + 0.5, 1.0, 0.05, 0.05, 1);
        }
      }
    }

    this.colLocal(g, 0, 0, w + 0.14, d + 0.14, 0.06, h + 0.6);
    if (opts.register !== false) this.registerCorners(g, w, d, h + 0.8);
    return g;
  }

  private fillMidriseRow(
    x0: number,
    x1: number,
    zFront: number,
    rot: number,
    depth: number,
    hMin: number,
    hMax: number,
    cfg: {
      skip?: Array<[number, number]>;
      seed?: number;
      walls?: THREE.Material[];
      minW?: number;
      maxW?: number;
      gap?: number;
      litChance?: number;
      fireEscape?: boolean;
      shopSigns?: boolean;
    } = {}
  ): THREE.Group[] {
    const m = this.mats;
    const r = this.rnd(cfg.seed ?? Math.round(x0 * 19 + x1 * 23 + zFront * 41 + rot * 7 + 77));
    const walls = cfg.walls ?? [m.brickRed, m.brickDark, m.limestone, m.stuccoTan, m.stoneDark, m.concrete];
    const awn = [m.awningRed, m.awningGreen, m.awningViolet, m.awningCream];
    const names = ['KESSLER & CO.', 'OPTICS', 'HABERDASHERY', 'BAKERY', 'FINE SHOES', 'BOOKS', 'RECORDS', 'TAILOR', 'DRUGS', 'FABRICS', 'JEWELERS', 'CAFE', 'TOYS', 'CAMERAS', 'FLORIST', 'HARDWARE', 'STATIONERY', 'LUGGAGE', 'RADIOS', 'WATCHES'];
    const segs: Array<[number, number]> = [];
    let cur = x0;
    for (const [a, b] of [...(cfg.skip ?? [])].sort((p, q) => p[0] - q[0])) {
      if (a > cur) segs.push([cur, Math.min(a, x1)]);
      cur = Math.max(cur, b);
    }
    if (cur < x1) segs.push([cur, x1]);
    const out: THREE.Group[] = [];
    let idx = 0;
    for (const [sa, sb] of segs) {
      const len = sb - sa;
      if (len < 6) continue;
      const minW = cfg.minW ?? 8.8, maxW = cfg.maxW ?? 14.0;
      const gap = cfg.gap ?? 0.34;
      const n = Math.max(1, Math.round(len / ((minW + maxW) / 2 + gap)));
      const weights: number[] = [];
      let tw = 0;
      for (let i = 0; i < n; i++) {
        const wgt = 0.8 + r() * 0.45;
        weights.push(wgt);
        tw += wgt;
      }
      const usable = len - gap * (n - 1);
      let cx = sa;
      for (let i = 0; i < n; i++) {
        const w = (usable * weights[i]) / tw;
        const h = hMin + (hMax - hMin) * r();
        const zc = rot === 0 ? zFront - depth / 2 : zFront + depth / 2;
        out.push(
          this.makeMidrise(cx + w / 2, zc, rot, w, depth, h, {
            wall: walls[(r() * walls.length) | 0],
            seed: (r() * 0x7fffffff) | 0,
            awning: r() < 0.62 ? awn[(r() * awn.length) | 0] : undefined,
            signText: cfg.shopSigns !== false && r() < 0.72 ? names[(idx++ + Math.floor(r() * 5)) % names.length] : undefined,
            litChance: cfg.litChance ?? 0.34,
            fireEscape: cfg.fireEscape === false ? false : r() < 0.42,
          })
        );
        cx += w + gap;
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // VESPER DINER (midtown, faces Vesper Ave). Center (-18.65, 165.3), rot +PI/2:
  // local +Z -> world +X (front at x = -12.9), local +X -> world -Z.
  // -------------------------------------------------------------------------
  private buildDiner(): void {
    const m = this.mats;
    const g = this.grp(-18.65, 165.3, Math.PI / 2);
    const w = 13.0, d = 11.5, hw = w / 2, hd = d / 2, t = 0.45;
    const top = 5.5;

    // Base slab (top 0.08) + threshold step (top 0.10)
    this.box(g, m.concrete, 0, -0.04, 0, w + 0.24, 0.24, d + 0.24, 2);
    this.box(g, m.concrete, 0, 0.05, hd + 0.27, 2.7, 0.1, 0.56, 1.6);
    this.box(g, m.chrome, 0, 0.03, hd + 0.56, 2.7, 0.06, 0.1, 1);

    // Shell: chrome knee walls + stucco upper walls
    for (const sx of [-1, 1]) {
      this.box(g, m.chrome, sx * (hw - t / 2), 0.75, 0, t, 1.34, d, 1.8);
      this.box(g, m.stuccoTan, sx * (hw - t / 2), 3.46, 0, t, 4.08, d, 2.4);
      this.box(g, m.awningRed, sx * (hw + 0.01), 1.56, 0, 0.04, 0.2, d + 0.02, 2);
    }
    this.box(g, m.chrome, 0, 0.75, -(hd - t / 2), w - 2 * t, 1.34, t, 1.8);
    this.box(g, m.stuccoTan, 0, 3.46, -(hd - t / 2), w - 2 * t, 4.08, t, 2.4);
    this.box(g, m.trim, 0, 1.15, -hd - 0.03, 1.2, 2.2, 0.08, 1);
    this.box(g, m.windowDark, 0, 1.72, -hd - 0.08, 0.46, 0.46, 0.03, 1);
    // Front: knee walls either side of the open doorway, header, posts, clamped glass (< ceiling 3.23!), neon
    for (const sx of [-1, 1]) {
      this.box(g, m.chrome, sx * 3.55, 0.75, hd - t / 2, 5.0, 1.34, t, 1.8);
      this.box(g, m.chrome, sx * 1.05, 2.31, hd - t / 2, 0.2, 1.78, 0.4, 1.2);
      this.box(g, m.chrome, sx * 3.55, 2.31, hd - t / 2, 0.14, 1.78, 0.34, 1.2);
      this.box(g, m.glass, sx * 2.32, 2.31, hd - 0.23, 2.34, 1.78, 0.04, 1);
      this.box(g, m.chrome, sx * 2.3, 3.16, hd - 0.19, 2.46, 0.07, 0.1, 1);
    }
    this.box(g, m.stuccoTan, 0, 4.35, hd - t / 2, 12.1, 2.3, t, 2.4);
    this.box(g, m.neonPink, 0, 3.34, hd + 0.04, 12.1, 0.06, 0.06, 1);
    // Hanging neon cleanly inside the window opening below the 3.23 ceiling
    this.signPlate(g, 'diner_open', 'OPEN', { bg: '#241322', fg: '#ff9ed6', accent: '#ff7fc0', w: 256, h: 96 }, -2.3, 2.66, hd - 0.63, 1.35, 0.46, 0.06);
    this.signPlate(g, 'diner_eat', 'EAT', { bg: '#241322', fg: '#ffe1a8', accent: '#ffc47f', w: 256, h: 96 }, 2.3, 2.66, hd - 0.63, 1.05, 0.46, 0.06);
    for (const sx of [-2.3, 2.3]) for (const dz of [-0.45, 0.45]) this.box(g, m.iron, sx + dz, 3.04, hd - 0.63, 0.02, 0.30, 0.02, 1);

    // Roof, parapet, rooftop sign
    this.box(g, m.trim, 0, 5.62, 0, w + 0.5, 0.3, d + 0.5, 1.8);
    this.box(g, m.roof, 0, 5.95, 0, w - 0.6, 0.62, d - 0.6, 2);
    for (const sx of [-3.2, 3.2]) {
      this.box(g, m.iron, sx, 6.55, 4.55, 0.14, 1.3, 0.14, 1);
      this.box(g, m.iron, sx, 6.2, 4.2, 0.09, 0.09, 0.95, 1);
    }
    this.signPlate(g, 'diner', 'VESPER DINER', { bg: '#241322', fg: '#ffe0f0', accent: '#e78fc0', w: 768, h: 128 }, 0, 7.0, 4.63, 8.8, 1.15, 0.14);
    this.box(g, m.neonPink, 0, 7.68, 4.57, 9.0, 0.07, 0.07, 1);
    this.box(g, m.neonPink, 0, 6.32, 4.57, 9.0, 0.07, 0.07, 1);
    for (const sx of [-5.75, 5.75]) {
      this.box(g, m.stuccoTan, sx, 6.35, 4.95, 0.62, 1.5, 0.62, 1.4);
      this.box(g, m.chrome, sx, 7.14, 4.95, 0.74, 0.12, 0.74, 1);
    }

    // Interior shell
    this.box(g, m.intWhite, 0, 3.3, 0, 12.1, 0.14, 10.6, 2.5); // ceiling at 3.23
    for (const sx of [-1, 1]) this.box(g, m.intWallRose, sx * 6.03, 1.665, 0, 0.04, 3.13, 10.6, 2);
    this.box(g, m.intWallRose, 0, 1.665, -5.28, 12.1, 3.13, 0.04, 2);
    this.box(g, m.intWallRose, 0, 3.77, 5.3, 12.1, 1.08, 0.04, 2);
    for (const sx of [-1, 1]) this.box(g, m.woodDoor, sx * 6.0, 0.24, 0, 0.06, 0.26, 10.6, 1.2); // odd baseboard read
    // Checker floor tiles (top 0.10)
    for (let ix = 0; ix < 13; ix++) {
      for (let iz = 0; iz < 12; iz++) {
        const tx = -5.4 + ix * 0.9;
        const tz = -4.95 + iz * 0.9;
        this.box(g, (ix + iz) % 2 === 0 ? m.intTileLight : m.intTileDark, tx, 0.09, tz, 0.9, 0.02, 0.9, 1);
      }
    }

    // Counter + back bar (right side of the room)
    this.box(g, m.intShadow, 4.2, 0.14, -1.2, 0.86, 0.1, 6.7, 1);
    this.box(g, m.chrome, 4.2, 0.6, -1.2, 0.95, 0.94, 6.8, 1.6);
    this.box(g, m.intWhite, 4.15, 1.11, -1.2, 1.12, 0.08, 6.95, 1.4);
    this.box(g, m.chrome, 3.575, 1.1, -1.2, 0.07, 0.14, 6.97, 1);
    this.box(g, m.wood, 5.62, 0.56, -1.2, 0.7, 0.92, 7.2, 1.4);
    this.box(g, m.intWhite, 5.62, 1.06, -1.2, 0.78, 0.07, 7.3, 1.2);
    this.box(g, m.glass, 5.98, 2.15, -1.2, 0.04, 1.5, 6.6, 1);
    this.box(g, m.wood, 5.82, 1.52, -1.2, 0.34, 0.05, 7.0, 1.2);
    this.box(g, m.wood, 5.82, 2.02, -1.2, 0.34, 0.05, 7.0, 1.2);
    for (const cz of [-4.3, -3.6, -2.8, -2.0, 1.1, 1.8]) {
      this.cyl(g, m.intWhite, 5.82, 1.68, cz, 0.075, 0.065, 0.24, 8);
      this.cyl(g, m.intWhite, 5.82, 1.9, cz, 0.075, 0.075, 0.045, 8);
    }
    for (const cz of [-0.9, -0.5, 0.33]) this.cyl(g, m.windowDark, 5.82, 1.68, cz, 0.055, 0.045, 0.16, 8);
    this.box(g, m.chrome, 5.8, 1.78, 0.95, 0.26, 0.5, 0.26, 1);
    this.cyl(g, m.chrome, 5.8, 2.1, 0.95, 0.1, 0.12, 0.28, 8);
    // Counter-top items
    this.cyl(g, m.intProp, 4.4, 1.19, 0.9, 0.2, 0.2, 0.07, 10);
    this.cyl(g, m.glass, 4.4, 1.33, 0.9, 0.01, 0.24, 0.24, 10);
    for (const cz of [-3.6, -2.2, -0.6, 0.2]) {
      this.box(g, m.chrome, 3.95, 1.27, cz, 0.24, 0.16, 0.16, 1);
      this.cyl(g, m.neonRed, 4.42, 1.28, cz + 0.2, 0.04, 0.052, 0.2, 8);
      this.cyl(g, m.awningCream, 4.42, 1.3, cz - 0.22, 0.04, 0.05, 0.2, 8);
    }
    { const plates: Array<[number, THREE.Material]> = [[-4.3, m.intWhite], [-1.4, m.intWhite], [1.0, m.intProp]]; for (const [pz, pm] of plates) this.cyl(g, pm, 4.15, 1.17, pz, 0.16, 0.12, 0.04, 10); }
    // --- Interactive 1950s Diner Coffee Brewer (on the counter at x=4.22, z=-2.95) ---
    {
      const cxC = 4.24, czC = -2.95, baseY = 1.15;
      // Chrome housing + upper brew head + warmer hotplate
      this.box(g, m.chrome, cxC + 0.18, baseY + 0.24, czC, 0.24, 0.48, 0.34, 1);
      this.box(g, m.chrome, cxC + 0.04, baseY + 0.44, czC, 0.36, 0.10, 0.34, 1);
      this.cyl(g, m.trim, cxC - 0.02, baseY + 0.02, czC, 0.12, 0.13, 0.04, 10);
      // Brew indicator LED
      this.coffeeLedMat = new THREE.MeshBasicMaterial({ color: 0x3b2614 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.045), this.coffeeLedMat);
      led.position.set(cxC + 0.06, baseY + 0.44, czC + 0.175);
      led.frustumCulled = false;
      g.add(led);
      // Glass coffee carafe + rising dark roast liquid inside
      const carafeGlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.11, 0.24, 12),
        new THREE.MeshStandardMaterial({ color: 0xd0dce6, transparent: true, opacity: 0.34, roughness: 0.12, depthWrite: false })
      );
      carafeGlass.position.set(cxC - 0.02, baseY + 0.16, czC);
      carafeGlass.frustumCulled = false;
      g.add(carafeGlass);
      const coffeeFillMat = new THREE.MeshStandardMaterial({ color: 0x261208, roughness: 0.22 });
      const coffeeFill = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.098, 0.18, 12), coffeeFillMat);
      coffeeFill.position.set(cxC - 0.02, baseY + 0.06, czC);
      coffeeFill.scale.set(1, 0.08, 1);
      coffeeFill.frustumCulled = false;
      g.add(coffeeFill);
      this.coffeeCarafeFill = coffeeFill;
      // Ceramic coffee mug ready beside the brewer (appears full & steaming when brewed!)
      const mugG = new THREE.Group();
      mugG.position.set(cxC - 0.18, baseY, czC + 0.36);
      const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.056, 0.13, 10), m.intWhite);
      mugBody.position.y = 0.065;
      const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.01, 6, 10), m.intWhite);
      mugHandle.position.set(0.06, 0.068, 0);
      const mugLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.054, 0.015, 10), coffeeFillMat);
      mugLiquid.position.y = 0.122;
      mugG.add(mugBody, mugHandle, mugLiquid);
      mugG.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.frustumCulled = false;
      });
      mugG.visible = false;
      g.add(mugG);
      this.coffeeMugGroup = mugG;
      // Rising steam puffs above the brewer/mug
      const steamMat = new THREE.MeshBasicMaterial({ color: 0xe6e0d8, transparent: true, opacity: 0.36, depthWrite: false });
      for (let i = 0; i < 4; i++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.032 + i * 0.008, 6, 5), steamMat.clone());
        puff.position.set(cxC - 0.16, baseY + 0.18 + i * 0.09, czC + 0.36);
        puff.visible = false;
        puff.frustumCulled = false;
        puff.userData.phase = i * 1.55;
        puff.userData.baseX = cxC - 0.16;
        puff.userData.baseY = baseY + 0.16;
        puff.userData.baseZ = czC + 0.36;
        g.add(puff);
        this.coffeeSteamPuffs.push(puff);
      }
      this.coffeeInteractable = this.addInteractable(
        'diner_coffee',
        'E · BREW COFFEE',
        this.local(g, cxC - 0.05, baseY + 0.25, czC + 0.12),
        [0.85, 0.72, 0.95],
        2.7,
        'diner_coffee_brew',
        {
          repeatable: true,
          onUse: (item) => {
            if (this.coffeeState === 'idle') {
              this.coffeeState = 'brewing';
              this.coffeeTimer = 0;
              item.label = 'BREWING COFFEE...';
            } else if (this.coffeeState === 'ready') {
              this.coffeeState = 'idle';
              this.coffeeTimer = 0;
              this.coffeeCupsDrunk++;
              if (this.coffeeMugGroup) this.coffeeMugGroup.visible = false;
              if (this.coffeeCarafeFill) this.coffeeCarafeFill.scale.y = 0.08;
              if (this.coffeeLedMat) this.coffeeLedMat.color.setHex(0x3b2614);
              for (const p of this.coffeeSteamPuffs) p.visible = false;
              item.label = 'E · BREW ANOTHER CUP';
              this.fire(`diner_coffee_drink_${Math.min(5, this.coffeeCupsDrunk)}`, this.local(g, cxC, baseY + 0.3, czC));
            }
          },
        }
      );
    }
    // Interactive Cash Register (press E to pop drawer with KA-CHING!)
    this.box(g, m.chrome, 4.15, 1.35, 1.7, 0.46, 0.38, 0.42, 1);
    this.box(g, m.brass, 4.15, 1.58, 1.55, 0.4, 0.12, 0.24, 1);
    for (let k = 0; k < 4; k++) this.box(g, m.trim, 4.02 + (k % 2) * 0.2, 1.3, 1.86, 0.08, 0.04, 0.06, 1);
    {
      const drawer = new THREE.Group();
      drawer.position.set(4.15, 1.20, 1.7);
      const tray = this.box(drawer, m.brass, 0, 0, 0, 0.42, 0.08, 0.38, 1);
      const bills = this.box(drawer, m.intWallCream, 0, 0.045, 0, 0.26, 0.025, 0.18, 1);
      tray.frustumCulled = false;
      bills.frustumCulled = false;
      g.add(drawer);
      this.registerDrawer = drawer;
      this.addInteractable('diner_register', 'E · CASH REGISTER', this.local(g, 4.15, 1.38, 1.7), [0.65, 0.65, 0.65], 2.6, 'diner_register', {
        repeatable: true,
        onUse: () => {
          this.registerOpen = !this.registerOpen;
        },
      });
    }
    // Stools
    for (let i = 0; i < 6; i++) {
      const sz = -4.15 + i * 1.1;
      this.cyl(g, m.chrome, 3.05, 0.16, sz, 0.19, 0.24, 0.1, 10);
      this.cyl(g, m.chrome, 3.05, 0.5, sz, 0.055, 0.055, 0.66, 8);
      this.cyl(g, m.chrome, 3.05, 0.34, sz, 0.17, 0.17, 0.035, 10);
      this.cyl(g, m.vinylRed, 3.05, 0.86, sz, 0.24, 0.2, 0.11, 10);
    }

    // Booths (left side, against the north-west wall — cleanly back-to-back with zero backrest overlap/Z-fighting!)
    for (const bz of [-4.1, -1.9, 0.3, 2.5]) {
      this.box(g, m.intProp, -4.55, 0.8, bz, 1.1, 0.07, 0.86, 1.2);
      this.box(g, m.chrome, -4.55, 0.46, bz, 0.18, 0.7, 0.18, 1);
      this.box(g, m.chrome, -4.55, 0.13, bz, 0.6, 0.06, 0.6, 1);
      for (const s of [-1, 1]) {
        this.box(g, m.wood, -4.55, 0.28, bz + s * 0.72, 1.82, 0.34, 0.44, 1.2);
        this.box(g, m.vinylRed, -4.55, 0.5, bz + s * 0.72, 1.85, 0.14, 0.48, 1.4);
        this.box(g, m.vinylRed, -4.55, 1.05, bz + s * 1.01, 1.85, 1.05, 0.14, 1.4);
        this.box(g, m.chrome, -4.55, 1.6, bz + s * 1.01, 1.87, 0.05, 0.16, 1);
      }
      this.cyl(g, m.neonRed, -4.4, 0.89, bz, 0.04, 0.05, 0.18, 8);
      this.box(g, m.chrome, -4.55, 0.87, bz, 0.2, 0.14, 0.12, 1);
      this.cyl(g, m.intWhite, -4.78, 0.85, bz - 0.18, 0.14, 0.11, 0.02, 10);
      this.cyl(g, m.intWhite, -4.78, 0.85, bz + 0.18, 0.14, 0.11, 0.02, 10);
      this.box(g, m.chrome, -5.97, 1.45, bz + 0.5, 0.08, 0.26, 0.34, 1);
      this.box(g, m.neonPink, -5.92, 1.45, bz + 0.5, 0.03, 0.12, 0.2, 1);
      this.colLocal(g, -4.55, bz, 2.0, 2.2, 0.06, 1.35);
    }

    // Interactive Jukebox near the front-right corner (lights up & cycles warped 1954 diner tunes!)
    this.box(g, m.wood, 5.65, 0.72, 4.1, 0.72, 1.36, 0.95, 1.3);
    const jukeTop = this.cyl(g, m.wood, 5.65, 1.4, 4.1, 0.36, 0.36, 0.72, 12);
    jukeTop.rotation.z = Math.PI / 2;
    this.jukeboxArchMat = new THREE.MeshBasicMaterial({ color: 0x6a3c58 });
    const jukeArch = this.box(g, this.jukeboxArchMat, 5.275, 1.08, 4.1, 0.03, 0.5, 0.6, 1);
    jukeArch.frustumCulled = false;
    this.box(g, m.windowAmber, 5.26, 1.16, 4.1, 0.02, 0.26, 0.44, 1);
    this.box(g, m.intShadow, 5.275, 0.5, 4.1, 0.03, 0.42, 0.66, 1);
    for (const by of [0.38, 0.62]) this.box(g, m.chrome, 5.26, by, 4.1, 0.025, 0.035, 0.7, 1);
    this.addInteractable('diner_jukebox', 'E · JUKEBOX', this.local(g, 5.55, 1.15, 4.1), [0.95, 1.55, 1.15], 2.8, 'diner_jukebox', {
      repeatable: true,
      onUse: () => {
        this.jukeboxPlaying = 12.0;
      },
    });

    // Kitchen door, menu boards, wall clock
    this.box(g, m.woodDoor, 1.4, 1.2, -5.245, 1.12, 2.2, 0.07, 1.2);
    this.box(g, m.windowDark, 1.4, 1.72, -5.2, 0.44, 0.44, 0.03, 1);
    this.box(g, m.brass, 0.95, 1.1, -5.19, 0.14, 0.05, 0.06, 1);
    for (const mx of [-4.4, -1.75]) {
      this.box(g, m.trim, mx, 2.55, -5.25, 2.5, 0.86, 0.05, 1);
      this.box(g, m.intWhite, mx, 2.55, -5.22, 2.3, 0.68, 0.03, 1);
    }
    const clock = this.cyl(g, m.intWhite, -0.1, 2.62, -5.25, 0.3, 0.3, 0.06, 14);
    clock.rotation.x = Math.PI / 2;
    const hand1 = this.box(g, m.trim, -0.1, 2.67, -5.2, 0.04, 0.22, 0.02, 1);
    hand1.position.set(-0.06, 2.67, -5.2);
    hand1.rotation.z = -0.6;
    this.box(g, m.trim, 0.02, 2.62, -5.2, 0.2, 0.04, 0.02, 1);

    // Pendant lamps over the counter
    for (const pz of [-4.2, -2.6, -1.0, 0.6, 2.2]) {
      this.box(g, m.iron, 4.1, 2.82, pz, 0.035, 0.82, 0.035, 1);
      this.cyl(g, m.intWhite, 4.1, 2.38, pz, 0.07, 0.26, 0.2, 10);
      this.box(g, m.lampGlow, 4.1, 2.31, pz, 0.13, 0.1, 0.13, 1);
    }

    // Lights (trimmed to 2 to stay cleanly within lightBudget)
    this.light(g, 1.4, 2.55, -0.6, 0xffd6c4, 3.6, 14, 1.6);
    this.light(g, 0, 3.8, 7.2, 0xd47ca8, 3.4, 12, 1.6);

    // Colliders
    for (const sx of [-1, 1]) this.colLocal(g, sx * (hw - t / 2), 0, t, d, 0.06, 5.7);
    this.colLocal(g, 0, -(hd - t / 2), w - 2 * t, t, 0.06, 5.7);
    for (const sx of [-1, 1]) this.colLocal(g, sx * 3.55, hd - t / 2, 5.0, t, 0.06, 5.7);
    this.colLocal(g, 4.15, -1.2, 1.15, 7.0, 0.06, 1.16);
    this.colLocal(g, 5.62, -1.2, 0.78, 7.3, 0.06, 1.1);
    this.colLocal(g, 3.05, -1.4, 0.62, 7.0, 0.06, 0.92);
    this.colLocal(g, 5.65, 4.1, 0.8, 1.0, 0.06, 1.8);

    this.registerCorners(g, w, d, top + 0.8);
    this.addEnterableLocal(g, -6.0, 6.0, -5.2, 6.3);
    this.addEnterableLocal(g, -6.0, 6.0, -5.2, 4.25, 'diner');
    this.addInteractable('diner_menu', 'E · MENU', this.local(g, 3.0, 1.25, -0.4), [1.3, 1.2, 2.8], 3.0, 'diner_menu');
  }

  // -------------------------------------------------------------------------
  // ORPHEUM CINEMA (midtown, faces Vesper Ave). Center (19.65, 159.8) rot -PI/2:
  // local +Z -> world -X (front at x = 12.9), local +X -> world +Z.
  // Enterable lobby with a blank marquee, ticket booth, candy counter & dead doors.
  // -------------------------------------------------------------------------
  private buildCinema(): void {
    const m = this.mats;
    const g = this.grp(19.65, 159.8, -Math.PI / 2);
    const w = 10.0, d = 13.5, hw = w / 2, hd = d / 2, h = 11.5, t = 0.4;

    // Foundation slab (top 0.08) + exterior-only perimeter plinth strips (NEVER cutting through the enterable lobby!)
    this.box(g, m.concrete, 0, -0.02, 0, w + 0.2, 0.2, d + 0.2, 2.5);
    this.box(g, m.stoneDark, 0, 0.4, -2.075, w + 0.14, 0.8, 9.45, 2.2); // rear auditorium plinth only
    for (const sx of [-1, 1]) {
      this.box(g, m.stoneDark, sx * (hw + 0.04), 0.4, 4.675, 0.12, 0.8, 4.2, 2.2);
      this.box(g, m.stoneDark, sx * 3.12, 0.4, hd + 0.04, 3.85, 0.8, 0.12, 2.2);
    }

    // Main auditorium block (behind the lobby) + upper front facade block
    this.box(g, m.brickDark, 0, 5.79, -2.075, w, 11.42, 9.35, 2.8);
    this.box(g, m.limestone, 0, 7.7, 4.675, w, 7.6, 4.15, 2.6);
    // Roof cornice + parapet
    this.box(g, m.trim, 0, 11.55, 0, w + 0.45, 0.3, d + 0.4, 1.8);
    this.box(g, m.roof, 0, 11.95, -0.3, w - 0.8, 0.5, d - 1.3, 2);

    // Lobby perimeter walls (y 0.08..3.9)
    const zf = hd; // 6.75
    for (const sx of [-1, 1]) {
      this.box(g, m.limestone, sx * (hw - 0.2), 1.99, 4.675, 0.4, 3.82, 4.15, 2.4);
      this.box(g, m.limestone, sx * 3.075, 1.99, zf - 0.2, 3.85, 3.82, t, 2.4);
    }
    this.box(g, m.limestone, 0, 1.99, 2.8, 9.2, 3.82, 0.4, 2.4);
    this.box(g, m.limestone, 0, 3.325, zf - 0.2, 2.3, 1.15, t, 2.4);

    // Upper facade: fins, frieze, parapet pediment
    for (const fx of [-4.15, -2.08, 2.08, 4.15]) {
      this.box(g, m.limestone, fx, 7.65, zf + 0.1, 0.62, 7.5, 0.4, 2.2);
      this.box(g, fx === -2.08 || fx === 4.15 ? m.neonPink : m.neonViolet, fx, 7.55, zf + 0.31, 0.11, 6.1, 0.05, 1);
    }
    this.box(g, m.limestone, 0, 11.78, zf - 0.12, w + 0.4, 0.5, 0.7, 2);
    this.box(g, m.limestone, 0, 12.34, zf - 0.15, 4.0, 1.2, 0.62, 2);
    this.box(g, m.limestone, 0, 13.04, zf - 0.15, 2.0, 0.62, 0.56, 2);
    this.box(g, m.trim, 0, 10.05, zf + 0.03, 7.6, 1.2, 0.14, 1.6);
    this.signPlate(g, 'orpheum', 'ORPHEUM', { bg: '#1a1524', fg: '#f0dcff', accent: '#b995e6', w: 768, h: 128 }, 0, 10.05, zf + 0.105, 7.0, 0.95, 0.1);

    // Marquee canopy projecting over the sidewalk
    const mz = zf + 1.2; // 7.95
    this.box(g, m.trim, 0, 4.55, mz, 9.0, 1.1, 2.5, 1.8);
    this.box(g, m.trim, 0, 4.55, mz + 1.22, 8.0, 1.0, 0.08, 1.4);
    this.box(g, m.intWhite, 0, 4.55, mz + 1.27, 7.5, 0.72, 0.03, 1);
    // blank letter tiles (no letters remain)
    for (let i = 0; i < 9; i++) this.box(g, m.intProp, -2.9 + i * 0.725, 4.62, mz + 1.29, 0.32, 0.2, 0.02, 1);
    for (let i = 0; i < 6; i++) this.box(g, m.intProp, -2.2 + i * 0.88, 4.38, mz + 1.29, 0.32, 0.16, 0.02, 1);
    this.box(g, m.neonPink, 0, 5.12, mz + 1.25, 9.0, 0.07, 0.07, 1);
    for (const sx of [-4.5, 4.5]) this.box(g, m.neonPink, sx, 5.12, mz, 0.07, 0.07, 2.5, 1);
    for (let i = 0; i < 9; i++) {
      for (const bz of [mz - 0.5, mz + 0.55]) this.box(g, m.lampGlow, -4.0 + i, 3.98, bz, 0.24, 0.05, 0.24, 1);
    }
    // Poster cases either side of the entrance
    for (const sx of [-3.05, 3.05]) {
      this.box(g, m.trim, sx, 1.95, zf + 0.04, 1.38, 2.04, 0.1, 1.6);
      this.box(g, m.intWallCream, sx, 1.95, zf + 0.1, 1.14, 1.76, 0.03, 1);
      this.box(g, m.intProp, sx, 2.45, zf + 0.125, 0.86, 0.3, 0.02, 1);
      this.box(g, m.intShadow, sx, 1.35, zf + 0.125, 0.72, 0.56, 0.02, 1);
      this.box(g, m.brass, sx, 0.98, zf + 0.11, 0.4, 0.06, 0.03, 1);
    }
    // Entrance: open double doors pivoted cleanly from their jambs (±1.15, zf - 0.2) into the lobby!
    for (const sx of [-1, 1]) {
      this.box(g, m.trim, sx * 1.16, 1.42, zf - 0.2, 0.18, 2.66, t + 0.1, 1);
      const hinge = new THREE.Group();
      hinge.position.set(sx * 1.15, 0, zf - 0.2);
      hinge.rotation.y = -sx * 1.05;
      g.add(hinge);
      this.box(hinge, m.woodDoor, -sx * 0.54, 1.36, 0, 1.08, 2.52, 0.08, 1.4);
      this.box(hinge, m.brass, -sx * 0.92, 1.28, 0.06, 0.06, 0.28, 0.05, 1);
    }
    this.box(g, m.trim, 0, 2.84, zf - 0.2, 2.5, 0.18, t + 0.1, 1);
    // Lobby threshold mat
    this.box(g, m.intCarpet, 0, 0.10, zf - 0.05, 2.2, 0.03, 0.6, 1.6);

    // Lobby interior linings & ceiling
    for (const sx of [-1, 1]) {
      this.box(g, m.intWallRose, sx * 4.58, 1.995, 4.675, 0.04, 3.79, 4.15, 2);
      this.box(g, m.trim, sx * 4.55, 0.22, 4.675, 0.05, 0.24, 4.1, 1.2);
    }
    this.box(g, m.intWallRose, 0, 1.995, 3.02, 9.2, 3.79, 0.04, 2);
    for (const sx of [-3.075, 3.075]) this.box(g, m.intWallRose, sx, 1.995, zf - 0.42, 3.85, 3.79, 0.04, 2);
    this.box(g, m.intWallRose, 0, 3.32, zf - 0.42, 2.3, 1.15, 0.04, 2);
    this.box(g, m.intWhite, 0, 3.97, 4.68, 9.2, 0.12, 3.5, 2.4); // ceiling underside 3.91
    this.box(g, m.intCarpet, 0, 0.095, 4.72, 9.2, 0.02, 3.3, 1.6);
    // Dark double doors to the auditorium (never open)
    for (const dx of [-2.55, 2.55]) {
      this.box(g, m.trim, dx, 1.42, 3.03, 2.26, 2.72, 0.1, 1.6);
      this.box(g, m.woodDoor, dx, 1.36, 3.08, 1.9, 2.5, 0.09, 1.6);
      this.box(g, m.trim, dx, 1.36, 3.13, 0.05, 2.42, 0.03, 1);
      this.box(g, m.brass, dx, 1.36, 3.14, 1.66, 0.07, 0.06, 1);
      this.box(g, m.windowDark, dx, 1.98, 3.135, 0.86, 0.3, 0.03, 1);
      this.box(g, m.intWhite, dx, 2.45, 3.135, 0.34, 0.2, 0.03, 1);
    }
    // Ticket booth
    this.box(g, m.wood, 0, 0.55, 4.75, 2.5, 0.9, 1.8, 1.6);
    this.box(g, m.wood, 0, 1.55, 4.75, 2.4, 1.15, 1.7, 1.6);
    this.box(g, m.brass, 0, 2.14, 4.75, 2.46, 0.08, 1.76, 1.2);
    for (const sx of [-0.95, 0.95]) this.box(g, m.glass, sx, 2.44, 4.55, 0.42, 0.56, 0.04, 1);
    this.box(g, m.glass, 0, 2.44, 4.0, 1.9, 0.56, 0.04, 1);
    for (const sx of [-0.68, 0.68]) this.box(g, m.brass, sx, 2.44, 4.56, 0.06, 0.6, 0.06, 1);
    this.box(g, m.brass, 0, 2.76, 4.56, 1.4, 0.06, 0.06, 1);
    this.box(g, m.brass, 0, 2.16, 4.74, 2.5, 0.07, 1.8, 1.2);
    this.box(g, m.intWhite, 0, 2.66, 4.75, 2.46, 0.1, 1.76, 1.4);
    this.box(g, m.brass, 1.18, 1.76, 5.58, 0.34, 0.06, 0.05, 1); // brass ticket slot bar
    this.box(g, m.intWhite, 0, 1.98, 4.2, 0.3, 0.18, 0.02, 1);
    // Candy counter (right wall)
    this.box(g, m.wood, 3.75, 0.55, 4.4, 1.0, 0.9, 2.4, 1.4);
    this.box(g, m.intWhite, 3.75, 1.03, 4.4, 1.04, 0.06, 2.44, 1.2);
    this.box(g, m.glass, 3.75, 1.24, 4.4, 0.96, 0.36, 2.3, 1);
    this.box(g, m.intProp, 3.75, 1.12, 4.4, 0.8, 0.05, 2.1, 1);
    this.box(g, m.chrome, 3.8, 1.56, 5.15, 0.56, 0.5, 0.56, 1);
    this.box(g, m.glass, 3.8, 1.66, 5.15, 0.42, 0.32, 0.42, 1);
    this.box(g, m.windowAmber, 3.8, 1.6, 5.15, 0.46, 0.2, 0.44, 1);
    // Bouncing popcorn kernels inside the lobby popcorn kettle!
    {
      const kernMat = new THREE.MeshStandardMaterial({ color: 0xf4e8c0, roughness: 0.78 });
      for (let k = 0; k < 10; k++) {
        const km = new THREE.Mesh(new THREE.SphereGeometry(0.028, 5, 4), kernMat);
        const kx = 3.8 + ((k % 3) - 1) * 0.09;
        const kz = 5.15 + (Math.floor(k / 3) - 1.5) * 0.07;
        km.position.set(kx, 1.56, kz);
        km.userData.baseY = 1.56;
        km.userData.phase = k * 1.17;
        km.frustumCulled = false;
        g.add(km);
        this.popcornKernels.push(km);
      }
      this.addInteractable('cinema_popcorn', 'E · POPCORN MACHINE', this.local(g, 3.8, 1.55, 5.15), [0.85, 0.9, 0.85], 2.7, 'cinema_popcorn', {
        repeatable: true,
        onUse: () => {
          this.popcornActive = 6.0;
        },
      });
    }
    // Waiting bench (left wall)
    this.box(g, m.wood, -3.92, 0.5, 4.5, 0.62, 0.1, 2.6, 1.2);
    this.box(g, m.wood, -4.28, 0.86, 4.5, 0.08, 0.62, 2.6, 1.2);
    for (const bz of [3.4, 5.6]) this.box(g, m.iron, -3.95, 0.26, bz, 0.5, 0.44, 0.09, 1);
    // Globe lights + sconces
    for (const [gx, gz] of [[-1.9, 5.7], [1.9, 5.7], [-1.9, 3.9], [1.9, 3.9]] as Array<[number, number]>) {
      this.box(g, m.iron, gx, 3.7, gz, 0.04, 0.4, 0.04, 1);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), m.lampGlow);
      globe.position.set(gx, 3.45, gz);
      g.add(globe);
    }
    for (const sx of [-4.5, 4.5]) this.box(g, m.lampGlow, sx, 2.3, 4.5, 0.09, 0.32, 0.14, 1);

    // Lights
    this.light(g, 0, 3.2, 4.7, 0xe8c4b0, 3.4, 12, 1.6);
    this.light(g, 0, 4.35, 8.35, 0xc97ca8, 3.6, 13, 1.6);

    // Colliders
    this.colLocal(g, 0, -2.075, w, 9.35, 0.06, 11.6);
    for (const sx of [-1, 1]) {
      this.colLocal(g, sx * (hw - 0.2), 4.675, 0.4, 4.15, 0.06, 4.0);
      this.colLocal(g, sx * 3.075, zf - 0.2, 3.85, t, 0.06, 4.0);
    }
    this.colLocal(g, 0, 2.8, 9.2, 0.4, 0.06, 4.0);
    this.colLocal(g, 0, 4.75, 2.56, 1.86, 0.06, 2.95);
    this.colLocal(g, 3.75, 4.4, 1.06, 2.5, 0.06, 1.42);
    this.colLocal(g, -4.05, 4.5, 0.62, 2.68, 0.06, 0.95);

    this.registerCorners(g, w, d, h + 0.8);
    this.addEnterableLocal(g, -4.6, 4.6, 3.0, zf + 0.25);
    this.addEnterableLocal(g, -4.6, 4.6, 3.06, 6.15, 'cinema_lobby');
    this.addInteractable('marquee', 'E · MARQUEE', this.local(g, 0, 3.0, 8.75), [1.5, 1.7, 5.2], 3.6, 'marquee');
  }

  // -------------------------------------------------------------------------
  // VESPER TV & RADIO (midtown, faces Foundry Row). Center (35.2, 168.6), rot 0.
  // Deep glass vitrine + protruding display bay full of dead and flickering TVs.
  // -------------------------------------------------------------------------
  private buildTvShop(): void {
    const m = this.mats;
    const g = this.grp(35.2, 168.6, 0);
    const w = 15.8, d = 10.8, hw = w / 2, hd = d / 2, zf = hd, h = 13.6;
    const wall = m.brickDark;
    const pr = this.rnd(8811);

    // Foundation
    this.box(g, m.concrete, 0, -0.02, 0, w + 0.2, 0.2, d + 0.2, 2.5);
    this.box(g, m.stoneDark, 0, 0.45, 0, w + 0.14, 0.86, d + 0.14, 2.2);

    // Main body (behind the shop-front recess) + upper front facade above the vitrine
    this.box(g, wall, 0, 0.8 + (h - 0.8) / 2, -0.75, w, h - 0.8, 9.3, 2.8);
    this.box(g, wall, 0, (4.15 + h) / 2, 4.65, w, h - 4.15, 1.5, 2.8);
    // Ground-floor facade pieces around the recess (recess: x -5.9..5.9, y 0.9..3.3, z 3.9..5.4)
    for (const sx of [-1, 1]) this.box(g, wall, sx * 6.9, (0.8 + 4.15) / 2, 4.65, 2.0, 3.35, 1.5, 2.8);
    this.box(g, m.stoneDark, 0, 0.48, 4.65, 11.8, 0.84, 1.5, 1.8);
    this.box(g, wall, 0, 3.725, 4.65, 11.8, 0.85, 1.5, 2.8);

    // Recess linings
    this.box(g, m.intFloor, 0, 0.945, 4.65, 11.8, 0.03, 1.44, 1.6);
    this.box(g, m.intWallCream, 0, 2.09, 3.95, 11.8, 2.38, 0.06, 2);
    for (const sx of [-1, 1]) this.box(g, m.intWallRose, sx * 5.87, 2.09, 4.65, 0.05, 2.38, 1.5, 2);
    this.box(g, m.intWhite, 0, 3.27, 4.65, 11.8, 0.05, 1.5, 2);
    // Shelf dividing the two rows of televisions
    this.box(g, m.wood, 0, 2.12, 4.45, 11.7, 0.07, 0.72, 1.4);
    // Vitrine glass + mullions
    this.box(g, m.glass, 0, 2.1, 5.45, 11.76, 2.36, 0.05, 1);
    for (const mx of [-1.95, 1.95]) this.box(g, m.trim, mx, 2.1, 5.48, 0.09, 2.4, 0.08, 1);
    this.box(g, m.trim, 0, 3.29, 5.48, 11.8, 0.1, 0.1, 1);
    this.box(g, m.brass, 0, 0.93, 5.5, 11.8, 0.07, 0.14, 1);

    // Televisions inside the vitrine
    let flickN = 0;
    const seedR = this.rnd(90210);
    const addTv = (px: number, py: number, pz: number, s: number, mode: 'dark' | 'lit' | 'amber' | 'flick'): void => {
      this.box(g, m.wood, px, py, pz, 0.84 * s, 0.62 * s, 0.56 * s, 1.2);
      this.box(g, m.trim, px, py, pz + 0.265 * s, 0.74 * s, 0.52 * s, 0.05, 1);
      if (mode === 'flick') {
        const fm = new THREE.MeshBasicMaterial({ color: 0xc9c2d8 });
        const scr = this.box(g, fm, px - 0.05 * s, py + 0.02 * s, pz + 0.3 * s, 0.5 * s, 0.38 * s, 0.03, 1);
        scr.frustumCulled = false;
        scr.userData.flickerSeed = flickN * 1.618 + seedR() * 17;
        this.flickerPanes.push(scr);
        flickN++;
      } else {
        const sm = mode === 'lit' ? m.windowLit : mode === 'amber' ? m.windowAmber : m.windowDark;
        this.box(g, sm, px - 0.05 * s, py + 0.02 * s, pz + 0.3 * s, 0.5 * s, 0.38 * s, 0.03, 1);
      }
      // Controls and speaker grille on the right of the screen
      for (const ky of [0.1, -0.04]) this.box(g, m.brass, px + 0.27 * s, py + ky * s, pz + 0.305 * s, 0.07 * s, 0.07 * s, 0.03, 1);
      this.box(g, m.intShadow, px + 0.27 * s, py - 0.17 * s, pz + 0.305 * s, 0.15 * s, 0.12 * s, 0.03, 1);
      // Rabbit-ear antenna
      for (const a of [-0.42, 0.42]) {
        const rod = this.box(g, m.chrome, px + a * 0.26 * s, py + 0.42 * s, pz - 0.06 * s, 0.024 * s, 0.54 * s, 0.024 * s, 1);
        rod.rotation.z = a;
      }
      // Console legs
      for (const lx of [-0.34, 0.34]) this.box(g, m.wood, px + lx * s, py - 0.43 * s, pz, 0.08 * s, 0.24 * s, 0.08 * s, 1);
    };
    // Lower row (sits on the recess floor top 0.96)
    const lower: Array<[number, 'dark' | 'lit' | 'amber' | 'flick']> = [
      [-4.65, 'flick'], [-2.85, 'amber'], [0.0, 'flick'], [2.85, 'lit'], [4.65, 'dark'],
    ];
    for (const [tx, md] of lower) addTv(tx, 0.96 + 0.55 * 0.92, 4.5, 0.92, md);
    // Upper row (sits on the shelf top 2.155)
    const upper: Array<[number, 'dark' | 'lit' | 'amber' | 'flick']> = [[-3.85, 'dark'], [0.0, 'flick'], [3.85, 'amber']];
    for (const [tx, md] of upper) addTv(tx, 2.155 + 0.55 * 0.82, 4.45, 0.82, md);

    // Protruding glass display bay over the sidewalk (x -1.7..1.7, z 5.4..6.36)
    this.box(g, m.trim, 0, 0.52, 5.88, 3.52, 0.92, 1.04, 1.6);
    this.box(g, m.stoneDark, 0, 3.14, 5.88, 3.6, 0.12, 1.1, 1.6);
    this.box(g, m.intFloor, 0, 0.995, 5.88, 3.3, 0.03, 0.86, 1.4);
    this.box(g, m.intShadow, 0, 2.05, 5.44, 3.3, 2.1, 0.04, 1);
    this.box(g, m.glass, 0, 2.06, 6.34, 3.3, 2.16, 0.05, 1);
    for (const sx of [-1, 1]) {
      this.box(g, m.glass, sx * 1.68, 2.06, 5.88, 0.05, 2.16, 0.94, 1);
      for (const bz of [5.42, 6.34]) this.box(g, m.brass, sx * 1.71, 2.06, bz, 0.08, 2.2, 0.08, 1);
    }
    this.box(g, m.brass, 0, 3.2, 6.36, 3.5, 0.08, 0.08, 1);
    this.box(g, m.brass, 0, 0.98, 6.36, 3.5, 0.08, 0.08, 1);
    this.box(g, m.brass, 0, 2.06, 6.36, 0.07, 2.2, 0.07, 1);
    addTv(-0.78, 1.01 + 0.55 * 0.82, 5.88, 0.82, 'flick');
    addTv(0.78, 1.01 + 0.55 * 0.82, 5.88, 0.82, 'amber');

    // Side door on the right pier
    this.box(g, m.trim, 6.9, 1.32, 5.44, 1.34, 2.5, 0.08, 1.4);
    this.box(g, m.woodDoor, 6.9, 1.22, 5.48, 1.1, 2.3, 0.08, 1.2);
    this.box(g, m.windowDark, 6.9, 1.92, 5.53, 0.7, 0.7, 0.03, 1);
    this.box(g, m.brass, 6.45, 1.12, 5.55, 0.06, 0.2, 0.06, 1);
    this.box(g, m.windowDark, 6.9, 2.85, 5.45, 1.0, 0.32, 0.04, 1);

    // Signs
    this.box(g, m.trim, 0, 3.72, 5.44, 10.6, 0.8, 0.08, 1.6);
    this.signPlate(g, 'tvshop', 'VESPER TV & RADIO', { bg: '#17131e', fg: '#ece0ff', accent: '#9c7fe0', w: 768, h: 112 }, 0, 3.72, 5.5, 10.0, 0.66, 0.07);
    // West-facing wall sign toward Vesper Ave
    {
      this.signPlate(g, 'tv_side', 'TELEVISION · RADIO', { bg: '#17131e', fg: '#e4d4ff', accent: '#8b6ed6', w: 640, h: 96 }, -7.96, 5.4, 2.0, 5.6, 0.84, 0.08, -Math.PI / 2);
      this.box(g, m.trim, -7.93, 5.4, 2.0, 0.08, 1.04, 6.0, 1.6);
    }
    // Rooftop billboard
    const by = h + 2.7;
    for (const lx of [-3.5, 3.5]) for (const lz of [0.05, 0.75]) this.box(g, m.iron, lx, h + 1.55, lz, 0.13, 2.6, 0.13, 1);
    this.box(g, m.trim, 0, by, 0.42, 8.6, 1.62, 0.16, 1.6);
    this.signPlate(g, 'tv_roof', 'TELEVISION · RADIO · REPAIRS', { bg: '#1d1630', fg: '#f3e8ff', accent: '#a885ea', w: 1024, h: 144 }, 0, by, 0.52, 8.25, 1.32, 0.06);
    for (const lx of [-4.0, -2.0, 0, 2.0, 4.0]) this.box(g, m.lampGlow, lx, by - 0.86, 0.55, 0.16, 0.08, 0.08, 1);
    // Roof clutter: mast + tank
    this.box(g, m.iron, -5.0, h + 2.6, -2.6, 0.11, 5.0, 0.11, 1);
    for (const cy of [h + 1.6, h + 2.5, h + 3.3]) this.box(g, m.iron, -5.0, cy, -2.6, 1.4, 0.07, 0.07, 1);
    for (const [lx, lz] of [[-0.8, -4.4], [0.8, -4.4], [-0.8, -2.8], [0.8, -2.8]]) this.box(g, m.iron, 4.8 + lx, h + 1.25, lz, 0.1, 1.7, 0.1, 1);
    this.cyl(g, m.wood, 4.8, h + 3.0, -3.6, 1.05, 1.05, 1.9, 10);
    {
      const cap = new THREE.Mesh(this.roofGeo(), m.roof);
      cap.scale.set(2.4, 0.7, 2.4);
      cap.position.set(4.8, h + 3.95, -3.6);
      g.add(cap);
    }

    // Upper facade bands + windows
    for (const cy of [4.28, 8.45]) this.box(g, m.limestone, 0, cy, 0, w + 0.12, 0.24, d + 0.12, 1.8);
    this.box(g, m.limestone, 0, h - 0.08, 0, w + 0.24, 0.32, d + 0.24, 1.8);
    this.box(g, m.roof, 0, h + 0.22, 0, w - 0.5, 0.3, d - 0.5, 2);
    for (const wy of [6.3, 10.15]) {
      for (const wx of [-6.0, -3.0, 0, 3.0, 6.0]) this.addWin(g, wx, wy, zf, 'z+', this.pickPane(pr, 0.34));
      for (const [sx, face] of [[-1, 'x-'], [1, 'x+']] as Array<[number, 'x-' | 'x+']>) {
        for (const wz of [-2.4, 0.2, 2.8]) this.addWin(g, sx * hw, wy, wz, face, this.pickPane(pr, 0.3));
      }
    }
    // Rear addition so the back isn't a bare wall (faces 11th St)
    this.box(g, wall, 0, 2.4, -hd - 0.35, w - 5.2, 4.6, 0.8, 2.8);
    this.box(g, m.roof, 0, 4.78, -hd - 0.35, w - 4.8, 0.22, 0.9, 2);
    for (const bx of [-4.4, 4.4]) for (const bz of [-3.4, 3.4]) this.box(g, m.iron, bx, h + 0.6, bz, 0.38, 0.9, 0.38, 1);

    // Single eerie cold CRT glow light
    this.light(g, 0, 2.5, 5.2, 0xa89ce0, 3.6, 12, 1.6);

    // Colliders + interaction
    this.colLocal(g, 0, 0, w + 0.14, d + 0.14, 0.06, h + 0.6);
    this.colLocal(g, 0, 5.88, 3.56, 1.06, 0.06, 3.25);
    this.registerCorners(g, w, d, h + 0.9);
    this.addInteractable('tv_wall', 'E · CYCLE CHANNELS', this.local(g, 0, 2.1, 6.6), [3.5, 2.2, 0.7], 3.4, 'tv_wall', {
      repeatable: true,
      onUse: () => {
        this.tvWallChannel = (this.tvWallChannel + 1) % 4;
      },
    });
  }

  // -------------------------------------------------------------------------
  // WASH-O-MAT (midtown, faces 11th St). Center (81.4, 159.8), rot PI.
  // Hollow laundromat: checker floor, two rows of washers, stacked dryers, table.
  // -------------------------------------------------------------------------
  private buildLaundromat(): void {
    const m = this.mats;
    const g = this.grp(81.4, 159.8, Math.PI);
    const w = 12.0, d = 9.8, hw = w / 2, hd = d / 2, h = 16.5;
    const wallMat = m.brickRed, pr = this.rnd(4412);

    // Foundation & exterior-only perimeter plinth strips (NEVER solid block cutting through the enterable laundromat!)
    this.box(g, m.concrete, 0, -0.02, 0, w + 0.2, 0.2, d + 0.2, 2.5);
    for (const sx of [-1, 1]) {
      this.box(g, m.stoneDark, sx * (hw + 0.04), 0.4, 0, 0.12, 0.8, d + 0.14, 2.2);
      this.box(g, m.stoneDark, sx * 3.48, 0.4, hd + 0.04, 5.15, 0.8, 0.12, 2.2);
    }
    this.box(g, m.stoneDark, 0, 0.4, -(hd + 0.04), w + 0.14, 0.8, 0.12, 2.2);

    // Upper storeys (single block above the shop front)
    this.box(g, wallMat, 0, (3.9 + h) / 2, 0, w, h - 3.9, d, 2.8);

    // Ground-floor perimeter walls (y 0.08..3.9)
    const gy = 0.08, gh = 3.82, gc = gy + gh / 2;
    for (const sx of [-1, 1]) this.box(g, wallMat, sx * (hw - 0.2), gc, 0, 0.4, gh, d - 0.4, 2.8);
    this.box(g, wallMat, 0, gc, -(hd - 0.2), w - 0.8, gh, 0.4, 2.8);
    const zf = hd - 0.2; // front wall center z = 4.7
    // Front wall pieces around two big shop windows (x 1.15..5.25 each side) and the open door (x -0.9..0.9)
    for (const sx of [-1, 1]) {
      this.box(g, m.stoneDark, sx * 5.525, gc, zf, 0.55, gh, 0.4, 1.8); // corner pier
      this.box(g, m.stoneDark, sx * 1.025, gc, zf, 0.25, gh, 0.4, 1.8); // door jamb pier
      this.box(g, wallMat, sx * 3.2, 0.47, zf, 4.1, 0.78, 0.4, 2.4); // bulkhead
      this.box(g, wallMat, sx * 3.2, 3.55, zf, 4.1, 0.7, 0.4, 2.4); // lintel
    }
    this.box(g, wallMat, 0, 3.2, zf, 1.8, 1.4, 0.4, 2.4); // header over door

    // Window frames + glass + OPEN sign
    for (const sx of [-1, 1]) {
      this.box(g, m.trim, sx * 3.2, 2.03, zf + 0.02, 4.16, 0.1, 0.14, 1.2);
      this.box(g, m.trim, sx * 3.2, 3.21, zf + 0.02, 4.16, 0.1, 0.14, 1.2);
      for (const ex of [1.15, 5.25]) this.box(g, m.trim, sx * ex, 2.03, zf + 0.02, 0.1, 2.44, 0.14, 1.2);
      this.box(g, m.trim, sx * 3.2, 2.03, zf + 0.02, 0.08, 2.36, 0.12, 1.2);
      this.box(g, m.trim, sx * 3.2, 2.42, zf + 0.02, 4.1, 0.07, 0.12, 1.2);
      this.box(g, m.glass, sx * 3.2, 2.03, zf + 0.05, 4.0, 2.34, 0.05, 1);
    }
    this.signPlate(g, 'wash_open', 'OPEN', { bg: '#1a1420', fg: '#ffc4e6', accent: '#ff87c4', w: 256, h: 112 }, -3.2, 2.72, zf - 0.02, 1.15, 0.44, 0.05);
    this.box(g, m.trim, 0, 2.56, zf, 1.86, 0.12, 0.5, 1.2); // door header trim
    this.box(g, m.intFloor, 0, 0.085, zf, 1.8, 0.05, 0.44, 1.4);

    // Interior linings
    const ix = hw - 0.42; // inner lining plane ~5.58
    for (const sx of [-1, 1]) {
      this.box(g, m.intTileLight, sx * (ix - 0.02), 0.7, 0, 0.05, 1.2, 9.0, 1.3);
      this.box(g, m.intWallCream, sx * (ix - 0.04), 2.7, 0, 0.05, 2.0, 9.0, 2.2);
      this.box(g, m.trim, sx * (ix - 0.06), 1.32, 0, 0.07, 0.08, 9.0, 1.2);
    }
    const zb = -(hd - 0.42);
    this.box(g, m.intTileLight, 0, 0.7, zb + 0.02, 10.8, 1.2, 0.05, 1.3);
    this.box(g, m.intWallCream, 0, 2.7, zb + 0.04, 10.8, 2.0, 0.05, 2.2);
    for (const sx of [-1, 1]) {
      this.box(g, m.intTileLight, sx * 3.2, 0.7, zf - 0.22, 4.1, 1.2, 0.05, 1.3);
      this.box(g, m.intWallCream, sx * 3.2, 3.48, zf - 0.22, 4.1, 0.52, 0.05, 2.2);
      this.box(g, m.intWallCream, sx * 5.5, 0.7, zf - 0.22, 0.6, 1.2, 0.05, 1.3);
    }
    this.box(g, m.intWallCream, 0, 3.42, zf - 0.22, 1.8, 0.66, 0.05, 2.2);
    this.box(g, m.intWhite, 0, 3.88, 0, 11.1, 0.1, 9.0, 2.4); // ceiling underside 3.83
    // Checkerboard floor (base top 0.10, dark tiles top 0.108)
    this.box(g, m.intTileLight, 0, 0.085, 0, 11.1, 0.03, 9.0, 1.4);
    for (let ix3 = 0; ix3 < 12; ix3++) {
      for (let iz3 = 0; iz3 < 10; iz3++) {
        if ((ix3 + iz3) % 2 === 0) continue;
        const tx = -5.5 + 0.46 + ix3 * 0.92, tz = -4.5 + 0.45 + iz3 * 0.9;
        this.box(g, m.intTileDark, tx, 0.125, tz, 0.84, 0.012, 0.82, 1);
      }
    }

    // ---- Washer rows along both side walls ----
    const washerDoor = (wx: number, wy: number, wz: number, side: 'x+' | 'x-', s = 1): void => {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.275 * s, 0.275 * s, 0.07, 14), m.chrome);
      ring.rotation.z = Math.PI / 2;
      ring.position.set(wx + (side === 'x+' ? 0.05 : -0.05), wy, wz);
      g.add(ring);
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.21 * s, 0.21 * s, 0.075, 14), m.windowDark);
      glass.rotation.z = Math.PI / 2;
      glass.position.set(wx + (side === 'x+' ? 0.065 : -0.065), wy, wz);
      g.add(glass);
    };
    const wx0 = hw - 1.05; // 4.95
    for (const sx of [-1, 1]) {
      const side: 'x+' | 'x-' = sx < 0 ? 'x+' : 'x-';
      const wx = sx * wx0;
      for (let i = 0; i < 7; i++) {
        const wz = -3.3 + i * 0.9;
        this.box(g, m.intWhite, wx, 0.75, wz, 0.86, 1.3, 0.8, 1.4);
        this.box(g, m.trim, wx, 1.43, wz, 0.9, 0.09, 0.84, 1.4);
        // Face INTO the aisle (- sx *) instead of into the exterior wall!
        this.box(g, m.trim, wx - sx * 0.42, 1.24, wz, 0.06, 0.26, 0.72, 1.2);
        for (const kz of [-0.22, 0.22]) this.box(g, m.brass, wx - sx * 0.46, 1.24, wz + kz, 0.05, 0.09, 0.09, 1);
        const lamp = (i + (sx < 0 ? 0 : 2)) % 4 === 0 ? m.neonRed : (i + (sx < 0 ? 0 : 1)) % 3 === 0 ? m.windowLit : m.trim;
        this.box(g, lamp, wx - sx * 0.455, 1.24, wz, 0.04, 0.07, 0.1, 1);
        washerDoor(wx - sx * 0.435, 0.74, wz, side);
        this.box(g, m.trim, wx - sx * 0.47, 0.56, wz, 0.04, 0.07, 0.3, 1);
        // Make washer #3 on the left row interactive with a spinning drum & tumbling mystery boot inside!
        if (sx < 0 && i === 3) {
          const drum = new THREE.Group();
          drum.position.set(wx + 0.48, 0.74, wz);
          const boot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.18), m.rubber);
          boot.position.set(0.01, 0.09, 0.02);
          const sock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.12), m.neonPink);
          sock.position.set(0.01, -0.09, -0.04);
          drum.add(boot, sock);
          drum.traverse((c) => {
            if ((c as THREE.Mesh).isMesh) c.frustumCulled = false;
          });
          g.add(drum);
          this.washerDrum = drum;
          this.addInteractable('laundromat_washer', 'E · START WASHER', this.local(g, wx + 0.55, 0.86, wz), [0.9, 1.2, 0.9], 2.7, 'laundromat_washer', {
            repeatable: true,
            onUse: () => {
              this.washerSpin = 10.0;
            },
          });
        }
      }
    }

    // ---- Stacked dryers along the back wall ----
    for (let i = 0; i < 5; i++) {
      const dx = -3.3 + i * 1.65;
      for (let row = 0; row < 2; row++) {
        const dy = row === 0 ? 0.87 : 2.42;
        this.box(g, m.intProp, dx, dy, -3.97, 1.56, 1.46, 0.92, 1.6);
        this.box(g, m.trim, dx, dy + 0.68, -3.81, 1.6, 0.1, 0.3, 1.2);
        this.box(g, m.intShadow, dx, dy - 0.12, -3.5, 1.22, 0.86, 0.06, 1);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.055, 6, 14), m.chrome);
        ring.position.set(dx, dy - 0.12, -3.47);
        g.add(ring);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 14), m.windowDark);
        hub.rotation.x = Math.PI / 2;
        hub.position.set(dx, dy - 0.12, -3.48);
        g.add(hub);
        this.box(g, m.brass, dx + 0.55, dy + 0.5, -3.49, 0.1, 0.1, 0.04, 1);
        this.box(g, m.brass, dx - 0.55, dy + 0.5, -3.49, 0.1, 0.1, 0.04, 1);
      }
    }

    // ---- Folding table in the middle ----
    const tx = 0, tz = 0.9;
    this.box(g, m.wood, tx, 0.92, tz, 2.6, 0.09, 1.2, 1.4);
    this.box(g, m.intWhite, tx, 0.975, tz, 2.44, 0.02, 1.04, 1.4);
    for (const lx of [-1.15, 1.15]) for (const lz of [-0.48, 0.48]) this.box(g, m.iron, tx + lx, 0.5, tz + lz, 0.08, 0.82, 0.08, 1);
    const cols2 = [m.intProp, m.intWallCream, m.intWallRose, m.awningCream, m.intWhite];
    for (let i = 0; i < 3; i++) {
      for (let k = 0; k < 3; k++) this.box(g, cols2[(i + k) % cols2.length], tx - 0.8 + i * 0.72, 1.0 + k * 0.08, tz - 0.22 + (i % 2) * 0.3, 0.52, 0.07, 0.4, 1);
    }
    for (let i = 0; i < 2; i++) this.box(g, m.trim, tx + 0.62, 1.04 + i * 0.22, tz + 0.33, 0.56, 0.2, 0.38, 1);
    // Laundry baskets on the floor
    for (const [bx, bz] of [[-1.85, 1.5], [1.9, 0.25], [-0.3, 1.75]] as Array<[number, number]>) {
      this.box(g, m.awningCream, bx, 0.36, bz, 0.62, 0.5, 0.46, 1.2);
      this.box(g, m.trim, bx, 0.61, bz, 0.68, 0.05, 0.52, 1.2);
      this.box(g, m.intWallCream, bx, 0.66, bz, 0.5, 0.12, 0.36, 1.2);
    }

    // ---- Waiting nook (front-left: low table + two chairs) ----
    const addChair = (cx: number, cz: number, ry: number): void => {
      const c = new THREE.Group();
      c.position.set(cx, 0, cz);
      c.rotation.y = ry;
      g.add(c);
      this.box(c, m.vinylRed, 0, 0.55, 0, 0.52, 0.1, 0.5, 1.2);
      this.box(c, m.vinylRed, 0, 0.9, -0.23, 0.52, 0.58, 0.09, 1.2);
      for (const lx of [-0.21, 0.21]) for (const lz of [-0.2, 0.2]) this.box(c, m.iron, lx, 0.32, lz, 0.05, 0.5, 0.05, 1);
    };
    const nookX = -2.95, nookZ = 3.35;
    this.box(g, m.wood, nookX, 0.52, nookZ, 1.15, 0.07, 0.68, 1.4);
    for (const lx of [-0.46, 0.46]) for (const lz of [-0.24, 0.24]) this.box(g, m.iron, nookX + lx, 0.29, nookZ + lz, 0.06, 0.46, 0.06, 1);
    for (let i = 0; i < 3; i++) this.box(g, cols2[i], nookX - 0.32 + i * 0.32, 0.6, nookZ + 0.02, 0.26, 0.06, 0.36, 1);
    addChair(-1.92, 3.3, -Math.PI / 2);
    addChair(-4.0, 3.3, Math.PI / 2);
    // Three chairs against the front-right wall
    addChair(1.9, 3.95, Math.PI);
    addChair(2.62, 3.95, Math.PI);
    addChair(3.34, 3.95, Math.PI);

    // ---- Vending machine (left, near door) + change machine (right, near door) ----
    this.box(g, m.chrome, -5.05, 0.95, 3.3, 0.86, 1.7, 0.82, 1.4);
    this.box(g, m.intShadow, -4.6, 1.35, 3.3, 0.05, 0.95, 0.58, 1);
    this.box(g, m.windowLit, -4.57, 1.72, 3.3, 0.04, 0.14, 0.46, 1);
    for (let i = 0; i < 4; i++) this.box(g, i % 2 ? m.windowAmber : m.neonRed, -4.565, 1.5 - i * 0.1, 3.3, 0.035, 0.06, 0.4, 1);
    this.box(g, m.trim, -4.6, 0.7, 3.3, 0.05, 0.24, 0.56, 1);
    this.box(g, m.trim, -5.05, 1.84, 3.3, 0.92, 0.08, 0.88, 1.4);
    // Change machine
    this.box(g, m.awningCream, 5.05, 0.95, 3.25, 0.84, 1.68, 0.82, 1.4);
    this.box(g, m.brass, 4.61, 1.42, 3.25, 0.05, 0.62, 0.56, 1.2);
    this.box(g, m.windowAmber, 4.585, 1.55, 3.25, 0.035, 0.14, 0.36, 1);
    this.box(g, m.trim, 4.59, 1.2, 3.25, 0.04, 0.2, 0.4, 1);
    this.box(g, m.trim, 5.05, 1.83, 3.25, 0.9, 0.08, 0.88, 1.4);
    this.signPlate(g, 'wash_change', 'CHANGE', { bg: '#2a2a1a', fg: '#ffe9b0', accent: '#c9a45e', w: 256, h: 80 }, 4.6, 2.6, 3.25, 0.7, 0.24, 0.05);

    // Clock above the door, facing into the shop
    {
      const cl = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 16), m.intWhite);
      cl.rotation.x = Math.PI / 2;
      cl.position.set(0, 3.14, zf - 0.32);
      g.add(cl);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 6, 16), m.trim);
      rim.position.set(0, 3.14, zf - 0.29);
      g.add(rim);
      const h1 = this.box(g, m.trim, 0.0, 3.2, zf - 0.27, 0.03, 0.16, 0.02, 1);
      h1.rotation.z = 0.5;
      const h2 = this.box(g, m.trim, 0.07, 3.14, zf - 0.27, 0.03, 0.22, 0.02, 1);
      h2.rotation.z = -1.2;
    }

    // Ceiling fluorescents + single overhead PointLight
    for (const [lx, lz] of [[-2.8, 1.0], [2.8, 1.0], [0, -2.6]] as Array<[number, number]>) {
      this.box(g, m.trim, lx, 3.8, lz, 2.2, 0.06, 0.36, 1.2);
      this.box(g, m.intWhite, lx, 3.765, lz, 2.0, 0.03, 0.26, 1);
    }
    this.light(g, 0, 3.45, 0.4, 0xc4d4f0, 4.4, 15, 1.5);

    // Upper facade trim, windows, roof
    for (const cy of [4.3, 12.2]) this.box(g, m.limestone, 0, cy, 0, w + 0.12, 0.22, d + 0.12, 1.8);
    this.box(g, m.limestone, 0, h - 0.1, 0, w + 0.3, 0.3, d + 0.3, 1.8);
    this.box(g, m.roof, 0, h + 0.16, 0, w - 0.6, 0.32, d - 0.6, 2);
    for (const wy of [5.6, 8.7, 11.8, 14.85]) {
      for (const wx of [-4.6, -2.3, 0, 2.3, 4.6]) this.addWin(g, wx, wy, hd, 'z+', this.pickPane(pr, 0.3));
      for (const [sx, face] of [[-1, 'x-'], [1, 'x+']] as Array<[number, 'x-' | 'x+']>) {
        for (const wz of [-2.9, 0, 2.9]) this.addWin(g, sx * hw, wy, wz, face, this.pickPane(pr, 0.26));
      }
    }
    // Parapet + rooftop sign + water tank
    this.box(g, wallMat, 0, h + 0.62, hd - 0.18, w, 0.62, 0.3, 2.4);
    for (const sx of [-1, 1]) this.box(g, wallMat, sx * (hw - 0.15), h + 0.62, 0, 0.3, 0.62, d, 2.4);
    {
      const sy = h + 2.3;
      for (const lx of [-2.8, 2.8]) for (const lz of [3.5, 4.25]) this.box(g, m.iron, lx, h + 1.3, lz, 0.12, 1.8, 0.12, 1);
      this.box(g, m.trim, 0, sy, 3.9, 6.5, 1.5, 0.14, 1.6);
      this.signPlate(g, 'laundry_roof', 'LAUNDROMAT', { bg: '#17242b', fg: '#dcf4ff', accent: '#6ca9c4', w: 640, h: 112 }, 0, sy, 4.0, 6.2, 1.2, 0.06);
    }
    for (const [lx, lz] of [[-0.8, -3.0], [0.8, -3.0], [-0.8, -1.4], [0.8, -1.4]] as Array<[number, number]>) this.box(g, m.iron, -3.2 + lx, h + 1.3, lz, 0.1, 1.8, 0.1, 1);
    this.cyl(g, m.wood, -3.2, h + 3.1, -2.2, 1.05, 1.05, 1.9, 10);
    {
      const cap = new THREE.Mesh(this.roofGeo(), m.roof);
      cap.scale.set(2.4, 0.7, 2.4);
      cap.position.set(-3.2, h + 4.05, -2.2);
      g.add(cap);
    }
    // Front shop sign band (above the lintel)
    this.box(g, m.trim, 0, 3.58, zf + 0.22, 5.6, 0.82, 0.1, 1.6);
    this.signPlate(g, 'laundromat', 'WASH-O-MAT', { bg: '#17242b', fg: '#e2f6ff', accent: '#6ca9c4', w: 640, h: 112 }, 0, 3.58, zf + 0.29, 5.3, 0.68, 0.07);

    // Colliders
    for (const sx of [-1, 1]) {
      this.colLocal(g, sx * (hw - 0.2), 0, 0.4, d - 0.4, 0.06, 3.9);
      this.colLocal(g, sx * 3.35, zf, 4.9, 0.42, 0.06, 3.9);
      this.colLocal(g, sx * wx0, -0.6, 0.94, 6.36, 0.06, 1.48);
      this.colLocal(g, sx * 5.05, sx < 0 ? 3.3 : 3.25, 0.9, 0.86, 0.06, 1.86);
    }
    this.colLocal(g, 0, -(hd - 0.2), w - 0.8, 0.4, 0.06, 3.9);
    this.colLocal(g, 0, -3.97, 8.1, 0.95, 0.06, 3.2);
    this.colLocal(g, 0, tz, 2.62, 1.24, 0.06, 1.0);
    this.colLocal(g, nookX, nookZ, 1.2, 0.72, 0.06, 0.58);
    for (const [cx, cz] of [[-1.92, 3.3], [-4.0, 3.3], [1.9, 3.95], [2.62, 3.95], [3.34, 3.95]] as Array<[number, number]>) this.colLocal(g, cx, cz, 0.5, 0.5, 0.06, 0.92);
    for (const [bx, bz] of [[-1.85, 1.5], [1.9, 0.25], [-0.3, 1.75]] as Array<[number, number]>) this.colLocal(g, bx, bz, 0.62, 0.48, 0.06, 0.62);

    this.registerCorners(g, w, d, h + 0.9);
    this.addEnterableLocal(g, -5.5, 5.5, -4.4, 4.55, 'laundromat');
    this.addInteractable('laundromat_change', 'E · CHANGE MACHINE', this.local(g, 5.05, 1.3, 3.8), [1.0, 1.6, 1.2], 2.9, 'laundromat_change');
  }

  // =========================================================================
  // MIDTOWN DISTRICT FILL (B3: Z 154.0..173.8, between 11th St and Foundry Row)
  // =========================================================================

  private buildMidtownDistrict(): void {
    const m = this.mats;
    this.buildDiner();
    this.buildCinema();
    this.buildTvShop();
    this.buildLaundromat();

    // North rows face 11th Street (front z = 154.9, rot PI -> extends south)
    this.fillMidriseRow(-99.8, -65.2, 154.9, Math.PI, 9.2, 15.0, 21.5, { seed: 3101, fireEscape: true });
    this.fillMidriseRow(-50.8, -12.2, 154.9, Math.PI, 9.2, 15.0, 21.0, { seed: 3102, skip: [[-25.4, -12.2]], fireEscape: true });
    this.fillMidriseRow(12.2, 50.8, 154.9, Math.PI, 9.2, 15.0, 22.0, { seed: 3103, skip: [[12.2, 27.4]], fireEscape: true });
    this.fillMidriseRow(65.2, 99.8, 154.9, Math.PI, 9.2, 15.0, 21.0, { seed: 3104, skip: [[75.0, 87.8]], fireEscape: true });
    // South rows face Foundry Row (front z = 173.1, rot 0 -> extends north)
    this.fillMidriseRow(-99.8, -65.2, 173.1, 0, 9.0, 15.0, 22.0, { seed: 3105, fireEscape: true });
    this.fillMidriseRow(-50.8, -12.2, 173.1, 0, 9.0, 15.0, 21.5, { seed: 3106, skip: [[-25.4, -12.2]], fireEscape: true });
    this.fillMidriseRow(12.2, 50.8, 173.1, 0, 9.0, 15.0, 22.0, { seed: 3107, skip: [[12.2, 43.6]], fireEscape: true });
    this.fillMidriseRow(65.2, 99.8, 173.1, 0, 9.0, 15.0, 21.0, { seed: 3108, skip: [[75.0, 87.8]], fireEscape: true });

    // ---- 11th Street & Foundry Row: emissive-only side-street lamps (PointLights reserved for key Vesper intersections) ----
    for (const lx of [-92, -74, -36, -17, 17, 37, 56, 74, 92]) {
      this.addStreetLamp(lx, 152.8, Math.PI / 2, { real: false });
    }
    for (const lx of [-92, -74, -54, -36, -17, 17, 37, 56, 74, 92]) {
      this.addStreetLamp(lx, 139.25, -Math.PI / 2, { real: false });
    }
    for (const lx of [-94, -76, -38, -18, 18, 48, 66, 92]) {
      this.addStreetLamp(lx, 175.15, -Math.PI / 2, { real: false });
    }
    for (const lx of [-94, -76, -54, -36, -18, 18, 40, 56, 76, 92]) {
      this.addStreetLamp(lx, 186.75, Math.PI / 2, { real: false });
    }

    // Street trees + sparse sodium lamps on Vesper Avenue through midtown
    const r = this.rnd(3917);
    for (const sx of [-1, 1]) {
      const trees = sx < 0 ? [157.4, 172.0] : [168.9, 172.3];
      for (const tz of trees) this.addTree(sx * 10.55, tz, 0.86 + r() * 0.12, r() < 0.35 ? m.leafRust : undefined, true);
      const lamps = sx < 0 ? [156.0, 172.8] : [166.6, 172.9];
      for (const lz of lamps) this.addStreetLamp(sx * 11.55, lz, sx < 0 ? 0 : Math.PI, { real: lz === 156.0, color: 0xdba96e, intensity: 6.5 });
    }

    // Bus shelter on the east sidewalk of Vesper near the cinema (x 9.95..11.4, z 162.2..166.0)
    this.wbox(m.trim, 10.6, 2.52, 164.1, 1.55, 0.1, 3.9, 1.5);
    for (const pz of [162.35, 165.85]) for (const px of [9.95, 11.35]) this.wbox(m.iron, px, 1.3, pz, 0.09, 2.46, 0.09, 1);
    this.wbox(m.glass, 11.35, 1.4, 164.1, 0.05, 1.9, 3.3, 1);
    this.wbox(m.glass, 10.65, 1.4, 165.85, 1.36, 1.9, 0.05, 1);
    this.addBench(10.65, 164.1, -Math.PI / 2, true);
    this.wbox(m.awningViolet, 10.62, 2.6, 162.5, 1.4, 0.34, 0.08, 1);
    this.wbox(m.lampGlow, 10.6, 2.44, 164.1, 0.5, 0.05, 0.5, 1);
    this.col(11.35, 164.1, 0.16, 3.5, 0.06, 2.4);
    this.col(10.68, 165.85, 1.36, 0.14, 0.06, 2.4);

    // Sidewalk clutter
    for (const [hx, hz] of [[-65.8, 153.0], [65.8, 153.0], [-100.2, 174.6], [99.2, 174.6], [-12.6, 151.6], [50.4, 151.6]] as Array<[number, number]>) this.addHydrant(hx, hz);
    for (const [tx, tz] of [[-35.2, 152.9], [20.4, 152.9], [-64.4, 174.8], [60.2, 174.8], [95.6, 152.9], [-12.9, 175.6]] as Array<[number, number]>) this.addTrashCan(tx, tz);
    for (const [mx, mz, mr] of [[-18.0, 153.0, 0], [21.0, 153.0, Math.PI], [-62.4, 174.8, Math.PI / 2], [70.4, 152.9, -Math.PI / 2]] as Array<[number, number, number]>) this.addMailbox(mx, mz, mr);
    for (const [bx, bz, br] of [[-52.0, 175.6, Math.PI], [61.0, 175.6, Math.PI], [34.0, 152.6, 0], [-30.0, 152.6, 0]] as Array<[number, number, number]>) this.addBench(bx, bz, br, true);

    // Parked cars along 11th & Foundry curbs (kept clear of all intersections)
    const carR = this.rnd(5123);
    const carMats = [m.carTeal, m.carMaroon, m.carOchre, m.carCream];
    const rowCars = (xs: number[], z: number) => {
      for (const cx of xs) this.addCar(cx, z, Math.PI / 2 + (carR() < 0.5 ? 0 : Math.PI), carMats[(carR() * 4) | 0], true);
    };
    rowCars([-88, -70, -40, -26, 22, 36, 72, 88, 95], 149.8);
    rowCars([-90, -72, -44, -30, 24, 38, 70, 86], 142.3);
    rowCars([-86, -70, -40, -22, 22, 52, 72, 90], 184.1);
    rowCars([-90, -46, -28, 24, 56, 76, 92], 177.9);

    // Street-name signs at the Vesper intersections
    this.addSignBoard('st_11th', '11TH ST', 9.7, 3.25, 152.85, 0, 1.6, 0.34, { bg: '#18261f', fg: '#dfe9df', accent: '#6c8a7c' });
    this.addSignBoard('st_foundry', 'FOUNDRY ROW', -9.7, 3.25, 175.1, 0, 2.0, 0.34, { bg: '#1c2130', fg: '#dde3f2', accent: '#7482a8' });
    this.addSignBoard('st_11th_b', '11TH ST', -65.7, 3.25, 152.85, 0, 1.6, 0.34, { bg: '#18261f', fg: '#dfe9df', accent: '#6c8a7c' });
    this.addSignBoard('st_foundry_b', 'FOUNDRY ROW', 65.7, 3.25, 175.15, 0, 2.0, 0.34, { bg: '#1c2130', fg: '#dde3f2', accent: '#7482a8' });
  }

  // =========================================================================
  // DOWNTOWN — VESPER SQUARE (W0 / B4: X -50.8..-12.2, Z 120.6..138.0)
  // Paved square, dry fountain with a pale statue, sealed subway stairwell.
  // =========================================================================

  /**
   * Articulated porcelain shop-window mannequin striking iconic JoJo's Bizarre Adventure poses!
   * pose 0: Jotaro Kujo (dramatic forward finger-point + cap-brim hand + cool lean back)
   * pose 1: DIO "WRYYY" (extreme back-arch + hips forward + both clawed hands flung wide!)
   * pose 2: Giorno Giovanna (cocked hip + hand tugging chest/collar + opposite hand on hip!)
   * pose 3: Jonathan Joestar (hand splayed dramatically across face/eyes + opposite arm sweeping wide!)
   * pose 4: Polnareff / Killer Queen (impossible 22° sideways lean + flamboyant angled arms!)
   * pose 5: Headless Pillar Man (bodybuilder flex presenting its own detached porcelain head!)
   */
  private addMannequin(
    parent: THREE.Object3D,
    lx: number,
    lz: number,
    floorY: number,
    s: number,
    ry: number,
    tilt = 0,
    pose = 0,
    headless = false
  ): { group: THREE.Group; head: THREE.Object3D | null } {
    const m = this.mats;
    const g = new THREE.Group();
    g.position.set(lx, floorY, lz);
    g.rotation.y = ry;
    g.scale.setScalar(s);
    parent.add(g);
    const P = m.porcelain;

    // Brass pedestal base
    this.cyl(g, m.brass, 0, 0.04, 0, 0.32, 0.34, 0.08, 12);

    // Helper: articulated limb chain from shoulder/hip pivot
    const makeLimb = (
      host: THREE.Object3D,
      px: number,
      py: number,
      pz: number,
      upperLen: number,
      lowerLen: number,
      rTop: number,
      rMid: number,
      rEnd: number,
      uRot: [number, number, number],
      lRot: [number, number, number],
      handRadius = 0.06
    ) => {
      const sh = new THREE.Group();
      sh.position.set(px, py, pz);
      sh.rotation.set(uRot[0], uRot[1], uRot[2]);
      host.add(sh);
      const uMesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rMid, upperLen, 8), P);
      uMesh.position.y = -upperLen * 0.5;
      sh.add(uMesh);
      const joint = new THREE.Mesh(new THREE.SphereGeometry(rMid * 1.08, 7, 5), P);
      joint.position.y = -upperLen;
      sh.add(joint);
      const el = new THREE.Group();
      el.position.set(0, -upperLen, 0);
      el.rotation.set(lRot[0], lRot[1], lRot[2]);
      sh.add(el);
      const lMesh = new THREE.Mesh(new THREE.CylinderGeometry(rMid, rEnd, lowerLen, 8), P);
      lMesh.position.y = -lowerLen * 0.5;
      el.add(lMesh);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(handRadius, 7, 5), P);
      hand.position.y = -lowerLen;
      el.add(hand);
      return { sh, el, hand };
    };

    // Pose presets: [hipShiftX, hipShiftZ, hipRoll, torsoPitch, torsoRoll, torsoYaw, LLegU, LLegL, RLegU, RLegL, LArmU, LArmL, RArmU, RArmL, headPitch, headYaw, headRoll]
    type V3 = [number, number, number];
    const presets: Array<{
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
    }> = [
      // 0: JOTARO KUJO — dramatic lean back, right arm pointing dead ahead, left hand tipping brim!
      {
        bodyLeanZ: -0.08,
        bodyLeanX: -0.14,
        hipShiftX: -0.05,
        torsoPitch: -0.18,
        torsoRoll: -0.10,
        torsoYaw: -0.22,
        legL: [[-0.18, 0, -0.12], [0.22, 0, 0]],
        legR: [[0.14, 0, 0.14], [0.06, 0, 0]],
        armL: [[-2.05, 0.35, -0.45], [-1.35, 0, 0.35]],
        armR: [[-1.52, -0.18, 0.10], [-0.08, 0, 0]],
        head: [0.22, 0.25, -0.12],
      },
      // 1: DIO "WRYYY!" — extreme back arch, hips thrust forward, both arms flung high and wide!
      {
        bodyLeanZ: 0.0,
        bodyLeanX: -0.34,
        hipShiftX: 0.0,
        torsoPitch: -0.42,
        torsoRoll: 0.04,
        torsoYaw: 0.06,
        legL: [[-0.24, 0, -0.16], [0.46, 0, 0]],
        legR: [[-0.24, 0, 0.16], [0.46, 0, 0]],
        armL: [[-2.25, 0, -0.95], [0.75, 0, 0.55]],
        armR: [[-2.25, 0, 0.95], [0.75, 0, -0.55]],
        head: [-0.42, 0.0, 0.18],
      },
      // 2: GIORNO GIOVANNA — cocked hip, left hand pulling open collar, right hand perched on hip!
      {
        bodyLeanZ: 0.14,
        bodyLeanX: -0.06,
        hipShiftX: 0.08,
        torsoPitch: -0.10,
        torsoRoll: -0.24,
        torsoYaw: 0.28,
        legL: [[0.06, 0, -0.06], [0.05, 0, 0]],
        legR: [[-0.22, 0, 0.22], [0.34, 0, 0]],
        armL: [[-0.92, 0.45, -0.68], [-1.75, 0, 0.65]],
        armR: [[0.12, 0, 0.72], [-0.25, 0, -1.25]],
        head: [0.10, -0.32, 0.22],
      },
      // 3: JONATHAN JOESTAR — splayed hand dramatically across face, opposite arm sweeping out!
      {
        bodyLeanZ: -0.10,
        bodyLeanX: -0.08,
        hipShiftX: -0.06,
        torsoPitch: -0.12,
        torsoRoll: 0.18,
        torsoYaw: -0.24,
        legL: [[-0.16, 0, -0.14], [0.24, 0, 0]],
        legR: [[0.10, 0, 0.16], [0.08, 0, 0]],
        armL: [[-1.78, 0.55, -0.42], [-1.62, 0, 0.55]],
        armR: [[-1.35, -0.45, 0.92], [-0.35, 0, -0.25]],
        head: [0.08, 0.34, -0.18],
      },
      // 4: POLNAREFF / KILLER QUEEN — impossible flamboyant sideways lean + dramatic crossed-angle arms!
      {
        bodyLeanZ: 0.32,
        bodyLeanX: 0.06,
        hipShiftX: 0.12,
        torsoPitch: 0.05,
        torsoRoll: -0.12,
        torsoYaw: 0.35,
        legL: [[-0.12, 0, -0.24], [0.22, 0, 0]],
        legR: [[0.08, 0, 0.06], [0.10, 0, 0]],
        armL: [[-1.65, 0.65, -0.78], [-1.15, 0, 0.85]],
        armR: [[-2.45, -0.2, 0.48], [-0.62, 0, -0.45]],
        head: [-0.08, -0.38, -0.28],
      },
      // 5: HEADLESS PILLAR MAN — flexing heroically while cradling its own detached head in its right hand!
      {
        bodyLeanZ: -0.12,
        bodyLeanX: -0.15,
        hipShiftX: -0.05,
        torsoPitch: -0.22,
        torsoRoll: 0.15,
        torsoYaw: 0.16,
        legL: [[-0.22, 0, -0.20], [0.35, 0, 0]],
        legR: [[-0.10, 0, 0.22], [0.24, 0, 0]],
        armL: [[-0.45, 0, -1.25], [-1.75, 0, 0.35]],
        armR: [[-1.25, -0.25, 0.35], [-0.85, 0, 0.12]],
        head: [0, 0, 0],
      },
    ];
    const p = presets[headless ? 5 : Math.abs(pose) % 5];

    // Pelvis root
    const pelvis = new THREE.Group();
    pelvis.position.set(p.hipShiftX, 1.06, 0);
    pelvis.rotation.set(p.bodyLeanX, 0, p.bodyLeanZ);
    g.add(pelvis);

    // Legs down from pelvis
    makeLimb(pelvis, -0.12, 0.0, 0, 0.48, 0.48, 0.095, 0.072, 0.056, p.legL[0], p.legL[1], 0.075);
    makeLimb(pelvis, 0.12, 0.0, 0, 0.48, 0.48, 0.095, 0.072, 0.056, p.legR[0], p.legR[1], 0.075);

    // Hips cylinder
    this.cyl(pelvis, P, 0, 0.08, 0, 0.16, 0.19, 0.24, 10);

    // Articulated upper torso
    const torso = new THREE.Group();
    torso.position.set(0, 0.18, 0);
    torso.rotation.set(p.torsoPitch, p.torsoYaw, p.torsoRoll);
    pelvis.add(torso);
    this.cyl(torso, P, 0, 0.30, 0, 0.22, 0.14, 0.58, 10);
    this.box(torso, P, 0, 0.58, 0, 0.48, 0.11, 0.22, 1);

    // Left & Right articulated JoJo arms
    makeLimb(torso, -0.26, 0.56, 0, 0.36, 0.36, 0.062, 0.050, 0.042, p.armL[0], p.armL[1], 0.058);
    const rightArm = makeLimb(torso, 0.26, 0.56, 0, 0.36, 0.36, 0.062, 0.050, 0.042, p.armR[0], p.armR[1], 0.058);

    // Neck + head
    this.cyl(torso, P, 0, 0.70, 0, 0.062, 0.07, 0.16, 8);
    let headGroup: THREE.Object3D | null = null;
    if (headless) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.02, 10), this.voidBlackMat);
      hole.position.set(0, 0.78, 0);
      torso.add(hole);
      // Holding its own porcelain head dramatically in its outstretched hand!
      const heldHead = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 8), P);
      heldHead.scale.set(0.84, 1.14, 0.94);
      heldHead.position.set(0, -0.44, 0.04);
      rightArm.el.add(heldHead);
    } else {
      const hg = new THREE.Group();
      hg.position.set(0, 0.88, 0);
      hg.rotation.set(p.head[0], p.head[1], p.head[2] + tilt * 0.5);
      torso.add(hg);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), P);
      head.scale.set(0.84, 1.14, 0.94);
      hg.add(head);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 5), P);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, -0.005, 0.145);
      hg.add(nose);
      headGroup = hg;
    }
    return { group: g, head: headGroup };
  }

  private buildPlaza(): void {
    const m = this.mats;
    const cx = -31.5, cz = 129.0;

    // --- Paving in 4 pieces around the stairwell opening ---
    // Layers: sidewalk 0.06 -> plaza paving 0.10 -> stone paths 0.135 -> fountain disc 0.17 -> ring.
    const pave = (x0: number, x1: number, z0: number, z1: number, mat: THREE.Material = m.concrete, topY = 0.10) => {
      this.box(this.root, mat, (x0 + x1) / 2, topY - 0.02, (z0 + z1) / 2, x1 - x0, 0.04, z1 - z0, 1.8);
    };
    pave(-50.8, -21.2, 120.6, 138.0);
    pave(-17.8, -12.2, 120.6, 138.0);
    pave(-21.2, -17.8, 120.6, 123.1);
    pave(-21.2, -17.8, 128.8, 138.0);
    // Decorative stone disc + ring around the fountain
    {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.04, 28), m.stoneDark);
      disc.position.set(cx, 0.15, cz); // 0.13..0.17
      this.root.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(5.25, 0.09, 5, 28), m.limestone);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(cx, 0.175, cz);
      this.root.add(ring);
    }
    // Crossing paths from the fountain to the sidewalks
    pave(-46.6, -21.2, cz - 1.25, cz + 1.25, m.limestone, 0.135);
    pave(-17.8, -14.2, cz - 1.25, cz + 1.25, m.limestone, 0.135);
    pave(cx - 1.25, cx + 1.25, 122.6, cz - 4.6, m.limestone, 0.135);
    pave(cx - 1.25, cx + 1.25, cz + 4.6, 135.6, m.limestone, 0.135);

    // --- Dry fountain basin ---
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(3.55, 3.72, 0.62, 24), m.stoneDark);
    basin.position.set(cx, 0.37, cz); // top 0.68
    this.root.add(basin);
    const basinFloor = new THREE.Mesh(new THREE.CylinderGeometry(3.05, 3.05, 0.06, 24), m.intShadow);
    basinFloor.position.set(cx, 0.7, cz); // top 0.73
    this.root.add(basinFloor);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.17, 6, 24), m.limestone);
    lip.rotation.x = Math.PI / 2;
    lip.position.set(cx, 0.72, cz);
    this.root.add(lip);
    // dead leaves / dark debris on the dry basin floor
    const dirt = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.7, 0.045, 12), m.leafDark);
    dirt.position.set(cx + 0.2, 0.75, cz - 0.1);
    this.root.add(dirt);

    // --- Pedestal ---
    const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.42, 0.5, 12), m.limestone);
    pedBase.position.set(cx, 0.98, cz); // 0.73..1.23
    this.root.add(pedBase);
    const pedCol = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.94, 1.45, 12), m.stoneDark);
    pedCol.position.set(cx, 1.95, cz);
    this.root.add(pedCol);
    const pedCap = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.26, 2.15), m.limestone);
    pedCap.position.set(cx, 2.8, cz); // top 2.93
    this.root.add(pedCap);

    // --- Pale blank statue, arm outstretched toward Vesper Avenue (+X) ---
    const sBase = 2.93;
    const P = m.porcelain;
    const addStatue = (geo: THREE.BufferGeometry, ly: number, lx = 0, lz = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, P);
      mesh.position.set(cx + lx, sBase + ly, cz + lz);
      mesh.rotation.set(rx, ry, rz);
      this.root.add(mesh);
      return mesh;
    };
    addStatue(new THREE.CylinderGeometry(0.42, 0.86, 2.0, 10), 1.0); // long robe
    addStatue(new THREE.CylinderGeometry(0.5, 0.42, 0.95, 10), 2.44); // torso
    addStatue(new THREE.SphereGeometry(0.5, 10, 7), 2.95).scale.set(1.28, 0.56, 0.78); // shoulders
    addStatue(new THREE.CylinderGeometry(0.16, 0.13, 1.02, 8), 2.22, -0.58, 0, 0, 0, -0.1); // left arm down
    addStatue(new THREE.SphereGeometry(0.155, 8, 6), 1.71, -0.64, 0.02);
    addStatue(new THREE.CylinderGeometry(0.16, 0.13, 0.94, 8), 3.26, 0.92, 0.0, 0, 0, -1.05); // right arm pointing east
    addStatue(new THREE.SphereGeometry(0.155, 8, 6), 3.49, 1.31, 0.02);
    addStatue(new THREE.CylinderGeometry(0.17, 0.2, 0.26, 8), 3.45); // neck
    const sHead = addStatue(new THREE.SphereGeometry(0.35, 12, 9), 3.8, 0.03, 0.04, 0.1, 0.2, 0.16);
    sHead.scale.set(0.86, 1.14, 0.94);
    // Smooth wiped faceless head (no misaligned floating eyes or mouth!) matching SCP-093's eerie aesthetic

    // Basin colliders: cross strips + 4 corner blocks approximate the round wall
    this.col(cx, cz, 1.95, 7.45, 0.06, 1.3);
    this.col(cx, cz, 7.45, 1.95, 0.06, 1.3);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.col(cx + sx * 2.35, cz + sz * 2.35, 2.3, 2.3, 0.06, 1.3);

    // --- Sealed subway stairwell (x -20.9..-18.1, z 123.4..128.6) ---
    {
      const sx0 = -21.05, sx1 = -17.95, midX = -19.5;
      const zTop = 128.6, zBot = 123.4, depth = 1.51, run = 5.2;
      // Headwall (north) with tiled south face, sealed gate, station sign
      this.box(this.root, m.limestone, midX, -0.45, 123.1, 3.7, 3.4, 0.34, 2.2); // y -2.15..1.25
      this.box(this.root, m.limestone, midX, 1.32, 123.1, 3.9, 0.16, 0.54, 1.8);
      this.box(this.root, m.intTileDark, midX, 0.36, 123.275, 2.84, 1.4, 0.06, 1.2);
      this.box(this.root, m.trim, midX, 1.09, 123.29, 2.92, 0.12, 0.09, 1.2);
      this.box(this.root, m.trim, midX, -0.38, 123.29, 2.92, 0.1, 0.09, 1.2);
      this.signPlate(this.root, 'subway2', 'VESPER SQ - NO TRAINS', { bg: '#14201c', fg: '#dcebe0', accent: '#5f8075', w: 640, h: 104 }, midX, 0.7, 123.31, 2.55, 0.42, 0.06);
      // dark sealed gate at the bottom of the stairs
      this.box(this.root, m.intShadow, midX, -0.98, 123.3, 2.72, 1.14, 0.08, 1.2);
      for (const gx of [-20.62, -19.5, -18.38]) this.box(this.root, m.trim, gx, -0.98, 123.35, 0.07, 1.14, 0.05, 1);
      this.box(this.root, m.trim, midX, -0.5, 123.35, 2.78, 0.08, 0.05, 1);
      this.box(this.root, m.trim, midX, 0.09, 123.35, 2.84, 0.09, 0.06, 1);
      // Side walls of the cut (centres on the walk-zone edges; inner faces at -20.9 / -18.1)
      for (const wx of [sx0, sx1]) {
        this.box(this.root, m.concrete, wx, -1.03, 126.0, 0.3, 2.26, 5.7, 1.8); // -2.16..0.10 (flush with paving)
        this.box(this.root, m.limestone, wx, 0.125, 126.0, 0.38, 0.09, 5.8, 1.4);
        const rx = wx + (wx < midX ? 0.12 : -0.12);
        const railLen = Math.hypot(run, depth) + 0.12;
        const rail = slab(m.iron, rx, 0.275, 126.0, 0.08, 0.09, railLen, 1);
        rail.rotation.x = -Math.atan2(depth, run);
        this.root.add(rail);
        for (let i = 0; i <= 5; i++) {
          const pz = zTop - (i * run) / 5;
          const gy = 0.10 - (depth * (zTop - pz)) / run;
          this.box(this.root, m.iron, rx, gy + 0.44, pz, 0.07, 0.96, 0.07, 1);
        }
      }
      // Steps (top of step i matches the ramp at its centre)
      const nSteps = 16, stepRun = run / nSteps, rise = depth / nSteps;
      for (let i = 0; i < nSteps; i++) {
        const zc = zTop - (i + 0.5) * stepRun;
        const topY = 0.10 - rise * (i + 0.5);
        const bot = -1.78;
        this.box(this.root, m.intTileLight, midX, (topY + bot) / 2, zc, 2.76, topY - bot, stepRun + 0.012, 1.4);
        this.box(this.root, m.trim, midX, topY - 0.012, zc + stepRun / 2 - 0.035, 2.76, 0.035, 0.075, 1.2);
      }
      // Top lip bridging the opening edge + bottom landing
      this.box(this.root, m.sidewalk, midX, -0.03, 128.7, 2.8, 0.26, 0.2, 2);
      this.box(this.root, m.intTileDark, midX, -1.5, 123.36, 2.8, 0.12, 0.2, 1.2);
      // Newel posts with globe lamps at the top of the stairs
      for (const wx of [sx0, sx1]) {
        this.box(this.root, m.limestone, wx, 0.78, 128.74, 0.44, 1.36, 0.44, 1.6);
        this.box(this.root, m.limestone, wx, 1.50, 128.74, 0.54, 0.1, 0.54, 1.4);
        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.155, 10, 7), m.lampGlow);
        globe.position.set(wx, 1.70, 128.74);
        this.root.add(globe);
      }
      // Sign on the plaza-facing (north) side of the headwall
      this.addSignBoard('subway2_north', 'VESPER SQ - NO TRAINS', midX, 0.72, 122.9, Math.PI, 2.7, 0.46, { bg: '#14201c', fg: '#dcebe0', accent: '#5f8075', w: 640, h: 104 });
      // Colliders
      this.col(sx0, 126.0, 0.32, 5.76, -2.2, 1.2);
      this.col(sx1, 126.0, 0.32, 5.76, -2.2, 1.2);
      this.col(midX, 123.1, 3.9, 0.36, -2.2, 1.45);
      for (const wx of [sx0, sx1]) this.col(wx, 128.74, 0.46, 0.46, 0.06, 1.78);
      this.light(this.root, midX, 1.5, 129.2, 0x9ec4b0, 2.2, 8, 1.6);
      this.addInteractable('plaza_subway', 'E · SUBWAY SIGN', new THREE.Vector3(midX, 1.25, 128.95), [2.9, 1.7, 0.8], 3.3, 'plaza_subway');
    }

    // --- Hedge border with openings for the paths ---
    this.addHedge(-48.8, -14.4, 121.2, 122.0, 0.62, { collide: true });
    this.addHedge(-48.8, -32.8, 136.8, 137.6, 0.62, { collide: true });
    this.addHedge(-30.2, -14.4, 136.8, 137.6, 0.62, { collide: true });
    this.addHedge(-49.6, -48.8, 122.0, 127.7, 0.62, { collide: true });
    this.addHedge(-49.6, -48.8, 130.3, 136.8, 0.62, { collide: true });
    this.addHedge(-14.4, -13.6, 122.0, 127.7, 0.62, { collide: true });
    this.addHedge(-14.4, -13.6, 130.3, 136.8, 0.62, { collide: true });

    // --- Benches, trees, lamps, clutter ---
    this.addBench(cx, 123.2, 0, true);
    this.addBench(cx, 134.8, Math.PI, true);
    this.addBench(cx - 6.2, cz, Math.PI / 2, true);
    this.addBench(cx + 6.2, cz, -Math.PI / 2, true);
    const tr = this.rnd(6621);
    for (const [tx, tz] of [[-46.0, 123.4], [-46.0, 134.8], [-17.2, 121.9], [-17.2, 135.9], [-39.6, 121.7], [-23.6, 121.7], [-39.6, 136.2], [-23.6, 136.2]] as Array<[number, number]>) {
      this.addTree(tx, tz, 0.94 + tr() * 0.2, tr() < 0.4 ? m.leafRust : tr() < 0.5 ? m.leafDark : undefined, true, 0.078);
    }
    this.addStreetLamp(-43.5, 126.2, 0, { real: false });
    this.addStreetLamp(-43.5, 132.2, 0, { real: false });
    this.addStreetLamp(-17.3, 126.2, Math.PI, { real: false });
    this.addStreetLamp(-17.3, 132.2, Math.PI, { real: false });
    this.addTrashCan(cx - 2.4, 134.4);
    this.addTrashCan(-34.2, 123.2);
    this.addHydrant(-50.2, 138.9 - 0.3);
    this.light(this.root, cx + 1.6, 3.6, cz + 1.8, 0xb8a8de, 3.2, 14, 1.5);
    this.addInteractable('statue', 'E · STATUE', new THREE.Vector3(cx, 4.6, cz), [2.6, 5.2, 2.6], 8.6, 'statue');
  }

  // =========================================================================
  // DOWNTOWN — HALVORSEN'S DEPARTMENT STORE (E0 / B4, faces Vesper Ave)
  // Center (25.05, 129.4), rot -PI/2: local +Z -> world -X (front at x = 12.9).
  // Two recessed display bays of pale mannequins behind glass + dark doors.
  // =========================================================================
  private buildHalvorsen(): void {
    const m = this.mats;
    const g = this.grp(25.05, 129.4, -Math.PI / 2);
    const w = 16.6, d = 24.3, hw = w / 2, hd = d / 2, h = 22.0;
    const wall = m.limestone, trimMat = m.stoneDark;
    const pr = this.rnd(5677);

    // Foundation + plinth
    this.box(g, m.concrete, 0, -0.02, 0, w + 0.3, 0.2, d + 0.3, 2.5);
    this.box(g, trimMat, 0, 0.45, 0, w + 0.16, 0.86, d + 0.16, 2.2);

    // Main body behind the display bays (front face at local z = 10.95, y 0.8..h)
    this.box(g, wall, 0, 0.8 + (h - 0.8) / 2, -0.6, w, h - 0.8, 23.1, 2.8);
    // Front facade panel (z 10.95..12.15) around the two bays and the door
    const zc = 11.55, zt = 1.2;
    for (const sx of [-1, 1]) {
      this.box(g, wall, sx * 7.5, (0.06 + h) / 2, zc, 1.6, h - 0.06, zt, 2.8); // outer piers
      const bx = sx * 4.3;
      this.box(g, wall, bx, 0.48, zc, 4.8, 0.84, zt, 2.8); // bay sill wall
      this.box(g, wall, bx, (4.1 + h) / 2, zc, 4.8, h - 4.1, zt, 2.8); // bay lintel wall
      this.box(g, wall, sx * 1.6, 1.73, zc, 0.6, 3.34, zt, 2.8); // door side fillers
    }
    this.box(g, wall, 0, (3.4 + h) / 2, zc, 3.8, h - 3.4, zt, 2.8); // above the doors
    // Stone plinth strips on the outer piers
    for (const sx of [-1, 1]) this.box(g, trimMat, sx * 7.5, 0.5, hd + 0.06, 1.7, 0.88, 0.16, 1.8);

    // ---- Display bays ----
    for (const sx of [-1, 1]) {
      const bx = sx * 4.3;
      // linings of the 1.2m-deep recess
      this.box(g, m.intFloor, bx, 0.925, 11.55, 4.8, 0.03, 1.16, 1.4); // floor top 0.94
      this.box(g, m.intWallRose, bx, 2.5, 10.99, 4.7, 3.1, 0.05, 2); // back wall
      this.box(g, m.intWhite, bx, 4.035, 11.55, 4.8, 0.06, 1.16, 2.4); // ceiling 4.005
      for (const ex of [-1, 1]) this.box(g, m.intWallRose, bx + ex * 2.375, 2.47, 11.55, 0.05, 3.1, 1.16, 2);
      // glass + brass frame
      this.box(g, m.glass, bx, 2.5, hd + 0.02, 4.8, 3.2, 0.05, 1);
      for (const ex of [-2.42, 2.42]) this.box(g, m.brass, bx + ex, 2.5, hd + 0.06, 0.12, 3.34, 0.12, 1.2);
      this.box(g, m.brass, bx, 4.12, hd + 0.06, 4.94, 0.12, 0.12, 1.2);
      this.box(g, m.brass, bx, 0.88, hd + 0.07, 4.94, 0.14, 0.14, 1.2);
      this.box(g, m.brass, bx, 2.5, hd + 0.06, 0.07, 3.2, 0.1, 1.2);
      this.box(g, trimMat, bx, 0.42, hd + 0.07, 4.8, 0.62, 0.14, 1.8);
      // small brass corner brackets
      for (const ex of [-2.42, 2.42]) for (const ey of [1.05, 3.95]) this.box(g, m.brass, bx + ex, ey, hd + 0.07, 0.3, 0.1, 0.1, 1);
    }
    // Mannequins — stored dynamically so they subtly shift & turn toward the glass when you look away!
    const regMann = (lx: number, lz: number, s: number, ry: number, tilt: number, pose: number, headless: boolean) => {
      const res = this.addMannequin(g, lx, lz, 0.94, s, ry, tilt, pose, headless);
      if (!headless) {
        this.halvorsenMannequins.push({
          group: res.group,
          head: res.head,
          baseYaw: ry,
          targetYaw: ry,
          targetHeadYaw: 0,
          worldPos: this.local(g, lx, 2.3, lz),
        });
      }
    };
    // Bay 1 (left): Jotaro point, DIO WRYYY back-arch, Giorno collar-tug!
    regMann(-4.3 - 1.5, 11.45, 0.90, 0.18, 0.06, 0, false);
    regMann(-4.3 + 0.0, 11.46, 0.94, 0.0, 0.0, 1, false);
    regMann(-4.3 + 1.45, 11.44, 0.90, -0.28, -0.08, 2, false);
    // Bay 2 (right): Jonathan face-hand, Polnareff impossible lean, Headless Pillar Man holding its own head!
    regMann(4.3 - 1.5, 11.45, 0.92, 0.20, 0.06, 3, false);
    regMann(4.3 - 0.05, 11.46, 0.90, -0.06, 0.0, 4, false);
    regMann(4.3 + 1.4, 11.44, 0.92, -0.22, 0.0, 5, true);

    // Subtle floating violet katakana "ゴ" (menacing!) glyphs shimmering behind the JoJo display bays!
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 128, 128);
      ctx.font = 'bold 94px "MS Gothic", "Yu Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#140c1f';
      ctx.strokeText('ゴ', 64, 68);
      ctx.fillStyle = '#c88cff';
      ctx.fillText('ゴ', 64, 68);
      const goTex = new THREE.CanvasTexture(c);
      goTex.magFilter = THREE.NearestFilter;
      goTex.minFilter = THREE.NearestFilter;
      const spots: Array<[number, number, number, number]> = [
        [-5.9, 3.25, 11.2, 0.44],
        [-3.2, 3.55, 11.2, 0.36],
        [-2.4, 2.35, 11.2, 0.32],
        [2.7, 3.45, 11.2, 0.42],
        [4.9, 3.20, 11.2, 0.38],
        [6.1, 2.50, 11.2, 0.34],
      ];
      spots.forEach(([mx, my, mz, ms], idx) => {
        const sm = new THREE.MeshBasicMaterial({
          map: goTex,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const sp = new THREE.Mesh(new THREE.PlaneGeometry(ms, ms), sm);
        sp.position.set(mx, my, mz);
        sp.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.14;
        sp.userData.baseY = my;
        sp.userData.phase = idx * 1.1;
        sp.frustumCulled = false;
        g.add(sp);
        this.menacingSprites.push(sp);
      });
    }

    // ---- Dark central double doors ----
    for (const sx of [-1, 1]) {
      this.box(g, m.trim, sx * 0.66, 1.56, 11.5, 1.36, 2.96, 0.14, 1.4);
      this.box(g, m.woodDoor, sx * 0.66, 1.5, 11.58, 1.2, 2.82, 0.08, 1.4);
      this.box(g, m.woodDoor, sx * 0.66, 2.3, 11.63, 0.86, 0.86, 0.04, 1.2);
      this.box(g, m.brass, sx * 0.66, 1.42, 11.63, 1.06, 0.1, 0.05, 1.2);
      this.box(g, m.brass, sx * 0.2, 1.36, 11.66, 0.09, 0.34, 0.1, 1);
      this.box(g, m.windowDark, sx * 0.66, 3.17, 11.56, 1.2, 0.34, 0.05, 1);
    }
    this.box(g, m.trim, 0, 1.56, 11.5, 0.1, 3.0, 0.16, 1.2);
    this.box(g, m.brass, 0, 3.4, 11.56, 2.9, 0.14, 0.14, 1.2);
    for (const sx of [-1, 1]) this.box(g, m.brass, sx * 1.36, 1.75, 11.56, 0.14, 3.36, 0.14, 1.2);
    this.box(g, trimMat, 0, 0.11, 12.42, 4.4, 0.1, 0.6, 1.6); // threshold slab

    // ---- Lettering & ornament ----
    // Canopy strip above the bays
    this.box(g, trimMat, 0, 4.3, hd + 0.28, 14.6, 0.2, 0.6, 1.8);
    this.box(g, trimMat, 0, 4.16, hd + 0.52, 14.6, 0.12, 0.14, 1.8);
    // Main store sign
    this.box(g, trimMat, 0, 5.52, hd + 0.1, 13.4, 2.14, 0.14, 2);
    {
      this.signPlate(g, 'halvorsens', "HALVORSEN'S", { bg: '#1b1620', fg: '#f4e8ca', accent: '#b39a67', w: 1024, h: 160 }, 0, 5.52, hd + 0.19, 12.5, 1.58, 0.07);
    }
    // Fluted pilasters framing the bays (from the canopy up to the cornice)
    for (const px of [-7.55, -6.72, -1.86, 1.86, 6.72, 7.55]) {
      this.box(g, trimMat, px, 13.0, hd + 0.1, 0.3, 16.6, 0.22, 2);
      this.box(g, m.brass, px, 13.0, hd + 0.22, 0.06, 15.8, 0.06, 2);
    }
    // String courses
    for (const sy of [8.4, 11.8, 15.2, 18.6, 21.7]) {
      this.box(g, trimMat, 0, sy, 0, w + 0.34, 0.26, d + 0.34, 1.8);
    }

    // Upper windows: front (z = hd = 12.15) + both side faces
    for (const wy of [6.95, 10.15, 13.45, 16.85, 19.9]) {
      for (const wx of [-6.6, -4.35, 2.3, 4.55, 6.75]) {
        if (wx > 0) this.addWin(g, wx, wy, hd, 'z+', this.pickPane(pr, 0.32), 1.25, 1.95);
        else this.addWin(g, wx, wy, hd, 'z+', this.pickPane(pr, 0.32), 1.25, 1.95);
      }
      // centre windows above the doors (between pilasters 1.86)
      this.addWin(g, 0, wy, hd, 'z+', this.pickPane(pr, 0.3), 1.5, 1.95);
      for (const [sx, face] of [[-1, 'x-'], [1, 'x+']] as Array<[number, 'x-' | 'x+']>) {
        for (const wz of [-9.6, -6.4, -3.2, 0, 3.2, 6.4, 9.6]) this.addWin(g, sx * hw, wy, wz, face, this.pickPane(pr, 0.28), 1.2, 1.85);
      }
    }
    // Ground-floor side display windows (world Z faces)
    for (const [sx, face] of [[-1, 'x-'], [1, 'x+']] as Array<[number, 'x-' | 'x+']>) {
      for (const wz of [-8.0, -4.0, 0, 4.0, 8.0]) {
        this.box(g, this.pickPane(pr, 0.45), sx * (hw + 0.03), 2.35, wz, 0.06, 2.5, 2.9, 1);
        this.box(g, trimMat, sx * (hw + 0.06), 2.35, wz, 0.12, 2.8, 0.16, 1.2);
        this.box(g, trimMat, sx * (hw + 0.07), 0.92, wz, 0.16, 0.18, 3.14, 1.2);
        this.box(g, trimMat, sx * (hw + 0.07), 3.78, wz, 0.16, 0.18, 3.14, 1.2);
      }
    }

    // Roof: parapet, roof deck, water tank + vents
    this.box(g, trimMat, 0, h + 0.3, hd - 0.22, w + 0.24, 0.72, 0.44, 2);
    this.box(g, trimMat, 0, h + 0.3, -hd + 0.22, w + 0.24, 0.72, 0.44, 2);
    for (const sx of [-1, 1]) this.box(g, trimMat, sx * (hw - 0.22), h + 0.3, 0, 0.44, 0.72, d, 2);
    this.box(g, m.roof, 0, h + 0.06, 0, w - 0.6, 0.24, d - 0.6, 2);
    for (const [lx, lz] of [[-2.9, -5.0], [2.9, -5.0], [-2.9, -3.4], [2.9, -3.4]]) this.box(g, m.iron, 3.6 + lx, h + 1.5, lz, 0.12, 2.8, 0.12, 1);
    this.cyl(g, m.wood, 3.6, h + 4.0, -4.2, 1.35, 1.35, 2.4, 12);
    {
      const cap = new THREE.Mesh(this.roofGeo(), m.roof);
      cap.scale.set(3.1, 0.9, 3.1);
      cap.position.set(3.6, h + 5.65, -4.2);
      g.add(cap);
    }
    this.box(g, m.concrete, -4.2, h + 1.2, -5.8, 3.0, 2.3, 3.6, 2.2);
    this.box(g, m.trim, -4.2, h + 2.45, -5.8, 3.3, 0.24, 3.9, 1.8);
    this.box(g, m.iron, 0.4, h + 3.2, -6.6, 0.08, 6.0, 0.08, 1);
    for (const cy of [h + 3.1, h + 4.0, h + 4.8]) this.box(g, m.iron, 0.4, cy, -6.6, 1.2, 0.05, 0.05, 1);

    // Single showcase PointLight spanning both display bays
    this.light(g, 0, 3.25, 12.1, 0xd8cce8, 3.6, 13, 1.5);

    // Colliders + corners + interaction
    this.colLocal(g, 0, 0, w + 0.2, d + 0.2, 0.06, h + 0.9);
    this.registerCorners(g, w, d, h + 1);
    this.addInteractable('mannequins', 'E · MANNEQUINS', this.local(g, 0, 2.5, 12.7), [9.8, 3.3, 1.0], 4.2, 'mannequins', {
      repeatable: true,
      onUse: () => {
        this.menacingBoost = 5.5;
      },
    });
  }

  /** Ticker tower beside Halvorsen's (E0 / B4 east half) with live UV-scrolling news bands. */
  private buildTickerTower(): void {
    const m = this.mats;
    const TICKER = "  VESPER SQUARE · MERCER TRUST · HALVORSEN'S · ALL IS WELL · NO TRAINS TODAY ·  ";
    const tx = 44.3, tz = 129.4;
    this.makeTower(tx, tz, 0, 12.6, 16.6, 46.0, { wall: m.stoneDark, trimMat: m.limestone, style: 'deco', seed: 7701, litChance: 0.12 });
    const makeTickerMat = (seed: number): THREE.MeshStandardMaterial => {
      const tex = swatch(1536, 88, seed, (c, w, h) => {
        c.fillStyle = '#09120d';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#244732';
        c.fillRect(0, 4, w, 4);
        c.fillRect(0, h - 8, w, 4);
        c.fillStyle = '#9fd9ae';
        c.font = 'bold 42px Georgia, "Times New Roman", serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(TICKER, w / 2, h / 2 + 2);
      });
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      this.tickerTextures.push(tex);
      return new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.7,
        metalness: 0.08,
        emissive: new THREE.Color('#8bc99b'),
        emissiveMap: tex,
        emissiveIntensity: 0.48,
      });
    };
    const tickerMat = makeTickerMat(7709);
    // South-facing band (toward 11th St)
    this.wbox(m.trim, tx, 3.56, 137.94, 12.7, 0.8, 0.1, 1.4);
    const bandS = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.64, 0.1), tickerMat);
    bandS.position.set(tx, 3.56, 138.0);
    this.root.add(bandS);
    // East-facing band (toward the side street / parking deck)
    this.wbox(m.trim, tx + 6.5, 3.56, tz, 0.1, 0.8, 12.4, 1.4);
    const bandE = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.64, 0.1), tickerMat);
    bandE.position.set(tx + 6.58, 3.56, tz);
    bandE.rotation.y = Math.PI / 2;
    this.root.add(bandE);
    this.addInteractable('ticker', 'E · TICKER', new THREE.Vector3(tx, 3.56, 138.6), [12.4, 1.2, 1.0], 4.8, 'ticker');
  }

  /** MERCER TRUST — 56 m limestone art-deco bank tower on E0 / B5, facing 9th St and Vesper Ave. */
  private addMercerTower(): void {
    const m = this.mats;
    const cx = 31.5, cz = 96.0, w = 28, d = 22, h = 56;
    const g = this.makeTower(cx, cz, 0, w, d, h, { wall: m.limestone, trimMat: m.stoneDark, style: 'deco', seed: 8801, litChance: 0.3 });
    const hw = w / 2, hd = d / 2; // 14 x 11

    // ---- Steps up to the portal ----
    this.box(g, m.stoneDark, 0, 0.15, hd + 0.55, 8.8, 0.18, 1.1, 1.6);
    this.box(g, m.limestone, 0, 0.24, hd + 0.32, 7.6, 0.16, 0.68, 1.6);
    this.box(g, m.brass, 0, 0.335, hd + 0.32, 7.7, 0.03, 0.72, 1.6);
    this.col(cx, cz + hd + 0.62, 8.9, 1.3, 0.06, 0.36);

    // ---- Grand portal: black recess, stone frame, bronze doors, glowing sidelights & transom ----
    this.box(g, this.voidBlackMat, 0, 2.72, hd + 0.225, 6.6, 4.66, 0.08, 1);
    for (const sx of [-1, 1]) {
      this.box(g, m.stoneDark, sx * 3.72, 2.86, hd + 0.42, 0.86, 5.2, 0.76, 1.8); // portal pilaster
      this.box(g, m.limestone, sx * 3.72, 0.5, hd + 0.5, 1.04, 0.62, 0.94, 1.8); // plinth block
      this.box(g, m.stoneDark, sx * 4.28, 2.86, hd + 0.36, 0.28, 5.0, 0.56, 1.6); // outer step
      for (const fx of [-0.2, 0.2]) this.box(g, m.limestone, sx * 3.72 + fx, 2.95, hd + 0.81, 0.07, 4.2, 0.05, 1);
      // bronze lanterns either side
      this.box(g, m.brass, sx * 5.1, 3.28, hd + 0.34, 0.12, 0.1, 0.5, 1);
      this.box(g, m.brass, sx * 5.1, 2.95, hd + 0.56, 0.34, 0.44, 0.34, 1);
      this.box(g, m.lampGlow, sx * 5.1, 2.95, hd + 0.61, 0.24, 0.3, 0.26, 1);
      this.box(g, m.brass, sx * 5.1, 2.68, hd + 0.56, 0.24, 0.08, 0.24, 1);
      // bronze doors: embossed lower panel, glazed upper panel, pull bar
      this.box(g, m.brass, sx * 0.94, 2.02, hd + 0.31, 1.74, 3.25, 0.16, 1.4);
      this.box(g, m.woodDoor, sx * 0.94, 1.5, hd + 0.4, 1.3, 0.9, 0.04, 1.4);
      this.box(g, m.woodDoor, sx * 0.94, 2.72, hd + 0.4, 1.3, 0.86, 0.04, 1.4);
      this.box(g, m.chrome, sx * 1.2, 1.95, hd + 0.44, 0.07, 0.85, 0.08, 1);
      this.box(g, m.brass, sx * 0.94, 0.45, hd + 0.31, 1.86, 0.28, 0.2, 1.4);
      // fixed sidelights between the doors and pilasters
      this.box(g, m.brass, sx * 2.55, 2.02, hd + 0.31, 1.5, 3.3, 0.14, 1.4);
      this.box(g, m.windowAmber, sx * 2.55, 2.32, hd + 0.39, 1.1, 1.7, 0.04, 1);
      this.box(g, m.woodDoor, sx * 2.55, 1.02, hd + 0.39, 1.1, 1.08, 0.04, 1.4);
    }
    this.box(g, m.stoneDark, 0, 5.52, hd + 0.42, 8.7, 0.62, 0.8, 1.8); // lintel
    this.box(g, m.limestone, 0, 5.95, hd + 0.5, 9.3, 0.26, 0.96, 1.8); // cornice shelf
    this.box(g, m.brass, 0, 5.2, hd + 0.83, 8.3, 0.07, 0.05, 1);
    this.box(g, m.brass, 0, 3.74, hd + 0.31, 6.7, 0.2, 0.16, 1.4); // door head band
    this.box(g, m.brass, 0, 4.3, hd + 0.31, 6.7, 0.92, 0.14, 1.4); // transom frame
    this.box(g, m.windowAmber, 0, 4.3, hd + 0.36, 6.36, 0.7, 0.08, 1); // glowing transom
    this.box(g, m.brass, 0, 2.02, hd + 0.31, 0.07, 3.42, 0.16, 1); // meeting stile

    // ---- Signs: podium fascia + west face, rooftop on the first setback ledge (front & Vesper side) ----
    this.box(g, m.stoneDark, 0, 6.55, hd + 0.3, 11.4, 1.5, 0.18, 2);
    this.signPlate(g, 'mercer', 'MERCER TRUST', { bg: '#141020', fg: '#f3e2c2', accent: '#b08c50', w: 1024, h: 128 }, 0, 6.55, hd + 0.42, 10.8, 1.0, 0.08);
    this.box(g, m.stoneDark, -(hw + 0.26), 6.55, 0, 0.18, 1.5, 11.4, 2);
    this.signPlate(g, 'mercer_w', 'MERCER TRUST', { bg: '#141020', fg: '#f3e2c2', accent: '#b08c50', w: 1024, h: 128 }, -(hw + 0.38), 6.55, 0, 10.8, 1.0, 0.08, -Math.PI / 2);

    const sy = 37.8;
    for (const px of [-7.6, -4.6, -1.5, 1.5, 4.6, 7.6]) this.box(g, m.iron, px, sy + 1.5, hd - 0.92, 0.16, 3.0, 0.16, 1);
    this.box(g, m.iron, 0, sy + 0.55, hd - 0.88, 17.2, 0.12, 0.1, 1);
    this.box(g, m.iron, 0, sy + 2.5, hd - 0.88, 17.2, 0.12, 0.1, 1);
    this.box(g, m.stoneDark, 0, sy + 1.55, hd - 0.72, 17.8, 3.0, 0.14, 2);
    this.signPlate(g, 'mercer_roof', 'MERCER TRUST', { bg: '#120e1c', fg: '#ffe8c2', accent: '#c59a52', w: 1280, h: 176 }, 0, sy + 1.55, hd - 0.6, 17.3, 2.5, 0.1);
    for (const pz of [-6.6, -2.2, 2.2, 6.6]) this.box(g, m.iron, -(hw - 2.05), sy + 1.4, pz, 0.16, 2.8, 0.16, 1);
    this.box(g, m.stoneDark, -(hw - 2.2), sy + 1.5, 0, 0.14, 2.9, 15.4, 2);
    this.signPlate(g, 'mercer_roof_w', 'MERCER TRUST', { bg: '#120e1c', fg: '#ffe8c2', accent: '#c59a52', w: 1280, h: 176 }, -(hw - 2.32), sy + 1.5, 0, 14.9, 2.42, 0.1, -Math.PI / 2);

    // ---- Single portal lantern light + interaction ----
    this.light(g, 0, 3.2, hd + 1.2, 0xd9b07a, 3.6, 13, 1.6);
    this.addInteractable('mercer', 'E · BRASS DOORS', this.local(g, 0, 2.2, hd + 1.15), [4.4, 3.4, 1.4], 3.8, 'mercer');
  }

  /** Multi-storey concrete parking deck on E2 / B4 (open ground floor, four decks, stair core, dead cars). */
  private makeParkingDeck(): void {
    const m = this.mats;
    const g = this.grp(82.5, 129.3, 0);
    const W = 31.2, D = 16.0, hw = W / 2, hd = D / 2;
    const trimMat = m.limestone;
    const levels = [3.5, 7.0, 10.5, 14.0];

    // Decks + spandrel bands
    for (const ly of levels) {
      this.box(g, m.concrete, 0, ly - 0.17, 0, W, 0.34, D, 2.4);
      this.box(g, trimMat, 0, ly - 0.46, hd - 0.13, W + 0.1, 0.6, 0.26, 2);
      this.box(g, trimMat, 0, ly - 0.46, -hd + 0.13, W + 0.1, 0.6, 0.26, 2);
      this.box(g, trimMat, hw - 0.13, ly - 0.46, 0, 0.26, 0.6, D, 2);
      this.box(g, trimMat, -hw + 0.13, ly - 0.46, 0, 0.26, 0.6, D, 2);
      this.box(g, m.paintYellow, 0, ly - 0.14, hd + 0.02, W, 0.05, 0.03, 1);
    }

    // Columns + downstand beams, four storeys
    const colXs = [-15.25, -9.15, -3.05, 2.95, 9.05, 15.25];
    const colZs = [-7.6, -2.5, 2.6, 7.7];
    const storeys: Array<[number, number]> = [[0.06, 3.33], [3.52, 6.83], [7.02, 10.33], [10.52, 13.83]];
    for (const [ya, yb] of storeys) {
      for (const cx of colXs) {
        for (const cz of colZs) {
          if (cx > 10.0 && cz < -2.8) continue; // swallowed by the stair core
          this.box(g, m.concrete, cx, (ya + yb) / 2, cz, 0.5, yb - ya, 0.5, 1.8);
          this.box(g, m.stoneDark, cx, yb - 0.16, cz, 0.74, 0.3, 0.74, 1.6);
          if (ya < 0.1) this.colLocal(g, cx, cz, 0.62, 0.62, 0.06, 3.4);
        }
      }
      for (const cz of colZs) this.box(g, m.concrete, 0, yb - 0.12, cz, W - 0.4, 0.34, 0.42, 2.2);
    }

    // Stair / lift core (local x 10.1..15.3, z -7.3..-2.9)
    this.box(g, m.concrete, 12.7, 7.03, -5.1, 5.2, 13.94, 4.4, 2.4);
    this.box(g, trimMat, 12.7, 14.14, -5.1, 5.5, 0.28, 4.7, 1.8);
    this.box(g, m.stoneDark, 10.06, 1.3, -5.1, 0.12, 2.5, 1.5, 1.4);
    this.box(g, m.iron, 9.99, 1.26, -5.1, 0.08, 2.3, 1.24, 1.2);
    this.box(g, m.chrome, 9.94, 1.28, -4.62, 0.06, 0.1, 0.16, 1);
    this.box(g, m.windowDark, 9.98, 1.9, -5.1, 0.04, 0.5, 0.5, 1);
    this.box(g, trimMat, 12.7, 14.42, -5.1, 2.6, 0.3, 2.2, 1.6);
    this.box(g, m.iron, 12.7, 15.6, -5.1, 0.08, 2.2, 0.08, 1);
    this.box(g, m.neonRed, 12.7, 16.76, -5.1, 0.16, 0.16, 0.16, 1);
    this.signPlate(this.root, 'park_stairs', 'STAIRS', { bg: '#1d1a22', fg: '#e8dfc2', accent: '#8b7b5a', w: 256, h: 72 }, 92.55, 2.95, 124.2, 1.4, 0.36, 0.06, -Math.PI / 2);
    this.colLocal(g, 12.7, -5.1, 5.32, 4.52, 0.06, 14.4);

    // Single caged lamp under the ground deck
    this.light(g, 0.0, 3.05, 1.2, 0xb8aec8, 3.2, 16, 1.6);

    // Dead cars parked on the upper decks
    const lvCar = (lx: number, lz: number, ly: number, mat: THREE.Material) => {
      const cy = new THREE.Group();
      cy.position.set(lx, ly, lz);
      cy.rotation.y = Math.PI / 2;
      g.add(cy);
      this.box(cy, mat, 0, 0.68, 0, 1.86, 0.56, 4.45, 1.6);
      this.box(cy, mat, 0, 1.2, -0.18, 1.7, 0.54, 2.15, 1.6);
      this.box(cy, m.windowDark, 0, 1.22, 0.91, 1.46, 0.38, 0.06, 1);
      this.box(cy, m.windowDark, 0, 1.22, -1.28, 1.46, 0.38, 0.06, 1);
      this.box(cy, m.windowDark, 0.86, 1.22, -0.18, 0.06, 0.34, 1.72, 1);
      this.box(cy, m.windowDark, -0.86, 1.22, -0.18, 0.06, 0.34, 1.72, 1);
      this.box(cy, m.lampGlow, 0.62, 0.72, 2.25, 0.3, 0.18, 0.06, 1);
      this.box(cy, m.lampGlow, -0.62, 0.72, 2.25, 0.3, 0.18, 0.06, 1);
      for (const sx of [-0.92, 0.92]) for (const sz of [-1.42, 1.42]) {
        const wl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 8), m.rubber);
        wl.rotation.z = Math.PI / 2;
        wl.position.set(sx, 0.34, sz);
        cy.add(wl);
      }
    };
    const carMats = [m.carTeal, m.carMaroon, m.carOchre, m.carCream];
    const r = this.rnd(6120);
    const bays = [-12.2, -6.1, 0.05, 6.0, 12.15];
    const carZ = [5.15, 0.05, -5.05];
    for (const ly of [3.5, 7.0, 10.5]) {
      for (const lx of bays) {
        for (const lz of carZ) {
          if (lx > 10 && lz < -2.5) continue;
          if (r() < 0.48) continue;
          lvCar(lx + (r() - 0.5) * 0.5, lz, ly, carMats[(r() * 4) | 0]);
        }
      }
    }
    // Ground-floor dead cars (world coordinates, with colliders)
    this.addCar(70.3, 134.45, Math.PI / 2, m.carMaroon, true);
    this.addCar(76.4, 134.45, Math.PI / 2, m.carCream, true);
    this.addCar(88.6, 134.45, Math.PI / 2, m.carTeal, true);
    this.addCar(70.3, 124.15, Math.PI / 2, m.carOchre, true);
    this.addCar(82.5, 124.15, Math.PI / 2, m.carTeal, true);
    this.addCar(88.6, 124.15, Math.PI / 2, m.carMaroon, true);

    // Roof parapet, lift bulkhead, vents, rooftop sign facing 11th St
    for (const [px, pz, sx, sz] of [[0, hd - 0.15, W, 0.3], [0, -hd + 0.15, W, 0.3], [hw - 0.15, 0, 0.3, D], [-hw + 0.15, 0, 0.3, D]] as Array<[number, number, number, number]>) {
      this.box(g, trimMat, px, 14.36, pz, sx, 0.72, sz, 2);
    }
    this.box(g, m.concrete, -6.0, 15.2, 2.0, 5.2, 2.4, 4.2, 2.4);
    this.box(g, trimMat, -6.0, 16.46, 2.0, 5.5, 0.2, 4.5, 1.8);
    for (const vx of [-7.4, -5.0, -2.4]) this.box(g, m.iron, vx, 16.9, 2.0, 0.5, 0.7, 0.5, 1.2);
    this.box(g, m.iron, 6.2, 15.6, -2.6, 1.8, 3.2, 1.8, 1.6);
    this.cyl(g, m.iron, 6.2, 17.5, -2.6, 1.0, 1.0, 0.8, 10);
    for (const sx of [-2.6, 2.6]) this.box(g, m.iron, sx, 14.85, hd - 0.75, 0.14, 1.7, 0.14, 1);
    this.box(g, m.iron, 0, 15.6, hd - 0.75, 6.6, 0.12, 0.12, 1);
    this.box(g, trimMat, 0, 15.62, hd - 0.66, 6.7, 1.3, 0.12, 1.6);
    this.signPlate(g, 'park_fast', 'PARK FAST', { bg: '#1a1424', fg: '#ffd98a', accent: '#b98a3a', w: 768, h: 160 }, 0, 15.62, hd - 0.58, 6.3, 1.12, 0.08);

    this.registerCorners(g, W, D, 14.4);
  }

  /**
   * GRAND MERIDIAN — 58 m grand hotel on W0 / B5. Fronts Vesper Ave (local +Z -> world +X);
   * enterable checker-tiled lobby with reception desk, bell, key rack, chandeliers, twin lifts.
   */
  private buildHotel(): void {
    const m = this.mats;
    const g = this.grp(-24.8, 95.9, Math.PI / 2);
    const w = 21, d = 24, hw = w / 2, hd = d / 2; // local x -10.5..10.5, local z -12..12
    const wall = m.limestone, trimMat = m.stoneDark;
    const ix0 = -8.2, ix1 = 8.2, iz0 = -4.0, iz1 = 11.5, floorY = 0.10, ceilY = 4.68, doorHalf = 1.75, doorTop = 3.7;
    const pr = this.rnd(9301);
    const signOpts = { bg: '#261019', fg: '#ffe0b0', accent: '#c9964a', w: 1024, h: 112 };

    // ---- Foundation slab (top 0.08; lobby tile tops sit at 0.10) + door step ----
    this.box(g, m.concrete, 0, -0.03, 0, w + 0.5, 0.22, d + 0.5, 2.4);
    this.box(g, trimMat, 0, 0.05, hd + 0.34, 4.8, 0.06, 0.72, 1.6);

    // ---- Lower shell (y 0.10..4.68): rear solid block, side walls, front wall around doorway ----
    this.box(g, wall, 0, 2.39, -8.0, w, 4.58, 8.0, 2.8);
    for (const sx of [-1, 1]) this.box(g, wall, sx * 9.35, 2.39, 4.0, 2.3, 4.58, 16.0, 2.8);
    for (const sx of [-1, 1]) {
      this.box(g, wall, sx * 6.125, 2.39, 11.75, 8.75, 4.58, 0.5, 2.8);
      this.box(g, trimMat, sx * 6.125, 0.55, hd + 0.1, 8.75, 0.92, 0.22, 2); // rusticated base course either side of the door
    }
    this.box(g, wall, 0, (doorTop + ceilY) / 2, 11.75, doorHalf * 2, ceilY - doorTop, 0.5, 2.8);
    for (const sx of [-1, 1]) this.box(g, trimMat, sx * (hw + 0.1), 0.55, 0, 0.22, 0.92, d + 0.3, 2);
    this.box(g, trimMat, 0, 0.55, -hd - 0.1, w + 0.3, 0.92, 0.22, 2);

    // ---- Upper tower (y 4.68..38) ----
    this.box(g, wall, 0, (ceilY + 38) / 2, 0, w, 38 - ceilY, d, 2.8);
    this.box(g, trimMat, 0, 4.98, 0, w + 0.66, 0.42, d + 0.66, 2.2);
    this.box(g, m.brass, 0, 5.24, 0, w + 0.8, 0.08, d + 0.8, 1.2);
    // Setback 1: 17.4 x 20, y 38..49
    this.box(g, wall, 0, 43.5, 0, 17.4, 11, 20, 2.8);
    this.box(g, trimMat, 0, 38.2, 0, 17.8, 0.5, 20.4, 2.2);
    this.box(g, trimMat, 0, 49.12, 0, 17.84, 0.4, 20.44, 2.2);
    // Setback 2: 13.6 x 15.6, y 49..58
    this.box(g, wall, 0, 53.5, 0, 13.6, 9, 15.6, 2.8);
    this.box(g, trimMat, 0, 58.2, 0, 14.3, 0.6, 16.3, 2.2);
    this.box(g, m.roof, 0, 58.56, 0, 12.8, 0.2, 14.8, 2);
    // Cupola + spire
    this.cyl(g, trimMat, 0, 59.85, 0, 2.5, 2.7, 2.4, 8);
    for (const sx of [-1, 1]) this.box(g, m.windowAmber, sx * 2.42, 60.0, 0, 0.08, 1.2, 0.8, 1);
    for (const sz of [-1, 1]) this.box(g, m.windowAmber, 0, 60.0, sz * 2.42, 0.8, 1.2, 0.08, 1);
    {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(3.1, 3.4, 8), m.roof);
      cone.position.set(0, 62.85, 0);
      g.add(cone);
    }
    this.cyl(g, m.iron, 0, 67.2, 0, 0.07, 0.09, 5.4, 6);
    {
      const fin = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), m.brass);
      fin.position.set(0, 70.0, 0);
      g.add(fin);
    }

    // ---- Deco pilasters and window grids ----
    for (const sx of [-1, 1]) {
      this.box(g, trimMat, sx * 10.02, 21.4, hd + 0.12, 0.72, 33.2, 0.36, 2);
      this.box(g, trimMat, sx * 6.55, 21.4, hd + 0.1, 0.5, 33.2, 0.3, 2);
      this.box(g, trimMat, sx * (hw + 0.1), 21.4, 9.9, 0.32, 33.2, 0.72, 2);
      this.box(g, trimMat, sx * (hw + 0.1), 21.4, -9.9, 0.32, 33.2, 0.72, 2);
      this.box(g, trimMat, sx * (hw + 0.1), 21.4, 0, 0.32, 33.2, 0.62, 2);
      for (const pz of [-3.6, 3.6]) this.box(g, trimMat, sx * (hw + 0.09), 21.4, pz, 0.28, 33.2, 0.44, 2);
    }
    const rows = [7.0, 10.3, 13.6, 16.9, 20.2, 23.5, 26.8, 30.1, 33.4];
    const frontCols = [-8.55, -4.95, -1.65, 1.65, 4.95, 8.55];
    const sideCols = [-8.8, -5.3, -1.8, 1.8, 5.3, 8.8];
    for (const wy of rows) {
      for (const wx of frontCols) this.addWin(g, wx, wy, hd, 'z+', this.pickPane(pr, 0.3), 1.25, 1.95);
      for (const wz of sideCols) {
        this.addWin(g, hw, wy, wz, 'x+', this.pickPane(pr, 0.28), 1.25, 1.95);
        this.addWin(g, -hw, wy, wz, 'x-', this.pickPane(pr, 0.28), 1.25, 1.95);
      }
    }
    for (const wy of [41.4, 44.6, 47.4]) {
      for (const wx of [-6.3, -2.1, 2.1, 6.3]) this.addWin(g, wx, wy, 10.0, 'z+', this.pickPane(pr, 0.3), 1.1, 1.8);
      for (const wz of [-7.2, -2.4, 2.4, 7.2]) {
        this.addWin(g, 8.7, wy, wz, 'x+', this.pickPane(pr, 0.28), 1.1, 1.8);
        this.addWin(g, -8.7, wy, wz, 'x-', this.pickPane(pr, 0.28), 1.1, 1.8);
      }
    }
    for (const wy of [52.0, 55.2]) {
      for (const wx of [-4.4, 0, 4.4]) this.addWin(g, wx, wy, 7.8, 'z+', this.pickPane(pr, 0.3), 1.05, 1.7);
      for (const wz of [-5.0, 0, 5.0]) {
        this.addWin(g, 6.8, wy, wz, 'x+', this.pickPane(pr, 0.28), 1.05, 1.7);
        this.addWin(g, -6.8, wy, wz, 'x-', this.pickPane(pr, 0.28), 1.05, 1.7);
      }
    }

    // ---- Ground-floor display windows flanking the entrance (exterior face z = 12) ----
    for (const sx of [-1, 1]) {
      for (const wx of [3.45, 6.0, 8.35]) {
        this.box(g, trimMat, sx * wx, 2.25, hd + 0.04, 2.02, 3.24, 0.12, 1);
        this.box(g, this.pickPane(pr, 0.55), sx * wx, 2.25, hd + 0.115, 1.66, 2.86, 0.05, 1);
        this.box(g, trimMat, sx * wx, 0.7, hd + 0.17, 2.16, 0.14, 0.34, 1);
        this.box(g, m.brass, sx * wx, 3.9, hd + 0.14, 1.8, 0.06, 0.1, 1);
      }
    }

    // ---- Frieze sign between marquee and main cornice; door casing ----
    this.box(g, trimMat, 0, 4.42, hd + 0.08, 10.2, 0.64, 0.16, 2);
    this.signPlate(g, 'grand_facade', 'GRAND MERIDIAN', signOpts, 0, 4.42, hd + 0.18, 9.8, 0.52, 0.07);
    for (const sx of [-1, 1]) this.box(g, m.woodDoor, sx * 1.8, 1.9, 11.74, 0.16, 3.6, 0.6, 1.4);
    this.box(g, m.woodDoor, 0, 3.76, 11.74, 3.94, 0.14, 0.6, 1.4);

    // ---- Marquee canopy over the Vesper Ave entrance ----
    this.box(g, trimMat, 0, 3.9, 13.1, 8.9, 0.26, 2.6, 2);
    this.box(g, m.intWallCream, 0, 3.75, 13.1, 8.4, 0.05, 2.4, 2);
    this.box(g, m.brass, 0, 4.03, 14.42, 8.98, 0.09, 0.1, 1.2);
    for (const sx of [-1, 1]) this.box(g, m.brass, sx * 4.46, 4.03, 13.1, 0.1, 0.09, 2.6, 1.2);
    for (const lx of [-3.4, -1.7, 0, 1.7, 3.4]) this.box(g, m.lampGlow, lx, 3.72, 13.15, 0.36, 0.05, 0.36, 1);
    this.box(g, m.neonViolet, 0, 3.82, 14.47, 8.8, 0.05, 0.05, 1);
    for (const sx of [-1, 1]) this.box(g, m.neonViolet, sx * 4.49, 3.82, 13.1, 0.05, 0.05, 2.44, 1);
    this.box(g, trimMat, 0, 3.42, 14.38, 8.4, 0.72, 0.1, 2);
    this.signPlate(g, 'grand_marquee', 'GRAND MERIDIAN', signOpts, 0, 3.42, 14.45, 8.2, 0.58, 0.08);
    for (const sx of [-1, 1]) {
      this.box(g, m.iron, sx * 4.1, 5.15, 13.05, 0.07, 0.07, 2.35, 1);
      this.box(g, m.iron, sx * 4.1, 4.55, 14.2, 0.06, 1.26, 0.06, 1);
    }

    // ---- Vertical "HOTEL" blade near the north front corner ----
    this.box(g, trimMat, 9.58, 10.64, 13.3, 0.16, 5.62, 1.26, 1.8);
    this.box(g, m.brass, 9.58, 13.48, 13.3, 0.24, 0.14, 1.4, 1);
    this.box(g, m.brass, 9.58, 7.8, 13.3, 0.24, 0.14, 1.4, 1);
    this.box(g, m.brass, 9.58, 10.64, 13.96, 0.22, 5.82, 0.12, 1);
    this.box(g, m.brass, 9.58, 10.64, 12.64, 0.22, 5.82, 0.12, 1);
    this.box(g, m.iron, 9.58, 8.15, 12.34, 0.12, 0.12, 0.72, 1);
    this.box(g, m.iron, 9.58, 13.15, 12.34, 0.12, 0.12, 0.72, 1);
    const bladeLetters = ['H', 'O', 'T', 'E', 'L'];
    for (let i = 0; i < bladeLetters.length; i++) {
      const ly = 12.56 - i * 0.96;
      this.signPlate(g, `hotel_l${i}`, bladeLetters[i], { ...signOpts, w: 256, h: 160 }, 9.69, ly, 13.3, 1.06, 0.66, 0.05, Math.PI / 2);
      this.signPlate(g, `hotel_l${i}b`, bladeLetters[i], { ...signOpts, w: 256, h: 160 }, 9.47, ly, 13.3, 1.06, 0.66, 0.05, -Math.PI / 2);
    }

    // ---- Facade frieze high on the shaft + rooftop signs (Vesper side and 9th St side) ----
    this.box(g, trimMat, 0, 36.95, hd + 0.08, 12.0, 1.1, 0.16, 2);
    this.signPlate(g, 'grand_frieze', 'GRAND MERIDIAN', { ...signOpts, w: 1280, h: 112 }, 0, 36.95, hd + 0.18, 11.5, 0.86, 0.07);
    for (const px of [-7.6, -4.6, -1.5, 1.5, 4.6, 7.6]) this.box(g, m.iron, px, 39.55, 10.24, 0.14, 2.3, 0.14, 1);
    this.box(g, m.iron, 0, 38.95, 10.24, 16.4, 0.12, 0.1, 1);
    this.box(g, m.iron, 0, 40.35, 10.24, 16.4, 0.12, 0.1, 1);
    this.box(g, trimMat, 0, 39.62, 10.34, 16.9, 2.6, 0.12, 2);
    this.signPlate(g, 'grand_roof', 'GRAND MERIDIAN', { ...signOpts, w: 1280, h: 192 }, 0, 39.62, 10.42, 16.4, 2.26, 0.08);
    for (const pz of [-6.6, -2.2, 2.2, 6.6]) this.box(g, m.iron, -10.62, 39.55, pz, 0.14, 2.3, 0.14, 1);
    this.box(g, m.iron, -10.62, 38.95, 0, 0.1, 0.12, 14.6, 1);
    this.box(g, m.iron, -10.62, 40.35, 0, 0.1, 0.12, 14.6, 1);
    this.box(g, trimMat, -10.72, 39.62, 0, 0.12, 2.6, 14.9, 2);
    this.signPlate(g, 'grand_roof_s', 'GRAND MERIDIAN', { ...signOpts, w: 1280, h: 192 }, -10.8, 39.62, 0, 14.4, 2.26, 0.08, -Math.PI / 2);

    // ---- Shell colliders (lobby stays hollow) ----
    this.colLocal(g, 0, -8.0, w, 8.0, 0.06, 5.0);
    this.colLocal(g, -9.35, 4.0, 2.3, 16.0, 0.06, 5.0);
    this.colLocal(g, 9.35, 4.0, 2.3, 16.0, 0.06, 5.0);
    this.colLocal(g, -6.125, 11.75, 8.75, 0.5, 0.06, 5.0);
    this.colLocal(g, 6.125, 11.75, 8.75, 0.5, 0.06, 5.0);
    this.colLocal(g, 0, 11.75, 3.5, 0.5, 3.7, 4.8);
    this.colLocal(g, 0, 0, w, d, 4.68, 38);

    // ============================ LOBBY INTERIOR ============================
    // Checker floor tiles (top 0.10)
    const tileW = (ix1 - ix0) / 16, tileD = (iz1 - iz0) / 15;
    for (let ix = 0; ix < 16; ix++) {
      for (let iz = 0; iz < 15; iz++) {
        const tx = ix0 + (ix + 0.5) * tileW;
        const tz = iz0 + (iz + 0.5) * tileD;
        this.box(g, (ix + iz) % 2 === 0 ? m.intTileLight : m.intTileDark, tx, 0.09, tz, tileW, 0.02, tileD, 1);
      }
    }
    this.box(g, m.intTileDark, 0, 0.085, 11.75, 3.48, 0.03, 0.54, 1); // threshold strip in the doorway
    // Red carpet runner from the doors to the desk (top ~0.111)
    this.box(g, m.intCarpet, 0, 0.132, 6.45, 2.3, 0.016, 10.12, 1.6);
    this.box(g, m.brass, 0, 0.152, 11.42, 2.36, 0.012, 0.06, 1);
    this.box(g, m.brass, 0, 0.152, 1.46, 2.36, 0.012, 0.06, 1);

    // Wainscot (wood) + rose upper walls
    for (const sx of [-1, 1]) {
      this.box(g, m.wood, sx * 8.17, 0.78, 3.75, 0.06, 1.36, 15.5, 1.8);
      this.box(g, m.woodDoor, sx * 8.14, 1.5, 3.75, 0.14, 0.1, 15.56, 1.4);
      this.box(g, m.intWallRose, sx * 8.18, 3.07, 3.75, 0.04, 3.22, 15.5, 2.2);
      this.box(g, m.woodDoor, sx * 8.16, 2.55, 3.75, 0.06, 0.09, 15.5, 1.4);
      for (const pz of [-3.5, -1.2, 5.8, 8.0, 10.2]) this.box(g, m.woodDoor, sx * 8.135, 0.78, pz, 0.03, 1.24, 0.1, 1);
    }
    this.box(g, m.wood, 0, 0.78, -3.97, 16.4, 1.36, 0.06, 1.8);
    this.box(g, m.woodDoor, 0, 1.5, -3.94, 16.46, 0.1, 0.14, 1.4);
    this.box(g, m.intWallRose, 0, 3.07, -3.98, 16.4, 3.22, 0.04, 2.2);
    this.box(g, m.woodDoor, 0, 2.55, -3.96, 16.4, 0.09, 0.06, 1.4);
    for (const sx of [-1, 1]) {
      const cxw = sx * 4.975;
      this.box(g, m.wood, cxw, 0.78, 11.47, 6.45, 1.36, 0.06, 1.8);
      this.box(g, m.woodDoor, cxw, 1.5, 11.44, 6.5, 0.1, 0.14, 1.4);
      this.box(g, m.intWallRose, cxw, 3.07, 11.48, 6.45, 3.22, 0.04, 2.2);
    }
    this.box(g, m.intWallRose, 0, (doorTop + ceilY) / 2, 11.48, 3.5, ceilY - doorTop, 0.04, 2.2);

    // Coffered ceiling
    this.box(g, m.intWallCream, 0, ceilY + 0.025, 3.75, 16.4, 0.05, 15.5, 2.4);
    for (const bx of [-5.5, -2.75, 0, 2.75, 5.5]) this.box(g, m.wood, bx, 4.6, 3.75, 0.2, 0.16, 15.5, 1.8);
    for (const bz of [-2.9, -0.7, 1.5, 3.7, 5.9, 8.1, 10.3]) this.box(g, m.wood, 0, 4.58, bz, 16.4, 0.2, 0.2, 1.8);

    // Three brass chandeliers with warm point lights
    for (const cz of [8.6, 4.2, -0.9]) {
      this.cyl(g, m.brass, 0, 4.66, cz, 0.42, 0.42, 0.06, 10);
      this.cyl(g, m.brass, 0, 4.37, cz, 0.04, 0.04, 0.56, 6);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.045, 5, 12), m.brass);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 4.1, cz);
      g.add(ring);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 6, 5), m.lampGlow);
        bulb.position.set(Math.cos(a) * 0.58, 4.1, cz + Math.sin(a) * 0.58);
        g.add(bulb);
      }
      const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.26, 8), m.brass);
      drop.position.set(0, 3.95, cz);
      g.add(drop);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), m.lampGlow);
      orb.position.set(0, 3.76, cz);
      g.add(orb);
      if (cz === 4.2) this.light(g, 0, 3.95, cz, 0xe8c48e, 4.6, 18, 1.45);
    }
    // ---- Reception desk ----
    this.box(g, m.woodDoor, 0, 0.62, 0.9, 5.0, 1.0, 0.85, 1.8);
    this.box(g, trimMat, 0, 0.14, 0.9, 5.08, 0.1, 0.93, 1.4);
    this.box(g, m.brass, 0, 1.16, 0.9, 5.3, 0.08, 1.05, 1.6);
    this.box(g, m.brass, 0, 1.135, 0.94, 5.0, 0.03, 0.99, 1.6);
    for (const px of [-1.65, 0, 1.65]) {
      this.box(g, m.wood, px, 0.62, 1.335, 1.38, 0.72, 0.05, 1.6);
      this.box(g, m.brass, px, 1.02, 1.365, 1.46, 0.04, 0.03, 1);
      this.box(g, m.brass, px, 0.22, 1.365, 1.46, 0.04, 0.03, 1);
    }
    this.colLocal(g, 0, 0.9, 5.36, 1.1, floorY, 1.22);

    // Bell, register book, gooseneck desk lamp
    this.cyl(g, m.brass, 1.5, 1.225, 0.96, 0.19, 0.2, 0.05, 12);
    {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2), m.brass);
      dome.position.set(1.5, 1.25, 0.96);
      g.add(dome);
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.09, 8), m.chrome);
      btn.position.set(1.5, 1.43, 0.96);
      btn.frustumCulled = false;
      g.add(btn);
      this.hotelBellBtn = btn;
    }
    this.box(g, m.woodDoor, -1.1, 1.212, 1.0, 0.72, 0.024, 0.52, 1);
    this.box(g, m.intWhite, -1.1, 1.23, 1.0, 0.62, 0.03, 0.44, 1);
    this.box(g, m.brass, -0.68, 1.27, 1.04, 0.035, 0.14, 0.035, 1);
    this.cyl(g, m.brass, -2.15, 1.24, 0.95, 0.12, 0.15, 0.06, 8);
    this.cyl(g, m.brass, -2.15, 1.46, 0.95, 0.022, 0.022, 0.44, 6);
    this.box(g, m.awningGreen, -2.15, 1.7, 1.06, 0.36, 0.16, 0.3, 1);
    this.box(g, m.lampGlow, -2.15, 1.61, 1.06, 0.26, 0.03, 0.2, 1);
    this.addInteractable('hotel_bell', 'E · DESK BELL', this.local(g, 1.5, 1.32, 0.98), [0.7, 0.6, 0.7], 2.4, 'hotel_bell', {
      repeatable: true,
      onUse: () => {
        this.hotelBellBounce = 1.0;
      },
    });

    // ---- Key rack on the rear wall (local z = -3.86) ----
    this.box(g, m.woodDoor, 0, 2.62, -3.92, 5.9, 2.42, 0.1, 1.8);
    const kr = this.rnd(4471);
    for (let row = 0; row < 5; row++) {
      const cy = 1.66 + row * 0.42;
      for (let col = 0; col < 14; col++) {
        const cx = -2.535 + col * 0.39;
        this.box(g, m.intShadow, cx, cy, -3.865, 0.31, 0.31, 0.05, 1);
        const roll = kr();
        if (roll < 0.46) {
          this.box(g, m.brass, cx, cy - 0.03, -3.82, 0.045, 0.2, 0.03, 1);
          this.box(g, m.brass, cx, cy + 0.1, -3.82, 0.1, 0.055, 0.035, 1);
        } else if (roll < 0.7) {
          this.box(g, m.intWhite, cx, cy - 0.07, -3.83, 0.2, 0.015, 0.14, 1);
          this.box(g, m.intWhite, cx + 0.02, cy - 0.09, -3.83, 0.2, 0.015, 0.14, 1);
        }
      }
    }
    this.box(g, m.woodDoor, 0, 3.86, -3.86, 6.0, 0.1, 0.18, 1.4);
    this.box(g, m.woodDoor, 0, 1.38, -3.86, 6.0, 0.1, 0.18, 1.4);
    for (const sx of [-1, 1]) this.box(g, m.woodDoor, sx * 2.95, 2.62, -3.86, 0.1, 2.58, 0.18, 1.4);

    // ---- Twin elevator doors on the side walls (z = 2.0) + wall sconces ----
    for (const sx of [-1, 1]) {
      this.box(g, m.brass, sx * 8.11, 1.44, 2.0, 0.1, 2.68, 1.94, 1.4);
      this.box(g, m.iron, sx * 8.05, 1.38, 2.0, 0.06, 2.44, 1.56, 1.2);
      this.box(g, m.intShadow, sx * 8.015, 1.38, 2.0, 0.03, 2.4, 0.055, 1);
      this.box(g, m.brass, sx * 8.09, 3.0, 2.0, 0.1, 0.36, 0.94, 1);
      this.box(g, m.windowAmber, sx * 8.03, 3.0, 2.0, 0.04, 0.2, 0.62, 1);
      this.box(g, m.brass, sx * 8.13, 1.36, 3.42, 0.09, 0.36, 0.2, 1);
      this.box(g, m.chrome, sx * 8.075, 1.4, 3.42, 0.04, 0.09, 0.09, 1);
      for (const pz of [-2.6, 0.6, 5.2, 8.0, 10.4]) {
        this.box(g, m.brass, sx * 8.12, 2.55, pz, 0.1, 0.34, 0.16, 1);
        this.box(g, m.lampGlow, sx * 8.05, 2.68, pz, 0.1, 0.22, 0.16, 1);
      }
    }
    // ---- Lobby furniture (part B2): lounge groups, palms, luggage cart, clock, open door leaves ----
    const palmLeafGeo = new THREE.SphereGeometry(1, 8, 6);

    const sofa = (lx: number, lz: number, rot: number): void => {
      const sg = new THREE.Group();
      sg.position.set(lx, floorY, lz);
      sg.rotation.y = rot;
      g.add(sg);
      this.box(sg, m.woodDoor, 0, 0.08, 0, 2.74, 0.16, 1.04, 1.2);
      this.box(sg, m.awningViolet, 0, 0.34, 0.02, 2.4, 0.46, 0.95, 1.4);
      this.box(sg, m.awningViolet, 0, 0.94, -0.39, 2.4, 0.8, 0.22, 1.4);
      for (const sx of [-1, 1]) {
        this.box(sg, m.woodDoor, sx * 1.24, 0.58, 0, 0.22, 0.78, 0.98, 1.2);
        this.box(sg, m.brass, sx * 1.24, 0.985, 0, 0.25, 0.035, 1.0, 1);
      }
      for (const sx of [-0.6, 0.6]) this.box(sg, m.awningCream, sx, 0.6, 0.03, 1.1, 0.1, 0.86, 1.2);
      this.box(sg, m.awningCream, 0, 1.02, -0.2, 2.24, 0.48, 0.14, 1.2);
      this.box(sg, m.awningViolet, 0, 1.34, -0.42, 2.4, 0.06, 0.26, 1.2);
    };

    const armchair = (lx: number, lz: number, rot: number): void => {
      const ag = new THREE.Group();
      ag.position.set(lx, floorY, lz);
      ag.rotation.y = rot;
      g.add(ag);
      this.box(ag, m.woodDoor, 0, 0.08, 0, 1.16, 0.16, 1.0, 1.2);
      this.box(ag, m.awningGreen, 0, 0.34, 0.02, 1.0, 0.44, 0.92, 1.4);
      this.box(ag, m.awningGreen, 0, 0.92, -0.38, 1.0, 0.76, 0.2, 1.4);
      for (const sx of [-1, 1]) {
        this.box(ag, m.woodDoor, sx * 0.52, 0.56, 0, 0.18, 0.74, 0.96, 1.2);
        this.box(ag, m.brass, sx * 0.52, 0.94, 0, 0.2, 0.03, 0.98, 1);
      }
      this.box(ag, m.awningCream, 0, 0.6, 0.03, 0.92, 0.09, 0.84, 1.2);
      this.box(ag, m.awningCream, 0, 0.98, -0.235, 0.88, 0.44, 0.11, 1.2);
    };

    const coffeeTable = (lx: number, lz: number): void => {
      const tg = new THREE.Group();
      tg.position.set(lx, floorY, lz);
      g.add(tg);
      this.box(tg, m.woodDoor, 0, 0.56, 0, 1.5, 0.08, 0.86, 1.3);
      this.box(tg, m.brass, 0, 0.612, 0, 1.56, 0.025, 0.92, 1);
      for (const dx of [-0.62, 0.62]) for (const dz of [-0.3, 0.3]) this.box(tg, m.brass, dx, 0.29, dz, 0.05, 0.46, 0.05, 1);
      this.box(tg, m.intProp, -0.38, 0.65, 0.05, 0.34, 0.06, 0.26, 1);
      this.box(tg, m.awningViolet, -0.38, 0.69, 0.05, 0.28, 0.035, 0.2, 1);
      this.box(tg, m.intProp, 0.34, 0.64, -0.08, 0.42, 0.045, 0.3, 1);
      // small glass ashtray dish
      this.cyl(tg, m.glass, 0.42, 0.66, 0.14, 0.1, 0.07, 0.045, 10);
    };

    const palm = (lx: number, lz: number, s = 1): void => {
      const pg = new THREE.Group();
      pg.position.set(lx, floorY, lz);
      g.add(pg);
      this.cyl(pg, m.brass, 0, 0.26 * s, 0, 0.34 * s, 0.26 * s, 0.52 * s, 10);
      this.cyl(pg, m.intShadow, 0, 0.525 * s, 0, 0.29 * s, 0.29 * s, 0.03 * s, 10);
      this.cyl(pg, m.bark, 0, 1.1 * s, 0, 0.08 * s, 0.11 * s, 1.3 * s, 7);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + 0.4 * s;
        const leaf = new THREE.Mesh(palmLeafGeo, k % 2 ? m.leafDark : m.leaf);
        leaf.scale.set(1.5 * s, 0.14 * s, 0.42 * s);
        leaf.position.set(Math.cos(a) * 0.62 * s, (1.72 + 0.14 * (k % 2)) * s, Math.sin(a) * 0.62 * s);
        leaf.rotation.y = -a;
        leaf.rotation.z = -0.35 - (k % 2) * 0.16;
        pg.add(leaf);
      }
      this.colLocal(g, lx, lz, 0.62 * s, 0.62 * s, floorY, floorY + 1.0);
    };

    // Lounge layout: two seating groups flanking the red runner
    sofa(-7.45, 8.6, Math.PI / 2);
    this.colLocal(g, -7.45, 8.6, 1.06, 2.5, floorY, 1.0);
    sofa(7.45, 8.6, -Math.PI / 2);
    this.colLocal(g, 7.45, 8.6, 1.06, 2.5, floorY, 1.0);
    armchair(-4.9, 10.25, Math.PI);
    this.colLocal(g, -4.9, 10.25, 1.2, 1.02, floorY, 1.0);
    armchair(-4.9, 6.95, 0);
    this.colLocal(g, -4.9, 6.95, 1.2, 1.02, floorY, 1.0);
    armchair(4.9, 10.25, Math.PI);
    this.colLocal(g, 4.9, 10.25, 1.2, 1.02, floorY, 1.0);
    armchair(4.9, 6.95, 0);
    this.colLocal(g, 4.9, 6.95, 1.2, 1.02, floorY, 1.0);
    coffeeTable(-4.9, 8.6);
    this.colLocal(g, -4.9, 8.6, 1.6, 0.96, floorY, 0.64);
    coffeeTable(4.9, 8.6);
    this.colLocal(g, 4.9, 8.6, 1.6, 0.96, floorY, 0.64);
    palm(-2.7, 10.85, 1.0);
    palm(2.7, 10.85, 1.0);
    palm(-7.55, 4.9, 1.08);
    palm(7.55, 4.9, 1.08);
    palm(-7.4, -3.1, 0.95);

    // Brass luggage cart parked by the lifts
    {
      const cx = 7.0, cz = 0.4;
      const cg = new THREE.Group();
      cg.position.set(cx, floorY, cz);
      g.add(cg);
      this.box(cg, m.brass, 0, 0.36, 0, 1.0, 0.06, 1.7, 1);
      this.box(cg, m.intCarpet, 0, 0.4, 0, 0.9, 0.025, 1.6, 1);
      for (const sx of [-0.47, 0.47]) {
        for (const sz of [-0.82, 0.82]) {
          this.box(cg, m.brass, sx, 1.16, sz, 0.06, 1.6, 0.06, 1);
          this.cyl(cg, m.rubber, sx, 0.14, sz, 0.14, 0.14, 0.1, 12).rotation.z = Math.PI / 2;
        }
        this.box(cg, m.brass, sx, 1.95, 0, 0.05, 0.05, 1.72, 1);
        this.box(cg, m.brass, sx, 1.62, 0, 0.04, 0.04, 1.7, 1);
      }
      for (const sz of [-0.82, 0.82]) {
        this.box(cg, m.brass, 0, 1.95, sz, 0.98, 0.05, 0.05, 1);
        this.box(cg, m.brass, 0, 1.62, sz, 0.96, 0.04, 0.04, 1);
      }
      // Hanging garment bags + stacked cases
      this.box(cg, m.carMaroon, -0.28, 1.62, 0.3, 0.14, 1.0, 0.5, 1.2);
      this.box(cg, m.carOchre, 0.22, 1.58, -0.32, 0.14, 0.92, 0.46, 1.2);
      this.box(cg, m.carTeal, 0.0, 0.62, 0.42, 0.62, 0.42, 0.44, 1.3);
      this.box(cg, m.woodDoor, -0.06, 0.97, 0.42, 0.52, 0.28, 0.4, 1.2);
      this.box(cg, m.carCream, 0.05, 0.58, -0.34, 0.46, 0.34, 0.36, 1.3);
      this.box(cg, m.brass, 0.0, 0.84, 0.42, 0.08, 0.05, 0.06, 1);
      this.box(cg, m.brass, -0.06, 1.13, 0.42, 0.08, 0.05, 0.06, 1);
      this.colLocal(g, cx, cz, 1.12, 1.86, floorY, 2.0);
    }

    // Grandfather clock against the east wall, south of the lifts
    {
      const kx = 7.9, kz = -2.45;
      const kg = new THREE.Group();
      kg.position.set(kx, floorY, kz);
      g.add(kg);
      this.box(kg, m.woodDoor, 0, 1.26, 0, 0.42, 2.28, 0.66, 1.3);
      this.box(kg, m.woodDoor, 0, 2.44, 0, 0.5, 0.12, 0.74, 1.2);
      this.box(kg, m.woodDoor, 0, 0.08, 0, 0.5, 0.16, 0.74, 1.2);
      this.box(kg, m.brass, -0.13, 2.02, 0, 0.04, 0.48, 0.46, 1);
      this.box(kg, m.intWhite, -0.155, 2.02, 0, 0.012, 0.42, 0.4, 1);
      this.box(kg, m.intShadow, -0.165, 2.08, 0.02, 0.008, 0.2, 0.025, 1);
      this.box(kg, m.intShadow, -0.165, 2.02, 0.07, 0.008, 0.025, 0.13, 1);
      this.box(kg, m.brass, -0.17, 2.02, 0, 0.02, 0.03, 0.03, 1);
      this.box(kg, m.intShadow, -0.212, 1.28, 0, 0.02, 1.02, 0.38, 1);
      this.box(kg, m.brass, -0.222, 1.36, 0, 0.012, 0.62, 0.022, 1);
      this.box(kg, m.windowAmber, -0.232, 1.02, 0, 0.012, 0.2, 0.2, 1);
      this.box(kg, m.woodDoor, -0.226, 2.0, 0, 0.02, 0.06, 0.7, 1);
      this.colLocal(g, kx, kz, 0.56, 0.78, floorY, 2.6);
    }

    // Open entrance door leaves (swung inward)
    for (const sx of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(sx * 1.75, 0, 11.45);
      hinge.rotation.y = -sx * 1.309;
      g.add(hinge);
      const lx = -sx * 0.8;
      this.box(hinge, m.woodDoor, lx, 0.55, 0, 1.56, 0.9, 0.09, 1.3);
      this.box(hinge, m.woodDoor, lx, 2.44, 0, 1.56, 0.2, 0.09, 1.3);
      this.box(hinge, m.woodDoor, lx, 1.15, 0, 1.58, 0.12, 0.1, 1.3);
      for (const ex of [-sx * 1.5, -sx * 0.09]) this.box(hinge, m.woodDoor, ex, 1.29, 0, 0.12, 2.46, 0.09, 1.3);
      this.box(hinge, m.glass, lx, 1.92, 0, 1.22, 1.24, 0.05, 1);
      this.box(hinge, m.glass, lx, 0.55, 0, 1.0, 0.56, 0.05, 1);
      for (const dz of [-0.075, 0.075]) this.box(hinge, m.brass, lx, 1.28, dz, 1.05, 0.05, 0.045, 1);
      this.box(hinge, m.brass, lx, 0.16, 0.06, 1.54, 0.14, 0.025, 1);
    }

    this.addEnterableLocal(g, ix0 + 0.1, ix1 - 0.1, iz0 + 0.2, 11.65, 'hotel_lobby');
    this.registerCorners(g, w, d, 58);
  }

  // =========================================================================
  // DOWNTOWN (Z 84..138): plaza, landmarks, tower fill, 9th St dressing
  // =========================================================================

  private buildDowntownDistrict(): void {
    const m = this.mats;

    // --- Hand-built core landmarks ---
    this.buildPlaza();
    this.buildHalvorsen();
    this.buildTickerTower();
    this.addMercerTower();
    this.makeParkingDeck();
    this.buildHotel();

    // Board mounted proud of a tower wall. (lx, ly, lz) is the wall anchor in the tower group's local space.
    type Face = 'z+' | 'z-' | 'x+' | 'x-';
    const faceOut = (face: Face): [number, number, number] => {
      if (face === 'z+') return [0, 0, 1];
      if (face === 'z-') return [0, 0, -1];
      if (face === 'x+') return [1, 0, 0];
      return [-1, 0, 0];
    };
    const wallBoard = (
      g: THREE.Group, key: string, text: string, opts: Parameters<VioletOuterCity['makeSignMat']>[1],
      lx: number, ly: number, lz: number, w: number, h: number, face: Face, rotLocal = 0
    ): void => {
      const [ox, , oz] = faceOut(face);
      const rot = rotLocal + (face === 'z+' ? 0 : face === 'z-' ? Math.PI : face === 'x+' ? Math.PI / 2 : -Math.PI / 2);
      if (oz !== 0) {
        this.box(g, m.stoneDark, lx, ly, lz + oz * 0.16, w + 0.36, h + 0.36, 0.28, 2);
        this.box(g, m.brass, lx, ly, lz + oz * 0.34, w - 0.1, h - 0.1, 0.03, 1);
        this.signPlate(g, key, text, opts, lx, ly, lz + oz * 0.375, w - 0.2, h - 0.2, 0.07, rot);
      } else {
        this.box(g, m.stoneDark, lx + ox * 0.16, ly, lz, 0.28, h + 0.36, w + 0.36, 2);
        this.box(g, m.brass, lx + ox * 0.34, ly, lz, 0.03, h - 0.1, w - 0.1, 1);
        this.signPlate(g, key, text, opts, lx + ox * 0.375, ly, lz, w - 0.2, h - 0.2, 0.07, rot);
      }
    };
    // Rooftop sign on a deco tower's first setback ledge (faces local +Z). y = sign centre, lz = ledge line.
    const roofBoard = (
      g: THREE.Group, key: string, text: string, opts: Parameters<VioletOuterCity['makeSignMat']>[1],
      y: number, lz: number, w: number, h: number
    ): void => {
      this.box(g, m.stoneDark, 0, y, lz - 0.14, w + 0.42, h + 0.42, 0.28, 2);
      this.signPlate(g, key, text, opts, 0, y, lz + 0.04, w, h, 0.08);
      const np = Math.max(2, Math.round(w / 2.8) + 1);
      for (let i = 0; i < np; i++) {
        const px = -w / 2 + (i * w) / (np - 1);
        this.box(g, m.iron, px, y + 0.1, lz - 0.44, 0.13, h + 1.1, 0.13, 1);
        const brace = slab(m.iron, px, y - h * 0.24, lz - 0.86, 0.08, 0.08, 0.95, 1);
        brace.rotation.x = 0.62;
        g.add(brace);
      }
      this.box(g, m.iron, 0, y - h / 2 - 0.16, lz - 0.44, w + 0.7, 0.11, 0.11, 1);
      this.box(g, m.iron, 0, y - h / 2 + 0.16, lz - 0.44, w + 0.7, 0.08, 0.08, 1);
      // Hood lamps + a catwalk rail so the sign has a silhouette from the street
      for (let i = 0; i < 5; i++) {
        const px = -w * 0.4 + (i * w * 0.8) / 4;
        this.box(g, m.brass, px, y + h / 2 + 0.22, lz + 0.22, 0.34, 0.08, 0.5, 1);
        this.box(g, m.lampGlow, px, y + h / 2 + 0.16, lz + 0.3, 0.2, 0.06, 0.16, 1);
      }
      this.box(g, m.iron, 0, y + h / 2 + 0.06, lz - 0.44, w + 0.7, 0.08, 0.08, 1);
    };

    const decoOpts = { bg: '#15101c', fg: '#f0e2c2', accent: '#9a7d50', w: 1024, h: 128 };
    const decoOptsGold = { bg: '#1b1410', fg: '#ffe6b8', accent: '#c79b55', w: 1024, h: 128 };
    const decoOptsCool = { bg: '#0f1420', fg: '#dbe4ff', accent: '#6d7fb0', w: 1024, h: 128 };

    // --- Tower fill: the remaining downtown blocks (all fronts face +Z, toward the approaching player) ---
    // W1/B4: Mutual Life (50 m deco)
    {
      const g = this.makeTower(-82.5, 129.3, 0, 32, 16, 50, { wall: m.limestone, trimMat: m.stoneDark, style: 'deco', seed: 9001, litChance: 0.12 });
      wallBoard(g, 'mutual_life', 'MUTUAL LIFE', decoOpts, 0, 6.35, 8.36, 11.6, 1.2, 'z+');
      const yA = 4.8 + (50 - 4.8) * 0.64;
      roofBoard(g, 'mutual_roof', 'MUTUAL', decoOpts, yA + 2.25, 7.0, 13.0, 2.3);
    }
    // W2/B4: dark brick block
    this.makeTower(-132.1, 129.3, 0, 30, 16, 37, { wall: m.brickDark, trimMat: m.limestone, style: 'brick', seed: 9107, litChance: 0.10 });
    // E2/B4: slab block closing the south-east corner
    this.makeTower(132.1, 129.3, 0, 30, 16, 34, { wall: m.stuccoTan, trimMat: m.stoneDark, style: 'slab', seed: 9108, litChance: 0.10 });
    // E2/B5: concrete slab
    this.makeTower(132.1, 95.7, 0, 30, 20, 40, { wall: m.concrete, trimMat: m.stoneDark, style: 'slab', seed: 9106, litChance: 0.10 });
    // W2/B5: slate-blue slab
    this.makeTower(-132.1, 95.7, 0, 30, 20, 44, { wall: m.slateBlue, trimMat: m.stoneDark, style: 'slab', seed: 9102, litChance: 0.10 });
    // W1/B5: Vesper Savings (58 m deco)
    {
      const g = this.makeTower(-82.5, 95.7, 0, 31, 20, 58, { wall: m.limestone, trimMat: m.stoneDark, style: 'deco', seed: 9103, litChance: 0.12 });
      wallBoard(g, 'vesper_sav', 'VESPER SAVINGS', decoOptsGold, 0, 6.4, 10.36, 12.6, 1.2, 'z+');
      const yA = 4.8 + (58 - 4.8) * 0.64;
      roofBoard(g, 'vesper_sav_roof', 'VESPER SAVINGS', decoOptsGold, yA + 2.3, 9.0, 16.0, 2.35);
    }
    // E1/B5: Kessler Building (62 m deco, tallest thing on the block)
    {
      const g = this.makeTower(82.5, 95.7, 0, 31, 20, 62, { wall: m.stoneDark, trimMat: m.limestone, style: 'deco', seed: 9105, litChance: 0.10 });
      wallBoard(g, 'kessler', 'KESSLER BUILDING', decoOptsCool, 0, 6.4, 10.36, 13.0, 1.2, 'z+');
      const yA = 4.8 + (62 - 4.8) * 0.64;
      roofBoard(g, 'kessler_roof', 'KESSLER', decoOptsCool, yA + 2.35, 9.0, 14.0, 2.45);
    }
    // W0/B5: narrow brick neighbour squeezed between the hotel and Meridian W
    this.makeTower(-44.15, 96.0, 0, 11.0, 20.4, 31, { wall: m.brickDark, trimMat: m.stoneDark, style: 'brick', seed: 9104, litChance: 0.10 });

    // --- 9th St: emissive-only side lamps (keep PointLights strictly for Vesper Ave core) ---
    for (const lx of [-132, -82, -45, 24, 82, 132]) {
      this.addStreetLamp(lx, 108.1, -Math.PI / 2, { real: false });
    }
    for (const lx of [-132, -82, -44, 31.5, 82, 132]) {
      this.addStreetLamp(lx, 119.9, Math.PI / 2, { real: false });
    }

    // --- Vesper Ave downtown pavements: trees (kept clear of the hotel marquee), sparse sodium lamps, benches, clutter ---
    this.addTree(10.6, 87.6, 1.1, m.leafDark, true, 0.06);
    this.addTree(10.6, 99.4, 1.0, m.leaf, true, 0.06);
    this.addTree(-10.5, 88.0, 1.05, m.leafRust, true, 0.06);
    this.addTree(-10.6, 103.6, 1.05, m.leafDark, true, 0.06);
    this.addStreetLamp(11.5, 93.0, Math.PI, { real: true, color: 0xd9a86c, intensity: 5.5 });
    this.addStreetLamp(11.5, 103.4, Math.PI, { real: false });
    this.addStreetLamp(-11.5, 90.6, 0, { real: false });
    this.addStreetLamp(-11.5, 102.0, 0, { real: true, color: 0xd9a86c, intensity: 5.5 });
    this.addBench(10.85, 96.0, -Math.PI / 2);
    this.addBench(-11.85, 95.4, Math.PI / 2);
    this.addHydrant(-9.0, 92.2);
    this.addHydrant(9.0, 105.4);
    this.addTrashCan(-9.3, 99.6);
    this.addTrashCan(9.3, 90.4);
    this.addMailbox(9.15, 101.2, Math.PI / 2);
    this.addMailbox(-9.2, 87.4, -Math.PI / 2);

    // --- Street-name signs at Vesper & 9th (double-sided so they read walking either way) ---
    {
      const so = { bg: '#18261f', fg: '#e3ede2', accent: '#6c8a7c', w: 512, h: 112 };
      for (const sx of [-1, 1]) {
        const px = sx * 9.8, pz = 119.72;
        this.wbox(m.iron, px, 1.78, pz, 0.12, 3.56, 0.12, 1);
        this.wbox(m.brass, px, 3.58, pz, 0.24, 0.1, 0.24, 1);
        this.addSignBoard('st_9th', '9TH ST', px, 3.22, pz + 0.09, 0, 1.9, 0.46, so);
        this.addSignBoard('st_9th', '9TH ST', px, 3.22, pz - 0.09, Math.PI, 1.9, 0.46, so);
      }
      const pvx = 9.8, pvz = 119.72;
      this.addSignBoard('st_vesper', 'VESPER AVE', pvx + 0.09, 3.7, pvz, Math.PI / 2, 2.2, 0.42, so);
      this.addSignBoard('st_vesper', 'VESPER AVE', pvx - 0.09, 3.7, pvz, -Math.PI / 2, 2.2, 0.42, so);
    }

    // --- 9th St: parked and abandoned cars along both kerbs (clear of the junctions) ---
    {
      const r = this.rnd(9210);
      const cols = [m.carTeal, m.carMaroon, m.carOchre, m.carCream, m.slateBlue, m.brickDark];
      const north = [-143, -128, -97, -79, -46, -27, 15, 24, 38, 70, 88, 121, 137];
      for (const cx of north) {
        if (r() < 0.3) continue;
        this.addCar(cx + (r() - 0.5) * 1.2, 110.92, Math.PI / 2 + (r() - 0.5) * 0.05, cols[Math.floor(r() * cols.length)], true);
      }
      const south = [-139, -123, -95, -75, -50, -30, 16, 28, 40, 67, 84, 118, 136];
      for (const cx of south) {
        if (r() < 0.32) continue;
        this.addCar(cx + (r() - 0.5) * 1.2, 117.08, -Math.PI / 2 + (r() - 0.5) * 0.05, cols[Math.floor(r() * cols.length)], true);
      }
    }
  }

  // =========================================================================
  // PERIMETER WALLS + GATEWAY INFILL (seals the new city against the void)
  // =========================================================================

  private buildPerimeterAndInfill(): void {
    const m = this.mats;

    // --- Gateway buildings flanking Vesper Ave between the old arrival block and the new city ---
    // Fronts (local +Z) face north into the new city; depth covers Z 74.55..84.9.
    const gz = 79.725, gd = 10.35;
    const gateRow = (
      x0: number, // left edge of the row (world X)
      segs: Array<{ w: number; h: number; wall: THREE.Material; seed: number }>
    ): void => {
      let x = x0;
      for (const sg of segs) {
        this.makeTower(x + sg.w / 2, gz, 0, sg.w, gd, sg.h, {
          wall: sg.wall, trimMat: m.stoneDark, style: 'brick', seed: sg.seed, litChance: 0.3, crown: true,
        });
        x += sg.w;
      }
    };
    gateRow(16.6, [
      { w: 11.3, h: 19.0, wall: m.brickDark, seed: 9401 },
      { w: 11.4, h: 23.0, wall: m.brickRed, seed: 9402 },
      { w: 11.3, h: 17.0, wall: m.limestone, seed: 9403 },
    ]);
    gateRow(-50.6, [
      { w: 11.4, h: 17.5, wall: m.stuccoTan, seed: 9404 },
      { w: 11.2, h: 21.5, wall: m.brickRed, seed: 9405 },
      { w: 11.4, h: 18.5, wall: m.brickDark, seed: 9406 },
    ]);

    // --- Sidewalk patches where the old arrival pavements meet the north boundary ---
    // Z 82.02..83.98, X ±[8.22..16.38]: cleanly clear of adjacent slabs so vertical/top edges never Z-fight.
    this.wbox(m.sidewalk, 12.3, -0.07, 83.0, 8.16, 0.26, 1.96, 2);
    this.wbox(m.sidewalk, -12.3, -0.07, 83.0, 8.16, 0.26, 1.96, 2);

    // --- North boundary wall at Z = 84.15 (short links either side of Vesper + long walls to the corners) ---
    const northWall = (x0: number, x1: number): void => {
      const len = x1 - x0, cx = (x0 + x1) / 2, wz = 84.15;
      this.wbox(m.brickDark, cx, 2.06, wz, len, 4.0, 0.9, 2.6);
      this.wbox(m.stoneDark, cx, 4.19, wz, len + 0.2, 0.26, 1.16, 2);
      this.wbox(m.stoneDark, cx, 0.5, wz, len + 0.2, 0.86, 1.12, 2);
      const nPost = Math.max(2, Math.round(len / 9.5) + 1);
      for (let i = 0; i < nPost; i++) {
        const px = x0 + (i * len) / (nPost - 1);
        const px2 = THREE.MathUtils.clamp(px, x0 + 0.35, x1 - 0.35);
        this.wbox(m.stoneDark, px2, 2.2, wz, 0.72, 4.36, 1.1, 1.6);
        this.wbox(m.limestone, px2, 4.48, wz, 0.9, 0.24, 1.28, 1.4);
      }
      this.col(cx, wz, len + 0.2, 1.4, 0.06, 4.6);
    };
    northWall(12.4, 16.6);
    northWall(50.6, 150.6);
    northWall(-16.6, -12.4);
    northWall(-150.6, -50.6);

    // --- Side boundary walls at X = +/-150.6 from Z 84 to 274 ---
    for (const sx of [-1, 1]) {
      const wx = sx * 150.6;
      this.wbox(m.brickDark, wx, 3.5, 179.0, 1.0, 7.0, 191.0, 3.0);
      this.wbox(m.stoneDark, wx, 7.18, 179.0, 1.42, 0.34, 191.2, 2.4);
      this.wbox(m.stoneDark, wx, 0.6, 179.0, 1.3, 1.08, 191.2, 2.4);
      for (let pz = 88; pz <= 272; pz += 12.8) {
        this.wbox(m.stoneDark, wx - sx * 0.1, 3.7, pz, 1.36, 7.4, 1.0, 1.8);
        this.wbox(m.limestone, wx - sx * 0.1, 7.5, pz, 1.56, 0.26, 1.2, 1.4);
      }
      this.col(wx, 179.0, 1.6, 191.4, 0.06, 8.0);
    }

    // --- South boundary at Z = 273.6: haunted dark iron fence over low stone knee wall so the hedge & dead trees show through! ---
    {
      const wz = 273.6;
      // Low weathered stone knee curb (0.42m tall — NEVER a 5.2m brutalist prison concrete slab!)
      this.wbox(m.stoneDark, 0, 0.21, wz, 301.2, 0.42, 0.44, 2.6);
      // Dark wrought-iron fence rails & piers spanning the neighborhood edge
      this.addFenceLine(-150.0, wz, 150.0, wz, [], 1.55, 0.42, m.iron, false);
      for (let px = -144; px <= 144; px += 12) {
        this.wbox(m.stoneDark, px, 1.08, wz, 0.62, 2.16, 0.62, 1.8);
        this.wbox(m.limestone, px, 2.22, wz, 0.76, 0.14, 0.76, 1.4);
      }
      this.col(0, wz + 0.1, 302, 1.2, 0.06, 4.0);

      // Low weathered dead-end roadblock sign facing north (-Z) into Vesper Heights
      const sz = wz - 0.55;
      for (const lx of [-2.4, 2.4]) {
        this.wbox(m.iron, lx, 1.45, sz, 0.11, 2.9, 0.11, 1);
      }
      this.wbox(m.stoneDark, 0, 2.68, sz + 0.04, 5.4, 0.96, 0.14, 2);
      this.addSignBoard('edge_south', 'NO ROAD SOUTH', 0, 2.68, sz - 0.06, Math.PI, 5.1, 0.74, {
        bg: '#161310', fg: '#ccb894', accent: '#6e5838', w: 768, h: 112,
      });
    }
  }

  // =========================================================================
  // PEEKERS: pale porcelain heads that lean out around corners, stare, and vanish
  // =========================================================================

  private buildPeekers(): void {
    const r = this.rnd(31337);
    const cands = this.cornerCands.slice();
    for (let i = cands.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = cands[i];
      cands[i] = cands[j];
      cands[j] = tmp;
    }
    // Strongly bias candidate selection toward Vesper Ave street-facing corners (|x| <= 20)
    // so players walking north organically encounter eerie corner peekers!
    cands.sort((a, b) => {
      const aVesper = Math.abs(a.x) <= 20 ? 0 : 1;
      const bVesper = Math.abs(b.x) <= 20 ? 0 : 1;
      return aVesper - bVesper;
    });

    // Only a handful of favourite corners along the whole route. At most three sightings ever happen
    // in a walk and each one needs a long gap, so a sighting stays a genuinely rare event.
    const chosen: CornerCand[] = [];
    const bands: Array<[number, number, number]> = [
      [236, 272, 2],
      [203, 236, 3],
      [163, 203, 3],
      [120, 163, 3],
      [86, 120, 2],
    ];
    for (const [z0, z1, want] of bands) {
      let got = 0;
      for (const c of cands) {
        if (got >= want) break;
        if (c.z < z0 || c.z > z1) continue;
        if (Math.abs(c.x) > 56) continue;
        if (Math.hypot(c.x, c.z - 264) < 18) continue;
        let ok = true;
        for (const q of chosen) {
          if (Math.hypot(q.x - c.x, q.z - c.z) < 18) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        chosen.push(c);
        got++;
      }
    }

    for (let i = 0; i < chosen.length; i++) {
      const c = chosen[i];
      const root = new THREE.Group();
      const tilt = new THREE.Group();
      root.add(tilt);
      root.visible = false;
      root.position.set(c.x - c.nx * 0.42, 1.78, c.z - c.nz * 0.42);
      this.root.add(root);

      // Uncannily human scale (0.88–1.04) tucked tightly against the building edge (no floating off-corner!)
      const rPeak = 0.08 + r() * 0.05;
      const scale = 0.88 + r() * 0.16;
      const noticeR = 16 + r() * 6;
      const hideR = 6.4 + r() * 1.2;
      const y = 1.68 + r() * 0.24;
      const seed = i * 37.7 + r() * 10;
      const side = r() < 0.5 ? -1 : 1;
      root.scale.setScalar(scale);

      this.peekers.push({
        root, tilt,
        x: c.x, z: c.z, y,
        nx: c.nx, nz: c.nz,
        tx: c.x + c.nx * rPeak, tz: c.z + c.nz * rPeak,
        rPeak, ext: 0, dwell: 0, linger: 0,
        announced: false, spent: false, retreating: false, seen: false,
        side, scale, seed, noticeR, hideR,
      });
    }
    this.cornerCands = [];
  }

  /** Load the Blender-sculpted porcelain head once and give every peeker corner its own instance. */
  private async loadPeekerModel(): Promise<void> {
    try {
      const proto = await loadGLBModel('./models/peeker_head.glb', true);
      proto.updateMatrixWorld(true);
      for (const p of this.peekers) {
        const inst = proto.clone(true);
        inst.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.frustumCulled = false;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat && /Gleam/i.test(mat.name)) {
            mesh.material = this.peekerGleamMat;
            return;
          }
          if (mat) {
            // Matte pale porcelain peeking subtly out of shadow (no glossy glowing balloon!)
            mat.emissive = new THREE.Color(0x524c64);
            mat.emissiveMap = mat.map ?? null;
            mat.emissiveIntensity = 0.18;
            mat.roughness = 0.90;
            mat.metalness = 0.0;
            mat.side = THREE.FrontSide;
          }
        });
        p.tilt.add(inst);
      }
      this.peekerModel = proto;
    } catch (err) {
      console.warn('[VioletOuterCity] peeker_head.glb failed to load; corner peekers disabled:', err);
    }
  }

  // =========================================================================
  // PER-FRAME UPDATE
  // =========================================================================

  /**
   * Animates the outer city's moving pieces (self-swinging swing, turning merry-go-round, flickering TV wall),
   * fires enterable auto-events and district announcements, runs the peeker emergence/retreat AI, and returns
   * the extra dread contributed by peekers and key landmarks.
   */
  public update(dt: number, elapsed: number, playerPos: THREE.Vector3, camera?: THREE.Camera | null): number {
    const step = Math.min(dt, 0.1);

    // Proximity-cull all OuterCity PointLights (>24m off) so downtown & X.E.A. Plaza lights never get starved!
    for (let i = 0; i < this.outerLights.length; i++) {
      const ol = this.outerLights[i];
      const dx = playerPos.x - ol.x;
      const dz = playerPos.z - ol.z;
      ol.light.visible = dx * dx + dz * dz < 24 * 24;
    }

    // --- Self-moving park swing, merry-go-round, flickering televisions ---
    for (const sw of this.swings) {
      const amp = sw.userData.amp as number;
      const speed = sw.userData.speed as number;
      const phase = sw.userData.phase as number;
      const rest = sw.userData.rest as number;
      sw.rotation.x = rest + (amp > 0 ? Math.sin(elapsed * speed + phase) * amp : 0);
    }
    if (this.spinner) {
      this.spinnerBoost = Math.max(0, this.spinnerBoost - step * 1.4);
      this.spinner.rotation.y += step * (0.55 + this.spinnerBoost);
    }
    // --- Interactive Town Toys Animations ---
    if (this.kickableCone && !this.kickableCone.grounded) {
      const kc = this.kickableCone;
      kc.vel.y -= 13.5 * step;
      kc.group.position.addScaledVector(kc.vel, step);
      kc.group.rotation.x += kc.angVel.x * step;
      kc.group.rotation.y += kc.angVel.y * step;
      kc.group.rotation.z += kc.angVel.z * step;
      // Keep within Vesper road corridor
      kc.group.position.x = THREE.MathUtils.clamp(kc.group.position.x, -7.8, 7.8);
      kc.group.position.z = THREE.MathUtils.clamp(kc.group.position.z, 86, 272);
      if (kc.group.position.y <= 0.0) {
        kc.group.position.y = 0.0;
        if (Math.abs(kc.vel.y) > 0.8) {
          kc.vel.y = -kc.vel.y * 0.42;
          kc.vel.x *= 0.68;
          kc.vel.z *= 0.68;
          kc.angVel.multiplyScalar(0.62);
        } else {
          kc.vel.set(0, 0, 0);
          kc.angVel.set(0, 0, 0);
          kc.group.rotation.set(0, kc.group.rotation.y, 0);
          kc.grounded = true;
        }
      }
    }
    if (this.homeTvScreen) {
      const mat = this.homeTvScreen.material as THREE.MeshBasicMaterial;
      if (this.homeTvMode === 0) {
        mat.color.setHex(0x10131a);
      } else {
        const fl = 0.75 + 0.25 * Math.sin(elapsed * 37.0);
        if (this.homeTvMode === 1) mat.color.setRGB(0.65 * fl, 0.72 * fl, 0.80 * fl);
        else if (this.homeTvMode === 2) mat.color.setRGB(0.28 * fl, 0.78 * fl, 0.42 * fl);
        else mat.color.setRGB(0.84 * fl, 0.56 * fl, 0.24 * fl);
      }
    }
    if (this.homeToastTimer > 0) {
      this.homeToastTimer = Math.max(0, this.homeToastTimer - step);
      const lift = Math.sin(THREE.MathUtils.clamp(this.homeToastTimer / 1.6, 0, 1) * Math.PI) * 0.34;
      for (const t of this.homeToastSlices) {
        t.position.y = (t.userData.baseY as number) + lift;
      }
    }
    if (this.duckGroup && this.duckSquash > 0) {
      this.duckSquash = Math.max(0, this.duckSquash - step * 3.8);
      const sq = Math.sin(this.duckSquash * Math.PI);
      this.duckGroup.scale.set(1 + sq * 0.26, 1 - sq * 0.32, 1 + sq * 0.26);
    }
    if (this.coffeeState === 'brewing') {
      this.coffeeTimer += step;
      const p = THREE.MathUtils.clamp(this.coffeeTimer / 2.2, 0, 1);
      if (this.coffeeLedMat) this.coffeeLedMat.color.setHex(Math.sin(elapsed * 14) > 0 ? 0xffa832 : 0x8a4814);
      if (this.coffeeCarafeFill) {
        this.coffeeCarafeFill.scale.y = 0.08 + p * 0.92;
        this.coffeeCarafeFill.position.y = 1.15 + 0.05 + p * 0.085;
      }
      if (p >= 1.0) {
        this.coffeeState = 'ready';
        if (this.coffeeLedMat) this.coffeeLedMat.color.setHex(0x64e87a);
        if (this.coffeeMugGroup) this.coffeeMugGroup.visible = true;
        if (this.coffeeInteractable) this.coffeeInteractable.label = 'E · DRINK COFFEE';
      }
    }
    if (this.coffeeState === 'brewing' || this.coffeeState === 'ready') {
      for (const puff of this.coffeeSteamPuffs) {
        puff.visible = true;
        const ph = ((elapsed * 1.45 + (puff.userData.phase as number)) % 2.0) / 2.0;
        puff.position.set(
          (puff.userData.baseX as number) + Math.sin(elapsed * 2.2 + (puff.userData.phase as number)) * 0.025,
          (puff.userData.baseY as number) + ph * 0.34,
          (puff.userData.baseZ as number) + Math.cos(elapsed * 1.9 + (puff.userData.phase as number)) * 0.025
        );
        puff.scale.setScalar(0.6 + ph * 1.15);
        (puff.material as THREE.MeshBasicMaterial).opacity = Math.sin(ph * Math.PI) * 0.38;
      }
    }
    if (this.jukeboxArchMat) {
      if (this.jukeboxPlaying > 0) {
        this.jukeboxPlaying = Math.max(0, this.jukeboxPlaying - step);
        const hue = (elapsed * 0.32) % 1.0;
        this.jukeboxArchMat.color.setHSL(hue, 0.72, 0.62);
      } else {
        this.jukeboxArchMat.color.setHex(0x6a3c58);
      }
    }
    if (this.registerDrawer) {
      const targetZ = this.registerOpen ? 1.94 : 1.70;
      this.registerDrawer.position.z = THREE.MathUtils.lerp(this.registerDrawer.position.z, targetZ, Math.min(1, step * 12));
    }
    if (this.popcornActive > 0) {
      this.popcornActive = Math.max(0, this.popcornActive - step);
      for (const km of this.popcornKernels) {
        const ph = (elapsed * 7.5 + (km.userData.phase as number)) % 1.0;
        km.position.y = (km.userData.baseY as number) + Math.sin(ph * Math.PI) * 0.22;
      }
    }
    if (this.washerDrum && this.washerSpin > 0) {
      this.washerSpin = Math.max(0, this.washerSpin - step);
      this.washerDrum.rotation.x += step * (5.0 + this.washerSpin * 0.9);
    }
    if (this.hotelBellBtn && this.hotelBellBounce > 0) {
      this.hotelBellBounce = Math.max(0, this.hotelBellBounce - step * 6.5);
      this.hotelBellBtn.position.y = 1.43 - Math.sin(this.hotelBellBounce * Math.PI) * 0.045;
    }
    if (this.menacingSprites.length > 0) {
      this.menacingBoost = Math.max(0, this.menacingBoost - step);
      const boost = this.menacingBoost > 0 ? 1.0 : 0.0;
      for (const sp of this.menacingSprites) {
        const ph = sp.userData.phase as number;
        sp.position.y = (sp.userData.baseY as number) + Math.sin(elapsed * (1.8 + boost * 2.5) + ph) * (0.06 + boost * 0.08);
        const sm = sp.material as THREE.MeshBasicMaterial;
        sm.opacity = 0.28 + boost * 0.56 + Math.sin(elapsed * 3.1 + ph) * 0.08;
      }
    }
    for (const scr of this.flickerPanes) {
      const sd = scr.userData.flickerSeed as number;
      const mat = scr.material as THREE.MeshBasicMaterial;
      const slow = Math.sin(elapsed * (2.3 + (sd % 3) * 0.7) + sd) + Math.sin(elapsed * 0.9 + sd * 2.1);
      let k: number;
      if (slow > 0.25) k = 0.9 + 0.1 * Math.sin(elapsed * 19 + sd * 3.3);
      else if (slow > -0.55) k = 0.45 + 0.15 * Math.sin(elapsed * 7.1 + sd);
      else k = 0.16 + 0.08 * Math.sin(elapsed * 31 + sd);
      const f = 0.18 + 0.95 * k;
      if (this.tvWallChannel === 1) mat.color.setRGB(0.22 * f, 0.76 * f, 0.44 * f);
      else if (this.tvWallChannel === 2) mat.color.setRGB(0.84 * f, 0.56 * f, 0.20 * f);
      else if (this.tvWallChannel === 3) mat.color.setRGB(0.76 * f, 0.32 * f, 0.88 * f);
      else mat.color.setRGB(0.583 * f, 0.54 * f, 0.687 * f);
    }

    // --- Scrolling news ticker UV animation ---
    for (const t of this.tickerTextures) {
      t.offset.x = (t.offset.x + step * 0.055) % 1;
    }

    // --- Halvorsen's mannequins subtly shift & turn toward the window when the player looks away! ---
    if (camera && Math.abs(playerPos.x - 10) < 16 && Math.abs(playerPos.z - 129.4) < 18) {
      camera.getWorldDirection(this.camDirTmp);
      const camPos = camera.position;
      for (const mn of this.halvorsenMannequins) {
        const dx = mn.worldPos.x - camPos.x;
        const dy = mn.worldPos.y - camPos.y;
        const dz = mn.worldPos.z - camPos.z;
        const dl = Math.hypot(dx, dy, dz) || 1;
        const lookDot = (dx * this.camDirTmp.x + dy * this.camDirTmp.y + dz * this.camDirTmp.z) / dl;
        if (lookDot < 0.32) {
          // Halvorsen's group is rotated -PI/2 around Y (local +Z faces world -X toward Vesper Ave)
          const worldYaw = Math.atan2(playerPos.x - mn.worldPos.x, playerPos.z - mn.worldPos.z);
          const localYaw = worldYaw + Math.PI * 0.5;
          let deltaYaw = localYaw - mn.baseYaw;
          while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
          while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
          mn.targetYaw = mn.baseYaw + THREE.MathUtils.clamp(deltaYaw * 0.55, -0.78, 0.78);
          mn.targetHeadYaw = THREE.MathUtils.clamp(deltaYaw * 0.45, -0.52, 0.52);
          // Snap silently while unseen so turning back catches them freshly turned toward you!
          mn.group.rotation.y = mn.targetYaw;
          if (mn.head) mn.head.rotation.y = mn.targetHeadYaw;
        }
      }
    }

    // --- Enterable auto-events (diner, cinema lobby, laundromat, hotel lobby) ---
    for (const e of this.enterables) {
      if (e.fired) continue;
      if (playerPos.x >= e.minX && playerPos.x <= e.maxX && playerPos.z >= e.minZ && playerPos.z <= e.maxZ) {
        e.fired = true;
        this.fire(e.id, playerPos.clone());
      }
    }

    // --- District arrivals (one-shot) ---
    if (!this.midtownAnnounced && playerPos.z < 186) {
      this.midtownAnnounced = true;
      this.fire('midtown_enter', playerPos.clone());
    }
    if (!this.coreAnnounced && playerPos.z < 138) {
      this.coreAnnounced = true;
      this.fire('core_enter', playerPos.clone());
    }

    // --- Peekers: rare one-at-a-time sightings -------------------------------------------------
    // A peeker only leans out when the player is at a comfortable distance (roughly 13-35 m), is on
    // the open side of the corner, has a clear line of sight, and is already facing that way. Once
    // out, it stares and tilts its head; if the player looks straight at it for a beat (or walks right
    // up to it) it visibly slides back around the corner instead of popping out of existence. Each
    // corner is good for one sighting, at most three ever happen in a walk, and each needs a long gap.
    let dread = 0;
    const camOn = !!camera;
    if (camera) camera.getWorldDirection(this.camDirTmp);
    const cam = camera ? camera.position : null;
    const cd = this.camDirTmp;
    const peekLos = (p: Peeker): boolean =>
      hasLineOfSight(p.tx, p.tz, playerPos.x, playerPos.z, p.y, this.colliders);

    const activeP = this.peekerActive;
    if (activeP) {
      const dx = playerPos.x - activeP.x, dz = playerPos.z - activeP.z;
      const dist = Math.hypot(dx, dz);
      const los = dist < activeP.noticeR + 10 && peekLos(activeP);
      if (!activeP.retreating) {
        // Too close, or it lost sight of the player (duck back before it is ever really noticed)
        if (dist < activeP.hideR) activeP.retreating = true;
        else if (!los && (activeP.ext < 0.6 || dist > activeP.hideR * 1.15)) activeP.retreating = true;
        // Caught under the player's gaze once it is really out: dwell on it, then it slips back around the corner
        if (camOn && cam && activeP.ext > 0.78) {
          const gx = activeP.root.position.x - cam.x;
          const gy = activeP.root.position.y - cam.y;
          const gz = activeP.root.position.z - cam.z;
          const gl = Math.hypot(gx, gy, gz) || 1;
          const dot = (gx * cd.x + gy * cd.y + gz * cd.z) / gl;
          if (dot > 0.90) activeP.dwell += step;
          else activeP.dwell = Math.max(0, activeP.dwell - step * 2.2);
        } else {
          activeP.dwell = Math.max(0, activeP.dwell - step * 2.2);
        }
        activeP.linger += step;
        if (activeP.ext > 0.62 && activeP.dwell > 0.55) activeP.retreating = true;
        else if (activeP.ext > 0.92 && activeP.linger > 8.0) activeP.retreating = true;
        // Announce the sighting the moment it starts slipping back around the corner ("...it isn't there now")
        if (activeP.retreating && activeP.seen && !activeP.announced) {
          activeP.announced = true;
          if (!this.peekerFirstSeen) {
            this.peekerFirstSeen = true;
            this.fire('peeker_first', activeP.root.position.clone());
          } else {
            this.fire('peeker', activeP.root.position.clone());
          }
        }
      }
      if (activeP.retreating) {
        activeP.ext = Math.max(0, activeP.ext - step * 2.2);
        if (activeP.ext <= 0.0005) {
          activeP.ext = 0;
          activeP.retreating = false;
          activeP.root.visible = false;
          if (activeP.seen) activeP.spent = true; // once it has been seen, that corner never peeks again
          activeP.seen = false;
          activeP.announced = false;
          activeP.dwell = 0;
          activeP.linger = 0;
          this.peekerActive = null;
          this.peekerCooldownUntil = elapsed + 28;
        }
      } else {
        activeP.ext = Math.min(1, activeP.ext + step * 0.78);
      }
    } else if (
      this.peekerModel && camOn && cam && elapsed > 3 && elapsed >= this.peekerCooldownUntil &&
      this.peekerSightings < 3
    ) {
      let best: Peeker | null = null;
      let bestScore = -Infinity;
      for (const q of this.peekers) {
        if (q.spent || q.ext > 0.001) continue;
        const dx = playerPos.x - q.x, dz = playerPos.z - q.z;
        const dist = Math.hypot(dx, dz);
        if (dist < q.hideR + 4.0 || dist > q.noticeR) continue;
        // The player has to be on the open side of the corner, never behind the buildings
        if (dx * q.nx < 1.0 && dz * q.nz < 1.0) continue;
        // It must lean out inside the player's forward view, never behind their back
        const tx = q.tx - cam.x, ty = q.y - 0.45 - cam.y, tz = q.tz - cam.z;
        const tl = Math.hypot(tx, ty, tz) || 1;
        const dot = (tx * cd.x + ty * cd.y + tz * cd.z) / tl;
        if (dot < 0.5) continue;
        if (!peekLos(q)) continue;
        const score = dot * 12 - dist * 0.35;
        if (score > bestScore) {
          bestScore = score;
          best = q;
        }
      }
      if (best) {
        best.ext = 0.0001;
        best.retreating = false;
        best.dwell = 0;
        best.linger = 0;
        best.announced = false;
        best.seen = false;
        this.peekerActive = best;
      }
    }

    for (const p of this.peekers) {
      if (p.ext <= 0.004) {
        p.root.visible = false;
        continue;
      }
      const e = p.ext * p.ext * (3 - 2 * p.ext); // smoothstep
      const o = -0.42 + e * (p.rPeak + 0.42); // tucked inside the corner -> leaning out past it
      p.root.visible = true;
      p.root.position.set(
        p.x + p.nx * o,
        p.y + Math.sin(elapsed * 1.5 + p.seed) * 0.022 * e,
        p.z + p.nz * o
      );

      // Face the player; once out, crane its head down toward them and lean on one side
      const yaw = Math.atan2(playerPos.x - p.root.position.x, playerPos.z - p.root.position.z);
      p.root.rotation.y = yaw + Math.sin(elapsed * 0.6 + p.seed) * 0.06;
      const dist = Math.hypot(playerPos.x - p.root.position.x, playerPos.z - p.root.position.z);
      const tiltX = THREE.MathUtils.clamp(
        Math.atan2(p.root.position.y + 0.02 - 1.56, Math.max(2.5, dist)) +
          Math.sin(elapsed * 1.05 + p.seed * 2.3) * 0.025,
        -0.3, 0.3
      );
      p.tilt.rotation.x = tiltX * (0.35 + 0.65 * e);
      p.tilt.rotation.z = p.side * (0.06 + 0.26 * e) + Math.sin(elapsed * 0.85 + p.seed) * 0.04 * e;
      p.tilt.position.x = Math.sin(elapsed * 0.55 + p.seed) * 0.02 * e;

      // Only mark seen & spend sighting budget when the player is ACTUALLY looking toward the peeker (dot > 0.78)!
      if (e > 0.55 && !p.seen && camOn && cam) {
        const sx = p.root.position.x - cam.x;
        const sy = p.root.position.y - cam.y;
        const sz = p.root.position.z - cam.z;
        const sl = Math.hypot(sx, sy, sz) || 1;
        const lookDot = (sx * cd.x + sy * cd.y + sz * cd.z) / sl;
        if (lookDot > 0.78) {
          p.seen = true;
          this.peekerSightings++;
        }
      }

      if (e > 0.4 && dist < p.noticeR) {
        const k = 1 - dist / p.noticeR;
        dread += (0.16 + 0.24 * k) * e;
      }
    }

    // --- Ambient landmark dread (kept light so it layers on top of the game's own dread) ---
    if (Math.abs(playerPos.x + 31.5) < 10 && Math.abs(playerPos.z - 129.0) < 10) dread += 0.05; // Vesper Square
    if (playerPos.x > -13.2 && playerPos.x < -8.2 && playerPos.z > 84.5 && playerPos.z < 107.5) dread += 0.04; // Grand Meridian frontage
    return dread;
  }

  public setAllLightsOff(): void {
    for (let i = 0; i < this.outerLights.length; i++) {
      this.outerLights[i].light.visible = false;
    }
  }
}

interface OuterMats {
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  paint: THREE.Material;
  paintYellow: THREE.Material;
  brickRed: THREE.Material;
  brickDark: THREE.Material;
  limestone: THREE.Material;
  stoneDark: THREE.Material;
  concrete: THREE.Material;
  stuccoTan: THREE.Material;
  slateBlue: THREE.Material;
  lawn: THREE.Material;
  gravel: THREE.Material;
  roof: THREE.Material;
  roofMoss: THREE.Material;
  windowDark: THREE.Material;
  windowLit: THREE.Material;
  windowAmber: THREE.Material;
  windowRed: THREE.Material;
  glass: THREE.Material;
  trim: THREE.Material;
  brass: THREE.Material;
  chrome: THREE.Material;
  wood: THREE.Material;
  woodDoor: THREE.Material;
  hedge: THREE.Material;
  leaf: THREE.Material;
  leafDark: THREE.Material;
  leafRust: THREE.Material;
  bark: THREE.Material;
  iron: THREE.Material;
  awningRed: THREE.Material;
  awningGreen: THREE.Material;
  awningViolet: THREE.Material;
  awningCream: THREE.Material;
  carTeal: THREE.Material;
  carMaroon: THREE.Material;
  carOchre: THREE.Material;
  carCream: THREE.Material;
  rubber: THREE.Material;
  trafficCone: THREE.Material;
  lampGlow: THREE.Material;
  neonViolet: THREE.Material;
  neonPink: THREE.Material;
  neonRed: THREE.Material;
  water: THREE.Material;
  intWall: THREE.Material;
  intWallCream: THREE.Material;
  intWallRose: THREE.Material;
  intFloor: THREE.Material;
  intTileLight: THREE.Material;
  intTileDark: THREE.Material;
  intCarpet: THREE.Material;
  intProp: THREE.Material;
  intWhite: THREE.Material;
  intShadow: THREE.Material;
  vinylRed: THREE.Material;
  porcelain: THREE.MeshStandardMaterial;
}

interface CornerCand {
  x: number;
  z: number;
  nx: number;
  nz: number;
  h: number;
}

interface Peeker {
  root: THREE.Group;
  tilt: THREE.Group;
  x: number;
  z: number;
  y: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  rPeak: number;
  ext: number;
  dwell: number;
  linger: number;
  announced: boolean;
  spent: boolean;
  retreating: boolean;
  seen: boolean;
  side: number;
  scale: number;
  seed: number;
  noticeR: number;
  hideR: number;
}
