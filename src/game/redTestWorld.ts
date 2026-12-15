import * as THREE from 'three';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { BoxCollider } from './collision';
import { Figure } from './figure';
import {
  LevelHost, LevelWorld, Placement, Rift, boxCollider, loadProps, propClone, propField, slab, speckle, surface, swatch,
} from './level';
import { WatcherCrowd } from './watchers';

const R = 9;
const TALL = 24;
const FIN_R = 5.2;
const FIN_HALF = 0.62;
const DEEP = -4;
/** Z of each threshold, walking away from the disc room. */
const Z = { door: -9, room: -20, hall: -36, mirrorRoom: -66, mirror: -75 };
const HIT_LIMIT = 5;

interface Memory {
  id: string;
  line: string;
  angle: number;
  done: boolean;
  mesh: THREE.Object3D | null;
}

type Choice = 'home' | 'stay' | 'photographs';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * RED. The inside of the thing itself: every disc there ever was, with one missing. Nothing here chases you.
 * It only wants you to remember, and then to decide which side of the glass you are on.
 */
const PILLAR = new THREE.Color(0xffd9c4);

export class RedTestWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, 7.4);
  private rift = new Rift(0xd23a26);
  private beams: THREE.Mesh[] = [];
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
  private ready = false;

  private screens: Array<{ ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture }> = [];
  private wordTimer = 0;
  private word = 0;
  private reels: THREE.Object3D[] = [];
  private logRead = false;
  private severed = false;
  private hallDoor: THREE.Mesh;

  private tankLights: THREE.PointLight[] = [];
  private tankGlow: THREE.MeshBasicMaterial[] = [];
  private tanked = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 80 });
  private twinInTank = new Figure('./models/player.glb', { glow: 1.6 });

  private reflection = new Figure('./models/player.glb', { hide: ['HeldDisc'], glow: 1.1 });
  private trail: Array<{ t: number; x: number; z: number; yaw: number; pitch: number }> = [];
  private mimic = true;
  private glassTime = 0;
  private stillTime = 0;
  private offered = false;
  private chosen: Choice | null = null;
  private family = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 80 });
  private mirrorFamily = new WatcherCrowd({ farFadeStart: 40, farFadeEnd: 80 });
  private pane: THREE.Mesh;

  private cues = new Set<string>();
  private fog = new THREE.FogExp2(0x1b0705, 0.03);
  private hemi = new THREE.HemisphereLight(0xb06a55, 0x2a0d09, 0.55);
  private boxes: BoxCollider[] = [];
  private over = false;

  constructor(host: LevelHost) {
    super(host);
    this.label = 'SCP-093 // RED TEST · 1974';
    this.space = 'chamber';
    this.objective = 'KEEP OUT OF THE LIGHT';
    this.scene.background = this.fog.color.clone();
    this.scene.fog = this.fog;
    this.scene.add(this.hemi);
    this.rift.group.position.set(0, 0, R - 0.35);
    this.scene.add(this.rift.group, this.ember);
    this.ember.position.set(0, 2.4, 0);

    this.door = this.buildDiscRoom();
    this.hallDoor = this.buildComputerRoom();
    this.buildTankHall();
    this.pane = this.buildMirrorRoom();
    this.setupInteractables();
    ps1ifyStatic(this.scene);
    this.placeCrowds();
    this.scene.add(this.twinInTank.group, this.reflection.group);
    this.reflection.group.visible = false;
    void this.furnish();
  }

  // ------------------------------------------------------------------------------------------------ building

  private buildDiscRoom(): THREE.Mesh {
    const s = this.scene;
    const stone = surface(swatch(64, 64, 21, speckle('#4a2a24', ['#3a1f1a', '#5c362d', '#2c1512'], 1.1)));
    stone.map!.repeat.set(8, 8);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.3, 40), stone);
    floor.rotation.x = -Math.PI / 2;
    s.add(floor);

    // The wall is nothing but discs. Near ones are modelled; the rest go up until you stop counting.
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

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, TALL, 10),
      this.pillarMat
    );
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
          gl_FragColor=vec4(vec3(1.0,0.52,0.4),uPower*top*(0.2-0.1*vUv.x)*(0.82+0.18*step(0.5,d))); }`,
      });
      const b = new THREE.Mesh(g, mat);
      this.beams.push(b);
      s.add(b);
    }

    // Standing stones: the only shade in the room
    const fin = surface(swatch(32, 64, 23, (c, w, h, r) => {
      speckle('#3b211c', ['#2a1512', '#4f2e26'], 1)(c, w, h, r);
      c.fillStyle = '#1a0a08';
      for (let y = 6; y < h; y += 9) c.fillRect(5, y, 4 + ((r() * 18) | 0), 2);
    }));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const m = slab(fin, Math.sin(a) * FIN_R, 1.35, Math.cos(a) * FIN_R, FIN_HALF * 2, 2.7, 0.42, 1.35);
      m.rotation.y = a;
      s.add(m);
      this.boxes.push(boxCollider(Math.sin(a) * FIN_R, Math.cos(a) * FIN_R, 0.95, 0.95, 0, 3));
    }
    const door = slab(wallMat.clone(), 0, 1.35, -R + 0.05, 2.9, 2.7, 0.25, 2.5);
    (door.material as THREE.MeshStandardMaterial).side = THREE.FrontSide;
    const dt = tile.clone();
    dt.repeat.set(5, 5);
    (door.material as THREE.MeshStandardMaterial).map = dt;
    s.add(door);
    return door;
  }

  private buildComputerRoom(): THREE.Mesh {
    const s = this.scene;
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
    // Room: x −8..8, z −20..−36
    const cz = (Z.room + Z.hall) / 2;
    const d = Z.room - Z.hall;
    s.add(slab(tiles, 0, DEEP - 0.1, cz, 16, 0.2, d, 0.8), slab(wall, 0, DEEP + 3.5, cz, 16, 0.2, d, 2.5));
    for (const x of [-8, 8]) {
      s.add(slab(wall, x, DEEP + 1.7, cz, 0.2, 3.5, d, 2.5));
      this.boxes.push(boxCollider(x, cz, 0.2, d, -5, 0));
    }
    for (const [z, g] of [[Z.room, 1.35], [Z.hall, 1.3]] as const) {
      for (const sx of [-1, 1]) {
        const w = 8 - g;
        s.add(slab(wall, sx * (g + w / 2), DEEP + 1.7, z, w, 3.5, 0.2, 2.5));
        this.boxes.push(boxCollider(sx * (g + w / 2), z, w, 0.2, -5, 0));
      }
      s.add(slab(wall, 0, DEEP + 3.1, z, g * 2, 0.8, 0.2, 2.5));
    }
    const l = new THREE.PointLight(0xbfe0c8, 11, 15, 1.4);
    l.position.set(0, DEEP + 2.7, cz);
    const l2 = new THREE.PointLight(0xff5a3a, 5, 12, 1.5);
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
      const w = this.severed ? ['LOST', 'LOST', 'LOST', 'LOST'][i] : words[(this.word + i * 3) % words.length];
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

  private buildTankHall(): void {
    const s = this.scene;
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
  }

  private buildMirrorRoom(): THREE.Mesh {
    const s = this.scene;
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
    // The same room twice, back to back through the glass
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
    for (const sx of [-1, 1]) s.add(slab(wall, sx * 3.35, DEEP + 1.6, Z.mirror, 2.3, 3.3, 0.22, 2));
    s.add(slab(wall, 0, DEEP + 2.98, Z.mirror, 4.4, 0.6, 0.22, 2));
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.7),
      new THREE.MeshBasicMaterial({ color: 0x9fb4b8, transparent: true, opacity: 0.025, depthWrite: false })
    );
    pane.position.set(0, DEEP + 1.35, Z.mirror);
    s.add(pane);
    return pane;
  }

  private placeCrowds(): void {
    for (let i = 0; i < 37; i++) {
      const a = (i / 37) * Math.PI * 2;
      this.crowd.add(Math.sin(a) * 7.8, 0, Math.cos(a) * 7.8, a + Math.PI, 0.96 + ((i * 13) % 7) * 0.012, ((i * 7) % 5 - 2) * 0.04);
      // In the mirror room they fill the back half, shoulder to shoulder, leaving the doorway
      const row = Math.floor(i / 10);
      const col = i % 10;
      const x = -4.05 + col * 0.9 + (row % 2) * 0.15;
      const z = Z.mirrorRoom - 0.7 - row * 0.75;
      this.family.add(x, DEEP, z, Math.PI, 0.97, ((i * 5) % 5 - 2) * 0.05);
      this.mirrorFamily.add(x, DEEP, 2 * Z.mirror - z, 0, 0.97, ((i * 5) % 5 - 2) * 0.05);
    }
    for (const c of [this.crowd, this.family, this.mirrorFamily, this.tanked]) {
      c.turnRate = 0.03;
      this.scene.add(c.group);
    }
    this.crowd.build();
    this.family.build();
    this.mirrorFamily.build();
    this.crowd.group.visible = false;
    this.family.group.visible = false;
    this.mirrorFamily.group.visible = false;
  }

  private async furnish(): Promise<void> {
    const src = await loadProps();
    const discs: Placement[] = [];
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 56; i++) {
        const a = (i / 56) * Math.PI * 2 + (row % 2) * 0.056;
        // Not over the way in, and not over the way out
        if (Math.abs(wrap(a)) < 0.16 || Math.abs(wrap(a - Math.PI)) < 0.24) continue;
        if (this.memories.some((m) => Math.abs(wrap(a - m.angle)) < 0.07 && row === 1)) continue;
        discs.push({ x: Math.sin(a) * (R - 0.05), y: 0.62 + row * 0.86, z: Math.cos(a) * (R - 0.05), yaw: a + Math.PI, scale: 4.6 });
      }
    }
    this.scene.add(propField(src, 'P_Disc', discs));
    for (const m of this.memories) {
      const d = propClone(src, 'P_Disc');
      d.traverse((o) => {
        const me = o as THREE.Mesh;
        if (me.isMesh) me.material = new THREE.MeshStandardMaterial({ color: 0x0a0706, emissive: 0xff5a1c, emissiveIntensity: 0.25, roughness: 0.5 });
      });
      d.scale.setScalar(5);
      d.position.set(Math.sin(m.angle) * (R - 0.16), 1.48, Math.cos(m.angle) * (R - 0.16));
      d.rotation.y = m.angle + Math.PI;
      m.mesh = d;
      this.scene.add(d);
    }

    // Mainframes down both walls, one lone desk in the middle
    const frames: Placement[] = [];
    for (let i = 0; i < 13; i++) {
      const z = Z.room - 1.6 - i * 1.02;
      frames.push({ x: -7.5, y: DEEP, z, yaw: Math.PI / 2 }, { x: 7.5, y: DEEP, z, yaw: -Math.PI / 2 });
    }
    this.boxes.push(boxCollider(-7.4, -28, 1, 15, -5, 0), boxCollider(7.4, -28, 1, 15, -5, 0), boxCollider(0, -29, 1.7, 0.9, -5, -2.8));
    this.scene.add(propField(src, 'P_Mainframe', frames));
    frames.forEach((f, i) => {
      for (const k of [-0.21, 0.21]) {
        const r = propClone(src, 'P_Reel');
        const side = f.x < 0 ? 1 : -1;
        r.position.set(f.x + side * 0.37, DEEP + 1.48 + (i % 3) * 0.06, f.z + k);
        const holder = new THREE.Group();
        holder.position.copy(r.position);
        holder.rotation.y = f.yaw ?? 0;
        r.position.set(0, 0, 0);
        holder.add(r);
        this.reels.push(r);
        this.scene.add(holder);
      }
    });
    const desk = propClone(src, 'P_Desk');
    desk.position.set(0, DEEP, -29);
    const term = propClone(src, 'P_Terminal');
    term.position.set(0.05, DEEP + 0.75, -29.1);
    const chair = propClone(src, 'P_Chair');
    chair.position.set(-0.9, DEEP, -27.8);
    chair.rotation.y = 0.9;
    this.scene.add(desk, term, chair);

    // Tubes
    const tanks: Placement[] = [];
    for (let i = 0; i < 5; i++) {
      for (const sx of [-1, 1]) {
        const n = tanks.length;
        const x = sx * 4.1;
        const z = Z.hall - 4 - i * 5.4;
        tanks.push({ x, y: DEEP, z, yaw: n, scale: 1.15 });
        this.boxes.push(boxCollider(x, z, 2.1, 2.1, -5, 2));
        const mat = new THREE.MeshBasicMaterial({ color: 0x2f7fb0, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending });
        const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 4.0, 12), mat);
        fluid.position.set(x, DEEP + 2.5, z);
        this.tankGlow.push(mat);
        this.scene.add(fluid);
        // The last one on the left is wearing something
        if (i === 4 && sx === -1) this.twinInTank.group.position.set(x, DEEP + 1.25, z);
        else this.tanked.add(x, DEEP + 1.05 + (n % 3) * 0.12, z, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 0.95, 0.12);
      }
      const l = new THREE.PointLight(0x58b4ea, 13, 11, 1.4);
      l.position.set(0, DEEP + 3, Z.hall - 4 - i * 5.4);
      this.tankLights.push(l);
      this.scene.add(l);
    }
    this.twinInTank.group.rotation.y = Math.PI / 2;
    this.twinInTank.play('Idle', 0.12);
    this.scene.add(propField(src, 'P_Tank', tanks));
    this.tanked.build(false);

    const frame = propClone(src, 'P_Mirror');
    frame.position.set(0, DEEP, Z.mirror);
    frame.scale.set(2.45, 1.1, 1);
    const back = frame.clone(true);
    back.rotation.y = Math.PI;
    const plinth = propClone(src, 'P_Plinth');
    plinth.position.set(-3.1, DEEP, Z.mirror + 1.3);
    const plinth2 = plinth.clone(true);
    plinth2.position.z = Z.mirror - 1.3;
    this.scene.add(frame, back, plinth, plinth2);
    this.boxes.push(boxCollider(-3.1, Z.mirror + 1.3, 0.7, 0.7, -5, 0));
    this.ready = true;
  }

  private setupInteractables(): void {
    for (const m of this.memories) {
      this.interactables.push({
        id: `r_${m.id}`, label: 'E · TOUCH',
        position: new THREE.Vector3(Math.sin(m.angle) * (R - 0.3), 1.48, Math.cos(m.angle) * (R - 0.3)), radius: 2.2,
        enabled: () => !m.done && this.recall <= 0,
        onInteract: () => this.host.act(m.id),
      });
    }
    const glass = (): boolean => this.offered && !this.chosen;
    this.interactables.push(
      {
        id: 'r_term', label: 'E · READ SCREEN', position: new THREE.Vector3(0.05, DEEP + 1, -29.1), radius: 2.2,
        enabled: () => !this.logRead,
        onInteract: () => this.readLog(),
      },
      {
        id: 'r_home', label: 'E · TAKE ITS HAND', position: new THREE.Vector3(0.3, DEEP + 1.45, Z.mirror), radius: 2.5,
        enabled: glass,
        onInteract: () => this.choose('home'),
      },
      {
        id: 'r_photo', label: 'E · HOLD UP THE PHOTOGRAPHS', position: new THREE.Vector3(-3.1, DEEP + 1.2, Z.mirror + 1.3), radius: 2.3,
        enabled: () => glass() && this.host.evidence >= 5,
        onInteract: () => this.choose('photographs'),
      },
      {
        id: 'r_photo_no', label: 'NOT ENOUGH PHOTOGRAPHS OF HIM', position: new THREE.Vector3(-3.1, DEEP + 1.2, Z.mirror + 1.3), radius: 2.1,
        enabled: () => glass() && this.host.evidence < 5,
        onInteract: () => undefined,
      },
      {
        id: 'r_stay', label: 'E · STAY WITH THEM', position: new THREE.Vector3(0, DEEP + 1.5, Z.mirrorRoom - 3.6), radius: 3,
        enabled: glass,
        onInteract: () => this.choose('stay'),
      }
    );
  }

  // --------------------------------------------------------------------------------------------- level contract

  public override colliders(): BoxCollider[] {
    const list = [...this.boxes];
    if (this.doorOpen < 0.8) list.push(boxCollider(0, -R + 0.1, 3, 0.4, -1, 3));
    if (!this.severed) list.push(boxCollider(0, Z.hall, 2.7, 0.3, -5, 0));
    return list;
  }

  public override floorAt(_x: number, z: number): number {
    if (z > Z.door) return 0;
    if (z < Z.room) return DEEP;
    return (DEEP * (Z.door - z)) / (Z.door - Z.room);
  }

  public override constrain(_prev: THREE.Vector3, pos: THREE.Vector3): void {
    if (pos.z < -R * 0.97 || (this.doorOpen > 0.8 && pos.z < 0 && Math.abs(pos.x) < 1.1)) return;
    const r = Math.hypot(pos.x, pos.z);
    const max = R - 0.5;
    if (r > max) {
      pos.x *= max / r;
      pos.z *= max / r;
    }
  }

  public override stand(x: number, z: number): number | null {
    if (z > Z.door + 0.6) {
      const r = Math.hypot(x, z);
      return r < R - 0.6 && r > 1.3 ? 0 : null;
    }
    const half = z > Z.room ? 1 : z > Z.hall ? 6.4 : z > Z.mirrorRoom ? 2.6 : 4;
    return Math.abs(x) < half && z > Z.mirror + 0.6 ? this.floorAt(x, z) : null;
  }

  public override photo(): string | null {
    return this.host.player.pos.z < Z.mirrorRoom ? 'photo_mirror' : null;
  }

  public override enter(): void {
    this.host.voice.line('red_intro');
  }

  public override retry(): void {
    this.hits = 0;
    this.over = false;
    this.crowd.group.visible = false;
    this.crowdTimer = 0;
    this.host.player.pos.copy(this.spawnPos);
    this.host.player.yaw = 0;
  }

  private cue(key: string, line: string, interrupt = false): void {
    if (this.cues.has(key)) return;
    this.cues.add(key);
    this.host.voice.line(line, interrupt);
  }

  public override apply(action: string): void {
    const h = this.host;
    const i = this.memories.findIndex((m) => m.id === action);
    if (i >= 0 && !this.memories[i].done && this.recall <= 0) {
      this.memories[i].done = true;
      this.touched++;
      this.hits = 0;
      this.recall = 0.001;
      this.recallIndex = i;
      h.horror.holdBreath(9);
      h.audio.playSubDrop(1, 2);
      h.blackout(0.5);
      h.voice.line(this.memories[i].line, true);
      // A staircase, and everybody on it
      window.setTimeout(() => h.horror.knock(new THREE.Vector3(0, 1.4, -R), 5, 0.36), 1400);
      window.setTimeout(() => h.horror.knock(new THREE.Vector3(0, 1.4, -R), 9, 0.21), 4600);
    } else if (action === 'log_read' && !this.logRead) {
      this.logRead = true;
      h.voice.line('red_terminal', true);
      window.setTimeout(() => h.voice.line('red_contact'), 1200);
    }
  }

  private readLog(): void {
    const now = new Date();
    const t = (m: number): string => {
      const d = new Date(now.getTime() - m * 60000);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    this.host.openModal(() =>
      this.host.ui.showTerminal('SITUATION X-549', [
        { name: 'TUBE STATUS', body: 'TUBE 01-08 ........ OCCUPIED\nTUBE 09 ........... OCCUPIED\n                    (HARNESS, LANTERN, CAMERA)\nTUBE 10 ........... OCCUPIED\n\nHe came to make us Clean.\nWe asked Him how many.' },
        {
          name: 'EVACUATION LOG',
          body: `${t(94)}  SUBJECT THROUGH GLASS\n${t(71)}  37 ACCOUNTED FOR\n${t(52)}  CONTROL SAYS HE SOUNDS DIFFERENT\n${t(31)}  MIRROR HELD OPEN FOR RETURN\n${t(9)}  SUBJECT RETURNED TO ANNEX 093. QUIET.\n${t(0)}  SUBJECT IS READING THIS`,
        },
        { name: 'AGENT REPORT', body: 'I was told the mirror shows a man what he did.\nIt does not. It shows Him what a man did.\nThen He knows which shape to wear.\n\nIf it comes back instead of me, it will be calm.\nIt will say the right words.\nIt will not know about the tone.' },
        { name: 'FIRE PLAN', body: 'FLOOR 3 ........... 11 BEDS\nFLOOR 2 ........... 14 BEDS\nFLOOR 1 ........... 13 BEDS\n\nNIGHT WATCHMAN HOLDS THE KEY TO THE STREET DOOR.' },
      ], () => this.host.act('log_read'))
    );
  }

  // ------------------------------------------------------------------------------------------------- the frame

  public update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    const p = this.host.player.pos;
    this.rift.update(elapsed);
    this.rift.group.visible = p.z > Z.room;

    const open = this.touched >= 3 && this.recall <= 0;
    this.doorOpen = THREE.MathUtils.clamp(this.doorOpen + (open ? dt * 0.4 : 0), 0, 1);
    this.door.position.y = 1.35 - this.doorOpen * 2.75;
    if (open) this.cue('stairs', 'red_stairs');

    if (p.z > Z.door) this.updateDiscRoom(dt, elapsed);
    else {
      this.crowd.group.visible = false;
      if (p.z > Z.hall) this.updateComputers(dt);
      else if (p.z > Z.mirrorRoom) this.updateTanks(dt, elapsed);
      else this.updateMirror(dt, elapsed);
    }
    this.reels.forEach((r, i) => (r.rotation.z += this.severed ? 0 : dt * (i % 2 ? 1.6 : 2.3) * (i % 5 === 0 ? -1 : 1)));
    this.wordTimer -= dt;
    if (this.wordTimer <= 0) {
      this.wordTimer = 0.9;
      this.word++;
      this.paintScreens();
    }
    const hall = this.severed ? 1 : 0;
    this.hallDoor.position.y = THREE.MathUtils.lerp(this.hallDoor.position.y, DEEP + 1.35 - hall * 2.8, Math.min(1, dt * 1.1));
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
    this.objective = this.recall > 0 ? '' : this.touched < 3 ? (this.touched ? 'TOUCH THE DARK ONES' : 'KEEP OUT OF THE LIGHT') : 'DOWN';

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
      // Beam plane runs along +X; bearing a is measured from +Z toward +X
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
      if (mat instanceof THREE.MeshStandardMaterial) mat.emissiveIntensity = m.done ? 0 : 0.35 + Math.sin(elapsed * 2.4 + m.angle) * 0.25;
    }

    if (this.crowdTimer > 0) {
      this.crowdTimer -= dt;
      this.crowd.update(h.camera.position, elapsed);
      this.crowd.material.uniforms.uReveal.value = Math.min(1, this.crowdTimer * 1.4);
      if (this.crowdTimer <= 0) this.crowd.group.visible = false;
    }
    this.dread = THREE.MathUtils.lerp(this.dread, 0.25 + (this.hits / HIT_LIMIT) * 0.7, dt * 2);
  }

  /** The light goes over you, and for a second you can see who else is in the room. */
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
      window.setTimeout(() => {
        // Touching a disc at the last instant still saves you
        if (this.hits >= HIT_LIMIT) h.taken();
        else this.over = false;
      }, 1100);
    }
  }

  /** The room stops. There is a fire behind the discs, and the thirty-seven are queuing for a door you locked. */
  private updateRecall(dt: number, elapsed: number): void {
    const h = this.host;
    const total = this.recallIndex === 2 ? 11.5 : 8;
    const t0 = this.recall;
    this.recall += dt;
    this.dread = 0.9;
    this.beams.forEach((b) => ((b.material as THREE.ShaderMaterial).uniforms.uPower.value = 0));
    this.pillarLight.intensity = 0.6;
    this.pillarMat.color.setRGB(0.2, 0.05, 0.02);
    this.ember.intensity = 17 + Math.sin(elapsed * 17) * 4 + Math.sin(elapsed * 29) * 3;
    this.ember.position.set(Math.sin(elapsed * 3) * 0.6, 1.4 + Math.sin(elapsed * 11) * 0.3, -2);
    if (t0 <= 0.001) {
      // A line for the street door
      this.crowd.members.forEach((m, i) => {
        const row = Math.floor(i / 3);
        m.x = ((i % 3) - 1) * 0.72 + Math.sin(i * 5.1) * 0.12;
        m.z = -7.6 + row * 0.78;
        if (Math.hypot(m.x, m.z) < 1.2) m.x += m.x < 0 ? -1.2 : 1.2;
        m.yaw = Math.PI;
      });
      this.crowd.group.visible = true;
      this.crowd.material.uniforms.uReveal.value = 1;
      this.crowd.turnRate = 0;
      this.crowd.headLead = 0;
    }
    // Then they all realise who is standing behind them
    if (t0 < total - 2.6 && this.recall >= total - 2.6) {
      this.crowd.turnRate = 0.16;
      this.crowd.headLead = 1;
      h.horror.stinger(0.9, 2);
      h.glitch(0.5);
    }
    this.crowd.update(h.camera.position, elapsed);
    if (this.recall > total) {
      this.recall = 0;
      this.crowd.group.visible = false;
      this.crowd.turnRate = 0.03;
      h.blackout(0.45);
      if (this.touched === 3) {
        h.shake(0.04);
        h.audio.playSubterraneanGroan(4);
      }
    }
  }

  private updateComputers(dt: number): void {
    this.space = 'concrete';
    const p = this.host.player.pos;
    this.dread = THREE.MathUtils.lerp(this.dread, this.severed ? 0.5 : 0.28, dt);
    this.objective = this.severed ? 'GO ON' : this.logRead ? '' : p.z < Z.room ? 'THE SCREEN' : 'DOWN';
    if (p.z < Z.room - 1) this.cue('room', 'red_room');
    if (this.logRead && !this.severed) {
      const line = this.host.voice.current;
      if (line === 'red_contact') this.cues.add('contact');
      if (this.cues.has('contact') && line !== 'red_contact') {
        // That was the last thing Control ever says to you
        this.severed = true;
        this.word = 0;
        this.host.glitch(1);
        this.host.blackout(0.6);
        this.host.horror.holdBreath(6);
        this.host.audio.playSubDrop(1, 2.4);
        this.paintScreens();
      }
    }
    this.readout = this.severed ? 'NO CARRIER' : 'LINK 4%';
    this.readoutWarn = true;
  }

  private updateTanks(dt: number, elapsed: number): void {
    const p = this.host.player.pos;
    this.space = 'chamber';
    this.readout = 'NO CARRIER';
    this.readoutWarn = true;
    this.objective = '';
    this.dread = THREE.MathUtils.lerp(this.dread, 0.6, dt * 0.6);
    this.tanked.headLead = 1;
    this.tanked.turnRate = 0;
    this.tanked.update(this.host.camera.position, elapsed);
    this.twinInTank.group.position.y = DEEP + 1.25 + Math.sin(elapsed * 0.7) * 0.07;
    this.twinInTank.update(dt);
    // Each pair goes out as you pass it
    this.tankLights.forEach((l, i) => {
      const passed = p.z < l.position.z - 2.2 && i < 4;
      const want = passed ? 0 : 13;
      if (passed && l.intensity > 12) {
        void this.host.audio.playOneShot('sfx_switch', { volume: 0.5, rate: 0.55, position: l.position });
        l.intensity = 11.9;
      }
      l.intensity = THREE.MathUtils.lerp(l.intensity, want, Math.min(1, dt * 7));
      const o = 0.04 + (l.intensity / 13) * 0.3;
      if (this.tankGlow[i * 2]) this.tankGlow[i * 2].opacity = o;
      if (this.tankGlow[i * 2 + 1]) this.tankGlow[i * 2 + 1].opacity = o;
    });
    if (p.z < Z.hall - 21.5) this.cue('tanks', 'red_tanks');
  }

  private updateMirror(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const ref = this.reflection;
    this.space = 'annex';
    this.readout = 'NO CARRIER';
    this.readoutWarn = true;
    this.objective = '';
    ref.group.visible = true;
    const near = p.pos.z - Z.mirror;

    if (this.mimic) {
      // It is always a little late. The nearer you get, the later it is.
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
      // Or you did not, for a long time, and it got tired of waiting.
      if ((this.glassTime > 2.6 && p.speed > 0.4) || this.glassTime > 5) {
        // You moved. It did not.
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
      const to = new THREE.Vector3(THREE.MathUtils.clamp(p.pos.x, -1.6, 1.6) + 0.1, DEEP, Z.mirror - 0.62);
      if (t > 1.8 && t < 2.6) ref.headTurn.z = THREE.MathUtils.lerp(ref.headTurn.z, 0.5, dt * 5);
      if (past(2.6)) {
        ref.frozen = false;
        ref.play('Walk', 0.55);
        h.horror.stinger(0.6, 2.2);
      }
      if (t > 2.6) {
        const d = g.position.distanceTo(to);
        if (d > 0.08) g.position.addScaledVector(to.clone().sub(g.position).normalize(), Math.min(d, dt * 0.95));
        if (d < 0.2) {
          ref.play('Idle', 0.2);
          ref.reach = Math.min(1, ref.reach + dt * 0.8);
        }
        let turn = wrap(Math.atan2(p.pos.x - g.position.x, p.pos.z - g.position.z) - g.rotation.y);
        g.rotation.y += turn * Math.min(1, dt * 3);
        turn = 0;
      }
      if (past(5.2)) h.voice.line('red_mirror', true);
      if (past(8.5)) {
        this.family.group.visible = true;
        this.mirrorFamily.group.visible = true;
        h.blackout(0.22);
      }
      if (past(13)) {
        h.voice.line('red_mirror_2');
        this.offered = true;
      }
      if (this.offered) this.objective = '';
      if (this.family.group.visible) {
        this.family.update(h.camera.position, elapsed);
        this.mirrorFamily.update(new THREE.Vector3(p.pos.x, DEEP + 1.6, 2 * Z.mirror - p.pos.z), elapsed);
      }
      if (this.chosen) this.resolve(dt);
    }
    this.dread = THREE.MathUtils.lerp(this.dread, this.mimic ? 0.45 : 0.85, dt);
    ref.update(dt);
  }

  private resolveTimer = 0;

  private choose(c: Choice): void {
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
      // They make room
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
      if ((this.cues.has('seen') && line !== 'red_photo_ctrl') || t > 22) {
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
    this.host.leave(ending);
  }
}
