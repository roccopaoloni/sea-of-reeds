import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadGLBModel } from '../engine/assetLoader';
import { batchStatic } from '../engine/batchStatic';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { DOCUMENTS } from '../content/documents';
import { BoxCollider, hasLineOfSight } from './collision';
import { Figure } from './figure';
import { createNightmareWatcherMaterial, instantiateWatcherHorror, loadAllWatcherProtos, watcherKindFor } from './horrorModels';
import { AuditorSyncState, TheAuditor, TheMimic } from './overhaulMonsters';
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

/** Cab centre. Every floor hangs off the same shaft, doors to the +Z side. */
const CAB = { x: 12, z: -35.6, half: 1.7 };
const FLOORS = { office: 0, safe: -40, deck: -90 } as const;
type Floor = keyof typeof FLOORS;

const WALK_W = 2.5;
const SEG = 3;
/** Short, punchy ~71m gantry under −110, as corners. The elevator is at one end and the glass at the other. */
const PATH: Array<[number, number]> = [[12, -33.6], [12, -10], [-6, -10], [-6, 20]];
const LEG_1 = PATH[1][1] - PATH[0][1]; // 23.6m
const LEG_2 = PATH[1][0] - PATH[2][0]; // 18.0m
const Z_GLASS = PATH[3][1] + 2.95; // 22.95
const VOID = 46;
/** The gantry shears right at your heels once you hit s = 18m. */
const COLLAPSE_AT = 18.0;
/** Beyond this point along the gantry the glass gives up its ending. */
const REVEAL_AT = LEG_1 + LEG_2 + (PATH[3][1] - 6 - PATH[2][1]);
const COLLAPSE_SPEED = 3.45;
/** Window glass pane plane on Floor +115. */
const PANE = { x: -13.2, y: 1.65, z: -44.0, w: 4.8, h: 1.65 };

