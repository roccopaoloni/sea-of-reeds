import * as THREE from 'three';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { BoxCollider } from './collision';
import { HollowMilitia, OverwatcherEye, SeepMass } from './canonMonsters';
import { Crawler } from './crawler';
import {
  LevelHost, LevelWorld, Placement, Rift, boxCollider, loadProps, propClone, propField, slab, speckle, surface, swatch,
} from './level';
import { WatcherCrowd } from './watchers';

/** Cab centre. Every floor hangs off the same shaft, doors to the +Z side. */
const CAB = { x: 12, z: -35.6, half: 1.7 };
const FLOORS = { office: 0, safe: -40, deck: -90 } as const;
type Floor = keyof typeof FLOORS;

const WALK_W = 2.5;
const SEG = 3;
/** The gantry under −110, as corners. The elevator is at one end and the glass at the other. */
const PATH: Array<[number, number]> = [[12, -33.6], [12, 8], [-20, 8], [-20, 60]];
const LEG_1 = PATH[1][1] - PATH[0][1];
const LEG_2 = PATH[1][0] - PATH[2][0];
const VOID = 46;
/** Where it puts its face down across the last leg, and where the player has to be for it to start. */
const FACE_Z = 40;
const FACE_FROM = 21;

interface Segment {
  x: number;
  z: number;
  along: 'x' | 'z';
  s: number;
  mesh: THREE.Group;
  fall: number;
}

type Hymn = 'off' | 'sing' | 'slow' | 'silent';

/**
 * YELLOW. An office that kept running. While the machines sing, the thing that lives above the partitions is
 * asleep. When the song winds down you stand still, and it comes over the desks to see what you are.
 */
