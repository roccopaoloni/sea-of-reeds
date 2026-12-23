import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadGLBModel, loadGLBWithAnimations } from '../engine/assetLoader';
import { createContactShadow, toFloatAttributes } from '../engine/ps1Materials';
import { BoxCollider, hasLineOfSight } from './collision';
import { Figure } from './figure';
import { Placement } from './level';
import { Desk, PANEL_H } from './yellowMaze';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export type CopyMode = 'off' | 'sit' | 'stand' | 'walk' | 'hunt' | 'down';
const MODES: CopyMode[] = ['off', 'sit', 'stand', 'walk', 'hunt', 'down'];
/** x, z, yaw, mode. */
export type CopyState = [number, number, number, number];

/**
 * Somebody in your suit. The host decides where it is; everybody else follows along.
 * While the hymn plays its head is on the right way round.
 */
export class Copy {
  public readonly group = new THREE.Group();
  public mode: CopyMode = 'off';
  public x = 0;
  public z = 0;
  public yaw = 0;
  /** Host only: where it is walking, and for how long it stays put. */
  public path: Array<[number, number]> | null = null;
  public repath = 0;
  public rest = 0;
  /** On the deck: how far along, and who it is. */
  public s = 0;
  public owner = '';
  /** Metres walked since the last footfall. */
  public stride = 0;
  public held = false;
  /** Host only: the desk it is going back to, and seconds of getting there in a hurry. */
  public seat: Desk | null = null;
  public burst = 0;
  /** Host only: somewhere a voice came from, which it would like to stand in. */
  public lure: { x: number; z: number; t: number; there: boolean } | null = null;
  private fig = new Figure('./models/player.glb', { hide: ['HeldDisc', 'LanternLens'], glow: 0.3 });
  private turned = 0;
  private lastX = 0;
  private lastZ = 0;

  constructor() {
    this.group.add(this.fig.group, createContactShadow(0.5, 0.6));
    this.group.visible = false;
  }

  public put(x: number, z: number, yaw: number, mode: CopyMode): void {
    this.x = this.lastX = x;
    this.z = this.lastZ = z;
    this.yaw = yaw;
    this.mode = mode;
    this.path = null;
    this.repath = 0;
    this.rest = 0;
    this.held = false;
    this.seat = null;
    this.lure = null;
    this.burst = 0;
    this.group.position.set(x, this.group.position.y, z);
    this.group.rotation.y = yaw;
  }

  public get state(): CopyState {
    return [+this.x.toFixed(2), +this.z.toFixed(2), +this.yaw.toFixed(2), MODES.indexOf(this.mode) + (this.held ? 10 : 0)];
  }

  public set state(s: CopyState) {
    const mode = MODES[s[3] % 10] ?? 'off';
    if (this.mode === 'off' || Math.hypot(s[0] - this.x, s[1] - this.z) > 4) this.put(s[0], s[1], s[2], mode);
    [this.x, this.z, this.yaw] = s;
    this.held = s[3] >= 10;
    this.mode = mode;
  }

