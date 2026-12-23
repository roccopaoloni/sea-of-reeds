import * as THREE from 'three';
import { animateGiantCrawl, animateGiantPeeringFace } from './giantAnimator';
import { createHorrorUncleanMistMaterial, instantiateUncleanGiant, loadUncleanGiantProto, UncleanGiantRig } from './horrorModels';

/** An Unclean at any size, with biomechanical weighted crawl & predatory peering/lunge modes. Faces +Z. */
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
  /** 0 stalking/calm, 1 frantic hunting aggro. */
  public aggro = 0;
  /** 'crawl' for locomotion/rearing, 'peer' for close-up listening face & lunge. */
  public mode: 'crawl' | 'peer' = 'crawl';
  /** 0 listening -> 1 blinding lunge (used when mode === 'peer'). */
  public lunge = 0;
  /** Last palm-slam impact pulse (0..1) from weighted crawl. */
  public lastImpact = 0;
  private readonly seed: number;

  constructor(fog: THREE.Color, groundY: number, public readonly size: number, mist = 0.0145) {
    this.seed = Math.abs(Math.sin(size * 91.7 + groundY * 0.37) * 100.0);
    this.material = createHorrorUncleanMistMaterial(fog, groundY);
    this.material.uniforms.uMistScale.value = mist;
    void loadUncleanGiantProto().then((proto) => {
      this.rig = instantiateUncleanGiant(proto, this.material, this.material, fog, { facePlusZ: true });
      this.rig.fogShroud.visible = false;
      this.rig.root.scale.setScalar(size);
      this.group.add(this.rig.root);
    });
  }

  public update(elapsed: number): void {
    this.material.uniforms.uTime.value = elapsed;
    const r = this.rig;
    if (!r) return;
    const alert = Number(this.material.uniforms.uAlert?.value ?? 0);
    const staggerT = Number(this.material.uniforms.uStagger?.value ?? 0);
    if (this.mode === 'peer') {
      animateGiantPeeringFace(r, this.material, {
        elapsed,
        headYaw: this.headYaw,
        headPitch: this.headPitch,
        lunge: this.lunge,
        alert,
      });
      this.lastImpact = 0;
    } else {
      const res = animateGiantCrawl(r, this.material, {
        elapsed,
        phase: this.phase,
        aggro: Math.max(this.aggro, alert * 0.8),
        rear: this.rear,
        staggerT,
        headYaw: this.headYaw,
        headPitch: this.headPitch,
        elasticStretch: 0.06,
        seed: this.seed,
      });
      this.lastImpact = res.impact;
    }
  }
}
