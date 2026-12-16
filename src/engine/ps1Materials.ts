import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';

/**
 * PS1 geometry artefacts applied to every built-in Three.js material:
 * - integer vertex snapping (guarded against near-plane explosion & shadow-map depth passes!)
 * - semi-affine UVs on static geometry (guarded against non-uniform sliver explosion)
 * - shared ultra-cheap PS1 contact-shadow decals so monsters, Watchers, and props never float
 *
 * This edits THREE.ShaderChunk, so it must be imported before any material compiles
 * (main.ts imports it first).
 */

/** Half-resolution of the virtual vertex grid. 400x224 is authentic 16:9 PS1 GTE precision. */
const SNAP_GRID = 'vec2(200.0, 112.0)';
/** Lower = more affine buckling. 1.25 preserves PS1 charm without swimming huge floors. */
const AFFINE_BIAS = '1.25';

/** Global runtime PS1 parameters (allows toggling PS1 snapping live in Settings). */
export const ps1RuntimeConfig = {
  snapEnabled: true,
  potatoMode: false,
};

/** Append to a hand-written vertex shader after gl_Position is assigned. */
export const PS1_SNAP_GLSL = `
  if (gl_Position.w > 0.14) {
    vec2 ps1Ndc = gl_Position.xy / gl_Position.w;
    gl_Position.xy = (floor(ps1Ndc * ${SNAP_GRID} + 0.5) / ${SNAP_GRID}) * gl_Position.w;
  }
`;

let installed = false;

export function installPs1Shading(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;

  chunk.uv_pars_vertex += `
#if defined( USE_MAP ) && defined( PS1_AFFINE )
  varying float vPs1W;
#endif
`;
  chunk.uv_pars_fragment += `
#if defined( USE_MAP ) && defined( PS1_AFFINE )
  varying float vPs1W;
#endif
`;
  // Guard DEPTH_PACKING so shadow-map depth passes never PS1-snap and swim!
  chunk.project_vertex += `
#if !defined( PS1_NO_SNAP ) && !defined( DEPTH_PACKING )
${PS1_SNAP_GLSL}
#endif
#if defined( USE_MAP ) && defined( PS1_AFFINE )
  vPs1W = max( gl_Position.w, 0.08 ) + ${AFFINE_BIAS};
  vMapUv *= vPs1W;
#endif
`;
  chunk.map_fragment = chunk.map_fragment.replace(
    'texture2D( map, vMapUv )',
    `texture2D( map,
    #ifdef PS1_AFFINE
      vMapUv / vPs1W
    #else
      vMapUv
    #endif
    )`
  );
}

/** Toggle PS1 vertex snap / affine defines on a live scene when Settings change. */
export function applyPs1ModeToScene(scene: THREE.Scene, enabled: boolean): void {
  ps1RuntimeConfig.snapEnabled = enabled;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || (m as THREE.ShaderMaterial).isShaderMaterial) continue;
      if (m.userData?.alwaysNoSnap) continue;
      if (!m.defines) m.defines = {};
      const wantNoSnap = !enabled;
      const hasNoSnap = 'PS1_NO_SNAP' in m.defines;
      if (wantNoSnap !== hasNoSnap) {
        if (wantNoSnap) m.defines.PS1_NO_SNAP = '';
        else delete m.defines.PS1_NO_SNAP;
        m.needsUpdate = true;
      }
    }
  });
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

function longestEdge(geo: THREE.BufferGeometry, scale: THREE.Vector3): number {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const idx = geo.index;
  const tris = (idx ? idx.count : pos.count) / 3;
  let best = 0;
  for (let t = 0; t < tris; t++) {
    const a = idx ? idx.getX(t * 3) : t * 3;
    const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    tmpA.fromBufferAttribute(pos, a).multiply(scale);
    tmpB.fromBufferAttribute(pos, b).multiply(scale);
    tmpC.fromBufferAttribute(pos, c).multiply(scale);
    best = Math.max(best, tmpA.distanceToSquared(tmpB), tmpB.distanceToSquared(tmpC), tmpC.distanceToSquared(tmpA));
  }
  return Math.sqrt(best);
}

