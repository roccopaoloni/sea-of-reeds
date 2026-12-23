import * as THREE from 'three';
import {
  WatcherKind,
  WatcherRig,
  computeUncannyTwitch,
  createNightmareWatcherMaterial,
  extractWatcherInstancedGeometries,
  instantiateWatcherHorror,
  loadAllWatcherProtos,
  watcherKindFor,
} from './horrorModels';

export interface CrowdMember {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  roll: number;
  kind: WatcherKind;
}

const PARTS = ['body', 'head', 'armL', 'armR'] as const;
type Part = (typeof PARTS)[number];

/** Hundreds of Watchers in twelve draw calls. Add members, then call update() whenever they should look at something. */
export class WatcherCrowd {
  public readonly group = new THREE.Group();
  public readonly members: CrowdMember[] = [];
  public readonly material: THREE.ShaderMaterial;
  /** How fast bodies turn to face the target. 0 pins them. */
  public turnRate = 0.065;
  /** How far heads run ahead of bodies toward the target. >1 allows 180deg owl-neck turns (Hub Stage 4!). */
  public headLead = 1;
  private sets: Array<{ kind: WatcherKind; index: number[]; meshes: Record<Part, THREE.InstancedMesh>; off: Record<Part, THREE.Vector3> }> = [];
  private dummy = new THREE.Object3D();
  private built = false;

  constructor(opts: { farFadeStart?: number; farFadeEnd?: number } = {}) {
    this.material = createNightmareWatcherMaterial({ instanced: true, rimStrength: 0.3, ...opts });
  }

  public add(x: number, y: number, z: number, yaw: number, scale = 1, roll = 0, kind?: WatcherKind): void {
    this.members.push({ x, y, z, yaw, scale, roll, kind: kind ?? watcherKindFor(this.members.length) });
  }

  /** With `face` false everyone keeps the yaw they were added with. */
  public build(face = true): void {
    void loadAllWatcherProtos().then((protos) => {
      if (this.built) return;
      this.built = true;
      for (const kind of ['man', 'woman', 'child'] as const) {
        const index = this.members.map((m, i) => (m.kind === kind ? i : -1)).filter((i) => i >= 0);
        const geo = extractWatcherInstancedGeometries(protos[kind]);
        if (!geo || index.length === 0) continue;
        const make = (g: THREE.BufferGeometry): THREE.InstancedMesh => {
          const m = new THREE.InstancedMesh(g, this.material, index.length);
          m.frustumCulled = false;
          this.group.add(m);
          return m;
        };
        this.sets.push({
          kind,
          index,
          meshes: { body: make(geo.bodyGeo), head: make(geo.headGeo), armL: make(geo.armLGeo), armR: make(geo.armRGeo) },
          off: { body: new THREE.Vector3(), head: geo.headOffset, armL: geo.armLOffset, armR: geo.armROffset },
        });
      }
      this.update(new THREE.Vector3(0, 1.6, 0), 0, face);
    });
  }

  /** Turn every head (and, slower, every body) toward `target` with subtle uncanny sway. */
  public update(target: THREE.Vector3, elapsed: number, snap = false): void {
    this.material.uniforms.uTime.value = elapsed;
    const d = this.dummy;
    for (const s of this.sets) {
      for (let n = 0; n < s.index.length; n++) {
        const i = s.index[n];
        const f = this.members[i];
        let diff = Math.atan2(target.x - f.x, target.z - f.z) - f.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        f.yaw += snap ? diff : diff * this.turnRate;
        const sin = Math.sin(f.yaw);
        const cos = Math.cos(f.yaw);
        const place = (part: Part, rx: number, ry: number, rz: number): void => {
          const o = s.off[part];
          d.position.set(f.x + (o.x * cos + o.z * sin) * f.scale, f.y + o.y * f.scale, f.z + (-o.x * sin + o.z * cos) * f.scale);
          d.rotation.set(rx, f.yaw + ry, rz, 'YXZ');
          d.scale.setScalar(f.scale);
          d.updateMatrix();
          s.meshes[part].setMatrixAt(n, d.matrix);
        };
        const dist = Math.max(1.2, Math.hypot(target.x - f.x, target.z - f.z));
        const pitch = THREE.MathUtils.clamp(Math.atan2(target.y - (f.y + s.off.head.y * f.scale), dist), -0.5, 0.75);
        // Smoothly widen maxTwist from 0.9 rad -> PI as headLead rises (zero 129-degree single-frame snap in Hub Stage 4!)
        const owlMix = THREE.MathUtils.clamp((this.headLead - 0.6) / 0.65, 0, 1);
        const maxTwist = THREE.MathUtils.lerp(0.9, Math.PI, owlMix);
        const leadScale = THREE.MathUtils.lerp(0.75, 1.0, owlMix);
        const lead = THREE.MathUtils.clamp(diff * leadScale * Math.min(1.0, this.headLead), -maxTwist, maxTwist);
        const breathSway = Math.sin(elapsed * 0.9 + i * 1.7) * 0.025;
        place('body', breathSway * 0.4, 0, 0);
        place('armL', breathSway, 0, -0.02 - breathSway * 0.5);
        place('armR', -breathSway, 0, 0.02 + breathSway * 0.5);
        place('head', -pitch, lead, f.roll + computeUncannyTwitch(elapsed, i + 3));
      }
      for (const p of PARTS) s.meshes[p].instanceMatrix.needsUpdate = true;
    }
  }
}

/** One Watcher that can be posed. Used for the thirty-eighth, for doorways, and for photographs. */
export class SoloWatcher {
  public readonly group = new THREE.Group();
  public rig: WatcherRig | null = null;
  public readonly material: THREE.ShaderMaterial;
  private baseTilt = 0.12;

  constructor(public readonly kind: WatcherKind = 'man', exposure = 0.42) {
    this.material = createNightmareWatcherMaterial({ farFadeStart: 60, farFadeEnd: 160 });
    this.material.uniforms.uExposure.value = exposure;
    void loadAllWatcherProtos().then((p) => {
      this.rig = instantiateWatcherHorror(p[kind], this.material);
      this.group.add(this.rig.group);
    });
  }

  /** Face `target` at once; the head leans in a little further than it should. */
  public face(target: THREE.Vector3, tilt = 0.12): void {
    this.baseTilt = tilt;
    const p = this.group.position;
    this.group.rotation.y = Math.atan2(target.x - p.x, target.z - p.z);
    if (this.rig) {
      const headY = p.y + 1.7 * this.group.scale.y;
      const dist = Math.max(0.6, Math.hypot(target.x - p.x, target.z - p.z));
      this.rig.head.rotation.set(THREE.MathUtils.clamp(Math.atan2(target.y - headY, dist), -0.6, 0.6), 0, tilt);
    }
  }

  public update(elapsed: number): void {
    this.material.uniforms.uTime.value = elapsed;
    if (this.rig) {
      this.rig.head.rotation.z = this.baseTilt + computeUncannyTwitch(elapsed, 7);
    }
  }
}
