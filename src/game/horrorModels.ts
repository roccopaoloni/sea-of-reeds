import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { PS1_SNAP_GLSL } from '../engine/ps1Materials';
import { worldFx } from '../engine/worldFx';

export interface WatcherPartsGeometries {
  bodyGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  armLGeo: THREE.BufferGeometry;
  armRGeo: THREE.BufferGeometry;
  headOffset: THREE.Vector3;
  armLOffset: THREE.Vector3;
  armROffset: THREE.Vector3;
}

export interface WatcherRig {
  group: THREE.Group;
  body: THREE.Object3D;
  head: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
}

export interface UncleanGiantRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torso: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armLU: THREE.Object3D | null;
  armLF: THREE.Object3D | null;
  armLH: THREE.Object3D | null;
  armRU: THREE.Object3D | null;
  armRF: THREE.Object3D | null;
  armRH: THREE.Object3D | null;
  drips: THREE.Object3D[];
  hitMeshes: THREE.Object3D[];
  woundMarks: THREE.Group;
  fogShroud: THREE.Group;
  fogShroudMat: THREE.ShaderMaterial;
}

export type WatcherKind = 'man' | 'woman' | 'child';

const WATCHER_FILES: Record<WatcherKind, string> = {
  man: './models/watcher_horror.glb',
  woman: './models/watcher_woman.glb',
  child: './models/watcher_child.glb',
};

const watcherProtos = new Map<WatcherKind, Promise<THREE.Group>>();
let uncleanGiantProtoPromise: Promise<THREE.Group> | null = null;
let skinMap: THREE.Texture | null = null;

/** Baked occlusion/albedo arrives as a normalised RGBA attribute; the creature shaders want plain vec3 floats. */
function bakeTintAttribute(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.geometry.attributes.aTint) return;
    const src = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
    const n = m.geometry.attributes.position.count;
    const out = new Float32Array(n * 3).fill(1);
    if (src) {
      for (let i = 0; i < n; i++) {
        out[i * 3] = src.getX(i);
        out[i * 3 + 1] = src.getY(i);
        out[i * 3 + 2] = src.getZ(i);
      }
    }
    m.geometry.setAttribute('aTint', new THREE.BufferAttribute(out, 3));
  });
}

/** A Watcher: the man in the coat, the woman in her Sunday dress, or the child. */
export function loadWatcherHorrorProto(kind: WatcherKind = 'man'): Promise<THREE.Group> {
  let p = watcherProtos.get(kind);
  if (!p) {
    p = loadGLBModel(WATCHER_FILES[kind], false).then((g) => {
      bakeTintAttribute(g);
      return g;
    });
    watcherProtos.set(kind, p);
  }
  return p;
}

export function loadAllWatcherProtos(): Promise<Record<WatcherKind, THREE.Group>> {
  return Promise.all([
    loadWatcherHorrorProto('man'),
    loadWatcherHorrorProto('woman'),
    loadWatcherHorrorProto('child'),
  ]).then(([man, woman, child]) => ({ man, woman, child }));
}

/** A congregation, not an army: mostly men in coats, some women, the odd child. */
export function watcherKindFor(i: number): WatcherKind {
  const r = Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
  return r < 0.54 ? 'man' : r < 0.86 ? 'woman' : 'child';
}

/** The single Unclean sculpt shared by every level. */
export function loadUncleanGiantProto(): Promise<THREE.Group> {
  if (!uncleanGiantProtoPromise) {
    uncleanGiantProtoPromise = loadGLBModel('./models/unclean_giant.glb', false).then((g) => {
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.name.startsWith('Giant_') && !skinMap) {
          const std = m.material as THREE.MeshStandardMaterial;
          if (std.name === 'Horror_UncleanSkin') skinMap = std.map;
        }
      });
      bakeTintAttribute(g);
      return g;
    });
  }
  return uncleanGiantProtoPromise;
}

/**
 * Watchers are shot on different film to the world they stand in: hard black and white, no coloured light,
 * exposure breathing at an old projector's rate. The zero alpha they write is a key: the post pass reads it
 * and leaves those pixels out of the colour grade.
 */
