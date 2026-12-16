import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';

/**
 * PS1 geometry artefacts applied to every built-in Three.js material:
 * - integer vertex snapping: the GTE had no sub-pixel precision, so silhouettes shiver as you move
 * - semi-affine UVs: textures buckle on polygons near the lens
 * - shared cheap PS1 contact-shadow decals so monsters, Watchers, and props never float
 *
 * This edits THREE.ShaderChunk, so it must be imported before any material compiles
 * (main.ts imports it first).
 */

/** Half-resolution of the virtual vertex grid. 400x224 is authentic 16:9 PS1 GTE precision. */
const SNAP_GRID = 'vec2(200.0, 112.0)';
/** Lower = more affine buckling. 0 would be a true PS1 and unreadable on big floors. */
const AFFINE_BIAS = '1.15';

/** Global runtime PS1 parameters (allows toggling PS1 snapping live in Settings). */
export const ps1RuntimeConfig = {
  snapEnabled: true,
  potatoMode: false,
};

/** Append to a hand-written vertex shader after gl_Position is assigned. */
export const PS1_SNAP_GLSL = `
  if (gl_Position.w > 0.0) {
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
  chunk.project_vertex += `
#ifndef PS1_NO_SNAP
${PS1_SNAP_GLSL}
#endif
#if defined( USE_MAP ) && defined( PS1_AFFINE )
  vPs1W = max( gl_Position.w, 0.0 ) + ${AFFINE_BIAS};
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
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) {
    const a = geo.attributes[name] as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const out = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < size; c++) out[i * size + c] = a.getComponent(i, c);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  return geo;
}

const MAX_EDGE = 2.6;
const processed = new WeakSet<THREE.BufferGeometry>();

/**
 * Real PS1 games hid affine warping by tessellating big walls. Split long edges of
 * textured static meshes, then switch the affine path on for them.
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
    if (tris > 3200) return;

    mesh.getWorldScale(scale);
    scale.set(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
    const edge = longestEdge(mesh.geometry, scale);
    if (edge > 46) return;

    if (edge > MAX_EDGE && !processed.has(mesh.geometry)) {
      const s = Math.max(scale.x, scale.y, scale.z, 0.0001);
      // Cap steps at 5 so load times stay snappy even on weak CPUs
      const steps = Math.min(5, Math.ceil(Math.log2(edge / MAX_EDGE)) * 2 + 1);
      const floatCopy = toFloatAttributes(mesh.geometry);
      const split = new TessellateModifier(MAX_EDGE / s, steps).modify(floatCopy);
      floatCopy.dispose();
      processed.add(split);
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
// Ultra-cheap PS1 radial contact-shadow decals (grounds entities with zero shadow-map cost!)
// ---------------------------------------------------------------------------
let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedShadowGeo: THREE.PlaneGeometry | null = null;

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
  return sharedShadowTex;
}

export function createContactShadow(radius = 0.65, opacity = 0.72): THREE.Mesh {
  if (!sharedShadowGeo) {
    sharedShadowGeo = new THREE.PlaneGeometry(2, 2);
    sharedShadowGeo.rotateX(-Math.PI / 2);
  }
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(sharedShadowGeo, mat);
  mesh.scale.set(radius, 1, radius);
  mesh.position.y = 0.025;
  mesh.renderOrder = 1;
  mesh.userData.isContactShadow = true;
  return mesh;
}

installPs1Shading();
