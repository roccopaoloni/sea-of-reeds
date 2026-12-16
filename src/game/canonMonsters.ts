import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { PS1_SNAP_GLSL } from '../engine/ps1Materials';
import { worldFx } from '../engine/worldFx';
import { BoxCollider, moveWithHorizontalCollisions } from './collision';

// Pre-allocated scratch objects so canon monsters allocate ZERO garbage per frame
const _cmV1 = new THREE.Vector3();
const _cmV2 = new THREE.Vector3();
const _cmV3 = new THREE.Vector3();
const _cmV4 = new THREE.Vector3();
const _cmGold = new THREE.Color(0xffd27a);
const _cmCrimson = new THREE.Color(0xff2014);
const _cmTint = new THREE.Color();

/** Fast 3D segment vs AABB slab intersection test for monster line-of-sight occlusion. */
function segmentBlockedByColliders(a: THREE.Vector3, b: THREE.Vector3, colliders?: BoxCollider[]): boolean {
  if (!colliders || colliders.length === 0) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    let tmin = 0.04;
    let tmax = 0.96;
    if (Math.abs(dx) < 1e-6) {
      if (a.x < c.minX || a.x > c.maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (c.minX - a.x) * inv;
      let t2 = (c.maxX - a.x) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dy) < 1e-6) {
      if (a.y < c.minY || a.y > c.maxY) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (c.minY - a.y) * inv;
      let t2 = (c.maxY - a.y) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-6) {
      if (a.z < c.minZ || a.z > c.maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (c.minZ - a.z) * inv;
      let t2 = (c.maxZ - a.z) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    return true;
  }
  return false;
}

/**
 * Canon SCP-093 Monsters beyond the Colossal Unclean Giant & Achromatic Watchers.
 *
 * Sculpted in Blender 5.3 via SDF (`models/scripts/build_canon_monsters.py`) with baked
 * multi-scale ambient occlusion, cavity darkening, and custom 256×256 PS1 horror textures:
 *  1. OverwatcherEye  — "The Eyes" (Yellow Test & Herval Toliwis's Safe Diary):
 *     Autonomous hovering bio-mechanical surveillance pods with canted spinning gyro halo,
 *     6-blade mechanical camera shutter, bloodshot fibrous optical dome, underside sample
 *     syringe claws, sweeping volumetric searchlight, cross-monster alert linking, and a
 *     shootable lens that blinds/sparks out when hit.
 *  2. TearsHusk       — Breached Capsule Subject / Half-Changed (Violet Floor 74 broken tanks
 *     002-1/002-2, Red Test Technician, Herval's Diary "molecules detach and reattach"):
 *     Emaciated hunched corpse with agonized faces pressing through its stretched ribcage,
 *     half-melted silent-scream skull, dangling rubber breathing mask, spider-long claw arms,
 *     Jacob's-Ladder 38Hz head seizures, quantum blink-phase lunges, and green-brown fluid
 *     spray convulsions when shot (refuses to die!).
 *  3. SeepMass        — Living Brown-Matter Seepage (Blue L3, Green Lifeweb plug, Violet cars
 *     & tanks, Agent Report "every person they touch becomes part of them"):
 *     Craggy glossy amber-black tar surge with 5 high-relief screaming absorbed human faces
 *     and 5 articulated crooked arms that lunge toward living warmth and snare the player's
 *     ankles while whispering from inside the sludge.
 *  4. HollowMilitia   — Blessed Militia / High Father Enforcer Remnant (Recovered Materials):
 *     Towering 2.2m draped liturgical inquisitor with spiked iron halo, eyeless hammered-brass
 *     death-mask, glowing Lord's Tears belt vials, swinging amber censer, and a 2.5m twin-rail
 *     magnetic arc lance moving in uncanny 9fps stop-motion strides with Weeping-Angel stalking,
 *     live 3D electric arc shock discharges, and shootable brass-ricochet knockback.
 */

// ---------------------------------------------------------------------------
// Shared GLB Prototype Loader & Baked Vertex-Color Extraction (`aTint`)
// ---------------------------------------------------------------------------

type CanonMonsterKey = 'husk' | 'seep' | 'militia' | 'eye';

const CANON_MONSTER_FILES: Record<CanonMonsterKey, string> = {
  husk: './models/tears_husk.glb',
  seep: './models/seep_mass.glb',
  militia: './models/hollow_militia.glb',
  eye: './models/overwatcher_eye.glb',
};

const protoCache = new Map<CanonMonsterKey, Promise<THREE.Group>>();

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

function loadCanonProto(key: CanonMonsterKey): Promise<THREE.Group> {
  let p = protoCache.get(key);
  if (!p) {
    p = loadGLBModel(CANON_MONSTER_FILES[key], false).then((g) => {
      bakeTintAttribute(g);
      return g;
    });
    protoCache.set(key, p);
  }
  return p;
}

/** Pre-warm all 4 sculpted canon monster GLBs in parallel. */
export function preloadCanonMonsterProtos(): Promise<void> {
  return Promise.all([
    loadCanonProto('husk'),
    loadCanonProto('seep'),
    loadCanonProto('militia'),
    loadCanonProto('eye'),
  ]).then(() => undefined);
}

// Kick off background preload immediately so GLBs are cached before entering any mirror
preloadCanonMonsterProtos().catch(() => {
  /* handled gracefully by fallback proxies */
});

function makeWhiteFallbackTex(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([220, 210, 195, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

const WHITE_FALLBACK_TEX = makeWhiteFallbackTex();

// ---------------------------------------------------------------------------
// Custom PS1 Horror Shaders for Sculpted GLBs (Map + Baked SDF aTint + Lamp)
// ---------------------------------------------------------------------------

function createTearsHuskGlbMaterial(
  fogColor: THREE.Color,
  mapTex: THREE.Texture | null,
  fogDensity: number
): THREE.ShaderMaterial {
  const tex = mapTex ?? WHITE_FALLBACK_TEX;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: tex },
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: fogDensity },
      uPhase: { value: 0 },
      uStagger: { value: 0 },
      uAlert: { value: 0 },
      uSeizure: { value: 0 },
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uPhase;
      uniform float uStagger;
      uniform float uAlert;
      uniform float uSeizure;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying float vDist;
      float h1(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vUv = uv;
        vTint = aTint;
        vec3 p = position;
        // "Molecules detach and reattach almost before my eyes" — quantum slice displacement!
        float tick = floor(uTime * (10.0 + uAlert * 14.0 + uSeizure * 18.0));
        float slice = floor(p.y * 14.0 + tick * 0.7);
        float burst = step(0.76 - uAlert * 0.18 - uPhase * 0.45 - uStagger * 0.42 - uSeizure * 0.25, h1(slice + tick * 1.9));
        float jitter = burst * (0.025 + uPhase * 0.18 + uStagger * 0.13 + uSeizure * 0.055);
        p.x += (h1(slice * 3.1 + tick * 5.7) - 0.5) * jitter;
        p.z += (h1(slice * 7.3 + tick * 2.3) - 0.5) * jitter;
        // Peristaltic heave beneath wet drowned flesh (ribcage faces breathing!)
        float crawl = sin(p.y * 9.0 - uTime * 4.4 + p.x * 6.0) * (0.008 + uAlert * 0.006);
        p += normal * crawl;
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
      uniform float uTime;
      uniform sampler2D uMap;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uPhase;
      uniform float uStagger;
      uniform float uAlert;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying float vDist;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec2 px = floor(gl_FragCoord.xy);
        // Quantum phase-flicker screen-door dissolve when restructuring in space
        if (uPhase > 0.04) {
          float frame = floor(uTime * 18.0);
          float band = step(0.6, sin(px.y * 0.35 + frame * 3.1) * 0.5 + 0.5);
          if (h21(px + frame * 2.7) < uPhase * (0.58 + band * 0.25)) discard;
        }
        vec3 n = normalize(vN);
        vec3 nv = normalize(vNV);
        vec3 vd = normalize(vViewDir);
        float key = clamp(dot(n, normalize(vec3(-0.35, 0.72, 0.58))), 0.0, 1.0);
        float fill = clamp(dot(n, normalize(vec3(0.55, 0.25, -0.55))), 0.0, 1.0);
        float rim = pow(1.0 - clamp(dot(nv, vd), 0.0, 1.0), 2.4);

        vec3 texCol = texture2D(uMap, vUv).rgb;
        // Multiply by baked SDF multi-scale AO + dark hollow eye/mouth cavities!
        vec3 base = texCol * vTint * 1.12;

        // Ambient + directional lighting + player's harsh flashlight cone
        vec3 light = uFogColor * 0.55 + vec3(0.72, 0.66, 0.62) * (0.24 + key * 0.72 + fill * 0.22);
        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.76, 0.94, dot(-ldir, uLampDir));
        float lampHit = uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * (14.0 / (5.0 + ld * ld * 0.16));
        light += vec3(1.0, 0.86, 0.62) * lampHit;

        // Slick wet amber Lord's Tears specular sheen (fixed view-dir half-vector!)
        vec3 halfV = normalize(normalize(vec3(-0.2, 0.82, 0.5)) + vd);
        float wet = pow(clamp(dot(nv, halfV), 0.0, 1.0), 22.0);
        float lampSpec = pow(clamp(dot(n, normalize(ldir + vd)), 0.0, 1.0), 18.0) * lampHit;
        vec3 col = base * light;
        col += vec3(0.46, 0.30, 0.14) * (wet * 0.42 + lampSpec * 0.35) * smoothstep(0.2, 0.75, vTint.r);
        col += vec3(0.42, 0.33, 0.28) * rim * (0.18 + uAlert * 0.26);

        // Canon Red Test green-brown visceral wound flash when shot!
        col = mix(col, vec3(0.24, 0.38, 0.11) * (0.5 + key * 0.7), clamp(uStagger * 0.78, 0.0, 0.82));

        float fogF = 1.0 - exp(-pow(vDist * uFogDensity, 1.55));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createSeepGlbMaterial(
  fogColor: THREE.Color,
  mapTex: THREE.Texture | null,
  fogDensity: number,
  isArm = false
): THREE.ShaderMaterial {
  const tex = mapTex ?? WHITE_FALLBACK_TEX;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: tex },
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: fogDensity },
      uPulse: { value: 0 },
      uSnare: { value: 0 },
      uRecoil: { value: 0 },
      uIsArm: { value: isArm ? 1.0 : 0.0 },
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uPulse;
      uniform float uSnare;
      uniform float uIsArm;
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
        // Churning peristaltic tar heave — screaming faces stretch & breathe upward!
        float amp = mix(0.036, 0.010, uIsArm) * (1.0 + uPulse * 0.9 + uSnare * 0.8);
        float w1 = sin(p.x * 5.8 + uTime * 2.4) * cos(p.z * 5.4 - uTime * 1.9);
        float w2 = sin(p.y * 8.2 - uTime * 3.6 + p.x * 3.0);
        p += normal * (w1 * amp + w2 * amp * 0.55);
        // Slight upward surge when reaching/snaring
        p.y += (1.0 - uIsArm) * smoothstep(0.15, 0.85, p.y) * (uPulse * 0.09 + uSnare * 0.07);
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
      uniform float uTime;
      uniform sampler2D uMap;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uPulse;
      uniform float uSnare;
      uniform float uRecoil;
      uniform float uIsArm;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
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
        float key = clamp(dot(n, normalize(vec3(-0.3, 0.82, 0.5))), 0.0, 1.0);
        float rim = pow(1.0 - clamp(dot(nv, vd), 0.0, 1.0), 2.2);

        // Slow crawling UV slime ripple on tar core
        vec2 uvScroll = vUv + (1.0 - uIsArm) * vec2(sin(uTime * 0.45 + vWorldPos.y * 2.0) * 0.03, -uTime * 0.035);
        // Decode sRGB texture into linear space so dark amber-black tar stays rich & horrifying (NEVER washes out white!)
        vec3 texRaw = texture2D(uMap, uvScroll).rgb;
        vec3 texCol = pow(max(texRaw, vec3(0.001)), vec3(2.2));
        // Darken tar core deeply while letting bruised drowned-flesh faces & arms read with morbid contrast
        vec3 tarBias = mix(vec3(0.32, 0.14, 0.06), vec3(0.54, 0.44, 0.36), uIsArm);
        vec3 base = texCol * pow(clamp(vTint, 0.0, 1.0), vec3(1.35)) * mix(vec3(1.0), tarBias * 2.1, 0.65);

        vec3 light = uFogColor * 0.32 + vec3(0.58, 0.48, 0.38) * (0.20 + key * 0.68);
        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.76, 0.94, dot(-ldir, uLampDir));
        float lampHit = min(1.35, uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * (10.0 / (5.5 + ld * ld * 0.22)));
        light += vec3(0.88, 0.70, 0.42) * lampHit;

        // Oily wet dark-amber tar specular gleam (never blows out to white!)
        float wet = pow(clamp(dot(nv, normalize(vec3(-0.2, 0.86, 0.46) + vd)), 0.0, 1.0), 34.0);
        vec3 col = base * light + vec3(0.36, 0.19, 0.07) * (wet * (0.45 + uPulse * 0.30) + lampHit * 0.16);
        // Visceral dark-crimson/amber pulse when actively snaring player's ankles!
        float heartbeat = 0.5 + 0.5 * sin(uTime * 7.5);
        col += vec3(0.34, 0.10, 0.03) * rim * (uPulse * 0.35 + uSnare * (0.55 + heartbeat * 0.45));
        col = mix(col, vec3(0.18, 0.30, 0.08), clamp(uRecoil * 0.55, 0.0, 0.6));

        float fogF = 1.0 - exp(-pow(vDist * uFogDensity, 1.5));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));
        gl_FragColor = vec4(clamp(col, 0.0, 0.96), 1.0);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// 1. OVERWATCHER EYE — Autonomous Bio-Mechanical Surveillance Pod ("The Eyes")
