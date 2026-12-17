import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { batchStatic } from '../engine/batchStatic';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { DOCUMENTS } from '../content/documents';
import { BoxCollider } from './collision';
import { HollowMilitia, OverwatcherEye } from './canonMonsters';
import { Crawler } from './crawler';
import { TheAuditor } from './overhaulMonsters';
import {
  LevelHost,
  LevelWorld,
  Placement,
  Rift,
  boxCollider,
  loadProps,
  propClone,
  propField,
  slab,
  speckle,
  surface,
  swatch,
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
const FACE_Z = 40;
const FACE_FROM = 21;

interface Segment {
  x: number;
  z: number;
  along: 'x' | 'z';
  halfLen: number;
  s: number;
  mesh: THREE.Group;
  fall: number;
}

type Hymn = 'off' | 'sing' | 'slow' | 'silent';

/**
 * YELLOW TEST (Overhauled Masterpiece) — Corporate Abyss of Stanlee Milamitz & Herval Toliwis:
 * - Floor +115: Haunted Faithful OS cubicle maze stalked during Hymn silences by THE AUDITOR
 *   (a 2.45m sculpted porcelain-masked acoustic predator; crouch behind desks & douse your lamp!).
 *   Features a towering 3D misty yellow skyscraper skyline outside the 115th-floor window + Herval's Memo.
 * - Elevator (115 -> -54): Reinvented spatial-audio pitch-black descent (14 invisible shifting breaths +
 *   OCCUPANCY climbing 1 -> 15 -> greasy human silhouettes bleeding onto the steel walls; zero Violet duplication!).
 * - Floor -54 Vault: Sculpted Strange Revolver (`strange_revolver.glb`) + Milamitz Safe Notebook +
 *   shootable, lethal HollowMilitia ambush forcing you to test the Strange Revolver to escape!
 * - Floor -110 Abyssal Gantry: Wired OverwatcherEye (shootable lens; lock-on wakes Giant!), wired SeepMass
 *   (real ankle-snare + shootable recoil), dramatic sweeping spotlight + glowing vats below, and the
 *   colossal Giant face confrontation ("Mother...").
 */
export class YellowTestWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, 4.4);
  private rift = new Rift(0xe0b040);
  private exitRift = new Rift(0xe0b040);
  private officeRoot = new THREE.Group();
  private safeRoot = new THREE.Group();
  private deckRoot = new THREE.Group();
  private floor: Floor = 'office';
  private walls: Record<Floor, BoxCollider[]> = { office: [], safe: [], deck: [] };
  private _colliders: BoxCollider[] = [];
  private cab = new THREE.Group();
  private cabDoors: THREE.Mesh[] = [];
  private cabLight = new THREE.PointLight(0xffe2a0, 7, 8, 1.5);
  private cabOpen = 0;
  private ride: { to: Floor; t: number; dur: number } | null = null;
  private marks = new THREE.Group();
  private face: 'none' | 'down' | 'gone' = 'none';
  private faceT = 0;
  private faceMid: THREE.Vector3 | null = null;
  private ownMark: THREE.Mesh | null = null;
  private sitters = new WatcherCrowd({ farFadeStart: 30, farFadeEnd: 60 });
  private deskYaws: number[] = [];
  private officeLights: THREE.PointLight[] = [];
  private panelMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });

  private hymn: Hymn = 'off';
  private hymnTimer = 4;
  private silences = 0;
  private auditor: TheAuditor;
  private grace = 0;
  private timers: number[] = [];

  private terminalRead = false;
  private memoRead = false;
  private safeNoteRead = false;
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
  private floatLight = new THREE.SpotLight(0xfff0c8, 0, 44, 0.24, 0.52, 1.15);
  private deckEye: OverwatcherEye;
  private safeMilitia: HollowMilitia;
  private militiaHits = 0;
  private militiaSlow = 0;
  private cues = new Set<string>();
  private fog = new THREE.FogExp2(0x281f08, 0.056);
  private hemi = new THREE.HemisphereLight(0xcaa84c, 0x261e0c, 0.44);
  private falling = false;
  private over = false;

  // Pre-allocated scratch vectors for zero-GC updates
  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();

  constructor(host: LevelHost) {
    super(host);
    this.label = 'SCP-093 // YELLOW TEST · 1974';
    this.space = 'house';
    this.objective = 'FIND THE OFFICE WITH A WINDOW';
    this.grade = [0, 0, 0, 0.85, 0];
    this.scene.background = this.fog.color.clone();
    this.scene.fog = this.fog;
    this.scene.add(this.hemi, this.officeRoot, this.safeRoot, this.deckRoot);

    this.rift.group.position.set(0, 0, 6.2);
    this.officeRoot.add(this.rift.group);

    // Brand-new Blender-sculpted acoustic predator patrolling Floor +115 aisles!
    this.auditor = new TheAuditor([
      new THREE.Vector3(-12.5, 0, -4.0),
      new THREE.Vector3(-12.5, 0, -24.5),
      new THREE.Vector3(-1.5, 0, -24.5),
      new THREE.Vector3(6.0, 0, -18.0),
      new THREE.Vector3(6.0, 0, -4.0),
      new THREE.Vector3(-4.0, 0, -11.5),
    ]);

    this.windowFace = new Crawler(new THREE.Color(0x4a3a10), -30, 0.62, 0.002);
    this.windowFace.mode = 'peer';
    this.windowFace.material.uniforms.uBright.value = 1.95;
    this.windowFace.group.position.set(-13.2, -5.5, -48.5);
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

    this.safeMilitia = new HollowMilitia();
    this.safeMilitia.group.position.set(CAB.x, FLOORS.safe, -29.8);
    this.safeMilitia.group.visible = false;

    this.shutter = this.buildOffice();
    this.buildCab();
    this.buildSafeFloor();
    this.buildDeck();
    this.setupInteractables();
    this.officeRoot.add(this.auditor.group, this.windowFace.group);
    this.safeRoot.add(this.safeMilitia.group);
    this.deckRoot.add(this.deckEye.group);
    this.syncFloorVisibility();
    ps1ifyStatic(this.scene);
    void this.furnish();
  }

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
    const s = this.officeRoot;
    const H = 2.75;
    s.add(slab(carpet, 0, -0.1, -15, 41, 0.2, 46, 2));
    s.add(slab(ceil, 0, H + 0.1, -13.2, 41, 0.2, 42, 1.3));
    s.add(slab(wall, -20.4, H / 2, -15, 0.2, H, 46, H));
    s.add(slab(wall, 20.4, H / 2, -15, 0.2, H, 46, H));
    s.add(slab(wall, 0, H / 2, 7.6, 41, H, 0.2, H));
    s.add(slab(wall, -18, H / 2, -33.8, 5, H, 0.2, H));
    s.add(slab(wall, 0.2, H / 2, -33.8, 20.2, H, 0.2, H));
    s.add(slab(wall, 17.1, H / 2, -33.8, 6.8, H, 0.2, H));
    s.add(slab(wall, 12, H - 0.12, -33.8, 3.4, 0.24, 0.2, H));
    this.walls.office.push(
      boxCollider(-20.4, -15, 0.2, 46, 0, 3),
      boxCollider(20.4, -15, 0.2, 46, 0, 3),
      boxCollider(0, 7.6, 41, 0.2, 0, 3),
      boxCollider(-18, -33.8, 5, 0.2, 0, 3),
      boxCollider(0.2, -33.8, 20.2, 0.2, 0, 3),
      boxCollider(17.1, -33.8, 6.8, 0.2, 0, 3)
    );
    s.add(slab(carpet, -13, -0.11, -39, 11, 0.2, 10.6, 2), slab(ceil, -13, H + 0.1, -39, 11, 0.2, 10.4, 1.3));
    s.add(slab(wall, -18.4, H / 2, -39, 0.2, H, 10.4, H), slab(wall, -7.6, H / 2, -39, 0.2, H, 10.4, H));
    s.add(slab(wall, -16.9, H / 2, -44.1, 3, H, 0.2, H), slab(wall, -9.2, H / 2, -44.1, 3.4, H, 0.2, H));
    s.add(slab(wall, -13.2, 0.42, -44.1, 4.8, 0.84, 0.2, H), slab(wall, -13.2, 2.6, -44.1, 4.8, 0.3, 0.2, H));
    this.walls.office.push(
      boxCollider(-18.4, -39, 0.2, 10.4, 0, 3),
      boxCollider(-7.6, -39, 0.2, 10.4, 0, 3),
      boxCollider(-13, -44.1, 11, 0.2, 0, 3),
      boxCollider(-13.2, -41, 1.7, 0.9, 0, 1.2)
    );

    // Pre-add all cubicle colliders synchronously so players can NEVER get trapped while props.glb loads!
    const P = 3.22;
    for (let cx = 0; cx < 6; cx++) {
      for (let cz = 0; cz < 5; cz++) {
        const x = -16.2 + cx * 6.1 + (cz % 2) * 0.9;
        const z = -28.2 + cz * 6.2;
        if (Math.hypot(x, z - 4) < 4 || (x > 8.6 && cz === 0)) continue;
        const flip = (cx + cz) % 2 === 0 ? 1 : -1;
        this.walls.office.push(
          boxCollider(x, z - flip * (P / 2), P, 0.08, 0, 1.5),
          boxCollider(x - P / 2, z, 0.08, P, 0, 1.5),
          boxCollider(x + P / 2, z, 0.08, P, 0, 1.5),
          boxCollider(x + 0.8, z + flip * (P / 2), P / 2, 0.08, 0, 1.5),
          boxCollider(x, z - flip * 1.1, 1.5, 0.75, 0, 1.1)
        );
      }
    }

    // 115th-Floor Window + Towering 3D Misty Sodium-Yellow Skyscraper Skyline & Star Eye Eden Monoliths!
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 1.65),
      new THREE.MeshBasicMaterial({ color: 0xd8a638, transparent: true, opacity: 0.14, depthWrite: false })
    );
    pane.position.set(-13.2, 1.65, -44.0);
    s.add(pane);

    const skyGrad = swatch(16, 64, 71, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#3e2d08');
      g.addColorStop(0.55, '#7c5d19');
      g.addColorStop(1, '#4b370d');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    });
    const beyond = new THREE.Mesh(new THREE.PlaneGeometry(140, 80), new THREE.MeshBasicMaterial({ map: skyGrad, fog: false }));
    beyond.position.set(-13.2, 2, -108);
    s.add(beyond);

    // 14 looming silhouetted high-rise towers + dark distant sky-platform monoliths outside Floor 115!
    const towerMatNear = new THREE.MeshBasicMaterial({ color: 0x332509, fog: false });
    const towerMatFar = new THREE.MeshBasicMaterial({ color: 0x523c10, fog: false });
    const towers: Array<[number, number, number, number, number, boolean]> = [
      [-46, -68, 11, 56, 10, true],
      [-31, -60, 8.5, 48, 8, true],
      [-21, -78, 12, 68, 11, false],
      [-6, -72, 9.5, 58, 9, false],
      [8, -64, 10, 52, 9, true],
      [22, -82, 14, 74, 12, false],
      [-38, -90, 15, 72, 12, false],
      [-12, -96, 18, 86, 14, false],
      [14, -92, 13, 66, 10, false],
      [-26, -54, 6.2, 34, 6, true],
      [1, -56, 6.5, 38, 6, true],
    ];
    for (const [tx, tz, tw, th, td, near] of towers) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), near ? towerMatNear : towerMatFar);
      b.position.set(tx, -12 + th * 0.35, tz);
      s.add(b);
    }
    // Floating dark "Star Eye Eden" evacuation platform silhouette suspended in the yellow haze
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 2.2, 8), towerMatFar);
    plat.position.set(-14, 13.5, -88);
    s.add(plat);

    const slats = surface(swatch(8, 8, 4, speckle('#b39c5c', ['#8e7a42'], 0.4)));
    for (let i = 0; i < 7; i++) s.add(slab(slats, -13.2, 1.98 + i * 0.075, -43.93, 4.7, 0.02, 0.06, 1));

    // Glowing paper memo resting directly on cubicle desk (cx=2, cz=2 -> x=-4.0, desk z=-16.9)
    const memoMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.36),
      new THREE.MeshBasicMaterial({ color: 0xe8d9a8 })
    );
    memoMesh.rotation.x = -Math.PI / 2;
    memoMesh.position.set(-4.0, 0.77, -16.9);
    s.add(memoMesh);

    const shut = slab(
      surface(swatch(32, 64, 5, (c, w, h, r) => {
        speckle('#6a6250', ['#59523f', '#7b735e'], 0.8)(c, w, h, r);
        c.fillStyle = '#2b281f';
        for (let y = 0; y < h; y += 8) c.fillRect(0, y, w, 2);
      })),
      CAB.x,
      1.28,
      -33.72,
      3.4,
      2.56,
      0.08,
      2.56
    );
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
      const l = new THREE.PointLight(0xffdc86, 13, 16, 1.5);
      l.position.set(x, 2.4, z);
      this.officeLights.push(l);
      s.add(l);
    }
    return shut;
  }

  private buildCab(): void {
    const steel = surface(
      swatch(64, 64, 6, (c, w, h, r) => {
        speckle('#70634a', ['#5c5140', '#85775a'], 0.7)(c, w, h, r);
        c.fillStyle = '#322c20';
        for (let y = 8; y < h; y += 16) c.fillRect(0, y, w, 1);
      }),
      { metalness: 0.25, roughness: 0.6 }
    );
    const k = CAB.half;
    this.cab.add(
      slab(steel, 0, -0.06, 0, k * 2, 0.12, k * 2, 1.7),
      slab(steel, 0, 2.58, 0, k * 2, 0.12, k * 2, 1.7),
      slab(steel, -k, 1.26, 0, 0.1, 2.6, k * 2, 1.7),
      slab(steel, k, 1.26, 0, 0.1, 2.6, k * 2, 1.7),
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
    // Interior elevator keypad panel (inside the cab, right-hand wall near the doors)
    const padFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.62, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x3a3224, emissive: 0x120e06, roughness: 0.6 })
    );
    padFrame.position.set(k - 0.08, 1.32, 0.25);
    const padGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.16, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xffd98a })
    );
    padGlow.position.set(k - 0.09, 1.5, 0.25);
    const padBtn = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.07, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xf2b24e })
    );
    padBtn.position.set(k - 0.1, 1.24, 0.25);
    this.cab.add(this.cabLight, bulb, padFrame, padGlow, padBtn);
    this.cab.position.set(CAB.x, 0, CAB.z);
    this.scene.add(this.cab);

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
    const s = this.safeRoot;
    const z0 = CAB.z + CAB.half;
    const len = 18;
    // Wider Vault Wing (5.2m wide) with 2 concrete support columns so you can dodge/shoot HollowMilitia!
    s.add(slab(tiles, CAB.x, y - 0.1, z0 + len / 2, 5.4, 0.2, len, 0.8));
    s.add(slab(wall, CAB.x, y + 2.66, z0 + len / 2, 5.4, 0.2, len, 2.5));
    for (const g of [-2.7, 2.7]) {
      s.add(slab(wall, CAB.x + g, y + 1.28, z0 + len / 2, 0.14, 2.7, len, 2.5));
      this.walls.safe.push(boxCollider(CAB.x + g, z0 + len / 2, 0.14, len, y, y + 3));
    }
    s.add(slab(wall, CAB.x, y + 1.28, z0 + len, 5.4, 2.7, 0.14, 2.5));
    // Vault side alcoves & pillars
    for (const [px, pz] of [[-1.6, z0 + 6.5], [1.6, z0 + 11.5]]) {
      s.add(slab(wall, CAB.x + px, y + 1.3, pz, 0.65, 2.6, 0.65, 1.5));
      this.walls.safe.push(boxCollider(CAB.x + px, pz, 0.65, 0.65, y, y + 3));
    }
    this.walls.safe.push(
      boxCollider(CAB.x, z0 + len, 5.4, 0.14, y, y + 3),
      boxCollider(CAB.x, z0 + len - 0.6, 0.9, 0.9, y, y + 1.4)
    );
    const l = new THREE.PointLight(0xffcf70, 8, 11, 1.5);
    l.position.set(CAB.x, y + 2.2, z0 + len - 2.4);
    const l2 = new THREE.PointLight(0xd9a84c, 3.2, 9, 1.5);
    l2.position.set(CAB.x, y + 2.2, z0 + 5.5);
    s.add(l, l2);
  }

  private buildDeck(): void {
    const y = FLOORS.deck;
    const grate = surface(
      swatch(32, 32, 9, (c, w, h) => {
        c.fillStyle = '#14110a';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#7a6c42';
        for (let i = 0; i < w; i += 4) c.fillRect(i, 0, 1, h);
        for (let i = 0; i < h; i += 8) c.fillRect(0, i, w, 2);
      }),
      { metalness: 0.2 }
    );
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
        this.deckRoot.add(g);
        this.segments.push({ x, z, along, halfLen: L * 0.5, s: s + (k + 0.5) * L, mesh: g, fall: 0 });
      }
      s += total;
    }
    for (const [cx, cz] of [PATH[1], PATH[2]]) {
      this.deckRoot.add(slab(grate, cx, y - 0.07, cz, WALK_W + 0.25, 0.12, WALK_W + 0.25, 1));
    }
    this.exitRift.group.position.set(PATH[3][0], y, PATH[3][1] - 0.8);
    this.deckRoot.add(this.exitRift.group);
    this.giant.group.position.set(0, y - VOID, 10);
    this.giant.group.visible = false;
    this.deckRoot.add(this.giant.group);
    this.floatCam.position.set(4, y + 2.4, -20);
    this.floatLight.target.position.set(CAB.x, y, -20);
    this.deckRoot.add(this.floatCam, this.floatLight, this.floatLight.target);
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
        for (const o of [-0.8, 0.8]) {
          panels.push({ x: x + o, y: 0, z: z - flip * (P / 2) });
          panels.push({ x: x - P / 2, y: 0, z: z + o, yaw: Math.PI / 2 });
          panels.push({ x: x + P / 2, y: 0, z: z + o, yaw: Math.PI / 2 });
        }
        panels.push({ x: x + 0.8, y: 0, z: z + flip * (P / 2) });
        const yaw = flip > 0 ? 0 : Math.PI;
        desks.push({ x, y: 0, z: z - flip * 1.1, yaw });
        screens.push({ x: x - 0.2, y: 0.75, z: z - flip * 1.15, yaw });
        if ((cx * 3 + cz) % 3 === 0) phones.push({ x: x + 0.5, y: 0.75, z: z - flip, yaw: yaw + 0.4 });
        if ((cx + cz * 2) % 4 === 0) cabs.push({ x: x + 1.2, y: 0, z: z + flip * 1.1, yaw: yaw + Math.PI });
        if ((cx * 5 + cz * 3) % 3 !== 0) {
          chairs.push({ x: x + 0.1, y: 0, z: z - flip * 0.35, yaw });
          // Desks are all empty now (no seated Watchers). The dread comes from the vacancy.
          this.deskYaws.push(flip > 0 ? Math.PI : 0);
        } else {
          chairs.push({ x: x + 0.6, y: 0, z: z + flip * 0.5, yaw: cx * 1.3 });
        }
      }
    }
    this.sitters.turnRate = 0;
    this.sitters.headLead = 0;
    this.sitters.build(false);
    this.officeRoot.add(this.sitters.group);

    desks.push({ x: -13.2, y: 0, z: -41, yaw: 0 });
    screens.push({ x: -13.0, y: 0.75, z: -41.05, yaw: 0 });
    phones.push({ x: -12.6, y: 0.75, z: -40.9, yaw: 0.3 });
    chairs.push({ x: -14.9, y: 0, z: -42.3, yaw: 0.5 });
    cabs.push({ x: -18, y: 0, z: -37, yaw: Math.PI / 2 }, { x: -18, y: 0, z: -37.6, yaw: Math.PI / 2 });
    const officeProps = new THREE.Group();
    officeProps.add(
      propField(src, 'P_Partition', panels),
      propField(src, 'P_Desk', desks),
      propField(src, 'P_Chair', chairs),
      propField(src, 'P_Terminal', screens),
      propField(src, 'P_Phone', phones),
      propField(src, 'P_Cabinet', cabs),
      propField(src, 'P_Cooler', [{ x: 5.4, y: 0, z: -33.4 }, { x: -20, y: 0, z: -12, yaw: Math.PI / 2 }])
    );
    const donut = propClone(src, 'P_Donut');
    donut.position.set(-13.75, 0.755, -40.85);
    officeProps.add(donut);
    ps1ifyStatic(officeProps);
    this.officeRoot.add(officeProps);

    const safeProps = new THREE.Group();
    const sy = FLOORS.safe;
    const safeZ = CAB.z + CAB.half + 18 - 0.6;
    const safe = propClone(src, 'P_Safe');
    safe.position.set(CAB.x, sy, safeZ);
    safe.rotation.y = Math.PI;
    const door = propClone(src, 'P_SafeDoor');
    door.position.set(CAB.x + 0.36, sy + 0.55, safeZ - 0.3);
    door.rotation.y = Math.PI;
    this.safeDoor = door;
    safeProps.add(safe, door);

    // Visible leather-bound Milamitz Field Notebook resting inside the safe beside the revolver
    const noteMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.024, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x5c3a1e, emissive: 0x1a0e04, roughness: 0.85 })
    );
    noteMesh.position.set(CAB.x + 0.24, sy + 0.53, safeZ - 0.14);
    noteMesh.rotation.y = -0.25;
    safeProps.add(noteMesh);
    ps1ifyStatic(safeProps);
    this.safeRoot.add(safeProps);

    // Load our brand-new Blender-sculpted Strange Revolver inside Milamitz's safe!
    try {
      const sr = await loadGLBModel('./models/strange_revolver.glb', true);
      sr.position.set(CAB.x - 0.08, sy + 0.56, safeZ - 0.1);
      sr.rotation.set(0, Math.PI * 0.45, Math.PI * 0.5);
      sr.scale.setScalar(1.35);
      this.gunMesh = sr;
      this.safeRoot.add(sr);
    } catch {
      const gun = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.035, 0.09),
        new THREE.MeshStandardMaterial({ color: 0xcdbd90, emissive: 0x332a10 })
      );
      gun.position.set(CAB.x - 0.08, sy + 0.54, safeZ - 0.1);
      this.gunMesh = gun;
      this.safeRoot.add(gun);
    }

    const deckProps = new THREE.Group();
    const tanks: Placement[] = [];
    const broken: Placement[] = [];
    const base = FLOORS.deck - VOID;
    for (let ix = -11; ix <= 11; ix++) {
      for (let iz = -10; iz <= 12; iz++) {
        const x = ix * 8.8;
        const z = iz * 8.8 + 8;
        const r = Math.hypot(x, z - 10);
        if (r > 24 && r < 44) continue;
        const h = Math.abs(Math.sin(ix * 12.9 + iz * 78.2) * 43758.5) % 1;
        (h < 0.6 ? broken : tanks).push({ x, y: base, z, scale: 1.7, roll: h < 0.22 ? 0.5 + h : 0, yaw: h * 6 });
      }
    }
    deckProps.add(propField(src, 'P_Tank', [...tanks, ...broken]));
    const lit = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1.42, 1.42, 5.8, 8),
      new THREE.MeshBasicMaterial({ color: 0xa47a1c }),
      tanks.length
    );
    const m = new THREE.Matrix4();
    tanks.forEach((p, i) => lit.setMatrixAt(i, m.makeTranslation(p.x, p.y + 5.4, p.z)));
    lit.computeBoundingSphere();
    deckProps.add(lit);
    const gmat = surface(swatch(64, 64, 11, speckle('#3a3014', ['#2a220d', '#4d401d'], 1)));
    gmat.map!.repeat.set(40, 40);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), gmat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = base;
    deckProps.add(ground);

    ps1ifyStatic(deckProps);
    this.deckRoot.add(deckProps);
    this.floatCam.add(propClone(src, 'P_FloatCam'));

    // Batch static geometry per floor root AFTER async props are attached (massive draw-call drop!)
    batchStatic(this.officeRoot, this);
    batchStatic(this.safeRoot, this);
    batchStatic(this.deckRoot, this);
  }

  private setupInteractables(): void {
    const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    const safeZ = CAB.z + CAB.half + 18 - 0.6;
    this.interactables.push(
      {
        id: 'y_herval_memo',
        label: 'E · READ SMUGGLED MEMO',
        position: at(-4.0, 0.9, -16.9),
        size: [0.42, 0.16, 0.42],
        radius: 1.85,
        enabled: () => this.floor === 'office' && !this.memoRead,
        onInteract: () => {
          this.memoRead = true;
          const doc = DOCUMENTS['yellow_herval_memo'];
          if (doc) this.host.openModal(() => this.host.ui.showDocument(doc));
        },
      },
      {
        id: 'y_donut',
        label: 'E · DONUT',
        position: at(-13.75, 0.85, -40.85),
        size: [0.22, 0.12, 0.22],
        radius: 1.6,
        enabled: () => this.floor === 'office' && !this.cues.has('donut'),
        onInteract: () => this.cue('donut', 'yellow_donut'),
      },
      {
        id: 'y_terminal',
        label: 'E · READ SCREEN',
        position: at(-13.0, 1.0, -41.05),
        size: [0.55, 0.48, 0.5],
        radius: 1.85,
        enabled: () => this.floor === 'office' && !this.terminalRead,
        onInteract: () => this.readTerminal(),
      },
      {
        id: 'y_lift',
        label: 'E · FLOOR −54',
        position: at(CAB.x, 1.2, CAB.z - 0.6),
        size: [1.4, 1.6, 1.2],
        radius: 2.0,
        enabled: () => !this.ride && this.inCab() && this.floor === 'office' && this.terminalRead,
        onInteract: () => this.host.act('lift_safe'),
      },
      {
        id: 'y_lift2',
        label: 'E · FLOOR −110',
        position: at(CAB.x, FLOORS.safe + 1.2, CAB.z - 0.6),
        size: [1.4, 1.6, 1.2],
        radius: 2.0,
        enabled: () => !this.ride && this.inCab() && this.floor === 'safe' && this.gunTaken,
        onInteract: () => this.host.act('lift_deck'),
      },
      {
        id: 'y_safe',
        label: 'E · DIAL 31 · 7 · 19',
        position: at(CAB.x, FLOORS.safe + 0.55, safeZ - 0.3),
        size: [0.85, 1.1, 0.72],
        radius: 1.9,
        enabled: () => this.floor === 'safe' && !this.safeOpened,
        onInteract: () => this.host.act('safe_open'),
      },
      {
        id: 'y_gun',
        label: 'E · TAKE STRANGE REVOLVER',
        position: at(CAB.x, FLOORS.safe + 0.6, safeZ - 0.2),
        size: [0.36, 0.24, 0.36],
        radius: 1.85,
        enabled: () => this.floor === 'safe' && this.safeOpen > 0.8 && !this.gunTaken,
        onInteract: () => this.host.act('gun_taken'),
      },
      {
        id: 'y_safe_note',
        label: 'E · READ MILAMITZ FIELD NOTEBOOK',
        position: at(CAB.x + 0.45, FLOORS.safe + 0.55, safeZ - 0.25),
        size: [0.32, 0.16, 0.36],
        radius: 1.85,
        enabled: () => this.floor === 'safe' && this.safeOpen > 0.8 && !this.safeNoteRead,
        onInteract: () => {
          this.safeNoteRead = true;
          const doc = DOCUMENTS['yellow_milamitz_note'];
          if (doc) this.host.openModal(() => this.host.ui.showDocument(doc));
        },
      }
    );
  }

  // --------------------------------------------------------------------------------------------- level contract

  private inCab(): boolean {
    const p = this.host.player.pos;
    return Math.abs(p.x - CAB.x) < CAB.half && Math.abs(p.z - CAB.z) < CAB.half + 0.1;
  }

  private syncFloorVisibility(): void {
    this.officeRoot.visible = this.floor === 'office' && !this.ride;
    this.safeRoot.visible = this.floor === 'safe' && !this.ride;
    this.deckRoot.visible = this.floor === 'deck' && !this.ride;
    if (this.floor !== 'office' || this.ride) {
      this.officeLights.forEach((l) => (l.intensity = 0));
    }
  }

  public override colliders(): BoxCollider[] {
    const y = FLOORS[this.floor];
    const k = CAB.half;
    const list = this._colliders;
    list.length = 0;
    const fw = this.walls[this.floor];
    for (let i = 0; i < fw.length; i++) list.push(fw[i]);
    list.push(
      boxCollider(CAB.x - k, CAB.z, 0.12, k * 2, y, y + 3),
      boxCollider(CAB.x + k, CAB.z, 0.12, k * 2, y, y + 3),
      boxCollider(CAB.x, CAB.z - k, k * 2, 0.12, y, y + 3)
    );
    if (this.ride || (this.floor === 'office' && this.shutter.position.y < 3.2)) {
      list.push(boxCollider(CAB.x, CAB.z + k, k * 2, 0.16, y, y + 3));
    }
    return list;
  }

  public override floorAt(x: number, z: number): number {
    const y = FLOORS[this.floor];
    if (this.floor !== 'deck') return y;
    if (Math.abs(x - CAB.x) < CAB.half + 0.3 && z < CAB.z + CAB.half + 0.4) return y;
    return this.holds(x, z) ? y : y - 60;
  }

  /** Is there still walkway here? Uses exact per-segment `halfLen`! */
  private holds(x: number, z: number): boolean {
    let gone = false;
    for (const s of this.segments) {
      const hx = s.along === 'x' ? s.halfLen + 0.16 : WALK_W / 2;
      const hz = s.along === 'z' ? s.halfLen + 0.16 : WALK_W / 2;
      if (Math.abs(x - s.x) > hx || Math.abs(z - s.z) > hz) continue;
      if (s.fall <= 0.25) return true;
      gone = true;
    }
    return !gone && [PATH[1], PATH[2]].some(([cx, cz]) => Math.abs(x - cx) <= WALK_W / 2 + 0.12 && Math.abs(z - cz) <= WALK_W / 2 + 0.12);
  }

  public override constrain(prev: THREE.Vector3, pos: THREE.Vector3): void {
    if (this.floor !== 'deck' || this.falling) return;
    if (this.face === 'down') pos.z = Math.min(pos.z, Math.max(prev.z, FACE_Z - 4.4));
    const M = 0.26;
    const solid = (x: number, z: number): boolean => {
      if (Math.abs(x - CAB.x) < CAB.half - 0.2 && z < CAB.z + CAB.half + 0.6 && z > CAB.z - CAB.half) return true;
      for (const s of this.segments) {
        const hx = s.along === 'x' ? s.halfLen + 0.12 : WALK_W / 2 - M;
        const hz = s.along === 'z' ? s.halfLen + 0.12 : WALK_W / 2 - M;
        if (Math.abs(x - s.x) <= hx && Math.abs(z - s.z) <= hz) return true;
      }
      return [PATH[1], PATH[2]].some(([cx, cz]) => Math.abs(x - cx) <= WALK_W / 2 - M + 0.12 && Math.abs(z - cz) <= WALK_W / 2 - M + 0.12);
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
    if (this.floor === 'safe') return Math.abs(x - CAB.x) < 2.2 && z < CAB.z + CAB.half + 17 && z > CAB.z + CAB.half + 1 ? y : null;
    if (Math.abs(x) > 19.6 || z > 6.8 || z < -33) return null;
    const hit = this.walls.office.some((b) => x > b.minX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < b.maxZ + 0.3);
    return hit ? null : y;
  }

  private facing(cam: THREE.PerspectiveCamera, at: THREE.Vector3): number {
    cam.getWorldPosition(this._vA);
    cam.getWorldDirection(this._vB);
    return this._vA.subVectors(at, this._vA).normalize().dot(this._vB);
  }

  public override photo(cam: THREE.PerspectiveCamera): string | null {
    if (this.floor === 'office') {
      if (this.auditor.active && this.facing(cam, this.auditor.group.position) > 0.84) return 'photo_auditor';
      if (this.windowFace.group.visible && this.facing(cam, this.windowFace.group.position) > 0.78) return 'photo_giant';
      return null;
    }
    if (this.floor === 'safe') {
      if (this.safeMilitia.group.visible && this.facing(cam, this.safeMilitia.group.position) > 0.84) return 'photo_militia';
      return null;
    }
    const chest = this.giant.group.position.clone();
    chest.y += 14;
    if (this.facing(cam, chest) > 0.75) return 'photo_giant';
    if (this.facing(cam, this.deckEye.group.position) > 0.88) return 'yellow_cam';
    return this.facing(cam, this.floatCam.position) > 0.88 ? 'yellow_cam' : null;
  }

  /** Strange Revolver interacts with every threat in Yellow: Safe HollowMilitia, Deck Eye, and Abyssal Giant! */
  public override fire(cam: THREE.PerspectiveCamera): boolean {
    const h = this.host;
    cam.getWorldPosition(this._vA);
    cam.getWorldDirection(this._vB);

    // 1. Floor -54: Shoot HollowMilitia to brass-ricochet & stagger it back!
    if (this.floor === 'safe' && this.safeMilitia.group.visible) {
      const mp = this.safeMilitia.group.position;
      const d = Math.hypot(mp.x - this._vA.x, mp.z - this._vA.z);
      const aim = this.facing(cam, new THREE.Vector3(mp.x, mp.y + 1.35, mp.z));
      if (d < 22 && aim > 0.91) {
        this.safeMilitia.hitRicochet(this._vA);
        h.horror.militiaBellStep(mp, 1.0);
        h.flash(0.42);
        h.shake(0.025);
        return true;
      }
    }

    // 2. Floor -110: Shoot OverwatcherEye lens to blind & spin it out for 10s!
    if (this.floor === 'deck' && !this.deckEye.blinded) {
      const ep = this.deckEye.group.position;
      const d = ep.distanceTo(this._vA);
      if (d < 28 && this.facing(cam, ep) > 0.93) {
        this.deckEye.hitBlind(10.0);
        h.horror.eyeShutterClick(ep, 1.0);
        h.flash(0.45);
        return true;
      }
    }

    // 3. Floor -110: Shoot the colossal Giant's face with the Strange Revolver!
    const head = this.giant.rig?.head;
    if (!this.awake || !head || !h.rig.strange) return false;
    const facePos = this.faceAt();
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    if (this.facing(cam, headWorld) < 0.78 && (!facePos || this.facing(cam, facePos) < 0.78)) return false;
    this.stun = 2.4;
    if (this.face === 'down' && this.faceT > 0.65) {
      h.act('face_shot');
      return true;
    }
    this.giant.material.uniforms.uStagger.value = 1;
    h.audio.playUncleanBellow(2.2);
    return true;
  }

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
      this.faceMid = new THREE.Vector3(
        (box.min.x + box.max.x) / 2,
        THREE.MathUtils.lerp(box.min.y, box.max.y, 0.7),
        (box.min.z + box.max.z) / 2
      );
    }
    return head.localToWorld(this.faceMid.clone());
  }

  private lift(): void {
    const h = this.host;
    this.face = 'gone';
    this.faceT = 0;
    this.stun = 2.8;
    this.giant.material.uniforms.uStagger.value = 1;
    h.audio.playUncleanBellow(1.4);
    h.horror.holdBreath(2);
    h.shake(0.04);
    this.schedule(700, () => h.voice.line('yellow_face_shot', true));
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
      this.host.ui.showTerminal(
        'FAITHFUL OS',
        [
          {
            name: 'TO WHOEVER SITS HERE',
            body:
              'Gone to lunch.\n\nFIFTY-FOUR.   31 R · 7 L · 19 R\n\nIt does not kill them. But they stop, and for a moment I think they know who they were before the Tears.\n\n                          S. MILAMITZ',
          },
          {
            name: 'HYMNAL',
            body:
              'PLAYING ON ALL FLOORS\n\nDo not stop playback.\nThe Auditor sleeps while we sing.\nWhen the tape slips, stay low behind the partition.\n\nOPERATORS ON DUTY ....... 0',
          },
          {
            name: 'ATTENDANCE',
            body: 'PRESENT ................. 0\nABSENT .................. 0\nSTILL HERE ............ 614\nSTAR EYE EDEN ..... SEALED',
          },
        ],
        () => this.host.act('terminal_read')
      )
    );
  }

  public override apply(action: string): void {
    const h = this.host;
    if (action === 'terminal_read' && !this.terminalRead) {
      this.terminalRead = true;
      this.faceTimer = 0;
      this.hymn = 'off';
      this.hymnTimer = 15;
      this.auditor.setActive(false);
      h.horror.holdBreath(4);
    } else if (action === 'lift_safe' || action === 'lift_deck') {
      const to: Floor = action === 'lift_safe' ? 'safe' : 'deck';
      if (this.ride || this.floor === to) return;
      this.clearTimers();
      this.hymn = 'off';
      this.auditor.setActive(false);
      this.safeMilitia.group.visible = false;
      this.ride = { to, t: 0, dur: to === 'safe' ? 22 : 10 };
      this.syncFloorVisibility();
      if (!this.inCab()) h.player.pos.set(CAB.x, FLOORS[this.floor], CAB.z);
      h.audio.playElevatorCue('ding');
    } else if (action === 'safe_open' && !this.safeOpened) {
      this.safeOpened = true;
      void h.audio.playOneShot('sfx_clasp', { volume: 0.5, rate: 0.8 });
      this.schedule(500, () => void h.audio.playOneShot('sfx_creak', { volume: 0.6, rate: 0.7, maxDuration: 1.6 }));
    } else if (action === 'gun_taken' && !this.gunTaken) {
      this.gunTaken = true;
      if (this.gunMesh) this.gunMesh.visible = false;
      this.safeMilitia.group.position.set(CAB.x, FLOORS.safe, CAB.z + CAB.half + 5.2);
      this.safeMilitia.group.visible = true;
      this.militiaHits = 0;
      h.rig.setStrangeGun(true, 6);
      h.rig.setPistolDrawn(true);
      void h.audio.playOneShot('sfx_clasp', { volume: 0.55 });
      h.horror.vacuumDrop(0.7);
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
    this.clearTimers();
    this.falling = false;
    this.over = false;
    this.grace = 3;
    this.proximity = 0;
    this.militiaHits = 0;
    this.militiaSlow = 0;
    if (this.floor === 'deck') {
      for (const s of this.segments) {
        s.fall = 0;
        s.mesh.visible = true;
        s.mesh.position.y = FLOORS.deck;
        s.mesh.rotation.set(0, 0, 0);
      }
      this.awake = false;
      this.face = 'none';
      // Properly reset Giant back beside Leg 2 instead of leaving it at Leg 3!
      this.giant.group.position.set(PATH[1][0] - 12, FLOORS.deck - VOID + 18, PATH[1][1] + 14);
      this.wake();
      p.pos.set(PATH[1][0] - 3, FLOORS.deck, PATH[1][1]);
      p.yaw = Math.PI / 2;
      p.pitch = 0;
      this.host.rig.setStrangeGun(true, 6);
      this.host.rig.setPistolDrawn(true);
      this.host.voice.line('yellow_retry', true);
    } else if (this.floor === 'safe') {
      p.pos.set(CAB.x, FLOORS.safe, CAB.z + CAB.half + 15.2);
      p.yaw = Math.PI;
      this.safeMilitia.group.position.set(CAB.x, FLOORS.safe, CAB.z + CAB.half + 4.5);
      this.safeMilitia.group.visible = this.gunTaken;
      if (this.gunTaken) {
        this.host.rig.setStrangeGun(true, 6);
        this.host.rig.setPistolDrawn(true);
      }
    } else {
      p.pos.copy(this.spawnPos);
      p.yaw = 0;
      this.hymn = 'off';
      this.hymnTimer = 2;
      this.auditor.setActive(false);
    }
  }

  // ------------------------------------------------------------------------------------------------- the frame

  public update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    this.speedScale = 1.0;
    this.rift.update(elapsed);
    this.exitRift.update(elapsed);
    this.grace = Math.max(0, this.grace - dt);
    this.militiaSlow = Math.max(0, this.militiaSlow - dt);
    if (this.militiaSlow > 0) this.speedScale = Math.min(this.speedScale, 0.52);

    if (this.ride) this.updateRide(dt);
    else {
      const p = this.host.player.pos;
      const nearDoor =
        Math.abs(p.x - CAB.x) < 2.1 && Math.abs(p.z - (CAB.z + CAB.half + 0.4)) < 2.6 && Math.abs(p.y - FLOORS[this.floor]) < 1.4;
      const wantOpen = this.inCab() || nearDoor ? 1 : 0;
      this.cabOpen = THREE.MathUtils.lerp(this.cabOpen, wantOpen, Math.min(1, dt * 4.5));
    }
    this.cabDoors.forEach((d, i) => (d.position.x = (i ? 1 : -1) * (CAB.half / 2 + this.cabOpen * CAB.half * 0.94)));
    this.shutter.position.y = THREE.MathUtils.clamp(
      this.shutter.position.y + (this.terminalRead && this.faceTimer > 8 ? dt * 0.8 : 0),
      1.28,
      3.86
    );
    this.safeOpen = THREE.MathUtils.clamp(this.safeOpen + (this.safeOpened ? dt * 0.55 : 0), 0, 1);
    if (this.safeDoor) this.safeDoor.rotation.y = Math.PI - this.safeOpen * 1.9;

    if (this.floor === 'office') this.updateOffice(dt, elapsed);
    else if (this.floor === 'safe') this.updateSafeFloor(dt, elapsed);
    else this.updateDeck(dt, elapsed);
  }

  private updateSafeFloor(dt: number, elapsed: number): void {
    if (this.ride) return;
    const h = this.host;
    this.space = 'concrete';
    this.hush = false;
    this.dread = this.gunTaken ? 0.65 : 0.3;
    this.objective = this.gunTaken ? 'GET PAST IT TO THE ELEVATOR' : this.safeOpened ? 'TAKE THE REVOLVER' : 'THE SAFE';
    this.readout = 'FL −54';
    if (h.player.pos.z > -32.5) this.cue('f54', 'yellow_f54');

    if (this.safeMilitia.group.visible && !this.over) {
      const mp = this.safeMilitia.group.position;
      const distM = h.player.pos.distanceTo(mp);
      const mRes = this.safeMilitia.update(dt, elapsed, h.player.pos, distM < 15.5, {
        camera: h.camera,
        maxChaseDist: 18.0,
        minDist: 1.85,
        colliders: this.walls.safe,
      });
      // Keep Militia inside the vault wing corridor
      mp.x = THREE.MathUtils.clamp(mp.x, CAB.x - 2.0, CAB.x + 2.0);
      mp.z = THREE.MathUtils.clamp(mp.z, CAB.z + CAB.half + 1.2, CAB.z + CAB.half + 16.5);

      if (mRes.stepped) h.horror.militiaBellStep(mp, 0.78);
      if (mRes.arcShock) {
        this.militiaHits++;
        this.militiaSlow = 1.65;
        h.horror.arcCrack(mp, 1.0);
        h.glitch(0.75);
        h.shake(0.032);
        h.flash(0.35);
        if (this.militiaHits >= 2) {
          this.over = true;
          h.blackout(0.25);
          h.taken();
        }
      }
      this.dread = Math.max(this.dread, THREE.MathUtils.clamp(1 - distM / 14, 0.3, 0.95));
      this.proximity = THREE.MathUtils.clamp(1 - distM / 13, 0, 1);
    } else {
      this.proximity = THREE.MathUtils.lerp(this.proximity, 0, dt * 3);
    }
  }

  private updateOffice(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const lit = this.hymn === 'silent' ? 0.08 : this.hymn === 'slow' ? 0.35 + 0.35 * Math.abs(Math.sin(elapsed * 9)) : 1;
    this.officeLights.forEach((l, i) => {
      const buzz = i === 2 && Math.sin(elapsed * 23) * Math.sin(elapsed * 3.1) > 0.5 ? 0.3 : 1;
      l.intensity = THREE.MathUtils.lerp(l.intensity, 15 * lit * buzz, Math.min(1, dt * 12));
    });
    this.panelMat.color.setRGB(lit, 0.91 * lit, 0.66 * lit);
    this.hemi.intensity = 0.14 + 0.72 * lit;
    this.sitters.update(h.camera.position, elapsed);
    if (this.ride) return;

    this.space = 'house';
    this.hush = this.hymn !== 'sing' || this.silences === 0;
    const inManager = p.pos.z < -34.2 && p.pos.x < -7;
    if (p.pos.z < -20 && this.hymn !== 'silent' && this.hymn !== 'slow') this.cue('manager', 'yellow_manager');
    this.objective =
      this.hymn === 'silent'
        ? "DON'T LET IT HEAR YOU"
        : this.hymn === 'slow'
          ? 'THE HYMN IS SLIPPING'
          : !this.terminalRead
            ? 'FIND THE OFFICE WITH A WINDOW'
            : this.inCab()
              ? 'FLOOR −54'
              : 'THE ELEVATOR';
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

  private updateWindowFace(dt: number, elapsed: number): void {
    const h = this.host;
    const before = this.faceTimer;
    this.faceTimer += dt;
    const past = (t: number): boolean => before < t && this.faceTimer >= t;
    if (past(0.5)) {
      h.horror.occludedKnock(new THREE.Vector3(-13.2, 1.6, -44), 2, true);
      h.horror.glassStress(new THREE.Vector3(-13.2, 1.6, -44), 0.95);
    }
    const f = this.windowFace;
    f.group.visible = this.faceTimer > 1.2 && this.faceTimer < 11;
    f.headYaw = Math.sin(elapsed * 0.6) * 0.14;
    f.update(elapsed);
    const head = f.rig?.head;
    if (head && f.group.visible) {
      f.group.updateMatrixWorld(true);
      const w = head.getWorldPosition(new THREE.Vector3());
      const z = THREE.MathUtils.lerp(-51.5, -46.8, THREE.MathUtils.smoothstep(this.faceTimer, 1.2, 4));
      const sink = this.faceTimer > 9 ? (this.faceTimer - 9) * 1.8 : 0;
      f.group.position.x += -13.2 - w.x;
      f.group.position.y += 1.45 - sink - w.y;
      f.group.position.z += z - w.z;
    }
    if (past(1.6)) {
      h.horror.stinger(0.95, 2.4);
      h.horror.glassStress(new THREE.Vector3(-13.2, 1.6, -44), 1.0);
      h.shake(0.028);
      h.glitch(0.65);
      this.dread = 1;
    }
    if (past(4.6)) this.cue('term', 'yellow_terminal', true);
    if (past(12)) this.cue('liftgo', 'yellow_elevator_go');
  }

  private sing(phrases = 2 + (this.silences % 2)): void {
    this.hymn = 'sing';
    for (let i = 0; i < phrases; i++) {
      this.schedule(i * 7900, () => {
        if (this.hymn !== 'sing' || this.floor !== 'office' || this.ride) return;
        const a = i * 2.4 + this.silences;
        const p = this.host.player.pos;
        this.host.horror.hymn({ pos: new THREE.Vector3(p.x + Math.sin(a) * 5, 1.2, p.z + Math.cos(a) * 5), power: 1.5 });
      });
    }
    this.hymnTimer = phrases * 7.9;
  }

  private windDown(): void {
    this.hymn = 'slow';
    this.hymnTimer = this.host.horror.hymn({ power: 1.3, slow: 0.52, detune: -420 }) || 4;
    if (this.silences === 0) this.host.voice.line('yellow_hymn_warn', true);
  }

  private get silenceLength(): number {
    return 8.5 + Math.min(3.5, this.silences);
  }

  private beginSilence(): void {
    const p = this.host.player.pos;
    this.hymn = 'silent';
    this.hymnTimer = this.silenceLength;
    this.grace = 0.85;
    this.auditor.setActive(true, p);
    this.host.horror.holdBreath(this.hymnTimer);
    void this.host.audio.playOneShot('sfx_switch', { volume: 0.5, rate: 0.6 });
    this.host.horror.auditorScrape(this.auditor.group.position, false);
  }

  private updateSilence(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const moving = this.grace <= 0 && p.speed > 0.35;
    const crouching = p.crouch > 0.45;
    const res = this.auditor.update(dt, elapsed, p.pos, moving, crouching, h.rig.lanternOn, this.walls.office);

    this.dread = THREE.MathUtils.lerp(this.dread, Math.max(0.58, res.dread), dt * 2.4);
    this.proximity = THREE.MathUtils.clamp(1 - res.dist / 16, 0, 1);
    if (res.scrapeTick) {
      h.horror.auditorScrape(this.auditor.group.position, res.alerted);
      if (res.alerted) h.glitch(0.35);
    }
    if (res.caught && !this.over) {
      this.over = true;
      this.auditor.setActive(false);
      h.horror.stinger(1.2, 1.5);
      h.horror.auditorScrape(p.pos, true);
      h.shake(0.055);
      h.glitch(0.85);
      h.taken();
      return;
    }

    if (this.hymnTimer <= 0) {
      this.auditor.setActive(false);
      this.proximity = 0;
      this.silences++;
      const n = Math.min(this.sitters.members.length, 4 + this.silences * 5);
      this.sitters.members.forEach((m, i) => {
        m.yaw = (i * 7) % this.sitters.members.length < n ? Math.atan2(p.pos.x - m.x, p.pos.z - m.z) : this.deskYaws[i];
      });
      this.sing();
      if (this.silences === 1) h.voice.line('yellow_hymn_safe', true);
    }
  }

  /**
   * Reinvented Yellow Elevator Descent (NO MORE VIOLET 13TH-FLOOR WATCHER DUPLICATE!):
   * Pitch-black spatial-HRTF breathing crowd shifting politely around you while OCCUPANCY climbs 1 -> 15,
   * leaving 10 greasy hatted stains + YOUR hatless silhouette on the cab walls when the light returns!
   */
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
    if (Math.floor(t0 / 1.9) !== Math.floor(r.t / 1.9)) {
      void h.audio.playOneShot('sfx_step_thud', { volume: 0.12, rate: 0.5, lowpassHz: 300 });
    }

    const a = r.to === 'safe' ? 115 : -54;
    const b = r.to === 'safe' ? -54 : -110;
    const f = Math.round(THREE.MathUtils.lerp(a, b, THREE.MathUtils.smoothstep(r.t, 1.2, r.dur - 1)));
    this.readout = `FL ${f < 0 ? '−' : ''}${Math.abs(f)}`;
    this.readoutWarn = false;
    this.objective = '';

    if (r.to === 'safe') {
      if (past(1.5)) this.cue('r1', 'yellow_ride_1', true);
      if (past(6.2)) {
        h.horror.vacuumDrop(0.75);
        h.horror.elevatorCrowdBreath(new THREE.Vector3(CAB.x, FLOORS.office + 1.5, CAB.z), 10.0);
      }
      if (r.t > 6.2 && r.t < 7.2) {
        this.cabLight.intensity = Math.random() < 0.45 ? 0.08 : 2.8;
      }
      if (r.t >= 7.2 && r.t < 16.5) {
        // Near-pitch-dark cab while 14 invisible passengers breathe and shuffle around you!
        this.cabLight.intensity = 0.08 + (Math.sin(r.t * 17) > 0.92 ? 0.35 : 0);
        this.dread = 0.85;
        const occ = r.t < 8.5 ? 4 : r.t < 10.5 ? 9 : 15;
        this.stamp = `OCCUPANCY ${occ} · OVERLOAD`;
        // Their smeared silhouettes seep onto the steel one by one while the light struggles.
        this.marks.visible = r.t > 10.5;
      }
      if (past(9.2)) h.voice.line('yellow_ride_2', true);
      if (past(12.2)) h.horror.hymn({ power: 1.55, slow: 0.92, detune: -700 });
      if (past(16.5)) {
        h.flash(0.35);
        this.marks.visible = true;
        if (this.ownMark) this.ownMark.visible = true;
        this.stamp = null;
        h.horror.stinger(0.55, 1.1);
      }
      if (past(17.4)) h.voice.line('yellow_ride_3', true);
      if (r.t > 16.5) {
        this.cabLight.intensity = 7;
        this.dread = 0.45;
      }
    }
    if (r.to === 'deck') {
      if (past(1.2)) this.cue('marks', 'yellow_marks', true);
      if (past(5.6)) h.horror.holdBreath(3.5);
      if (r.t > 5.6 && r.t < 6.4) this.cabLight.intensity = Math.random() < 0.5 ? 0.2 : 5;
      if (past(6.4)) {
        h.blackout(0.55);
        this.marks.visible = false;
        h.horror.breath(-0.4, 1);
      }
      if (r.t > 6.4) this.cabLight.intensity = 4;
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
      this.syncFloorVisibility();
      if (r.to === 'deck') this.cue('f110', 'yellow_f110');
    }
  }

  private setAir(): void {
    const deck = this.floor === 'deck';
    const c = new THREE.Color(deck ? 0x35290d : 0x1a1407);
    this.scene.background = c;
    this.fog.color.copy(c);
    this.fog.density = deck ? 0.0112 : 0.068;
    this.hemi.intensity = deck ? 0.78 : 0.22;
    this.giant.group.visible = deck;
    this.officeLights.forEach((l) => (l.intensity = 0));
  }

  private wake(): void {
    if (this.awake) return;
    this.awake = true;
    this.wakeT = 0;
    const sNow = this.along(this.host.player.pos.x, this.host.player.pos.z);
    this.front = Math.min(sNow - 10.5, LEG_1 - 14);
    this.host.horror.vacuumDrop(0.85);
    this.schedule(850, () => {
      this.host.audio.playUncleanBellow(4);
      this.host.horror.stinger(1.2, 2.6);
      this.host.shake(0.06);
      this.host.glitch(0.8);
    });
    this.cue('wake', 'yellow_crawler_wakes', true);
  }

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
    this.objective = this.face === 'down' ? 'HOLD YOUR GROUND' : this.awake ? 'GET TO THE GLASS' : 'KEEP TO THE WALKWAY';
    const s = this.along(p.pos.x, p.pos.z);

    // Keep eerie floating camera spotlight dramatic even during the chase (instead of shutting off to flat ambient!)
    this._vA.set(
      p.pos.x + Math.sin(elapsed * 0.35) * 4.4,
      y + 2.8 + Math.sin(elapsed * 0.85) * 0.35,
      p.pos.z + Math.cos(elapsed * 0.35) * 4.4
    );
    this.floatCam.position.lerp(this._vA, Math.min(1, dt * 1.1));
    this.floatCam.lookAt(p.pos.x, p.pos.y + 1.4, p.pos.z);
    this.floatLight.position.copy(this.floatCam.position);
    this.floatLight.target.position.set(p.pos.x, p.pos.y + 1, p.pos.z);
    this.floatLight.intensity = this.awake ? 18 + Math.sin(elapsed * 19) * 3.5 : 26;
    if (s > 10) this.cue('cam', 'yellow_cam');
    if (s > 23) this.cue('crawler', 'yellow_crawler');

    // Wired OverwatcherEye: lock-on wakes the Giant early AND triggers a blinding flash! (Shoot lens to blind!)
    const locked = this.deckEye.update(dt, elapsed, p.pos, { maxDetectDist: 16.5, canDetect: true });
    if (this.deckEye.shutterClick) h.horror.eyeShutterClick(this.deckEye.group.position, 0.72);
    if (locked) {
      h.horror.eyeLockOn(this.deckEye.group.position, 0.98);
      h.glitch(0.55);
      h.flash(0.32);
      if (!this.wakeSent) {
        this.wakeSent = true;
        h.act('wake');
      } else {
        this.front += 2.2;
      }
    }
    const eyeProx = THREE.MathUtils.clamp(1 - this.deckEye.group.position.distanceTo(p.pos) / 18, 0, 1);
    const giantProx = this.awake ? (this.face === 'down' ? 1 : 0.72) : THREE.MathUtils.clamp(1 - this.giant.group.position.distanceTo(p.pos) / 52, 0, 0.45);
    this.proximity = Math.max(eyeProx * 0.65, giantProx);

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
      const up = y - VOID + 33 * THREE.MathUtils.smoothstep(this.wakeT, 0.6, 3.6);
      const lastLeg = p.pos.x < PATH[2][0] + 3;
      const beside = lastLeg
        ? this._vB.set(p.pos.x + 16, up, p.pos.z + 13)
        : this._vB.set(p.pos.x - 13, up, p.pos.z + 16);
      if (this.face === 'none' && lastLeg && p.pos.z > FACE_FROM && !this.over) {
        this.face = 'down';
        this.faceT = 0;
        h.blackout(0.32);
        h.horror.holdBreath(1.2);
      }
      this.faceT += dt;
      const u = g.material.uniforms;
      if (this.face === 'down') {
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
          void h.audio.playOneShot('sfx_slam', {
            volume: 1,
            rate: 0.5,
            position: new THREE.Vector3(PATH[3][0], y, FACE_Z),
            refDistance: 8,
            maxDistance: 60,
          });
          h.voice.line('yellow_face', true);
        }
        if (h.rig.strange && h.rig.ammo > 0) {
          // Loaded revolver: you MUST pull the trigger into its face — hesitating lets it lunge and swallow you!
          if (this.faceT > 11.2 && !this.over) {
            this.over = true;
            h.horror.stinger(1.25, 2.0);
            h.shake(0.08);
            h.glitch(0.95);
            h.voice.line('yellow_caught', true);
            h.taken();
            return;
          }
        } else if (this.faceT > 10.2) {
          // Out-of-ammo fallback so empty cylinder can never softlock the player
          this.lift();
        }
      } else {
        g.mode = 'crawl';
        g.lunge = 0;
        g.aggro = 1.0;
        g.headPitch = THREE.MathUtils.damp(g.headPitch, 0, 2, dt);
        u.uBright.value = THREE.MathUtils.damp(u.uBright.value, 1, 1.2, dt);
        u.uCloseKill.value = THREE.MathUtils.damp(u.uCloseKill.value, 0, 2, dt);
        if (this.face === 'gone' && this.faceT < 1.6) beside.set(PATH[3][0] + 9, y - VOID + 41, FACE_Z + 15);
        g.group.position.lerp(
          beside,
          Math.min(1, dt * (this.face === 'gone' && this.faceT < 1.6 ? 2.4 : this.stun > 0 ? 0.4 : 1.9))
        );
      }
      let d = Math.atan2(p.pos.x - g.group.position.x, p.pos.z - g.group.position.z) - g.group.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.group.rotation.y += d * Math.min(1, dt * 2.6);
      g.rear = THREE.MathUtils.lerp(
        g.rear,
        this.face === 'down' ? 0.25 : this.stun > 0 ? 0.15 : 0.55 + 0.45 * Math.sin(elapsed * 3.1),
        Math.min(1, dt * 5)
      );
      g.phase += dt * 3;
      g.material.uniforms.uAlert.value = 0.7;

      if (this.wakeT > 1.6 && !this.over) {
        const gap = s - this.front;
        // Fix out-of-ammo trap: NEVER collapse the segment right under the player's feet while face blocks the lane!
        const rate =
          this.stun > 0
            ? 0.5
            : this.face === 'down'
              ? gap < 4.8
                ? 0
                : 2.2
              : gap > 15
                ? 6.6
                : gap < 4
                  ? 3.8
                  : 4.5;
        this.front += dt * rate;
        for (const seg of this.segments) {
          if (seg.s >= this.front || seg.fall > 0) continue;
          seg.fall = 0.001;
          if (seg.s < s - 22) continue;
          void h.audio.playOneShot('sfx_slam', {
            volume: 0.8,
            rate: 0.6 + Math.random() * 0.3,
            position: new THREE.Vector3(seg.x, y, seg.z),
            refDistance: 6,
            maxDistance: 60,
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

  public override dispose(): void {
    this.clearTimers();
    this.auditor.dispose();
    super.dispose();
  }
}
