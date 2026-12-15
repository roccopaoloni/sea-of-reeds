import * as THREE from 'three';
import { createHorrorUncleanMistMaterial, instantiateUncleanGiant, loadUncleanGiantProto, UncleanGiantRig } from './horrorModels';

/** An Unclean at any size, with a crawl. Faces +Z. */
export class Crawler {
  public readonly group = new THREE.Group();
  public rig: UncleanGiantRig | null = null;
  public readonly material: THREE.ShaderMaterial;
  /** Stride phase. Advance it by distance moved, so the hands do not skate. */
  public phase = 0;
  public headYaw = 0;
  public headPitch = 0;
  /** 0 crawling, 1 reared up with both arms lifted. */
  public rear = 0;
  private rest = new Map<THREE.Object3D, THREE.Euler>();

  constructor(fog: THREE.Color, groundY: number, public readonly size: number, mist = 0.0145) {
    this.material = createHorrorUncleanMistMaterial(fog, groundY);
    this.material.uniforms.uMistScale.value = mist;
    void loadUncleanGiantProto().then((proto) => {
      this.rig = instantiateUncleanGiant(proto, this.material, this.material, fog, { facePlusZ: true });
      this.rig.fogShroud.visible = false;
      this.rig.root.scale.setScalar(size);
      for (const o of [this.rig.armLU, this.rig.armLF, this.rig.armRU, this.rig.armRF, this.rig.head, this.rig.torso]) {
        if (o) this.rest.set(o, o.rotation.clone());
      }
      this.group.add(this.rig.root);
    });
  }

  public update(elapsed: number): void {
    this.material.uniforms.uTime.value = elapsed;
    const r = this.rig;
    if (!r) return;
    const set = (o: THREE.Object3D | null, x: number, y = 0, z = 0): void => {
      const b = o && this.rest.get(o);
      if (o && b) o.rotation.set(b.x + x, b.y + y, b.z + z);
    };
    const l = Math.sin(this.phase);
    const q = Math.sin(this.phase + Math.PI);
    const up = this.rear;
    set(r.armLU, (-0.2 - Math.max(0, l) * 0.5) * (1 - up) - up * 0.95, l * 0.22, up * 0.25);
    set(r.armLF, Math.max(0, l) * 0.45 * (1 - up) + up * 0.6);
    set(r.armRU, (-0.2 - Math.max(0, q) * 0.5) * (1 - up) - up * 0.95, -q * 0.22, -up * 0.25);
    set(r.armRF, Math.max(0, q) * 0.45 * (1 - up) + up * 0.6);
    set(r.torso, -up * 0.3 + Math.sin(elapsed * 0.9) * 0.015, Math.sin(this.phase) * 0.05);
    set(r.head, this.headPitch, this.headYaw, Math.sin(elapsed * 0.7) * 0.08);
  }
}