export interface YellowWorldSnapshot {
  floor: Floor;
  terminalRead: boolean;
  safeOpened: boolean;
  gunTaken: boolean;
  auditor: AuditorSyncState;
  deckPhase: 'walk' | 'collapsing' | 'reveal';
  exitReady: boolean;
  tapeTimeSec: number;
}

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
 * YELLOW TEST — Corporate Abyss of Stanlee Milamitz & Herval Toliwis:
 * - Floor +115: Haunted Faithful OS cubicle maze. When the Hymn dies a copy of YOU (same harness,
 *   head on backwards, moonwalking backwards toward you) closes in — but only while the tape is
 *   silent AND you are not looking at it. It is always set down behind you.
 *   Reading Milamitz's terminal kills the office lights row by row: in the glass your reflection
 *   lags half a second behind you while the office behind it fills with standing silhouettes.
 * - Elevator (115 -> -54): pitch-black descent with 14 invisible passengers and their marks.
 * - Floor -54 Vault: Milamitz's safe holds the Strange Revolver. Taking it seals the wing with
 *   THE AUDITOR (the tall porcelain-masked thing): shoot it reeling, get past it to the lift.
 *   Caught = static blackout and thrown back to the safe, never an eaten-respawn loop.
 * - Floor -110 Abyssal Gantry: the walkway shears behind you over the tanks; at its end a glass
 *   observation window shows THIS office reproduced beyond it, every desk occupied by a copy of
 *   you that rises to look back. No giant, no eye. When the glass goes dark, the way home opens.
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
  private ownMark: THREE.Mesh | null = null;
  private officeLights: THREE.PointLight[] = [];
  private panelMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  private panelMesh: THREE.InstancedMesh | null = null;
  private panelZ: number[] = [];
  private panelBase: number[] = [];
  private lightOrder: number[] = [];
  private rowKilled = 0;

  private hymn: Hymn = 'off';
  private hymnTimer = 4;
  private silences = 0;
  private mimic: TheMimic;
  /** Vault armory Auditor on Floor −54 (not the office silence monster anymore). */
  private auditor: TheAuditor;
  private grace = 0;
  /** Times it has had this player in the vault. It only lets go twice. */
  private vaultCatches = 0;
  private timers: number[] = [];

  private terminalRead = false;
  private memoRead = false;
  private safeNoteRead = false;
  private faceTimer = -1;
  private paneMat!: THREE.MeshBasicMaterial;
  private mirrorSelf!: Figure;
  private mirrorHist: Array<{ x: number; z: number; yaw: number; t: number; moving: boolean }> = [];
  private scareSilhouettes = new THREE.Group();
  private windowReflectBackdrop = new THREE.Group();
  private lampRowsWasOut = false;
  private safeOpen = 0;
  private safeOpened = false;
  private gunTaken = false;
  private gunMesh: THREE.Object3D | null = null;
  private safeDoor: THREE.Object3D | null = null;
  private shutter: THREE.Mesh;

  private segments: Segment[] = [];
  private deckPhase: 'walk' | 'collapsing' | 'reveal' = 'walk';
  private deckFront = 0;
  private revealT = 0;
  private exitReady = false;
  private collapseCue = false;
  private floatCam = new THREE.Group();
  private floatLight = new THREE.SpotLight(0xfff0c8, 0, 44, 0.24, 0.52, 1.15);
  private copyStage = new THREE.Group();
  private copyInterior = new THREE.Group();
  private copyDarkBacking: THREE.Mesh | null = null;
  private copyOfficeLight: THREE.PointLight | null = null;
  private copyRows: THREE.Group[] = [];
  private copyStanders: THREE.Group[][] = [];
  private copyLampMats: THREE.MeshBasicMaterial[] = [];
  private copyWindowMat!: THREE.MeshBasicMaterial;
  private copySelf!: Figure;
  private copyGun = new THREE.Group();
  private copyGunAttached = false;
  private copyShot = false;
  private copyShotT = -1;
  private copySatSfx = false;
  private copyCrackMesh: THREE.Mesh | null = null;
  private copyPoundsFired = 0;
  private exitReadyTime = 0;
  private vaultLockPending = false;
  private vaultLockDelay = 0;
  private cues = new Set<string>();
  private fog = new THREE.FogExp2(0x281f08, 0.056);
  private hemi = new THREE.HemisphereLight(0xcaa84c, 0x261e0c, 0.30);
  private falling = false;
  private over = false;

  // Pre-allocated scratch vectors for zero-GC updates
  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();
  private readonly _camPos = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector3();
  private readonly _tint = new THREE.Color();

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

    // Floor −54 vault Auditor: patrols the armory wing once the revolver leaves the safe.
    const sy = FLOORS.safe;
    const z0 = CAB.z + CAB.half;
    this.auditor = new TheAuditor([
      new THREE.Vector3(CAB.x, sy, z0 + 2.2),
      new THREE.Vector3(CAB.x - 1.0, sy, z0 + 6.2),
      new THREE.Vector3(CAB.x + 1.0, sy, z0 + 10.6),
      new THREE.Vector3(CAB.x, sy, z0 + 14.8),
    ]);

    // Floor +115 silence stalker: the copy of you.
    this.mimic = new TheMimic();

    this.shutter = this.buildOffice();
    this.buildWindowScare();
    this.buildCab();
    this.buildSafeFloor();
    this.buildDeck();
    this.setupInteractables();
    this.safeRoot.add(this.auditor.group);
    this.officeRoot.add(this.mimic.group, this.mirrorSelf.group, this.scareSilhouettes, this.windowReflectBackdrop);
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
    this.paneMat = new THREE.MeshBasicMaterial({ color: 0xd8a638, transparent: true, opacity: 0.14, depthWrite: false });
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(PANE.w, PANE.h), this.paneMat);
    pane.position.set(PANE.x, PANE.y, PANE.z);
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

    // Grounded paper memo resting directly on cubicle desk (cx=2, cz=2 -> x=-4.0, desk z=-16.9)
    const memoMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xd6c79a, roughness: 0.92 })
    );
    memoMesh.rotation.x = -Math.PI / 2;
    memoMesh.position.set(-4.0, 0.77, -16.9);
    s.add(memoMesh);

    const shut = slab(
      surface(swatch(32, 64, 5, (c, w, h, r) => {
        speckle('#524835', ['#403828', '#645842'], 0.8)(c, w, h, r);
        c.fillStyle = '#241f15';
        for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 2);
        c.fillStyle = '#8b7342';
        c.fillRect(0, h - 5, w, 5);
      }), { metalness: 0.35, roughness: 0.58 }),
      CAB.x,
      1.28,
      -33.72,
      3.4,
      2.56,
      0.08,
      2.56
    );
    s.add(shut);

    // Art-Deco tarnished-bronze exterior elevator portal frame, floor dial & call button plate (Floor +115)
    this.buildElevatorPortalFacade(s, CAB.x, 0, -33.68, '115');

    const panels: THREE.Vector3[] = [];
    for (let x = -16; x <= 16; x += 8) for (let z = -30; z <= 4; z += 6.8) panels.push(new THREE.Vector3(x, H - 0.01, z));
    panels.push(new THREE.Vector3(-13, H - 0.01, -38.6));
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1.25, 0.04, 0.62), this.panelMat, panels.length);
    const m = new THREE.Matrix4();
    const tint = new THREE.Color();
    panels.forEach((p, i) => {
      im.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      const base = (i * 7) % 5 === 0 ? 0.12 : (i * 3) % 7 === 0 ? 0.5 : 1;
      im.setColorAt(i, tint.setScalar(base));
      this.panelZ.push(p.z);
      this.panelBase.push(base);
    });
    im.instanceColor!.needsUpdate = true;
    this.panelMesh = im;
    s.add(im);
    for (const [x, z] of [[-13, -38.6], [-8, -23], [8, -23], [0, -9], [12, -30], [-13, -5]]) {
      const l = new THREE.PointLight(0xffdc86, 13, 16, 1.5);
      l.position.set(x, 2.4, z);
      this.officeLights.push(l);
      s.add(l);
    }
    // Rows fail from the elevator end of the office inward, the manager's office going dark last.
    this.lightOrder = this.officeLights.map((_, i) => i).sort((a, b) => this.officeLights[b].position.z - this.officeLights[a].position.z);
    return shut;
  }

  /**
   * Floor +115 window scare cast: a reflection of YOU behind the glass (driven with a half-second lag
   * from the player's own body history) and real sculpted Watcher silhouettes filling the dark office behind it.
   */
  private buildWindowScare(): void {
    this.mirrorSelf = new Figure('./models/player.glb', { hide: ['HeldDisc'], glow: 0.5 });
    this.mirrorSelf.group.visible = false;

    const spots: Array<[number, number, number]> = [
      [-16.4, -47.4, 0.25],
      [-15.35, -49.3, -0.2],
      [-14.2, -46.6, 0.1],
      [-12.2, -48.3, -0.3],
      [-11.15, -46.7, 0.3],
      [-10.35, -49.1, -0.15],
      [-15.8, -51.4, 0.05],
      [-13.4, -50.8, 0.2],
      [-10.9, -51.5, -0.1],
    ];
    const groups: THREE.Group[] = [];
    spots.forEach(([x, z, yaw], i) => {
      const g = new THREE.Group();
      g.position.set(x, 0.02, z);
      g.rotation.y = yaw;
      g.scale.setScalar(0.94 + (i % 3) * 0.05);
      g.visible = false;
      this.scareSilhouettes.add(g);
      groups.push(g);
    });
    this.scareSilhouettes.visible = true;

    // Dark reflected office room shell behind the 115th-floor window (visible ONLY during the dark-mirror scare
    // so your reflection & standing silhouettes stand inside a mirrored room instead of floating in open sky!)
    const reflFloorMat = new THREE.MeshBasicMaterial({ color: 0x16120a, fog: false });
    const reflWallMat = new THREE.MeshBasicMaterial({ color: 0x0d0b07, fog: false });
    const reflFloor = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 10.6), reflFloorMat);
    reflFloor.rotation.x = -Math.PI / 2;
    reflFloor.position.set(PANE.x, -0.02, PANE.z - 5.3);
    const reflBack = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 3.2), reflWallMat);
    reflBack.position.set(PANE.x, 1.5, PANE.z - 10.5);
    const reflCeil = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 10.6), reflWallMat);
    reflCeil.rotation.x = Math.PI / 2;
    reflCeil.position.set(PANE.x, 2.85, PANE.z - 5.3);
    this.windowReflectBackdrop.add(reflFloor, reflBack, reflCeil);
    this.windowReflectBackdrop.visible = false;

    const silMat = createNightmareWatcherMaterial({
      instanced: false,
      rimStrength: 0.22,
      farFadeStart: 18,
      farFadeEnd: 46,
    });
    silMat.uniforms.uExposure.value = 0.24;
    void loadAllWatcherProtos()
      .then((protos) => {
        groups.forEach((g, i) => {
          const rig = instantiateWatcherHorror(protos[watcherKindFor(i)], silMat);
          rig.head.rotation.z = ((i % 3) - 1) * 0.14;
          g.add(rig.group);
        });
      })
      .catch(() => {});
  }

  /** Art-Deco brushed-bronze elevator doorway surround, semicircular floor dial & hall call button. */
  private buildElevatorPortalFacade(parent: THREE.Object3D, cx: number, floorY: number, zFace: number, floorText: string): void {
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

  private buildCab(): void {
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
    this.buildElevatorPortalFacade(s, CAB.x, y, z0 + 0.05, '-54');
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
    const l = new THREE.PointLight(0xffcf70, 8.5, 13, 1.4);
    l.position.set(CAB.x, y + 2.2, z0 + len - 2.4);
    const lMid = new THREE.PointLight(0xd9a84c, 4.4, 12, 1.45);
    lMid.position.set(CAB.x, y + 2.2, z0 + 10.6);
    const l2 = new THREE.PointLight(0xd9a84c, 4.2, 11, 1.45);
    l2.position.set(CAB.x, y + 2.2, z0 + 4.8);
    s.add(l, lMid, l2);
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
    // Add corner junction plates into `this.segments` so they fall cleanly instead of floating in mid-air!
    const corners: Array<[number, number, number]> = [
      [PATH[1][0], PATH[1][1], LEG_1],
      [PATH[2][0], PATH[2][1], LEG_1 + LEG_2],
    ];
    for (const [cx, cz, cs] of corners) {
      const cg = new THREE.Group();
      cg.add(slab(grate, 0, -0.07, 0, WALK_W + 0.25, 0.12, WALK_W + 0.25, 1));
      cg.position.set(cx, y, cz);
      this.deckRoot.add(cg);
      this.segments.push({ x: cx, z: cz, along: 'z', halfLen: (WALK_W + 0.25) * 0.5, s: cs, mesh: cg, fall: 0 });
    }
    // The way home opens cleanly a couple steps back along the final gantry pad so you ALWAYS see it and deliberately step through!
    this.exitRift.group.position.set(PATH[3][0], y, PATH[3][1] - 2.6);
    this.exitRift.group.visible = false;
    this.deckRoot.add(this.exitRift.group);
    this.buildElevatorPortalFacade(this.deckRoot, CAB.x, y, CAB.z + CAB.half + 0.04, '-110');
    this.buildCopyStage();
    this.floatCam.position.set(2, y + 3.2, -20);
    this.floatLight.target.position.set(CAB.x, y - 14, -20);
    this.deckRoot.add(this.floatCam, this.floatLight, this.floatLight.target);
  }

  /**
   * The ending set beyond the gantry: a wall of glass showing Floor +115 rebuilt in the abyss.
   * Four rows of desks with a real harnessed copy of YOU (`player.glb`) at every chair, dark until you arrive.
   */
  private buildCopyStage(): void {
    const y = FLOORS.deck;
    const wx = PATH[3][0];
    const zGlass = Z_GLASS;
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
    this.copyWindowMat = new THREE.MeshBasicMaterial({ color: 0x2a2110, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 5.2), this.copyWindowMat);
    glass.position.set(wx, y + 3.15, zGlass + 0.03);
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
    const shell = new THREE.MeshBasicMaterial({ color: 0x382c14, fog: false });
    const shellDark = new THREE.MeshBasicMaterial({ color: 0x4a3918, fog: false });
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
    const rowsZ = [3.95, 8.15, 12.35, 16.55].map((o) => zGlass + o);
    const allStanders: THREE.Group[] = [];
    for (let r = 0; r < rowsZ.length; r++) {
      const row = new THREE.Group();
      row.visible = false;
      const rz = rowsZ[r];
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x181308, fog: false });
      this.copyLampMats.push(lampMat);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.12, 0.42), lampMat);
      lamp.position.set(wx, floorY + 4.55, rz + 0.75);
      row.add(lamp);
      const standers: THREE.Group[] = [];
      for (const cx of cols) {
        const desk = new THREE.Mesh(geoDesk, deskMat);
        desk.position.set(cx, floorY + 0.84, rz + 0.12);
        const legA = new THREE.Mesh(geoLeg, deskMat);
        legA.position.set(cx - 0.86, floorY + 0.42, rz + 0.12);
        const legB = new THREE.Mesh(geoLeg, deskMat);
        legB.position.set(cx + 0.86, floorY + 0.42, rz + 0.12);
        const screen = new THREE.Mesh(geoScreen, screenMat);
        screen.position.set(cx, floorY + 1.2, rz - 0.1);
        row.add(desk, legA, legB, screen);

        const stander = new THREE.Group();
        stander.position.set(cx, floorY - 0.42, rz + 0.72);
        stander.rotation.y = Math.PI;
        stander.userData.baseY = floorY - 0.42;
        row.add(stander);
        standers.push(stander);
        allStanders.push(stander);
      }
      this.copyRows.push(row);
      this.copyStanders.push(standers);
      this.copyStage.add(row);
    }

    // Populate all 20 desk-copy standers with properly skeleton-cloned player.glb explorer meshes!
    void loadGLBModel('./models/player.glb', true)
      .then((proto) => {
        for (const st of allStanders) {
          const clone = cloneSkinned(proto);
          clone.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.frustumCulled = false;
            if (m.name.includes('HeldDisc')) m.visible = false;
            const mat = m.material;
            if (mat instanceof THREE.MeshStandardMaterial) {
              const c = mat.clone();
              c.fog = false;
              // Crisp dark silhouetted explorer figures against backlit amber office walls & screens!
              c.color.multiplyScalar(0.52);
              c.emissive.setHex(0x141008);
              c.emissiveIntensity = 0.25;
              m.material = c;
            }
          });
          st.add(clone);
        }
      })
      .catch(() => {});

    this.copySelf = new Figure('./models/player.glb', { hide: ['HeldDisc'], glow: 0.55 });
    this.copySelf.group.position.set(wx, floorY, zGlass + 0.70);
    this.copySelf.group.rotation.y = Math.PI; // face the player through the glass
    this.copySelf.group.visible = false;
    this.copyStage.add(this.copySelf.group);

    // Load real strange_revolver.glb into copyGun (with dark fallback); attached directly to copySelf.foreR once loaded!
    const fallbackGun = new THREE.Group();
    const gunMetal = new THREE.MeshBasicMaterial({ color: 0x15171c, fog: false });
    const gunGrip = new THREE.MeshBasicMaterial({ color: 0x2a1a0c, fog: false });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.24, 8), gunMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.062, 0.13);
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.078, 10), gunMetal);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.058, 0.0);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.145, 0.058), gunGrip);
    grip.position.set(0, -0.036, -0.038);
    grip.rotation.x = -0.36;
    fallbackGun.add(barrel, cylinder, grip);
    this.copyGun.add(fallbackGun);
    this.copyGun.visible = false;
    this.copySelf.group.add(this.copyGun);

    void loadGLBModel('./models/strange_revolver.glb', true)
      .then((sr) => {
        fallbackGun.visible = false;
        sr.scale.setScalar(1.2);
        sr.rotation.set(0, Math.PI, 0);
        sr.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mt of mats) {
            if (mt && 'fog' in mt) (mt as THREE.MeshStandardMaterial).fog = false;
          }
        });
        this.copyGun.add(sr);
      })
      .catch(() => {});

    this.deckRoot.add(this.copyStage);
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
          // Desks are all empty (no seated Watchers anywhere in Yellow).
        } else {
          chairs.push({ x: x + 0.6, y: 0, z: z + flip * 0.5, yaw: cx * 1.3 });
        }
      }
    }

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

    // Place Milamitz Field Notebook on a side crate 1.45m east of the safe so prompts never fight y_gun!
    const noteStand = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.56, 0.46),
      new THREE.MeshStandardMaterial({ color: 0x3b3324, roughness: 0.9 })
    );
    noteStand.position.set(CAB.x + 1.45, sy + 0.28, safeZ - 0.35);
    const noteMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.024, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x5c3a1e, emissive: 0x1a0e04, roughness: 0.85 })
    );
    noteMesh.position.set(CAB.x + 1.45, sy + 0.58, safeZ - 0.35);
    noteMesh.rotation.y = -0.25;
    safeProps.add(noteStand, noteMesh);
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
        position: at(CAB.x + CAB.half - 0.12, 1.32, CAB.z + 0.25),
        size: [0.42, 0.72, 0.55],
        radius: 2.1,
        enabled: () => !this.ride && this.inCab() && this.floor === 'office' && this.terminalRead,
        onInteract: () => this.host.act('lift_safe'),
      },
      {
        id: 'y_lift2',
        label: 'E · FLOOR −110',
        position: at(CAB.x + CAB.half - 0.12, FLOORS.safe + 1.32, CAB.z + 0.25),
        size: [0.42, 0.72, 0.55],
        radius: 2.1,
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
        position: at(CAB.x - 0.08, FLOORS.safe + 0.6, safeZ - 0.2),
        size: [0.36, 0.24, 0.36],
        radius: 1.85,
        enabled: () => this.floor === 'safe' && this.safeOpen > 0.8 && !this.gunTaken,
        onInteract: () => this.host.act('gun_taken'),
      },
      {
        id: 'y_safe_note',
        label: 'E · READ MILAMITZ FIELD NOTEBOOK',
        position: at(CAB.x + 1.45, FLOORS.safe + 0.62, safeZ - 0.35),
        size: [0.38, 0.24, 0.38],
        radius: 1.85,
        enabled: () => this.floor === 'safe' && !this.safeNoteRead,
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
    if (this.ride || this.cabOpen < 0.72 || (this.floor === 'office' && this.shutter.position.y < 3.2)) {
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

  /** Is there still walkway here? Corner plates are now real falling segments in `this.segments`! */
  private holds(x: number, z: number): boolean {
    for (const s of this.segments) {
      const hx = s.along === 'x' ? s.halfLen + 0.16 : WALK_W / 2;
      const hz = s.along === 'z' ? s.halfLen + 0.16 : WALK_W / 2;
      if (Math.abs(x - s.x) > hx || Math.abs(z - s.z) > hz) continue;
      if (s.fall <= 0.25) return true;
    }
    return false;
  }

  public override constrain(prev: THREE.Vector3, pos: THREE.Vector3): void {
    if (this.floor !== 'deck' || this.falling) return;
    const M = 0.26;
    const solid = (x: number, z: number): boolean => {
      if (Math.abs(x - CAB.x) < CAB.half - 0.2 && z < CAB.z + CAB.half + 0.6 && z > CAB.z - CAB.half) return true;
      for (const s of this.segments) {
        const hx = s.along === 'x' ? s.halfLen + 0.12 : WALK_W / 2 - M;
        const hz = s.along === 'z' ? s.halfLen + 0.12 : WALK_W / 2 - M;
        if (Math.abs(x - s.x) <= hx && Math.abs(z - s.z) <= hz) return true;
      }
      return [PATH[1], PATH[2]].some(([cx, cz]) => Math.abs(x - cx) <= WALK_W / 2 && Math.abs(z - cz) <= WALK_W / 2);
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
      if (this.mimic.active && this.facing(cam, this.mimic.group.position) > 0.84) return 'photo_mimic';
      return null;
    }
    if (this.floor === 'safe') {
      if (this.auditor.active && this.facing(cam, this.auditor.group.position) > 0.84) return 'photo_auditor';
      return null;
    }
    if (this.copySelf.group.visible && this.facing(cam, this.copySelf.group.position) > 0.82) {
      return this.copyShot ? 'photo_self_armed' : 'photo_self';
    }
    return this.facing(cam, this.floatCam.position) > 0.88 ? 'yellow_cam' : null;
  }

  /** The Strange Revolver is for the thing in the vault: one round puts the Auditor reeling. Behind the glass it reminds the copies who they were. */
  public override fire(cam: THREE.PerspectiveCamera): boolean {
    if (this.floor === 'safe' && this.auditor.active) {
      cam.getWorldPosition(this._vA);
      cam.getWorldDirection(this._vB);
      const mp = this.auditor.group.position;
      const d = Math.hypot(mp.x - this._vA.x, mp.z - this._vA.z);
      const aim = this.facing(cam, new THREE.Vector3(mp.x, mp.y + 1.35, mp.z));
      cam.getWorldPosition(this._vA); // facing() used it as scratch
      const clearLOS = hasLineOfSight(this._vA.x, this._vA.z, mp.x, mp.z, mp.y + 1.3, this.walls.safe, 0.04);
      if (d < 24 && aim > 0.9 && clearLOS) {
        this.host.act('auditor_shot');
        return true;
      }
      return false;
    }
    if (
      this.floor === 'deck' &&
      this.deckPhase === 'reveal' &&
      !this.copyShot &&
      !this.exitReady &&
      this.revealT > 2.3 &&
      this.copySelf.group.visible
    ) {
      const cp = cam.getWorldPosition(new THREE.Vector3());
      const wx = PATH[3][0];
      const aim = this.facing(cam, new THREE.Vector3(wx, FLOORS.deck + 1.85, Z_GLASS));
      if (cp.z < Z_GLASS + 0.25 && Math.abs(cp.z - Z_GLASS) < 32 && Math.abs(cp.x - wx) < 14 && aim > 0.78) {
        this.host.act('copy_shot');
        return true;
      }
    }
    return false;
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
              'PLAYING ON ALL FLOORS\n\nDo not stop playback.\nWhen the tape dies, what wears your harness moves along the aisles — only when nobody is looking.\nTurn around. Hold it still until the singing comes back.\n\nOPERATORS ON DUTY ....... 0',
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
      this.mimic.setActive(false);
      h.horror.holdBreath(4);
    } else if (action === 'lift_safe' || action === 'lift_deck') {
      const to: Floor = action === 'lift_safe' ? 'safe' : 'deck';
      if (this.ride || this.floor === to) return;
      this.clearTimers();
      this.hymn = 'off';
      this.mimic.setActive(false);
      this.auditor.setActive(false);
      this.ride = { to, t: 0, dur: to === 'safe' ? 14 : 9 };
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
      // The revolver is bait: lifting it out of the safe wakes the thing at the vault door.
      this.auditor.setActive(true);
      this.auditor.place(new THREE.Vector3(CAB.x, FLOORS.safe, CAB.z + CAB.half + 2.1), 0);
      h.rig.setStrangeGun(true, 6);
      h.rig.setPistolDrawn(true);
      void h.audio.playOneShot('sfx_clasp', { volume: 0.55 });
      void h.audio.playOneShot('sfx_slam', {
        volume: 0.85,
        rate: 0.55,
        position: new THREE.Vector3(CAB.x, FLOORS.safe, CAB.z + CAB.half + 1.6),
        refDistance: 8,
        maxDistance: 50,
      });
      h.horror.vacuumDrop(0.8);
      h.shake(0.03);
      this.cue('gun', 'yellow_safe', true);
      // Delay yellow_vault_lock to 6.4s (or until stepping out of safe end) so yellow_safe never gets chopped off!
      this.vaultLockPending = true;
      this.vaultLockDelay = 6.4;
    } else if (action === 'hymn_slow') {
      if (this.floor === 'office' && !this.ride && this.hymn === 'sing') this.windDown();
    } else if (action === 'auditor_shot') {
      if (this.floor === 'safe' && this.auditor.active) {
        this.auditor.stagger(3.4);
        h.horror.auditorScrape(this.auditor.group.position, true);
        h.flash(0.42);
        h.shake(0.03);
      }
    } else if (action === 'copy_shot') {
      if (this.floor === 'deck' && this.deckPhase === 'reveal' && !this.copyShot && !this.exitReady) {
        const wx = PATH[3][0];
        this.copyShot = true;
        this.copyShotT = this.revealT;
        this.copyGun.visible = true;
        if (this.copyCrackMesh) {
          this.copyCrackMesh.visible = true;
          (this.copyCrackMesh.material as THREE.MeshBasicMaterial).opacity = 0.92;
        }
        h.horror.glassStress(this._vA.set(wx, FLOORS.deck + 2.2, Z_GLASS), 0.95);
        h.flash(0.36);
        h.shake(0.038);
        h.glitch(0.44);
        void h.audio.playOneShot('sfx_creak', {
          volume: 0.5,
          rate: 0.66,
          maxDuration: 0.9,
          position: new THREE.Vector3(wx, FLOORS.deck + 1.3, Z_GLASS + 5),
          refDistance: 8,
          maxDistance: 60,
        });
      }
    }
  }

  public override revived(): void {
    this.over = false;
    this.falling = false;
    this.grace = 4;
  }

  public override retry(): void {
    const p = this.host.player;
    this.clearTimers();
    this.falling = false;
    this.over = false;
    this.grace = 3;
    this.proximity = 0;
    if (this.floor === 'deck') {
      this.resetDeck();
      // Spawn cleanly BEFORE COLLAPSE_AT (s = 13.6 < 18.0) so retry gives a real run-up instead of instant shear!
      p.pos.set(CAB.x, FLOORS.deck, -20.0);
      p.yaw = Math.PI;
      p.pitch = 0;
      this.host.voice.line('yellow_retry', true);
    } else if (this.floor === 'safe') {
      p.pos.set(CAB.x, FLOORS.safe, CAB.z + CAB.half + 15.2);
      p.yaw = Math.PI;
      p.pitch = 0;
      if (this.gunTaken) {
        this.auditor.setActive(true);
        this.auditor.place(new THREE.Vector3(CAB.x, FLOORS.safe, CAB.z + CAB.half + 2.1), 0);
        this.host.rig.setStrangeGun(true, 6);
        this.host.rig.setPistolDrawn(true);
      }
    } else {
      p.pos.copy(this.spawnPos);
      p.yaw = 0;
      p.pitch = 0;
      this.hymn = 'off';
      this.hymnTimer = 2;
      this.mimic.setActive(false);
    }
  }

  // ------------------------------------------------------------------------------------------------- the frame

  public update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    this.speedScale = 1.0;
    this.rift.update(elapsed);
    this.exitRift.update(elapsed);
    this.grace = Math.max(0, this.grace - dt);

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
    const p = h.player;
    const z0 = CAB.z + CAB.half;
    this.space = 'concrete';
    this.hush = this.gunTaken;
    this.dread = this.gunTaken ? 0.74 : 0.3;
    this.objective = this.gunTaken
      ? 'REACH THE ELEVATOR'
      : this.safeOpened
        ? 'TAKE THE REVOLVER'
        : 'THE SAFE';
    this.readout = 'FL −54';
    if (p.pos.z > -32.5) this.cue('f54', 'yellow_f54');

    if (this.vaultLockPending && this.gunTaken && this.auditor.active && !this.over) {
      this.vaultLockDelay -= dt;
      const steppedOut = p.pos.z < z0 + 13.8;
      if (this.vaultLockDelay <= 0 || (steppedOut && !h.voice.busy)) {
        this.vaultLockPending = false;
        this.cue('vault_lock', 'yellow_vault_lock', false);
      }
    }

    // After it lets you go it stands at the far end and waits. That is your moment to raise the gun.
    if (this.auditor.active && !this.over && !(this.grace > 0 && this.vaultCatches > 0)) {
      const extra = (h.extraPlayers?.() ?? [])
        .filter((ep) => Math.abs(ep.pos.y - FLOORS.safe) < 3.0)
        .map((ep) => ({
          pos: ep.pos,
          moving: ep.speed > 0.35,
          crouching: ep.crouch > 0.45,
          lanternOn: ep.lanternOn,
        }));
      const res = this.auditor.update(dt, elapsed, p.pos, p.speed > 0.35, p.crouch > 0.45, h.rig.lanternOn, this.walls.safe, extra);
      // Keep it inside the vault wing (never crawling through the elevator or walls).
      const g = this.auditor.group.position;
      g.x = THREE.MathUtils.clamp(g.x, CAB.x - 2.15, CAB.x + 2.15);
      g.z = THREE.MathUtils.clamp(g.z, z0 + 0.9, z0 + 16.9);
      this.dread = Math.max(this.dread, THREE.MathUtils.clamp(0.5 + (1 - res.dist / 20) * 0.5, 0.42, 1));
      this.proximity = THREE.MathUtils.clamp(1 - res.dist / 15, 0, 1);
      if (res.scrapeTick) {
        h.horror.auditorScrape(this.auditor.group.position, res.alerted);
        if (res.alerted) h.glitch(0.28);
      }
      if (res.caught) {
        if (++this.vaultCatches >= 3) {
          this.vaultCatches = 0;
          this.over = true;
          this.auditor.place(new THREE.Vector3(CAB.x, FLOORS.safe, z0 + 2.1), 0);
          h.horror.auditorScrape(p.pos, true);
          h.horror.stinger(1.2, 1.5);
          h.taken();
          return;
        }
        // It puts you back at the safe with a loaded gun, so running dry can never strand you.
        this.auditor.place(new THREE.Vector3(CAB.x, FLOORS.safe, z0 + 2.1), 0);
        p.pos.set(CAB.x, FLOORS.safe, z0 + 15.4);
        p.yaw = Math.PI;
        p.pitch = 0;
        if (h.rig.ammo < 2) {
          h.rig.setStrangeGun(true, 6);
          h.rig.setPistolDrawn(true);
        }
        this.grace = 2.8;
        this.proximity = 0.3;
        h.horror.stinger(1.1, 1.5);
        h.horror.auditorScrape(p.pos, true);
        h.glitch(0.9);
        h.shake(0.05);
        h.blackout(0.75);
        h.flash(0.28);
        this.cue('vault_caught', 'yellow_vault_caught', true);
      }
    } else if (!this.gunTaken) {
      this.proximity = THREE.MathUtils.lerp(this.proximity, 0, dt * 3);
    }
  }

  private updateOffice(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const lit = this.hymn === 'silent' ? 0.08 : this.hymn === 'slow' ? 0.35 + 0.35 * Math.abs(Math.sin(elapsed * 9)) : 1;
    const windowPowerActive = this.faceTimer >= 0 && this.faceTimer < 12.6;
    if (!windowPowerActive) {
      this.officeLights.forEach((l, i) => {
        const buzz = i === 2 && Math.sin(elapsed * 23) * Math.sin(elapsed * 3.1) > 0.5 ? 0.3 : 1;
        l.intensity = THREE.MathUtils.lerp(l.intensity, 15 * lit * buzz, Math.min(1, dt * 12));
      });
      this.panelMat.color.setRGB(lit, 0.91 * lit, 0.66 * lit);
      this.hemi.intensity = 0.06 + 0.24 * lit;
    }
    if (this.ride) return;

    this.space = 'house';
    this.hush = this.hymn !== 'sing' || this.silences === 0;
    const inManager = p.pos.z < -34.2 && p.pos.x < -7;
    if (p.pos.z < -20 && this.hymn !== 'silent' && this.hymn !== 'slow') this.cue('manager', 'yellow_manager');
    const scare = this.faceTimer >= 0 && this.faceTimer < 12.3;
    this.objective = scare
      ? 'THE GLASS'
      : this.hymn === 'silent'
        ? 'HOLD IT STILL'
        : this.hymn === 'slow'
          ? 'THE HYMN IS SLIPPING'
          : !this.terminalRead
            ? 'THE GLASS'
            : this.inCab()
              ? 'FLOOR −54'
              : 'REACH THE ELEVATOR';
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

  /** Ceiling lamps and room lights die from the far office end (z = -4) inward, manager's office going dark last. */
  private applyWindowPower(h: LevelHost, power: number): void {
    const minZ = -38.6;
    const maxZ = -4.0;
    const cutoff = maxZ - power * (maxZ - minZ + 0.02);
    if (this.panelMesh?.instanceColor) {
      const col = this._tint;
      for (let i = 0; i < this.panelZ.length; i++) {
        const dist = cutoff - this.panelZ[i];
        const b = this.panelBase[i] * (dist >= 0 ? 0.5 + 0.5 * THREE.MathUtils.smoothstep(dist, 0, 4) : 0.025);
        this.panelMesh.setColorAt(i, col.setScalar(b));
      }
      this.panelMesh.instanceColor.needsUpdate = true;
      this.panelMat.color.setRGB(1 - 0.5 * power, 0.91 * (1 - 0.5 * power), 0.66 * (1 - 0.5 * power));
    }
    let killed = 0;
    for (const idx of this.lightOrder) {
      const l = this.officeLights[idx];
      if (!l) continue;
      if (l.position.z > cutoff) {
        l.intensity = 0;
        killed++;
      }
    }
    if (killed > this.rowKilled) {
      for (let k = this.rowKilled; k < killed; k++) {
        const l = this.officeLights[this.lightOrder[k]];
        if (!l) continue;
        void h.audio.playOneShot('sfx_switch', {
          volume: 0.42,
          rate: 0.96 - k * 0.05,
          position: l.position.clone(),
          refDistance: 6,
          maxDistance: 46,
        });
      }
      h.glitch(0.08);
    }
    this.rowKilled = killed;
    this.hemi.intensity = THREE.MathUtils.lerp(0.30, 0.08, power);
  }

  /**
   * The terminal kill-switch scare (replaces the giant face at the window):
   * lights die row by row -> the glass turns into a dark mirror where YOUR reflection trails half a second
   * behind your movements while the office behind it fills with standing silhouettes -> power slams back.
   */
  private updateWindowFace(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const before = this.faceTimer;
    this.faceTimer += dt;
    const t = this.faceTimer;
    const past = (at: number): boolean => before < at && t >= at;

    // Record the player's own body so the reflection can trail it.
    if (t > 3.2) {
      this.mirrorHist.push({ x: p.pos.x, z: p.pos.z, yaw: p.yaw, t: elapsed, moving: p.speed > 0.35 });
      while (this.mirrorHist.length > 2 && this.mirrorHist[0].t < elapsed - 1.6) this.mirrorHist.shift();
    }

    // Stage 1: lights fail row by row (0.7 → 4.4s), then slam back on (11.4 → 12.3s).
    const power = t < 11.4 ? THREE.MathUtils.clamp((t - 0.7) / 3.7, 0, 1) : t < 12.3 ? 1 - THREE.MathUtils.clamp((t - 11.4) / 0.9, 0, 1) : 0;
    this.applyWindowPower(h, power);

    if (past(0.5)) h.horror.holdBreath(3.5);
    if (past(4.5)) {
      h.horror.occludedKnock(new THREE.Vector3(PANE.x, 1.6, PANE.z), 2, true);
      h.horror.glassStress(new THREE.Vector3(PANE.x, 1.6, PANE.z), 0.95);
    }
    if (past(4.8)) {
      h.horror.stinger(0.92, 2.2);
      h.shake(0.022);
      h.glitch(0.55);
      this.dread = 1;
    }
    if (past(5.4)) this.cue('window', 'yellow_window', true);
    if (past(8.8)) this.cue('term', 'yellow_terminal', false);
    if (past(11.4)) {
      void h.audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.8 });
      h.flash(0.2);
    }
    if (past(12.2)) this.cue('liftgo', 'yellow_elevator_go');

    // Stage 2: dark glass = mirror. Reflection + standing silhouettes live inside the dark mirrored room from 4.4s to 11.45s.
    const scareOn = t > 4.4 && t < 11.45;
    this.windowReflectBackdrop.visible = scareOn;
    this.scareSilhouettes.children.forEach((g, i) => (g.visible = t > 4.9 + i * 0.22 && t < 11.45));
    this.mirrorSelf.group.visible = scareOn;
    const dark = t < 4.4 ? 0 : t < 11.4 ? THREE.MathUtils.smoothstep(t, 4.15, 4.6) : 1 - THREE.MathUtils.smoothstep(t, 11.4, 11.9);
    this.paneMat.opacity = 0.14 + dark * 0.42;
    this.paneMat.color.setRGB(
      THREE.MathUtils.lerp(0.847, 0.045, dark),
      THREE.MathUtils.lerp(0.651, 0.05, dark),
      THREE.MathUtils.lerp(0.22, 0.065, dark)
    );
    if (scareOn) {
      // Half a second behind the player: same x, mirrored z across the glass, mirrored yaw.
      const target = elapsed - 0.5;
      let snap = this.mirrorHist[0] ?? { x: p.pos.x, z: p.pos.z, yaw: p.yaw, t: elapsed, moving: false };
      for (let i = this.mirrorHist.length - 1; i >= 0; i--) {
        if (this.mirrorHist[i].t <= target) {
          snap = this.mirrorHist[i];
          break;
        }
      }
      this.mirrorSelf.group.position.set(snap.x, FLOORS.office, 2 * PANE.z - snap.z);
      this.mirrorSelf.group.rotation.y = -snap.yaw;
      this.mirrorSelf.play(snap.moving ? 'Walk' : 'Idle', 1);
      // Late tell: after a few seconds the reflection tilts its head on its own.
      const tilt = THREE.MathUtils.smoothstep(t, 9.2, 9.8);
      this.mirrorSelf.headTurn.x = tilt * 0.3;
      this.mirrorSelf.headTurn.z = tilt * 0.62;
      this.mirrorSelf.update(dt);
    }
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
    const h = this.host;
    const p = h.player;
    this.hymn = 'silent';
    this.hymnTimer = this.silenceLength;
    this.grace = 0.85;
    h.camera.getWorldPosition(this._camPos);
    h.camera.getWorldDirection(this._camDir);
    // Set it down behind you, outside the view cone. If there is nowhere behind (player backed into a
    // corner), it waits one wind-down instead of popping into the open.
    const placed = this.mimic.placeBehind(
      p.pos,
      this._camPos,
      this._camDir,
      (x, z) => Math.abs(x) < 18.6 && z > -31.8 && z < 6.2,
      this.walls.office
    );
    this.mimic.setActive(placed);
    if (placed) h.horror.auditorScrape(this.mimic.group.position, false);
    h.horror.holdBreath(this.hymnTimer);
    void h.audio.playOneShot('sfx_switch', { volume: 0.5, rate: 0.6 });
  }

  private readonly mimicBounds = (x: number, z: number): boolean => Math.abs(x) < 19 && z > -32.6 && z < 6.6;

  private updateSilence(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    h.camera.getWorldPosition(this._camPos);
    h.camera.getWorldDirection(this._camDir);
    const res = this.mimic.update(dt, elapsed, p.pos, this._camPos, this._camDir, true, this.mimicBounds, this.walls.office);
    if (res.stepTick && res.dist < 16) {
      void h.audio.playOneShot('sfx_step_thud', {
        volume: THREE.MathUtils.clamp(0.45 * (1 - res.dist / 17), 0.08, 0.42),
        rate: 0.78 + Math.random() * 0.1,
        lowpassHz: 950,
        position: this.mimic.group.position.clone(),
        refDistance: 4,
        maxDistance: 18,
      });
    }
    this.dread = THREE.MathUtils.lerp(this.dread, Math.max(0.5, res.dread), dt * 2.4);
    this.proximity = THREE.MathUtils.clamp(1 - res.dist / 17, 0, 1);

    if (res.caught && !this.over) {
      // Static catch, no "eaten-respawn" loop: the tape blacks out and you come to at the elevator.
      this.mimic.setActive(false);
      this.proximity = 0;
      h.horror.stinger(1.15, 1.6);
      h.glitch(0.88);
      h.shake(0.05);
      h.blackout(0.95);
      h.flash(0.2);
      p.pos.copy(this.spawnPos);
      p.yaw = 0;
      p.pitch = 0;
      this.grace = 3;
      this.sing(1);
      this.cue('mimic_caught', 'yellow_mimic_caught', true);
      return;
    }

    if (this.hymnTimer <= 0) {
      this.mimic.setActive(false);
      this.proximity = 0;
      this.silences++;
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
      if (past(1.0)) this.cue('r1', 'yellow_ride_1', true);
      if (past(3.8)) {
        h.horror.vacuumDrop(0.75);
        h.horror.elevatorCrowdBreath(new THREE.Vector3(CAB.x, FLOORS.office + 1.5, CAB.z), 6.8);
      }
      if (r.t > 3.8 && r.t < 4.5) {
        this.cabLight.intensity = Math.random() < 0.45 ? 0.18 : 1.6;
      }
      if (r.t >= 4.5 && r.t < 10.4) {
        // Dim flickering emergency amber (0.42) while 14 invisible passengers press around you!
        this.cabLight.color.setHex(0xd8882c);
        this.cabLight.intensity = 0.42 + (Math.sin(r.t * 19) > 0.84 ? 0.24 : -0.14 * (Math.sin(r.t * 31) > 0.7 ? 1 : 0));
        this.dread = 0.85;
        const occ = r.t < 5.8 ? 4 : r.t < 7.4 ? 9 : 15;
        this.stamp = `OCCUPANCY ${occ} · OVERLOAD`;
        this.marks.visible = r.t > 7.2;
      }
      if (past(5.8)) h.voice.line('yellow_ride_2', true);
      if (past(7.8)) h.horror.hymn({ power: 1.55, slow: 0.92, detune: -700 });
      if (past(10.4)) {
        h.flash(0.35);
        this.marks.visible = true;
        if (this.ownMark) this.ownMark.visible = true;
        this.stamp = null;
        this.cabLight.color.setHex(0xffe2a0);
        h.horror.stinger(0.55, 1.1);
      }
      if (past(11.1)) h.voice.line('yellow_ride_3', true);
      if (r.t > 10.4) {
        this.cabLight.intensity = 6.5;
        this.dread = 0.45;
      }
    }
    if (r.to === 'deck') {
      if (past(1.0)) this.cue('marks', 'yellow_marks', true);
      if (past(4.8)) h.horror.holdBreath(3.0);
      if (r.t > 4.8 && r.t < 5.6) this.cabLight.intensity = Math.random() < 0.5 ? 0.22 : 4.5;
      if (past(5.6)) {
        h.blackout(0.45);
        this.marks.visible = false;
        h.horror.breath(-0.4, 1);
      }
      if (r.t > 5.6) this.cabLight.intensity = 4;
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
    const c = new THREE.Color(deck ? 0x261d09 : 0x1c1608);
    this.scene.background = c;
    this.fog.color.copy(c);
    this.fog.density = deck ? 0.0135 : 0.042;
    this.hemi.intensity = deck ? 0.20 : 0.30;
    this.officeLights.forEach((l) => (l.intensity = 0));
  }

  private along(x: number, z: number): number {
    if (x > PATH[1][0] - WALK_W / 2) return z - PATH[0][1];
    if (x > PATH[2][0] + WALK_W / 2) return LEG_1 + (PATH[1][0] - x);
    return LEG_1 + LEG_2 + Math.max(0, z - PATH[2][1]);
  }

  /** The walkway starts shearing just 6m behind your heels with metallic structural shearing groans! */
  private startCollapse(s: number): void {
    const h = this.host;
    const p = h.player;
    this.deckPhase = 'collapsing';
    this.deckFront = Math.max(0, s - 6.0);
    this.dread = 0.86;
    h.horror.vacuumDrop(0.85);
    const shearPos = new THREE.Vector3(p.pos.x, FLOORS.deck, p.pos.z - 5);
    void h.audio.playOneShot('sfx_creak', {
      volume: 0.92,
      rate: 0.42,
      maxDuration: 1.8,
      position: shearPos,
      refDistance: 9,
      maxDistance: 70,
    });
    void h.audio.playOneShot('sfx_slam', {
      volume: 0.9,
      rate: 0.45,
      position: shearPos,
      refDistance: 9,
      maxDistance: 70,
    });
    this.schedule(650, () => {
      h.audio.playSubDrop(0.95, 2.2);
      void h.audio.playOneShot('sfx_creak', { volume: 0.85, rate: 0.36, maxDuration: 1.8, position: shearPos });
      void h.audio.playOneShot('sfx_slam', { volume: 0.85, rate: 0.38, position: shearPos });
      h.horror.stinger(1.05, 2.2);
      h.shake(0.06);
      h.glitch(0.75);
    });
    this.cue('collapse', 'yellow_crawler_wakes', true);
  }

  /** At the end of the gantry the glass wakes: a copy of Floor +115 with a copy of you at every desk. */
  private startReveal(s: number): void {
    const h = this.host;
    this.deckPhase = 'reveal';
    this.deckFront = Math.min(this.deckFront, s - 4.5);
    this.revealT = 0;
    this.exitReady = false;
    this.exitRift.group.visible = false;
    this.copySelf.group.visible = false;
    this.copySelf.reach = 0;
    this.copySelf.headTurn.set(0, 0, 0);
    this.copyShot = false;
    this.copyShotT = -1;
    this.copySatSfx = false;
    this.copyPoundsFired = 0;
    this.exitReadyTime = 0;
    this.copyGun.visible = false;
    if (this.copyCrackMesh) {
      this.copyCrackMesh.visible = false;
      (this.copyCrackMesh.material as THREE.MeshBasicMaterial).opacity = 0.0;
    }
    this.copyRows.forEach((r, i) => {
      r.visible = false;
      this.copyLampMats[i]?.color.setHex(0x181308);
      for (const st of this.copyStanders[i] ?? []) {
        st.position.y = st.userData.baseY as number;
        if (typeof st.userData.baseZ === 'number') st.position.z = st.userData.baseZ as number;
      }
    });
    this.copyInterior.visible = true;
    if (this.copyDarkBacking) this.copyDarkBacking.visible = false;
    if (this.copyOfficeLight) this.copyOfficeLight.intensity = 14;
    this.copyWindowMat.fog = false;
    this.copyWindowMat.needsUpdate = true;
    this.copyWindowMat.opacity = 0.42;
    this.copyWindowMat.color.setHex(0xffd98a);
    // The revolver always has one round left for the glass.
    if (!h.rig.strange) h.rig.setStrangeGun(true, 1);
    else if (h.rig.ammo < 1) h.rig.ammo = 1;
    h.rig.setPistolDrawn(true);
    h.horror.vacuumDrop(0.7);
    h.horror.holdBreath(5.5);
    void h.audio.playOneShot('sfx_slam', {
      volume: 0.5,
      rate: 0.4,
      position: new THREE.Vector3(PATH[3][0], FLOORS.deck, Z_GLASS),
      refDistance: 8,
      maxDistance: 60,
    });
  }

  private updateReveal(h: LevelHost, dt: number, elapsed: number): void {
    const p = h.player;
    const y = FLOORS.deck;
    const zGlass = Z_GLASS;
    const t0 = this.revealT;
    this.revealT += dt;
    const t = this.revealT;
    const past = (at: number): boolean => t0 < at && t >= at;
    // Two distinct dramatic paths:
    // - Path A (player shoots): copies drop back to chairs, double raises its own revolver -> muzzle flash blackout at copyShotT + 6.0s!
    // - Path B (player holds fire): copies advance toward the glass while double POUNDS on the pane 3 times cracking it -> blackout at 12.6s!
    const endAt = this.copyShot ? Math.max(12.2, this.copyShotT + 6.0) : 12.6;
    const sitT = this.copyShot ? THREE.MathUtils.smoothstep(t, this.copyShotT + 0.12, this.copyShotT + 0.85) : 0;
    const armT = this.copyShot ? THREE.MathUtils.smoothstep(t, this.copyShotT + 0.65, this.copyShotT + 1.85) : 0;
    const advanceT = !this.copyShot ? THREE.MathUtils.smoothstep(t, 6.4, 11.4) : 0;

    // Attach copyGun directly onto copySelf.foreR once player.glb finishes loading so it raises WITH the reflection's arm!
    if (!this.copyGunAttached && this.copySelf.foreR) {
      this.copyGunAttached = true;
      this.copyGun.removeFromParent();
      this.copyGun.position.set(0.0, -0.24, 0.04);
      this.copyGun.rotation.set(Math.PI * 0.5, 0, 0);
      this.copySelf.foreR.add(this.copyGun);
    }

    // The glass clears to crisp observation clarity (0.03 opacity, no yellow frosted haze); four rows light up.
    this.copyWindowMat.opacity = THREE.MathUtils.lerp(0.38, 0.03, THREE.MathUtils.smoothstep(t, 0.2, 1.6));
    // At the end the glass turns opaque and dead black.
    const soot = THREE.MathUtils.smoothstep(t, endAt - 0.25, endAt);
    if (soot > 0) {
      this.copyWindowMat.opacity = THREE.MathUtils.lerp(this.copyWindowMat.opacity, 0.86, soot);
      this.copyWindowMat.color.setRGB(
        THREE.MathUtils.lerp(1, 0.045, soot),
        THREE.MathUtils.lerp(0.85, 0.04, soot),
        THREE.MathUtils.lerp(0.54, 0.028, soot)
      );
    }
    for (let r = 0; r < this.copyRows.length; r++) {
      const onAt = 0.45 + r * 0.42;
      if (t > onAt && !this.copyRows[r].visible) {
        this.copyRows[r].visible = true;
        this.copyLampMats[r].color.setHex(0xffdc86);
        void h.audio.playOneShot('sfx_switch', {
          volume: 0.42,
          rate: 1.04 + r * 0.04,
          position: this._vA.set(PATH[3][0], y + 4.4, zGlass + 3.95 + r * 4.2),
          refDistance: 7,
          maxDistance: 70,
        });
        h.glitch(0.1);
      }
      // Every copy rises from its chair a row at a time — and if you refuse to shoot, they march closer to the glass!
      const rise = THREE.MathUtils.smoothstep(t, 1.8 + r * 0.3, 2.7 + r * 0.3) * (1 - sitT);
      for (const st of this.copyStanders[r] ?? []) {
        if (typeof st.userData.baseZ !== 'number') st.userData.baseZ = st.position.z;
        st.position.y = (st.userData.baseY as number) + rise * 0.44;
        st.position.z = (st.userData.baseZ as number) - advanceT * 2.1;
      }
    }

    if (past(0.9)) this.cue('final_reveal', 'yellow_final_reveal', true);
    if (past(3.8) && !this.copyShot) this.cue('final_turn', 'yellow_final_turn', false);
    // Path B (Player holds fire): double pounds heavily on the glass 3 times, cracking it progressively!
    if (!this.copyShot && !this.exitReady) {
      const poundTimes = [7.2, 8.9, 10.6];
      for (let pi = 0; pi < poundTimes.length; pi++) {
        if (this.copyPoundsFired === pi && t >= poundTimes[pi]) {
          this.copyPoundsFired = pi + 1;
          h.horror.occludedKnock(this._vA.set(PATH[3][0], y + 1.8, zGlass), 1, true);
          h.horror.glassStress(this._vA.set(PATH[3][0], y + 1.8, zGlass), 0.75 + pi * 0.12);
          h.shake(0.028 + pi * 0.012);
          h.glitch(0.24 + pi * 0.12);
          if (this.copyCrackMesh) {
            this.copyCrackMesh.visible = true;
            (this.copyCrackMesh.material as THREE.MeshBasicMaterial).opacity = 0.28 + pi * 0.26;
          }
        }
      }
    }
    if (this.copyShot) {
      if (t > this.copyShotT + 0.55) this.cue('final_remind', 'yellow_final_remind', true);
      if (t > this.copyShotT + 2.8) this.cue('final_reflect', 'yellow_final_reflect', false);
      if (!this.copySatSfx && sitT > 0.4) {
        this.copySatSfx = true;
        void h.audio.playOneShot('sfx_slam', {
          volume: 0.34,
          rate: 0.82,
          position: this._vA.set(PATH[3][0], y + 1.2, zGlass + 5),
          refDistance: 8,
          maxDistance: 60,
        });
        void h.audio.playOneShot('sfx_creak', {
          volume: 0.32,
          rate: 0.7,
          maxDuration: 0.8,
          position: this._vA.set(PATH[3][0], y + 1.2, zGlass + 7),
          refDistance: 8,
          maxDistance: 60,
        });
      }
    }

    // Your own double appears at the glass.
    if (t > 1.5) {
      if (!this.copySelf.group.visible) {
        this.copySelf.group.visible = true;
        this.copySelf.group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mt of mats) {
            if (mt && 'fog' in mt) (mt as THREE.MeshStandardMaterial).fog = false;
          }
        });
        this.copySelf.group.position.set(PATH[3][0], y + 0.42, zGlass + 0.70);
        this.copySelf.group.rotation.y = Math.PI;
        this.copySelf.play('Idle', 1);
        h.horror.glassStress(this._vA.set(PATH[3][0], y + 1.6, zGlass), 0.75);
      }
      // Step right up against the glass if the player holds fire
      const pressZ = !this.copyShot ? THREE.MathUtils.lerp(zGlass + 0.70, zGlass + 0.36, advanceT) : zGlass + 0.70;
      this.copySelf.group.position.z = pressZ;
      this.copySelf.headTurn.y = this.copyShot ? Math.sin(elapsed * 0.5) * 0.025 : Math.sin(elapsed * 0.8) * 0.09;
      this.copySelf.headTurn.z = this.copyShot
        ? armT * 0.05
        : THREE.MathUtils.smoothstep(t, 2.2, 3.0) * 0.16 + advanceT * 0.24;
      const poundPulse = !this.copyShot && this.copyPoundsFired > 0 ? Math.abs(Math.sin(elapsed * 5.2)) * 0.35 : 0;
      const reachAtGlass = THREE.MathUtils.smoothstep(t, 3.4, 4.5);
      this.copySelf.reach = this.copyShot ? Math.max(reachAtGlass, armT) : Math.min(1.0, reachAtGlass + poundPulse);
      if (this.copyShot) {
        this.copyGun.visible = true;
        if (!this.copyGunAttached) {
          this.copyGun.position.set(
            THREE.MathUtils.lerp(-0.3, -0.2, armT),
            THREE.MathUtils.lerp(0.84, 1.43, armT),
            THREE.MathUtils.lerp(0.14, 0.36, armT)
          );
          this.copyGun.rotation.x = THREE.MathUtils.lerp(0.35, 0, armT);
        }
      }
      this.copySelf.update(dt);
    }

    this.dread = THREE.MathUtils.lerp(this.dread, t < endAt ? 0.9 : 0.5, dt * 2);
    this.proximity = THREE.MathUtils.lerp(this.proximity, t < endAt ? 0.85 : 0, dt * 2);

    // The lamps die all at once, the glass goes black, and the way home opens BEHIND you on the gantry pad.
    if (past(endAt)) {
      this.copyRows.forEach((r) => (r.visible = false));
      this.copySelf.group.visible = false;
      this.copyGun.visible = false;
      if (this.copyCrackMesh) this.copyCrackMesh.visible = false;
      this.exitReady = true;
      this.exitReadyTime = 0;
      this.exitRift.group.visible = true;
      h.blackout(0.6);
      h.glitch(0.35);
      h.shake(0.03);
      h.horror.stinger(0.85, 1.8);
      if (this.copyShot) {
        h.flash(0.5);
        h.glitch(0.55);
        h.shake(0.045);
      } else {
        h.audio.playSubDrop(0.95, 2.2);
      }
      h.horror.glassStress(this._vA.set(PATH[3][0], y + 1.6, zGlass), 1.0);
      void h.audio.playOneShot('sfx_switch', { volume: 0.6, rate: 0.6 });
      h.voice.line('yellow_final_open', true);
    }

    // Require 1.5s grace & stepping deliberately into the exit mirror (never auto-exit the instant exitReady flips!)
    if (this.exitReady && !this.over) {
      this.exitReadyTime += dt;
      const rx = this.exitRift.group.position.x;
      const rz = this.exitRift.group.position.z;
      if (this.exitReadyTime > 1.5 && Math.hypot(p.pos.x - rx, p.pos.z - rz) < 1.35) {
        this.over = true;
        h.leave();
      }
    }
  }

  private resetDeck(): void {
    for (const seg of this.segments) {
      seg.fall = 0;
      seg.mesh.visible = true;
      seg.mesh.position.y = FLOORS.deck;
      seg.mesh.rotation.set(0, 0, 0);
    }
    this.deckPhase = 'walk';
    this.deckFront = 0;
    this.revealT = 0;
    this.exitReady = false;
    this.exitRift.group.visible = false;
    this.copySelf.group.visible = false;
    this.copySelf.reach = 0;
    this.copySelf.headTurn.set(0, 0, 0);
    this.copyShot = false;
    this.copyShotT = -1;
    this.copySatSfx = false;
    this.copyPoundsFired = 0;
    this.exitReadyTime = 0;
    this.copyGun.visible = false;
    if (this.copyCrackMesh) {
      this.copyCrackMesh.visible = false;
      (this.copyCrackMesh.material as THREE.MeshBasicMaterial).opacity = 0.0;
    }
    if (!this.copyGunAttached) {
      this.copyGun.position.set(-0.3, 0.84, 0.14);
      this.copyGun.rotation.set(0.35, 0, 0);
    }
    this.copyInterior.visible = false;
    if (this.copyDarkBacking) this.copyDarkBacking.visible = true;
    if (this.copyOfficeLight) this.copyOfficeLight.intensity = 0;
    this.copyRows.forEach((row, i) => {
      row.visible = false;
      this.copyLampMats[i]?.color.setHex(0x181308);
      for (const st of this.copyStanders[i] ?? []) st.position.y = st.userData.baseY as number;
    });
    this.copyWindowMat.fog = true;
    this.copyWindowMat.needsUpdate = true;
    this.copyWindowMat.opacity = 0.88;
    this.copyWindowMat.color.setHex(0x2a2110);
    this.floatCam.position.set(4, FLOORS.deck + 2.4, -20);
    this.floatLight.intensity = 22;
  }

  private updateDeck(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const y = FLOORS.deck;
    const s = this.along(p.pos.x, p.pos.z);
    this.space = 'chamber';
    this.readout = 'FL −110';
    this.hush = true;
    this.readoutWarn = this.deckPhase !== 'walk';

    // Orbit floatCam 9-12m out sweeping the dark specimen vats far below (never blinding the player's face!)
    const orbitR = 10.5 + Math.sin(elapsed * 0.27) * 1.5;
    this._vA.set(
      p.pos.x + Math.sin(elapsed * 0.32) * orbitR,
      y + 3.8 + Math.sin(elapsed * 0.72) * 0.45,
      p.pos.z + Math.cos(elapsed * 0.32) * orbitR
    );
    this.floatCam.position.lerp(this._vA, Math.min(1, dt * 1.1));
    const vatLookX = p.pos.x + Math.sin(elapsed * 0.48) * 8.0;
    const vatLookZ = p.pos.z + Math.cos(elapsed * 0.48) * 8.0;
    this.floatCam.lookAt(vatLookX, y - 16, vatLookZ);
    this.floatLight.position.copy(this.floatCam.position);
    this.floatLight.target.position.set(vatLookX, y - 16, vatLookZ);
    this.floatLight.intensity = 18 + Math.sin(elapsed * 19) * 2.5;

    if (s > 8) this.cue('cam', 'yellow_cam');
    if (s > 14 && this.deckPhase === 'walk') this.cue('crawler', 'yellow_crawler');

    if (this.deckPhase === 'walk') {
      this.objective = 'KEEP TO THE WALKWAY';
      this.proximity = THREE.MathUtils.clamp(1 - Math.abs(s - REVEAL_AT) / 48, 0, 0.4);
      if (s > COLLAPSE_AT) this.startCollapse(s);
    } else if (this.deckPhase === 'collapsing') {
      this.objective = 'RUN';
      if (s > REVEAL_AT) {
        this.startReveal(s);
      } else {
        this.deckFront += dt * COLLAPSE_SPEED;
        for (const seg of this.segments) {
          if (seg.s >= this.deckFront || seg.fall > 0) continue;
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
        const gap = Math.max(0, s - this.deckFront);
        this.dread = THREE.MathUtils.lerp(this.dread, 0.84, dt * 2.2);
        this.proximity = THREE.MathUtils.clamp(1 - gap / 12, 0.15, 1);
      }
    }

    if (this.deckPhase === 'reveal') {
      this.objective = this.exitReady
        ? 'BEHIND YOU · THE GLASS'
        : this.copyShot
          ? 'LOOK AT ITS HAND'
          : this.revealT > 3.6
            ? 'SHOOT IT · OR DO NOT'
            : 'THE GLASS';
      this.updateReveal(h, dt, elapsed);
    }

    // Segments already sheared off drop into the vats.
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
      // Fell into the tanks: a plain retry at the elevator landing, not an "eaten" loop.
      this.over = true;
      h.voice.line('yellow_caught', true);
      h.taken();
    }
  }

  public getSnapshot(tapeTimeSec: number): YellowWorldSnapshot {
    return {
      floor: this.floor,
      terminalRead: this.terminalRead,
      safeOpened: this.safeOpened,
      gunTaken: this.gunTaken,
      auditor: this.auditor.getSyncState(),
      deckPhase: this.deckPhase,
      exitReady: this.exitReady,
      tapeTimeSec,
    };
  }

  public applySnapshot(snap: YellowWorldSnapshot): void {
    const floorChanged = this.floor !== snap.floor;
    this.floor = snap.floor;
    this.ride = null;
    this.terminalRead = this.terminalRead || snap.terminalRead;
    if (this.terminalRead) this.shutter.position.y = 3.86;
    this.safeOpened = this.safeOpened || snap.safeOpened;
    if (this.safeOpened) this.safeOpen = 1;
    this.gunTaken = this.gunTaken || snap.gunTaken;
    if (this.gunTaken && this.gunMesh) this.gunMesh.visible = false;
    this.auditor.applySyncState(snap.auditor);
    this.deckPhase = snap.deckPhase;
    this.exitReady = this.exitReady || snap.exitReady;
    this.exitRift.group.visible = this.exitReady;
    const y = FLOORS[this.floor];
    this.cab.position.y = y;
    if (floorChanged) {
      this.host.player.pos.set(CAB.x, y, CAB.z);
      this.setAir();
    }
    this.syncFloorVisibility();
  }

  public override dispose(): void {
    this.clearTimers();
    this.auditor.dispose();
    super.dispose();
  }
}
