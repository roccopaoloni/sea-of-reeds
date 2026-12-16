import * as THREE from 'three';

let activePointCap = 6;
const MAX_POINTS = 6;
const SPOTS = 2;

interface Pads {
  points: THREE.PointLight[];
  spots: THREE.SpotLight[];
  dirs: THREE.DirectionalLight[];
  hemis: THREE.HemisphereLight[];
}

interface LightCache {
  points: THREE.PointLight[];
  spots: THREE.SpotLight[];
  dirs: THREE.DirectionalLight[];
  hemis: THREE.HemisphereLight[];
  lastRefreshFrame: number;
  lastChildCount: number;
}

const pads = new WeakMap<THREE.Scene, Pads>();
const caches = new WeakMap<THREE.Scene, LightCache>();
const eye = new THREE.Vector3();
const look = new THREE.Vector3();
const at = new THREE.Vector3();

// Pre-allocated scratch arrays so budgetLights does ZERO per-frame GC allocations
const pointScores: Array<{ w: number; l: THREE.PointLight }> = [];
const spotScores: Array<{ w: number; l: THREE.SpotLight }> = [];
let frameCounter = 0;

/** Reduce active dynamic lights in Potato Mode (keeps shader count identical via black pads). */
export function setLightBudgetPotato(potato: boolean): void {
  activePointCap = potato ? 4 : MAX_POINTS;
}

/** Force a scene's cached light list to refresh on next render (call after adding/removing lights). */
export function invalidateLightCache(scene: THREE.Scene): void {
  caches.delete(scene);
}

function padsFor(scene: THREE.Scene): Pads {
  let p = pads.get(scene);
  if (!p) {
    const add = <T extends THREE.Light>(l: T): T => {
      l.userData.pad = true;
      scene.add(l);
      return l;
    };
    p = {
      points: Array.from({ length: MAX_POINTS }, () => add(new THREE.PointLight(0x000000, 0, 1))),
      spots: Array.from({ length: SPOTS }, () => add(new THREE.SpotLight(0x000000, 0, 1))),
      dirs: [add(new THREE.DirectionalLight(0x000000, 0))],
      hemis: [add(new THREE.HemisphereLight(0x000000, 0x000000, 0))],
    };
    pads.set(scene, p);
  }
  return p;
}

function isBranchVisible(o: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = o;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function getCache(scene: THREE.Scene): LightCache {
  let c = caches.get(scene);
  const childCount = scene.children.length;
  // Refresh light registry lazily every 45 frames or when top-level children change
  if (!c || c.lastChildCount !== childCount || frameCounter - c.lastRefreshFrame > 45) {
    const points: THREE.PointLight[] = [];
    const spots: THREE.SpotLight[] = [];
    const dirs: THREE.DirectionalLight[] = [];
    const hemis: THREE.HemisphereLight[] = [];
    scene.traverse((o) => {
      const l = o as THREE.Light;
      if (!l.isLight || l.userData.pad) return;
      if ((l as THREE.PointLight).isPointLight) points.push(l as THREE.PointLight);
      else if ((l as THREE.SpotLight).isSpotLight) spots.push(l as THREE.SpotLight);
      else if ((l as THREE.DirectionalLight).isDirectionalLight) dirs.push(l as THREE.DirectionalLight);
      else if ((l as THREE.HemisphereLight).isHemisphereLight) hemis.push(l as THREE.HemisphereLight);
    });
    c = { points, spots, dirs, hemis, lastRefreshFrame: frameCounter, lastChildCount: childCount };
    caches.set(scene, c);
  }
  return c;
}

/** How much this light can matter to the picture. Lights behind you only count if they reach you. */
function weight(l: THREE.PointLight | THREE.SpotLight): number {
  if (l.intensity <= 0.001) return 0;
  at.setFromMatrixPosition(l.matrixWorld).sub(eye);
  const d = at.length();
  const range = l.distance || 40;
  if (d > range * 1.15 && at.dot(look) < 0) return 0;
  // Slightly favor lights in front of camera to prevent peripheral pop-in
  const viewBias = at.dot(look) >= -1.5 ? 1.25 : 0.72;
  return (l.intensity * Math.min(range, 30) * viewBias) / (3 + d * d * 0.12 + d);
}

/**
 * Keeps exact active light counts constant across every scene so Three.js NEVER recompiles shaders
 * mid-frame, while eliminating per-frame full-scene traversals and GC allocations.
 */
export function budgetLights(scene: THREE.Scene, camera: THREE.Camera): void {
  frameCounter++;
  const pad = padsFor(scene);
  const cache = getCache(scene);
  camera.updateWorldMatrix(true, false);
  eye.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(look);

  // Score visible point lights without allocating
  let pCount = 0;
  for (let i = 0; i < cache.points.length; i++) {
    const l = cache.points[i];
    if (!isBranchVisible(l)) {
      l.layers.mask = 0;
      continue;
    }
    const w = weight(l);
    if (pCount >= pointScores.length) pointScores.push({ w, l });
    else {
      pointScores[pCount].w = w;
      pointScores[pCount].l = l;
    }
    pCount++;
  }
  // Partial insertion sort for top activePointCap entries (pCount is typically < 30)
  for (let i = 1; i < pCount; i++) {
    const curW = pointScores[i].w;
    const curL = pointScores[i].l;
    let j = i - 1;
    while (j >= 0 && pointScores[j].w < curW) {
      pointScores[j + 1].w = pointScores[j].w;
      pointScores[j + 1].l = pointScores[j].l;
      j--;
    }
    pointScores[j + 1].w = curW;
    pointScores[j + 1].l = curL;
  }
  let usedPoints = 0;
  for (let i = 0; i < pCount; i++) {
    const on = pointScores[i].w > 0 && usedPoints < activePointCap;
    pointScores[i].l.layers.mask = on ? 1 : 0;
    if (on) usedPoints++;
  }
  for (let i = 0; i < pad.points.length; i++) {
    pad.points[i].layers.mask = i < MAX_POINTS - usedPoints ? 1 : 0;
  }

  // Score visible spot lights
  let sCount = 0;
  for (let i = 0; i < cache.spots.length; i++) {
    const l = cache.spots[i];
    if (!isBranchVisible(l)) {
      l.layers.mask = 0;
      continue;
    }
    const w = weight(l);
    if (sCount >= spotScores.length) spotScores.push({ w, l });
    else {
      spotScores[sCount].w = w;
      spotScores[sCount].l = l;
    }
    sCount++;
  }
  let usedSpots = 0;
  for (let i = 0; i < sCount; i++) {
    const on = spotScores[i].w > 0 && usedSpots < SPOTS;
    spotScores[i].l.layers.mask = on ? 1 : 0;
    if (on) usedSpots++;
  }
  for (let i = 0; i < pad.spots.length; i++) {
    pad.spots[i].layers.mask = i < SPOTS - usedSpots ? 1 : 0;
  }

  let dirs = 0;
  for (let i = 0; i < cache.dirs.length; i++) {
    if (isBranchVisible(cache.dirs[i])) dirs++;
  }
  let hemis = 0;
  for (let i = 0; i < cache.hemis.length; i++) {
    if (isBranchVisible(cache.hemis[i])) hemis++;
  }
  pad.dirs[0].layers.mask = dirs > 0 ? 0 : 1;
  pad.hemis[0].layers.mask = hemis > 0 ? 0 : 1;
}
