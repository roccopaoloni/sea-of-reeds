import * as THREE from 'three';
import { batchStatic } from '../engine/batchStatic';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { DOCUMENTS } from '../content/documents';
import { BoxCollider } from './collision';
import { Figure } from './figure';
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
import { HimApparition, RedHarvester } from './overhaulMonsters';
import { WatcherCrowd } from './watchers';
import type { RedEnding, RedWorldSnapshot } from '../net/protocol';

const R = 9;
const TALL = 24;
const FIN_R = 5.2;
const FIN_HALF = 0.62;
const DEEP = -4;
const Z = { door: -9, room: -20, hall: -36, mirrorRoom: -66, mirror: -75 };
const HIT_LIMIT = 5;
const PHOTO_EVIDENCE_NEEDED = 3;

interface Memory {
  id: string;
  line: string;
  angle: number;
  done: boolean;
  mesh: THREE.Object3D | null;
}

type Choice = 'home' | 'stay' | 'photographs';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const PILLAR = new THREE.Color(0xffd9c4);

/**
 * RED TEST (Overhauled 4-Act Masterpiece) — The Crucible of Lord's Tears & "Him":
 * - Act 1 (Central Array): 10,000 embedded SCP-093 discs, rotating light beams with visible
 *   dark shadow wedges behind the 6 monolith fins, fixed wall-escape colliders, and the 3
 *   hotel-fire memory confessions.
 * - Act 2 (Mainframe & Abyssal Observation Deck): SITUATION X-549 + 2 canon documents
 *   (Agent ·-··-·'s Final Report & High Father Uwalakin's Harvest Edict) + massive East
 *   observation window overlooking glowing blue-liquid energy conduits, broken vats, and
 *   HIM (`him_apparition.glb`) looming in the crimson abyss. Fixed `hallDoor` softlock!
 * - Act 3 (Processing Conduit & Specimen Vats — THE CHASE): Tank #10 ruptures and unleashes
 *   THE HARVESTER (`red_harvester.glb`), the canon green-brown-bleeding Unclean Technician!
 *   Loop around glowing specimen tanks, shoot it to stagger it in sprays of Tears fluid, and
 *   crank 2 heavy bulkhead pressure valves to unseal the Mirror Chamber blast door!
 * - Act 4 (Mirror Chamber): Blast door slams shut behind you as the Harvester pounds the steel;
 *   face your lagged reflection and choose between 3 visibly staged endings (with 3/3 Polaroid
 *   prints visibly laid out on the illuminated side plinth).
 */
