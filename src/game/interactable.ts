import * as THREE from 'three';

export interface Interactable {
  id: string;
  label: string;
  sublabel?: string;
  position: THREE.Vector3;
  radius: number;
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

/**
 * Find the best interactable the player is looking near (zero per-frame allocations).
 */
export function findFocusedInteractable(
  camera: THREE.Camera,
  interactables: Interactable[]
): Interactable | null {
  camera.getWorldPosition(_camPos);
  camera.getWorldDirection(_camDir);

  let best: Interactable | null = null;
  let bestScore = -Infinity;

  for (const item of interactables) {
    if (item.enabled && !item.enabled()) continue;
    _toTarget.subVectors(item.position, _camPos);
    const dist = _toTarget.length();
    if (dist > item.radius || dist < 0.05) continue;
    _toTarget.divideScalar(dist);
    const dot = _camDir.dot(_toTarget);
    if (dot < 0.55) continue;
    const score = dot * 2.2 - dist * 0.35;
    if (score > bestScore) {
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
