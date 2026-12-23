import * as THREE from 'three';
import { loadGLBWithAnimations } from '../engine/assetLoader';

/** A harnessed human from player.glb or violet_escort.glb that a scene drives by hand. Faces +Z. */
export class Figure {
  public readonly group = new THREE.Group();
  public head: THREE.Object3D | null = null;
  public armR: THREE.Object3D | null = null;
  public armL: THREE.Object3D | null = null;
  public foreR: THREE.Object3D | null = null;
  /** Added to the animated head after the clip has run. */
  public headTurn = new THREE.Euler();
  /** Lifts the right arm, 0..1: a hand on the glass, or a rifle coming up. */
  public reach = 0;
  public frozen = false;
  private headRest = new THREE.Euler();
  private armRRestX = 0;
  private mixer: THREE.AnimationMixer | null = null;
  private clips = new Map<string, THREE.AnimationAction>();
  private playing = '';

  constructor(path: './models/player.glb' | './models/violet_escort.glb', opts: { hide?: string[]; glow?: number; tint?: Record<string, number> } = {}) {
    void loadGLBWithAnimations(path, true).then(({ scene, animations }) => {
      scene.traverse((o) => {
        if (o.name === 'Head') {
          this.head = o;
          this.headRest.copy(o.rotation);
        }
        if (o.name === 'UpperArmR') {
          this.armR = o;
          this.armRRestX = o.rotation.x;
        }
        if (o.name === 'UpperArmL') this.armL = o;
        if (o.name === 'ForeArmR') this.foreR = o;
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.frustumCulled = false;
        if (opts.hide?.some((h) => m.name.includes(h))) m.visible = false;
        const tintKey = opts.tint ? Object.keys(opts.tint).find((k) => m.name.includes(k)) : undefined;
        const lift = (src: THREE.Material): THREE.Material => {
          const c = src.clone();
          if (c instanceof THREE.MeshStandardMaterial) {
            if (tintKey && opts.tint) {
              c.color.setHex(opts.tint[tintKey]);
              c.roughness = 0.94;
              c.metalness = 0.0;
            }
            if (c.emissiveIntensity < 0.05) {
              c.emissive.setHex(0x181414);
              c.emissiveIntensity = opts.glow ?? 0.6;
            }
          }
          return c;
        };
        m.material = Array.isArray(m.material) ? m.material.map(lift) : lift(m.material);
      });
      this.mixer = new THREE.AnimationMixer(scene);
      for (const c of animations) this.clips.set(c.name, this.mixer.clipAction(c));
      this.group.add(scene);
      const want = this.playing || 'Idle';
      this.playing = '';
      this.play(want);
    });
  }

  public play(name: string, speed = 1): void {
    if (this.playing === name) {
      const a = this.find(name);
      if (a) a.timeScale = speed;
      return;
    }
    const next = this.find(name);
    const prev = this.find(this.playing);
    this.playing = name;
    if (!next) return;
    next.reset().fadeIn(0.18).play();
    next.timeScale = speed;
    if (prev && prev !== next) prev.fadeOut(0.18);
  }

  private find(name: string): THREE.AnimationAction | null {
    if (!name) return null;
    for (const [k, a] of this.clips) if (k === name || k.endsWith(name)) return a;
    return null;
  }

  public update(dt: number): void {
    if (!this.frozen) {
      this.mixer?.update(dt);
    } else {
      // Reset to captured rest pose before applying additive overrides so frozen figures never spin like propellers!
      if (this.head) this.head.rotation.copy(this.headRest);
      if (this.armR) this.armR.rotation.x = this.armRRestX;
    }
    if (this.head) {
      this.head.rotation.x += this.headTurn.x;
      this.head.rotation.y += this.headTurn.y;
      this.head.rotation.z += this.headTurn.z;
    }
    if (this.reach > 0 && this.armR) this.armR.rotation.x -= this.reach * 1.45;
  }
}