  /** @returns true on a footfall. */
  public frame(dt: number, elapsed: number, y: number, eye: THREE.Vector3, own: boolean): boolean {
    this.group.visible = this.mode !== 'off' && (this.x - eye.x) ** 2 + (this.z - eye.z) ** 2 < 95 * 95;
    if (this.mode === 'off') return false;
    const k = own ? 1 : 1 - Math.exp(-13 * dt);
    const g = this.group.position;
    g.set(g.x + (this.x - g.x) * k, y, g.z + (this.z - g.z) * k);
    this.group.rotation.y += wrap(this.yaw - this.group.rotation.y) * (1 - Math.exp(-9 * dt));
    const step = Math.hypot(g.x - this.lastX, g.z - this.lastZ);
    this.lastX = g.x;
    this.lastZ = g.z;
    const moving = step > dt * 0.35;
    const awake = this.mode === 'hunt' || this.mode === 'stand';
    this.turned += ((awake ? 1 : 0) - this.turned) * (1 - Math.exp(-5 * dt));
    const f = this.fig;
    const down = this.mode === 'down';
    if (this.mode === 'sit' || down) {
      f.frozen = false;
      f.play('Sit', 0.6);
      f.group.position.y = down ? -0.42 : 0;
    } else {
      f.group.position.y = 0;
      f.frozen = false;
      if (moving) f.play(this.mode === 'hunt' ? 'Run' : 'Walk', this.mode === 'hunt' ? 0.85 : 0.8);
      else f.play('Idle', this.mode === 'walk' ? 1 : 0.02);
    }
    const snap = awake && !moving && Math.sin(elapsed * 5.9 + this.stride) * Math.sin(elapsed * 2.3) > 0.86 ? 0.16 : 0;
    f.headTurn.set(down ? 0.6 : 0.05 * this.turned, (Math.PI - 0.2) * this.turned + snap, 0.1 * this.turned + snap);
    // Nobody can see the far ones move their feet
    if (this.group.visible) f.update(dt);
    this.stride += step;
    if (moving && this.stride > (this.mode === 'hunt' ? 0.95 : 0.72)) {
      this.stride = 0;
      return true;
    }
    return false;
  }
}

/** The camera that hangs in the air. Whatever it looks at stays where it is. */
export class Eye {
  public readonly group = new THREE.Group();
  public readonly target = new THREE.Vector3();
  public yaw = 0;
  public pitch = -0.5;
  public dead = false;
  /** 0 asleep, 1 looking. */
  public power = 1;
  public hidden = false;
  /** Turned down when it is looking straight at whoever is watching. */
  public beam = 1;
  private spot = new THREE.SpotLight(0xffe6b0, 0, 34, 0.46, 0.5, 1.1);
  private aim = new THREE.Object3D();
  private cone: THREE.Mesh;
  private coneMat: THREE.ShaderMaterial;
  private lens: THREE.MeshStandardMaterial | null = null;
  private ring: THREE.Object3D | null = null;
  private model = new THREE.Group();
  private fallV = 0;
  private dir = new THREE.Vector3();