/** TessellateModifier reads raw arrays, so quantised GLB attributes must become plain floats first. */
export function toFloatAttributes(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = src.clone();
  for (const name of ['position', 'normal', 'uv', 'uv1', 'color'] as const) {
    const a = geo.attributes[name] as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const size = a.itemSize;
    if (a.array instanceof Float32Array && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      continue;
    }
    const out = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < size; c++) out[i * size + c] = a.getComponent(i, c);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  return geo;
}

const MAX_EDGE = 2.8;
const processed = new WeakSet<THREE.BufferGeometry>();

/**
 * Real PS1 games hid affine warping by tessellating big walls. Split long edges of
 * textured static meshes safely (avoiding sliver explosions on non-uniform thin slabs),
 * then switch the affine path on for them.
 */
export function ps1ifyStatic(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const scale = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const textured = mats.some((m) => m && 'map' in m && (m as THREE.MeshStandardMaterial).map);
    if (!textured || Array.isArray(mesh.material)) return;
    if (mesh.geometry.morphAttributes.position) return;

    const tris = (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    if (tris > 2800) return;

    mesh.getWorldScale(scale);
    scale.set(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
    const minS = Math.max(Math.min(scale.x, scale.y, scale.z), 0.001);
    const maxS = Math.max(scale.x, scale.y, scale.z, 0.001);
    const edge = longestEdge(mesh.geometry, scale);
    if (edge > 46) return;

    // Avoid sliver-triangle explosions on heavily stretched thin slabs (maxS / minS > 5)
    if (edge > MAX_EDGE && !processed.has(mesh.geometry) && maxS / minS <= 5.0) {
      const steps = Math.min(3, Math.max(1, Math.ceil(Math.log2(edge / MAX_EDGE))));
      const floatCopy = toFloatAttributes(mesh.geometry);
      const split = new TessellateModifier(MAX_EDGE / maxS, steps).modify(floatCopy);
      floatCopy.dispose();
      const origGeo = mesh.geometry;
      processed.add(origGeo);
      processed.add(split);
      if (origGeo.userData?.__cachedAsset) {
        split.userData.__cachedAsset = true;
      } else {
        origGeo.dispose();
      }
      mesh.geometry = split;
    }
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.defines) std.defines = {};
      if (!std.defines.PS1_AFFINE) {
        std.defines.PS1_AFFINE = '';
        std.needsUpdate = true;
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Ultra-cheap PS1 radial contact-shadow decals (pooled material + geometry!)
// ---------------------------------------------------------------------------
let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedShadowGeo: THREE.PlaneGeometry | null = null;
const sharedShadowMats = new Map<number, THREE.MeshBasicMaterial>();

function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.48)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  sharedShadowTex = new THREE.CanvasTexture(c);
  sharedShadowTex.magFilter = THREE.NearestFilter;
  sharedShadowTex.minFilter = THREE.NearestFilter;
  sharedShadowTex.userData.__cachedAsset = true;
  return sharedShadowTex;
}

export function createContactShadow(radius = 0.65, opacity = 0.72): THREE.Mesh {
  if (!sharedShadowGeo) {
    sharedShadowGeo = new THREE.PlaneGeometry(2, 2);
    sharedShadowGeo.rotateX(-Math.PI / 2);
    sharedShadowGeo.userData.__cachedAsset = true;
  }
  const key = Math.round(opacity * 20);
  let mat = sharedShadowMats.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: key / 20,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    mat.userData.__cachedAsset = true;
    sharedShadowMats.set(key, mat);
  }
  const mesh = new THREE.Mesh(sharedShadowGeo, mat);
  mesh.scale.set(radius, 1, radius);
  mesh.position.y = 0.025;
  mesh.renderOrder = 1;
  mesh.userData.isContactShadow = true;
  return mesh;
}

installPs1Shading();
