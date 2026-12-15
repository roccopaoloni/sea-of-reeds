import * as THREE from 'three';

const POINTS = 8;
const SPOTS = 2;

interface Pads {
  points: THREE.PointLight[];
  spots: THREE.SpotLight[];
  dirs: THREE.DirectionalLight[];
  hemis: THREE.HemisphereLight[];
}

const pads = new WeakMap<THREE.Scene, Pads>();
const eye = new THREE.Vector3();
const look = new THREE.Vector3();
const at = new THREE.Vector3();

function padsFor(scene: THREE.Scene): Pads {
  let p = pads.get(scene);
  if (!p) {
    const add = <T extends THREE.Light>(l: T): T => {
      l.userData.pad = true;
      scene.add(l);
      return l;
    };
    p = {
      points: Array.from({ length: POINTS }, () => add(new THREE.PointLight(0x000000, 0, 1))),
      spots: Array.from({ length: SPOTS }, () => add(new THREE.SpotLight(0x000000, 0, 1))),
      dirs: [add(new THREE.DirectionalLight(0x000000, 0))],
      hemis: [add(new THREE.HemisphereLight(0x000000, 0x000000, 0))],
    };
    pads.set(scene, p);
  }
  return p;
}

/** How much this light can matter to the picture. Lights behind you only count if they reach you. */
function weight(l: THREE.PointLight | THREE.SpotLight): number {
  if (l.intensity <= 0.001) return 0;
  at.setFromMatrixPosition(l.matrixWorld).sub(eye);
  const d = at.length();
  const range = l.distance || 40;
  if (d > range && at.dot(look) < 0) return 0;
  return (l.intensity * Math.min(range, 30)) / (3 + d * d * 0.12 + d);
}

/**
 * Three.js compiles every lit material again whenever the number of lights changes, and on Windows that can stop
 * the game for seconds: switching on the lantern used to do it. So the count never changes. Each frame the lights
 * that matter most are let through and the rest of a fixed budget is filled with black ones. Every place shares
 * the same numbers, so every place also shares the same compiled shaders.
 *
 * Uses layers rather than `visible`, which belongs to the levels.
 */
export function budgetLights(scene: THREE.Scene, camera: THREE.Camera): void {
  const pad = padsFor(scene);
  camera.updateWorldMatrix(true, false);
  eye.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(look);
  const points: Array<[number, THREE.Light]> = [];
  const spots: Array<[number, THREE.Light]> = [];
  let dirs = 0;
  let hemis = 0;
  scene.traverseVisible((o) => {
    const l = o as THREE.Light;
    if (!l.isLight || l.userData.pad) return;
    if ((l as THREE.PointLight).isPointLight) points.push([weight(l as THREE.PointLight), l]);
    else if ((l as THREE.SpotLight).isSpotLight) spots.push([weight(l as THREE.SpotLight), l]);
    else if ((l as THREE.DirectionalLight).isDirectionalLight) dirs++;
    else if ((l as THREE.HemisphereLight).isHemisphereLight) hemis++;
  });
  const fill = (list: Array<[number, THREE.Light]>, max: number, spare: THREE.Light[]): void => {
    list.sort((a, b) => b[0] - a[0]);
    let used = 0;
    for (const [w, l] of list) {
      const on = w > 0 && used < max;
      l.layers.mask = on ? 1 : 0;
      if (on) used++;
    }
    spare.forEach((s, i) => (s.layers.mask = i < max - used ? 1 : 0));
  };
  fill(points, POINTS, pad.points);
  fill(spots, SPOTS, pad.spots);
  pad.dirs[0].layers.mask = dirs > 0 ? 0 : 1;
  pad.hemis[0].layers.mask = hemis > 0 ? 0 : 1;
}