  constructor() {
    this.group.rotation.order = 'YXZ';
    const L = 11;
    const geo = new THREE.ConeGeometry(L * 0.46, L, 20, 1, true);
    geo.translate(0, -L / 2, 0);
    geo.rotateX(Math.PI / 2);
    this.coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uOn: { value: 1 }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uOn; uniform float uTime;
        void main(){ float e=pow(abs(dot(normalize(vN),normalize(vV))),1.5); float a=e*pow(vUv.y,1.6)*0.2*uOn*(0.93+0.07*sin(vUv.y*60.0-uTime*7.0)); if(a<0.002) discard; gl_FragColor=vec4(1.0,0.9,0.66,a); }`,
    });
    this.cone = new THREE.Mesh(geo, this.coneMat);
    this.cone.position.z = -0.4;
    this.spot.position.z = -0.35;
    this.aim.position.z = -6;
    this.spot.target = this.aim;
    this.group.add(this.model, this.cone, this.spot, this.aim);
    void loadGLBModel('./models/overwatcher_eye.glb', true).then((m) => {
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
        mesh.material = mat;
        if (mesh.geometry.attributes.color && o.name !== 'Eye_Lens') mat.vertexColors = true;
        if (o.name === 'Eye_Lens') {
          mat.emissive = new THREE.Color(0xffd68a);
          this.lens = mat;
        }
        if (o.name === 'Eye_GyroRing') this.ring = o;
      });
      this.model.add(m);
    });
  }

  public lookAt(x: number, y: number, z: number): void {
    const p = this.group.position;
    this.yaw = Math.atan2(p.x - x, p.z - z);
    this.pitch = Math.atan2(y - p.y, Math.hypot(x - p.x, z - p.z));
  }

  /** Is this point in its light, with nothing in the way? It looks down over the partitions. */
  public sees(x: number, y: number, z: number, boxes: BoxCollider[], panelTop = PANEL_H): boolean {
    if (this.dead || this.power < 0.5) return false;
    const p = this.group.position;
    const dx = x - p.x;
    const dy = y - p.y;
    const dz = z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > 19) return false;
    const cp = Math.cos(this.pitch);
    this.dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    if ((dx * this.dir.x + dy * this.dir.y + dz * this.dir.z) / (d || 1) < Math.cos(0.45)) return false;
    // Only the end of the line, where it has come down below the top of the partitions, can be blocked
    const k = p.y > panelTop && dy < 0 ? Math.min(1, (p.y - panelTop) / -dy) : 0;
    return hasLineOfSight(p.x + dx * k, p.z + dz * k, x, z, Math.min(y, panelTop - 0.05), boxes, 0);
  }

  public shoot(): void {
    this.dead = true;
    this.fallV = 0;
  }

  public frame(dt: number, elapsed: number, floorY: number): void {
    const g = this.group;
    g.visible = !this.hidden;
    if (this.dead) {
      this.fallV += dt * 9;
      g.position.y = Math.max(floorY + 0.36, g.position.y - this.fallV * dt);
      const down = g.position.y <= floorY + 0.37;
      if (!down) {
        g.rotation.x += dt * 5;
        g.rotation.z += dt * 3.4;
      }
      const spit = Math.sin(elapsed * 41) * Math.sin(elapsed * 13) > 0.6 ? 1 : 0;
      this.spot.intensity = spit * 24;
      this.coneMat.uniforms.uOn.value = spit * 0.6;
      if (this.lens) this.lens.emissiveIntensity = spit;
      return;
    }
    const k = 1 - Math.exp(-10 * dt);
    g.rotation.y += wrap(this.yaw - g.rotation.y) * k;
    g.rotation.x += (this.pitch - g.rotation.x) * k;
    g.rotation.z = Math.sin(elapsed * 1.1) * 0.03;
    this.model.position.y = Math.sin(elapsed * 1.7) * 0.05;
    if (this.ring) this.ring.rotation.y += dt * 2.2;
    this.spot.intensity = 150 * this.power;
    this.coneMat.uniforms.uOn.value = this.power * this.beam;
    this.coneMat.uniforms.uTime.value = elapsed;
    if (this.lens) this.lens.emissiveIntensity = 0.2 + 2.2 * this.power;
  }

  public setModelHidden(on: boolean): void {
    this.model.visible = !on;
    this.cone.visible = !on;
  }
}

/** The tall one on fifty-four. It is the other way round: it comes when it is looked at. */
export class Auditor {
  public readonly group = new THREE.Group();
  public x = 0;
  public z = 0;
  public yaw = 0;
  public moving = false;
  public seen = false;
  public reel = 0;
  public path: Array<[number, number]> | null = null;
  public repath = 0;
  /** Seconds it has been watched, and not watched. */
  public seenT = 0;
  public unseenT = 0;
  public loud = 0;
  private parts = new Map<string, THREE.Object3D>();
  private torsoY = 0;
  private lamp = new THREE.PointLight(0xd9c268, 1.5, 7, 1.8);
  private t = 0;
  private scrape = 0;

  constructor() {
    const face = new THREE.Group();
    face.rotation.y = Math.PI;
    this.lamp.position.set(0, 2.05, 0.3);
    this.group.add(face, this.lamp, createContactShadow(0.92, 0.78));
    void loadGLBModel('./models/the_auditor.glb', true).then((m) => {
      m.traverse((o) => {
        for (const k of ['Torso', 'Head', 'ArmL', 'ArmR']) if (o.name === `Auditor_${k}`) this.parts.set(k, o);
      });
      this.torsoY = this.parts.get('Torso')?.position.y ?? 0;
      face.add(m);
    });
  }

  public put(x: number, z: number, yaw: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.path = null;
    this.seenT = 0;
    this.unseenT = 0;
    this.reel = 0;
    this.moving = this.seen = false;
    this.group.position.set(x, this.group.position.y, z);
    this.group.rotation.y = yaw;
  }

  /** @returns true each time its nails drag on something. */
  public frame(dt: number, elapsed: number, y: number, own: boolean): boolean {
    const g = this.group;
    const k = own ? 1 : 1 - Math.exp(-13 * dt);
    g.position.set(g.position.x + (this.x - g.position.x) * k, y, g.position.z + (this.z - g.position.z) * k);
    g.rotation.y += wrap(this.yaw - g.rotation.y) * (1 - Math.exp(-7 * dt));
    this.reel = Math.max(0, this.reel - dt);
    if (this.moving) this.t += dt * (this.seen ? 1.7 : 1);
    // Ten frames a second, and none at all when it is standing
    const q = Math.floor(this.t * 10) / 10;
    const hot = this.moving && this.seen ? 1 : 0;
    const p = this.parts;
    const torso = p.get('Torso');
    const head = p.get('Head');
    const armL = p.get('ArmL');
    const armR = p.get('ArmR');
    const reeling = this.reel > 0;
    if (torso) {
      torso.position.y = this.torsoY + Math.sin(q * 4.2) * 0.02;
      torso.rotation.set(reeling ? 0.26 + Math.sin(elapsed * 26) * 0.08 : -0.06 - hot * 0.16, 0, 0.06 + Math.sin(q * 4.2) * 0.05);
    }
    if (head) head.rotation.set(reeling ? 0.24 : -0.05 - hot * 0.14, Math.sin(q * 3) * 0.16, 0.14 + hot * 0.16);
    if (armL) armL.rotation.set(0.12 + hot * 0.9 + Math.sin(q * 5) * 0.1 * (0.3 + hot), 0, -0.08);
    if (armR) armR.rotation.set(-0.08 - Math.sin(q * 5) * 0.06, 0, 0.15);
    this.lamp.intensity = reeling ? 2.4 * (Math.sin(elapsed * 44) > 0 ? 1 : 0.2) : 1.3 + hot * 0.8;
    this.scrape -= dt;
    if (this.moving && !reeling && this.scrape <= 0) {
      this.scrape = hot ? 0.9 : 1.7;
      return true;
    }
    return false;
  }
}

/** One frozen frame of the explorer, merged down to a handful of draw calls and repeated. */
export async function crowdOf(at: Placement[], clip: string, shade = 0.55): Promise<THREE.InstancedMesh[]> {
  const { scene, animations } = await loadGLBWithAnimations('./models/player.glb', true);
  const mixer = new THREE.AnimationMixer(scene);
  const c = animations.find((a) => a.name.endsWith(clip));
  if (c) mixer.clipAction(c).play();
  mixer.update(0.4);
  scene.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh || m.name.includes('HeldDisc') || Array.isArray(m.material)) return;
    if (m.isSkinnedMesh) m.skeleton.update();
    const src = toFloatAttributes(m.geometry);
    const n = src.attributes.position.count;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).toArray(pos, i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv);
    else g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (src.index) g.setIndex(src.index);
    const flat = g.index ? g.toNonIndexed() : g;
    flat.computeVertexNormals();
    const list = byMat.get(m.material) ?? [];
    list.push(flat);
    byMat.set(m.material, list);
  });
  const out: THREE.InstancedMesh[] = [];
  const d = new THREE.Object3D();
  for (const [mat, geos] of byMat) {
    const g = mergeGeometries(geos);
    if (!g) continue;
    const mm = mat.clone();
    if (mm instanceof THREE.MeshStandardMaterial) mm.color.multiplyScalar(shade);
    const im = new THREE.InstancedMesh(g, mm, at.length);
    at.forEach((p, i) => {
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(0, p.yaw ?? 0, 0);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    });
    im.frustumCulled = false;
    out.push(im);
  }
  return out;
}
