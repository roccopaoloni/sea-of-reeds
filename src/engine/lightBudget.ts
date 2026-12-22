import * as THREE from 'three';

let activePointCap = 6;
let shadowsEnabled = false;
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
}

const pads = new WeakMap<THREE.Scene, Pads>();
const caches = new WeakMap<THREE.Scene, LightCache>();
const eye = new THREE.Vector3();
const look = new THREE.Vector3();
const at = new THREE.Vector3();

// Pre-allocated scratch arrays so budgetLights does ZERO per-frame GC allocations
const pointScores: Array<{ w: number; l: THREE.PointLight | null }> = [];
const spotScores: Array<{ w: number; l: THREE.SpotLight | null }> = [];
let frameCounter = 0;

/** Reduce active dynamic point lights in Potato Mode (4 real shader lights instead of 6). */
export function setLightBudgetPotato(potato: boolean): void {
  activePointCap = potato ? 4 : MAX_POINTS;
}

/** Keep shadow-slot pad light matched to renderer.shadowMap.enabled so toggling the flashlight never recompiles shaders. */
export function setLightBudgetShadows(enabled: boolean): void {
  shadowsEnabled = enabled;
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
    const spot0 = add(new THREE.SpotLight(0x000000, 0, 1));
    spot0.shadow.mapSize.set(64, 64);
    const spot1 = add(new THREE.SpotLight(0x000000, 0, 1));
    p = {
      points: Array.from({ length: MAX_POINTS }, () => add(new THREE.PointLight(0x000000, 0, 1))),
      spots: [spot0, spot1],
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
  // Refresh lazily every 120 frames (or when explicitly invalidated) — never thrash on transient particles!
  if (!c || frameCounter - c.lastRefreshFrame > 120) {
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
    c = { points, spots, dirs, hemis, lastRefreshFrame: frameCounter };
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
  const viewBias = at.dot(look) >= -1.5 ? 1.25 : 0.72;
  // Shadow-casting spotlight (player lantern) always keeps top priority when lit
  const shadowBoost = (l as THREE.SpotLight).isSpotLight && l.castShadow ? 10000 : 0;
  return shadowBoost + (l.intensity * Math.min(range, 30) * viewBias) / (3 + d * d * 0.12 + d);
}

/**
 * Keeps active light counts strictly capped & constant per mode so Three.js NEVER recompiles shaders
 * mid-frame (including when toggling the flashlight), while actually cutting shader light count in Potato Mode.
 */
export function budgetLights(scene: THREE.Scene, camera: THREE.Camera): void {
  frameCounter++;
  const pad = padsFor(scene);
  const cache = getCache(scene);
  scene.updateMatrixWorld(false);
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
    const l = pointScores[i].l!;
    const on = pointScores[i].w > 0 && usedPoints < activePointCap;
    l.layers.mask = on ? 1 : 0;
    if (on) usedPoints++;
  }
  // Clear trailing references so disposed scene lights are never retained
  for (let i = pCount; i < pointScores.length; i++) pointScores[i].l = null;

  // Pad only up to activePointCap (4 in Potato Mode, 6 normally) — real fragment ALU savings!
  for (let i = 0; i < pad.points.length; i++) {
    pad.points[i].layers.mask = i < activePointCap - usedPoints ? 1 : 0;
  }

  // Score and sort visible spot lights so player flashlight never gets evicted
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
  for (let i = 1; i < sCount; i++) {
    const curW = spotScores[i].w;
    const curL = spotScores[i].l;
    let j = i - 1;
    while (j >= 0 && spotScores[j].w < curW) {
      spotScores[j + 1].w = spotScores[j].w;
      spotScores[j + 1].l = spotScores[j].l;
      j--;
    }
    spotScores[j + 1].w = curW;
    spotScores[j + 1].l = curL;
  }
  // Reserve slot 0 for the shadow pad whenever shadowsEnabled is true and no active scene spotlight casts shadows
  // (shadow-casting spotlights receive +10000 weight, so if one is active it is always sorted at index 0)
  const hasActiveShadowSpot =
    shadowsEnabled && sCount > 0 && spotScores[0].w > 0 && !!spotScores[0].l?.castShadow;
  const needShadowPad = shadowsEnabled && !hasActiveShadowSpot;
  const maxSceneSpots = needShadowPad ? Math.max(0, SPOTS - 1) : SPOTS;

  let usedSpots = 0;
  for (let i = 0; i < sCount; i++) {
    const l = spotScores[i].l!;
    const on = spotScores[i].w > 0 && usedSpots < maxSceneSpots;
    l.layers.mask = on ? 1 : 0;
    if (on) usedSpots++;
  }
  for (let i = sCount; i < spotScores.length; i++) spotScores[i].l = null;

  // Keep NUM_SPOT_LIGHT_SHADOWS constant when shadows are enabled so toggling the flashlight never stalls!
  pad.spots[0].castShadow = needShadowPad;
  const padSpotsNeeded = SPOTS - usedSpots;
  for (let i = 0; i < pad.spots.length; i++) {
    pad.spots[i].layers.mask = i < padSpotsNeeded ? 1 : 0;
  }

  // Cap directional and hemisphere lights cleanly at 1 each
  let dirs = 0;
  for (let i = 0; i < cache.dirs.length; i++) {
    const l = cache.dirs[i];
    const on = isBranchVisible(l) && l.intensity > 0.001 && dirs < 1;
    l.layers.mask = on ? 1 : 0;
    if (on) dirs++;
  }
  let hemis = 0;
  for (let i = 0; i < cache.hemis.length; i++) {
    const l = cache.hemis[i];
    const on = isBranchVisible(l) && l.intensity > 0.001 && hemis < 1;
    l.layers.mask = on ? 1 : 0;
    if (on) hemis++;
  }
  pad.dirs[0].layers.mask = dirs > 0 ? 0 : 1;
  pad.hemis[0].layers.mask = hemis > 0 ? 0 : 1;
}
