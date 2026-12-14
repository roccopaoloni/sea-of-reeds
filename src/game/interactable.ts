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

/**
 * Find the best interactable the player is looking near (combines proximity + gaze cone).
 */
export function findFocusedInteractable(
  camera: THREE.Camera,
  interactables: Interactable[]
): Interactable | null {
  const camPos = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  camera.getWorldPosition(camPos);
  camera.getWorldDirection(camDir);

  let best: Interactable | null = null;
  let bestScore = -Infinity;
  const toTarget = new THREE.Vector3();

  for (const item of interactables) {
    if (item.enabled && !item.enabled()) continue;
    toTarget.subVectors(item.position, camPos);
    const dist = toTarget.length();
    if (dist > item.radius || dist < 0.05) continue;
    toTarget.divideScalar(dist);
    const dot = camDir.dot(toTarget);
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
