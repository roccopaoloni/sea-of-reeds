import * as THREE from 'three';
import { AudioEngine } from '../engine/audio';
import { AcousticSpace, HorrorAudio } from '../engine/horrorAudio';
import { loadGLBModel } from '../engine/assetLoader';
import { RadioVoiceEngine } from '../engine/radioVoice';
import { UIManager } from '../ui/uiManager';
import { BoxCollider } from './collision';
import { FirstPersonRig } from './firstPersonRig';
import { Interactable } from './interactable';

/**
 * Safely dispose all non-cached GPU resources inside a scene (geometries, materials, textures, instanced meshes,
 * points, lines) while preserving shared cached GLB assets (`userData.__cachedAsset`) to prevent use-after-free!
 */
export function disposeSceneResources(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTexs = new Set<THREE.Texture>();

  root.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      im.dispose();
    }
    const obj = o as THREE.Mesh & THREE.Points & THREE.Line;
    if (obj.geometry && !obj.geometry.userData?.__cachedAsset && !seenGeos.has(obj.geometry)) {
      seenGeos.add(obj.geometry);
    }
    const rawMat = obj.material;
    if (rawMat) {
      const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
      for (const m of mats) {
        if (!m || m.userData?.__cachedAsset || seenMats.has(m)) continue;
        seenMats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        for (const slot of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
          const tex = std[slot];
          if (tex && !tex.userData?.__cachedAsset) seenTexs.add(tex);
        }
      }
    }
  });

  for (const g of seenGeos) g.dispose();
  for (const t of seenTexs) t.dispose();
  for (const m of seenMats) m.dispose();
}

export interface PlayerBody {
  readonly pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  /** Metres per second over the ground this frame. */
  speed: number;
  crouch: number;
}

export interface ExtraPlayerTarget {
  id: string;
  pos: THREE.Vector3;
  speed: number;
  crouch: number;
  lanternOn: boolean;
}

/** What a level may ask of the game around it. */
export interface LevelHost {
  readonly audio: AudioEngine;
  readonly horror: HorrorAudio;
  readonly voice: RadioVoiceEngine;
  readonly ui: UIManager;
  readonly rig: FirstPersonRig;
  readonly camera: THREE.PerspectiveCamera;
  readonly player: PlayerBody;
  readonly evidence: number;
  /** True for solo players and the host: whoever decides when shared events begin. */
  readonly leads: boolean;
  /** Multiplayer identity/count for shared votes (absent = solo). */
  readonly online?: boolean;
  readonly myId?: string;
  readonly playerCount?: number;
  /** Live captured Polaroids from the current session (latest print URL + anomalous flag). */
  photos?: () => Array<{ url: string; figure: boolean }>;
  /** This player is up and playing, not watching somebody else. */
  readonly alive?: boolean;
  /** Ids of everyone still in the level, in the order they joined. */
  roster?: () => string[];
  /** Host only: anybody who is dead is standing here again, as if they had never been away. */
  raiseDead?: (pos: THREE.Vector3) => void;
  /** Which way the feet are being asked to go: x right, y forward. */
  axis(): { x: number; y: number };
  /** One press of a key, used up by asking. */
  press(code: string): boolean;
  /** Unlogged and frequent. From the host it reaches everybody, from anybody else only the host. Comes back through `onStream`. */
  stream(data: unknown): void;
  /** A piece of something one of these players has said out loud this session. */
  clip?: (ids: string[]) => AudioBuffer | null;
  /** The last thing this player said, if it was within `sec` seconds. */
  said?: (id: string, sec: number) => AudioBuffer | null;
  /** How loudly this player is talking right now, 0 to 1. Always 0 alone. */
  readonly talking?: number;
  /** Other living squad members in the same area (for co-op monster targeting on Host). */
  extraPlayers?: () => ExtraPlayerTarget[];
  isDown(code: string): boolean;
  glitch(n: number): void;
  flash(n: number): void;
  shake(n: number): void;
  blackout(sec: number): void;
  /** Do something every player in the lobby should see. Comes back through `apply`. */
  act(action: string): void;
  /** This player was caught. */
  taken(): void;
  /** This player is finished here. */
  leave(result?: string): void;
  /** Hand the mouse back for a full-screen document or terminal. */
  openModal(show: () => void): void;
}

/** A self-contained place. Yellow, Red, the inside of an Unclean and the endings are all one of these. */
export abstract class LevelWorld {
  public readonly scene = new THREE.Scene();
  public readonly interactables: Interactable[] = [];
  public abstract readonly spawnPos: THREE.Vector3;
  public spawnYaw = 0;
  public space: AcousticSpace = 'concrete';
  public dread = 0.1;
  /** 0..1 proximity threat intensity driving diegetic Silent Hill tether-radio static! */
  public proximity = 0;
  public label = '';
  public objective = '';
  public readout = '';
  public readoutWarn = false;
  public stamp: string | null = null;
  /** Feet are nailed down, but the head still turns. */
  public locked = false;
  /** The level is driving the camera itself. */
  public cinematic = false;
  public eyeHeight = 1.56;
  public speedScale = 1;
  /** The cable tells you nothing here. */
  public noCable = false;
  /** Keep the ambient director out of the way. */
  public hush = true;
  public outdoors = false;
  /** Per-world post grading: [blue, green, violet, yellow?, red?] */
  public grade: [number, number, number, number?, number?] = [0, 0, 0, 0, 0];
  /** Green-brown Tears ichor vignette intensity (0..1). */
  public ichor = 0;
  protected elapsed = 0;

