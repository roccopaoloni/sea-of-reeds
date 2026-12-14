import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map<string, THREE.Group>();

export function enforcePS1Materials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((mat) => {
      if (!mat) return;
      const std = mat as THREE.MeshStandardMaterial;
      // Preserve smooth glossy liquid look on amber sludge materials (Blue Room 1 & Green Ethernet jack)
      if (std.name === 'BP_AmberSludge' || std.name === 'G_AmberSludge') {
        (['map', 'roughnessMap', 'normalMap'] as const).forEach((slot) => {
          const tex = std[slot];
          if (tex) {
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
        if (tex) {
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestFilter;
          tex.generateMipmaps = false;
          tex.needsUpdate = true;
        }
      });
    });
  });
}

export async function loadGLBModel(path: string, clone = false): Promise<THREE.Group> {
  const cached = cache.get(path);
  if (cached) {
    return clone ? cached.clone(true) : cached;
  }
  return new Promise((resolve, reject) => {
    loader.load(
      path,
      (gltf) => {
        enforcePS1Materials(gltf.scene);
        cache.set(path, gltf.scene);
        resolve(clone ? gltf.scene.clone(true) : gltf.scene);
      },
      undefined,
      (err) => reject(err)
    );
  });
}