export class YellowTestWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, 4.4);
  private rift = new Rift(0xe0b040);
  private exitRift = new Rift(0xe0b040);
  private floor: Floor = 'office';
  private walls: Record<Floor, BoxCollider[]> = { office: [], safe: [], deck: [] };
  private cab = new THREE.Group();
  private cabDoors: THREE.Mesh[] = [];
  private cabLight = new THREE.PointLight(0xffe2a0, 7, 8, 1.5);
  private cabOpen = 1;
  private ride: { to: Floor; t: number; dur: number } | null = null;
  private marks = new THREE.Group();
  private face: 'none' | 'down' | 'gone' = 'none';
  private faceT = 0;
  private faceMid: THREE.Vector3 | null = null;
  private ownMark: THREE.Mesh | null = null;
  private riders = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 60 });
  private sitters = new WatcherCrowd({ farFadeStart: 30, farFadeEnd: 60 });
  private deskYaws: number[] = [];
  private officeLights: THREE.PointLight[] = [];
  private panelMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  private screenGlow: THREE.InstancedMesh | null = null;

  private hymn: Hymn = 'off';
  private hymnTimer = 4;
  private silences = 0;
  private crawler: Crawler;
  /** Where the player stood and faced when the music stopped: the pass is laid out around that. */
  private crawlAt = new THREE.Vector3();
  private crawlFwd = new THREE.Vector3();
  private crawlSide = 1;
  private crawlLamp = new THREE.PointLight(0xc8b27a, 0, 9, 1.4);
  private crawlT = 0;
  private noise = 0;
  private lunge = 0;
  private grace = 0;

  private terminalRead = false;
  private windowFace: Crawler;
  private faceTimer = -1;
  private safeOpen = 0;
  private safeOpened = false;
  private gunTaken = false;
  private gunMesh: THREE.Object3D | null = null;
  private safeDoor: THREE.Object3D | null = null;
  private shutter: THREE.Mesh;

  private segments: Segment[] = [];
  private giant: Crawler;
  private giantAngle = 0;
  private awake = false;
  private wakeSent = false;
  private wakeT = 0;
  private front = -30;
  private stun = 0;
  private floatCam = new THREE.Group();
  private floatLight = new THREE.SpotLight(0xfff0c8, 0, 40, 0.2, 0.5, 1.2);
  private deckEye: OverwatcherEye;
  private deckSeep: SeepMass;
  private safeMilitia: HollowMilitia;
  private cues = new Set<string>();
  private fog = new THREE.FogExp2(0x2a2108, 0.062);
  private hemi = new THREE.HemisphereLight(0xcaa84c, 0x2c2410, 0.42);
  private falling = false;
  private over = false;

  constructor(host: LevelHost) {
    super(host);
    this.label = 'SCP-093 // YELLOW TEST · 1974';
    this.space = 'house';
    this.objective = 'FIND THE OFFICE WITH A WINDOW';
    this.scene.background = this.fog.color.clone();
    this.scene.fog = this.fog;
    this.scene.add(this.hemi);

    this.rift.group.position.set(0, 0, 6.2);
    this.scene.add(this.rift.group);

    this.crawler = new Crawler(new THREE.Color(0x3a2f10), -5, 0.105, 0.004);
    this.crawler.material.uniforms.uBright.value = 2.6;
    this.crawler.group.visible = false;
    this.windowFace = new Crawler(new THREE.Color(0x4a3a10), -30, 0.2, 0.002);
    this.windowFace.mode = 'peer';
    this.windowFace.material.uniforms.uBright.value = 1.8;
    this.windowFace.group.position.set(-13.2, -2.2, -44.9);
    this.windowFace.group.visible = false;
    this.giant = new Crawler(new THREE.Color(0x3c300f), FLOORS.deck - VOID, 1.15, 0.0075);

    this.deckEye = new OverwatcherEye(
      [
        new THREE.Vector3(8, FLOORS.deck + 3.2, -16),
        new THREE.Vector3(6, FLOORS.deck + 3.4, 8),
        new THREE.Vector3(-12, FLOORS.deck + 3.2, 14),
        new THREE.Vector3(-16, FLOORS.deck + 3.6, 36),
      ],
      { speed: 2.8, beamLength: 13.5, beamRadius: 2.8 }
    );
    this.deckSeep = new SeepMass(new THREE.Color(0x3c300f), { radius: 1.35, armCount: 5, fogDensity: 0.0115 });
    this.deckSeep.group.position.set(PATH[1][0] - 1.2, FLOORS.deck + 0.04, PATH[1][1] + 0.4);
    this.safeMilitia = new HollowMilitia();
    this.safeMilitia.group.position.set(CAB.x, FLOORS.safe, -27.5);
    this.safeMilitia.group.visible = false;

    this.shutter = this.buildOffice();
    this.buildCab();
    this.buildSafeFloor();
    this.buildDeck();
    this.setupInteractables();
    ps1ifyStatic(this.scene);
    this.scene.add(this.crawler.group, this.windowFace.group, this.crawlLamp, this.deckEye.group, this.deckSeep.group, this.safeMilitia.group);
    void this.furnish();
  }

  // ------------------------------------------------------------------------------------------------ building

  private buildOffice(): THREE.Mesh {
    const carpet = surface(swatch(64, 64, 1, speckle('#5d4f2b', ['#4a3d20', '#6f5f36', '#3d331c'], 1.2)));
    const wall = surface(swatch(64, 64, 2, (c, w, h, r) => {
      speckle('#8d7a45', ['#7c6b3b', '#9a864f'], 0.5)(c, w, h, r);
      c.fillStyle = 'rgba(50,38,14,0.5)';
      for (let i = 0; i < 9; i++) c.fillRect((r() * w) | 0, 0, 1 + ((r() * 3) | 0), 10 + r() * 44);
      c.fillStyle = '#4c3f20';
      c.fillRect(0, h - 7, w, 7);
    }));
    const ceil = surface(swatch(64, 64, 3, (c, w, h, r) => {
      speckle('#857648', ['#6f6239', '#94855a'], 0.8, 1)(c, w, h, r);
      c.strokeStyle = '#4d4325';
      c.strokeRect(0.5, 0.5, w, h);
      c.fillStyle = 'rgba(70,45,12,0.6)';
      c.beginPath();
      c.arc(20, 40, 11, 0, 7);
      c.fill();
    }));
    const s = this.scene;
    const H = 2.75;
    s.add(slab(carpet, 0, -0.1, -15, 41, 0.2, 46, 2));
    s.add(slab(ceil, 0, H + 0.1, -13.2, 41, 0.2, 42, 1.3));
    s.add(slab(wall, -20.4, H / 2, -15, 0.2, H, 46, H));
    s.add(slab(wall, 20.4, H / 2, -15, 0.2, H, 46, H));
    s.add(slab(wall, 0, H / 2, 7.6, 41, H, 0.2, H));
    // Far wall, broken by the window office (x −15.5..−9.9) and the elevator (x 10.3..13.7)
    s.add(slab(wall, -18, H / 2, -33.8, 5, H, 0.2, H));
    s.add(slab(wall, 0.2, H / 2, -33.8, 20.2, H, 0.2, H));
    s.add(slab(wall, 17.1, H / 2, -33.8, 6.8, H, 0.2, H));
    s.add(slab(wall, 12, H - 0.12, -33.8, 3.4, 0.24, 0.2, H));
    this.walls.office.push(
      boxCollider(-20.4, -15, 0.2, 46, 0, 3), boxCollider(20.4, -15, 0.2, 46, 0, 3), boxCollider(0, 7.6, 41, 0.2, 0, 3),
      boxCollider(-18, -33.8, 5, 0.2, 0, 3), boxCollider(0.2, -33.8, 20.2, 0.2, 0, 3), boxCollider(17.1, -33.8, 6.8, 0.2, 0, 3)
    );
    s.add(slab(carpet, -13, -0.11, -39, 11, 0.2, 10.6, 2), slab(ceil, -13, H + 0.1, -39, 11, 0.2, 10.4, 1.3));
    s.add(slab(wall, -18.4, H / 2, -39, 0.2, H, 10.4, H), slab(wall, -7.6, H / 2, -39, 0.2, H, 10.4, H));
    s.add(slab(wall, -16.9, H / 2, -44.1, 3, H, 0.2, H), slab(wall, -9.2, H / 2, -44.1, 3.4, H, 0.2, H));
    s.add(slab(wall, -13.2, 0.42, -44.1, 4.8, 0.84, 0.2, H), slab(wall, -13.2, 2.6, -44.1, 4.8, 0.3, 0.2, H));
    this.walls.office.push(
      boxCollider(-18.4, -39, 0.2, 10.4, 0, 3), boxCollider(-7.6, -39, 0.2, 10.4, 0, 3), boxCollider(-13, -44.1, 11, 0.2, 0, 3),
      boxCollider(-13.2, -41, 1.7, 0.9, 0, 1.2)
    );
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 1.65),
      new THREE.MeshBasicMaterial({ color: 0xd8a638, transparent: true, opacity: 0.14, depthWrite: false })
    );
    pane.position.set(-13.2, 1.65, -44.0);
    s.add(pane);
    const beyond = new THREE.Mesh(new THREE.PlaneGeometry(70, 40), new THREE.MeshBasicMaterial({ color: 0x6b5114, fog: false }));
    beyond.position.set(-13.2, 2, -66);
    s.add(beyond);
    const slats = surface(swatch(8, 8, 4, speckle('#b39c5c', ['#8e7a42'], 0.4)));
    for (let i = 0; i < 7; i++) s.add(slab(slats, -13.2, 1.98 + i * 0.075, -43.93, 4.7, 0.02, 0.06, 1));

    // Shutters over the elevator until the note has been read
    const shut = slab(surface(swatch(32, 64, 5, (c, w, h, r) => {
      speckle('#6a6250', ['#59523f', '#7b735e'], 0.8)(c, w, h, r);
      c.fillStyle = '#2b281f';
      for (let y = 0; y < h; y += 8) c.fillRect(0, y, w, 2);
    })), CAB.x, 1.28, -33.72, 3.4, 2.56, 0.08, 2.56);
    s.add(shut);

    const panels: THREE.Vector3[] = [];
    for (let x = -16; x <= 16; x += 8) for (let z = -30; z <= 4; z += 6.8) panels.push(new THREE.Vector3(x, H - 0.01, z));
    panels.push(new THREE.Vector3(-13, H - 0.01, -38.6));
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1.25, 0.04, 0.62), this.panelMat, panels.length);
    const m = new THREE.Matrix4();
    const tint = new THREE.Color();
    panels.forEach((p, i) => {
      im.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      im.setColorAt(i, tint.setScalar((i * 7) % 5 === 0 ? 0.12 : (i * 3) % 7 === 0 ? 0.5 : 1));
    });
    s.add(im);
    for (const [x, z] of [[-13, -38.6], [-8, -23], [8, -23], [0, -9], [12, -30], [-13, -5]]) {
      const l = new THREE.PointLight(0xffdc86, 9, 15, 1.5);
      l.position.set(x, 2.4, z);
      this.officeLights.push(l);
      s.add(l);
    }
    return shut;
  }

  private buildCab(): void {
    const steel = surface(swatch(64, 64, 6, (c, w, h, r) => {
      speckle('#70634a', ['#5c5140', '#85775a'], 0.7)(c, w, h, r);
      c.fillStyle = '#322c20';
      for (let y = 8; y < h; y += 16) c.fillRect(0, y, w, 1);
    }), { metalness: 0.25, roughness: 0.6 });
    const k = CAB.half;
    this.cab.add(
      slab(steel, 0, -0.06, 0, k * 2, 0.12, k * 2, 1.7), slab(steel, 0, 2.58, 0, k * 2, 0.12, k * 2, 1.7),
      slab(steel, -k, 1.26, 0, 0.1, 2.6, k * 2, 1.7), slab(steel, k, 1.26, 0, 0.1, 2.6, k * 2, 1.7),
      slab(steel, 0, 1.26, -k, k * 2, 2.6, 0.1, 1.7)
    );
    for (const sgn of [-1, 1]) {
      const d = slab(steel, sgn * (k / 2), 1.26, k, k, 2.6, 0.06, 1.7);
      this.cabDoors.push(d);
      this.cab.add(d);
    }
    this.cabLight.position.set(0, 2.2, 0);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.03, 0.7), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
    bulb.position.y = 2.5;
    this.cab.add(this.cabLight, bulb);
    this.cab.position.set(CAB.x, 0, CAB.z);
    this.scene.add(this.cab);

    for (let i = 0; i < 14; i++) {
      const side = i < 5 ? 0 : i < 9 ? 1 : 2;
      const u = side === 0 ? -1.3 + i * 0.65 : side === 1 ? -0.95 + (i - 5) * 0.62 : -0.95 + (i - 9) * 0.5;
      this.riders.add(side === 0 ? u : side === 1 ? -1.33 : 1.33, 0, side === 0 ? -1.33 : u, 0, 0.97, 0);
    }
    // What they leave on the walls: a greasy outline each, and one more at the back, with no hat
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
          // Neck, sloping shoulders, arms hanging, a coat that widens, legs together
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
        // Grease runs
        for (let i = 0; i < 9; i++) {
          c.fillStyle = `rgba(18,11,3,${0.15 + r() * 0.3})`;
          c.fillRect(10 + ((r() * 36) | 0), 70 + ((r() * 20) | 0), 1, 20 + ((r() * 34) | 0));
        }
        // Thinner toward the feet, and uneven all over
        const px = c.getImageData(0, 0, w, h);
        for (let i = 3; i < px.data.length; i += 4) {
          const y = ((i / 4) | 0) / w / h;
          px.data[i] *= (1 - 0.6 * Math.max(0, y - 0.55) / 0.45) * (0.72 + r() * 0.28);
        }
        c.putImageData(px, 0, 0);
      });
      return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    };
    const mats = [stain(true, 31), stain(true, 32), stain(true, 33)];
    const geo = new THREE.PlaneGeometry(0.78, 1.82);
    const put = (m: THREE.Material, side: number, u: number, y = 0.93): THREE.Mesh => {
      const e = k - 0.06;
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

    this.riders.turnRate = 0.05;
    this.riders.build();
    this.riders.group.visible = false;
    this.cab.add(this.riders.group);
  }

  private buildSafeFloor(): void {
    const y = FLOORS.safe;
    const wall = surface(swatch(64, 64, 7, (c, w, h, r) => {
      speckle('#5b5232', ['#4b4328', '#6b613d'], 0.9)(c, w, h, r);
      c.fillStyle = 'rgba(20,16,6,0.55)';
      for (let i = 0; i < 5; i++) c.fillRect(0, (r() * h) | 0, w, 1);
    }));
    const tiles = surface(swatch(32, 32, 8, (c, w, h, r) => {
      speckle('#6e6238', ['#5d5330', '#7e7145'], 0.8)(c, w, h, r);
      c.strokeStyle = '#2e2814';
      c.strokeRect(0.5, 0.5, w, h);
    }));
    const s = this.scene;
    const z0 = CAB.z + CAB.half;
    const len = 16;
    s.add(slab(tiles, CAB.x, y - 0.1, z0 + len / 2, 3.5, 0.2, len, 0.8));
    s.add(slab(wall, CAB.x, y + 2.66, z0 + len / 2, 3.5, 0.2, len, 2.5));
    for (const g of [-1.75, 1.75]) {
      s.add(slab(wall, CAB.x + g, y + 1.28, z0 + len / 2, 0.1, 2.7, len, 2.5));
      this.walls.safe.push(boxCollider(CAB.x + g, z0 + len / 2, 0.1, len, y, y + 3));
    }
    s.add(slab(wall, CAB.x, y + 1.28, z0 + len, 3.5, 2.7, 0.1, 2.5));
    this.walls.safe.push(boxCollider(CAB.x, z0 + len, 3.5, 0.1, y, y + 3), boxCollider(CAB.x, z0 + len - 0.6, 0.9, 0.9, y, y + 1.4));
    const l = new THREE.PointLight(0xffcf70, 7, 9, 1.5);
    l.position.set(CAB.x, y + 2.2, z0 + len - 2.4);
    const l2 = new THREE.PointLight(0xffcf70, 2.4, 6, 1.5);
    l2.position.set(CAB.x, y + 2.2, z0 + 5);
    s.add(l, l2);
  }

  private buildDeck(): void {
    const y = FLOORS.deck;
    const grate = surface(swatch(32, 32, 9, (c, w, h) => {
      c.fillStyle = '#14110a';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#7a6c42';
      for (let i = 0; i < w; i += 4) c.fillRect(i, 0, 1, h);
      for (let i = 0; i < h; i += 8) c.fillRect(0, i, w, 2);
    }), { metalness: 0.2 });
    const rail = surface(swatch(8, 8, 10, speckle('#8b7433', ['#5a4a20'], 0.6)));
    const edge = WALK_W / 2 - 0.04;
    let s = 0;
    for (let i = 0; i < PATH.length - 1; i++) {
      const [ax, az] = PATH[i];
      const [bx, bz] = PATH[i + 1];
      const along = ax === bx ? 'z' : 'x';
      const delta = along === 'z' ? bz - az : bx - ax;
      const total = Math.abs(delta);
      const n = Math.round(total / SEG);
      const L = total / n;
      for (let k = 0; k < n; k++) {
        const c = (k + 0.5) * L * Math.sign(delta);
        const g = new THREE.Group();
        g.add(slab(grate, 0, -0.06, 0, along === 'x' ? L : WALK_W, 0.12, along === 'z' ? L : WALK_W, 1));
        // Corners stay open so one leg runs into the next
        const open = (k === 0 && i > 0) || (k === n - 1 && i < PATH.length - 2);
        if (!open) {
          for (const side of [-edge, edge]) {
            for (const h of [0.55, 1.05]) {
              g.add(along === 'z' ? slab(rail, side, h, 0, 0.05, 0.05, L, 1) : slab(rail, 0, h, side, L, 0.05, 0.05, 1));
            }
            g.add(along === 'z' ? slab(rail, side, 0.5, L / 2, 0.06, 1.1, 0.06, 1) : slab(rail, L / 2, 0.5, side, 0.06, 1.1, 0.06, 1));
          }
        }
        const x = along === 'x' ? ax + c : ax;
        const z = along === 'z' ? az + c : az;
        g.position.set(x, y, z);
        this.scene.add(g);
        this.segments.push({ x, z, along, s: s + (k + 0.5) * L, mesh: g, fall: 0 });
      }
      s += total;
    }
    for (const [cx, cz] of [PATH[1], PATH[2]]) this.scene.add(slab(grate, cx, y - 0.07, cz, WALK_W, 0.12, WALK_W, 1));
    this.exitRift.group.position.set(PATH[3][0], y, PATH[3][1] - 0.8);
    this.scene.add(this.exitRift.group);
    this.giant.group.position.set(0, y - VOID, 10);
    this.giant.group.visible = false;
    this.scene.add(this.giant.group);
    this.floatCam.position.set(4, y + 2.4, -20);
    this.floatLight.target.position.set(CAB.x, y, -20);
    this.scene.add(this.floatCam, this.floatLight, this.floatLight.target);
  }

  private async furnish(): Promise<void> {
    const src = await loadProps();
    const panels: Placement[] = [];
    const desks: Placement[] = [];
    const chairs: Placement[] = [];
    const screens: Placement[] = [];
    const phones: Placement[] = [];
    const cabs: Placement[] = [];
    const P = 3.22;
    for (let cx = 0; cx < 6; cx++) {
      for (let cz = 0; cz < 5; cz++) {
        const x = -16.2 + cx * 6.1 + (cz % 2) * 0.9;
        const z = -28.2 + cz * 6.2;
        if (Math.hypot(x, z - 4) < 4 || (x > 8.6 && cz === 0)) continue;
        const flip = (cx + cz) % 2 === 0 ? 1 : -1;
        // Back, two sides, and half a front
        for (const o of [-0.8, 0.8]) {
          panels.push({ x: x + o, y: 0, z: z - flip * (P / 2) });
          panels.push({ x: x - P / 2, y: 0, z: z + o, yaw: Math.PI / 2 });
          panels.push({ x: x + P / 2, y: 0, z: z + o, yaw: Math.PI / 2 });
        }
        panels.push({ x: x + 0.8, y: 0, z: z + flip * (P / 2) });
        this.walls.office.push(
          boxCollider(x, z - flip * (P / 2), P, 0.08, 0, 1.5),
          boxCollider(x - P / 2, z, 0.08, P, 0, 1.5), boxCollider(x + P / 2, z, 0.08, P, 0, 1.5),
          boxCollider(x + 0.8, z + flip * (P / 2), P / 2, 0.08, 0, 1.5),
          boxCollider(x, z - flip * 1.1, 1.5, 0.75, 0, 1.1)
        );
        const yaw = flip > 0 ? 0 : Math.PI;
        desks.push({ x, y: 0, z: z - flip * 1.1, yaw });
        screens.push({ x: x - 0.2, y: 0.75, z: z - flip * 1.15, yaw });
        if ((cx * 3 + cz) % 3 === 0) phones.push({ x: x + 0.5, y: 0.75, z: z - flip, yaw: yaw + 0.4 });
        if ((cx + cz * 2) % 4 === 0) cabs.push({ x: x + 1.2, y: 0, z: z + flip * 1.1, yaw: yaw + Math.PI });
        if ((cx * 5 + cz * 3) % 3 !== 0) {
          chairs.push({ x: x + 0.1, y: 0, z: z - flip * 0.35, yaw });
          // They face their work. For now.
          const work = flip > 0 ? Math.PI : 0;
          this.sitters.add(x + 0.05, -0.36, z - flip * 0.32, work, 0.97, 0);
          this.deskYaws.push(work);
        } else {
          chairs.push({ x: x + 0.6, y: 0, z: z + flip * 0.5, yaw: cx * 1.3 });
        }
      }
    }
    this.sitters.turnRate = 0;
    this.sitters.headLead = 0;
    this.sitters.build(false);
    this.scene.add(this.sitters.group);

    desks.push({ x: -13.2, y: 0, z: -41, yaw: 0 });
    screens.push({ x: -13.0, y: 0.75, z: -41.05, yaw: 0 });
    phones.push({ x: -12.6, y: 0.75, z: -40.9, yaw: 0.3 });
    chairs.push({ x: -14.9, y: 0, z: -42.3, yaw: 0.5 });
    cabs.push({ x: -18, y: 0, z: -37, yaw: Math.PI / 2 }, { x: -18, y: 0, z: -37.6, yaw: Math.PI / 2 });
    this.scene.add(
      propField(src, 'P_Partition', panels), propField(src, 'P_Desk', desks), propField(src, 'P_Chair', chairs),
      propField(src, 'P_Terminal', screens), propField(src, 'P_Phone', phones), propField(src, 'P_Cabinet', cabs),
      propField(src, 'P_Cooler', [{ x: 5.4, y: 0, z: -33.4 }, { x: -20, y: 0, z: -12, yaw: Math.PI / 2 }])
    );
    const donut = propClone(src, 'P_Donut');
    donut.position.set(-13.75, 0.755, -40.85);
    this.scene.add(donut);

    const sy = FLOORS.safe;
    const safe = propClone(src, 'P_Safe');
    safe.position.set(CAB.x, sy, -18.5);
    safe.rotation.y = Math.PI;
    const door = propClone(src, 'P_SafeDoor');
    door.position.set(CAB.x + 0.36, sy + 0.55, -18.8);
    door.rotation.y = Math.PI;
    this.safeDoor = door;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.035, 0.09), new THREE.MeshStandardMaterial({ color: 0xcdbd90, emissive: 0x332a10 }));
    gun.position.set(CAB.x, sy + 0.54, -18.6);
    this.gunMesh = gun;
    this.scene.add(safe, door, gun);

    const tanks: Placement[] = [];
    const broken: Placement[] = [];
    const base = FLOORS.deck - VOID;
    for (let ix = -12; ix <= 12; ix++) {
      for (let iz = -11; iz <= 13; iz++) {
        const x = ix * 8.5;
        const z = iz * 8.5 + 8;
        const r = Math.hypot(x, z - 10);
        if (r > 24 && r < 44) continue;
        const h = Math.abs(Math.sin(ix * 12.9 + iz * 78.2) * 43758.5) % 1;
        (h < 0.6 ? broken : tanks).push({ x, y: base, z, scale: 1.7, roll: h < 0.22 ? 0.5 + h : 0, yaw: h * 6 });
      }
    }
    this.scene.add(propField(src, 'P_Tank', [...tanks, ...broken]));
    const lit = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1.42, 1.42, 5.8, 8), new THREE.MeshBasicMaterial({ color: 0x8a6a18 }), tanks.length
    );
    const m = new THREE.Matrix4();
    tanks.forEach((p, i) => lit.setMatrixAt(i, m.makeTranslation(p.x, p.y + 5.4, p.z)));
    lit.computeBoundingSphere();
    this.scene.add(lit);
    const gmat = surface(swatch(64, 64, 11, speckle('#3a3014', ['#2a220d', '#4d401d'], 1)));
    gmat.map!.repeat.set(40, 40);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), gmat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = base;
    this.scene.add(ground);
    this.floatCam.add(propClone(src, 'P_FloatCam'));
  }

  private setupInteractables(): void {
    const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    this.interactables.push(
      {
        id: 'y_donut', label: 'E · DONUT', position: at(-13.75, 0.85, -40.85), radius: 1.7,
        enabled: () => this.floor === 'office' && !this.cues.has('donut'),
        onInteract: () => this.cue('donut', 'yellow_donut'),
      },
      {
        id: 'y_terminal', label: 'E · READ SCREEN', position: at(-13.0, 1.0, -41.05), radius: 2.1,
        enabled: () => this.floor === 'office' && !this.terminalRead,
        onInteract: () => this.readTerminal(),
      },
      {
        id: 'y_lift', label: 'E · DOWN', position: at(CAB.x, 1.2, CAB.z - 0.6), radius: 2.4,
        enabled: () => !this.ride && this.inCab() && (this.floor === 'office' ? this.terminalRead : this.floor === 'safe' && this.gunTaken),
        onInteract: () => this.host.act(this.floor === 'office' ? 'lift_safe' : 'lift_deck'),
      },
      {
        id: 'y_lift2', label: 'E · DOWN', position: at(CAB.x, FLOORS.safe + 1.2, CAB.z - 0.6), radius: 2.4,
        enabled: () => !this.ride && this.inCab() && this.floor === 'safe' && this.gunTaken,
        onInteract: () => this.host.act('lift_deck'),
      },
      {
        id: 'y_safe', label: 'E · 31 · 7 · 19', position: at(CAB.x, FLOORS.safe + 0.7, -18.9), radius: 2.2,
        enabled: () => this.floor === 'safe' && !this.safeOpened,
        onInteract: () => this.host.act('safe_open'),
      },
      {
        id: 'y_gun', label: 'E · TAKE IT', position: at(CAB.x, FLOORS.safe + 0.6, -18.7), radius: 2.2,
        enabled: () => this.floor === 'safe' && this.safeOpen > 0.8 && !this.gunTaken,
        onInteract: () => this.host.act('gun_taken'),
      }
    );
  }

  // --------------------------------------------------------------------------------------------- level contract

  private inCab(): boolean {
    const p = this.host.player.pos;
    return Math.abs(p.x - CAB.x) < CAB.half && Math.abs(p.z - CAB.z) < CAB.half + 0.1;
  }

  public override colliders(): BoxCollider[] {
    const y = FLOORS[this.floor];
    const k = CAB.half;
    const list = [
      ...this.walls[this.floor],
      boxCollider(CAB.x - k, CAB.z, 0.12, k * 2, y, y + 3), boxCollider(CAB.x + k, CAB.z, 0.12, k * 2, y, y + 3),
      boxCollider(CAB.x, CAB.z - k, k * 2, 0.12, y, y + 3),
    ];
    if (this.ride || (this.floor === 'office' && this.shutter.position.y < 3.2)) list.push(boxCollider(CAB.x, CAB.z + k, k * 2, 0.16, y, y + 3));
    return list;
  }

  public override floorAt(x: number, z: number): number {
    const y = FLOORS[this.floor];
    if (this.floor !== 'deck') return y;
    if (Math.abs(x - CAB.x) < CAB.half + 0.3 && z < CAB.z + CAB.half + 0.4) return y;
    return this.holds(x, z) ? y : y - 60;
  }

  /** Is there still walkway here? */
  private holds(x: number, z: number): boolean {
    let gone = false;
    for (const s of this.segments) {
      const hx = s.along === 'x' ? SEG / 2 + 0.15 : WALK_W / 2;
      const hz = s.along === 'z' ? SEG / 2 + 0.15 : WALK_W / 2;
      if (Math.abs(x - s.x) > hx || Math.abs(z - s.z) > hz) continue;
      if (s.fall <= 0.25) return true;
      gone = true;
    }
    return !gone && [PATH[1], PATH[2]].some(([cx, cz]) => Math.abs(x - cx) <= WALK_W / 2 && Math.abs(z - cz) <= WALK_W / 2);
  }

  public override constrain(prev: THREE.Vector3, pos: THREE.Vector3): void {
    if (this.floor !== 'deck' || this.falling) return;
    if (this.face === 'down') pos.z = Math.min(pos.z, Math.max(prev.z, FACE_Z - 4.4));
    const M = 0.26;
    const solid = (x: number, z: number): boolean => {
      if (Math.abs(x - CAB.x) < CAB.half - 0.2 && z < CAB.z + CAB.half + 0.6 && z > CAB.z - CAB.half) return true;
      for (const s of this.segments) {
        // The railings stay true even where the floor is gone, so the only way off is down
        const hx = s.along === 'x' ? SEG / 2 + 0.1 : WALK_W / 2 - M;
        const hz = s.along === 'z' ? SEG / 2 + 0.1 : WALK_W / 2 - M;
        if (Math.abs(x - s.x) <= hx && Math.abs(z - s.z) <= hz) return true;
      }
      return [PATH[1], PATH[2]].some(([cx, cz]) => Math.abs(x - cx) <= WALK_W / 2 - M && Math.abs(z - cz) <= WALK_W / 2 - M);
    };
    if (solid(pos.x, pos.z)) return;
    if (solid(pos.x, prev.z)) pos.z = prev.z;
    else if (solid(prev.x, pos.z)) pos.x = prev.x;
    else {
      pos.x = prev.x;
      pos.z = prev.z;
    }
  }

  public override stand(x: number, z: number): number | null {
    const y = FLOORS[this.floor];
    if (this.floor === 'deck') return this.holds(x, z) ? y : null;
    if (this.floor === 'safe') return Math.abs(x - CAB.x) < 1.4 && z < -19.6 && z > -33 ? y : null;
    if (Math.abs(x) > 19.6 || z > 6.8 || z < -33) return null;
    const hit = this.walls.office.some((b) => x > b.minX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < b.maxZ + 0.3);
    return hit ? null : y;
  }

  private facing(cam: THREE.PerspectiveCamera, at: THREE.Vector3): number {
    return at.clone().sub(cam.getWorldPosition(new THREE.Vector3())).normalize().dot(cam.getWorldDirection(new THREE.Vector3()));
  }

  public override photo(cam: THREE.PerspectiveCamera): string | null {
    if (this.floor !== 'deck') return null;
    const chest = this.giant.group.position.clone();
    chest.y += 14;
    if (this.facing(cam, chest) > 0.75) return 'photo_giant';
    return this.facing(cam, this.floatCam.position) > 0.9 ? 'yellow_cam' : null;
  }

  public override fire(cam: THREE.PerspectiveCamera): boolean {
    const head = this.giant.rig?.head;
    if (!this.awake || !head || !this.host.rig.strange) return false;
    if (this.facing(cam, head.getWorldPosition(new THREE.Vector3())) < 0.78 && this.facing(cam, this.faceAt()!) < 0.78) return false;
    this.stun = 2.2;
    if (this.face === 'down' && this.faceT > 0.9) {
      // One shot clears the way for everybody
      this.host.act('face_shot');
      return true;
    }
    this.giant.material.uniforms.uStagger.value = 1;
    this.host.audio.playUncleanBellow(2.2);
    return true;
  }

  /** The middle of its face. The head turns about the base of the neck, which is metres lower. */
  private faceAt(): THREE.Vector3 | null {
    const head = this.giant.rig?.head;
    if (!head) return null;
    if (!this.faceMid) {
      const box = new THREE.Box3();
      const inv = head.matrixWorld.clone().invert();
      head.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld.clone().premultiply(inv)));
      });
      this.faceMid = new THREE.Vector3((box.min.x + box.max.x) / 2, THREE.MathUtils.lerp(box.min.y, box.max.y, 0.7), (box.min.z + box.max.z) / 2);
    }
    return head.localToWorld(this.faceMid.clone());
  }

  /** It remembers something, and takes its face off the walkway. */
  private lift(): void {
    const h = this.host;
    this.face = 'gone';
    this.faceT = 0;
    this.stun = 2.6;
    this.giant.material.uniforms.uStagger.value = 1;
    h.audio.playUncleanBellow(1.4);
    h.horror.holdBreath(2);
    h.shake(0.04);
    window.setTimeout(() => h.voice.line('yellow_face_shot', true), 700);
  }

  public override enter(): void {
    this.host.voice.line('yellow_intro');
  }

  private cue(key: string, line: string, interrupt = false): void {
    if (this.cues.has(key)) return;
    this.cues.add(key);
    this.host.voice.line(line, interrupt);
  }

  private readTerminal(): void {
    this.host.openModal(() =>
      this.host.ui.showTerminal('FAITHFUL OS', [
        {
          name: 'TO WHOEVER SITS HERE',
          body: 'Gone to lunch.\n\nFIFTY-FOUR.   31 R · 7 L · 19 R\n\nIt does not kill them. But they stop, and for a moment I think they know who they were.\n\n                          S. MILAMITZ',
        },
        {
          name: 'HYMNAL',
          body: 'PLAYING ON ALL FLOORS\n\nDo not stop playback.\nIt sleeps while we sing.\n\nOPERATORS ON DUTY ....... 0',
        },
        { name: 'ATTENDANCE', body: 'PRESENT ................. 0\nABSENT .................. 0\nSTILL HERE ............ 614' },
      ], () => this.host.act('terminal_read'))
    );
  }

  public override apply(action: string): void {
    const h = this.host;
    if (action === 'terminal_read' && !this.terminalRead) {
      this.terminalRead = true;
      this.faceTimer = 0;
      this.hymn = 'off';
      this.hymnTimer = 15;
      this.crawler.group.visible = false;
      h.horror.holdBreath(4);
    } else if (action === 'lift_safe' || action === 'lift_deck') {
      const to: Floor = action === 'lift_safe' ? 'safe' : 'deck';
      if (this.ride || this.floor === to) return;
      this.hymn = 'off';
      this.crawler.group.visible = false;
      this.ride = { to, t: 0, dur: to === 'safe' ? 32 : 11 };
      // Stragglers are in the cab whether they like it or not
      if (!this.inCab()) h.player.pos.set(CAB.x, FLOORS[this.floor], CAB.z);
      h.audio.playElevatorCue('ding');
    } else if (action === 'safe_open' && !this.safeOpened) {
      this.safeOpened = true;
      void h.audio.playOneShot('sfx_clasp', { volume: 0.5, rate: 0.8 });
      window.setTimeout(() => void h.audio.playOneShot('sfx_creak', { volume: 0.6, rate: 0.7, maxDuration: 1.6 }), 500);
    } else if (action === 'gun_taken' && !this.gunTaken) {
      this.gunTaken = true;
      if (this.gunMesh) this.gunMesh.visible = false;
      this.safeMilitia.group.visible = true;
      h.rig.setStrangeGun(true, 6);
      h.rig.setPistolDrawn(true);
      void h.audio.playOneShot('sfx_clasp', { volume: 0.55 });
      h.audio.playSubDrop(0.7, 1.6);
      this.cue('gun', 'yellow_safe', true);
    } else if (action === 'hymn_slow') {
      if (this.floor === 'office' && !this.ride && this.hymn === 'sing') this.windDown();
    } else if (action === 'wake') {
      this.wake();
    } else if (action === 'face_shot') {
      if (this.face === 'down') this.lift();
    }
  }

  public override retry(): void {
    const p = this.host.player;
    this.falling = false;
    this.over = false;
    this.lunge = 0;
    this.noise = 0;
    this.grace = 3;
    if (this.floor === 'deck') {
      for (const s of this.segments) {
        s.fall = 0;
        s.mesh.visible = true;
        s.mesh.position.y = FLOORS.deck;
        s.mesh.rotation.set(0, 0, 0);
      }
      this.awake = false;
      this.face = 'none';
      this.wake();
      p.pos.set(PATH[1][0] - 3, FLOORS.deck, PATH[1][1]);
      p.yaw = Math.PI / 2;
      p.pitch = 0;
      this.host.rig.setStrangeGun(true, 6);
      this.host.rig.setPistolDrawn(true);
      this.host.voice.line('yellow_retry', true);
    } else {
      p.pos.copy(this.spawnPos);
      p.yaw = 0;
      this.hymn = 'off';
      this.hymnTimer = 1;
      this.crawler.group.visible = false;
    }
  }

  // ------------------------------------------------------------------------------------------------- the frame

  public update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    this.rift.update(elapsed);
    this.exitRift.update(elapsed);
    this.grace = Math.max(0, this.grace - dt);

    if (this.ride) this.updateRide(dt);
    else this.cabOpen = THREE.MathUtils.lerp(this.cabOpen, 1, dt * 3);
    this.cabDoors.forEach((d, i) => (d.position.x = (i ? 1 : -1) * (CAB.half / 2 + this.cabOpen * CAB.half * 0.94)));
    this.shutter.position.y = THREE.MathUtils.clamp(this.shutter.position.y + (this.terminalRead && this.faceTimer > 8 ? dt * 0.8 : 0), 1.28, 3.86);
    this.safeOpen = THREE.MathUtils.clamp(this.safeOpen + (this.safeOpened ? dt * 0.55 : 0), 0, 1);
    if (this.safeDoor) this.safeDoor.rotation.y = Math.PI - this.safeOpen * 1.9;

    if (this.floor === 'office') this.updateOffice(dt, elapsed);
    else if (this.floor === 'safe') {
      if (this.ride) return;
      this.space = 'concrete';
      this.hush = false;
      this.dread = 0.3;
      this.objective = this.gunTaken ? 'DOWN AGAIN' : this.safeOpened ? 'TAKE IT' : 'THE SAFE';
      this.readout = 'FL −54';
      if (this.host.player.pos.z > -32.5) this.cue('f54', 'yellow_f54');
      if (this.safeMilitia.group.visible) {
        const distM = this.host.player.pos.distanceTo(this.safeMilitia.group.position);
        const mRes = this.safeMilitia.update(dt, elapsed, this.host.player.pos, distM < 11.5, {
          camera: this.host.camera,
          maxChaseDist: 16.0,
        });
        if (mRes.stepped) this.host.horror.militiaBellStep(this.safeMilitia.group.position, 0.72);
        if (mRes.arcShock || distM < 4.5) {
          this.safeMilitia.group.visible = false;
          this.host.blackout(0.16);
          this.host.horror.arcCrack(this.safeMilitia.group.position, 0.95);
          this.host.glitch(0.65);
          this.host.shake(0.025);
        }
      }
    } else this.updateDeck(dt, elapsed);
  }

  private updateOffice(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const lit = this.hymn === 'silent' ? 0.07 : this.hymn === 'slow' ? 0.35 + 0.35 * Math.abs(Math.sin(elapsed * 9)) : 1;
    this.officeLights.forEach((l, i) => {
      const buzz = i === 2 && Math.sin(elapsed * 23) * Math.sin(elapsed * 3.1) > 0.5 ? 0.3 : 1;
      l.intensity = THREE.MathUtils.lerp(l.intensity, 26 * lit * buzz, Math.min(1, dt * 12));
    });
    this.panelMat.color.setRGB(lit, 0.91 * lit, 0.66 * lit);
    this.hemi.intensity = 0.16 + 0.95 * lit;
    this.sitters.update(h.camera.position, elapsed);
    // One dying tube that happens to be wherever it is
    this.crawlLamp.intensity = this.crawler.group.visible ? 5 + Math.sin(elapsed * 31) * 2 : 0;
    this.crawlLamp.position.copy(this.crawler.group.position).addScaledVector(this.crawlFwd, 1.6);
    this.crawlLamp.position.y = 2.3;
    if (this.ride) return;

    this.space = 'house';
    this.hush = this.hymn !== 'sing' || this.silences === 0;
    const inManager = p.pos.z < -34.2 && p.pos.x < -7;
    if (p.pos.z < -20 && this.hymn !== 'silent' && this.hymn !== 'slow') this.cue('manager', 'yellow_manager');
    this.objective =
      this.hymn === 'silent' ? 'DO NOT MOVE'
      : this.hymn === 'slow' ? 'STOP WALKING'
      : !this.terminalRead ? 'FIND THE OFFICE WITH A WINDOW'
      : this.inCab() ? 'FIFTY-FOUR' : 'ELEVATOR';
    this.readout = this.hymn === 'silent' ? 'AUDIO: NONE' : 'AUDIO: HYMN';
    this.readoutWarn = this.hymn === 'silent' || this.hymn === 'slow';

    if (this.faceTimer >= 0 && this.faceTimer < 20) this.updateWindowFace(dt, elapsed);

    this.hymnTimer -= dt;
    switch (this.hymn) {
      case 'off':
        if (this.faceTimer < 0 || this.faceTimer > 12) this.dread = THREE.MathUtils.lerp(this.dread, 0.2, dt);
        if (this.hymnTimer <= 0) this.sing();
        break;
      case 'sing':
        this.dread = THREE.MathUtils.lerp(this.dread, 0.16, dt * 0.8);
        if (this.hymnTimer <= 0) {
          // Never begin while somebody is reading, or before they have left the mirror
          if (!this.host.leads || inManager || this.inCab() || (this.silences === 0 && p.pos.z > -2)) this.sing(1);
          else this.host.act('hymn_slow');
        }
        break;
      case 'slow':
        this.dread = THREE.MathUtils.lerp(this.dread, 0.75, dt);
        if (this.hymnTimer <= 0) this.beginSilence();
        break;
      case 'silent':
        this.updateSilence(dt, elapsed);
        break;
    }
  }

  /** You read the note, and look up, and somebody is looking in. The window is on the hundred and fifteenth floor. */
  private updateWindowFace(dt: number, elapsed: number): void {
    const h = this.host;
    const before = this.faceTimer;
    this.faceTimer += dt;
    const past = (t: number): boolean => before < t && this.faceTimer >= t;
    if (past(0.5)) h.horror.knock(new THREE.Vector3(-13.2, 1.6, -44), 2, 0.7);
    const f = this.windowFace;
    f.group.visible = this.faceTimer > 1.2 && this.faceTimer < 11;
    f.headYaw = Math.sin(elapsed * 0.6) * 0.12;
    f.update(elapsed);
    const head = f.rig?.head;
    if (head && f.group.visible) {
      // Bring the head itself to the middle of the glass, whatever the model's proportions
      f.group.updateMatrixWorld(true);
      const w = head.getWorldPosition(new THREE.Vector3());
      const z = THREE.MathUtils.lerp(-49, -45.9, THREE.MathUtils.smoothstep(this.faceTimer, 1.2, 4));
      const sink = this.faceTimer > 9 ? (this.faceTimer - 9) * 1.4 : 0;
      f.group.position.x += -13.2 - w.x;
      f.group.position.y += 1.3 - sink - w.y;
      f.group.position.z += z - w.z;
    }
    if (past(1.6)) {
      h.horror.stinger(0.9, 2.4);
      h.glitch(0.7);
      this.dread = 1;
    }
    if (past(4.6)) this.cue('term', 'yellow_terminal', true);
    if (past(12)) this.cue('liftgo', 'yellow_elevator_go');
  }

  private sing(phrases = 2 + (this.silences % 2)): void {
    this.hymn = 'sing';
    for (let i = 0; i < phrases; i++) {
      window.setTimeout(() => {
        if (this.hymn !== 'sing' || this.floor !== 'office' || this.ride) return;
        const a = i * 2.4 + this.silences;
        const p = this.host.player.pos;
        this.host.horror.hymn({ pos: new THREE.Vector3(p.x + Math.sin(a) * 5, 1.2, p.z + Math.cos(a) * 5), power: 1.5 });
      }, i * 7900);
    }
    this.hymnTimer = phrases * 7.9;
  }

  private windDown(): void {
    this.hymn = 'slow';
    this.hymnTimer = this.host.horror.hymn({ power: 1.3, slow: 0.52, detune: -420 }) || 4;
    if (this.silences === 0) this.host.voice.line('yellow_hymn_warn', true);
  }

  private get silenceLength(): number {
    return 7.5 + Math.min(3, this.silences);
  }

  private beginSilence(): void {
    const p = this.host.player.pos;
    this.hymn = 'silent';
    this.hymnTimer = this.silenceLength;
    this.noise = 0;
    this.lunge = 0;
    this.grace = 0.6;
    this.crawlT = 0;
    const yaw = this.host.player.yaw;
    this.crawlAt.copy(p);
    this.crawlFwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.crawlSide = this.silences % 2 ? 1 : -1;
    this.crawler.group.position.copy(this.crawlPoint(0));
    this.crawler.group.visible = true;
    this.host.horror.holdBreath(this.hymnTimer);
    void this.host.audio.playOneShot('sfx_switch', { volume: 0.5, rate: 0.6 });
  }

  /** In from one edge of your view, across it close enough to smell, and then behind you, where you may not look. */
  private crawlPoint(t: number): THREE.Vector3 {
    const near = this.silences === 0 ? 3 : 1.9;
    const u = t * 2 - 1;
    const side = this.crawlSide * (u < 0 ? u * 8 : u * 3.4);
    const ahead = u < 0 ? near + u * u * 5.5 : near - u * u * 8;
    const f = this.crawlFwd;
    return new THREE.Vector3(this.crawlAt.x + f.x * ahead - f.z * side, 0.95, this.crawlAt.z + f.z * ahead + f.x * side);
  }

  private updateSilence(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const c = this.crawler;
    this.dread = THREE.MathUtils.lerp(this.dread, 0.95, dt * 1.5);
    if (this.lunge > 0) {
      this.lunge += dt;
      c.rear = Math.min(0.5, c.rear + dt * 2);
      c.group.visible = true;
      c.headYaw = 0;
      // Its face arrives in front of yours, wherever you were looking
      const f = h.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      c.group.rotation.y = Math.atan2(-f.x, -f.z);
      c.material.uniforms.uAlert.value = 1;
      c.update(elapsed);
      const head = c.rig?.head;
      if (head) {
        c.group.updateMatrixWorld(true);
        const w = head.getWorldPosition(new THREE.Vector3());
        const reach = THREE.MathUtils.lerp(3.4, 0.62, Math.min(1, (this.lunge / 0.7) ** 2));
        const want = h.camera.position.clone().addScaledVector(f, reach);
        want.y -= 0.34;
        c.group.position.add(want.sub(w));
      }
      p.pitch = THREE.MathUtils.lerp(p.pitch, 0.06, Math.min(1, dt * 8));
      this.crawlLamp.position.copy(h.camera.position).addScaledVector(f, -0.4);
      if (this.lunge > 0.85 && !this.over) {
        this.over = true;
        c.group.visible = false;
        h.taken();
      }
      return;
    }
    const t = 1 - this.hymnTimer / this.silenceLength;
    // Slow in the middle, where you are
    const e = THREE.MathUtils.clamp(t + Math.sin(t * Math.PI * 2) * 0.115, 0, 1);
    const prev = c.group.position.clone();
    c.group.position.copy(this.crawlPoint(e));
    c.phase += Math.hypot(c.group.position.x - prev.x, c.group.position.z - prev.z) * 2.2;
    c.group.position.y = 0.95 + Math.abs(Math.sin(c.phase)) * 0.12;
    const next = this.crawlPoint(Math.min(1, e + 0.02)).sub(this.crawlPoint(Math.max(0, e - 0.02)));
    const dir = Math.atan2(next.x, next.z);
    c.group.rotation.y = dir;
    const look = Math.atan2(p.pos.x - c.group.position.x, p.pos.z - c.group.position.z) - dir;
    c.headYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(look), Math.cos(look)), -1.4, 1.4);
    c.rear = 0;
    c.material.uniforms.uAlert.value = 0.5;
    c.update(elapsed);
    this.crawlT += dt;
    if (this.crawlT > 0.9) {
      this.crawlT = 0;
      h.horror.rustle(c.group.position, 0.35);
      h.audio.playWetDrag(0.3, 0.6);
    }

    if (this.grace <= 0 && p.speed > 0.35) this.noise += dt * (1 + p.speed * 0.25);
    else this.noise = Math.max(0, this.noise - dt * 0.2);
    if (this.noise > 0.45) {
      this.lunge = 0.01;
      h.horror.stinger(1.2, 1.4);
      h.audio.playUncleanBellow(1.6);
      h.shake(0.05);
      h.glitch(0.4);
      return;
    }
    if (this.hymnTimer <= 0) {
      c.group.visible = false;
      this.silences++;
      // Nobody in the room moved, either. They are just facing the other way now.
      const n = Math.min(this.sitters.members.length, 4 + this.silences * 5);
      this.sitters.members.forEach((m, i) => {
        m.yaw = (i * 7) % this.sitters.members.length < n ? Math.atan2(p.pos.x - m.x, p.pos.z - m.z) : this.deskYaws[i];
      });
      this.sing();
      if (this.silences === 1) h.voice.line('yellow_hymn_safe', true);
    }
  }

  private updateRide(dt: number): void {
    const r = this.ride!;
    const h = this.host;
    const p = h.player;
    const t0 = r.t;
    r.t += dt;
    const past = (at: number): boolean => t0 < at && r.t >= at;
    this.cabOpen = THREE.MathUtils.lerp(this.cabOpen, 0, dt * 4);
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, CAB.x - 0.9, CAB.x + 0.9);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, CAB.z - 0.9, CAB.z + 0.9);
    this.hush = true;
    this.space = 'concrete';
    h.shake(0.0035);
    if (Math.floor(t0 / 1.9) !== Math.floor(r.t / 1.9)) void h.audio.playOneShot('sfx_step_thud', { volume: 0.12, rate: 0.5, lowpassHz: 300 });

    const a = r.to === 'safe' ? 115 : -54;
    const b = r.to === 'safe' ? -54 : -110;
    const f = Math.round(THREE.MathUtils.lerp(a, b, THREE.MathUtils.smoothstep(r.t, 1.5, r.dur - 1)));
    this.readout = `FL ${f < 0 ? '−' : ''}${Math.abs(f)}`;
    this.readoutWarn = false;
    this.objective = '';

    if (r.to === 'safe') {
      const g = this.riders.group;
      if (past(2)) this.cue('r1', 'yellow_ride_1', true);
      if (past(9)) h.horror.holdBreath(16);
      // The picture goes. When it comes back the car is full.
      if (r.t > 9 && r.t < 10.5) {
        h.glitch(0.7);
        this.cabLight.intensity = Math.random() < 0.5 ? 0.3 : 4;
      }
      if (past(10.5)) {
        h.blackout(0.7);
        g.visible = true;
      }
      if (r.t > 10.5 && r.t < 24.5) {
        this.cabLight.intensity = 3.2;
        this.dread = 0.8;
        this.stamp = `OCCUPANCY ${r.t > 12 ? 15 : 1}`;
        this.riders.update(new THREE.Vector3(h.camera.position.x - CAB.x, 1.6, h.camera.position.z - CAB.z), this.elapsed);
        // They make room
        for (const m of this.riders.members) {
          const dx = m.x - (p.pos.x - CAB.x);
          const dz = m.z - (p.pos.z - CAB.z);
          const d = Math.max(0.05, Math.hypot(dx, dz));
          if (d < 0.85) {
            m.x = THREE.MathUtils.clamp(m.x + (dx / d) * dt * 1.4, -1.4, 1.4);
            m.z = THREE.MathUtils.clamp(m.z + (dz / d) * dt * 1.4, -1.4, 1.4);
          }
        }
      }
      if (past(12.5)) h.voice.line('yellow_ride_2', true);
      if (past(17.5)) h.horror.hymn({ power: 1.7, slow: 0.95, detune: -700 });
      if (past(24.5)) {
        h.blackout(0.5);
        g.visible = false;
        this.marks.visible = true;
        if (this.ownMark) this.ownMark.visible = true;
        this.stamp = null;
        h.horror.stinger(0.5, 1);
      }
      if (past(25.6)) h.voice.line('yellow_ride_3', true);
      if (r.t > 24.5) {
        this.cabLight.intensity = 7;
        this.dread = 0.4;
      }
    }
    if (r.to === 'deck') {
      if (past(1.4)) this.cue('marks', 'yellow_marks', true);
      if (past(6.4)) h.horror.holdBreath(4);
      if (r.t > 6.4 && r.t < 7.2) this.cabLight.intensity = Math.random() < 0.5 ? 0.3 : 5;
      if (past(7.2)) {
        // They have gone on ahead. Yours has not.
        h.blackout(0.6);
        this.marks.visible = false;
        h.horror.breath(-0.4, 1);
      }
      if (r.t > 7.2) this.cabLight.intensity = 4;
    }
    if (r.t >= r.dur) {
      this.floor = r.to;
      const y = FLOORS[r.to];
      p.pos.y = y;
      this.cab.position.y = y;
      this.ride = null;
      this.stamp = null;
      h.audio.playElevatorCue('ding');
      void h.audio.playOneShot('sfx_creak', { volume: 0.4, rate: 1.1, maxDuration: 0.7 });
      this.setAir();
      if (r.to === 'deck') this.cue('f110', 'yellow_f110');
    }
  }

  private setAir(): void {
    const deck = this.floor === 'deck';
    const c = new THREE.Color(deck ? 0x3c300f : 0x1a1407);
    this.scene.background = c;
    this.fog.color.copy(c);
    this.fog.density = deck ? 0.0115 : 0.07;
    this.hemi.intensity = deck ? 1.05 : 0.2;
    this.giant.group.visible = deck;
    this.officeLights.forEach((l) => (l.intensity = 0));
  }

  private wake(): void {
    if (this.awake) return;
    this.awake = true;
    this.wakeT = 0;
    this.front = LEG_1 - 14;
    this.host.horror.holdBreath(1.6);
    window.setTimeout(() => {
      this.host.audio.playUncleanBellow(4);
      this.host.horror.stinger(1.2, 2.6);
      this.host.shake(0.06);
      this.host.glitch(0.8);
    }, 900);
    this.cue('wake', 'yellow_crawler_wakes', true);
  }

  /** Distance along the gantry for a point on it. */
  private along(x: number, z: number): number {
    if (x > PATH[1][0] - WALK_W / 2) return z - PATH[0][1];
    if (x > PATH[2][0] + WALK_W / 2) return LEG_1 + (PATH[1][0] - x);
    return LEG_1 + LEG_2 + Math.max(0, z - PATH[2][1]);
  }

  private updateDeck(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const y = FLOORS.deck;
    this.space = 'chamber';
    this.hush = this.awake;
    this.readout = 'FL −110';
    this.readoutWarn = this.awake;
    this.objective = this.awake ? 'RUN' : 'KEEP TO THE WALKWAY';
    const s = this.along(p.pos.x, p.pos.z);

    // Somebody else's camera
    const want = new THREE.Vector3(p.pos.x + Math.sin(elapsed * 0.3) * 4.2, y + 2.7 + Math.sin(elapsed * 0.8) * 0.3, p.pos.z + Math.cos(elapsed * 0.3) * 4.2);
    this.floatCam.position.lerp(want, Math.min(1, dt * 0.9));
    this.floatCam.lookAt(p.pos.x, p.pos.y + 1.4, p.pos.z);
    this.floatLight.position.copy(this.floatCam.position);
    this.floatLight.target.position.set(p.pos.x, p.pos.y + 1, p.pos.z);
    this.floatLight.intensity = this.awake ? 0 : 26;
    if (s > 10) this.cue('cam', 'yellow_cam');
    if (s > 23) this.cue('crawler', 'yellow_crawler');

    // Autonomous Overwatcher Eye sweeping the Floor -110 gantry & SeepMass reaching from corner grates
    const seepRes = this.deckSeep.update(dt, elapsed, p.pos);
    if (seepRes.whisperTick) h.horror.seepWhisper(this.deckSeep.group.position, 0.75);
    if (seepRes.justGrabbed) {
      h.horror.seepGrab(this.deckSeep.group.position, 0.9);
      h.shake(0.02);
    }
    const locked = this.deckEye.update(dt, elapsed, p.pos, { maxDetectDist: 16, canDetect: !this.awake });
    if (this.deckEye.shutterClick) h.horror.eyeShutterClick(this.deckEye.group.position, 0.7);
    if (locked) {
      h.horror.eyeLockOn(this.deckEye.group.position, 0.95);
      h.glitch(0.45);
    }

    const g = this.giant;
    const st = g.material.uniforms.uStagger;
    st.value = Math.max(0, st.value - dt * 0.6);
    if (!this.awake) {
      this.giantAngle += dt * 0.07;
      const R = 34;
      g.group.position.set(Math.sin(this.giantAngle) * R, y - VOID, 10 + Math.cos(this.giantAngle) * R);
      g.group.rotation.y = this.giantAngle + Math.PI / 2;
      g.mode = 'crawl';
      g.aggro = 0.2;
      g.phase += dt * 0.8;
      this.dread = THREE.MathUtils.lerp(this.dread, 0.35 + Math.min(0.3, s / 120), dt);
      if (Math.floor(elapsed / 4.4) !== Math.floor((elapsed - dt) / 4.4)) {
        h.audio.playSubDrop(0.3, 1.5);
        h.shake(0.006);
      }
      if (s > LEG_1 + 4 && !this.wakeSent) {
        this.wakeSent = true;
        h.act('wake');
      }
    } else {
      this.wakeT += dt;
      this.stun = Math.max(0, this.stun - dt);
      this.dread = THREE.MathUtils.lerp(this.dread, 1, dt * 2);
      // It climbs up beside the walkway and keeps level with you
      const up = y - VOID + 33 * THREE.MathUtils.smoothstep(this.wakeT, 0.6, 3.6);
      const lastLeg = p.pos.x < PATH[2][0] + 3;
      const beside = lastLeg ? new THREE.Vector3(p.pos.x + 16, up, p.pos.z + 13) : new THREE.Vector3(p.pos.x - 13, up, p.pos.z + 16);
      if (this.face === 'none' && lastLeg && p.pos.z > FACE_FROM && !this.over) {
        this.face = 'down';
        this.faceT = 0;
        h.blackout(0.35);
        h.horror.holdBreath(1.2);
      }
      this.faceT += dt;
      const u = g.material.uniforms;
      if (this.face === 'down') {
        // It has gone under and come up on the far side, with its face across the walkway
        g.mode = 'peer';
        g.lunge = THREE.MathUtils.smoothstep(this.faceT, 6.2, 8.4) * 0.7;
        const head = this.faceAt() ?? g.group.position.clone();
        g.headPitch = THREE.MathUtils.damp(g.headPitch, -0.08 - Math.min(0.28, this.faceT * 0.06), 3, dt);
        const drop = THREE.MathUtils.smoothstep(this.faceT, 0.2, 1.1);
        const off = g.group.position.clone().sub(head);
        const at = new THREE.Vector3(PATH[3][0], y + 2.7 + (1 - drop) * 10, FACE_Z + 1.5 - Math.min(2, this.faceT * 0.3)).add(off);
        if (this.faceT - dt <= 0) g.group.position.copy(at);
        g.group.position.lerp(at, Math.min(1, dt * 7));
        (u.uKey.value as THREE.Vector3).set(0.5, -0.1, -0.8);
        u.uBright.value = 2.8;
        u.uCloseKill.value = THREE.MathUtils.smoothstep(this.faceT, 0.3, 1.2) * 0.85;
        if (this.faceT >= 1.05 && this.faceT - dt < 1.05) {
          h.shake(0.07);
          h.glitch(0.5);
          h.horror.stinger(1.2, 2.4);
          void h.audio.playOneShot('sfx_slam', { volume: 1, rate: 0.5, position: new THREE.Vector3(PATH[3][0], y, FACE_Z), refDistance: 8, maxDistance: 60 });
          h.voice.line('yellow_face', true);
        }
        // It will not wait for ever, and neither should anybody who has no bullets left
        if (this.faceT > 8.5) this.lift();
      } else {
        g.mode = 'crawl';
        g.lunge = 0;
        g.aggro = 1.0;
        g.headPitch = THREE.MathUtils.damp(g.headPitch, 0, 2, dt);
        u.uBright.value = THREE.MathUtils.damp(u.uBright.value, 1, 1.2, dt);
        u.uCloseKill.value = THREE.MathUtils.damp(u.uCloseKill.value, 0, 2, dt);
        if (this.face === 'gone' && this.faceT < 1.6) beside.set(PATH[3][0] + 9, y - VOID + 41, FACE_Z + 15);
        g.group.position.lerp(beside, Math.min(1, dt * (this.face === 'gone' && this.faceT < 1.6 ? 2.4 : this.stun > 0 ? 0.4 : 1.9)));
      }
      let d = Math.atan2(p.pos.x - g.group.position.x, p.pos.z - g.group.position.z) - g.group.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.group.rotation.y += d * Math.min(1, dt * 2.6);
      g.rear = THREE.MathUtils.lerp(g.rear, this.face === 'down' ? 0.25 : this.stun > 0 ? 0.15 : 0.55 + 0.45 * Math.sin(elapsed * 3.1), Math.min(1, dt * 5));
      g.phase += dt * 3;
      g.material.uniforms.uAlert.value = 0.7;

      if (this.wakeT > 1.6 && !this.over) {
        // Ease off when it is nearly on you, and never fall so far behind that it stops mattering
        const gap = s - this.front;
        this.front += dt * (this.stun > 0 ? 0.5 : this.face === 'down' ? (gap < 5 ? 0.25 : 2.4) : gap > 15 ? 6.6 : gap < 4 ? 3.9 : 4.6);
        for (const seg of this.segments) {
          if (seg.s >= this.front || seg.fall > 0) continue;
          seg.fall = 0.001;
          if (seg.s < s - 22) continue;
          void h.audio.playOneShot('sfx_slam', {
            volume: 0.8, rate: 0.6 + Math.random() * 0.3, position: new THREE.Vector3(seg.x, y, seg.z), refDistance: 6, maxDistance: 60,
          });
          h.shake(Math.max(0.012, 0.05 - Math.abs(s - seg.s) * 0.003));
        }
      }
    }
    g.update(elapsed);

    for (const seg of this.segments) {
      if (seg.fall <= 0 || !seg.mesh.visible) continue;
      seg.fall += dt;
      seg.mesh.position.y = y - seg.fall * seg.fall * 9;
      seg.mesh.rotation.set(seg.fall * 0.4, 0, seg.fall * 0.7);
      if (seg.fall > 3) seg.mesh.visible = false;
    }
    if (p.pos.y < y - 1.2 && !this.falling) {
      this.falling = true;
      h.horror.stinger(1, 1.6);
    }
    if (p.pos.y < y - 13 && !this.over) {
      this.over = true;
      h.voice.line('yellow_caught', true);
      h.taken();
    }
    if (!this.over && Math.hypot(p.pos.x - PATH[3][0], p.pos.z - PATH[3][1]) < 2) {
      this.over = true;
      h.leave();
    }
  }
}
