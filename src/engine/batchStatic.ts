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
    if (depth > 6 || v instanceof THREE.Material || v instanceof THREE.Texture || v instanceof THREE.BufferGeometry) return;
    const items = v instanceof Map || v instanceof Set ? [...v.values()] : Object.values(v);
    for (const item of items) walk(item, depth + 1);
  };
  walk(owner, 0);
  return held;
}

const tmpInv = new THREE.Matrix4();
const tmpMat = new THREE.Matrix4();
const tmpCenter = new THREE.Vector3();

/**
 * Fuses static level meshes per held ancestor, material, and spatial cell to slash draw calls
 * for potato PCs, while deferring geometry cloning until a bucket has >=2 meshes and disposing
 * both temporary buffers and replaced non-cached geometries cleanly.
 */
export function batchStatic(scene: THREE.Object3D, owner: object, cellSize = CELL, cellHeight = 12): void {
  const held = heldBy(owner, scene);
  scene.updateMatrixWorld(true);
  const buckets = new Map<
    string,
    {
      parent: THREE.Object3D;
      material: THREE.Material;
      entries: Array<{ mesh: THREE.Mesh; matrix: THREE.Matrix4 }>;
      order: number;
      castShadow: boolean;
      receiveShadow: boolean;
    }
  >();

  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.children.length > 0 || held.has(mesh) || !mesh.visible || !mesh.frustumCulled) return;
    if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(mesh.material) || mesh.geometry.morphAttributes.position) return;
    if (mesh.material.transparent || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;

    // Anchor batch to the nearest held ancestor (or scene root) so sibling unheld groups fuse together!
    let parent: THREE.Object3D = scene;
    for (let p = mesh.parent; p && p !== scene; p = p.parent) {
      if (!p.visible && !held.has(p)) return;
      if (held.has(p) || p instanceof THREE.Camera) {
        parent = p;
        break;
      }
    }
    if (parent instanceof THREE.Camera) return;

    tmpInv.copy(parent.matrixWorld).invert();
    tmpMat.multiplyMatrices(tmpInv, mesh.matrixWorld);
    if (tmpMat.determinant() <= 0) return;

    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    tmpCenter.copy(mesh.geometry.boundingSphere!.center).applyMatrix4(tmpMat);
    const cell = `${Math.floor(tmpCenter.x / cellSize)},${Math.floor(tmpCenter.y / cellHeight)},${Math.floor(tmpCenter.z / cellSize)}`;

    const attrKey = Object.keys(mesh.geometry.attributes)
      .filter((n) => n === 'position' || n === 'normal' || n === 'uv' || n === 'uv1' || n === 'color')
      .sort()
      .join();
    const key = [
      parent.uuid,
      mesh.material.uuid,
      mesh.renderOrder,
      mesh.castShadow ? 'cs' : 'nc',
      mesh.receiveShadow ? 'rs' : 'nr',
      attrKey,
      mesh.geometry.index ? 'i' : 'n',
      cell,
    ].join('|');

    let b = buckets.get(key);
    if (!b) {
      buckets.set(
        key,
        (b = {
          parent,
          material: mesh.material,
          entries: [],
          order: mesh.renderOrder,
          castShadow: mesh.castShadow,
          receiveShadow: mesh.receiveShadow,
        })
      );
    }
    b.entries.push({ mesh, matrix: tmpMat.clone() });
  });

  for (const b of buckets.values()) {
    if (b.entries.length < 2) continue;

    const geos: THREE.BufferGeometry[] = [];
    for (const { mesh, matrix } of b.entries) {
      const geo = toFloatAttributes(mesh.geometry);
      for (const name of Object.keys(geo.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'uv1' && name !== 'color') {
          geo.deleteAttribute(name);
        }
      }
      geo.applyMatrix4(matrix);
      geos.push(geo);
    }

    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;

    const out = new THREE.Mesh(merged, b.material);
    out.name = 'Batch';
    out.renderOrder = b.order;
    out.castShadow = b.castShadow;
    out.receiveShadow = b.receiveShadow;
    b.parent.add(out);

    for (const { mesh } of b.entries) {
      mesh.removeFromParent();
      if (!mesh.geometry.userData?.__cachedAsset) {
        mesh.geometry.dispose();
      }
    }
  }
}