// ---------------------------------------------------------------------------

export class OverwatcherEye {
  public readonly group = new THREE.Group();
  private body = new THREE.Group();
  private faceWrap = new THREE.Group();
  private fallbackVisual = new THREE.Group();
  private gyroRing: THREE.Object3D | null = null;
  private shutterNode: THREE.Object3D | null = null;
  private lensNode: THREE.Object3D | null = null;
  private lensMat: THREE.MeshStandardMaterial | null = null;
  private probeClaws: Array<{ node: THREE.Object3D; restRot: THREE.Euler }> = [];
  private fallbackIrisMat: THREE.MeshBasicMaterial;
  private fallbackIrisMesh: THREE.Mesh;
  private fallbackHalo: THREE.Group;
  private coneMesh: THREE.Mesh;
  private coneMat: THREE.ShaderMaterial;
  private spotLight: THREE.PointLight;
  private sparkBurst: THREE.Points;
  private sparkVels: Float32Array;
  private sparkLife = 0;

  private waypoints: THREE.Vector3[];
  private wpIdx = 0;
  private speed: number;
  public alert = 0; // 0..1 lock-on intensity
  public detectedPlayer = false;
  public blinded = false;
  public blindTimer = 0;
  public shutterClick = false; // true on frame aperture slams shut/snaps
  private prevAlertBucket = 0;
  private lockedCooldown = 0;
  private lookYaw = 0;
  private lookPitch = 0.34;
  private gyroSpin = 0;

