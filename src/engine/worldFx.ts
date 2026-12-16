import * as THREE from 'three';

/**
 * Uniforms shared by reference between every hand-written shader in the game, so the lantern, the camera flash
 * and whatever is pushing through the reeds reach all of them without each world forwarding values.
 */
export const worldFx = {
  uLampPos: { value: new THREE.Vector3(0, -9999, 0) },
  uLampDir: { value: new THREE.Vector3(0, 0, -1) },
  uLamp: { value: 0 },
  /** x, z, radius, strength. Slot 0 is the player. Slots 1..3 are entities. */
  uPushers: {
    value: [
      new THREE.Vector4(0, 0, 0.9, 1),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
    ],
  },
};

const tmpPos = new THREE.Vector3();
const tmpDir = new THREE.Vector3();

export function updateWorldFx(camera: THREE.Camera, lamp: number): void {
  camera.getWorldPosition(tmpPos);
  camera.getWorldDirection(tmpDir);
  worldFx.uLampPos.value.copy(tmpPos);
  worldFx.uLampDir.value.copy(tmpDir);
  worldFx.uLamp.value = lamp;
  const p = worldFx.uPushers.value[0];
  p.x = tmpPos.x;
  p.y = tmpPos.z;
}

export function setPusher(slot: 1 | 2 | 3, x: number, z: number, radius: number, strength: number): void {
  worldFx.uPushers.value[slot].set(x, z, radius, strength);
}

/** Clear entity reed pushers on world transitions so invisible phantoms never bend reeds across worlds. */
export function resetPushers(): void {
  worldFx.uPushers.value[1].set(0, 0, 0, 0);
  worldFx.uPushers.value[2].set(0, 0, 0, 0);
  worldFx.uPushers.value[3].set(0, 0, 0, 0);
}
