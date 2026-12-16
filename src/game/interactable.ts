import * as THREE from 'three';

export interface Interactable {
  id: string;
  label: string;
  sublabel?: string;
  position: THREE.Vector3;
  /** Maximum reach distance (meters) from the camera to the aimed surface of the hitbox. */
  radius: number;
  /** Axis-aligned hitbox dimensions [widthX, heightY, depthZ] in meters, centered at `position`. */
  size?: readonly [number, number, number];
  /** Optional 3D object whose world bounding box defines the hitbox dynamically. */
  target?: THREE.Object3D;
  enabled?: () => boolean;
  onInteract: () => void;
}

export interface MemoryHotspot {
  memoryId: string;
  position: THREE.Vector3;
  radius: number;
}

const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _ray = new THREE.Ray();
const _box = new THREE.Box3();
const _boxCenter = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _closest = new THREE.Vector3();

const DEFAULT_HALF_EXTENT = 0.28;
const HITBOX_PAD = 0.035;
const MIN_HALF_EXTENT = 0.095;

/**
 * Find the best interactable the player's crosshair ray intersects within reach
 * (fitted to each model's AABB, zero per-frame allocations).
 */
export function findFocusedInteractable(
  camera: THREE.Camera,
  interactables: Interactable[]
): Interactable | null {
  camera.getWorldPosition(_camPos);
  camera.getWorldDirection(_camDir).normalize();
  _ray.set(_camPos, _camDir);

  let best: Interactable | null = null;
  let bestScore = Infinity;

  for (const item of interactables) {
    if (item.enabled && !item.enabled()) continue;

    let hasBox = false;
    if (item.target && item.target.visible) {
      _box.setFromObject(item.target);
      hasBox = !_box.isEmpty();
    }
    if (!hasBox) {
      const hx = item.size ? item.size[0] * 0.5 : DEFAULT_HALF_EXTENT;
      const hy = item.size ? item.size[1] * 0.5 : DEFAULT_HALF_EXTENT;
      const hz = item.size ? item.size[2] * 0.5 : DEFAULT_HALF_EXTENT;
      _box.min.set(item.position.x - hx, item.position.y - hy, item.position.z - hz);
      _box.max.set(item.position.x + hx, item.position.y + hy, item.position.z + hz);
    }

    // Apply a tiny ergonomic margin so thin planes/small props aren't pixel-hunted,
    // while still requiring the player to actually aim directly at the model.
    _box.getCenter(_boxCenter);
    const padX = Math.max(MIN_HALF_EXTENT, (_box.max.x - _box.min.x) * 0.5 + HITBOX_PAD);
    const padY = Math.max(MIN_HALF_EXTENT, (_box.max.y - _box.min.y) * 0.5 + HITBOX_PAD);
    const padZ = Math.max(MIN_HALF_EXTENT, (_box.max.z - _box.min.z) * 0.5 + HITBOX_PAD);
    _box.min.set(_boxCenter.x - padX, _boxCenter.y - padY, _boxCenter.z - padZ);
    _box.max.set(_boxCenter.x + padX, _boxCenter.y + padY, _boxCenter.z + padZ);

    let hitDist: number;
    if (_box.containsPoint(_camPos)) {
      _toTarget.subVectors(_boxCenter, _camPos);
      const centerDist = _toTarget.length();
      if (centerDist > item.radius) continue;
      if (centerDist > 0.05) {
        _toTarget.divideScalar(centerDist);
        if (_camDir.dot(_toTarget) < 0.5) continue;
      }
      hitDist = centerDist * 0.5;
    } else {
      const hit = _ray.intersectBox(_box, _hit);
      if (!hit) continue;
      hitDist = _camPos.distanceTo(_hit);
      if (hitDist > item.radius) continue;
    }

    // Prefer the closest intersected surface (so foreground props beat background ones),
    // with a gentle tiebreaker for aiming closer to the object's center.
    _ray.closestPointToPoint(_boxCenter, _closest);
    const centerOffset = _closest.distanceTo(_boxCenter);
    const score = hitDist + centerOffset * 0.14;
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

export function findNearbyMemory(
  playerPos: THREE.Vector3,
  hotspots: MemoryHotspot[]
): MemoryHotspot | null {
  let closest: MemoryHotspot | null = null;
  let minDist = Infinity;
  for (const h of hotspots) {
    const d = playerPos.distanceTo(h.position);
    if (d <= h.radius && d < minDist) {
      minDist = d;
      closest = h;
    }
  }
  return closest;
}
