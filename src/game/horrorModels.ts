import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';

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

let watcherProtoPromise: Promise<THREE.Group> | null = null;
let blueColossusPromise: Promise<THREE.Group> | null = null;

export function loadWatcherHorrorProto(): Promise<THREE.Group> {
  if (!watcherProtoPromise) {
    watcherProtoPromise = loadGLBModel('./models/watcher_horror.glb', false);
  }
  return watcherProtoPromise;
}

export function loadBlueColossusProto(): Promise<THREE.Group> {
  if (!blueColossusPromise) {
    blueColossusPromise = loadGLBModel('./models/blue_unclean_colossus.glb', false);
  }
  return blueColossusPromise;
}

/**
 * Shared Nightmare Watcher Shader:
 * - True linear-space abyssal ink-void core (immune to Blue/Green/Violet color tinting)
 * - Subtle ghostly chalk-smoke Fresnel grazing rim so sunken eye hollows & splayed claws pop in gloom
 * - Subtle asynchronous breathing/shudder micro-tremor so figures feel horribly alive even when still!
 */
export function createNightmareWatcherMaterial(opts: {
  instanced?: boolean;
  rimStrength?: number;
  farFadeStart?: number;
  farFadeEnd?: number;
} = {}): THREE.ShaderMaterial {
  const instanced = opts.instanced ?? false;
  const rimStrength = opts.rimStrength ?? 0.24;
  const farStart = opts.farFadeStart ?? 38.0;
  const farEnd = opts.farFadeEnd ?? 115.0;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uRimStrength: { value: rimStrength },
      uFarStart: { value: farStart },
      uFarEnd: { value: farEnd },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vNormalView;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      varying float vDist;
      void main() {
        vLocalPos = position;
        // Subtle uncanny shudder + breathing heave on upper torso & shroud edges
        vec3 p = position;
        float upperMask = smoothstep(0.4, 1.6, p.y);
        ${
          instanced
            ? `
        vec4 worldOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float phase = worldOrigin.x * 0.73 + worldOrigin.z * 0.59;
        p.x += sin(uTime * 1.45 + phase) * 0.008 * upperMask;
        p.z += cos(uTime * 1.15 + phase * 1.3) * 0.006 * upperMask;
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        vNormalView = normalize(mat3(viewMatrix * modelMatrix * instanceMatrix) * normal);
        `
            : `
        vec4 worldOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float phase = worldOrigin.x * 0.73 + worldOrigin.z * 0.59;
        p.x += sin(uTime * 1.45 + phase) * 0.008 * upperMask;
        p.z += cos(uTime * 1.15 + phase * 1.3) * 0.006 * upperMask;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vNormalView = normalize(normalMatrix * normal);
        `
        }
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRimStrength;
      uniform float uFarStart;
      uniform float uFarEnd;
      varying vec3 vNormalView;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      varying float vDist;
      void main() {
        vec3 nv = normalize(vNormalView);
        vec3 vd = normalize(vViewDir);
        float ndv = abs(dot(nv, vd));
        // Deep abyssal black core; inward-facing orbital hollows stay pitch black!
        float upShade = clamp(normalize(vNormalWorld).y * 0.5 + 0.5, 0.0, 1.0);
        float coreShade = mix(0.0015, 0.0075, pow(ndv, 1.55)) * (0.65 + 0.35 * upShade);
        // Eerie cold chalk-smoke grazing silhouette rim + subtle film grain pulse
        float grain = sin(vLocalPos.y * 42.0 + uTime * 3.5) * 0.06 + 0.94;
        float rim = pow(1.0 - ndv, 2.35) * uRimStrength * grain * (0.55 + 0.45 * upShade);
        vec3 col = vec3(coreShade) + vec3(0.22, 0.23, 0.25) * rim;
        float farFade = smoothstep(uFarStart, uFarEnd, vDist) * 0.24;
        col = mix(col, vec3(0.015, 0.016, 0.018), farFade);
        // Soft wispy smoke-dissolve at extreme grazing angles without hollowing out the skull
        float alpha = smoothstep(0.015, 0.20, ndv);
        if (alpha < 0.03) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Shared Grotesque Mist-Shroud Shader for the Colossal Unclean Giants across Blue, Green, & Violet:
 * - Preserves sculpted ribcage, spinal vertebrae, tendon ridges & sealed-face contours via directional crevice shading!
 * - Subtle wet glistening specular highlight on taut pale flesh
 * - Dissolves severed lower waist & distant bulk into world-tinted horizon mist, pulling back sharply on aggro/close-kill!
 */
export function createHorrorUncleanMistMaterial(
  fogColor: THREE.Color,
  groundY: number,
  bodyTint = new THREE.Color(0.11, 0.10, 0.095)
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: fogColor.clone() },
      uBodyTint: { value: bodyTint.clone() },
      uGroundY: { value: groundY },
      uVisibility: { value: 1.0 },
      uAlert: { value: 0.0 },
      uCloseKill: { value: 0.0 },
      uMistScale: { value: 0.0112 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        // Subtle heavy grotesque breathing heave across the chest & shoulders
        vec3 p = position;
        float breathe = sin(uTime * 1.35) * 0.016 * smoothstep(2.0, 11.0, p.y);
        p += normal * breathe;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      uniform vec3 uBodyTint;
      uniform float uGroundY;
      uniform float uVisibility;
      uniform float uAlert;
      uniform float uCloseKill;
      uniform float uMistScale;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        vec3 n = normalize(vNormalWorld);
        vec3 nv = normalize(vNormalView);
        vec3 vd = normalize(vViewDir);
        float ndv = abs(dot(nv, vd));

        // High-contrast anatomical lighting so ribs, clavicles, spine knobs & sealed face hollows read horrifyingly!
        vec3 keyDir = normalize(vec3(-0.42, 0.78, 0.45));
        float ndl = clamp(dot(n, keyDir) * 0.5 + 0.5, 0.0, 1.0);
        float skyLight = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
        // Wet clammy skin grazing specular sheen
        vec3 halfV = normalize(vec3(0.0, 0.65, 0.76) + vd);
        float wetSpec = pow(clamp(dot(nv, halfV), 0.0, 1.0), 18.0) * 0.14;
        float rim = pow(1.0 - ndv, 2.6) * 0.14;

        vec3 darkCrevice = uBodyTint * 0.12;
        vec3 paleFlesh = uBodyTint * (0.58 + 0.72 * pow(ndl, 1.35)) + vec3(0.028, 0.025, 0.022) * skyLight;
        vec3 bodyCol = mix(darkCrevice, paleFlesh, smoothstep(0.12, 0.92, ndl)) + vec3(wetSpec + rim);
        // Subtle reddish-dark dread intensification when aggroed or looming close!
        bodyCol = mix(bodyCol, bodyCol * vec3(1.12, 0.88, 0.85), max(uAlert, uCloseKill) * 0.45);

        float distMist = clamp(1.0 - exp(-pow(vDist * uMistScale, 1.65)), 0.14, 0.70);
        float heightFade = smoothstep(0.0, 5.2, vWorldPos.y - uGroundY);
        float baseMist = clamp(mix(0.88, distMist, heightFade), 0.14, 0.74);
        float totalMist = mix(baseMist, 0.06, max(uCloseKill, uAlert * 0.45));

        vec3 col = mix(bodyCol, uFogColor, totalMist);
        float alpha = mix(smoothstep(-0.4, 2.2, vWorldPos.y - uGroundY), 1.0, max(uCloseKill, uAlert * 0.5))
                    * smoothstep(0.015, 0.18, ndv) * uVisibility;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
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
    }
  });
  // Blender +Y exports to Three.js -Z; wrap in a +PI Y-turn inner root so Watcher faces +Z cleanly!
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
