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
  neck: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armLU: THREE.Object3D | null;
  armLF: THREE.Object3D | null;
  armLH: THREE.Object3D | null;
  armLFingers: THREE.Object3D | null;
  armLThumb: THREE.Object3D | null;
  armRU: THREE.Object3D | null;
  armRF: THREE.Object3D | null;
  armRH: THREE.Object3D | null;
  armRFingers: THREE.Object3D | null;
  armRThumb: THREE.Object3D | null;
  viscera: THREE.Object3D | null;
  visceraMat: THREE.ShaderMaterial | null;
  drips: THREE.Object3D[];
  hitMeshes: THREE.Object3D[];
  woundMarks: THREE.Group;
  fogShroud: THREE.Group;
  fogShroudMat: THREE.ShaderMaterial;
  restRot: Map<THREE.Object3D, THREE.Euler>;
  restPos: Map<THREE.Object3D, THREE.Vector3>;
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
let visceraMap: THREE.Texture | null = null;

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
        if (m.isMesh && m.name.startsWith('Giant_')) {
          const std = m.material as THREE.MeshStandardMaterial;
          if (std.name === 'Horror_UncleanSkin' && std.map && !skinMap) {
            skinMap = std.map;
            skinMap.wrapS = THREE.RepeatWrapping;
            skinMap.wrapT = THREE.RepeatWrapping;
            skinMap.magFilter = THREE.NearestFilter;
            skinMap.minFilter = THREE.NearestFilter;
            skinMap.generateMipmaps = false;
            skinMap.needsUpdate = true;
          } else if (std.name === 'Horror_Viscera' && std.map && !visceraMap) {
            visceraMap = std.map;
            visceraMap.wrapS = THREE.RepeatWrapping;
            visceraMap.wrapT = THREE.RepeatWrapping;
            visceraMap.magFilter = THREE.NearestFilter;
            visceraMap.minFilter = THREE.NearestFilter;
            visceraMap.generateMipmaps = false;
            visceraMap.needsUpdate = true;
          }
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
 * The Unclean: authentic PS1 horror rendering — chunky affine-warped nearest-neighbor corpse skin,
 * faceted low-poly + Gouraud vertex lighting (no modern Phong specular or Fresnel rim glow),
 * stepped analog sub-dermal spasms, abyssal pitch-black sockets, world-matched fog, and 4x4 Bayer dissolve.
 */
export function createHorrorUncleanMistMaterial(
  fogColor: THREE.Color,
  groundY: number,
  bodyTint = new THREE.Color(0.016, 0.014, 0.015)
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: false,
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
      uTwitch: { value: 0.0 },
      uBreath: { value: 0.0 },
      uMistScale: { value: 0.0145 },
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
      uLamp2Pos: worldFx.uLamp2Pos,
      uLamp2Dir: worldFx.uLamp2Dir,
      uLamp2: worldFx.uLamp2,
      uBright: { value: 1.0 },
      /** Where the sky light falls from. Turn it round for anything that faces the player with its back to the sky. */
      uKey: { value: new THREE.Vector3(-0.5, 0.7, 0.45) },
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uStagger;
      uniform float uAlert;
      uniform float uCloseKill;
      uniform float uTwitch;
      uniform float uBreath;
      uniform vec3 uFogColor;
      uniform vec3 uKey;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
      uniform vec3 uLamp2Pos;
      uniform vec3 uLamp2Dir;
      uniform float uLamp2;
      varying vec2 vAffUv;
      varying float vPs1W;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vWorldPos;
      varying vec3 vGouraud;
      varying vec3 vViewDir;
      varying vec3 vNV;
      varying float vDist;
      void main() {
        vTint = aTint;
        vec3 p = position;

        // Analog stepped sub-dermal writhing (10fps tape cadence — never smooth modern jelly)
        float stepT = floor(uTime * 10.0) / 10.0;
        float speed = 0.85 + uAlert * 0.95 + uCloseKill * 0.65;
        float w1 = sin(p.x * 1.45 + stepT * speed) * sin(p.y * 1.25 - stepT * (speed * 0.78)) * sin(p.z * 1.55 + stepT * (speed * 0.62));
        float bulge = max(0.0, w1) * (0.048 + uAlert * 0.038);

        // Ragged respiration heave
        float heave = uBreath * (0.045 + 0.022 * sin(p.y * 0.7));

        // Jacob's Ladder / Silent Hill bone-snap tremor
        float snapT = floor(uTime * 20.0);
        float jx = sin(snapT * 17.3 + p.y * 1.9) * cos(snapT * 9.1 + p.z * 1.3);
        float jy = cos(snapT * 23.7 + p.x * 2.1);
        vec3 seizure = vec3(jx, jy * 0.45, -jx * 0.65) * (uTwitch * 0.14);

        // Hit-stagger convulsion jolt
        float spasm = uStagger * (sin(snapT * 2.1 + p.y * 1.8) * 0.11 + cos(snapT * 1.7 + p.x * 1.4) * 0.09);

        p += normal * (bulge + heave + spasm * 0.65) + seizure;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);

        // PS1 GTE per-vertex Gouraud lighting (world-tinted ambient + matte directional + lantern cone)
        vec3 keyDir = normalize(uKey);
        float vKey = clamp(dot(vN, keyDir), 0.0, 1.0);
        float vSky = vN.y * 0.5 + 0.5;
        vec3 amb = mix(uFogColor, vec3(dot(uFogColor, vec3(0.333))), 0.28);
        vec3 gLight = amb * (0.30 + 0.48 * vSky)
                    + mix(uFogColor, vec3(0.76, 0.74, 0.68), 0.52) * (0.14 + 0.52 * vKey);

        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.76, 0.92, dot(-ldir, uLampDir));
        float lampNdl = clamp(dot(vN, ldir), 0.0, 1.0);
        float lampAtten = 13.0 / (7.5 + ld * ld * 0.11);
        gLight += vec3(0.92, 0.86, 0.72) * uLamp * cone * lampNdl * lampAtten;
        vec3 toLamp2 = uLamp2Pos - vWorldPos;
        float ld2 = length(toLamp2);
        vec3 ldir2 = toLamp2 / max(ld2, 0.001);
        float cone2 = smoothstep(0.76, 0.92, dot(-ldir2, uLamp2Dir));
        float lamp2Ndl = clamp(dot(vN, ldir2), 0.0, 1.0);
        float lamp2Atten = 12.0 / (7.5 + ld2 * ld2 * 0.12);
        gLight += vec3(0.92, 0.86, 0.72) * uLamp2 * cone2 * lamp2Ndl * lamp2Atten;
        vGouraud = gLight;

        vec4 mv = viewMatrix * wp;
        vNV = normalize(normalMatrix * normal);
        vDist = -mv.z;
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        ${PS1_SNAP_GLSL}
        // Authentic PS1 semi-affine texture coordinates (matches ps1Materials.ts)
        vPs1W = max(gl_Position.w, 0.0) + 1.15;
        vAffUv = uv * vPs1W;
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
      uniform float uTwitch;
      uniform float uMistScale;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
      uniform vec3 uLamp2Pos;
      uniform vec3 uLamp2Dir;
      uniform float uLamp2;
      uniform float uBright;
      uniform vec3 uKey;
      varying vec2 vAffUv;
      varying float vPs1W;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vWorldPos;
      varying vec3 vGouraud;
      varying vec3 vViewDir;
      varying vec3 vNV;
      varying float vDist;

      float bayer4(vec2 p) {
        int x = int(mod(p.x, 4.0));
        int y = int(mod(p.y, 4.0));
        int i = y * 4 + x;
        if (i == 0) return 0.0 / 16.0;  if (i == 1) return 8.0 / 16.0;  if (i == 2) return 2.0 / 16.0;  if (i == 3) return 10.0 / 16.0;
        if (i == 4) return 12.0 / 16.0; if (i == 5) return 4.0 / 16.0;  if (i == 6) return 14.0 / 16.0; if (i == 7) return 6.0 / 16.0;
        if (i == 8) return 3.0 / 16.0;  if (i == 9) return 11.0 / 16.0; if (i == 10) return 1.0 / 16.0; if (i == 11) return 9.0 / 16.0;
        if (i == 12) return 15.0 / 16.0;if (i == 13) return 7.0 / 16.0;  if (i == 14) return 13.0 / 16.0;return 5.0 / 16.0;
      }

      void main() {
        vec3 smoothN = normalize(vN);
        vec3 fCross = cross(dFdx(vWorldPos), dFdy(vWorldPos));
        float fLen = length(fCross);
        vec3 flatN = fLen > 1e-6 ? (fCross / fLen) : smoothN;
        if (dot(flatN, smoothN) < 0.0) flatN = -flatN;

        // Affine-warped chunky nearest-neighbor PS1 pixel texture
        vec2 ps1Uv = vAffUv / max(vPs1W, 0.001);
        vec3 texCol = texture2D(uMap, ps1Uv).rgb;
        float texL = dot(texCol, vec3(0.299, 0.587, 0.114));
        texCol = mix(texCol, vec3(texL) * vec3(0.95, 0.93, 0.87), 0.35);

        // Baked SDF vertex AO + pitch-black hollow cavities (sockets, nose, mouth void)
        vec3 anat = pow(clamp(vTint, 0.0, 1.0), vec3(1.14));
        float luma = dot(anat, vec3(0.299, 0.587, 0.114));
        float hollowMask = smoothstep(0.06, 0.30, luma);
        vec3 skin = clamp(texCol * anat, 0.0, 1.0);

        // Flat-faceted polygon lighting blended with per-vertex Gouraud (matches hub.glb & player.glb!)
        vec3 keyDir = normalize(uKey);
        float fKey = clamp(dot(flatN, keyDir), 0.0, 1.0);
        float fSky = flatN.y * 0.5 + 0.5;
        vec3 amb = mix(uFogColor, vec3(dot(uFogColor, vec3(0.333))), 0.28);
        vec3 flatLight = amb * (0.28 + 0.48 * fSky)
                       + mix(uFogColor, vec3(0.76, 0.74, 0.68), 0.52) * (0.12 + 0.54 * fKey);

        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.76, 0.92, dot(-ldir, uLampDir));
        float fLamp = clamp(dot(flatN, ldir), 0.0, 1.0) * (13.0 / (7.5 + ld * ld * 0.11));
        flatLight += vec3(0.92, 0.86, 0.72) * uLamp * cone * fLamp;
        vec3 toLamp2 = uLamp2Pos - vWorldPos;
        float ld2 = length(toLamp2);
        vec3 ldir2 = toLamp2 / max(ld2, 0.001);
        float cone2 = smoothstep(0.76, 0.92, dot(-ldir2, uLamp2Dir));
        float fLamp2 = clamp(dot(flatN, ldir2), 0.0, 1.0) * (12.0 / (7.5 + ld2 * ld2 * 0.12));
        flatLight += vec3(0.92, 0.86, 0.72) * uLamp2 * cone2 * fLamp2;

        // 68% flat-faceted PS1 polygon shading + 32% Gouraud vertex shading — zero glossy specular, zero Fresnel rim
        vec3 light = mix(vGouraud, flatLight, 0.68);

        vec3 body = skin * light * 1.18 * uBright;
        body *= mix(0.05, 1.0, hollowMask);
        body += uBodyTint * 0.16 * hollowMask;

        // Wound flash & seizure exposure flicker (stepped analog rate)
        body = mix(body, body * vec3(1.40, 0.46, 0.38) + vec3(0.025, 0.0, 0.0), clamp(uStagger * 0.82, 0.0, 0.85));
        float flickerStep = floor(uTime * 16.0);
        body *= 1.0 + uTwitch * (sin(flickerStep * 3.7) * 0.12);

        // World-matched exponential horizon fog (dissolves cleanly into scene fog instead of a dark cutout)
        vec3 fog = uFogColor * mix(0.72, 1.0, smoothstep(26.0, 96.0, vDist));
        float distMist = clamp(1.0 - exp(-pow(vDist * uMistScale, 1.45)), 0.04, 0.86);
        float heightFade = smoothstep(0.0, 5.2, vWorldPos.y - uGroundY);
        float mist = clamp(mix(0.78, distMist, heightFade), 0.04, 0.88);
        mist = mix(mist, 0.02, max(uCloseKill, uAlert * 0.58));
        vec3 col = mix(body, fog, mist);

        // Ordered 4x4 Bayer screen-door dissolve (authentic PS1 transparency)
        float ndv = clamp(dot(normalize(vNV), normalize(vViewDir)), 0.0, 1.0);
        float ground = smoothstep(-0.6, 2.8, vWorldPos.y - uGroundY);
        float alpha = mix(ground, 1.0, max(uCloseKill, uAlert * 0.50)) * uVisibility;
        alpha *= mix(1.0, smoothstep(0.0, 0.12, ndv), smoothstep(38.0, 82.0, vDist));
        if (alpha < 0.995 && alpha < bayer4(floor(gl_FragCoord.xy)) + 0.03) discard;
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
 * PS1 affine-textured, faceted necrotic gore shader for Giant_Viscera,
 * synchronized with the Giant's fog, lamp, stagger & visibility uniforms.
 */
export function createHorrorVisceraMaterial(skinMat: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: skinMat.uniforms.uTime,
      uMap: { value: visceraMap },
      uFogColor: skinMat.uniforms.uFogColor,
      uGroundY: skinMat.uniforms.uGroundY,
      uVisibility: skinMat.uniforms.uVisibility,
      uAlert: skinMat.uniforms.uAlert,
      uCloseKill: skinMat.uniforms.uCloseKill,
      uStagger: skinMat.uniforms.uStagger,
      uMistScale: skinMat.uniforms.uMistScale,
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
      uLamp2Pos: worldFx.uLamp2Pos,
      uLamp2Dir: worldFx.uLamp2Dir,
      uLamp2: worldFx.uLamp2,
      uBright: skinMat.uniforms.uBright,
      uKey: skinMat.uniforms.uKey,
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uAlert;
      uniform float uStagger;
      varying vec2 vAffUv;
      varying float vPs1W;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vWorldPos;
      varying float vDist;
      void main() {
        vTint = aTint;
        vec3 p = position;
        // Stepped 10fps dragging entrail motion (matches PS1 horror cadence)
        float stepT = floor(uTime * 10.0) / 10.0;
        float tail = clamp(length(p.xz) * 0.14, 0.0, 1.0);
        float sp = 1.4 + uAlert * 1.2;
        p.x += sin(stepT * sp + p.z * 0.85) * 0.24 * tail;
        p.y += cos(stepT * (sp * 1.2) + p.x * 1.1 + p.z * 0.6) * 0.14 * tail;
        p += normal * (uStagger * sin(stepT * 28.0 + p.z) * 0.09);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
        ${PS1_SNAP_GLSL}
        vPs1W = max(gl_Position.w, 0.0) + 1.15;
        vAffUv = uv * vPs1W;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uGroundY;
      uniform float uVisibility;
      uniform float uAlert;
      uniform float uCloseKill;
      uniform float uStagger;
      uniform float uMistScale;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
      uniform vec3 uLamp2Pos;
      uniform vec3 uLamp2Dir;
      uniform float uLamp2;
      uniform float uBright;
      uniform vec3 uKey;
      varying vec2 vAffUv;
      varying float vPs1W;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vWorldPos;
      varying float vDist;

      float bayer4(vec2 p) {
        int x = int(mod(p.x, 4.0));
        int y = int(mod(p.y, 4.0));
        int i = y * 4 + x;
        if (i == 0) return 0.0 / 16.0;  if (i == 1) return 8.0 / 16.0;  if (i == 2) return 2.0 / 16.0;  if (i == 3) return 10.0 / 16.0;
        if (i == 4) return 12.0 / 16.0; if (i == 5) return 4.0 / 16.0;  if (i == 6) return 14.0 / 16.0; if (i == 7) return 6.0 / 16.0;
        if (i == 8) return 3.0 / 16.0;  if (i == 9) return 11.0 / 16.0; if (i == 10) return 1.0 / 16.0; if (i == 11) return 9.0 / 16.0;
        if (i == 12) return 15.0 / 16.0;if (i == 13) return 7.0 / 16.0;  if (i == 14) return 13.0 / 16.0;return 5.0 / 16.0;
      }

      void main() {
        // Never poke viscera below the ground/overpass deck plane!
        if (vWorldPos.y < uGroundY) discard;
        vec3 smoothN = normalize(vN);
        vec3 fCross = cross(dFdx(vWorldPos), dFdy(vWorldPos));
        float fLen = length(fCross);
        vec3 flatN = fLen > 1e-6 ? (fCross / fLen) : smoothN;
        if (dot(flatN, smoothN) < 0.0) flatN = -flatN;
        vec3 n = normalize(mix(smoothN, flatN, 0.72));

        vec2 ps1Uv = vAffUv / max(vPs1W, 0.001);
        vec3 tex = texture2D(uMap, ps1Uv).rgb * vTint;

        float key = clamp(dot(n, normalize(uKey)), 0.0, 1.0);
        vec3 light = uFogColor * 0.32 + vec3(0.42, 0.25, 0.22) * (0.18 + 0.82 * key);
        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.78, 0.93, dot(-ldir, uLampDir));
        light += vec3(0.95, 0.70, 0.48) * uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * (12.0 / (8.0 + ld * ld * 0.14));
        vec3 toLamp2 = uLamp2Pos - vWorldPos;
        float ld2 = length(toLamp2);
        vec3 ldir2 = toLamp2 / max(ld2, 0.001);
        float cone2 = smoothstep(0.78, 0.93, dot(-ldir2, uLamp2Dir));
        light += vec3(0.95, 0.70, 0.48) * uLamp2 * cone2 * clamp(dot(n, ldir2), 0.0, 1.0) * (11.0 / (8.0 + ld2 * ld2 * 0.15));

        vec3 body = tex * light * 1.32 * uBright;

        float distMist = clamp(1.0 - exp(-pow(vDist * uMistScale, 1.45)), 0.06, 0.86);
        vec3 fog = uFogColor * mix(0.72, 1.0, smoothstep(26.0, 96.0, vDist));
        vec3 col = mix(body, fog, mix(distMist, 0.04, max(uCloseKill, uAlert * 0.55)));

        if (uVisibility < 0.995 && uVisibility < bayer4(floor(gl_FragCoord.xy)) + 0.03) discard;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  void loadUncleanGiantProto().then(() => {
    mat.uniforms.uMap.value = visceraMap;
  });
  return mat;
}

/**
 * Low-res PS1 Bayer-dithered mist shroud around the Giant's lower waist & silhouette
 * (replaces smooth modern Perlin alpha cards with crisp pixelated PS1 screen-door fog).
 */
export function createGiantFogShroud(fogColor: THREE.Color): { group: THREE.Group; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    transparent: false,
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
        ${PS1_SNAP_GLSL}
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
      float bayer4(vec2 p) {
        int x = int(mod(p.x, 4.0));
        int y = int(mod(p.y, 4.0));
        int i = y * 4 + x;
        if (i == 0) return 0.0 / 16.0;  if (i == 1) return 8.0 / 16.0;  if (i == 2) return 2.0 / 16.0;  if (i == 3) return 10.0 / 16.0;
        if (i == 4) return 12.0 / 16.0; if (i == 5) return 4.0 / 16.0;  if (i == 6) return 14.0 / 16.0; if (i == 7) return 6.0 / 16.0;
        if (i == 8) return 3.0 / 16.0;  if (i == 9) return 11.0 / 16.0; if (i == 10) return 1.0 / 16.0; if (i == 11) return 9.0 / 16.0;
        if (i == 12) return 15.0 / 16.0;if (i == 13) return 7.0 / 16.0;  if (i == 14) return 13.0 / 16.0;return 5.0 / 16.0;
      }

      void main() {
        // Chunky pixelated mist grid stepping at 8fps
        vec2 qUv = floor(vUv * 24.0) / 24.0;
        float stepT = floor(uTime * 8.0) / 8.0;
        vec2 c = qUv * 2.0 - 1.0;
        float radial = smoothstep(0.95, 0.18, length(c));
        float n = noise(qUv * 3.0 + vec2(stepT * 0.05, -stepT * 0.025)) * 0.65
                + noise(qUv * 5.5 - vec2(stepT * 0.04, stepT * 0.035)) * 0.35;
        float cloud = smoothstep(0.32, 0.84, n) * radial;
        float nearFade = smoothstep(10.0, 24.0, vDist);
        float coverage = cloud * 0.28 * nearFade * uIntensity;
        if (coverage < bayer4(floor(gl_FragCoord.xy)) + 0.05) discard;
        vec3 col = mix(uFogColor * 0.78, uFogColor * 0.96, n);
        gl_FragColor = vec4(col, 1.0);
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

  // Dedicated animated wet-gore shader synchronized to mistMat's uniforms!
  const visceraMat = createHorrorVisceraMaterial(mistMat);

  const drips: THREE.Object3D[] = [];
  const hitMeshes: THREE.Object3D[] = [];
  let torso: THREE.Object3D | null = null;
  let neck: THREE.Object3D | null = null;
  let head: THREE.Object3D | null = null;
  let armLU: THREE.Object3D | null = null;
  let armLF: THREE.Object3D | null = null;
  let armLH: THREE.Object3D | null = null;
  let armLFingers: THREE.Object3D | null = null;
  let armLThumb: THREE.Object3D | null = null;
  let armRU: THREE.Object3D | null = null;
  let armRF: THREE.Object3D | null = null;
  let armRH: THREE.Object3D | null = null;
  let armRFingers: THREE.Object3D | null = null;
  let armRThumb: THREE.Object3D | null = null;
  let viscera: THREE.Object3D | null = null;

  clone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.frustumCulled = false;
      if (m.name.includes('GelDrip')) {
        m.material = viscMat;
        drips.push(m);
      } else if (m.name.includes('Viscera')) {
        m.material = visceraMat;
      } else {
        m.material = mistMat;
        hitMeshes.push(m);
      }
    }
    if (o.name === 'Giant_Torso') torso = o;
    else if (o.name === 'Giant_Neck') neck = o;
    else if (o.name === 'Giant_Head') head = o;
    else if (o.name === 'Giant_ArmL_Upper') armLU = o;
    else if (o.name === 'Giant_ArmL_Fore') armLF = o;
    else if (o.name === 'Giant_ArmL_Hand') armLH = o;
    else if (o.name === 'Giant_ArmL_Fingers') armLFingers = o;
    else if (o.name === 'Giant_ArmL_Thumb') armLThumb = o;
    else if (o.name === 'Giant_ArmR_Upper') armRU = o;
    else if (o.name === 'Giant_ArmR_Fore') armRF = o;
    else if (o.name === 'Giant_ArmR_Hand') armRH = o;
    else if (o.name === 'Giant_ArmR_Fingers') armRFingers = o;
    else if (o.name === 'Giant_ArmR_Thumb') armRThumb = o;
    else if (o.name === 'Giant_Viscera') viscera = o;
  });

  // Hierarchically chain the full 14-part skeleton preserving exact Blender world transforms:
  // Torso -> Neck -> Head, Torso -> Viscera, Torso -> ArmUpper -> ArmFore -> ArmHand -> (Fingers, Thumb)
  root.updateMatrixWorld(true);
  const attach = (parent: THREE.Object3D | null, child: THREE.Object3D | null): void => {
    if (parent && child) parent.attach(child);
  };
  attach(torso, neck);
  attach(neck ?? torso, head);
  attach(torso, viscera);
  attach(torso, armLU);
  attach(armLU, armLF);
  attach(armLF, armLH);
  attach(armLH, armLFingers);
  attach(armLH, armLThumb);
  attach(torso, armRU);
  attach(armRU, armRF);
  attach(armRF, armRH);
  attach(armRH, armRFingers);
  attach(armRH, armRThumb);

  // Capture bind-pose transforms AFTER hierarchical attachment so animators apply clean relative deltas
  const restRot = new Map<THREE.Object3D, THREE.Euler>();
  const restPos = new Map<THREE.Object3D, THREE.Vector3>();
  const allParts: Array<THREE.Object3D | null> = [
    torso, neck, head, viscera,
    armLU, armLF, armLH, armLFingers, armLThumb,
    armRU, armRF, armRH, armRFingers, armRThumb,
  ];
  for (const part of allParts) {
    if (part) {
      restRot.set(part, part.rotation.clone());
      restPos.set(part, part.position.clone());
    }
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
    neck,
    head,
    armLU,
    armLF,
    armLH,
    armLFingers,
    armLThumb,
    armRU,
    armRF,
    armRH,
    armRFingers,
    armRThumb,
    viscera,
    visceraMat,
    drips,
    hitMeshes,
    woundMarks,
    fogShroud,
    fogShroudMat,
    restRot,
    restPos,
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
