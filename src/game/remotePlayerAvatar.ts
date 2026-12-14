import * as THREE from 'three';
import { DISC_COLORS, DiscColor } from '../content/intake';
import { loadGLBModel } from '../engine/assetLoader';
import { PlayerPose } from '../net/protocol';

/**
 * 3D remote teammate avatar built from the locked 1974 Masked Field Explorer (`public/models/player.glb`).
 * - Smoothly interpolates position, yaw, pitch, crouch, and walk stride bob
 * - Dynamically tints `PAC_HeldDisc` to that player's unique SCP-093 color + soft glow light
 * - Drives a real narrow-beam 1960s lantern SpotLight aimed by their look yaw/pitch when their lantern is on
 * - Shows a compact muzzle flash when they fire the `.38` revolver
 * - Displays a tiny diegetic colored status pip / voice pulse at the top of their brass radio whip antenna
 */
export class RemotePlayerAvatar {
  public readonly peerId: string;
  public readonly root = new THREE.Group();
  public currentPos = new THREE.Vector3();
  public currentYaw = 0;
  public currentPitch = 0;
  public currentArea: 'hub' | 'blue' = 'hub';
  public underground = false;
  public alive = true;
  public extracted = false;
  public slot = 1;

  private modelContainer = new THREE.Group();
  private heldDiscObj: THREE.Object3D | null = null;
  private heldDiscMat: THREE.MeshStandardMaterial | null = null;
  private discLight: THREE.PointLight;

  private lanternLensMat: THREE.MeshStandardMaterial | null = null;
  private lanternPivot = new THREE.Group();
  private lanternSpot: THREE.SpotLight;
  private lanternTarget = new THREE.Object3D();

  private muzzleMesh: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  private muzzleTimer = 0;

  private beaconMat: THREE.MeshBasicMaterial;
  private beaconRingMat: THREE.MeshBasicMaterial;
  private beaconRing: THREE.Mesh;

  private targetPos = new THREE.Vector3();
  private targetYaw = 0;
  private targetPitch = 0;
  private targetCrouch = 0;
  private currentCrouch = 0;
  private moveSpeed = 0;
  private walkPhase = 0;
  private hasPose = false;
  private hasDisc = false;
  private lanternOn = false;
  private speaking = false;
  private discColor: DiscColor = 'blue';

