import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toFloatAttributes } from './ps1Materials';

const CELL = 26;

/** Every Object3D the owner keeps a reference to. Those may be moved, hidden or recoloured later. */
function heldBy(owner: object, scene: THREE.Object3D): Set<THREE.Object3D> {
  const held = new Set<THREE.Object3D>();
  const seen = new Set<object>();
  const walk = (v: unknown, depth: number): void => {
    if (!v || typeof v !== 'object' || seen.has(v) || ArrayBuffer.isView(v)) return;
    seen.add(v);
    if (v instanceof THREE.Object3D) {
      if (v !== scene) held.add(v);
      return;
    }
    if (depth > 4 || v instanceof THREE.Material || v instanceof THREE.Texture || v instanceof THREE.BufferGeometry) return;
    const items = v instanceof Map || v instanceof Set ? [...v.values()] : Object.values(v);
    for (const item of items) walk(item, depth + 1);
  };
  walk(owner, 0);
  return held;
}

/**
 * Fuses static level meshes per material and spatial cell to slash draw calls for potato PCs,
 * and properly disposes all temporary cloned geometries to prevent GPU memory leaks.
 */
export function batchStatic(scene: THREE.Scene, owner: object): void {
  const held = heldBy(owner, scene);
  scene.updateMatrixWorld(true);
  const buckets = new Map<
    string,
    {
      parent: THREE.Object3D;
      material: THREE.Material;
      meshes: THREE.Mesh[];
      geos: THREE.BufferGeometry[];
      order: number;
      castShadow: boolean;
      receiveShadow: boolean;
    }
  >();
  const at = new THREE.Vector3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.children.length > 0 || held.has(mesh) || !mesh.visible || !mesh.frustumCulled) return;
    if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(mesh.material) || mesh.geometry.morphAttributes.position) return;
    if (mesh.material.transparent || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;
    let parent: THREE.Object3D = scene;
    let below: THREE.Object3D = mesh;
    for (let p = mesh.parent; p && p !== scene; p = p.parent) {
      if (!p.visible && !held.has(p)) return;
      if (held.has(p) || p instanceof THREE.Camera) {
        parent = p;
        break;
      }
      below = p;
    }
    if (below !== mesh && !(parent instanceof THREE.Camera)) parent = below;
    if (parent instanceof THREE.Camera) return;
    const m = parent.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    if (m.determinant() <= 0) return;
    const geo = toFloatAttributes(mesh.geometry);
    for (const name of Object.keys(geo.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) geo.deleteAttribute(name);
    }
    geo.applyMatrix4(m);
    geo.computeBoundingSphere();
    at.copy(geo.boundingSphere!.center);
    const cell = `${Math.floor(at.x / CELL)},${Math.floor(at.y / 12)},${Math.floor(at.z / CELL)}`;
    const key = [
      parent.uuid,
      mesh.material.uuid,
      mesh.renderOrder,
      mesh.castShadow ? 'cs' : 'nc',
      mesh.receiveShadow ? 'rs' : 'nr',
      Object.keys(geo.attributes).sort().join(),
      geo.index ? 'i' : 'n',
      cell,
    ].join('|');
    let b = buckets.get(key);
    if (!b) {
      buckets.set(
        key,
        (b = {
          parent,
          material: mesh.material,
          meshes: [],
          geos: [],
          order: mesh.renderOrder,
          castShadow: mesh.castShadow,
          receiveShadow: mesh.receiveShadow,
        })
      );
    }
    b.meshes.push(mesh);
    b.geos.push(geo);
  });

  for (const b of buckets.values()) {
    if (b.meshes.length < 2) {
      // Dispose the temporary cloned geometry so single-mesh buckets never leak!
      for (const g of b.geos) g.dispose();
      continue;
    }
    const merged = mergeGeometries(b.geos);
    // Always dispose temporary float-cloned input geometries after merging
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    const out = new THREE.Mesh(merged, b.material);
    out.name = 'Batch';
    out.renderOrder = b.order;
    out.castShadow = b.castShadow;
    out.receiveShadow = b.receiveShadow;
    b.parent.add(out);
    b.meshes.forEach((m) => m.removeFromParent());
  }
}
