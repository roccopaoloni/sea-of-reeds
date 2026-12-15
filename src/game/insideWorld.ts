import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { LevelHost, LevelWorld } from './level';

const RING = 3.9;
const WHISPERS = ['inside_1', 'inside_2', 'inside_3', 'inside_4'];

/**
 * Being absorbed. You are not dead: you are in there with everyone else. Crawl for the light, and hold on when
 * it swallows, or lose what you gained.
 */
export class InsideWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, -2);
  private rings: THREE.Object3D[] = [];
  private length: number;
  private cycle = 1.2;
  private squeeze = 0;
  private swallowed = false;
  private glow: THREE.PointLight;
  private near: THREE.PointLight;
  private exit: THREE.Mesh;
  private whisper = 2.2;
  private said = 0;
  private done = false;
  private age = 0;

  constructor(host: LevelHost, times: number) {
    super(host);
    this.length = times === 0 ? 27 : 17;
    this.space = 'throat';
    this.eyeHeight = 0.62;
    this.speedScale = 0.5;
    this.dread = 0.85;
    this.label = 'NO SIGNAL';
    this.stamp = 'NO TAPE';
    this.readout = 'TETHER SEVERED';
    this.readoutWarn = true;
    this.scene.background = new THREE.Color(0x0a0202);
    this.scene.fog = new THREE.FogExp2(0x120403, 0.11);
    this.scene.add(new THREE.HemisphereLight(0x6a1d12, 0x1c0605, 0.9));
    this.near = new THREE.PointLight(0xff5a30, 3.2, 7, 1.4);
    this.scene.add(this.near);
    this.glow = new THREE.PointLight(0xffe2b0, 22, 20, 1.2);
    this.glow.position.set(0, 0.7, -this.length - 1.4);
    this.scene.add(this.glow);
    this.exit = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 14),
      new THREE.MeshBasicMaterial({ color: 0xffc98a, fog: false })
    );
    this.exit.position.set(0, 0.7, -this.length - 2.2);
    this.scene.add(this.exit);
    void loadGLBModel('./models/flesh_throat.glb').then((src) => {
      const n = Math.ceil((this.length + 8) / RING);
      for (let i = 0; i < n; i++) {
        const r = src.clone(true);
        r.position.set(0, 0.72, 2.5 - i * RING);
        r.rotation.z = i * 2.1;
        this.rings.push(r);
        this.scene.add(r);
      }
    });
  }

  public override enter(): void {
    this.host.horror.swallow(1.2);
    this.host.rig.setPistolDrawn(false);
    this.host.rig.setLanternOn(false);
  }

  public override constrain(_prev: THREE.Vector3, pos: THREE.Vector3): void {
    pos.x = THREE.MathUtils.clamp(pos.x, -0.5, 0.5);
    pos.z = THREE.MathUtils.clamp(pos.z, -this.length - 1, 0.4);
  }

  public override stand(): number | null {
    return null;
  }

  public update(dt: number, elapsed: number): void {
    const p = this.host.player;
    this.age += dt;
    this.cycle -= dt;
    const holding = this.host.isDown('Space');
    this.speedScale = holding ? 0 : 0.5;

    if (this.cycle < 0.55 && !this.swallowed) {
      this.swallowed = true;
      this.host.horror.swallow(1);
    }
    const target = this.cycle < 0 && this.cycle > -1.15 ? 1 : 0;
    this.squeeze = THREE.MathUtils.lerp(this.squeeze, target, Math.min(1, dt * 7));
    if (target === 1) {
      this.host.shake(0.02);
      if (!holding) {
        p.pos.z = Math.min(0.4, p.pos.z + dt * 4.4);
        this.host.glitch(0.35);
      }
    }
    if (this.cycle < -1.15) {
      this.cycle = 2.1 + Math.random() * 1.1;
      this.swallowed = false;
    }
    this.objective = this.cycle < 0.75 && target === 0 ? 'HOLD [SPACE]' : target === 1 ? 'HOLD [SPACE]' : 'CRAWL';

    this.rings.forEach((r, i) => {
      const wave = Math.max(0, Math.sin(elapsed * 1.7 + i * 0.9)) * 0.05;
      const local = this.squeeze * (0.24 + 0.1 * Math.sin(i * 1.7 + elapsed * 5));
      const s = 1 - wave - local;
      r.scale.set(s, s, 1.03);
      r.rotation.z += dt * 0.03 * (i % 2 ? 1 : -1);
    });
    this.near.position.set(p.pos.x, 0.95, p.pos.z - 1.1);
    this.near.intensity = 2.6 + Math.sin(elapsed * 4.6) * 0.8;

    this.whisper -= dt;
    if (this.whisper <= 0 && this.said < WHISPERS.length) {
      this.host.voice.line(WHISPERS[this.said++]);
      this.whisper = 5.5 + Math.random() * 3;
    }

    const left = p.pos.z + this.length;
    this.glow.intensity = THREE.MathUtils.clamp(34 - left, 6, 34);
    if (left < 0.6 && !this.done) {
      this.done = true;
      this.host.voice.clear();
      this.host.horror.swallow(1.6);
      this.host.flash(1);
      this.host.leave('out');
    }
  }
}
