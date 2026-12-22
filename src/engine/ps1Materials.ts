import * as THREE from 'three';

/**
 * PS1 geometry & shading helpers applied to built-in Three.js materials:
 * - gentle distance-faded integer vertex snapping (guarded against near-plane pops & shadow-map depth passes!)
 * - perspective-correct UVs (no affine UV swimming/warping that causes floor/wall dizziness)
 * - shared ultra-cheap PS1 contact-shadow decals so monsters, Watchers, and props never float
 *
 * This edits THREE.ShaderChunk, so it must be imported before any material compiles
 * (main.ts imports it first).
 */

/** Half-resolution of the virtual PS1 GTE vertex grid for authentic wobble without near-plane tearing. */
const SNAP_GRID = 'vec2(160.0, 120.0)';

/** Global runtime PS1 parameters (allows toggling PS1 snapping live in Settings). */
export const ps1RuntimeConfig = {
  snapEnabled: true,
  potatoMode: false,
};

/** Append to a hand-written vertex shader after gl_Position is assigned. */
export const PS1_SNAP_GLSL = `
  if (gl_Position.w > 0.35) {
    vec2 ps1Ndc = gl_Position.xy / gl_Position.w;
    vec2 ps1Snapped = floor(ps1Ndc * ${SNAP_GRID} + 0.5) / ${SNAP_GRID};
    float ps1Fade = smoothstep(0.35, 1.3, gl_Position.w);
    gl_Position.xy = mix(ps1Ndc, ps1Snapped, ps1Fade) * gl_Position.w;
  }
`;

let installed = false;

export function installPs1Shading(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;

  // Guard DEPTH_PACKING so shadow-map depth passes never PS1-snap and swim!
  chunk.project_vertex += `
#if !defined( PS1_NO_SNAP ) && !defined( DEPTH_PACKING )
${PS1_SNAP_GLSL}
#endif
`;
}

/** Toggle PS1 vertex snap defines on a live scene when Settings change. */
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

/** Convert quantised/interleaved GLB attributes into plain Float32Arrays for safe static batching. */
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

/**
 * Prepare static scene materials for PS1 rendering.
 * Keeps UVs perspective-correct (avoiding affine floor/wall texture shifting & motion sickness)
 * and disables vertex snapping on large static surfaces when PS1 snapping is toggled off.
 */
export function ps1ifyStatic(root: THREE.Object3D): void {
  if (!ps1RuntimeConfig.snapEnabled) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || (m as THREE.ShaderMaterial).isShaderMaterial) continue;
        if (!m.defines) m.defines = {};
        if (!('PS1_NO_SNAP' in m.defines)) {
          m.defines.PS1_NO_SNAP = '';
          m.needsUpdate = true;
        }
      }
    });
  }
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
