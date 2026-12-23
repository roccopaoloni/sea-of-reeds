import * as THREE from 'three';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { Crawler } from './crawler';
import { Figure } from './figure';
import { LevelHost, LevelWorld, Rift, loadProps, propClone, slab, speckle, surface, swatch } from './level';
import { ReedField } from './reedField';
import { WatcherCrowd } from './watchers';

export type EndingId = 'unclean' | 'lost' | 'clean';
/** How long each one runs, so that a lobby with different endings can go home together. */
export const ENDING_SEC: Record<EndingId, number> = { unclean: 37, lost: 26.5, clean: 28.5 };

/** What is left after Red. You can turn your head. That is all you can do. */
export class EndingWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3();
  private t = 0;
  private fog: THREE.FogExp2;
  private lamp = new THREE.PointLight(0xffdca8, 0, 12, 1.4);
  private reeds: ReedField | null = null;
  private crowd: WatcherCrowd | null = null;
  private people: Figure[] = [];
  private shots = 0;
  private muzzle = new THREE.PointLight(0xffc070, 0, 9, 1.6);
  private muzzleSprite: THREE.Sprite | null = null;
  private muzzleSpriteTimer = 0;
  private guardRecoil: [number, number] = [0, 0];
  private walker: Figure | null = null;
  private walkerLamp = new THREE.PointLight(0xffc878, 9, 12, 1.5);
  private lostRift: Rift | null = null;
  private horizonGiant: Crawler | null = null;
  private dial: THREE.PointLight | null = null;
  private stood = 0;
  private done = false;
  private disposed = false;

  constructor(host: LevelHost, public readonly ending: EndingId) {
    super(host);
    this.locked = true;
    this.hush = true;
    this.objective = '';
    this.fog = new THREE.FogExp2(0x0a0908, 0.05);
    this.scene.fog = this.fog;
    this.scene.add(this.lamp, this.muzzle);
    if (ending === 'unclean') this.buildDebrief();
    else if (ending === 'lost') this.buildPlains();
    else this.buildShattered();
    this.scene.background = this.fog.color.clone();
  }

  private buildDebrief(): void {
    this.label = 'DEBRIEF · ANNEX 093';
    this.space = 'annex';
    this.eyeHeight = 1.12;
    const wall = surface(swatch(64, 64, 41, (c, w, h, r) => {
      speckle('#6b6a60', ['#5b5a51', '#7a796e'], 0.8)(c, w, h, r);
      c.fillStyle = '#3f4a44';
      c.fillRect(0, 38, w, 26);
      c.fillStyle = '#23211d';
      c.fillRect(0, 37, w, 1);
    }));
    const floor = surface(swatch(32, 32, 42, speckle('#4d4a44', ['#3d3a35', '#5d5a53'], 0.9)));
    const s = this.scene;
    // Extend floor, ceiling, and side walls across BOTH the debrief room (Z=+3.5..-3.5) and Control's booth (Z=-3.5..-6.5)!
    s.add(slab(floor, 0, -0.1, -1.5, 6, 0.2, 10.2, 1.5), slab(wall, 0, 2.9, -1.5, 6, 0.2, 10.2, 2.8));
    s.add(
      slab(wall, -3, 1.4, -1.5, 0.2, 2.8, 10.2, 2.8),
      slab(wall, 3, 1.4, -1.5, 0.2, 2.8, 10.2, 2.8),
      slab(wall, 0, 1.4, 3.5, 6, 2.8, 0.2, 2.8)
    );
    // The observation window, and Control's side of it
    s.add(slab(wall, 0, 0.5, -3.5, 6, 1, 0.2, 2.8), slab(wall, 0, 2.5, -3.5, 6, 0.7, 0.2, 2.8));
    s.add(slab(wall, -2.4, 1.6, -3.5, 1.2, 1.3, 0.2, 2.8), slab(wall, 2.4, 1.6, -3.5, 1.2, 1.3, 0.2, 2.8));
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 1.2),
      new THREE.MeshBasicMaterial({ color: 0x4a5a58, transparent: true, opacity: 0.22, depthWrite: false })
    );
    glass.position.set(0, 1.58, -3.42);
    s.add(glass, slab(wall, 0, 1.4, -6.4, 6, 2.8, 0.2, 2.8));
    s.add(new THREE.HemisphereLight(0x8f9488, 0x1d1b17, 0.35));
    this.lamp.position.set(0, 2.35, -0.6);
    this.lamp.intensity = 12;
    const booth = new THREE.PointLight(0x9fd0b0, 3, 6, 1.5);
    booth.position.set(0.9, 1.3, -5);
    s.add(booth);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.2, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0x2c3a33, side: THREE.DoubleSide }));
    shade.position.set(0, 2.45, -0.6);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x222422, roughness: 0.7, metalness: 0.45 });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6), stemMat);
    stem.position.set(0, 2.66, -0.6);
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.04, 8), stemMat);
    canopy.position.set(0, 2.80, -0.6);
    // Wall-mounted reel-to-reel recorder cabinet body behind the tape reel at (1.3, 1.5, -3.36)
    const recMat = new THREE.MeshStandardMaterial({ color: 0x282a26, roughness: 0.72, metalness: 0.35 });
    const recBody = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.18), recMat);
    recBody.position.set(1.3, 1.44, -3.41);
    const recFace = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.22), new THREE.MeshStandardMaterial({ color: 0x161816, roughness: 0.5 }));
    recFace.position.set(1.3, 1.24, -3.315);
    const recLed = new THREE.Mesh(new THREE.CircleGeometry(0.018, 8), new THREE.MeshBasicMaterial({ color: 0xe84228 }));
    recLed.position.set(1.46, 1.22, -3.31);
    s.add(shade, stem, canopy, recBody, recFace, recLed);

    // Additive radial muzzle-flash sprite for the 11 shots
    const mfCanvas = document.createElement('canvas');
    mfCanvas.width = 64;
    mfCanvas.height = 64;
    const mctx = mfCanvas.getContext('2d')!;
    const mg = mctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    mg.addColorStop(0, 'rgba(255,250,220,1)');
    mg.addColorStop(0.28, 'rgba(255,195,95,0.88)');
    mg.addColorStop(0.65, 'rgba(235,105,30,0.32)');
    mg.addColorStop(1, 'rgba(200,60,10,0)');
    mctx.fillStyle = mg;
    mctx.fillRect(0, 0, 64, 64);
    const mfTex = new THREE.CanvasTexture(mfCanvas);
    this.muzzleSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: mfTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
    );
    this.muzzleSprite.scale.set(0.72, 0.72, 1);
    this.muzzleSprite.visible = false;
    s.add(this.muzzleSprite);

    ps1ifyStatic(s);
    for (const x of [-1.5, 1.5]) {
      const g = new Figure('./models/violet_escort.glb', { hide: ['ShoulderCam', 'CamLens', 'CamREC'] });
      g.group.position.set(x, 0, -2.55);
      g.group.rotation.y = -x * 0.28;
      this.people.push(g);
      s.add(g.group);
    }
    // Control behind the smoked observation glass: keep PAC_MaskHood darkened to deep shadow silhouette (never hide 'Mask' which deletes the whole head!)
    const control = new Figure('./models/player.glb', {
      hide: ['Pack', 'Bedroll', 'Rope', 'Lantern', 'HeldDisc', 'Canteen', 'MaskSnout', 'Eye', 'Voice', 'WatchCap', 'CapCuff', 'Filter', 'Hose', 'Headlamp', 'Harn', 'Shoulder', 'Frame', 'Whip', 'EyeGasket', 'LampStrap', 'Cam'],
      tint: { MaskHood: 0x0e0f0e },
      glow: 0,
    });
    control.group.position.set(0.2, 0, -4.7);
    this.people.push(control);
    s.add(control.group);
    void loadProps().then((src) => {
      if (this.disposed) return;
      const desk = propClone(src, 'P_Desk');
      desk.position.set(0, 0, -1.25);
      const disc = propClone(src, 'P_Disc');
      disc.position.set(0.25, 0.77, -1.2);
      disc.rotation.x = -Math.PI / 2;
      disc.scale.setScalar(1.4);
      const phone = propClone(src, 'P_Phone');
      phone.position.set(-0.52, 0.752, -1.3);
      const reel = propClone(src, 'P_Reel');
      reel.position.set(1.3, 1.5, -3.36);
      s.add(desk, disc, phone, reel);
      this.reel = reel;
    });
  }

  private reel: THREE.Object3D | null = null;

  private buildPlains(): void {
    this.label = 'SCP-093 // BLUE TEST · 1974';
    this.space = 'plains';
    this.outdoors = true;
    this.grade = [1, 0, 0];
    this.fog.color.setHex(0x0d1a26);
    this.fog.density = 0.022;
    this.scene.add(new THREE.HemisphereLight(0x5b7f9c, 0x10171a, 0.85));
    const tex = swatch(64, 64, 43, speckle('#2a2f24', ['#1f241b', '#3a4030'], 1.2));
    tex.repeat.set(50, 50);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), surface(tex));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    // Dusk-blue horizon sky dome so the plains feel vast and haunted instead of flat void
    const skyTex = swatch(16, 64, 46, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#050b12');
      g.addColorStop(0.55, '#132436');
      g.addColorStop(0.85, '#1b3145');
      g.addColorStop(1, '#0d1a26');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    });
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(95, 16, 10),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(sky);

    // Distant faceless Unclean silhouette crawling slowly far across the misty dusk horizon (menacing scale, not broadside cutout!)
    this.horizonGiant = new Crawler(this.fog.color, -1.5, 0.72, this.fog.density * 0.9);
    this.horizonGiant.group.position.set(-48, -1.5, -74);
    this.horizonGiant.group.rotation.y = Math.PI * 0.36;
    this.horizonGiant.mode = 'crawl';
    this.scene.add(this.horizonGiant.group);
    ps1ifyStatic(this.scene);
    this.reeds = new ReedField({
      count: 4200, minX: -42, maxX: 42, minZ: -60, maxZ: 14,
      heightAt: () => 0,
      density: (x, z) => (Math.abs(x) < 1.5 && z < -2 ? 0 : Math.abs(z) < 1.6 ? 0.18 : z > -7 ? 0.55 : 1),
      tint: new THREE.Color(0x9aa694),
      fogColor: this.fog.color,
      fogDensity: this.fog.density,
    });
    this.scene.add(this.reeds.mesh);
    // Visible glowing blue mirror rift & steel tether cable along the plains!
    this.lostRift = new Rift(0x4ea0e8);
    this.lostRift.group.position.set(0, 0, -40);
    this.scene.add(this.lostRift.group);
    const cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 42, 6),
      new THREE.MeshStandardMaterial({ color: 0x62707a, metalness: 0.6, roughness: 0.4 })
    );
    cable.rotation.x = Math.PI / 2;
    cable.position.set(0, 0.04, -20);
    this.scene.add(cable);

    this.crowd = new WatcherCrowd({ farFadeStart: 60, farFadeEnd: 120 });
    this.crowd.turnRate = 0;
    this.crowd.headLead = 0;
    // Curve the 37 Watchers into a subtle forward-sweeping crescent framing peripheral vision!
    for (let i = 0; i < 37; i++) {
      const k = i < 18 ? -(i + 1) : i - 17;
      const ak = Math.abs(k);
      const cz = -Math.pow(ak, 1.32) * 0.14 + Math.sin(i * 2.3) * 0.18;
      this.crowd.add(k * 0.88, 0, cz, Math.PI, 0.97, ((i * 5) % 5 - 2) * 0.04);
    }
    this.crowd.build(false);
    this.scene.add(this.crowd.group);
    // Start incoming subject just ahead of our line walking AWAY down the cable (-Z) so we + 37 Watchers are genuinely BEHIND them!
    this.walker = new Figure('./models/player.glb', { glow: 0.5 });
    this.walker.group.position.set(0, 0, -5.5);
    this.walker.group.rotation.y = Math.PI;
    this.walker.play('Walk', 0.8);
    this.scene.add(this.walker.group, this.walkerLamp);
  }

  private buildShattered(): void {
    this.label = 'NO SIGNAL';
    this.space = 'chamber';
    this.fog.color.setHex(0x070303);
    this.fog.density = 0.075;
    this.eyeHeight = 0.95;
    const wall = surface(swatch(64, 64, 44, speckle('#4a4340', ['#3a3431', '#59524e'], 0.9)));
    const s = this.scene;
    s.add(slab(wall, 0, -0.1, 0, 9, 0.2, 12, 1.6), slab(wall, 0, 3.3, 0, 9, 0.2, 12, 2));
    for (const x of [-4.5, 4.5]) s.add(slab(wall, x, 1.6, 0, 0.2, 3.4, 12, 2));
    s.add(slab(wall, 0, 1.6, -2.7, 9, 3.4, 0.2, 2), slab(wall, 0, 1.6, 6, 9, 3.4, 0.2, 2));
    s.add(new THREE.HemisphereLight(0x5a3a30, 0x0a0505, 0.25));
    const black = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.7), new THREE.MeshBasicMaterial({ color: 0x020202 }));
    black.position.set(0, 1.35, -2.58);
    s.add(black);
    // Dark riveted steel mirror frame around the blown-out 4.4m x 2.7m aperture
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.72, metalness: 0.55 });
    s.add(
      slab(frameMat, 0, 2.74, -2.55, 4.62, 0.1, 0.14, 1),
      slab(frameMat, 0, 0.03, -2.55, 4.62, 0.08, 0.14, 1),
      slab(frameMat, -2.24, 1.38, -2.55, 0.1, 2.76, 0.14, 1),
      slab(frameMat, 2.24, 1.38, -2.55, 0.1, 2.76, 0.14, 1)
    );
    // What is left of the glass: razor-sharp jagged scalene silvered-glass shards (readable silvered reflections without 0.88 black metalness!)
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0x98aeb8,
      emissive: 0x1e2c34,
      emissiveIntensity: 0.34,
      roughness: 0.24,
      metalness: 0.32,
      side: THREE.DoubleSide,
    });
    const makeJaggedShardGeo = (seed: number, len: number, width: number): THREE.BufferGeometry => {
      const geo = new THREE.BufferGeometry();
      const skew = (((seed * 73) % 100) / 100 - 0.5) * width * 0.9;
      const midW = width * (0.35 + ((seed * 31) % 10) * 0.04);
      const midL = len * (0.45 + ((seed * 19) % 10) * 0.03);
      // Irregular 4-vertex jagged splinter tapering to a sharp needle point
      const verts = new Float32Array([
        0, -width * 0.48, 0,
        midL, -midW * 0.35, 0.004,
        len, skew, 0,
        0, -width * 0.48, 0,
        len, skew, 0,
        midL * 0.72, width * 0.52, -0.003,
      ]);
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      return geo;
    };
    const perimeterSpots: Array<[number, number, number]> = [
      // Top edge (y = 2.69, jabbing downward)
      [-1.88, 2.69, -Math.PI * 0.5 + 0.09], [-1.32, 2.69, -Math.PI * 0.5 - 0.06], [-0.68, 2.69, -Math.PI * 0.5 + 0.04],
      [-0.08, 2.69, -Math.PI * 0.5 - 0.08], [0.58, 2.69, -Math.PI * 0.5 + 0.05], [1.24, 2.69, -Math.PI * 0.5 - 0.07],
      [1.82, 2.69, -Math.PI * 0.5 + 0.06],
      // Left edge (x = -2.19, jabbing right)
      [-2.19, 2.32, 0.11], [-2.19, 1.78, -0.08], [-2.19, 1.24, 0.06], [-2.19, 0.68, -0.10], [-2.19, 0.25, 0.07],
      // Right edge (x = +2.19, jabbing left)
      [2.19, 2.28, Math.PI - 0.09], [2.19, 1.72, Math.PI + 0.08], [2.19, 1.14, Math.PI - 0.06], [2.19, 0.58, Math.PI + 0.11],
      // Bottom sill (y = 0.06, jagged teeth upward)
      [-1.45, 0.06, Math.PI * 0.5 - 0.08], [-0.42, 0.06, Math.PI * 0.5 + 0.07], [0.64, 0.06, Math.PI * 0.5 - 0.05], [1.56, 0.06, Math.PI * 0.5 + 0.09],
    ];
    for (let i = 0; i < 48; i++) {
      if (i < perimeterSpots.length) {
        const [sx, sy, rot] = perimeterSpots[i];
        const len = 0.18 + ((i * 37) % 11) * 0.036;
        const wid = 0.055 + ((i * 23) % 7) * 0.014;
        const m = new THREE.Mesh(makeJaggedShardGeo(i + 1, len, wid), shardMat);
        m.position.set(sx, sy, -2.545 + (i % 3) * 0.004);
        m.rotation.z = rot;
        s.add(m);
      } else {
        const len = 0.07 + ((i * 41) % 9) * 0.022;
        const wid = 0.03 + ((i * 17) % 6) * 0.011;
        const m = new THREE.Mesh(makeJaggedShardGeo(i + 3, len, wid), shardMat);
        m.position.set(Math.sin(i * 7.7) * 2.25, 0.018, -2.35 + ((i * 13) % 19) * 0.11);
        m.rotation.set(-Math.PI / 2, 0, i * 1.37);
        s.add(m);
      }
    }
    this.lamp.position.set(0.6, 0.35, -1.1);
    this.lamp.intensity = 9;
    // Cold moonlight-blue rim grazing the shattered mirror frame & jagged glass teeth
    const frameRim = new THREE.PointLight(0x88b4cc, 2.2, 6.5, 1.6);
    frameRim.position.set(-0.2, 2.25, -2.05);
    s.add(frameRim);
    this.dial = new THREE.PointLight(0xd99242, 1.8, 3.2, 1.6);
    this.dial.position.set(-0.75, 0.32, -1.32);
    s.add(this.dial);
    // Detailed low-poly 1974 Foundation field transceiver (replaces crude yellow box!)
    const radioGrp = new THREE.Group();
    radioGrp.position.set(-0.75, 0, -1.5);
    radioGrp.rotation.y = 0.28;
    const caseMat = surface(swatch(32, 32, 45, speckle('#32372c', ['#242820', '#414739'], 0.9)), { roughness: 0.82, metalness: 0.18 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x181a17, roughness: 0.72, metalness: 0.32 });
    const grilleMat = surface(swatch(16, 16, 47, (c, w, h) => {
      c.fillStyle = '#1c2019';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#0d0f0c';
      for (let y = 2; y < h; y += 3) c.fillRect(1, y, w - 2, 1);
    }), { roughness: 0.85 });
    const dialTex = swatch(64, 24, 48, (c, w, h) => {
      c.fillStyle = '#241808';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#d4903e';
      c.fillRect(3, 4, w - 6, h - 8);
      c.fillStyle = '#2e1a08';
      for (let x = 7; x < w - 7; x += 5) c.fillRect(x, 6, 1, h - 12);
      c.fillStyle = '#b82818';
      c.fillRect(36, 4, 2, h - 8);
    });
    const dialMat = new THREE.MeshBasicMaterial({ map: dialTex });
    radioGrp.add(
      slab(caseMat, 0, 0.14, 0, 0.38, 0.28, 0.18, 0.4),
      slab(trimMat, 0, 0.285, 0, 0.40, 0.025, 0.20, 0.4),
      slab(trimMat, 0, 0.015, 0, 0.40, 0.03, 0.20, 0.4),
      slab(grilleMat, -0.075, 0.11, 0.092, 0.17, 0.14, 0.01, 0.3)
    );
    const dialFace = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.055), dialMat);
    dialFace.position.set(0.05, 0.215, 0.092);
    radioGrp.add(dialFace);
    for (const ky of [0.135, 0.075]) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.024, 8), trimMat);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(0.11, ky, 0.098);
      radioGrp.add(knob);
    }
    const handleL = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.06, 0.022), trimMat);
    handleL.position.set(-0.14, 0.31, 0);
    const handleR = handleL.clone();
    handleR.position.x = 0.14;
    const handleTop = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.022, 0.024), trimMat);
    handleTop.position.set(0, 0.335, 0);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.62, 6), trimMat);
    antenna.position.set(-0.15, 0.58, -0.05);
    antenna.rotation.z = 0.08;
    radioGrp.add(handleL, handleR, handleTop, antenna);
    s.add(radioGrp);
    ps1ifyStatic(s);
    this.crowd = new WatcherCrowd({ farFadeStart: 20, farFadeEnd: 40 });
    for (let i = 0; i < 37; i++) {
      const row = Math.floor(i / 9);
      this.crowd.add(-4 + (i % 9) + (row % 2) * 0.3, 0, 5.2 - row * 0.8, Math.PI, 0.97, ((i * 5) % 5 - 2) * 0.05);
    }
    this.crowd.build();
    this.crowd.group.visible = false;
    s.add(this.crowd.group);
  }

  public override enter(): void {
    const h = this.host;
    h.rig.setPistolDrawn(false);
    h.rig.setLanternOn(false);
    h.player.yaw = 0;
    h.player.pitch = this.ending === 'clean' ? -0.12 : 0;
    if (this.ending === 'lost') h.player.pos.set(0, 0, 0);
  }

  public override stand(): number | null {
    return null;
  }

  public update(dt: number, elapsed: number): void {
    const t0 = this.t;
    this.t += dt;
    const t = this.t;
    const past = (a: number): boolean => t0 < a && t >= a;
    const p = this.host.player;
    for (const f of this.people) f.update(dt);
    if (this.ending === 'unclean') this.unclean(dt, elapsed, past);
    else if (this.ending === 'lost') this.lost(dt, elapsed, past);
    else this.clean(dt, elapsed, past);
    p.pitch = THREE.MathUtils.clamp(p.pitch, -0.9, 0.7);
  }

  private end(): void {
    if (this.done) return;
    this.done = true;
    this.host.leave(this.ending);
  }

  private unclean(dt: number, elapsed: number, past: (a: number) => boolean): void {
    const h = this.host;
    const p = h.player;
    this.dread = 0.25;
    this.readout = 'PULSE 72';
    if (this.reel) this.reel.rotation.z += dt * 1.4;
    const away = Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw));
    if (Math.abs(away) > 0.9) p.yaw = Math.sign(away) * 0.9;
    if (past(1.6)) h.voice.line('end_unclean_1', true);
    if (past(10.4)) h.voice.line('end_unclean_2');
    if (past(15.6)) {
      // The line that has no tone — spoken in Control's own exact voice through the debrief intercom!
      h.horror.holdBreath(9);
      h.voice.line('end_unclean_3', true);
    }
    if (past(18.6)) h.voice.line('end_unclean_4', true);
    const aim = THREE.MathUtils.smoothstep(this.t, 18.6, 20.6);
    this.guardRecoil[0] = Math.max(0, this.guardRecoil[0] - dt * 6.5);
    this.guardRecoil[1] = Math.max(0, this.guardRecoil[1] - dt * 6.5);
    this.people.slice(0, 2).forEach((g, idx) => {
      g.reach = aim * 0.72 + this.guardRecoil[idx] * 0.28;
      // Subtle shoulder/chest kickback on each shot so guards feel physically anchored to the muzzle flash
      g.group.rotation.x = -this.guardRecoil[idx] * 0.07;
      const want = Math.atan2(p.pos.x - g.group.position.x, p.pos.z - g.group.position.z);
      g.group.rotation.y = THREE.MathUtils.lerp(g.group.rotation.y, want, dt * 3);
      // Once you stand back up leaking Tears ichor, the guards step backwards in terror using Walk(-0.85)!
      if (this.t > 28.4) {
        const tz = -3.1;
        const tx = idx === 0 ? -2.25 : 2.25;
        const distLeft = Math.hypot(tx - g.group.position.x, tz - g.group.position.z);
        g.group.position.z = THREE.MathUtils.lerp(g.group.position.z, tz, dt * 1.2);
        g.group.position.x = THREE.MathUtils.lerp(g.group.position.x, tx, dt * 1.2);
        g.play(distLeft > 0.08 ? 'Walk' : 'Idle', distLeft > 0.08 ? -0.85 : 1);
      } else {
        g.play('Idle', 1);
      }
    });
    // Control steps back from the observation glass in horror using Walk(-0.85)!
    if (this.people[2]) {
      if (this.t > 28.4) {
        const ctrlLeft = Math.abs(-5.6 - this.people[2].group.position.z);
        this.people[2].group.position.z = THREE.MathUtils.lerp(this.people[2].group.position.z, -5.6, dt * 0.9);
        this.people[2].play(ctrlLeft > 0.08 ? 'Walk' : 'Idle', ctrlLeft > 0.08 ? -0.85 : 1);
      } else {
        this.people[2].play('Idle', 1);
      }
    }
    if (aim > 0) this.dread = 0.6;
    this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 260);
    if (this.muzzleSpriteTimer > 0) {
      this.muzzleSpriteTimer = Math.max(0, this.muzzleSpriteTimer - dt);
      if (this.muzzleSprite) {
        this.muzzleSprite.visible = this.muzzleSpriteTimer > 0;
        const s = 0.55 + (this.muzzleSpriteTimer / 0.07) * 0.35;
        this.muzzleSprite.scale.set(s, s, 1);
      }
    }
    if (this.t > 23.4 && this.shots < 11) {
      const due = 23.4 + this.shots * 0.21 + (this.shots > 5 ? 0.5 : 0);
      if (this.t > due) {
        this.shots++;
        const shooterIdx = this.shots % 2;
        const g = this.people[shooterIdx].group.position;
        this.guardRecoil[shooterIdx] = 1.0;
        this.muzzle.position.set(g.x * 0.82, 1.38, g.z + 0.72);
        this.muzzle.intensity = 40;
        if (this.muzzleSprite) {
          this.muzzleSprite.position.copy(this.muzzle.position);
          this.muzzleSprite.visible = true;
          this.muzzleSpriteTimer = 0.07;
        }
        h.audio.playGunshot(this.muzzle.position);
        h.horror.earRing(0.55, 2.2);
        h.shake(0.05);
        h.flash(0.28);
        p.pitch += 0.025;
        // Canon Red Test payoff: you leak green-brown Tears fluid instead of blood!
        this.ichor = Math.min(0.88, this.ichor + 0.085);
        if (this.shots === 7) this.lamp.intensity = 0;
      }
    }
    if (past(27.2)) {
      h.horror.holdBreath(10);
      h.blackout(0.9);
    }
    if (this.t > 28.2) {
      // You do not fall. You stand up unnaturally tall.
      this.stood = Math.min(1, this.stood + dt * 0.34);
      p.pitch = THREE.MathUtils.lerp(p.pitch, -0.24, dt * 1.6);
      this.eyeHeight = 1.12 + THREE.MathUtils.smoothstep(this.stood, 0, 1) * 1.05;
      this.lamp.intensity = Math.sin(elapsed * 31) * Math.sin(elapsed * 7) > 0.1 ? 8 : 1;
      this.lamp.color.setHex(0xff7a55);
      this.dread = 0.92;
      this.stamp = 'CLEAN';
    }
    if (past(33)) h.horror.hymn({ power: 2, slow: 1, detune: -500 });
    if (past(36)) h.blackout(3);
    if (this.t > 37) this.end();
  }

  private lost(dt: number, elapsed: number, past: (a: number) => boolean): void {
    const h = this.host;
    const p = h.player;
    this.reeds?.update(elapsed, this.fog.color, this.fog.density);
    this.lostRift?.update(elapsed);
    this.crowd?.update(new THREE.Vector3(0, 1.4, -60), elapsed);
    if (this.horizonGiant) {
      this.horizonGiant.group.position.x += dt * 0.72;
      this.horizonGiant.phase += dt * 0.85;
      this.horizonGiant.update(elapsed);
    }
    this.dread = 0.18;
    this.readout = '';
    const w = this.walker!;
    const z = w.group.position.z;
    if (past(3.2)) h.voice.line('end_lost_1', true);
    // Next subject walks NORTH along the cable away from our line of 38 people until Control stops them!
    const stopAt = -24.5;
    if (z > stopAt && this.t < 17) {
      w.group.position.z = Math.max(stopAt, z - dt * 1.35);
      w.play('Walk', 0.92);
    } else {
      w.play('Idle');
    }
    if (past(18.5)) {
      h.horror.holdBreath(8);
      h.voice.line('end_lost_2', true);
    }
    // Slowly turns around toward YOU and the 37 Watchers right as Control counts thirty-eight!
    const face = this.t > 20.5 ? 0 : Math.PI;
    w.group.rotation.y = THREE.MathUtils.lerp(w.group.rotation.y, face, dt * 1.9);
    w.update(dt);
    // Keep walkerLamp in front of the walker's chest as they turn (z + 0.55 when facing us!) so their harness illuminates!
    const fwdZ = Math.cos(w.group.rotation.y);
    const fwdX = Math.sin(w.group.rotation.y);
    this.walkerLamp.position.set(w.group.position.x + fwdX * 0.55 + 0.18, 1.15, w.group.position.z + fwdZ * 0.55);
    this.walkerLamp.intensity = 9.5 + Math.sin(elapsed * 9) * 0.6;
    p.pos.y = 0;
    if (this.t > 21) this.dread = 0.78;
    if (past(23.5)) h.horror.stinger(0.95, 2.8);
    if (past(25.2)) h.blackout(3.5);
    if (this.t > 26.5) this.end();
  }

  private clean(dt: number, elapsed: number, past: (a: number) => boolean): void {
    const h = this.host;
    this.dread = 0.22;
    this.readout = '';
    this.crowd?.update(h.camera.position, elapsed);
    const fade = 1 - THREE.MathUtils.smoothstep(this.t, 11, 26);
    this.lamp.intensity = 9 * fade * (Math.sin(elapsed * 19) * Math.sin(elapsed * 4.3) > 0.6 ? 0.5 : 1);
    if (this.dial) this.dial.intensity = 2.2 + Math.sin(elapsed * 3) * 0.3;
    if (past(2.2)) h.voice.line('end_clean_1', true);
    if (past(8.2)) h.voice.line('end_clean_2');
    // Hide the 37 Watchers' appearance cleanly behind a brief lantern flicker blackout + spatial behind-the-ear whisper & rear footstep cue!
    if (past(13.2) && this.crowd) {
      h.blackout(0.28);
      this.crowd.group.visible = true;
      // Spatial behind-the-ear whisper + heavy rear footstep (+Z) to reliably pull the player 180° around!
      h.audio.playOneShot('sfx_step_thud', { volume: 0.78, rate: 0.66, lowpassHz: 1100, position: new THREE.Vector3(0.45, 0.2, 2.4) });
      h.horror.breath(0.55, 1.2, true);
      h.horror.childHum(new THREE.Vector3(-0.6, 1.35, 2.8), 1.4);
      h.horror.occludedKnock(new THREE.Vector3(0.4, 1.2, 3.6), 2, false);
    }
    if (past(16.8)) {
      h.voice.line('end_clean_3');
      h.horror.breath(-0.45, 0.85);
    }
    // Haunting final tactile beat: soft heavy knocking on the dark shattered glass void!
    if (past(21.5)) h.horror.occludedKnock(new THREE.Vector3(0, 1.35, -2.6), 3, true);
    if (past(23.2)) h.horror.breath(0.4, 0.85);
    if (this.t > 24) this.dread = 0.48;
    if (past(27.0)) h.blackout(3.5);
    if (this.t > 28.5) this.end();
  }

  public override dispose(): void {
    this.disposed = true;
    super.dispose();
  }
}