  constructor(peerId: string, slot: number, color: DiscColor) {
    this.peerId = peerId;
    this.slot = slot;
    this.discColor = color;

    this.root.add(this.modelContainer);

    // Subtle colored disc glow in left hand
    this.discLight = new THREE.PointLight(DISC_COLORS[color].hex, 0, 3.2, 1.8);
    this.discLight.position.set(-0.2, 1.24, -0.45);
    this.root.add(this.discLight);

    // Right-hand 1960s battery lantern aimed by teammate's look pitch
    this.lanternPivot.position.set(0.22, 1.05, -0.32);
    this.root.add(this.lanternPivot);

    this.lanternSpot = new THREE.SpotLight(0xffcf8a, 0, 22.0, Math.PI / 5.2, 0.58, 1.6);
    this.lanternSpot.position.set(0, 0, 0);
    this.lanternTarget.position.set(0, 0, -6.0);
    this.lanternPivot.add(this.lanternSpot);
    this.lanternPivot.add(this.lanternTarget);
    this.lanternSpot.target = this.lanternTarget;

    // Brief muzzle flash when remote player fires `.38` service revolver
    this.muzzleMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd282, transparent: true, opacity: 0.9 })
    );
    this.muzzleMesh.position.set(0.24, 1.26, -0.58);
    this.muzzleMesh.visible = false;
    this.root.add(this.muzzleMesh);

    this.muzzleLight = new THREE.PointLight(0xffb452, 0, 9.0, 2.0);
    this.muzzleLight.position.copy(this.muzzleMesh.position);
    this.root.add(this.muzzleLight);

    // Tiny diegetic colored pip & speaking ring at the tip of the explorer's radio whip antenna
    const hex = DISC_COLORS[color].hex;
    this.beaconMat = new THREE.MeshBasicMaterial({ color: hex });
    const beaconDot = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), this.beaconMat);
    beaconDot.position.set(0.15, 2.18, 0.24);
    this.root.add(beaconDot);

    this.beaconRingMat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    this.beaconRing = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.095, 12), this.beaconRingMat);
    this.beaconRing.position.copy(beaconDot.position);
    this.root.add(this.beaconRing);

    this.loadModel();
  }

  private async loadModel(): Promise<void> {
    try {
      const model = await loadGLBModel('./models/player.glb', true);
      // player.glb faces +Z in glTF export; rotate 180 deg so local -Z matches yaw=0 forward
      model.rotation.y = Math.PI;

      model.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        if (mesh.name.includes('PAC_HeldDisc')) {
          this.heldDiscObj = mesh;
          const cloned = Array.isArray(mesh.material)
            ? (mesh.material[0].clone() as THREE.MeshStandardMaterial)
            : (mesh.material.clone() as THREE.MeshStandardMaterial);
          mesh.material = cloned;
          this.heldDiscMat = cloned;
        } else if (mesh.name.includes('PAC_LanternLens')) {
          const cloned = Array.isArray(mesh.material)
            ? (mesh.material[0].clone() as THREE.MeshStandardMaterial)
            : (mesh.material.clone() as THREE.MeshStandardMaterial);
          mesh.material = cloned;
          this.lanternLensMat = cloned;
        }
      });

      this.modelContainer.add(model);
      this.applyColorAndGear();
    } catch {
      // fallback minimal explorer silhouette if GLB fails
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.28, 1.6, 8),
        new THREE.MeshStandardMaterial({ color: 0x59543b, roughness: 0.95, flatShading: true })
      );
      body.position.y = 0.8;
      this.modelContainer.add(body);
    }
  }

  public setIdentity(slot: number, color: DiscColor, hasDisc: boolean, alive: boolean, extracted: boolean): void {
    this.slot = slot;
    this.discColor = color;
    this.hasDisc = hasDisc;
    this.alive = alive;
    this.extracted = extracted;
    this.applyColorAndGear();
  }

  public applyPose(pose: PlayerPose): void {
    this.currentArea = pose.area;
    this.underground = pose.underground;
    this.targetPos.set(pose.x, pose.y, pose.z);
    this.targetYaw = pose.yaw;
    this.targetPitch = pose.pitch;
    this.targetCrouch = pose.crouch;
    this.moveSpeed = pose.speed;
    this.lanternOn = pose.lanternOn;
    this.hasDisc = pose.hasDisc;
    this.speaking = pose.speaking;

    if (!this.hasPose) {
      this.hasPose = true;
      this.currentPos.copy(this.targetPos);
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
      this.root.position.copy(this.currentPos);
      this.root.rotation.y = this.currentYaw;
    }
    this.applyColorAndGear();
  }

  public triggerMuzzleFlash(): void {
    this.muzzleTimer = 0.085;
    this.muzzleMesh.visible = true;
    this.muzzleLight.intensity = 7.5;
  }

  private applyColorAndGear(): void {
    const hex = DISC_COLORS[this.discColor].hex;
    this.beaconMat.color.setHex(hex);
    this.beaconRingMat.color.setHex(hex);
    this.discLight.color.setHex(hex);

    const showDisc = this.hasDisc && this.currentArea === 'hub';
    if (this.heldDiscObj) {
      this.heldDiscObj.visible = showDisc;
    }
    if (this.heldDiscMat) {
      this.heldDiscMat.color.setHex(hex);
      this.heldDiscMat.emissive.setHex(hex);
      this.heldDiscMat.emissiveIntensity = showDisc ? 1.05 : 0.0;
    }
    this.discLight.intensity = showDisc ? 2.2 : 0.0;

    if (this.lanternLensMat) {
      this.lanternLensMat.emissive.setHex(0xffb854);
      this.lanternLensMat.emissiveIntensity = this.lanternOn ? 2.4 : 0.0;
    }
    this.lanternSpot.intensity = this.lanternOn ? 8.2 : 0.0;
  }

  public update(dt: number, elapsed: number, viewerArea: 'hub' | 'blue', camera: THREE.Camera, isVoiceSpeaking: boolean): void {
    const visible = this.hasPose && this.alive && !this.extracted && this.currentArea === viewerArea;
    this.root.visible = visible;
    if (!visible) {
      this.lanternSpot.intensity = 0;
      this.discLight.intensity = 0;
      return;
    }

    // Smooth positional interpolation (snap on large teleports like shaft/spawn)
    if (this.currentPos.distanceToSquared(this.targetPos) > 64) {
      this.currentPos.copy(this.targetPos);
    } else {
      const alpha = Math.min(1, dt * 13.0);
      this.currentPos.lerp(this.targetPos, alpha);
    }

    // Shortest-angle yaw interpolation
    let yawDiff = this.targetYaw - this.currentYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.currentYaw += yawDiff * Math.min(1, dt * 14.0);
    this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, this.targetPitch, Math.min(1, dt * 14.0));
    this.currentCrouch = THREE.MathUtils.lerp(this.currentCrouch, this.targetCrouch, Math.min(1, dt * 10.0));

    // Subtle PS1-style walking stride bob & sway
    const moving = Math.min(1, this.moveSpeed);
    if (moving > 0.05) {
      this.walkPhase += dt * (6.5 + moving * 4.5);
    }
    const bobY = moving > 0.05 ? Math.abs(Math.sin(this.walkPhase)) * 0.055 * moving : 0;
    const swayZ = moving > 0.05 ? Math.sin(this.walkPhase) * 0.035 * moving : 0;

    this.root.position.set(this.currentPos.x, this.currentPos.y, this.currentPos.z);
    this.root.rotation.y = this.currentYaw;

    this.modelContainer.position.y = bobY;
    this.modelContainer.rotation.z = swayZ;
    this.modelContainer.scale.set(1, 1 - this.currentCrouch * 0.24, 1);

    this.lanternPivot.position.y = 1.05 * (1 - this.currentCrouch * 0.24) + bobY;
    this.lanternPivot.rotation.x = this.currentPitch;
    this.lanternSpot.intensity = this.lanternOn ? 8.2 : 0.0;

    // Muzzle flash decay
    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - dt);
      if (this.muzzleTimer <= 0) {
        this.muzzleMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Radio whip speaking pulse (faces camera cleanly)
    const activeTalk = this.speaking || isVoiceSpeaking;
    this.beaconRing.quaternion.copy(camera.quaternion);
    if (activeTalk) {
      const pulse = 1.0 + Math.sin(elapsed * 14.0) * 0.32;
      this.beaconRing.scale.setScalar(pulse);
      this.beaconRingMat.opacity = 0.85;
    } else {
      this.beaconRing.scale.setScalar(1.0);
      this.beaconRingMat.opacity = 0.0;
    }
  }

  public attachTo(scene: THREE.Scene): void {
    if (this.root.parent !== scene) {
      if (this.root.parent) this.root.parent.remove(this.root);
      scene.add(this.root);
    }
  }

  public detach(): void {
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