  constructor(protected host: LevelHost) {}

  public abstract update(dt: number, elapsed: number): void;
  public apply(_action: string): void {}
  public onStream(_from: string, _data: unknown): void {}
  public colliders(): BoxCollider[] {
    return [];
  }
  public floorAt(_x: number, _z: number, _y: number): number {
    return 0;
  }
  /** Last word on where the player may be. */
  public constrain(_prev: THREE.Vector3, _pos: THREE.Vector3): void {}
  /** Where a figure could stand, or null. Used by the land camera and the director. */
  public stand(x: number, z: number): number | null {
    const y = this.floorAt(x, z, this.host.player.pos.y);
    return Math.abs(y - this.host.player.pos.y) < 1.2 ? y : null;
  }
  public photo(_cam: THREE.PerspectiveCamera): string | null {
    return null;
  }
  public fire(_cam: THREE.PerspectiveCamera): boolean {
    return false;
  }
  /** Back on your feet after being caught. */
  /** This player was pulled back onto their feet by a teammate, mid-level. */
  public revived(): void {}

  public retry(): void {}
  public enter(): void {}

  public dispose(): void {
    disposeSceneResources(this.scene);
  }
}

// ---------------------------------------------------------------------------------------------- texture swatches

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, rnd: () => number) => void;

export function swatch(w: number, h: number, seed: number, draw: Painter): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function speckle(base: string, marks: string[], density = 0.9, size = 2): Painter {
  return (ctx, w, h, rnd) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const n = ((w * h) / (size * size)) * density;
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = 0.25 + rnd() * 0.5;
      ctx.fillStyle = marks[(rnd() * marks.length) | 0];
      ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, size, 1 + ((rnd() * size) | 0));
    }
    ctx.globalAlpha = 1;
  };
}

export function surface(tex: THREE.Texture, opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0, ...opts });
}

/** A box whose texture repeats every `tile` metres on every face, whatever its size. */
export function slab(
  mat: THREE.Material,
  cx: number, cy: number, cz: number,
  sx: number, sy: number, sz: number,
  tile = 2
): THREE.Mesh {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = dims[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * u) / tile, (uv.getY(i) * v) / tile);
  }
  const m = new THREE.Mesh(g, mat);
  m.position.set(cx, cy, cz);
  m.receiveShadow = true;
  m.castShadow = sy > 0.55 && Math.min(sx, sz) < 6.0;
  return m;
}

export function boxCollider(cx: number, cz: number, sx: number, sz: number, y0: number, y1: number): BoxCollider {
  return { minX: cx - sx / 2, maxX: cx + sx / 2, minZ: cz - sz / 2, maxZ: cz + sz / 2, minY: y0, maxY: y1 };
}

// ---------------------------------------------------------------------------------------------- props.glb

export interface Placement {
  x: number;
  y: number;
  z: number;
  yaw?: number;
  scale?: number;
  roll?: number;
  pitch?: number;
}

let propsPromise: Promise<THREE.Group> | null = null;
export function loadProps(): Promise<THREE.Group> {
  propsPromise ??= loadGLBModel('./models/props.glb');
  return propsPromise;
}

/** One movable copy of a prop, with its pivot where the Blender file put it. */
export function propClone(src: THREE.Group, name: string): THREE.Object3D {
  const o = src.getObjectByName(name);
  if (!o) throw new Error(`props.glb has no ${name}`);
  const c = o.clone(true);
  c.position.set(0, 0, 0);
  return c;
}

/** Many copies of one prop in as many draw calls as it has materials. */
export function propField(src: THREE.Group, name: string, at: Placement[]): THREE.Group {
  const out = new THREE.Group();
  const proto = propClone(src, name);
  proto.updateMatrixWorld(true);
  const d = new THREE.Object3D();
  proto.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const im = new THREE.InstancedMesh(m.geometry, m.material, at.length);
    at.forEach((p, i) => {
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, 'YXZ');
      d.scale.setScalar(p.scale ?? 1);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    });
    im.computeBoundingSphere();
    out.add(im);
  });
  return out;
}

/** The place the player came in by: a standing sheet of light with nothing behind it. */
export class Rift {
  public readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private light: THREE.PointLight;

  constructor(color: number) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `
        varying vec2 vUv; uniform float uTime; uniform vec3 uColor;
        void main(){
          vec2 p=(vUv-0.5)*vec2(1.0,1.0); float r=length(p*vec2(2.0,2.0));
          float edge=smoothstep(1.0,0.55,r+0.06*sin(atan(p.y,p.x)*5.0+uTime*1.7));
          float rip=0.55+0.45*sin(r*17.0-uTime*3.1);
          gl_FragColor=vec4(mix(uColor,vec3(0.9,0.95,1.0),rip*0.35),edge*(0.35+rip*0.4));
        }`,
    });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.4), this.mat);
    sheet.position.y = 1.35;
    this.light = new THREE.PointLight(color, 9, 11, 1.7);
    this.light.position.y = 1.4;
    this.group.add(sheet, this.light);
  }

  public update(elapsed: number): void {
    this.mat.uniforms.uTime.value = elapsed;
    this.light.intensity = 8 + Math.sin(elapsed * 2.3) * 1.6;
  }
}