export class RedTestWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, 7.4);
  private act1Root = new THREE.Group();
  private act2Root = new THREE.Group();
  private act3Root = new THREE.Group();
  private act4Root = new THREE.Group();
  private rift = new Rift(0xd23a26);
  private beams: THREE.Mesh[] = [];
  private shadowWedges: THREE.Mesh[] = [];
  private beamAngle = 1.2;
  private beamSpeed = 0.34;
  private pillarMat = new THREE.MeshBasicMaterial({ color: 0xffd9c4, fog: false });
  private pillarLight = new THREE.PointLight(0xfff2ea, 26, 24, 1.3);
  private hits = 0;
  private touched = 0;
  private crowd = new WatcherCrowd({ farFadeStart: 60, farFadeEnd: 120 });
  private crowdTimer = 0;
  private memories: Memory[] = [
    { id: 'm1', line: 'red_disc_1', angle: 2.15, done: false, mesh: null },
    { id: 'm2', line: 'red_disc_2', angle: -1.25, done: false, mesh: null },
    { id: 'm3', line: 'red_disc_3', angle: 0.75, done: false, mesh: null },
  ];
  private recall = 0;
  private recallIndex = -1;
  private ember = new THREE.PointLight(0xff6a1a, 0, 26, 1.2);
  private door: THREE.Mesh;
  private doorOpen = 0;
  private doorLampMat: THREE.MeshBasicMaterial | null = null;
  private ready = false;

  private screens: Array<{ ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture }> = [];
  private wordTimer = 0;
  private word = 0;
  private reels: THREE.Object3D[] = [];
  private logRead = false;
  private logReadTimer = 0;
  private agentDocRead = false;
  private edictDocRead = false;
  private severed = false;
  private hallDoor: THREE.Mesh;

  // Act 2 Observation Abyss ("HIM" + glowing blue-liquid energy pipes)
  private him: HimApparition;
  private himSurge = 0;
  private himGlassCracked = false;
  private pipeMaterials: THREE.MeshBasicMaterial[] = [];

  // Act 3 Tank Hall + Red Harvester Chase + 2 Bulkhead Purification Steam Valves
  private tankLights: THREE.PointLight[] = [];
  private tankGlow: THREE.MeshBasicMaterial[] = [];
  private tanked = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 80 });
  private twinInTank = new Figure('./models/player.glb', { glow: 1.6 });
  private tube10Glass: THREE.Mesh | null = null;
  private tube10Shards = new THREE.Group();
  private harvester: RedHarvester;
  private breachTriggered = false;
  private valveA = false;
  private valveB = false;
  private valveAMesh: THREE.Mesh | null = null;
  private valveBMesh: THREE.Mesh | null = null;
  private steamA: THREE.Mesh | null = null;
  private steamB: THREE.Mesh | null = null;
  private steamATimer = 0;
  private steamBTimer = 0;
  private mirrorBlastDoor: THREE.Mesh;
  private mirrorBlastOpen = 0;
  private mirrorSealedBehind = false;
  private klaxonLight: THREE.PointLight;
  private poundTimer = 0;

  // Act 4 Mirror Chamber
  private reflection = new Figure('./models/player.glb', { hide: ['HeldDisc'], glow: 1.1 });
  private trail: Array<{ t: number; x: number; z: number; yaw: number; pitch: number }> = [];
  private mimic = true;
  private glassTime = 0;
  private stillTime = 0;
  private offered = false;
  private chosen: Choice | null = null;
  private ending: RedEnding | null = null;
  private votes = new Map<string, Choice>();
  private voteTimer = -1;
  private pendingTouches: string[] = [];
  private family = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 80 });
  private mirrorFamily = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 80 });
  private pane: THREE.Mesh;
  private photoPlinthLight: THREE.PointLight;
  private plinthCards: THREE.Mesh[] = [];

  private cues = new Set<string>();
  private timers: number[] = [];
  private fog = new THREE.FogExp2(0x1b0705, 0.028);
  private hemi = new THREE.HemisphereLight(0xb06a55, 0x2a0d09, 0.55);
  private boxes: BoxCollider[] = [];
  private tankColliders: BoxCollider[] = [];
  private _colliders: BoxCollider[] = [];
  private over = false;
  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();

  constructor(host: LevelHost) {
    super(host);
    this.label = 'SCP-093 // RED TEST · 1974';
    this.space = 'chamber';
    this.objective = 'KEEP OUT OF THE LIGHT';
    this.grade = [0, 0, 0, 0, 0.88];
    this.scene.background = this.fog.color.clone();
    this.scene.fog = this.fog;
    this.scene.add(this.hemi, this.act1Root, this.act2Root, this.act3Root, this.act4Root);
    this.rift.group.position.set(0, 0, R - 0.35);
    this.act1Root.add(this.rift.group, this.ember);
    this.ember.position.set(0, 2.4, 0);

    this.door = this.buildDiscRoom();
    this.hallDoor = this.buildComputerRoom();
    this.him = new HimApparition(new THREE.Vector3(26, DEEP - 9.5, -28), 1.85);
    this.him.group.rotation.y = -Math.PI * 0.5;
    this.act2Root.add(this.him.group);

    this.mirrorBlastDoor = this.buildTankHall();
    this.klaxonLight = new THREE.PointLight(0xff2a14, 0, 24, 1.3);
    this.klaxonLight.position.set(0, DEEP + 5.8, Z.hall - 15);
    this.act3Root.add(this.klaxonLight);

    this.harvester = new RedHarvester(this.scene, new THREE.Vector3(4.1, DEEP, Z.hall - 25.6));
    this.act3Root.add(this.harvester.group);

    const mirrorBuilt = this.buildMirrorRoom();
    this.pane = mirrorBuilt.pane;
    this.photoPlinthLight = mirrorBuilt.plinthLight;

    this.setupInteractables();
    this.placeCrowds();
    this.act3Root.add(this.twinInTank.group);
    this.act4Root.add(this.reflection.group);
    this.reflection.group.visible = false;
    this.syncActVisibility(this.spawnPos.z);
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

  private buildDiscRoom(): THREE.Mesh {
    const s = this.act1Root;
    const stone = surface(swatch(64, 64, 21, speckle('#4a2a24', ['#3a1f1a', '#5c362d', '#2c1512'], 1.1)));
    stone.map!.repeat.set(8, 8);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.3, 40), stone);
    floor.rotation.x = -Math.PI / 2;
    s.add(floor);

    const tile = swatch(48, 48, 22, (c, w, h, r) => {
      speckle('#2a1310', ['#1d0c0a', '#371a15'], 1)(c, w, h, r);
      const ring = (rad: number, col: string): void => {
        c.fillStyle = col;
        c.beginPath();
        c.arc(w / 2, h / 2, rad, 0, 7);
        c.fill();
      };
      ring(21, '#120605');
      ring(19, '#8c4234');
      ring(14, '#4a1f18');
      ring(13, '#7c3a2e');
      ring(8, '#3f1a14');
      ring(7, '#94493a');
      ring(2, '#1a0806');
      c.fillStyle = '#b9624e';
      c.fillRect(15, 6, 9, 1);
    });
    tile.repeat.set(112, TALL / 0.5);
    const wallMat = surface(tile, { side: THREE.BackSide });
    const gap = 0.145;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, TALL, 56, 1, true, Math.PI + gap, Math.PI * 2 - gap * 2), wallMat);
    wall.position.y = TALL / 2;
    s.add(wall);
    const lintelTex = tile.clone();
    lintelTex.repeat.set(5, (TALL - 2.7) / 0.5);
    const lintel = new THREE.Mesh(new THREE.PlaneGeometry(2.7, TALL - 2.7), surface(lintelTex));
    lintel.position.set(0, 2.7 + (TALL - 2.7) / 2, -R * Math.cos(gap));
    s.add(lintel);
    const top = new THREE.Mesh(new THREE.CircleGeometry(R + 0.2, 32), new THREE.MeshBasicMaterial({ color: 0x060101, fog: false }));
    top.rotation.x = Math.PI / 2;
    top.position.y = TALL;
    s.add(top);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, TALL, 10), this.pillarMat);
    pillar.position.y = TALL / 2;
    this.pillarLight.position.set(0, 2.6, 0);
    s.add(pillar, this.pillarLight);
    this.boxes.push(boxCollider(0, 0, 1.4, 1.4, 0, 4));

    for (let i = 0; i < 3; i++) {
      const g = new THREE.PlaneGeometry(R - 0.6, 4.4, 1, 1);
      g.translate((R - 0.6) / 2 + 0.6, 2.2, 0);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uPower: { value: 1 }, uTime: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `varying vec2 vUv; uniform float uPower; uniform float uTime;
          void main(){ float top=smoothstep(1.0,0.55,vUv.y); float d=fract(vUv.x*9.0-uTime*0.8+vUv.y*2.0);
          gl_FragColor=vec4(vec3(1.0,0.52,0.4),uPower*top*(0.24-0.11*vUv.x)*(0.82+0.18*step(0.5,d))); }`,
      });
      const b = new THREE.Mesh(g, mat);
      this.beams.push(b);
      s.add(b);
    }

    // 6 Standing Stone Monolith Fins + VISIBLE dark safe-shadow wedges cast onto the floor behind them!
    const fin = surface(swatch(32, 64, 23, (c, w, h, r) => {
      speckle('#3b211c', ['#2a1512', '#4f2e26'], 1)(c, w, h, r);
      c.fillStyle = '#1a0a08';
      for (let y = 6; y < h; y += 9) c.fillRect(5, y, 4 + ((r() * 18) | 0), 2);
    }));
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x050101, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide });
    const outerR = R - 0.14;
    const innerHalf = FIN_HALF;
    const outerHalf = FIN_HALF * (outerR / FIN_R);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const m = slab(fin, Math.sin(a) * FIN_R, 1.35, Math.cos(a) * FIN_R, FIN_HALF * 2, 2.7, 0.42, 1.35);
      m.rotation.y = a;
      s.add(m);
      this.boxes.push(boxCollider(Math.sin(a) * FIN_R, Math.cos(a) * FIN_R, 0.78, 0.78, 0, 3));

      // Exact radial shadow trapezoid matching `shaded(angle, r)` angular cone pixel-for-pixel!
      const wedgeGeo = new THREE.BufferGeometry();
      const verts = new Float32Array([
        -innerHalf, 0.025, FIN_R,
         innerHalf, 0.025, FIN_R,
         outerHalf, 0.025, outerR,
        -outerHalf, 0.025, outerR,
      ]);
      wedgeGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      wedgeGeo.setIndex([0, 2, 1, 0, 3, 2]);
      wedgeGeo.computeVertexNormals();
      const wedge = new THREE.Mesh(wedgeGeo, shadowMat);
      wedge.rotation.y = a;
      this.shadowWedges.push(wedge);
      s.add(wedge);
    }

    // Heavy bulkhead shutter sealing the north stairwell: riveted steel + hazard bands so it
    // reads as a mechanical door (not just another patch of wall). It sinks into the floor when unlocked.
    const doorTex = swatch(64, 64, 29, (c, w, h, r) => {
      speckle('#3d4448', ['#2a3034', '#525b60'], 0.9)(c, w, h, r);
      c.fillStyle = '#b8862a';
      for (let y = 0; y < h; y += 16) {
        c.fillRect(0, y, w, 5);
        c.fillStyle = '#14110c';
        for (let x = -8; x < w; x += 16) {
          c.beginPath();
          c.moveTo(x, y + 5);
          c.lineTo(x + 8, y);
          c.lineTo(x + 16, y);
          c.lineTo(x + 8, y + 5);
          c.fill();
        }
        c.fillStyle = '#b8862a';
      }
      c.fillStyle = '#1a1d20';
      c.fillRect(w / 2 - 2, 0, 4, h);
      c.fillStyle = '#aeb9be';
      for (let y = 8; y < h; y += 28) {
        c.fillRect(4, y, 3, 3);
        c.fillRect(w - 7, y, 3, 3);
      }
    });
    const door = slab(surface(doorTex), 0, 1.35, -R + 0.05, 2.9, 2.7, 0.25, 2.5);
    s.add(door);
    // Twin warning beacons over the shutter + visible stair-pit glow beyond it.
    this.doorLampMat = new THREE.MeshBasicMaterial({ color: 0xff2a14 });
    for (const sx of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.14), this.doorLampMat);
      lamp.position.set(sx * 1.05, 2.86, -R - 0.04);
      s.add(lamp);
    }
    const pitGlow = new THREE.PointLight(0xff3a20, 4.5, 7, 1.6);
    pitGlow.position.set(0, 1.1, -R - 1.2);
    s.add(pitGlow);
    return door;
  }

  private buildComputerRoom(): THREE.Mesh {
    const s = this.act2Root;
    const wall = surface(swatch(64, 64, 24, (c, w, h, r) => {
      speckle('#6a625a', ['#59524b', '#7b736a'], 0.8)(c, w, h, r);
      c.fillStyle = '#3b3530';
      c.fillRect(0, 0, w, 2);
      c.fillRect(0, 31, w, 1);
      c.fillRect(0, 0, 2, h);
    }));
    const tiles = surface(swatch(32, 32, 25, (c, w, h, r) => {
      speckle('#7d756b', ['#6d665d', '#8d857a'], 0.6)(c, w, h, r);
      c.strokeStyle = '#37322d';
      c.strokeRect(0.5, 0.5, w, h);
    }));

    // Ramp down
    const len = Z.door - Z.room;
    const ramp = slab(tiles, 0, DEEP / 2 - 0.1, (Z.door + Z.room) / 2, 2.7, 0.2, Math.hypot(len, DEEP) + 0.1, 0.8);
    ramp.rotation.x = -Math.atan2(-DEEP, len);
    s.add(ramp);
    const rampTop = slab(wall, 0, DEEP / 2 + 2.9, (Z.door + Z.room) / 2, 2.7, 0.2, Math.hypot(len, DEEP) + 0.1, 2.5);
    rampTop.rotation.x = ramp.rotation.x;
    s.add(rampTop);
    for (const x of [-1.4, 1.4]) {
      s.add(slab(wall, x, -0.6, (Z.door + Z.room) / 2, 0.14, 7.6, len, 2.5));
      this.boxes.push(boxCollider(x, (Z.door + Z.room) / 2 - 0.2, 0.14, len + 0.4, -5, 4));
    }

    // Mainframe Room: X -8..+8, Z -20..-36
    const cz = (Z.room + Z.hall) / 2;
    const d = Z.room - Z.hall;
    s.add(slab(tiles, 0, DEEP - 0.1, cz, 16, 0.2, d, 0.8), slab(wall, 0, DEEP + 3.5, cz, 16, 0.2, d, 2.5));
    // Solid West Wall
    s.add(slab(wall, -8, DEEP + 1.7, cz, 0.2, 3.5, d, 2.5));
    this.boxes.push(boxCollider(-8, cz, 0.2, d, -5, 0));

    // EAST OBSERVATION WINDOW (Canon Red Test!): overlooks the colossal Energy Pipe & Broken Vat Cavern + "HIM"!
    s.add(slab(wall, 8, DEEP + 0.48, cz, 0.2, 0.96, d, 2.5)); // Knee wall
    s.add(slab(wall, 8, DEEP + 3.18, cz, 0.2, 0.72, d, 2.5)); // Upper header
    for (const wz of [-20.5, -24.5, -28.5, -32.5, -35.5]) {
      s.add(slab(wall, 8, DEEP + 1.85, wz, 0.26, 2.1, 0.26, 1.5)); // Mullions
    }
    const obsGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(d - 0.4, 2.0),
      new THREE.MeshBasicMaterial({ color: 0x6ba6cc, transparent: true, opacity: 0.10, depthWrite: false, side: THREE.DoubleSide })
    );
    obsGlass.rotation.y = -Math.PI / 2;
    obsGlass.position.set(7.92, DEEP + 1.9, cz);
    s.add(obsGlass);
    this.boxes.push(boxCollider(8, cz, 0.24, d, -5, 0));

    // Subterranean Energy Pipe & Broken Vat Abyss beyond East Observation Window (X = +10..+36)
    const pipeGlowBlue = new THREE.MeshBasicMaterial({ color: 0x3ec6ff });
    const pipeGlowCyan = new THREE.MeshBasicMaterial({ color: 0x72e6ff });
    this.pipeMaterials.push(pipeGlowBlue, pipeGlowCyan);
    const steelMat = surface(swatch(16, 16, 61, speckle('#2c2d30', ['#1c1d1f', '#3d3e42'], 0.8)), { metalness: 0.4 });

    for (let i = 0; i < 6; i++) {
      const pz = -18 - i * 4.2;
      const px = 14.5 + (i % 2) * 5.2;
      // Towering glowing blue-liquid conduit pipes rising out of the red fog!
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 28, 8), i % 2 === 0 ? pipeGlowBlue : pipeGlowCyan);
      pipe.position.set(px, DEEP - 1, pz);
      s.add(pipe);
      // Heavy industrial collar rings
      for (const ry of [-6, 0, 5]) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.45, 8), steelMat);
        ring.position.set(px, DEEP + ry, pz);
        s.add(ring);
      }
    }
    // Horizontal energy bus pipes bridging across the chasm
    for (const py of [DEEP + 4.4, DEEP - 3.5]) {
      const hpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 28, 8), pipeGlowBlue);
      hpipe.rotation.x = Math.PI / 2;
      hpipe.position.set(17.5, py, cz);
      s.add(hpipe);
    }
    // 5 shattered colossal containment vats far below in the cavern!
    for (let i = 0; i < 5; i++) {
      const vat = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 7.5, 10, 1, true), steelMat);
      vat.position.set(18.5 + (i % 2) * 4.5, DEEP - 10.5, -20 - i * 4.2);
      vat.rotation.z = (i % 2 ? 1 : -1) * 0.14;
      s.add(vat);
    }
    const abyssGlow = new THREE.PointLight(0x2ea4e8, 22, 34, 1.2);
    abyssGlow.position.set(15.5, DEEP + 1.5, cz);
    s.add(abyssGlow);

    // North & South computer room walls
    for (const [z, g] of [[Z.room, 1.35], [Z.hall, 1.3]] as const) {
      for (const sx of [-1, 1]) {
        const w = 8 - g;
        s.add(slab(wall, sx * (g + w / 2), DEEP + 1.7, z, w, 3.5, 0.2, 2.5));
        this.boxes.push(boxCollider(sx * (g + w / 2), z, w, 0.2, -5, 0));
      }
      s.add(slab(wall, 0, DEEP + 3.1, z, g * 2, 0.8, 0.2, 2.5));
    }

    // Pre-add Mainframe & Desk colliders synchronously so there's zero async race!
    this.boxes.push(
      boxCollider(-7.4, -28, 1, 15, -5, 0),
      boxCollider(0, -29, 1.7, 0.9, -5, -2.8)
    );

    // Visible recovered document papers on the observation ledge & side desk
    const paperMat = new THREE.MeshBasicMaterial({ color: 0xe6d6b0 });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.40), paperMat);
    p1.rotation.x = -Math.PI / 2;
    p1.position.set(7.45, DEEP + 0.98, -26.5);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.40), paperMat);
    p2.rotation.x = -Math.PI / 2;
    p2.position.set(7.45, DEEP + 0.98, -31.2);
    s.add(p1, p2);

    const l = new THREE.PointLight(0xbfe0c8, 11, 15, 1.4);
    l.position.set(0, DEEP + 2.7, cz);
    const l2 = new THREE.PointLight(0xff5a3a, 5.5, 12, 1.5);
    l2.position.set(-5.5, DEEP + 1.6, cz - 4);
    s.add(l, l2);

    for (let i = 0; i < 4; i++) {
      const c = document.createElement('canvas');
      c.width = 96;
      c.height = 72;
      const tex = new THREE.CanvasTexture(c);
      tex.magFilter = tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      this.screens.push({ ctx: c.getContext('2d')!, tex });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.42), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set(-3.75 + i * 2.5, DEEP + 2.15, Z.hall + 0.24);
      if (i === 1 || i === 2) m.position.x += i === 1 ? -0.35 : 0.35;
      s.add(m);
    }
    this.paintScreens();

    const door = slab(wall, 0, DEEP + 1.35, Z.hall, 2.6, 2.7, 0.14, 2.5);
    s.add(door);
    return door;
  }

  private paintScreens(): void {
    const words = ['CLEAN', 'UNCLEAN', 'CLEAN', 'CLEAN', 'LOST', 'UNCLEAN', 'CLEAN', 'LOST'];
    this.screens.forEach(({ ctx, tex }, i) => {
      const w = this.severed ? 'LOST' : words[(this.word + i * 3) % words.length];
      ctx.fillStyle = '#050a06';
      ctx.fillRect(0, 0, 96, 72);
      ctx.fillStyle = w === 'CLEAN' ? '#8cf0a0' : w === 'LOST' ? '#e8d9a0' : '#ff5a3c';
      ctx.font = 'bold 17px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(w, 48, 41);
      ctx.font = '8px monospace';
      ctx.fillText(`${String(37 - ((this.word * 7 + i * 11) % 37)).padStart(2, '0')}/37`, 48, 60);
      for (let y = 0; y < 72; y += 3) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, y, 96, 1);
      }
      tex.needsUpdate = true;
    });
  }

  private buildTankHall(): THREE.Mesh {
    const s = this.act3Root;
    const concrete = surface(swatch(64, 64, 26, (c, w, h, r) => {
      speckle('#3d4042', ['#303335', '#4b4e50'], 1)(c, w, h, r);
      c.fillStyle = 'rgba(10,14,16,0.5)';
      for (let i = 0; i < 5; i++) c.fillRect((r() * w) | 0, 0, 2, h);
    }));
    const cz = (Z.hall + Z.mirrorRoom) / 2;
    const d = Z.hall - Z.mirrorRoom;
    s.add(slab(concrete, 0, DEEP - 0.1, cz, 12, 0.2, d, 2), slab(concrete, 0, DEEP + 7.1, cz, 12, 0.2, d, 2));
    for (const x of [-6, 6]) {
      s.add(slab(concrete, x, DEEP + 3.5, cz, 0.2, 7.2, d, 2));
      this.boxes.push(boxCollider(x, cz, 0.2, d, -5, 4));
    }
    for (const z of [Z.hall - 0.12, Z.mirrorRoom]) {
      for (const sx of [-1, 1]) {
        s.add(slab(concrete, sx * 3.65, DEEP + 3.5, z, 4.7, 7.2, 0.14, 2));
        this.boxes.push(boxCollider(sx * 3.65, z, 4.7, 0.2, -5, 4));
      }
      s.add(slab(concrete, 0, DEEP + 4.95, z, 2.6, 4.4, 0.14, 2));
    }

    // Pre-add all 10 tank colliders synchronously & mirror them in `this.tankColliders` so Harvester respects them!
    for (let i = 0; i < 5; i++) {
      for (const sx of [-1, 1]) {
        const tc = boxCollider(sx * 4.1, Z.hall - 4 - i * 5.4, 2.0, 2.0, -5, 2);
        this.boxes.push(tc);
        this.tankColliders.push(tc);
      }
    }

    // 2 Accessible Purification Steam Valve Consoles flanking the open central walkway (no dead-end wall pinch!)
    const pillarMat = surface(swatch(16, 16, 63, speckle('#3a2c28', ['#261b18', '#4c3a34'], 0.9)), { metalness: 0.35 });
    const valveGeo = new THREE.TorusGeometry(0.32, 0.052, 6, 12);
    const valveMatA = new THREE.MeshStandardMaterial({ color: 0xc83824, emissive: 0x5c1408, roughness: 0.45 });
    const valveMatB = new THREE.MeshStandardMaterial({ color: 0xc83824, emissive: 0x5c1408, roughness: 0.45 });
    const steamMat = new THREE.MeshBasicMaterial({ color: 0xe6f2f6, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
    const steamGeo = new THREE.ConeGeometry(1.15, 5.2, 10, 1, true);

    // West Valve Console at (-2.55, -45.2) facing +X into the aisle
    s.add(slab(pillarMat, -2.75, DEEP + 0.72, -45.2, 0.36, 1.44, 0.42, 1));
    const va = new THREE.Mesh(valveGeo, valveMatA);
    va.position.set(-2.52, DEEP + 1.24, -45.2);
    va.rotation.y = Math.PI / 2;
    va.scale.setScalar(1.35);
    const sa = new THREE.Mesh(steamGeo, steamMat.clone());
    sa.rotation.z = -Math.PI / 2;
    sa.position.set(0.2, DEEP + 1.25, -45.2);
    sa.visible = false;
    this.valveAMesh = va;
    this.steamA = sa;

    // East Valve Console at (+2.55, -56.4) facing -X into the aisle
    s.add(slab(pillarMat, 2.75, DEEP + 0.72, -56.4, 0.36, 1.44, 0.42, 1));
    const vb = new THREE.Mesh(valveGeo, valveMatB);
    vb.position.set(2.52, DEEP + 1.24, -56.4);
    vb.rotation.y = -Math.PI / 2;
    vb.scale.setScalar(1.35);
    const sb = new THREE.Mesh(steamGeo, steamMat.clone());
    sb.rotation.z = Math.PI / 2;
    sb.position.set(-0.2, DEEP + 1.25, -56.4);
    sb.visible = false;
    this.valveBMesh = vb;
    this.steamB = sb;

    s.add(va, vb, sa, sb);
    this.boxes.push(
      boxCollider(-2.75, -45.2, 0.42, 0.48, -5, -2.4),
      boxCollider(2.75, -56.4, 0.42, 0.48, -5, -2.4)
    );
    this.tankColliders.push(
      boxCollider(-2.75, -45.2, 0.42, 0.48, -5, -2.4),
      boxCollider(2.75, -56.4, 0.42, 0.48, -5, -2.4)
    );

    // Broken Tube #10 glass shards + glowing olive-teal Tears fluid spill (revealed when Tube 10 ruptures!)
    const t10x = 4.1;
    const t10z = Z.hall - 4 - 4 * 5.4;
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 12),
      new THREE.MeshBasicMaterial({ color: 0x3b6e44, transparent: true, opacity: 0.72, depthWrite: false })
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(t10x - 0.65, DEEP + 0.025, t10z + 0.4);
    this.tube10Shards.add(puddle);
    const shardMat = new THREE.MeshStandardMaterial({ color: 0x9ed4e2, roughness: 0.15, metalness: 0.6, side: THREE.DoubleSide });
    for (let i = 0; i < 16; i++) {
      const sh = new THREE.Mesh(new THREE.CircleGeometry(0.11 + (i % 4) * 0.05, 3), shardMat);
      const ang = (i / 16) * Math.PI * 2;
      const rad = 1.05 + (i % 3) * 0.65;
      sh.position.set(t10x + Math.cos(ang) * rad - 0.45, DEEP + 0.035, t10z + Math.sin(ang) * rad);
      sh.rotation.set(-Math.PI / 2 + (i % 2 ? 0.12 : 0), i * 0.8, 0);
      this.tube10Shards.add(sh);
    }
    this.tube10Shards.visible = false;
    s.add(this.tube10Shards);

    // Heavy steel blast door sealing the Mirror Chamber during the Harvester breach!
    const blastMat = surface(swatch(32, 32, 62, (c, w, h, r) => {
      speckle('#46221e', ['#301512', '#5b2e28'], 0.9)(c, w, h, r);
      c.fillStyle = '#c89b2a';
      c.fillRect(0, h - 6, w, 4);
    }));
    const blastDoor = slab(blastMat, 0, DEEP + 1.35, Z.mirrorRoom + 0.15, 2.7, 2.75, 0.2, 1.5);
    s.add(blastDoor);
    return blastDoor;
  }

  private buildMirrorRoom(): { pane: THREE.Mesh; plinthLight: THREE.PointLight } {
    const s = this.act4Root;
    const wall = surface(swatch(64, 64, 27, (c, w, h, r) => {
      speckle('#57504c', ['#47413d', '#66605b'], 0.9)(c, w, h, r);
      c.fillStyle = '#2d2825';
      c.fillRect(0, 63, w, 1);
      c.fillRect(0, 31, w, 1);
    }));
    const floor = surface(swatch(32, 32, 28, (c, w, h, r) => {
      speckle('#4c4743', ['#3c3835', '#5c5651'], 0.7)(c, w, h, r);
      c.strokeStyle = '#262220';
      c.strokeRect(0.5, 0.5, w, h);
    }));
    const depth = Z.mirrorRoom - Z.mirror;
    for (const side of [1, -1]) {
      const cz = Z.mirror + (side * depth) / 2;
      s.add(slab(floor, 0, DEEP - 0.1, cz, 9, 0.2, depth, 0.8), slab(wall, 0, DEEP + 3.3, cz, 9, 0.2, depth, 2));
      for (const x of [-4.5, 4.5]) s.add(slab(wall, x, DEEP + 1.6, cz, 0.2, 3.3, depth, 2));
      const l = new THREE.PointLight(side > 0 ? 0xffd9b0 : 0xffc890, 8, 13, 1.4);
      l.position.set(0, DEEP + 2.8, cz);
      s.add(l);
    }
    const far = 2 * Z.mirror - Z.mirrorRoom;
    for (const sx of [-1, 1]) s.add(slab(wall, sx * 2.9, DEEP + 1.6, far, 3.2, 3.3, 0.2, 2));
    s.add(slab(wall, 0, DEEP + 2.95, far, 2.6, 0.7, 0.2, 2));
    for (const x of [-4.5, 4.5]) this.boxes.push(boxCollider(x, Z.mirror + depth / 2, 0.2, depth, -5, 0));
    this.boxes.push(boxCollider(0, Z.mirror, 9, 0.5, -5, 0));
    this.boxes.push(boxCollider(-3.1, Z.mirror + 1.3, 0.7, 0.7, -5, 0));
    for (const sx of [-1, 1]) s.add(slab(wall, sx * 3.35, DEEP + 1.6, Z.mirror, 2.3, 3.3, 0.22, 2));
    s.add(slab(wall, 0, DEEP + 2.98, Z.mirror, 4.4, 0.6, 0.22, 2));
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.7),
      new THREE.MeshBasicMaterial({ color: 0x9fb4b8, transparent: true, opacity: 0.025, depthWrite: false })
    );
    pane.position.set(0, DEEP + 1.35, Z.mirror);
    s.add(pane);

    // Visibly staged Polaroid spread + warm amber overhead lamp on the side plinth (matches actual evidence count!)
    const photoCardMat = new THREE.MeshBasicMaterial({ color: 0xf0ead8 });
    const photoDarkMat = new THREE.MeshBasicMaterial({ color: 0x161c20 });
    for (let i = 0; i < 3; i++) {
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.006, 0.21), photoCardMat);
      card.position.set(-3.1 + (i - 1) * 0.14, DEEP + 1.03 + i * 0.005, Z.mirror + 1.3 + (i % 2) * 0.06);
      card.rotation.y = (i - 1) * 0.32;
      const inner = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), photoDarkMat);
      inner.rotation.x = -Math.PI / 2;
      inner.position.set(0, 0.004, -0.015);
      card.add(inner);
      card.visible = false;
      this.plinthCards.push(card);
      s.add(card);
    }
    const plinthLight = new THREE.PointLight(0xffd280, 0, 5.5, 1.6);
    plinthLight.position.set(-3.1, DEEP + 2.1, Z.mirror + 1.3);
    s.add(plinthLight);

    return { pane, plinthLight };
  }

  private placeCrowds(): void {
    for (let i = 0; i < 37; i++) {
      const a = (i / 37) * Math.PI * 2;
      this.crowd.add(Math.sin(a) * 7.8, 0, Math.cos(a) * 7.8, a + Math.PI, 0.96 + ((i * 13) % 7) * 0.012, (((i * 7) % 5) - 2) * 0.04);
      const row = Math.floor(i / 10);
      const col = i % 10;
      const x = -4.05 + col * 0.9 + (row % 2) * 0.15;
      const z = Z.mirrorRoom - 0.55 - row * 0.62;
      this.family.add(x, DEEP, z, Math.PI, 0.97, (((i * 5) % 5) - 2) * 0.05);
      this.mirrorFamily.add(x, DEEP, 2 * Z.mirror - z, 0, 0.97, (((i * 5) % 5) - 2) * 0.05);
    }
    for (const c of [this.crowd, this.family, this.mirrorFamily, this.tanked]) {
      c.turnRate = 0.03;
    }
    this.act1Root.add(this.crowd.group);
    this.act3Root.add(this.tanked.group);
    this.act4Root.add(this.family.group, this.mirrorFamily.group);
    this.crowd.build();
    this.family.build();
    this.mirrorFamily.build();
    this.crowd.group.visible = false;
    this.family.group.visible = false;
    this.mirrorFamily.group.visible = false;
  }

  private async furnish(): Promise<void> {
    const src = await loadProps();
    const act1Props = new THREE.Group();
    const act2Props = new THREE.Group();
    const act3Props = new THREE.Group();
    const act4Props = new THREE.Group();

    const discs: Placement[] = [];
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 56; i++) {
        const a = (i / 56) * Math.PI * 2 + (row % 2) * 0.056;
        if (Math.abs(wrap(a)) < 0.16 || Math.abs(wrap(a - Math.PI)) < 0.24) continue;
        if (this.memories.some((m) => Math.abs(wrap(a - m.angle)) < 0.07 && row === 1)) continue;
        discs.push({ x: Math.sin(a) * (R - 0.05), y: 0.62 + row * 0.86, z: Math.cos(a) * (R - 0.05), yaw: a + Math.PI, scale: 4.6 });
      }
    }
    act1Props.add(propField(src, 'P_Disc', discs));
    for (const m of this.memories) {
      const d = propClone(src, 'P_Disc');
      d.traverse((o) => {
        const me = o as THREE.Mesh;
        if (me.isMesh) {
          me.material = new THREE.MeshStandardMaterial({
            color: 0x0a0706,
            emissive: 0xff5a1c,
            emissiveIntensity: 0.35,
            roughness: 0.5,
          });
        }
      });
      d.scale.setScalar(5);
      d.position.set(Math.sin(m.angle) * (R - 0.16), 1.48, Math.cos(m.angle) * (R - 0.16));
      d.rotation.y = m.angle + Math.PI;
      m.mesh = d;
      this.act1Root.add(d);
    }
    ps1ifyStatic(act1Props);
    this.act1Root.add(act1Props);

    // Mainframes down West wall (East wall is open to the Abyssal Observation Window!)
    const frames: Placement[] = [];
    for (let i = 0; i < 13; i++) {
      const z = Z.room - 1.6 - i * 1.02;
      frames.push({ x: -7.5, y: DEEP, z, yaw: Math.PI / 2 });
    }
    act2Props.add(propField(src, 'P_Mainframe', frames));
    frames.forEach((f, i) => {
      for (const k of [-0.21, 0.21]) {
        const r = propClone(src, 'P_Reel');
        r.position.set(f.x + 0.37, DEEP + 1.48 + (i % 3) * 0.06, f.z + k);
        const holder = new THREE.Group();
        holder.position.copy(r.position);
        holder.rotation.y = f.yaw ?? 0;
        r.position.set(0, 0, 0);
        holder.add(r);
        this.reels.push(r);
        this.act2Root.add(holder);
      }
    });

    const desk = propClone(src, 'P_Desk');
    desk.position.set(0, DEEP, -29);
    const term = propClone(src, 'P_Terminal');
    term.position.set(0.05, DEEP + 0.75, -29.1);
    const chair = propClone(src, 'P_Chair');
    chair.position.set(-0.9, DEEP, -27.8);
    chair.rotation.y = 0.9;
    act2Props.add(desk, term, chair);
    ps1ifyStatic(act2Props);
    this.act2Root.add(act2Props);

    // 10 Specimen Tanks in Act 3 Tank Hall:
    // Tanks 01-09 are intact `P_Tank` instances (Tube 09 at i=4, sx=-1 holds `twinInTank` in harness/lantern/camera!).
    // Tank 10 (i=4, sx=+1, index 9) uses a dedicated breakable glass cylinder + steel collars so it VISIBLY SHATTERS on breach!
    const tanks: Placement[] = [];
    const collarMat = surface(swatch(16, 16, 64, speckle('#2c2d30', ['#1d1e20', '#3d3e42'], 0.8)), { metalness: 0.45 });
    for (let i = 0; i < 5; i++) {
      for (const sx of [-1, 1]) {
        const n = i * 2 + (sx < 0 ? 0 : 1);
        const x = sx * 4.1;
        const z = Z.hall - 4 - i * 5.4;
        const isTube10 = i === 4 && sx === 1;
        if (!isTube10) {
          tanks.push({ x, y: DEEP, z, yaw: n, scale: 1.15 });
        } else {
          // Dedicated steel base & cap + breakable glass shell for Tube #10
          const baseCap = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 0.55, 12), collarMat);
          baseCap.position.set(x, DEEP + 0.27, z);
          const topCap = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.18, 0.5, 12), collarMat);
          topCap.position.set(x, DEEP + 4.7, z);
          const glass = new THREE.Mesh(
            new THREE.CylinderGeometry(1.06, 1.06, 4.1, 12, 1, true),
            new THREE.MeshStandardMaterial({
              color: 0x7cb8c8,
              transparent: true,
              opacity: 0.34,
              roughness: 0.15,
              metalness: 0.35,
              side: THREE.DoubleSide,
            })
          );
          glass.position.set(x, DEEP + 2.5, z);
          this.tube10Glass = glass;
          this.act3Root.add(baseCap, topCap, glass);
        }

        const mat = new THREE.MeshBasicMaterial({
          color: isTube10 ? 0x5c9640 : 0x2f7fb0,
          transparent: true,
          opacity: isTube10 ? 0.46 : 0.34,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 4.0, 12), mat);
        fluid.position.set(x, DEEP + 2.5, z);
        this.tankGlow.push(mat);
        this.act3Root.add(fluid);
        if (i === 4 && sx === -1) this.twinInTank.group.position.set(x, DEEP + 1.25, z);
        else if (!isTube10) this.tanked.add(x, DEEP + 1.05 + (n % 3) * 0.12, z, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 0.95, 0.12);
      }
      const l = new THREE.PointLight(0x58b4ea, 11, 11, 1.4);
      l.position.set(0, DEEP + 3, Z.hall - 4 - i * 5.4);
      this.tankLights.push(l);
      this.act3Root.add(l);
    }
    this.twinInTank.group.rotation.y = Math.PI / 2;
    this.twinInTank.play('Idle', 0.12);
    act3Props.add(propField(src, 'P_Tank', tanks));
    this.tanked.build(false);
    ps1ifyStatic(act3Props);
    this.act3Root.add(act3Props);

    const frame = propClone(src, 'P_Mirror');
    frame.position.set(0, DEEP, Z.mirror);
    frame.scale.set(2.45, 1.1, 1);
    const back = frame.clone(true);
    back.rotation.y = Math.PI;
    const plinth = propClone(src, 'P_Plinth');
    plinth.position.set(-3.1, DEEP, Z.mirror + 1.3);
    const plinth2 = plinth.clone(true);
    plinth2.position.z = Z.mirror - 1.3;
    act4Props.add(frame, back, plinth, plinth2);
    ps1ifyStatic(act4Props);
    this.act4Root.add(act4Props);

    // Batch static geometry per Act root AFTER async props attach!
    batchStatic(this.act1Root, this);
    batchStatic(this.act2Root, this);
    batchStatic(this.act3Root, this);
    batchStatic(this.act4Root, this);
    this.ready = true;
  }

  private setupInteractables(): void {
    for (const m of this.memories) {
      this.interactables.push({
        id: `r_${m.id}`,
        label: 'E · LIFT THE SCORCHED DISC',
        position: new THREE.Vector3(Math.sin(m.angle) * (R - 0.3), 1.48, Math.cos(m.angle) * (R - 0.3)),
        size: [0.36, 0.36, 0.36],
        radius: 1.85,
        enabled: () => !m.done && this.recall <= 0 && this.pendingTouches.length === 0 && !this.chosen,
        onInteract: () => this.host.act(m.id),
      });
    }
    const glass = (): boolean => this.offered && !this.chosen;
    this.interactables.push(
      {
        id: 'r_term',
        label: 'E · READ SITUATION X-549',
        position: new THREE.Vector3(0.05, DEEP + 1, -29.1),
        size: [0.55, 0.5, 0.5],
        radius: 1.85,
        enabled: () => !this.logRead,
        onInteract: () => this.readLog(),
      },
      {
        id: 'r_agent_doc',
        label: 'E · AGENT ·-··-· FINAL REPORT',
        position: new THREE.Vector3(7.45, DEEP + 1.05, -26.5),
        size: [0.45, 0.2, 0.45],
        radius: 1.85,
        enabled: () => !this.agentDocRead,
        onInteract: () => {
          this.agentDocRead = true;
          const doc = DOCUMENTS['red_agent_report'];
          if (doc) this.host.openModal(() => this.host.ui.showDocument(doc));
        },
      },
      {
        id: 'r_edict_doc',
        label: 'E · HIGH FATHER HARVEST EDICT',
        position: new THREE.Vector3(7.45, DEEP + 1.05, -31.2),
        size: [0.45, 0.2, 0.45],
        radius: 1.85,
        enabled: () => !this.edictDocRead,
        onInteract: () => {
          this.edictDocRead = true;
          const doc = DOCUMENTS['red_harvest_edict'];
          if (doc) this.host.openModal(() => this.host.ui.showDocument(doc));
        },
      },
      {
        id: 'r_valve_a',
        label: 'E · TURN RED STEAM VALVE — WEST (1 OF 2)',
        position: new THREE.Vector3(-2.35, DEEP + 1.25, -45.2),
        size: [0.55, 0.55, 0.55],
        radius: 1.95,
        enabled: () => this.breachTriggered && !this.valveA,
        onInteract: () => this.host.act('valve_a'),
      },
      {
        id: 'r_valve_b',
        label: 'E · TURN RED STEAM VALVE — EAST (2 OF 2)',
        position: new THREE.Vector3(2.35, DEEP + 1.25, -56.4),
        size: [0.55, 0.55, 0.55],
        radius: 1.95,
        enabled: () => this.breachTriggered && !this.valveB,
        onInteract: () => this.host.act('valve_b'),
      },
      {
        id: 'r_home',
        label: 'E · TAKE ITS HAND',
        position: new THREE.Vector3(0.3, DEEP + 1.45, Z.mirror),
        size: [1.6, 2.2, 0.5],
        radius: 2.2,
        enabled: () => {
          const ok = glass();
          if (ok) this.setVoteLabel('r_home', 'E · TAKE ITS HAND');
          return ok;
        },
        onInteract: () => this.vote('home'),
      },
      {
        id: 'r_photo',
        label: 'E · HOLD UP THE PHOTOGRAPHS',
        position: new THREE.Vector3(-3.1, DEEP + 1.2, Z.mirror + 1.3),
        size: [0.9, 0.9, 0.9],
        radius: 2.1,
        enabled: () => {
          const ok = glass() && this.host.evidence >= PHOTO_EVIDENCE_NEEDED;
          if (ok) this.setVoteLabel('r_photo', 'E · HOLD UP THE PHOTOGRAPHS');
          return ok;
        },
        onInteract: () => this.vote('photographs'),
      },
      {
        id: 'r_photo_no',
        label: `PHOTOGRAPHS (${this.host.evidence}/${PHOTO_EVIDENCE_NEEDED} NEEDED)`,
        position: new THREE.Vector3(-3.1, DEEP + 1.2, Z.mirror + 1.3),
        size: [0.9, 0.9, 0.9],
        radius: 2.0,
        enabled: () => {
          if (!glass() || this.host.evidence >= PHOTO_EVIDENCE_NEEDED) return false;
          const item = this.interactables.find((x) => x.id === 'r_photo_no');
          if (item) item.label = `NEED ${PHOTO_EVIDENCE_NEEDED} ANOMALOUS PHOTOS (${this.host.evidence}/${PHOTO_EVIDENCE_NEEDED})`;
          return true;
        },
        onInteract: () => undefined,
      },
      {
        id: 'r_stay',
        label: 'E · STAY WITH THEM',
        position: new THREE.Vector3(0, DEEP + 1.5, Z.mirrorRoom - 1.6),
        size: [1.5, 2.0, 0.8],
        radius: 2.1,
        enabled: () => {
          const ok = glass();
          if (ok) this.setVoteLabel('r_stay', 'E · STAY WITH THEM');
          return ok;
        },
        onInteract: () => this.vote('stay'),
      }
    );
  }

  private setVoteLabel(id: string, base: string): void {
    const item = this.interactables.find((x) => x.id === id);
    if (!item) return;
    const my = this.host.myId ? this.votes.get(this.host.myId) : undefined;
    const target: Choice | null = id === 'r_home' ? 'home' : id === 'r_photo' ? 'photographs' : 'stay';
    if (!this.mpVote()) {
      item.label = base;
    } else if (my === target) {
      item.label = `VOTED ✓ ${this.votes.size}/${this.voteTotal()}`;
    } else {
      item.label = `${base.replace('E · ', 'E · VOTE · ')}`;
    }
  }

  private mpVote(): boolean {
    // Any online lobby uses the shared vote, even if only one player is still alive.
    return Boolean(this.host.online);
  }

  private voteTotal(): number {
    return Math.max(1, this.host.playerCount ?? 1);
  }

  // --------------------------------------------------------------------------------------------- level contract

  private syncActVisibility(pz: number): void {
    // Generous overlap windows across thresholds so transitions never pop while capping simultaneous PointLights <= 4!
    this.act1Root.visible = pz > Z.room - 2;
    this.act2Root.visible = pz < Z.door + 3 && pz > Z.hall - 5;
    this.act3Root.visible = pz < Z.room - 2 && pz > Z.mirrorRoom - 5;
    this.act4Root.visible = pz < Z.hall - 12;
  }

  public override colliders(): BoxCollider[] {
    const list = this._colliders;
    list.length = 0;
    for (let i = 0; i < this.boxes.length; i++) list.push(this.boxes[i]);
    if (this.doorOpen < 0.8) list.push(boxCollider(0, -R + 0.1, 3, 0.4, -1, 3));
    if (!this.severed) list.push(boxCollider(0, Z.hall, 2.7, 0.3, -5, 0));
    if (this.mirrorBlastOpen < 0.8) list.push(boxCollider(0, Z.mirrorRoom + 0.15, 2.75, 0.35, -5, 0));
    return list;
  }

  public override floorAt(_x: number, z: number): number {
    if (z > Z.door) return 0;
    if (z < Z.room) return DEEP;
    return (DEEP * (Z.door - z)) / (Z.door - Z.room);
  }

  /** Fixed out-of-bounds wall-escape bug in Disc Room! */
  public override constrain(_prev: THREE.Vector3, pos: THREE.Vector3): void {
    // Only allow exiting the circular Disc Room through the actual North doorway once open!
    if (pos.z < Z.door - 0.15) return;
    if (this.doorOpen > 0.8 && pos.z < -R + 1.4 && Math.abs(pos.x) < 1.15) return;
    const r = Math.hypot(pos.x, pos.z);
    const max = R - 0.52;
    if (r > max) {
      pos.x *= max / r;
      pos.z *= max / r;
    }
  }

  public override stand(x: number, z: number): number | null {
    if (z > Z.door + 0.6) {
      const r = Math.hypot(x, z);
      if (r > R - 0.6) {
        // Once the bulkhead is open, the north doorway is valid ground instead of a null gap.
        if (this.doorOpen > 0.8 && z < -R + 1.4 && Math.abs(x) < 1.15) return 0;
        return null;
      }
      return r > 1.3 ? 0 : null;
    }
    const half = z > Z.room ? 1 : z > Z.hall ? 6.4 : z > Z.mirrorRoom ? 2.6 : 4;
    return Math.abs(x) < half && z > Z.mirror + 0.6 ? this.floorAt(x, z) : null;
  }

  private facing(cam: THREE.PerspectiveCamera, at: THREE.Vector3): number {
    cam.getWorldPosition(this._vA);
    cam.getWorldDirection(this._vB);
    return this._vA.subVectors(at, this._vA).normalize().dot(this._vB);
  }

  public override photo(cam: THREE.PerspectiveCamera): string | null {
    const pz = this.host.player.pos.z;
    if (pz > Z.door) {
      if (this.facing(cam, new THREE.Vector3(0, 2.4, 0)) > 0.78) return 'photo_pillar';
      return null;
    }
    if (pz > Z.hall) {
      if (this.facing(cam, new THREE.Vector3(this.him.group.position.x, DEEP + 1.5, -28)) > 0.74) return 'photo_him';
      return null;
    }
    if (pz > Z.mirrorRoom) {
      if (this.harvester.active && this.facing(cam, this.harvester.group.position) > 0.82) return 'photo_harvester';
      if (this.facing(cam, new THREE.Vector3(4.1, DEEP + 2.2, Z.hall - 4 - 4 * 5.4)) > 0.84) return 'photo_harvester';
      return null;
    }
    return 'photo_mirror';
  }

  /** Shoot the relentless green-brown-bleeding Harvester in Act 3 (with tank LOS & collider-safe knockback)! */
  public override fire(cam: THREE.PerspectiveCamera): boolean {
    if (!this.harvester.active) return false;
    cam.getWorldPosition(this._vA);
    cam.getWorldDirection(this._vB);
    if (
      this.harvester.tryShoot(this._vA, this._vB, this.tankColliders, (hp) => {
        hp.x = THREE.MathUtils.clamp(hp.x, -5.2, 5.2);
        hp.z = THREE.MathUtils.clamp(hp.z, Z.mirrorRoom + 1.2, Z.hall - 1.2);
      })
    ) {
      this.host.horror.harvesterRoar(this.harvester.group.position, true);
      this.host.flash(0.35);
      this.host.shake(0.032);
      this.host.glitch(0.3);
      return true;
    }
    return false;
  }

  public override enter(): void {
    this.host.voice.line('red_intro');
  }

  public override retry(): void {
    this.clearTimers();
    this.hits = 0;
    this.over = false;
    this.ichor = 0;
    this.proximity = 0;
    this.votes.clear();
    this.voteTimer = -1;
    this.pendingTouches.length = 0;
    this.klaxonLight.intensity = 0;
    this.crowd.group.visible = false;
    this.crowdTimer = 0;
    if (this.breachTriggered && !this.mirrorSealedBehind) {
      // Retry Act 3 Tank Hall cleanly at the Tank Hall doorway with fresh 6-round revolver!
      this.host.player.pos.set(0, DEEP, Z.hall - 2.2);
      this.host.player.yaw = 0;
      this.harvester.spawn(new THREE.Vector3(4.1, DEEP, Z.hall - 25.6));
      this.host.rig.setStrangeGun(true, 6);
      this.host.rig.setPistolDrawn(true);
    } else {
      this.host.player.pos.copy(this.spawnPos);
      this.host.player.yaw = 0;
    }
  }

  private cue(key: string, line: string, interrupt = false): void {
    if (this.cues.has(key)) return;
    this.cues.add(key);
    this.host.voice.line(line, interrupt);
  }

  public override apply(action: string): void {
    const h = this.host;
    if (action.startsWith('red_vote:')) {
      this.receiveVote(action);
      return;
    }
    if (action.startsWith('red_choice:')) {
      const c = action.slice('red_choice:'.length) as Choice;
      if (c === 'home' || c === 'stay' || c === 'photographs') this.beginChoice(c);
      return;
    }
    const i = this.memories.findIndex((m) => m.id === action);
    if (i >= 0) {
      if (this.memories[i].done || this.chosen) return;
      // Serialize concurrent disc touches from different players instead of dropping them (MP-safe).
      if (this.recall > 0 || this.pendingTouches.length > 0) {
        if (!this.memories[i].done && !this.pendingTouches.includes(action)) this.pendingTouches.push(action);
        return;
      }
      this.startRecall(i);
    } else if (action === 'log_read' && !this.logRead) {
      this.logRead = true;
      this.logReadTimer = 0;
      this.himGlassCracked = false;
      h.voice.line('red_terminal', true);
      h.horror.glassStress(new THREE.Vector3(8, DEEP + 1.8, -28), 0.9);
      h.shake(0.025);
      this.schedule(1100, () => h.voice.line('red_contact'));
    } else if (action === 'valve_a' && !this.valveA) {
      this.valveA = true;
      const vPos = new THREE.Vector3(-2.52, DEEP + 1.24, -45.2);
      h.horror.valveCrank(vPos);
      h.horror.steamBlast(vPos, 1.0);
      this.steamATimer = 2.6;
      if (this.steamA) this.steamA.visible = true;
      if (this.harvester.active && this.harvester.group.position.distanceTo(vPos) < 9.5) {
        this.harvester.steamStagger(4.5);
        h.horror.harvesterRoar(this.harvester.group.position, true);
      }
      h.shake(0.028);
      if (this.valveAMesh) (this.valveAMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x1f8a36);
      if (this.valveA && this.valveB) this.onBothValvesOpen();
    } else if (action === 'valve_b' && !this.valveB) {
      this.valveB = true;
      const vPos = new THREE.Vector3(2.52, DEEP + 1.24, -56.4);
      h.horror.valveCrank(vPos);
      h.horror.steamBlast(vPos, 1.0);
      this.steamBTimer = 2.6;
      if (this.steamB) this.steamB.visible = true;
      if (this.harvester.active && this.harvester.group.position.distanceTo(vPos) < 9.5) {
        this.harvester.steamStagger(4.5);
        h.horror.harvesterRoar(this.harvester.group.position, true);
      }
      h.shake(0.028);
      if (this.valveBMesh) (this.valveBMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x1f8a36);
      if (this.valveA && this.valveB) this.onBothValvesOpen();
    }
  }

  private startRecall(i: number): void {
    const h = this.host;
    const m = this.memories[i];
    m.done = true;
    this.touched++;
    this.hits = 0;
    this.recall = 0.001;
    this.recallIndex = i;
    h.horror.holdBreath(9);
    h.audio.playSubDrop(1, 2);
    h.blackout(0.5);
    h.voice.line(m.line, true);
    this.schedule(1400, () => h.horror.occludedKnock(new THREE.Vector3(0, 1.4, -R), 5, false));
    this.schedule(4600, () => h.horror.occludedKnock(new THREE.Vector3(0, 1.4, -R), 7, true));
  }

  private flushPendingTouches(): void {
    while (this.pendingTouches.length > 0 && this.recall <= 0) {
      const next = this.pendingTouches.shift()!;
      const idx = this.memories.findIndex((m) => m.id === next);
      if (idx >= 0 && !this.memories[idx].done) {
        this.startRecall(idx);
        return;
      }
    }
  }

  private receiveVote(action: string): void {
    if (this.chosen) return;
    const parts = action.split(':');
    const c = parts[1] as Choice;
    const voter = parts.slice(2).join(':') || 'unknown';
    if (c !== 'home' && c !== 'stay' && c !== 'photographs') return;
    this.votes.set(voter, c);
    if (this.voteTimer < 0) this.voteTimer = 14;
    if (this.votes.size >= this.voteTotal()) {
      this.voteTimer = -1;
      this.tallyVotes();
    }
  }

  private tallyVotes(): void {
    if (this.chosen || this.votes.size === 0) return;
    const counts: Record<Choice, number> = { home: 0, stay: 0, photographs: 0 };
    for (const v of this.votes.values()) counts[v]++;
    const order: Choice[] = ['home', 'stay', 'photographs'];
    let best: Choice = order[0];
    for (const c of order) if (counts[c] > counts[best]) best = c;
    const first = this.votes.values().next().value as Choice;
    const tied = order.filter((c) => counts[c] === counts[best]);
    if (tied.length > 1 && tied.includes(first)) best = first;
    // Host (or solo) decides; clients wait for the broadcast `red_choice` action so every
    // peer resolves the exact same ending even if their local countdown drifts.
    if (!this.host.leads) return;
    this.votes.clear();
    this.host.act(`red_choice:${best}`);
  }

  private vote(c: Choice): void {
    if (this.chosen) return;
    if (!this.mpVote()) {
      this.beginChoice(c);
      return;
    }
    this.host.act(`red_vote:${c}:${this.host.myId ?? 'me'}`);
  }

  private onBothValvesOpen(): void {
    const h = this.host;
    h.audio.playSubterraneanGroan(2.2);
    h.horror.harvesterRoar(this.harvester.group.position, false);
    h.shake(0.04);
  }

  private readLog(): void {
    const now = new Date();
    const t = (m: number): string => {
      const d = new Date(now.getTime() - m * 60000);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    this.host.openModal(() =>
      this.host.ui.showTerminal(
        'SITUATION X-549',
        [
          {
            name: 'TUBE STATUS',
            body:
              'TUBE 01-08 ........ OCCUPIED\nTUBE 09 ........... OCCUPIED\n                    (HARNESS, LANTERN, CAMERA)\nTUBE 10 ........... INTEGRITY 11% · LEAKING\n\nHe came to make us Clean.\nThey harvested His Tears to wash away sin.\nWe asked Him how many.',
          },
          {
            name: 'EVACUATION LOG',
            body: `${t(94)}  SUBJECT THROUGH GLASS\n${t(71)}  37 ACCOUNTED FOR\n${t(52)}  CONTROL SAYS HE SOUNDS DIFFERENT\n${t(31)}  MIRROR HELD OPEN FOR RETURN\n${t(9)}  SUBJECT RETURNED TO ANNEX 093. QUIET.\n${t(0)}  SUBJECT IS READING THIS`,
          },
          {
            name: 'AGENT ·-··-· NOTE',
            body:
              'I was told the mirror shows a man what he did.\nIt does not. It feeds what a man did to Him.\nThen He knows which shape to wear.\n\nIf the vessel in Tube 10 breaks, gunfire will only slow it — it bleeds Tears, not blood.\nIf it comes back instead of me, it will not know about the tone.',
          },
          {
            name: 'FIRE PLAN',
            body:
              'FLOOR 3 ........... 11 BEDS\nFLOOR 2 ........... 14 BEDS\nFLOOR 1 ........... 13 BEDS\n\nNIGHT WATCHMAN HOLDS THE KEY TO THE STREET DOOR.',
          },
        ],
        () => this.host.act('log_read')
      )
    );
  }

  // ------------------------------------------------------------------------------------------------- the frame

  public update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    const p = this.host.player.pos;
    this.syncActVisibility(p.z);
    this.rift.update(elapsed);
    this.rift.group.visible = p.z > Z.room;

    const open = this.touched >= 3 && this.recall <= 0;
    this.doorOpen = THREE.MathUtils.clamp(this.doorOpen + (open ? dt * 0.4 : 0), 0, 1);
    this.door.position.y = 1.35 - this.doorOpen * 2.85;
    if (this.doorLampMat) this.doorLampMat.color.setHex(open ? 0x4cff88 : 0xff2a14);
    if (open) this.cue('stairs', 'red_stairs');

    // Vote timeout must tick for the host even if the host's own body is dead or outside the
    // mirror chamber; otherwise a dead host could stall the whole lobby's ending choice.
    if (this.voteTimer >= 0 && !this.chosen) {
      this.voteTimer -= dt;
      if (this.voteTimer <= 0) {
        this.voteTimer = -1;
        this.tallyVotes();
      }
    }

    // Act 2 Setpiece: HIM rises & presses cathedral limbs against the groaning observation glass, then severs carrier!
    if (this.logRead && !this.severed) {
      this.logReadTimer += dt;
      this.himSurge = THREE.MathUtils.smoothstep(this.logReadTimer, 0.2, 4.2);
      if (this.logReadTimer > 2.4 && !this.himGlassCracked) {
        this.himGlassCracked = true;
        this.host.horror.glassStress(new THREE.Vector3(8, DEEP + 1.8, -28), 1.0);
        this.host.shake(0.036);
        this.host.glitch(0.45);
      }
      const line = this.host.voice.current;
      if (line === 'red_contact') this.cues.add('contact');
      if ((this.cues.has('contact') && line !== 'red_contact' && this.logReadTimer > 3.6) || this.logReadTimer > 6.8) {
        this.severed = true;
        this.word = 0;
        this.host.glitch(1);
        this.host.blackout(0.55);
        this.host.horror.vacuumDrop(0.8);
        this.host.audio.playSubDrop(1, 2.2);
        this.paintScreens();
      }
    } else if (this.severed && this.himSurge > 0) {
      this.himSurge = Math.max(0, this.himSurge - dt * 0.45);
    }

    if (p.z > Z.door) {
      this.updateDiscRoom(dt, elapsed);
    } else {
      this.crowd.group.visible = false;
      if (p.z > Z.hall) this.updateComputers(dt, elapsed);
      else if (p.z > Z.mirrorRoom) this.updateTanks(dt, elapsed);
      else this.updateMirror(dt, elapsed);
    }

    // Potato-PC optimization: only spin 26 reels, redraw CRTs, and animate HIM while inside/near Mainframe Room!
    if (p.z <= Z.door + 1 && p.z >= Z.hall - 4) {
      this.reels.forEach((r, i) => (r.rotation.z += this.severed ? 0 : dt * (i % 2 ? 1.6 : 2.3) * (i % 5 === 0 ? -1 : 1)));
      this.wordTimer -= dt;
      if (this.wordTimer <= 0) {
        this.wordTimer = this.logRead && !this.severed ? 0.22 : 0.9;
        this.word++;
        this.paintScreens();
      }
      // Animate "HIM" surging toward the East Observation Window & pulsing blue energy pipes!
      this.him.group.position.x = THREE.MathUtils.lerp(26, 17.2, this.himSurge);
      this.him.group.position.y = THREE.MathUtils.lerp(DEEP - 9.5, DEEP - 5.6, this.himSurge);
      const strobe = this.himSurge > 0.15 ? 1.0 : Math.sin(elapsed * 2.1) > 0.65 ? 1.0 : 0.22;
      this.him.update(elapsed, strobe, this.himSurge);
      const pulse = 0.72 + Math.sin(elapsed * 4.5) * 0.28;
      this.pipeMaterials[0].color.setRGB(0.24 * pulse, 0.78 * pulse, 1.0 * pulse);
    }

    // Decay valve steam plumes smoothly
    if (this.steamATimer > 0) {
      this.steamATimer = Math.max(0, this.steamATimer - dt);
      if (this.steamA) {
        const m = this.steamA.material as THREE.MeshBasicMaterial;
        m.opacity = Math.min(0.6, this.steamATimer * 0.35);
        this.steamA.scale.set(1 + (2.6 - this.steamATimer) * 0.25, 1, 1 + (2.6 - this.steamATimer) * 0.25);
        if (this.steamATimer <= 0) this.steamA.visible = false;
      }
    }
    if (this.steamBTimer > 0) {
      this.steamBTimer = Math.max(0, this.steamBTimer - dt);
      if (this.steamB) {
        const m = this.steamB.material as THREE.MeshBasicMaterial;
        m.opacity = Math.min(0.6, this.steamBTimer * 0.35);
        this.steamB.scale.set(1 + (2.6 - this.steamBTimer) * 0.25, 1, 1 + (2.6 - this.steamBTimer) * 0.25);
        if (this.steamBTimer <= 0) this.steamB.visible = false;
      }
    }

    const hall = this.severed ? 1 : 0;
    this.hallDoor.position.y = THREE.MathUtils.lerp(this.hallDoor.position.y, DEEP + 1.35 - hall * 2.8, Math.min(1, dt * 1.1));

    // Mirror Chamber blast door opens once both valves are vented, then SLAMS SHUT behind you!
    const blastTarget = this.valveA && this.valveB && !this.mirrorSealedBehind ? 1 : 0;
    this.mirrorBlastOpen = THREE.MathUtils.lerp(this.mirrorBlastOpen, blastTarget, Math.min(1, dt * (this.mirrorSealedBehind ? 6.5 : 1.5)));
    this.mirrorBlastDoor.position.y = DEEP + 1.35 - this.mirrorBlastOpen * 2.8;
  }

  private shaded(angle: number, r: number): boolean {
    if (r < FIN_R) return false;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      if (Math.abs(wrap(angle - a)) < Math.atan2(FIN_HALF, FIN_R)) return true;
    }
    return false;
  }

  private updateDiscRoom(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player.pos;
    this.space = 'chamber';
    this.readout = this.touched < 3 ? `${this.touched}/3` : '37/37';
    this.objective =
      this.recall > 0 ? '' : this.touched < 3 ? (this.touched ? 'FIND THE DARK DISCS' : 'KEEP TO THE SHADOWS') : 'DESCEND';

    if (this.recall > 0) {
      this.updateRecall(dt, elapsed);
      return;
    }
    this.beamSpeed = THREE.MathUtils.lerp(this.beamSpeed, 0.32 + this.touched * 0.07, dt);
    const before = this.beamAngle;
    this.beamAngle += dt * this.beamSpeed;
    const pr = Math.hypot(p.x, p.z);
    const pa = Math.atan2(p.x, p.z);
    this.beams.forEach((b, i) => {
      const a = this.beamAngle + (i * Math.PI * 2) / 3;
      b.rotation.y = a - Math.PI / 2;
      const m = b.material as THREE.ShaderMaterial;
      m.uniforms.uPower.value = THREE.MathUtils.lerp(m.uniforms.uPower.value, 1, dt * 2);
      m.uniforms.uTime.value = elapsed;
      const prev = wrap(before + (i * Math.PI * 2) / 3 - pa);
      const next = wrap(a - pa);
      if (prev < 0 && next >= 0 && next - prev < 1 && pr > 0.9 && !this.shaded(pa, pr) && this.ready) this.lit();
    });
    this.pillarLight.intensity = THREE.MathUtils.lerp(this.pillarLight.intensity, 26, dt * 2);
    this.pillarMat.color.lerp(PILLAR, dt * 2);
    this.ember.intensity = THREE.MathUtils.lerp(this.ember.intensity, 0, dt * 2);
    for (const m of this.memories) {
      const mat = (m.mesh?.children[0] as THREE.Mesh | undefined)?.material ?? (m.mesh as THREE.Mesh | null)?.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.emissiveIntensity = m.done ? 0 : 0.42 + Math.sin(elapsed * 2.4 + m.angle) * 0.28;
      }
    }

    if (this.crowdTimer > 0) {
      this.crowdTimer -= dt;
      this.crowd.update(h.camera.position, elapsed);
      this.crowd.material.uniforms.uReveal.value = Math.min(1, this.crowdTimer * 1.4);
      if (this.crowdTimer <= 0) this.crowd.group.visible = false;
    }
    this.dread = THREE.MathUtils.lerp(this.dread, 0.25 + (this.hits / HIT_LIMIT) * 0.7, dt * 2);
    this.proximity = THREE.MathUtils.clamp((this.hits / HIT_LIMIT) * 0.75 + (this.crowdTimer > 0 ? 0.35 : 0), 0, 1);
  }

  private lit(): void {
    const h = this.host;
    const p = h.player.pos;
    this.hits++;
    this.cue('beam', 'red_beam');
    const radius = [7, 5.2, 3.6, 2.3, 1.15][Math.min(4, this.hits - 1)];
    this.crowd.members.forEach((m, i) => {
      const a = (i / 37) * Math.PI * 2 + this.hits * 0.4;
      const ring = radius + (i % 3) * 0.75;
      let x = p.x + Math.sin(a) * ring;
      let z = p.z + Math.cos(a) * ring;
      const r = Math.hypot(x, z);
      if (r > R - 0.45) {
        x *= (R - 0.45) / r;
        z *= (R - 0.45) / r;
      }
      if (r < 1.1) x += 1.6;
      m.x = x;
      m.z = z;
      m.yaw = Math.atan2(p.x - x, p.z - z);
    });
    this.crowd.group.visible = true;
    this.crowdTimer = 1.1 + this.hits * 0.25;
    h.flash(0.35);
    h.glitch(0.3 + this.hits * 0.12);
    h.horror.stinger(0.35 + this.hits * 0.18, 1.1);
    if (this.hits >= HIT_LIMIT && !this.over) {
      this.over = true;
      h.horror.holdBreath(2);
      this.schedule(1100, () => {
        if (this.hits >= HIT_LIMIT) h.taken();
        else this.over = false;
      });
    }
  }

  /** Three distinct, escalating hotel-fire memory vignettes (never the same cutscene 3 times!). */
  private updateRecall(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player.pos;
    const idx = this.recallIndex;
    const total = idx === 2 ? 9.8 : idx === 1 ? 7.5 : 6.8;
    const t0 = this.recall;
    this.recall += dt;
    this.dread = 0.92;
    this.proximity = 0.88;
    this.beams.forEach((b) => ((b.material as THREE.ShaderMaterial).uniforms.uPower.value = 0));
    this.pillarLight.intensity = idx === 2 ? 4.5 + Math.sin(elapsed * 22) * 2.0 : 0.5;
    this.pillarMat.color.setRGB(idx === 2 ? 0.85 : 0.22, idx === 2 ? 0.22 : 0.05, 0.02);
    this.ember.intensity = (idx === 0 ? 14 : idx === 1 ? 10 : 22) + Math.sin(elapsed * 17) * 4 + Math.sin(elapsed * 29) * 3;
    this.ember.position.set(Math.sin(elapsed * 3) * 0.6, 1.4 + Math.sin(elapsed * 11) * 0.3, idx === 0 ? -6.5 : -2);

    if (t0 <= 0.001) {
      this.crowd.members.forEach((m, i) => {
        if (idx === 0) {
          // Disc 1 ("The Latch"): 12 silhouettes pressed against the locked North door; rest parked out of view
          if (i < 12) {
            const ang = Math.PI + ((i - 5.5) / 12) * 1.15;
            m.x = Math.sin(ang) * (R - 1.25);
            m.z = Math.cos(ang) * (R - 1.25);
            m.yaw = Math.PI;
          } else {
            m.x = 0;
            m.z = 99;
          }
        } else if (idx === 1) {
          // Disc 2 ("Thirty-Seven"): Tight dormitory beds/rows across the chamber, facing away
          const row = Math.floor(i / 4);
          m.x = ((i % 4) - 1.5) * 1.35 + Math.sin(i * 5.1) * 0.1;
          m.z = -7.2 + row * 1.15;
          if (Math.hypot(m.x, m.z) < 1.5) m.x += m.x < 0 ? -1.4 : 1.4;
          m.yaw = Math.PI;
        } else {
          // Disc 3 ("The Thirty-Eighth Bed"): All 37 encircle YOU tightly around the burning pillar!
          const a = (i / 37) * Math.PI * 2;
          const ring = 2.6 + (i % 2) * 0.85;
          let x = p.x + Math.sin(a) * ring;
          let z = p.z + Math.cos(a) * ring;
          const r = Math.hypot(x, z);
          if (r > R - 0.5) {
            x *= (R - 0.5) / r;
            z *= (R - 0.5) / r;
          }
          m.x = x;
          m.z = z;
          m.yaw = Math.atan2(p.x - x, p.z - z);
        }
      });
      this.crowd.group.visible = true;
      this.crowd.material.uniforms.uReveal.value = 1;
      this.crowd.turnRate = idx === 2 ? 0.14 : 0;
      this.crowd.headLead = idx === 2 ? 1.0 : 0;
    }

    if (idx === 1 && t0 < total - 3.2 && this.recall >= total - 3.2) {
      // Disc 2 snap: all 37 heads whip 180 degrees toward you!
      this.crowd.turnRate = 0.02;
      this.crowd.headLead = 1.65;
      h.horror.stinger(0.95, 2.0);
      h.glitch(0.55);
    } else if (idx === 0 && t0 < total - 2.2 && this.recall >= total - 2.2) {
      // Disc 1 snap: the 12 at the door turn slowly together
      this.crowd.turnRate = 0.12;
      this.crowd.headLead = 1.0;
      h.horror.breath(0, 1.1);
    } else if (idx === 2 && this.recall > 3.5) {
      // Disc 3: the 37 step inward around you as the room shakes
      h.shake(0.012);
    }

    this.crowd.update(h.camera.position, elapsed);
    if (this.recall > total) {
      this.recall = 0;
      this.crowd.group.visible = false;
      this.crowd.turnRate = 0.03;
      this.crowd.headLead = 1.0;
      h.blackout(0.45);
      if (this.touched === 3) {
        h.shake(0.045);
        h.audio.playSubterraneanGroan(4);
      }
      this.flushPendingTouches();
    }
  }

  private updateComputers(dt: number, _elapsed: number): void {
    this.space = 'concrete';
    const p = this.host.player.pos;
    this.dread = THREE.MathUtils.lerp(this.dread, this.himSurge > 0.1 ? 0.92 : this.severed ? 0.52 : 0.35, dt * 2);
    this.proximity = THREE.MathUtils.lerp(this.proximity, this.himSurge > 0.1 ? 0.95 : 0.22, dt * 2);
    this.objective = this.severed
      ? 'ENTER THE VAT CONDUIT'
      : this.logRead
        ? 'THE OBSERVATION GLASS'
        : p.z < Z.room
          ? 'SITUATION X-549'
          : 'DESCEND';
    if (p.z < Z.room - 1) this.cue('room', 'red_room');
    this.readout = this.severed ? 'NO CARRIER' : 'LINK 4%';
    this.readoutWarn = true;
  }

  /** Act 3: Tube #10 shatters -> RedHarvester hunts around specimen tanks while you vent both steam valves! */
  private updateTanks(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player.pos;
    this.space = 'chamber';
    this.readout = this.breachTriggered ? 'BREACH · TUBE 10' : 'NO CARRIER';
    this.readoutWarn = true;
    const done = (this.valveA ? 1 : 0) + (this.valveB ? 1 : 0);
    this.objective = !this.breachTriggered
      ? 'THROUGH THE VAT HALL'
      : done < 2
        ? `VENT BOTH STEAM VALVES (${done}/2)`
        : 'SEAL THE BLAST DOOR';

    this.tanked.headLead = 1;
    this.tanked.turnRate = 0;
    this.tanked.update(h.camera.position, elapsed);

    if (!this.breachTriggered) {
      this.twinInTank.group.position.y = DEEP + 1.25 + Math.sin(elapsed * 0.7) * 0.07;
      this.twinInTank.update(dt);
      this.dread = THREE.MathUtils.lerp(this.dread, 0.62, dt * 0.6);
      this.proximity = THREE.MathUtils.lerp(this.proximity, 0.28, dt * 2);

      // Trigger Tube #10 containment rupture once player reaches midpoint of Tank Hall!
      if (p.z < Z.hall - 11.0) {
        this.breachTriggered = true;
        // Tube #09 keeps `twinInTank` (matching SITUATION X-549!); Tube #10 (index 9, East end) visibly shatters!
        if (this.tube10Glass) this.tube10Glass.visible = false;
        this.tube10Shards.visible = true;
        if (this.tankGlow[9]) this.tankGlow[9].opacity = 0.0;
        this.harvester.spawn(new THREE.Vector3(4.1, DEEP, Z.hall - 25.6));
        // Equip 6-round Strange Revolver so the player can stagger it in sprays of green-brown Tears fluid!
        h.rig.setStrangeGun(true, 6);
        h.rig.setPistolDrawn(true);
        h.horror.vacuumDrop(0.55);
        h.horror.glassStress(new THREE.Vector3(4.1, DEEP + 2.5, Z.hall - 25.6), 1.0);
        h.horror.harvesterRoar(this.harvester.group.position, false);
        h.audio.playC4Detonation(new THREE.Vector3(4.1, DEEP + 2.2, Z.hall - 25.6));
        h.flash(0.75);
        h.shake(0.065);
        h.glitch(0.8);
        this.cue('tanks', 'red_tanks', true);
      }
    } else {
      // Sweeping crimson emergency klaxon light during the Harvester chase!
      this.klaxonLight.intensity = 14 * (0.4 + 0.6 * Math.pow(Math.max(0, Math.sin(elapsed * 5.2)), 2));
      this.klaxonLight.position.z = p.z - 2.0;

      const hRes = this.harvester.update(
        dt,
        elapsed,
        p,
        (hp) => {
          hp.x = THREE.MathUtils.clamp(hp.x, -5.2, 5.2);
          hp.z = THREE.MathUtils.clamp(hp.z, Z.mirrorRoom + 1.2, Z.hall - 1.2);
        },
        this.tankColliders
      );
      if (hRes.stepTick && hRes.dist < 24) {
        h.horror.harvesterDrag(this.harvester.group.position, THREE.MathUtils.clamp(1.2 - hRes.dist / 22, 0.35, 1.1));
      }
      this.dread = THREE.MathUtils.lerp(this.dread, Math.max(0.65, hRes.dread), dt * 3);
      this.proximity = THREE.MathUtils.clamp(1 - hRes.dist / 16, 0.15, 1);
      this.ichor = THREE.MathUtils.lerp(this.ichor, hRes.dist < 4.5 ? (1 - hRes.dist / 4.5) * 0.65 : 0, dt * 4);

      if (hRes.caught && !this.over) {
        this.over = true;
        this.harvester.deactivate();
        h.horror.harvesterRoar(p, false);
        h.horror.stinger(1.2, 1.5);
        h.shake(0.07);
        h.glitch(0.95);
        h.taken();
        return;
      }
    }

    // Rotate cranked valve wheels; un-cranked wheels pulse hot red so they read as the objective.
    const vpulse = 0.5 + Math.sin(elapsed * 6) * 0.5;
    if (this.valveAMesh) {
      const mA = this.valveAMesh.material as THREE.MeshStandardMaterial;
      if (this.valveA) {
        this.valveAMesh.rotation.x += dt * 1.4;
        mA.emissiveIntensity = 0;
      } else if (this.breachTriggered) {
        mA.emissive.setHex(0xff3010);
        mA.emissiveIntensity = 0.45 + vpulse * 0.85;
        this.valveAMesh.scale.setScalar(1.35 + vpulse * 0.16);
      } else {
        this.valveAMesh.scale.setScalar(1.35);
      }
    }
    if (this.valveBMesh) {
      const mB = this.valveBMesh.material as THREE.MeshStandardMaterial;
      if (this.valveB) {
        this.valveBMesh.rotation.x -= dt * 1.4;
        mB.emissiveIntensity = 0;
      } else if (this.breachTriggered) {
        mB.emissive.setHex(0xff3010);
        mB.emissiveIntensity = 0.45 + vpulse * 0.85;
        this.valveBMesh.scale.setScalar(1.35 + vpulse * 0.16);
      } else {
        this.valveBMesh.scale.setScalar(1.35);
      }
    }

    this.tankLights.forEach((l, i) => {
      const flicker = this.breachTriggered ? (Math.sin(elapsed * 19 + i * 3) > 0.3 ? 11 : 2.5) : 11;
      l.intensity = THREE.MathUtils.lerp(l.intensity, flicker, Math.min(1, dt * 8));
      const o = 0.04 + (l.intensity / 13) * 0.28;
      if (this.tankGlow[i * 2]) this.tankGlow[i * 2].opacity = o;
      if (this.tankGlow[i * 2 + 1] && !(this.breachTriggered && i === 4)) this.tankGlow[i * 2 + 1].opacity = o;
    });
  }

  private updateMirror(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const ref = this.reflection;
    this.space = 'annex';
    this.readout = 'NO CARRIER';
    this.readoutWarn = true;
    this.ichor = THREE.MathUtils.lerp(this.ichor, 0, dt * 2);

    // Slam the heavy blast door behind you the moment you enter the Mirror Chamber!
    if (!this.mirrorSealedBehind && p.pos.z < Z.mirrorRoom - 1.1) {
      this.mirrorSealedBehind = true;
      this.harvester.deactivate();
      this.klaxonLight.intensity = 0;
      void h.audio.playOneShot('sfx_slam', { volume: 1.0, rate: 0.72 });
      h.shake(0.045);
      this.poundTimer = 1.1;
    }
    if (this.poundTimer > 0) {
      this.poundTimer -= dt;
      if (this.poundTimer <= 0) {
        // The Harvester pounding violently on the far side of the sealed steel door!
        h.horror.occludedKnock(new THREE.Vector3(0, DEEP + 1.5, Z.mirrorRoom + 0.5), 4, true);
        h.shake(0.022);
      }
    }

    // Display only the actual number of anomalous Polaroids the player collected on the plinth!
    for (let i = 0; i < this.plinthCards.length; i++) {
      this.plinthCards[i].visible = i < h.evidence;
    }
    this.photoPlinthLight.intensity = this.offered && h.evidence > 0 ? 4.5 + Math.sin(elapsed * 2.2) * 0.6 : h.evidence > 0 ? 1.2 : 0.25;
    const voteStatus =
      this.voteTimer >= 0
        ? `VOTES ${this.votes.size}/${this.voteTotal()}`
        : this.mpVote() && this.offered
          ? `VOTE TOGETHER · ${this.voteTotal()} PLAYERS`
          : '';
    this.objective = this.offered ? (voteStatus ? `${voteStatus} · THE GLASS · THE PLINTH` : 'THE GLASS · THE PLINTH · BEHIND YOU') : '';
    this.proximity = THREE.MathUtils.lerp(this.proximity, this.mimic ? 0.22 : 0.72, dt * 2);
    ref.group.visible = true;
    const near = p.pos.z - Z.mirror;

    if (this.mimic) {
      const lag = THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(near, 8, 2.4, 0.06, 0.6), 0.06, 0.6);
      this.trail.push({ t: elapsed, x: p.pos.x, z: p.pos.z, yaw: p.yaw, pitch: p.pitch });
      while (this.trail.length > 2 && this.trail[1].t < elapsed - lag) this.trail.shift();
      const s = this.trail[0];
      const last = ref.group.position.clone();
      ref.group.position.set(s.x, DEEP, 2 * Z.mirror - s.z);
      ref.group.rotation.y = -s.yaw;
      ref.headTurn.set(THREE.MathUtils.clamp(-s.pitch * 0.5, -0.5, 0.5), 0, 0);
      const v = last.distanceTo(ref.group.position) / Math.max(dt, 0.001);
      ref.play(v > 0.3 ? 'Walk' : 'Idle', v > 0.3 ? THREE.MathUtils.clamp(v / 2, 0.5, 1.5) : 1);
      if (near < 8) this.glassTime += near < 3.8 ? dt : dt * 0.5;
      if ((this.glassTime > 2.6 && p.speed > 0.4) || this.glassTime > 5) {
        this.mimic = false;
        this.stillTime = 0;
        ref.frozen = true;
        h.horror.holdBreath(9);
        this.dread = 1;
      }
    } else {
      this.stillTime += dt;
      const t = this.stillTime;
      const before = t - dt;
      const past = (a: number): boolean => before < a && t >= a;
      const g = ref.group;
      const to = this._vA.set(THREE.MathUtils.clamp(p.pos.x, -1.6, 1.6) + 0.1, DEEP, Z.mirror - 0.62);
      if (t > 1.8 && t < 2.6) ref.headTurn.z = THREE.MathUtils.lerp(ref.headTurn.z, 0.5, dt * 5);
      if (past(2.6)) {
        ref.frozen = false;
        ref.play('Walk', 0.55);
        h.horror.stinger(0.6, 2.2);
      }
      if (t > 2.6) {
        const d = g.position.distanceTo(to);
        if (d > 0.08) g.position.addScaledVector(this._vB.subVectors(to, g.position).normalize(), Math.min(d, dt * 0.95));
        if (d < 0.2) {
          ref.play('Idle', 0.2);
          ref.reach = Math.min(1, ref.reach + dt * 0.8);
        }
        const turn = wrap(Math.atan2(p.pos.x - g.position.x, p.pos.z - g.position.z) - g.rotation.y);
        g.rotation.y += turn * Math.min(1, dt * 3);
      }
      if (past(5.2)) h.voice.line('red_mirror', true);
      if (past(8.5)) {
        this.family.group.visible = true;
        this.mirrorFamily.group.visible = true;
        h.blackout(0.22);
      }
      if (past(12.2)) {
        h.voice.line('red_mirror_2');
        this.offered = true;
      }
      if (this.family.group.visible) {
        this.family.update(h.camera.position, elapsed);
        this.mirrorFamily.update(this._vB.set(p.pos.x, DEEP + 1.6, 2 * Z.mirror - p.pos.z), elapsed);
      }
      if (this.chosen) this.resolve(dt);
    }
    this.dread = THREE.MathUtils.lerp(this.dread, this.mimic ? 0.45 : 0.85, dt);
    ref.update(dt);
  }

  private resolveTimer = 0;

  private beginChoice(c: Choice): void {
    if (this.chosen) return;
    this.chosen = c;
    const h = this.host;
    if (c === 'photographs') h.voice.line('red_photo', true);
    else if (c === 'home') {
      h.voice.clear();
      h.horror.breath(0, 1.4, true);
    } else {
      h.voice.clear();
      h.horror.hymn({ power: 1.6, slow: 1.1, detune: -300 });
    }
  }

  private resolve(dt: number): void {
    const h = this.host;
    const before = this.resolveTimer;
    this.resolveTimer += dt;
    const t = this.resolveTimer;
    const past = (a: number): boolean => before < a && t >= a;
    this.locked = true;
    const mat = this.pane.material as THREE.MeshBasicMaterial;
    if (this.chosen === 'home') {
      mat.opacity = Math.min(1, 0.025 + t * 0.37);
      if (past(0.6)) h.horror.stinger(0.8, 2.5);
      if (past(2.4)) h.flash(1);
      if (past(2.6)) this.finish('unclean');
    } else if (this.chosen === 'stay') {
      for (const m of this.family.members) {
        const d = Math.max(0.7, Math.hypot(m.x - h.player.pos.x, m.z - h.player.pos.z));
        if (d > 0.95) {
          m.x += ((h.player.pos.x - m.x) / d) * dt * 0.7;
          m.z += ((h.player.pos.z - m.z) / d) * dt * 0.7;
        }
      }
      if (past(5.4)) h.blackout(1.4);
      if (past(6)) this.finish('lost');
    } else {
      const line = h.voice.current;
      if (line === 'red_photo_ctrl') this.cues.add('seen');
      if (this.reflection.reach > 0 && t > 4) this.reflection.group.position.z += Math.sin(t * 60) * 0.006;
      if ((this.cues.has('seen') && line !== 'red_photo_ctrl') || t > 20) {
        h.audio.playC4Detonation();
        h.flash(0.9);
        h.blackout(1.6);
        this.finish('clean');
      }
    }
  }

  private finish(ending: 'unclean' | 'lost' | 'clean'): void {
    if (this.over) return;
    this.over = true;
    this.ending = ending;
    this.host.leave(ending);
  }

  public getSnapshot(tapeTimeSec: number): RedWorldSnapshot {
    return {
      memoriesDone: [this.memories[0].done, this.memories[1].done, this.memories[2].done],
      recall: this.recall,
      recallIndex: this.recallIndex,
      pendingTouches: [...this.pendingTouches],
      doorOpen: this.doorOpen,
      logRead: this.logRead,
      logReadTimer: this.logReadTimer,
      severed: this.severed,
      himSurge: this.himSurge,
      agentDocRead: this.agentDocRead,
      edictDocRead: this.edictDocRead,
      valveA: this.valveA,
      valveB: this.valveB,
      chosen: this.chosen,
      votes: Array.from(this.votes.entries()),
      voteTimer: this.voteTimer,
      resolveTimer: this.resolveTimer,
      over: this.over,
      ending: this.ending,
      tapeTimeSec,
    };
  }

  /** Restore shared Red state without replaying memories, sounds, votes or ending cutscenes. */
  public applySnapshot(snap: RedWorldSnapshot): void {
    for (let i = 0; i < this.memories.length; i++) {
      this.memories[i].done = Boolean(snap.memoriesDone[i]);
    }
    this.touched = this.memories.filter((m) => m.done).length;
    // Sync the recall cinematic only while it is actually running. A fresh joiner arriving after
    // it finished gets recall 0 and never replays the old memory sequence.
    const prevRecall = this.recall;
    this.recallIndex = snap.recallIndex;
    this.pendingTouches = [...snap.pendingTouches];
    if (snap.recall > 0.001 && prevRecall <= 0) {
      // Start from the initialization tick so the crowd gets laid out for this vignette; the next
      // host snapshot (~0.45s) jumps us to the host's actual position in the sequence.
      this.recall = 0.001;
    } else {
      this.recall = snap.recall;
    }
    if (prevRecall > 0 && snap.recall <= 0) {
      // Snapshot ended the local vignette before our own updateRecall could tear it down.
      this.crowd.group.visible = false;
      this.crowd.turnRate = 0.03;
      this.crowd.headLead = 1.0;
      for (const b of this.beams) (b.material as THREE.ShaderMaterial).uniforms.uPower.value = 0;
      this.flushPendingTouches();
    }

    this.doorOpen = Math.max(this.doorOpen, THREE.MathUtils.clamp(snap.doorOpen, 0, 1));
    this.door.position.y = 1.35 - this.doorOpen * 2.85;
    if (this.doorLampMat) {
      this.doorLampMat.color.setHex(snap.doorOpen > 0.01 ? 0x4cff88 : 0xff2a14);
    }

    this.logRead = snap.logRead;
    this.logReadTimer = snap.logReadTimer;
    // Once HIM has severed the carrier on any peer the hatch stays open; never re-close it from a
    // slightly older host snapshot.
    this.severed = this.severed || snap.severed;
    this.himSurge = this.severed ? 0 : snap.himSurge;
    this.agentDocRead = snap.agentDocRead;
    this.edictDocRead = snap.edictDocRead;
    if (this.severed) this.word = 0;
    this.hallDoor.position.y = DEEP + 1.35 - (this.severed ? 1 : 0) * 2.8;
    this.paintScreens();

    this.valveA = snap.valveA;
    this.valveB = snap.valveB;
    if (this.valveAMesh) {
      (this.valveAMesh.material as THREE.MeshStandardMaterial).emissive.setHex(this.valveA ? 0x1f8a36 : 0x5c1408);
    }
    if (this.valveBMesh) {
      (this.valveBMesh.material as THREE.MeshStandardMaterial).emissive.setHex(this.valveB ? 0x1f8a36 : 0x5c1408);
    }

    // Local-only traversal beats (Tube 10 rupture, Harvester chase, sealing the Mirror blast door)
    // stay driven by each peer's own position; snapshots never skip or rewind them.
    this.chosen = snap.chosen;
    this.votes.clear();
    for (const [id, choice] of snap.votes) this.votes.set(id, choice);
    this.voteTimer = snap.voteTimer;
    this.resolveTimer = snap.resolveTimer;
    if (snap.over && snap.ending) {
      this.over = true;
      this.ending = snap.ending;
    }
  }

  public override dispose(): void {
    this.clearTimers();
    this.harvester.dispose();
    super.dispose();
  }
}