export function createNightmareWatcherMaterial(opts: {
  instanced?: boolean;
  rimStrength?: number;
  farFadeStart?: number;
  farFadeEnd?: number;
} = {}): THREE.ShaderMaterial {
  const instanced = opts.instanced ?? false;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRimStrength: { value: opts.rimStrength ?? 0.22 },
      uFarStart: { value: opts.farFadeStart ?? 38.0 },
      uFarEnd: { value: opts.farFadeEnd ?? 115.0 },
      uExposure: { value: 0.42 },
      uReveal: { value: 1.0 },
      uKey: { value: new THREE.Vector3(-0.35, 0.62, 0.7) },
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        vTint = aTint;
        mat4 mm = ${instanced ? 'modelMatrix * instanceMatrix' : 'modelMatrix'};
        vec4 wp = mm * vec4(position, 1.0);
        vN = normalize(mat3(mm) * normal);
        vec4 mv = viewMatrix * wp;
        vNV = normalize(mat3(viewMatrix) * vN);
        vDist = -mv.z;
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        ${PS1_SNAP_GLSL}
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRimStrength;
      uniform float uFarStart;
      uniform float uFarEnd;
      uniform float uExposure;
      uniform float uReveal;
      uniform vec3 uKey;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vViewDir;
      varying float vDist;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec2 px = floor(gl_FragCoord.xy);
        float frame = floor(uTime * 12.0);
        if (uReveal < 0.995 && h21(px + frame * 3.1) > uReveal) discard;
        // Their light comes from a lamp that is not in the room
        float key = clamp(dot(normalize(vN), normalize(uKey)) * 0.6 + 0.4, 0.0, 1.0);
        float front = clamp(dot(normalize(vNV), normalize(vViewDir)), 0.0, 1.0);
        float lum = vTint.g * (0.10 + 0.95 * key * key) * mix(0.55, 1.0, front);
        lum += pow(1.0 - front, 3.0) * uRimStrength * 0.10;
        lum *= uExposure * (0.90 + 0.10 * sin(frame * 2.31) * sin(frame * 0.77));
        lum *= mix(1.0, 0.30, smoothstep(uFarStart, uFarEnd, vDist));
        lum += (h21(px + frame) - 0.5) * 0.035 * (0.25 + lum);
        gl_FragColor = vec4(vec3(max(lum, 0.0008)), 0.0);
      }
    `,
  });
}

/**
 * The Unclean: wet tallow lit from one side, its baked sculpt doing the work. Distance swallows it in the
 * level's own fog, always darker than the sky behind it, so it arrives as a shape before it arrives as a body.
 */
export function createHorrorUncleanMistMaterial(
  fogColor: THREE.Color,
  groundY: number,
  bodyTint = new THREE.Color(0.016, 0.014, 0.015)
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: skinMap },
      uFogColor: { value: fogColor.clone() },
      uBodyTint: { value: bodyTint.clone() },
      uGroundY: { value: groundY },
      uVisibility: { value: 1.0 },
      uAlert: { value: 0.0 },
      uCloseKill: { value: 0.0 },
      uStagger: { value: 0.0 },
      uMistScale: { value: 0.0145 },
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
      uBright: { value: 1.0 },
      /** Where the sky light falls from. Turn it round for anything that faces the player with its back to the sky. */
      uKey: { value: new THREE.Vector3(-0.5, 0.7, 0.45) },
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uStagger;
      uniform float uAlert;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        vUv = uv;
        vTint = aTint;
        vec3 p = position;
        // Things move under the skin. Slowly, unless you have hurt it.
        float crawl = sin(p.x * 1.9 + uTime * 0.9) * sin(p.y * 1.4 - uTime * 0.6) * sin(p.z * 1.7 + uTime * 0.75);
        float spasm = uStagger * (sin(uTime * 42.0 + p.y * 1.7) * 0.12 + cos(uTime * 31.0 + p.x * 1.3) * 0.09);
        p += normal * (crawl * (0.10 + uAlert * 0.07) + sin(uTime * 1.25) * 0.03 + spasm * 0.6);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * wp;
        vNV = normalize(normalMatrix * normal);
        vDist = -mv.z;
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        ${PS1_SNAP_GLSL}
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform vec3 uBodyTint;
      uniform float uGroundY;
      uniform float uVisibility;
      uniform float uAlert;
      uniform float uCloseKill;
      uniform float uStagger;
      uniform float uMistScale;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
      uniform float uBright;
      uniform vec3 uKey;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        vec3 n = normalize(vN);
        vec3 nv = normalize(vNV);
        vec3 vd = normalize(vViewDir);
        float ndv = clamp(dot(nv, vd), 0.0, 1.0);
        vec3 skin = texture2D(uMap, vUv).rgb * vTint;

        float key = clamp(dot(n, normalize(uKey)), 0.0, 1.0);
        float sky = n.y * 0.5 + 0.5;
        vec3 ambient = mix(uFogColor, vec3(dot(uFogColor, vec3(0.333))), 0.35);
        vec3 light = ambient * (0.10 + 0.42 * sky) + vec3(0.34, 0.33, 0.31) * key * key;
        float wet = pow(clamp(dot(nv, normalize(vec3(-0.25, 0.75, 0.55) + vd)), 0.0, 1.0), 26.0);

        // Field lantern, if somebody is stupid enough to point one at it
        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.80, 0.93, dot(-ldir, uLampDir));
        light += vec3(1.0, 0.80, 0.52) * uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * (9.0 / (9.0 + ld * ld * 0.16));

        vec3 body = skin * skin * light * 1.25 * uBright + vec3(0.30, 0.31, 0.30) * wet * 0.16 * vTint.g;
        body += uBodyTint * 0.25;
        body = mix(body, body * vec3(1.35, 0.55, 0.45) + vec3(0.02, 0.0, 0.0), clamp(uStagger * 0.8, 0.0, 0.85));

        float swirl = sin(vWorldPos.x * 0.14 + uTime * 0.35) * cos(vWorldPos.y * 0.18 - uTime * 0.25) * 0.5 + 0.5;
        float swirl2 = sin(vWorldPos.z * 0.12 - uTime * 0.28 + swirl * 2.2) * 0.5 + 0.5;
        float veil = (swirl * 0.55 + swirl2 * 0.45) * 0.30;
        vec3 fog = uFogColor * mix(0.22, 0.52, smoothstep(25.0, 115.0, vDist));
        float distMist = clamp(1.0 - exp(-pow(vDist * uMistScale, 1.45)), 0.06, 0.80);
        float heightFade = smoothstep(0.0, 6.8, vWorldPos.y - uGroundY);
        float mist = clamp(mix(0.82, distMist + veil * 0.40, heightFade), 0.05, 0.84);
        mist = mix(mist, 0.03, max(uCloseKill, uAlert * 0.55));
        vec3 col = mix(body, fog, mist);

        // Ordered dissolve instead of blending: PS1 transparency was a screen door
        float ground = smoothstep(-0.6, 3.2, vWorldPos.y - uGroundY);
        float alpha = mix(ground, 1.0, max(uCloseKill, uAlert * 0.45)) * uVisibility;
        alpha *= mix(1.0, smoothstep(0.0, 0.16, ndv), smoothstep(30.0, 70.0, vDist));
        vec2 px = mod(floor(gl_FragCoord.xy), 2.0);
        float th = (px.x + px.y * 2.0 - 3.0 * px.x * px.y * step(1.5, px.x + px.y)) * 0.25 + 0.125;
        if (alpha < th) discard;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  void loadUncleanGiantProto().then(() => {
    mat.uniforms.uMap.value = skinMap;
  });
  return mat;
}

/**
 * Swirling volumetric-style localized dark fog shroud attached directly around the Giant
 * so thick mist banks continuously drift across its torso, shoulders & base wherever it goes!
 */
export function createGiantFogShroud(fogColor: THREE.Color): { group: THREE.Group; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: fogColor.clone() },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying float vDist;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      void main() {
        vec2 c = vUv * 2.0 - 1.0;
        float r = length(c);
        float radial = smoothstep(1.0, 0.12, r);
        vec2 p1 = vUv * 3.2 + vec2(uTime * 0.06, -uTime * 0.035);
        vec2 p2 = vUv * 5.8 - vec2(uTime * 0.045, uTime * 0.05);
        float n = noise(p1) * 0.62 + noise(p2) * 0.38;
        float cloud = smoothstep(0.24, 0.82, n) * radial;
        // Fade gracefully if camera gets right inside a fog card so it doesn't hard-clip
        float nearFade = smoothstep(3.5, 11.0, vDist);
        // Darkened atmospheric mist wrapping the dark colossus
        vec3 col = mix(uFogColor * 0.34, uFogColor * 0.62, n);
        float alpha = cloud * 0.42 * nearFade * uIntensity;
        if (alpha < 0.006) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const group = new THREE.Group();
  const cardGeo = new THREE.PlaneGeometry(1, 1);

  // Layered crossed vertical & angled mist shrouds hugging base, ribcage, and upper silhouette
  const specs: Array<{ pos: [number, number, number]; scale: [number, number]; rotY: number; rotX?: number }> = [
    // Low swirling mist bank concealing the torn lower waist
    { pos: [0, 3.2, 1.5], scale: [26, 12], rotY: 0.0 },
    { pos: [0, 3.2, -1.5], scale: [26, 12], rotY: Math.PI * 0.5 },
    { pos: [0, 2.2, 0], scale: [28, 28], rotY: 0, rotX: -Math.PI * 0.5 },
    // Mid-torso drifting fog veils
    { pos: [-4.5, 8.5, 3.2], scale: [20, 15], rotY: 0.35 },
    { pos: [4.5, 8.8, 2.8], scale: [20, 15], rotY: -0.35 },
    { pos: [0, 9.2, -4.5], scale: [24, 16], rotY: 0.08 },
    // Upper shoulder & head haze halo so the giant feels half-swallowed by fog!
    { pos: [0, 14.2, 4.2], scale: [22, 14], rotY: 0.12 },
    { pos: [0, 14.5, -2.5], scale: [22, 14], rotY: Math.PI * 0.48 },
  ];

  for (const s of specs) {
    const m = new THREE.Mesh(cardGeo, mat);
    m.position.set(s.pos[0], s.pos[1], s.pos[2]);
    m.scale.set(s.scale[0], s.scale[1], 1);
    m.rotation.set(s.rotX ?? 0, s.rotY, 0);
    m.frustumCulled = false;
    group.add(m);
  }

  return { group, mat };
}

/**
 * Instantiate the single unified `unclean_giant.glb` with hierarchically chained 3-segment arms,
 * dark fog-shroud shader, and orbiting volumetric fog banks!
 * Default model faces -Z in Three.js; pass `facePlusZ = true` to flip inner wrap so +Z is forward
 * (matches Three.js `Math.atan2(dx, dz)`!).
 */
export function instantiateUncleanGiant(
  proto: THREE.Group,
  mistMat: THREE.ShaderMaterial,
  viscMat: THREE.Material,
  fogColor: THREE.Color,
  opts: { facePlusZ?: boolean } = {}
): UncleanGiantRig {
  const clone = proto.clone(true);
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  if (opts.facePlusZ) {
    bodyPivot.rotation.y = Math.PI;
  }
  bodyPivot.add(clone);
  root.add(bodyPivot);

  const drips: THREE.Object3D[] = [];
  const hitMeshes: THREE.Object3D[] = [];
  let torso: THREE.Object3D | null = null;
  let head: THREE.Object3D | null = null;
  let armLU: THREE.Object3D | null = null;
  let armLF: THREE.Object3D | null = null;
  let armLH: THREE.Object3D | null = null;
  let armRU: THREE.Object3D | null = null;
  let armRF: THREE.Object3D | null = null;
  let armRH: THREE.Object3D | null = null;

  clone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.frustumCulled = false;
      if (m.name.includes('GelDrip') || m.name.includes('Viscera')) {
        if (!m.name.includes('Viscera')) m.material = viscMat;
        if (m.name.includes('GelDrip')) drips.push(m);
      } else {
        m.material = mistMat;
        hitMeshes.push(m);
      }
    }
    if (o.name === 'Giant_Torso') torso = o;
    else if (o.name === 'Giant_Head') head = o;
    else if (o.name === 'Giant_ArmL_Upper') armLU = o;
    else if (o.name === 'Giant_ArmL_Fore') armLF = o;
    else if (o.name === 'Giant_ArmL_Hand') armLH = o;
    else if (o.name === 'Giant_ArmR_Upper') armRU = o;
    else if (o.name === 'Giant_ArmR_Fore') armRF = o;
    else if (o.name === 'Giant_ArmR_Hand') armRH = o;
  });

  // Hierarchically chain Shoulder -> Forearm -> Hand preserving exact Blender world transforms
  root.updateMatrixWorld(true);
  if (armLU && armLF) {
    (armLU as THREE.Object3D).attach(armLF);
    if (armLH) (armLF as THREE.Object3D).attach(armLH);
  }
  if (armRU && armRF) {
    (armRU as THREE.Object3D).attach(armRF);
    if (armRH) (armRF as THREE.Object3D).attach(armRH);
  }

  const woundMarks = new THREE.Group();
  if (head) {
    (head as THREE.Object3D).add(woundMarks);
  }

  const { group: fogShroud, mat: fogShroudMat } = createGiantFogShroud(fogColor);
  root.add(fogShroud);

  return {
    root,
    bodyPivot,
    torso,
    head,
    armLU,
    armLF,
    armLH,
    armRU,
    armRF,
    armRH,
    drips,
    hitMeshes,
    woundMarks,
    fogShroud,
    fogShroudMat,
  };
}

/**
 * Clone a sculpted Blender `watcher_horror.glb` instance with cleanly extracted pivoted parts
 * (Body, Head, ArmL, ArmR) rotated to face +Z in local space (matching Three.js Math.atan2(dx, dz)!).
 */
export function instantiateWatcherHorror(proto: THREE.Group, mat: THREE.Material): WatcherRig {
  const clone = proto.clone(true);
  clone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      (o as THREE.Mesh).material = mat;
      (o as THREE.Mesh).frustumCulled = false;
    }
  });
  const group = new THREE.Group();
  const faceWrap = new THREE.Group();
  faceWrap.rotation.y = Math.PI;
  faceWrap.add(clone);
  group.add(faceWrap);

  const body = clone.getObjectByName('Watcher_Body') ?? clone;
  const head = clone.getObjectByName('Watcher_Head') ?? new THREE.Object3D();
  const armL = clone.getObjectByName('Watcher_ArmL') ?? new THREE.Object3D();
  const armR = clone.getObjectByName('Watcher_ArmR') ?? new THREE.Object3D();

  return { group, body, head, armL, armR };
}

/**
 * Extract baked +Z-facing BufferGeometries + local offsets from `watcher_horror.glb`
 * for high-performance InstancedMesh crowds (e.g., Green Test's 300 staring yard Watchers!).
 */
export function extractWatcherInstancedGeometries(proto: THREE.Group): WatcherPartsGeometries | null {
  const getMesh = (name: string): THREE.Mesh | null => {
    const obj = proto.getObjectByName(name);
    return obj && (obj as THREE.Mesh).isMesh ? (obj as THREE.Mesh) : null;
  };
  const bodyM = getMesh('Watcher_Body');
  const headM = getMesh('Watcher_Head');
  const armLM = getMesh('Watcher_ArmL');
  const armRM = getMesh('Watcher_ArmR');
  if (!bodyM || !headM || !armLM || !armRM) return null;

  const rotYPi = new THREE.Matrix4().makeRotationY(Math.PI);
  const cloneRot = (m: THREE.Mesh): THREE.BufferGeometry => {
    const g = m.geometry.clone();
    g.applyMatrix4(rotYPi);
    g.computeVertexNormals();
    return g;
  };
  const rotPos = (p: THREE.Vector3): THREE.Vector3 => p.clone().applyMatrix4(rotYPi);

  return {
    bodyGeo: cloneRot(bodyM),
    headGeo: cloneRot(headM),
    armLGeo: cloneRot(armLM),
    armRGeo: cloneRot(armRM),
    headOffset: rotPos(headM.position),
    armLOffset: rotPos(armLM.position),
    armROffset: rotPos(armRM.position),
  };
}

/**
 * Compute uncanny jerky micro-head-twitch angle (returns sudden sharp crooked neck snaps every few seconds!).
 */
export function computeUncannyTwitch(elapsed: number, seed: number): number {
  const cycle = (elapsed * 0.42 + seed * 1.73) % 4.3;
  if (cycle < 0.14) {
    const pulse = Math.sin((cycle / 0.14) * Math.PI);
    const dir = Math.sin(seed * 19.7) >= 0 ? 1 : -1;
    return dir * 0.24 * pulse;
  }
  return Math.sin(elapsed * 0.75 + seed) * 0.035;
}