  constructor(waypoints: THREE.Vector3[], opts: { speed?: number; beamLength?: number; beamRadius?: number } = {}) {
    this.waypoints = waypoints.length > 0 ? waypoints : [new THREE.Vector3(0, 3.8, 0)];
    this.speed = opts.speed ?? 2.1;
    const beamLen = opts.beamLength ?? 10.5;
    const beamRad = opts.beamRadius ?? 2.3;

    // Lightweight immediate fallback proxy (hidden the instant overwatcher_eye.glb attaches!)
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x7b6a46, roughness: 0.38, metalness: 0.72 });
    const enamelMat = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.46, metalness: 0.45 });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), enamelMat);
    shell.scale.set(1.0, 0.88, 1.08);
    this.fallbackVisual.add(shell);
    this.fallbackHalo = new THREE.Group();
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.50, 0.018, 6, 16), brassMat);
    halo.rotation.x = Math.PI * 0.5;
    halo.position.y = 0.24;
    this.fallbackHalo.add(halo);
    this.fallbackVisual.add(this.fallbackHalo);
    this.fallbackIrisMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false });
    this.fallbackIrisMesh = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), this.fallbackIrisMat);
    this.fallbackIrisMesh.position.set(0, 0, 0.40);
    this.fallbackVisual.add(this.fallbackIrisMesh);
    this.body.add(this.fallbackVisual);

    // Sculpted Blender GLB container rotated PI around Y so Blender +Y faces Three.js +Z
    this.faceWrap.rotation.y = Math.PI;
    this.body.add(this.faceWrap);

    // Volumetric Fresnel scanning searchlight cone extending forward (+Z)
    const coneGeo = new THREE.ConeGeometry(beamRad, beamLen, 18, 1, true);
    coneGeo.translate(0, -beamLen * 0.5, 0);
    coneGeo.rotateX(-Math.PI * 0.5);
    this.coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffe19c) },
        uOpacity: { value: 0.14 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNV;
        varying vec3 vVD;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNV = normalize(normalMatrix * normal);
          vVD = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNV;
        varying vec3 vVD;
        void main() {
          float edge = pow(abs(dot(normalize(vNV), normalize(vVD))), 1.35);
          float fade = smoothstep(0.0, 0.84, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
          float scan = 0.88 + 0.12 * sin(vUv.y * 36.0 - uTime * 9.0);
          float a = edge * fade * uOpacity * scan;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    this.coneMesh = new THREE.Mesh(coneGeo, this.coneMat);
    this.coneMesh.position.set(0, 0, 0.42);
    this.body.add(this.coneMesh);

    this.spotLight = new THREE.PointLight(0xffd27a, 3.2, 13, 1.45);
    this.spotLight.position.set(0, -0.20, 1.35);
    this.body.add(this.spotLight);

    // Spark particles when shot/blinded
    const spCount = 24;
    const spPos = new Float32Array(spCount * 3);
    this.sparkVels = new Float32Array(spCount * 3);
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    this.sparkBurst = new THREE.Points(
      spGeo,
      new THREE.PointsMaterial({ color: 0xffc864, size: 0.14, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.sparkBurst.visible = false;
    this.body.add(this.sparkBurst);

    this.group.add(this.body);
    this.group.position.copy(this.waypoints[0]);

    // Attach sculpted Blender GLB asynchronously
    loadCanonProto('eye')
      .then((proto) => {
        const clone = proto.clone(true);
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.frustumCulled = false;
          // Clone material so per-instance crimson lock-on tinting never leaks between Eyes
          if (m.material) {
            const mat = (m.material as THREE.MeshStandardMaterial).clone();
            if (m.geometry.attributes.color && m.name !== 'Eye_Lens') {
              mat.vertexColors = true;
            }
            if (m.name === 'Eye_Lens') {
              mat.emissive = new THREE.Color(0xffcc66);
              mat.emissiveIntensity = 1.35;
              this.lensMat = mat;
              this.lensNode = m;
            }
            m.material = mat;
          }
          if (m.name === 'Eye_GyroRing') this.gyroRing = m;
          else if (m.name === 'Eye_Shutter') this.shutterNode = m;
          else if (m.name.startsWith('Eye_ProbeClaw_')) {
            this.probeClaws.push({ node: m, restRot: m.rotation.clone() });
          }
        });
        this.faceWrap.add(clone);
        this.fallbackVisual.visible = false;
      })
      .catch(() => {
        /* keep fallback proxy */
      });
  }

  /** Shooting the Overwatcher Eye shatters/blinds its optical lens for `duration` seconds! */
  public hitBlind(duration = 8.0): void {
    this.blindTimer = Math.max(this.blindTimer, duration);
    this.blinded = true;
    this.alert = 0;
    this.detectedPlayer = false;
    this.sparkLife = 1.1;
    this.sparkBurst.visible = true;
    const posAttr = this.sparkBurst.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setXYZ(i, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12, 0.42);
      this.sparkVels[i * 3] = (Math.random() - 0.5) * 3.8;
      this.sparkVels[i * 3 + 1] = (Math.random() - 0.2) * 3.4;
      this.sparkVels[i * 3 + 2] = 0.8 + Math.random() * 2.6;
    }
    posAttr.needsUpdate = true;
  }

  /**
   * Returns `true` on the exact frame the Eye locks onto the player (for audio/alert triggers).
   */
  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    opts: { maxDetectDist?: number; canDetect?: boolean; colliders?: BoxCollider[] } = {}
  ): boolean {
    const maxDist = opts.maxDetectDist ?? 13.5;
    const canDetect = (opts.canDetect ?? true) && !this.blinded;
    this.lockedCooldown = Math.max(0, this.lockedCooldown - dt);
    this.shutterClick = false;
    this.coneMat.uniforms.uTime.value = elapsed;

    // Update spark burst if recently shot
    if (this.sparkLife > 0) {
      this.sparkLife = Math.max(0, this.sparkLife - dt);
      const posAttr = this.sparkBurst.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        this.sparkVels[i * 3 + 1] -= 6.5 * dt;
        posAttr.setXYZ(
          i,
          posAttr.getX(i) + this.sparkVels[i * 3] * dt,
          posAttr.getY(i) + this.sparkVels[i * 3 + 1] * dt,
          posAttr.getZ(i) + this.sparkVels[i * 3 + 2] * dt
        );
      }
      posAttr.needsUpdate = true;
      (this.sparkBurst.material as THREE.PointsMaterial).opacity = Math.min(1, this.sparkLife * 1.4);
      if (this.sparkLife <= 0) this.sparkBurst.visible = false;
    }

    // Handle blinded/damaged spinout state
    if (this.blindTimer > 0) {
      this.blindTimer = Math.max(0, this.blindTimer - dt);
      this.blinded = this.blindTimer > 0;
      this.alert = 0;
      this.detectedPlayer = false;
      this.body.position.y = Math.sin(elapsed * 9.0) * 0.16 - 0.18;
      this.lookYaw += dt * (2.6 + Math.sin(elapsed * 7) * 1.4);
      this.lookPitch = 0.65 + Math.sin(elapsed * 11) * 0.28;
      this.body.rotation.set(this.lookPitch, this.lookYaw, Math.sin(elapsed * 13) * 0.35, 'YXZ');
      const flicker = Math.sin(elapsed * 47) > 0.65 ? 1 : 0;
      this.coneMesh.visible = flicker > 0;
      this.coneMat.uniforms.uOpacity.value = 0.05;
      this.spotLight.intensity = flicker * 1.2;
      this.spotLight.color.setHex(0xff9944);
      if (this.lensMat) {
        this.lensMat.emissive.setHex(0x220a04);
        this.lensMat.emissiveIntensity = 0.25 + flicker * 0.4;
      }
      return false;
    }

    this.coneMesh.visible = true;

    // Hover along patrol route (zero allocations)
    if (this.waypoints.length > 1) {
      const target = this.waypoints[this.wpIdx];
      _cmV1.subVectors(target, this.group.position);
      const d = _cmV1.length();
      const moveSpeed = this.alert > 0.3 ? this.speed * 0.32 : this.speed;
      if (d < 0.25) {
        this.wpIdx = (this.wpIdx + 1) % this.waypoints.length;
      } else {
        this.group.position.addScaledVector(_cmV1.divideScalar(d), Math.min(d, moveSpeed * dt));
      }
    }

    // Levitation bob + canted gyro halo accelerating violently on crimson lock-on!
    this.body.position.y = Math.sin(elapsed * 2.15) * 0.14;
    this.gyroSpin += dt * (1.6 + this.alert * 9.5);
    if (this.gyroRing) {
      this.gyroRing.rotation.y = this.gyroSpin;
    }
    this.fallbackHalo.rotation.y = this.gyroSpin;

    // Check if player is inside the Eye's forward optical cone AND unobstructed by walls (using WORLD quaternion!)
    this.body.getWorldPosition(_cmV1);
    _cmV2.set(playerPos.x - _cmV1.x, playerPos.y + 1.1 - _cmV1.y, playerPos.z - _cmV1.z);
    const dist = _cmV2.length();
    this.body.getWorldDirection(_cmV3).normalize();
    const dot = dist > 0.01 ? (_cmV2.x * _cmV3.x + _cmV2.y * _cmV3.y + _cmV2.z * _cmV3.z) / dist : 0;

    _cmV4.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
    const blocked = canDetect && dist < maxDist && dot > 0.66 && segmentBlockedByColliders(_cmV1, _cmV4, opts.colliders);
    const inBeam = canDetect && dist < maxDist && dot > 0.66 && !blocked;
    const wasDetected = this.detectedPlayer;

    if (inBeam) {
      this.alert = Math.min(1, this.alert + dt * 1.55);
      const wantYaw = Math.atan2(_cmV2.x, _cmV2.z);
      let diff = wantYaw - this.lookYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.lookYaw += diff * Math.min(1, dt * 7.2);
      const horiz = Math.max(0.5, Math.hypot(_cmV2.x, _cmV2.z));
      const wantPitch = THREE.MathUtils.clamp(-Math.atan2(_cmV2.y, horiz), -0.1, 0.85);
      this.lookPitch = THREE.MathUtils.lerp(this.lookPitch, wantPitch, Math.min(1, dt * 6.5));
    } else {
      this.alert = Math.max(0, this.alert - dt * 0.6);
      let patrolYaw = Math.sin(elapsed * 0.55) * 1.25;
      if (this.waypoints.length > 1) {
        const nextWp = this.waypoints[this.wpIdx];
        patrolYaw = Math.atan2(nextWp.x - this.group.position.x, nextWp.z - this.group.position.z) + Math.sin(elapsed * 0.9) * 0.55;
      }
      let diff = patrolYaw - this.lookYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.lookYaw += diff * Math.min(1, dt * 2.2);
      this.lookPitch = THREE.MathUtils.lerp(this.lookPitch, 0.34 + Math.sin(elapsed * 0.7) * 0.1, Math.min(1, dt * 2.5));
    }

    // Subtle mechanical shudder when locked on
    const lockRoll = this.alert > 0.5 ? Math.sin(elapsed * 31) * 0.045 * this.alert : 0;
    this.body.rotation.set(this.lookPitch, this.lookYaw, lockRoll, 'YXZ');

    // Physically snap 6-blade camera aperture shutter & twitch underside sample claws!
    const bucket = Math.floor(this.alert * 3.5);
    if (bucket !== this.prevAlertBucket && this.alert > 0.18) {
      this.shutterClick = true;
    }
    this.prevAlertBucket = bucket;
    if (this.shutterNode) {
      this.shutterNode.rotation.z = this.alert * 0.62 + Math.sin(elapsed * 3.0) * 0.04;
      const sc = 1.0 - this.alert * 0.11;
      this.shutterNode.scale.set(sc, 1.0, sc);
    }
    for (let i = 0; i < this.probeClaws.length; i++) {
      const pc = this.probeClaws[i];
      const twitch = Math.sin(elapsed * (3.2 + this.alert * 11.0) + i * 2.1) * (0.06 + this.alert * 0.18);
      pc.node.rotation.x = pc.restRot.x + twitch;
      pc.node.rotation.z = pc.restRot.z + Math.cos(elapsed * 4.1 + i) * 0.05;
    }

    // Shift bloodshot optical dome & spotlight from solemn gold to burning crimson (zero alloc!)
    _cmTint.copy(_cmGold).lerp(_cmCrimson, this.alert);
    if (this.lensMat) {
      this.lensMat.emissive.copy(_cmTint);
      this.lensMat.emissiveIntensity = 1.15 + this.alert * 1.45 + Math.sin(elapsed * 14) * 0.15 * this.alert;
    }
    if (this.lensNode) {
      const pulse = 1.0 + this.alert * 0.10 + Math.sin(elapsed * 10) * 0.03 * this.alert;
      this.lensNode.scale.set(pulse, 0.54 * pulse, pulse);
    }
    this.fallbackIrisMat.color.copy(_cmTint);
    this.fallbackIrisMesh.scale.setScalar(1.0 + this.alert * 0.22);
    this.coneMat.uniforms.uColor.value.copy(_cmTint);
    this.coneMat.uniforms.uOpacity.value = 0.14 + this.alert * 0.16;
    this.spotLight.color.copy(_cmTint);
    this.spotLight.intensity = 3.0 + this.alert * 4.2;

    this.detectedPlayer = this.alert > 0.76;
    if (this.detectedPlayer && !wasDetected && this.lockedCooldown <= 0) {
      this.lockedCooldown = 6.2;
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------------------
// 2. TEARS HUSK — Breached Capsule Subject / Quantum Phase-Stalker
// ---------------------------------------------------------------------------

export interface HuskUpdateResult {
  gurgled: boolean;
  blinked: boolean;
  seizing: boolean;
}

export class TearsHusk {
  public readonly group = new THREE.Group();
  public readonly material: THREE.ShaderMaterial;
  public readonly hitMeshes: THREE.Object3D[] = [];

  private faceWrap = new THREE.Group();
  private fallbackVisual = new THREE.Group();
  private glbLoaded = false;

  // Articulated Blender GLB bone nodes + rest transforms
  private torsoNode: THREE.Object3D | null = null;
  private headNode: THREE.Object3D | null = null;
  private armLU: THREE.Object3D | null = null;
  private armLF: THREE.Object3D | null = null;
  private armLH: THREE.Object3D | null = null;
  private armRU: THREE.Object3D | null = null;
  private armRF: THREE.Object3D | null = null;
  private armRH: THREE.Object3D | null = null;
  private legL: THREE.Object3D | null = null;
  private legR: THREE.Object3D | null = null;
  private restRot = new Map<THREE.Object3D, THREE.Euler>();
  private restPos = new Map<THREE.Object3D, THREE.Vector3>();

  // Canon Red Test green-brown visceral spray burst when shot!
  private sprayPoints: THREE.Points;
  private sprayVels: Float32Array;
  private sprayLife = 0;

  public stagger = 0;
  public phase = 0;
  public stride = 0;
  public alert = 0;
  public active = false;
  public dead = false;

  private seizureTimer = 0;
  private nextSeizureIn = 2.4;
  private blinkCooldown = 3.8;
  private gurgleCooldown = 2.2;

  constructor(fogColor: THREE.Color, opts: { fogDensity?: number; scale?: number } = {}) {
    const fogDensity = opts.fogDensity ?? 0.015;
    this.material = createTearsHuskGlbMaterial(fogColor, null, fogDensity);

    // Lightweight immediate silhouette proxy while GLB resolves (takes ~15ms once cached)
    const proxyBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 1.5, 7), this.material);
    proxyBody.position.y = 1.05;
    proxyBody.frustumCulled = false;
    this.fallbackVisual.add(proxyBody);
    this.hitMeshes.push(proxyBody);
    this.group.add(this.fallbackVisual);

    // Sculpted GLB container (Blender +Y -> Three.js +Z)
    this.faceWrap.rotation.y = Math.PI;
    this.group.add(this.faceWrap);

    // Green-brown Lord's Tears fluid wound-spray particles (Red Test canon!)
    const pCount = 28;
    const pPos = new Float32Array(pCount * 3);
    this.sprayVels = new Float32Array(pCount * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    this.sprayPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0x4c6e1e, size: 0.16, transparent: true, opacity: 0.9, depthWrite: false })
    );
    this.sprayPoints.visible = false;
    this.group.add(this.sprayPoints);

    if (opts.scale) this.group.scale.setScalar(opts.scale);

    // Load & kinematically chain the sculpted Blender GLB
    loadCanonProto('husk')
      .then((proto) => {
        const clone = proto.clone(true);
        let fleshMap: THREE.Texture | null = null;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const std = m.material as THREE.MeshStandardMaterial | undefined;
          if (std && std.name === 'CM_HuskFlesh' && std.map && !fleshMap) {
            fleshMap = std.map;
          }
        });
        if (fleshMap) {
          this.material.uniforms.uMap.value = fleshMap;
          (fleshMap as THREE.Texture).wrapS = THREE.RepeatWrapping;
          (fleshMap as THREE.Texture).wrapT = THREE.RepeatWrapping;
          (fleshMap as THREE.Texture).magFilter = THREE.NearestFilter;
          (fleshMap as THREE.Texture).minFilter = THREE.NearestFilter;
        }

        // Apply custom Tears-flesh PS1 horror shader to all flesh parts; keep rubber mask & brass ring crisp
        this.hitMeshes.length = 0;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.frustumCulled = false;
          this.hitMeshes.push(m);
          const std = m.material as THREE.MeshStandardMaterial | undefined;
          if (!std || std.name === 'CM_HuskFlesh') {
            m.material = this.material;
          } else {
            const mat = std.clone();
            if (m.geometry.attributes.color) mat.vertexColors = true;
            m.material = mat;
          }
        });

        this.faceWrap.add(clone);
        this.faceWrap.updateMatrixWorld(true);

        this.torsoNode = clone.getObjectByName('Husk_Torso') ?? null;
        this.headNode = clone.getObjectByName('Husk_Head') ?? null;
        this.armLU = clone.getObjectByName('Husk_ArmL_Upper') ?? null;
        this.armLF = clone.getObjectByName('Husk_ArmL_Fore') ?? null;
        this.armLH = clone.getObjectByName('Husk_ArmL_Hand') ?? null;
        this.armRU = clone.getObjectByName('Husk_ArmR_Upper') ?? null;
        this.armRF = clone.getObjectByName('Husk_ArmR_Fore') ?? null;
        this.armRH = clone.getObjectByName('Husk_ArmR_Hand') ?? null;
        this.legL = clone.getObjectByName('Husk_LegL') ?? null;
        this.legR = clone.getObjectByName('Husk_LegR') ?? null;

        // Build real kinematic chains using attach() so world poses stay locked on reparent!
        if (this.torsoNode) {
          if (this.headNode) this.torsoNode.attach(this.headNode);
          if (this.armLU) this.torsoNode.attach(this.armLU);
          if (this.armRU) this.torsoNode.attach(this.armRU);
        }
        if (this.armLU && this.armLF) this.armLU.attach(this.armLF);
        if (this.armLF && this.armLH) this.armLF.attach(this.armLH);
        if (this.armRU && this.armRF) this.armRU.attach(this.armRF);
        if (this.armRF && this.armRH) this.armRF.attach(this.armRH);

        for (const n of [
          this.torsoNode,
          this.headNode,
          this.armLU,
          this.armLF,
          this.armLH,
          this.armRU,
          this.armRF,
          this.armRH,
          this.legL,
          this.legR,
        ]) {
          if (n) {
            this.restRot.set(n, n.rotation.clone());
            this.restPos.set(n, n.position.clone());
          }
        }
        this.fallbackVisual.visible = false;
        this.glbLoaded = true;
      })
      .catch(() => {
        /* keep fallback */
      });
  }

  /** Shooting triggers violent convulsions + sprays green-brown Lord's Tears fluid without killing it! */
  public hitStagger(duration = 2.0): void {
    this.stagger = Math.max(this.stagger, duration);
    this.phase = 0.92;
    this.seizureTimer = 0.65;
    this.sprayLife = 0.85;
    this.sprayPoints.visible = true;
    const posAttr = this.sprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setXYZ(i, (Math.random() - 0.5) * 0.22, 1.15 + (Math.random() - 0.5) * 0.35, 0.12);
      this.sprayVels[i * 3] = (Math.random() - 0.5) * 3.2;
      this.sprayVels[i * 3 + 1] = 0.6 + Math.random() * 2.4;
      this.sprayVels[i * 3 + 2] = 0.5 + Math.random() * 2.8;
    }
    posAttr.needsUpdate = true;
  }

  /**
   * Canon Herval Diary "molecules detach and reattach" quantum blink-lunge:
   * Periodically stutters forward through space when stalking/rushing at mid-range!
   */
  public tryQuantumBlink(
    targetPos: THREE.Vector3,
    bounds?: { minX?: number; maxX?: number; minZ?: number; maxZ?: number },
    colliders?: BoxCollider[]
  ): boolean {
    if (this.stagger > 0 || this.blinkCooldown > 0) return false;
    const p = this.group.position;
    const dx = targetPos.x - p.x;
    const dz = targetPos.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 3.4 || dist > 11.5) return false;

    // Never blink through a solid wall!
    if (colliders && colliders.length > 0) {
      _cmV1.set(p.x, p.y + 1.1, p.z);
      _cmV4.set(targetPos.x, targetPos.y + 1.1, targetPos.z);
      if (segmentBlockedByColliders(_cmV1, _cmV4, colliders)) return false;
    }

    this.blinkCooldown = 4.6 + Math.random() * 2.4;
    this.phase = 0.98;
    this.seizureTimer = 0.42;
    const step = Math.min(1.65, dist - 2.1);
    if (colliders && colliders.length > 0) {
      moveWithHorizontalCollisions(p, (dx / dist) * step, (dz / dist) * step, 0.35, 1.85, colliders);
    } else {
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
    }
    if (bounds) {
      if (bounds.minX !== undefined) p.x = Math.max(bounds.minX, p.x);
      if (bounds.maxX !== undefined) p.x = Math.min(bounds.maxX, p.x);
      if (bounds.minZ !== undefined) p.z = Math.max(bounds.minZ, p.z);
      if (bounds.maxZ !== undefined) p.z = Math.min(bounds.maxZ, p.z);
    }
    return true;
  }

  public update(dt: number, elapsed: number, mode: 'idle' | 'stalk' | 'rush' | 'maul' = 'stalk'): HuskUpdateResult {
    this.stagger = Math.max(0, this.stagger - dt);
    this.phase = Math.max(0, this.phase - dt * 1.45);
    this.blinkCooldown = Math.max(0, this.blinkCooldown - dt);
    this.gurgleCooldown = Math.max(0, this.gurgleCooldown - dt);

    // Jacob's Ladder high-frequency head seizure bursts!
    this.nextSeizureIn -= dt;
    if (this.nextSeizureIn <= 0 && mode !== 'idle') {
      this.seizureTimer = 0.32 + Math.random() * 0.25;
      this.nextSeizureIn = mode === 'rush' ? 1.4 + Math.random() * 1.4 : 3.2 + Math.random() * 2.8;
    }
    this.seizureTimer = Math.max(0, this.seizureTimer - dt);
    const seizing = this.seizureTimer > 0;

    let gurgled = false;
    if (this.gurgleCooldown <= 0 && mode !== 'idle' && this.stagger <= 0) {
      this.gurgleCooldown = mode === 'rush' ? 2.4 + Math.random() * 1.6 : 4.2 + Math.random() * 2.5;
      gurgled = true;
    }

    // Update green-brown fluid spray particles
    if (this.sprayLife > 0) {
      this.sprayLife = Math.max(0, this.sprayLife - dt);
      const posAttr = this.sprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        this.sprayVels[i * 3 + 1] -= 7.8 * dt;
        posAttr.setXYZ(
          i,
          posAttr.getX(i) + this.sprayVels[i * 3] * dt,
          Math.max(0.05, posAttr.getY(i) + this.sprayVels[i * 3 + 1] * dt),
          posAttr.getZ(i) + this.sprayVels[i * 3 + 2] * dt
        );
      }
      posAttr.needsUpdate = true;
      (this.sprayPoints.material as THREE.PointsMaterial).opacity = Math.min(1, this.sprayLife * 1.6);
      if (this.sprayLife <= 0) this.sprayPoints.visible = false;
    }

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uStagger.value = THREE.MathUtils.clamp(this.stagger / 2.0, 0, 1);
    this.material.uniforms.uPhase.value = this.phase;
    this.material.uniforms.uAlert.value = mode === 'rush' || mode === 'maul' ? 1.0 : mode === 'stalk' ? 0.55 : 0.12;
    this.material.uniforms.uSeizure.value = seizing ? 1.0 : 0.0;

    if (!this.glbLoaded) {
      return { gurgled, blinked: false, seizing };
    }

    const setAdd = (n: THREE.Object3D | null, rx: number, ry: number, rz: number) => {
      if (!n) return;
      const r = this.restRot.get(n);
      if (!r) return;
      n.rotation.set(r.x + rx, r.y + ry, r.z + rz);
    };

    // Remember: inside faceWrap (rotation.y = Math.PI), Blender +Y is GLB -Z:
    //   torso rx < 0 hunches FORWARD; rx > 0 recoils BACKWARD.
    //   hanging limbs (arm/leg along -Y): rx > 0 swings FORWARD toward -Z; rx < 0 swings BACKWARD.
    const s = this.stride;
    if (this.stagger > 0) {
      // Violent Red-Test convulsive recoil ("convulsions... did not fall")
      setAdd(this.torsoNode, 0.36 + Math.sin(elapsed * 34) * 0.16, Math.sin(elapsed * 21) * 0.14, Math.sin(elapsed * 28) * 0.24);
      setAdd(this.headNode, 0.45 + Math.cos(elapsed * 42) * 0.22, Math.sin(elapsed * 46) * 0.44, Math.cos(elapsed * 33) * 0.42);
      setAdd(this.armLU, 0.95 + Math.sin(elapsed * 26) * 0.25, 0, 0.48);
      setAdd(this.armRU, 0.95 - Math.sin(elapsed * 26) * 0.25, 0, -0.48);
      setAdd(this.armLF, 0.65, 0, 0);
      setAdd(this.armRF, 0.65, 0, 0);
      return { gurgled, blinked: false, seizing: true };
    }

    if (mode === 'maul') {
      // Ferocious hunched downward tearing/clawing over a downed guard!
      setAdd(this.torsoNode, -0.78 + Math.sin(elapsed * 15) * 0.14, Math.sin(elapsed * 12) * 0.12, Math.sin(elapsed * 11) * 0.18);
      setAdd(this.headNode, 0.35 + Math.sin(elapsed * 36) * 0.14, Math.sin(elapsed * 22) * 0.32, 0.34);
      setAdd(this.armLU, 1.45 + Math.sin(elapsed * 18) * 0.65, 0, 0.22);
      setAdd(this.armRU, 1.45 - Math.sin(elapsed * 18) * 0.65, 0, -0.22);
      setAdd(this.armLF, 0.55 + Math.max(0, Math.sin(elapsed * 18)) * 0.45, 0, 0);
      setAdd(this.armRF, 0.55 + Math.max(0, -Math.sin(elapsed * 18)) * 0.45, 0, 0);
      setAdd(this.armLH, 0.45 + Math.sin(elapsed * 24) * 0.3, 0, 0);
      setAdd(this.armRH, 0.45 - Math.sin(elapsed * 24) * 0.3, 0, 0);
      return { gurgled, blinked: false, seizing: true };
    }

    const rush = mode === 'rush' ? 1.0 : 0.0;
    const hunch = mode === 'idle' ? 0.18 : 0.36 + rush * 0.28;
    // Asymmetric withered-leg limp drop on torso
    if (this.torsoNode) {
      const rp = this.restPos.get(this.torsoNode);
      if (rp) {
        this.torsoNode.position.y = rp.y - rush * 0.10 + Math.abs(Math.sin(s)) * (0.04 + rush * 0.05) - Math.max(0, Math.sin(s)) * 0.06;
      }
    }
    setAdd(
      this.torsoNode,
      -hunch + Math.sin(s * 2) * 0.07,
      Math.sin(s) * (0.12 + rush * 0.10),
      Math.sin(s) * (0.11 + rush * 0.11) + (seizing ? Math.sin(elapsed * 34) * 0.07 : 0)
    );

    // Jacob's Ladder 38Hz crooked-neck head seizure + creepy broken-neck cocked stare!
    const szX = seizing ? Math.sin(elapsed * 43) * 0.24 : 0;
    const szY = seizing ? Math.cos(elapsed * 51) * 0.42 : 0;
    const szZ = seizing ? Math.sin(elapsed * 39) * 0.48 : 0;
    const crookedTilt = 0.26 + Math.sin(elapsed * 0.75) * 0.16;
    setAdd(this.headNode, hunch * 0.72 + Math.sin(elapsed * 1.6) * 0.07 + szX, szY, crookedTilt + szZ);

    // Hyper-elongated spider arms reach hungrily forward, knuckles almost brushing asphalt when rushing!
    const armSwingL = Math.sin(s) * (0.48 + rush * 0.42);
    const armSwingR = -Math.sin(s) * (0.48 + rush * 0.42);
    setAdd(this.armLU, 0.32 + rush * 0.78 + armSwingL, 0, 0.14 + rush * 0.10);
    setAdd(this.armRU, 0.32 + rush * 0.78 + armSwingR, 0, -0.14 - rush * 0.10);
    setAdd(this.armLF, 0.38 + Math.max(0, Math.sin(s)) * 0.48 + rush * 0.22, 0, 0);
    setAdd(this.armRF, 0.38 + Math.max(0, -Math.sin(s)) * 0.48 + rush * 0.22, 0, 0);
    // Spasming claw hands
    setAdd(this.armLH, 0.25 + Math.sin(elapsed * 9.5) * 0.22, 0, Math.cos(elapsed * 7.2) * 0.15);
    setAdd(this.armRH, 0.25 + Math.cos(elapsed * 10.2) * 0.22, 0, Math.sin(elapsed * 7.8) * 0.15);

    // Asymmetric withered leg gait (left leg drags stiffly, right leg strides hard)
    setAdd(this.legL, Math.sin(s) * (0.24 + rush * 0.22) - 0.10, 0, 0.08);
    setAdd(this.legR, -Math.sin(s) * (0.44 + rush * 0.40), 0, -0.04);

    return { gurgled, blinked: false, seizing };
  }
}

