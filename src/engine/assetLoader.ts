import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ps1ifyStatic } from './ps1Materials';

export interface LoadedGLBAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const loader = new GLTFLoader();
const cache = new Map<string, LoadedGLBAsset>();
const inFlight = new Map<string, Promise<LoadedGLBAsset>>();

/** Tag cached GPU buffers so scene disposal never causes use-after-free corruption on cached GLBs. */
function markCachedAsset(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) mesh.geometry.userData.__cachedAsset = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.userData.__cachedAsset = true;
      const std = mat as THREE.MeshStandardMaterial;
      for (const slot of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
        const tex = std[slot];
        if (tex) tex.userData.__cachedAsset = true;
      }
    }
  });
}

export function enforcePS1Materials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((mat) => {
      if (!mat) return;
      const std = mat as THREE.MeshStandardMaterial;
      if (std.name === 'BP_AmberSludge' || std.name === 'G_AmberSludge') {
        (['map', 'roughnessMap', 'normalMap'] as const).forEach((slot) => {
          const tex = std[slot];
          if (tex && tex.magFilter !== THREE.LinearFilter) {
            tex.magFilter = THREE.LinearFilter;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = true;
            tex.needsUpdate = true;
          }
        });
        return;
      }
      (['map', 'emissiveMap'] as const).forEach((slot) => {
        const tex = std[slot];
        if (tex && tex.magFilter !== THREE.NearestFilter) {
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestMipmapLinearFilter;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
        }
      });
    });
  });
}

const SKIP_PS1IFY_RE = /watcher|unclean|player|escort|fp_rig|husk|seep|militia|eye|flesh_throat/;
const OVERHAUL_PS1_RE = /the_auditor|red_harvester|him_apparition|strange_revolver|peeker_head/;

function applyOverhaulPs1Shading(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      // Skip custom ShaderMaterials that already manage their own vertex snap
      if ((mat as THREE.ShaderMaterial).isShaderMaterial) continue;
      const shaded = mat as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
      if ('flatShading' in shaded && !shaded.flatShading) {
        shaded.flatShading = true;
        shaded.needsUpdate = true;
      }
      if (mat.defines && 'PS1_NO_SNAP' in mat.defines) {
        delete mat.defines.PS1_NO_SNAP;
        mat.needsUpdate = true;
      }
    }
  });
}

function loadRawGLB(path: string): Promise<LoadedGLBAsset> {
  const cached = cache.get(path);
  if (cached) return Promise.resolve(cached);

  const pending = inFlight.get(path);
  if (pending) return pending;

  const p = new Promise<LoadedGLBAsset>((resolve, reject) => {
    loader.load(
      path,
      (gltf: GLTF) => {
        enforcePS1Materials(gltf.scene);
        if (OVERHAUL_PS1_RE.test(path)) {
          applyOverhaulPs1Shading(gltf.scene);
        }
        if (!SKIP_PS1IFY_RE.test(path)) ps1ifyStatic(gltf.scene);
        markCachedAsset(gltf.scene);
        const asset: LoadedGLBAsset = {
          scene: gltf.scene,
          animations: gltf.animations ?? [],
        };
        cache.set(path, asset);
        inFlight.delete(path);
        resolve(asset);
      },
      undefined,
      (err) => {
        inFlight.delete(path);
        reject(err);
      }
    );
  });
  inFlight.set(path, p);
  return p;
}

export async function loadGLBModel(path: string, clone = false): Promise<THREE.Group> {
  const asset = await loadRawGLB(path);
  if (!clone) return asset.scene;
  return cloneSkinned(asset.scene) as THREE.Group;
}

export async function loadGLBWithAnimations(path: string, clone = true): Promise<LoadedGLBAsset> {
  const asset = await loadRawGLB(path);
  if (!clone) {
    return { scene: asset.scene, animations: asset.animations };
  }
  const clonedScene = cloneSkinned(asset.scene) as THREE.Group;
  return {
    scene: clonedScene,
    animations: asset.animations,
  };
}
