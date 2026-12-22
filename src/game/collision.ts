import * as THREE from 'three';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface WalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Resolve horizontal circle-vs-AABB collisions for a player capsule of radius `rad`.
 */
export function resolveHorizontalCollisions(
  pos: THREE.Vector3,
  radius: number,
  playerHeight: number,
  colliders: BoxCollider[],
  bounds?: WalkBounds
): void {
  const feetY = pos.y;
  const headY = pos.y + playerHeight;

  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (headY <= c.minY || feetY >= c.maxY) continue;
      const closestX = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          const dl = Math.abs(pos.x - c.minX);
          const dr = Math.abs(c.maxX - pos.x);
          const df = Math.abs(pos.z - c.minZ);
          const db = Math.abs(c.maxZ - pos.z);
          const m = Math.min(dl, dr, df, db);
          if (m === dl) pos.x = c.minX - radius;
          else if (m === dr) pos.x = c.maxX + radius;
          else if (m === df) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }

    if (bounds) {
      pos.x = THREE.MathUtils.clamp(pos.x, bounds.minX + radius, bounds.maxX - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, bounds.minZ + radius, bounds.maxZ - radius);
    }
  }
}

export function makeBoxFromCenter(
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number
): BoxCollider {
  return {
    minX: cx - sx * 0.5,
    maxX: cx + sx * 0.5,
    minY: cy - sy * 0.5,
    maxY: cy + sy * 0.5,
    minZ: cz - sz * 0.5,
    maxZ: cz + sz * 0.5,
  };
}

/**
 * Substepped horizontal movement + circle-vs-AABB resolution so even severe lag spikes on potato PCs
 * can never tunnel through thin walls or doors.
 */
export function moveWithHorizontalCollisions(
  pos: THREE.Vector3,
  dx: number,
  dz: number,
  radius: number,
  playerHeight: number,
  colliders: BoxCollider[],
  bounds?: WalkBounds
): void {
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) {
    resolveHorizontalCollisions(pos, radius, playerHeight, colliders, bounds);
    return;
  }
  const maxStep = Math.max(0.08, radius * 0.45);
  const steps = Math.max(1, Math.min(16, Math.ceil(dist / maxStep)));
  const sx = dx / steps;
  const sz = dz / steps;
  for (let i = 0; i < steps; i++) {
    pos.x += sx;
    pos.z += sz;
    resolveHorizontalCollisions(pos, radius, playerHeight, colliders, bounds);
  }
}

/** Returns false if standing up to `targetHeight` would clip the player's head into an overhead collider. */
export function hasOverheadClearance(
  pos: THREE.Vector3,
  radius: number,
  currentHeight: number,
  targetHeight: number,
  colliders: BoxCollider[]
): boolean {
  const checkRad = radius * 0.92;
  const topY = pos.y + targetHeight;
  const lowY = pos.y + currentHeight * 0.72;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (topY <= c.minY || lowY >= c.maxY) continue;
    const cx = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
    const cz = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
    const ddx = pos.x - cx;
    const ddz = pos.z - cz;
    if (ddx * ddx + ddz * ddz < checkRad * checkRad) return false;
  }
  return true;
}

/**
 * Prevents jumping straight through low ceilings/door headers without ever slamming the player
 * underground when jumping near waist-high props or sloped terrain walls.
 */
export function clampCeilingHit(
  pos: THREE.Vector3,
  radius: number,
  playerHeight: number,
  velY: number,
  colliders: BoxCollider[]
): number {
  if (velY <= 0) return velY;
  const checkRad = radius * 0.72;
  const headY = pos.y + playerHeight;
  // Only treat colliders whose underside is actually above chest height as ceilings/headers
  const minCeilingY = pos.y + playerHeight * 0.58;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.minY < minCeilingY || headY <= c.minY) continue;
    const cx = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
    const cz = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
    const ddx = pos.x - cx;
    const ddz = pos.z - cz;
    if (ddx * ddx + ddz * ddz < checkRad * checkRad) {
      const clampedY = c.minY - playerHeight - 0.01;
      if (clampedY <= pos.y && pos.y - clampedY < 0.65) {
        pos.y = clampedY;
      }
      return 0;
    }
  }
  return velY;
}

/**
 * 2D horizontal line-of-sight segment check against BoxColliders (for monster vision & shooting occlusion).
 * Returns true if unobstructed between (ax,az) and (bx,bz) at elevation `y`.
 */
export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  colliders: BoxCollider[],
  pad = 0.0
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (y < c.minY || y > c.maxY) continue;
    const minX = c.minX - pad;
    const maxX = c.maxX + pad;
    const minZ = c.minZ - pad;
    const maxZ = c.maxZ + pad;

    let tMin = 0;
    let tMax = 1;
    if (Math.abs(dx) < 1e-6) {
      if (ax < minX || ax > maxX) continue;
    } else {
      let t1 = (minX - ax) / dx;
      let t2 = (maxX - ax) / dx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }
    if (Math.abs(dz) < 1e-6) {
      if (az < minZ || az > maxZ) continue;
    } else {
      let t1 = (minZ - az) / dz;
      let t2 = (maxZ - az) / dz;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }
    if (tMin <= tMax && tMax >= 0 && tMin <= 1) return false;
  }
  return true;
}