// ---------------------------------------------------------------------------
// 3. SEEP MASS — Churning Absorbed-Flesh Tar Surge with Ankle-Snare Mechanic
// ---------------------------------------------------------------------------

export interface SeepUpdateResult {
  proximity: number;
  grabbing: boolean;
  slowFactor: number;
  justGrabbed: boolean;
  whisperTick: boolean;
}

export class SeepMass {
  public readonly group = new THREE.Group();
  public readonly material: THREE.ShaderMaterial;
  public readonly hitMeshes: THREE.Object3D[] = [];

  private armMaterial: THREE.ShaderMaterial;
  private faceWrap = new THREE.Group();
  private fallbackVisual = new THREE.Group();
  private glbArms: Array<{ node: THREE.Object3D; restRot: THREE.Euler; restScale: THREE.Vector3; phase: number; speed: number; reach: number }> = [];
  private glowLight: THREE.PointLight;
  private radius: number;

  public grabbing = false;
  private wasGrabbing = false;
  private recoilTimer = 0;
  private whisperCooldown = 2.6;

  constructor(fogColor: THREE.Color, opts: { radius?: number; armCount?: number; fogDensity?: number } = {}) {
    this.radius = opts.radius ?? 1.15;
    const fogDensity = opts.fogDensity ?? 0.015;
    this.material = createSeepGlbMaterial(fogColor, null, fogDensity, false);
    this.armMaterial = createSeepGlbMaterial(fogColor, null, fogDensity, true);

    // Lightweight immediate mound fallback until seep_mass.glb resolves
    const moundGeo = new THREE.SphereGeometry(this.radius, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
    moundGeo.scale(1.1, 0.46, 1.0);
    const mound = new THREE.Mesh(moundGeo, this.material);
    mound.frustumCulled = false;
    this.fallbackVisual.add(mound);
    this.hitMeshes.push(mound);
    this.group.add(this.fallbackVisual);

    this.faceWrap.rotation.y = Math.PI;
    const scaleFactor = this.radius / 1.15;
    this.faceWrap.scale.setScalar(scaleFactor);
    this.group.add(this.faceWrap);

    // Sickly warm amber glow seeping from within the tar core (flares when snaring!)
    this.glowLight = new THREE.PointLight(0x8a3e10, 0.8, 5.5, 1.8);
    this.glowLight.position.set(0, 0.55 * scaleFactor, 0);
    this.group.add(this.glowLight);

    loadCanonProto('seep')
      .then((proto) => {
        const clone = proto.clone(true);
        let tarMap: THREE.Texture | null = null;
        let armMap: THREE.Texture | null = null;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const std = m.material as THREE.MeshStandardMaterial | undefined;
          if (m.name === 'Seep_Core' && std?.map) tarMap = std.map;
          if (m.name.startsWith('Seep_Arm_') && std?.map && !armMap) armMap = std.map;
        });
        if (tarMap) {
          (tarMap as THREE.Texture).wrapS = THREE.RepeatWrapping;
          (tarMap as THREE.Texture).wrapT = THREE.RepeatWrapping;
          this.material.uniforms.uMap.value = tarMap;
        }
        if (armMap) {
          (armMap as THREE.Texture).wrapS = THREE.RepeatWrapping;
          (armMap as THREE.Texture).wrapT = THREE.RepeatWrapping;
          this.armMaterial.uniforms.uMap.value = armMap;
        }

        this.hitMeshes.length = 0;
        let idx = 0;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.frustumCulled = false;
          this.hitMeshes.push(m);
          if (m.name === 'Seep_Core') {
            m.material = this.material;
          } else if (m.name.startsWith('Seep_Arm_')) {
            m.material = this.armMaterial;
            this.glbArms.push({
              node: m,
              restRot: m.rotation.clone(),
              restScale: m.scale.clone(),
              phase: idx * 1.47,
              speed: 1.9 + (idx % 3) * 0.55,
              reach: 0,
            });
            idx++;
          }
        });
        this.faceWrap.add(clone);
        this.fallbackVisual.visible = false;
      })
      .catch(() => {
        /* keep fallback */
      });
  }

  /** Shooting the tar mass forces its grasping hands to recoil & release the player! */
  public hitRecoil(duration = 2.8): void {
    this.recoilTimer = Math.max(this.recoilTimer, duration);
    this.grabbing = false;
  }

  public update(dt: number, elapsed: number, targetPos?: THREE.Vector3): SeepUpdateResult {
    this.recoilTimer = Math.max(0, this.recoilTimer - dt);
    this.whisperCooldown = Math.max(0, this.whisperCooldown - dt);
    this.material.uniforms.uTime.value = elapsed;
    this.armMaterial.uniforms.uTime.value = elapsed;

    let proximity = 0;
    let dist = 99;
    const wp = _cmV1;
    if (targetPos) {
      this.group.getWorldPosition(wp);
      dist = Math.hypot(targetPos.x - wp.x, targetPos.z - wp.z);
      const dy = Math.abs(targetPos.y - wp.y);
      if (dy < 2.8) {
        proximity = THREE.MathUtils.clamp(1 - (dist - 1.2) / 7.5, 0, 1);
      }
    }

    const snareDist = this.radius + 0.92;
    this.grabbing = this.recoilTimer <= 0 && targetPos !== undefined && dist < snareDist && Math.abs(targetPos.y - wp.y) < 2.0;
    const justGrabbed = this.grabbing && !this.wasGrabbing;
    this.wasGrabbing = this.grabbing;

    let whisperTick = false;
    if (proximity > 0.28 && this.whisperCooldown <= 0) {
      this.whisperCooldown = this.grabbing ? 2.1 : 3.8 + Math.random() * 2.4;
      whisperTick = true;
    }

    const pulseTarget = this.recoilTimer > 0 ? 0.1 : proximity;
    const newPulse = THREE.MathUtils.lerp(this.material.uniforms.uPulse.value, pulseTarget, Math.min(1, dt * 3.8));
    const newSnare = THREE.MathUtils.lerp(this.material.uniforms.uSnare.value, this.grabbing ? 1.0 : 0.0, Math.min(1, dt * 6.0));
    const recoilNorm = THREE.MathUtils.clamp(this.recoilTimer / 2.8, 0, 1);

    this.material.uniforms.uPulse.value = newPulse;
    this.material.uniforms.uSnare.value = newSnare;
    this.material.uniforms.uRecoil.value = recoilNorm;
    this.armMaterial.uniforms.uPulse.value = newPulse;
    this.armMaterial.uniforms.uSnare.value = newSnare;
    this.armMaterial.uniforms.uRecoil.value = recoilNorm;

    this.glowLight.intensity = 0.55 + newPulse * 1.15 + newSnare * (1.4 + Math.sin(elapsed * 8.5) * 0.55);

    // Animate all 5 sculpted crooked arms lunging & clawing hungrily toward the player (zero alloc)!
    let hasLocal = false;
    if (targetPos) {
      _cmV2.copy(targetPos);
      this.faceWrap.worldToLocal(_cmV2);
      hasLocal = true;
    }
    for (const a of this.glbArms) {
      a.reach = THREE.MathUtils.lerp(a.reach, this.recoilTimer > 0 ? -0.35 : proximity + (this.grabbing ? 0.35 : 0), Math.min(1, dt * 4.2));
      const frantic = this.grabbing ? 2.1 : 1.0;
      const w = Math.sin(elapsed * a.speed * frantic + a.phase);
      const w2 = Math.cos(elapsed * a.speed * 0.85 * frantic + a.phase);
      let leanX = w * (0.22 + Math.max(0, a.reach) * 0.34);
      let leanZ = w2 * (0.20 + Math.max(0, a.reach) * 0.28);

      if (hasLocal && a.reach > 0.1) {
        const toX = THREE.MathUtils.clamp(_cmV2.x - a.node.position.x, -1.2, 1.2);
        const toZ = THREE.MathUtils.clamp(_cmV2.z - a.node.position.z, -1.2, 1.2);
        leanX += toZ * 0.28 * a.reach;
        leanZ -= toX * 0.28 * a.reach;
      }

      a.node.rotation.set(a.restRot.x + leanX, a.restRot.y + w * 0.25, a.restRot.z + leanZ);
      const stretchY = THREE.MathUtils.clamp(0.84 + a.reach * 0.42, 0.52, 1.48);
      a.node.scale.set(a.restScale.x, a.restScale.y * stretchY, a.restScale.z);
    }

    return {
      proximity,
      grabbing: this.grabbing,
      slowFactor: this.grabbing ? 0.44 : 1.0,
      justGrabbed,
      whisperTick,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. HOLLOW MILITIA — Blessed Militia Stop-Motion Inquisitor & Arc Sentinel
// ---------------------------------------------------------------------------

export interface MilitiaUpdateResult {
  stepped: boolean;
  arcShock: boolean;
  frozenStare: boolean;
  distance: number;
}

export class HollowMilitia {
  public readonly group = new THREE.Group();
  public readonly hitMeshes: THREE.Object3D[] = [];

  private faceWrap = new THREE.Group();
  private fallbackVisual = new THREE.Group();
  private bodyNode: THREE.Object3D | null = null;
  private headNode: THREE.Object3D | null = null;
  private armLNode: THREE.Object3D | null = null;
  private armRNode: THREE.Object3D | null = null;
  private arcCoreNode: THREE.Object3D | null = null;
  private restRot = new Map<THREE.Object3D, THREE.Euler>();

  private arcLight: THREE.PointLight;
  private censerLight: THREE.PointLight;
  private lanceBolt: THREE.Line;
  private shockBolt: THREE.Line;
  private shockFlash = 0;

  private stepAccum = 0;
  private arcCooldown = 0;
  private ricochetTimer = 0;
  private stepParity = 1;
  public active = true;

  constructor() {
    // Immediate silhouette proxy while hollow_militia.glb resolves
    const coatMat = new THREE.MeshStandardMaterial({ color: 0x191820, roughness: 0.88, metalness: 0.08 });
    const proxy = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 1.9, 8), coatMat);
    proxy.position.y = 0.95;
    this.fallbackVisual.add(proxy);
    this.hitMeshes.push(proxy);
    this.group.add(this.fallbackVisual);

    // Sculpted GLB container (Blender +Y -> Three.js +Z)
    this.faceWrap.rotation.y = Math.PI;
    this.group.add(this.faceWrap);

    // Flickering violet magnetic-rail PointLight + warm swinging amber Tears censer PointLight
    this.arcLight = new THREE.PointLight(0xb996ff, 2.2, 9.0, 1.5);
    this.arcLight.position.set(-0.40, 2.38, 0.36);
    this.group.add(this.arcLight);

    this.censerLight = new THREE.PointLight(0xffa438, 1.35, 5.0, 1.8);
    this.censerLight.position.set(0.40, 0.72, 0.14);
    this.group.add(this.censerLight);

    // Live crackling jagged 3D violet-white lightning arc jumping between the lance rails!
    const boltPts = new Float32Array(10 * 3);
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(boltPts, 3));
    this.lanceBolt = new THREE.Line(
      boltGeo,
      new THREE.LineBasicMaterial({ color: 0xe6d4ff, transparent: true, opacity: 0.92 })
    );
    this.lanceBolt.frustumCulled = false;
    this.group.add(this.lanceBolt);

    // Blinding 3D arc-discharge bolt leaping straight to the player on close shock!
    const shockPts = new Float32Array(14 * 3);
    const shockGeo = new THREE.BufferGeometry();
    shockGeo.setAttribute('position', new THREE.BufferAttribute(shockPts, 3));
    this.shockBolt = new THREE.Line(
      shockGeo,
      new THREE.LineBasicMaterial({ color: 0xf4ecff, transparent: true, opacity: 0.95 })
    );
    this.shockBolt.frustumCulled = false;
    this.shockBolt.visible = false;
    this.group.add(this.shockBolt);

    // Load sculpted Blender GLB
    loadCanonProto('militia')
      .then((proto) => {
        const clone = proto.clone(true);
        this.hitMeshes.length = 0;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.frustumCulled = false;
          this.hitMeshes.push(m);
          if (m.material) {
            const mat = (m.material as THREE.MeshStandardMaterial).clone();
            if (m.geometry.attributes.color && !m.name.includes('ArcCore') && !m.name.includes('Vial') && !m.name.includes('Censer')) {
              mat.vertexColors = true;
            }
            if (m.name === 'Militia_BrassMask') {
              // Gleaming tarnished hammered brass catches flashlight beams dramatically!
              mat.metalness = 0.85;
              mat.roughness = 0.24;
            } else if (m.name === 'Militia_ArcCore') {
              mat.emissive = new THREE.Color(0xc8a4ff);
              mat.emissiveIntensity = 4.5;
            }
            m.material = mat;
          }
          if (m.name === 'Militia_Body') this.bodyNode = m;
          else if (m.name === 'Militia_Head') this.headNode = m;
          else if (m.name === 'Militia_ArmL') this.armLNode = m;
          else if (m.name === 'Militia_ArmR') this.armRNode = m;
          else if (m.name === 'Militia_ArcCore') this.arcCoreNode = m;
        });

        this.faceWrap.add(clone);
        this.faceWrap.updateMatrixWorld(true);

        // Parent head & arms cleanly under bodyNode so stop-motion posture lurches as one unit!
        if (this.bodyNode) {
          if (this.headNode) this.bodyNode.attach(this.headNode);
          if (this.armLNode) this.bodyNode.attach(this.armLNode);
          if (this.armRNode) this.bodyNode.attach(this.armRNode);
        }
        for (const n of [this.bodyNode, this.headNode, this.armLNode, this.armRNode]) {
          if (n) this.restRot.set(n, n.rotation.clone());
        }
        this.fallbackVisual.visible = false;
      })
      .catch(() => {
        /* keep fallback */
      });
  }

  /** Bullets ricochet off its hammered-brass death-mask with sparks, pushing it back & interrupting arc charge! */
  public hitRicochet(fromPos: THREE.Vector3): void {
    this.ricochetTimer = 2.3;
    this.arcCooldown = Math.max(this.arcCooldown, 2.5);
    const away = this.group.position.clone().sub(fromPos);
    away.y = 0;
    if (away.lengthSq() > 0.001) {
      away.normalize();
      this.group.position.addScaledVector(away, 0.85);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    advance = false,
    opts: { camera?: THREE.Camera; eyeAlert?: number; maxChaseDist?: number; minDist?: number; colliders?: BoxCollider[] } = {}
  ): MilitiaUpdateResult {
    this.ricochetTimer = Math.max(0, this.ricochetTimer - dt);
    this.arcCooldown = Math.max(0, this.arcCooldown - dt);
    this.shockFlash = Math.max(0, this.shockFlash - dt);

    const p = this.group.position;
    const dx = playerPos.x - p.x;
    const dz = playerPos.z - p.z;
    const dist = Math.hypot(dx, dz);

    // Check if the player is staring straight at the Hollow Militia (with LOS occlusion!)
    let playerStaring = false;
    if (opts.camera && dist < 30) {
      opts.camera.getWorldPosition(_cmV1);
      opts.camera.getWorldDirection(_cmV2);
      _cmV3.set(p.x - _cmV1.x, p.y + 1.45 - _cmV1.y, p.z - _cmV1.z).normalize();
      if (_cmV2.dot(_cmV3) > 0.66) {
        _cmV4.set(p.x, p.y + 1.45, p.z);
        playerStaring = !opts.colliders || !segmentBlockedByColliders(_cmV1, _cmV4, opts.colliders);
      }
    }

    const eyeSpotted = (opts.eyeAlert ?? 0) > 0.58;
    const maxChase = opts.maxChaseDist ?? 22.0;
    const minStop = opts.minDist ?? 2.35;
    // Freezes like an unblinking funeral statue if watched from afar (unless Eye tagged you or you get close!)
    const frozenStare = playerStaring && dist > 8.2 && !eyeSpotted && this.ricochetTimer <= 0;
    const shouldAdvance = this.ricochetTimer <= 0 && !frozenStare && (advance || eyeSpotted || (!playerStaring && dist < maxChase));

    // Uncanny 9fps quantized stop-motion clock!
    const qTime = Math.floor(elapsed * 9.0) / 9.0;

    // Stiff jerky yaw rotation toward intruder
    const targetYaw = Math.atan2(dx, dz);
    let diff = targetYaw - this.group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnRate = frozenStare ? 1.4 : 4.5;
    this.group.rotation.y += diff * Math.min(1, dt * turnRate);

    // Track live lance tip & censer positions for lights + 3D electric arcs
    const tipWorld = _cmV4.set(-0.40, 2.38, 0.36);
    if (this.arcCoreNode) {
      this.arcCoreNode.getWorldPosition(tipWorld);
      this.group.worldToLocal(tipWorld);
      this.arcCoreNode.rotation.y = elapsed * 8.5;
      this.arcCoreNode.rotation.x = elapsed * 5.2;
    }
    this.arcLight.position.copy(tipWorld);

    // Crackling magnetic-rail lance arc flicker + jagged 3D rail lightning!
    const spark = Math.sin(elapsed * 47) * Math.sin(elapsed * 19) > 0.25 ? 1.85 : 0.72;
    const shockBoost = this.shockFlash > 0 ? 5.5 : 0;
    this.arcLight.intensity = (1.8 + (shouldAdvance ? 0.9 : 0)) * spark + shockBoost;
    this.censerLight.intensity = 1.15 + Math.sin(elapsed * 5.5) * 0.25;

    // Throttle jagged lance lightning vertex upload to ~15Hz instead of 144Hz (zero visual loss, big potato win!)
    if (Math.floor(elapsed * 15) !== Math.floor((elapsed - dt) * 15)) {
      const boltAttr = this.lanceBolt.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < boltAttr.count; i++) {
        const f = i / (boltAttr.count - 1);
        const jx = (Math.random() - 0.5) * 0.14;
        const jy = -0.35 + f * 0.50 + (Math.random() - 0.5) * 0.08;
        const jz = (Math.random() - 0.5) * 0.14;
        boltAttr.setXYZ(i, tipWorld.x + jx, tipWorld.y + jy, tipWorld.z + jz);
      }
      boltAttr.needsUpdate = true;
    }

    // Articulated stop-motion posture animation
    const setAdd = (n: THREE.Object3D | null, rx: number, ry: number, rz: number) => {
      if (!n) return;
      const r = this.restRot.get(n);
      if (!r) return;
      n.rotation.set(r.x + rx, r.y + ry, r.z + rz);
    };

    if (this.ricochetTimer > 0) {
      // Staggered back from brass-mask bullet ricochet!
      setAdd(this.bodyNode, 0.22, Math.sin(elapsed * 22) * 0.14, Math.sin(elapsed * 18) * 0.12);
      setAdd(this.headNode, 0.32, Math.sin(elapsed * 28) * 0.25, 0.24);
      setAdd(this.armRNode, -0.25, 0, -0.22);
    } else if (frozenStare) {
      // Unnaturally dead-still funeral statue — only the eyeless brass mask cocks 18° slowly!
      const creepTilt = Math.sin(Math.floor(elapsed * 2.2) * 1.9) * 0.28;
      setAdd(this.bodyNode, -0.05, 0, 0);
      setAdd(this.headNode, 0.04, 0, creepTilt);
      setAdd(this.armLNode, Math.sin(elapsed * 1.4) * 0.06, 0, 0);
      setAdd(this.armRNode, 0.14, 0, 0);
    } else {
      // Uncanny 9fps stop-motion stalking posture!
      const headTick = Math.sin(Math.floor(elapsed * 3.5) * 2.7) * 0.22;
      const strideTilt = shouldAdvance ? -0.14 : -0.04;
      const stepLeanZ = shouldAdvance ? this.stepParity * 0.075 : 0;
      setAdd(this.bodyNode, strideTilt, Math.sin(qTime * 3.0) * 0.06, stepLeanZ);
      setAdd(this.headNode, 0.08 + Math.sin(qTime * 2.1) * 0.05, Math.cos(qTime * 1.7) * 0.08, headTick);
      // Swinging amber censer on left arm
      setAdd(this.armLNode, Math.sin(qTime * 4.2) * (shouldAdvance ? 0.34 : 0.10), 0, Math.cos(qTime * 3.1) * 0.08);
      // Raising 2.5m magnetic-rail arc lance forward when advancing or discharging!
      const lanceRaise = this.shockFlash > 0 ? 0.92 : shouldAdvance ? 0.56 + Math.sin(qTime * 5.0) * 0.12 : 0.08;
      setAdd(this.armRNode, lanceRaise, 0, 0);
    }

    // Stop-motion jerky liturgical strides (collider-aware so Militia never phases through walls/pillars!)
    let stepped = false;
    if (shouldAdvance && dist > minStop) {
      this.stepAccum += dt * (eyeSpotted ? 1.45 : 1.0);
      const stepInterval = dist < 6.5 ? 0.30 : 0.42;
      if (this.stepAccum >= stepInterval) {
        this.stepAccum = 0;
        this.stepParity *= -1;
        const stepLen = Math.min(eyeSpotted ? 0.85 : 0.68, dist - (minStop - 0.15));
        if (opts.colliders && opts.colliders.length > 0) {
          moveWithHorizontalCollisions(p, (dx / dist) * stepLen, (dz / dist) * stepLen, 0.36, 2.2, opts.colliders);
        } else {
          p.x += (dx / dist) * stepLen;
          p.z += (dz / dist) * stepLen;
        }
        stepped = true;
      }
    }

    // Close-range Magnetic-Rail Arc Shock Discharge!
    let arcShock = false;
    if (this.ricochetTimer <= 0 && !frozenStare && dist < 3.45 && this.arcCooldown <= 0) {
      this.arcCooldown = 3.8;
      this.shockFlash = 0.48;
      arcShock = true;
    }

    // Update visible 3D jagged lightning bolt striking toward the player during shockFlash!
    this.shockBolt.visible = this.shockFlash > 0;
    if (this.shockBolt.visible) {
      _cmV1.set(playerPos.x, playerPos.y + 1.25, playerPos.z);
      const targetLocal = this.group.worldToLocal(_cmV1);
      const sAttr = this.shockBolt.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sAttr.count; i++) {
        const f = i / (sAttr.count - 1);
        const jitter = f > 0.05 && f < 0.95 ? 0.26 : 0.0;
        sAttr.setXYZ(
          i,
          THREE.MathUtils.lerp(tipWorld.x, targetLocal.x, f) + (Math.random() - 0.5) * jitter,
          THREE.MathUtils.lerp(tipWorld.y, targetLocal.y, f) + (Math.random() - 0.5) * jitter,
          THREE.MathUtils.lerp(tipWorld.z, targetLocal.z, f) + (Math.random() - 0.5) * jitter
        );
      }
      sAttr.needsUpdate = true;
    }

    return { stepped, arcShock, frozenStare, distance: dist };
  }
}
