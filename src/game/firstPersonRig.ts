import * as THREE from 'three';
import { DISC_COLORS, DiscColor } from '../content/intake';

/**
 * First-person 1974 Foundation Field Explorer Rig:
 * - Chunky 1960s waxed-canvas sleeve + leather glove + battery field lantern (toggle F)
 * - Canon 1960s .38 Service Revolver (5 rounds — readied for the Blue Test return climax!)
 * - Left-hand carved SCP-093 stone disc that dynamically shifts to the player's personal resonance color!
 */
export class FirstPersonRig {
  public readonly root = new THREE.Group();
  private lanternGroup = new THREE.Group();
  private pistolGroup = new THREE.Group();
  private discGroup = new THREE.Group();
  private discMesh: THREE.Mesh;
  private discMat: THREE.MeshStandardMaterial;
  private discGlowLight: THREE.PointLight;
  private discPlaceReach = 0;
  private discHandRetract = 0;
  private handDiscMeshVisible = true;
  private lanternSpot: THREE.SpotLight;
  private lanternTarget = new THREE.Object3D();
  private lanternFill: THREE.PointLight;
  private lanternBulbMat: THREE.MeshStandardMaterial;

  private muzzleFlashMesh: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  private muzzleTimer = 0;
  private recoilAmt = 0;

  public lanternOn = false;
  public pistolDrawn = false;
  public showDiscInHand = false;
  public ammo = 5;
  public equipped = false;

  private bobPhase = 0;
  private swayX = 0;
  private swayY = 0;
  private flickerMul = 1.0;

  constructor(camera: THREE.Camera) {
    camera.add(this.root);

    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x4b4735,
      roughness: 0.94,
      flatShading: true,
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x321f13,
      roughness: 0.78,
      flatShading: true,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x2f352b,
      roughness: 0.68,
      metalness: 0.4,
      flatShading: true,
    });
    const gunSteelMat = new THREE.MeshStandardMaterial({
      color: 0x626c78,
      emissive: 0x161e28,
      emissiveIntensity: 0.5,
      roughness: 0.52,
      metalness: 0.22,
      flatShading: true,
    });
    const walnutMat = new THREE.MeshStandardMaterial({
      color: 0x734426,
      emissive: 0x1a0e06,
      emissiveIntensity: 0.35,
      roughness: 0.78,
      flatShading: true,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0x82622a,
      roughness: 0.45,
      metalness: 0.7,
      flatShading: true,
    });

    // --- RIGHT HAND: CHUNKY 1960s FIELD LANTERN ---
    this.lanternGroup.position.set(0.27, -0.26, -0.44);
    this.root.add(this.lanternGroup);

    const rSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.34), sleeveMat);
    rSleeve.position.set(0.06, -0.09, 0.24);
    rSleeve.rotation.set(0.22, -0.18, 0.1);
    this.lanternGroup.add(rSleeve);

    const rGlove = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.11), gloveMat);
    rGlove.position.set(0.01, -0.01, 0.05);
    this.lanternGroup.add(rGlove);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.125, 0.155), metalMat);
    body.position.set(0, -0.04, -0.03);
    this.lanternGroup.add(body);

    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.032, 8), brassMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(0, -0.02, -0.112);
    this.lanternGroup.add(bezel);

    this.lanternBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffd796,
      emissive: 0xffb854,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.018, 8), this.lanternBulbMat);
    bulb.rotation.x = Math.PI / 2;
    bulb.position.set(0, -0.02, -0.124);
    this.lanternGroup.add(bulb);

    // Focused narrow claustrophobic beam
    this.lanternSpot = new THREE.SpotLight(0xffcf8a, 0, 26.0, Math.PI / 4.8, 0.56, 1.55);
    this.lanternSpot.position.set(0, -0.02, -0.14);
    this.lanternTarget.position.set(0, -0.04, -6.0);
    this.lanternGroup.add(this.lanternSpot);
    this.lanternGroup.add(this.lanternTarget);
    this.lanternSpot.target = this.lanternTarget;

    this.lanternFill = new THREE.PointLight(0xffb866, 0, 4.6, 2.0);
    this.lanternFill.position.set(0, 0.02, -0.18);
    this.lanternGroup.add(this.lanternFill);

    // --- CANON 1960s .38 SERVICE REVOLVER (5 ROUNDS) ---
    this.pistolGroup.position.set(0.22, -0.22, -0.44);
    this.root.add(this.pistolGroup);

    const pSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.34), sleeveMat);
    pSleeve.position.set(0.05, -0.11, 0.26);
    pSleeve.rotation.set(0.24, -0.14, 0.08);
    this.pistolGroup.add(pSleeve);

    const pGlove = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.082, 0.095), gloveMat);
    pGlove.position.set(0.0, -0.05, 0.05);
    this.pistolGroup.add(pGlove);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.098, 0.05), walnutMat);
    grip.position.set(0, -0.065, 0.055);
    grip.rotation.x = 0.28;
    this.pistolGroup.add(grip);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.058, 0.13), gunSteelMat);
    frame.position.set(0, 0.0, -0.015);
    this.pistolGroup.add(frame);

    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.052, 8), gunSteelMat);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.004, -0.02);
    this.pistolGroup.add(cylinder);

    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.028, 0.16), gunSteelMat);
    barrel.position.set(0, 0.016, -0.145);
    this.pistolGroup.add(barrel);

    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.014), gunSteelMat);
    sight.position.set(0, 0.034, -0.215);
    this.pistolGroup.add(sight);

    // Starburst muzzle flash
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const fGeo = new THREE.PlaneGeometry(0.24, 0.24);
    this.muzzleFlashMesh = new THREE.Mesh(fGeo, flashMat);
    this.muzzleFlashMesh.position.set(0, 0.018, -0.26);
    this.muzzleFlashMesh.visible = false;
    this.pistolGroup.add(this.muzzleFlashMesh);

    this.muzzleLight = new THREE.PointLight(0xffb454, 0, 14.0, 1.8);
    this.muzzleLight.position.set(0, 0.04, -0.35);
    this.pistolGroup.add(this.muzzleLight);

    // --- LEFT HAND: PERSONAL COLOR-SHIFTED SCP-093 STONE DISC ---
    this.discGroup.position.set(-0.24, -0.22, -0.38);
    this.root.add(this.discGroup);

    const lSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.3), sleeveMat);
    lSleeve.position.set(-0.06, -0.1, 0.22);
    lSleeve.rotation.set(0.24, 0.22, -0.1);
    this.discGroup.add(lSleeve);

    const lGlove = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.068, 0.098), gloveMat);
    lGlove.position.set(-0.01, -0.025, 0.04);
    this.discGroup.add(lGlove);

    this.discMat = new THREE.MeshStandardMaterial({
      color: DISC_COLORS.blue.hex,
      emissive: DISC_COLORS.blue.hex,
      emissiveIntensity: 0.95,
      roughness: 0.38,
      metalness: 0.12,
    });
    this.discMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.016, 20), this.discMat);
    this.discMesh.rotation.set(Math.PI / 2 - 0.42, 0.18, 0.22);
    this.discMesh.position.set(0.025, 0.025, -0.025);
    this.discGroup.add(this.discMesh);

    this.discGlowLight = new THREE.PointLight(DISC_COLORS.blue.hex, 0, 2.8, 2.0);
    this.discGlowLight.position.set(0.03, 0.05, -0.06);
    this.discGroup.add(this.discGlowLight);

    this.setEquipped(false);
  }

  public setEquipped(equipped: boolean): void {
    this.equipped = equipped;
    this.root.visible = equipped;
    this.applyLightState();
  }

  public setLanternOn(on: boolean): void {
    this.lanternOn = on;
    if (on) this.pistolDrawn = false;
    this.applyLightState();
  }

  public toggleLantern(): boolean {
    if (!this.equipped) return false;
    this.lanternOn = !this.lanternOn;
    if (this.lanternOn) this.pistolDrawn = false;
    this.applyLightState();
    return this.lanternOn;
  }

  public setPistolDrawn(drawn: boolean): void {
    this.pistolDrawn = drawn;
    if (drawn) this.lanternOn = false;
    this.applyLightState();
  }

  public setShowDiscInHand(show: boolean): void {
    this.showDiscInHand = show;
    if (show) {
      this.handDiscMeshVisible = true;
      this.discPlaceReach = 0;
      this.discHandRetract = 0;
    }
    this.applyLightState();
  }

  public setDiscPlaceAnimation(reach: number, retract: number): void {
    this.discPlaceReach = THREE.MathUtils.clamp(reach, 0, 1);
    this.discHandRetract = THREE.MathUtils.clamp(retract, 0, 1);
  }

  public setHandDiscMeshVisible(visible: boolean): void {
    this.handDiscMeshVisible = visible;
    this.applyLightState();
  }

  public setDiscColor(color: DiscColor): void {
    const hex = DISC_COLORS[color].hex;
    this.discMat.color.setHex(hex);
    this.discMat.emissive.setHex(hex);
    this.discGlowLight.color.setHex(hex);
  }

  public resetAmmo(): void {
    this.ammo = 5;
  }

  public firePistol(): boolean {
    if (!this.equipped || !this.pistolDrawn || this.ammo <= 0) return false;
    this.ammo--;
    this.recoilAmt = 1.0;
    this.muzzleTimer = 0.075;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.intensity = 28.0;
    return true;
  }

  public setAnomalyFlicker(multiplier: number): void {
    this.flickerMul = THREE.MathUtils.clamp(multiplier, 0, 1.3);
    this.applyLightState();
  }

  private applyLightState(): void {
    const lanternActive = this.equipped && this.lanternOn && !this.pistolDrawn;
    const discActive = this.equipped && this.showDiscInHand && !this.pistolDrawn;
    this.lanternGroup.visible = lanternActive;
    this.pistolGroup.visible = this.equipped && this.pistolDrawn;
    this.discGroup.visible = discActive;
    this.discMesh.visible = discActive && this.handDiscMeshVisible;
    this.discGlowLight.intensity = discActive && this.handDiscMeshVisible ? 1.55 : 0.0;

    this.lanternSpot.intensity = lanternActive ? 24.0 * this.flickerMul : 0.0;
    this.lanternFill.intensity = lanternActive ? 2.0 * this.flickerMul : 0.0;
    this.lanternBulbMat.emissiveIntensity = lanternActive ? 2.1 * this.flickerMul : 0.0;
  }

  public update(
    dt: number,
    moveSpeedRatio: number,
    mouseDX: number,
    mouseDY: number,
    headBobEnabled: boolean,
    nervousTremor = 0
  ): void {
    if (!this.equipped) return;

    this.swayX = THREE.MathUtils.lerp(this.swayX, THREE.MathUtils.clamp(-mouseDX * 0.00045, -0.03, 0.03), dt * 8);
    this.swayY = THREE.MathUtils.lerp(this.swayY, THREE.MathUtils.clamp(mouseDY * 0.00038, -0.025, 0.025), dt * 8);

    if (moveSpeedRatio > 0.05) {
      this.bobPhase += dt * (5.6 + moveSpeedRatio * 3.4);
    } else {
      this.bobPhase += dt * 1.1;
    }

    const bobMul = headBobEnabled ? (moveSpeedRatio > 0.05 ? 1.0 : 0.15) : 0.1;
    const bx = Math.cos(this.bobPhase * 0.5) * 0.01 * bobMul;
    const by = Math.abs(Math.sin(this.bobPhase * 0.5)) * 0.011 * bobMul;
    const tremScale = this.pistolDrawn ? 0.0085 : 0.0045;
    const tremX = nervousTremor > 0.01 ? (Math.random() - 0.5) * tremScale * nervousTremor : 0;
    const tremY = nervousTremor > 0.01 ? (Math.random() - 0.5) * tremScale * nervousTremor : 0;

    this.lanternGroup.position.set(0.27 + this.swayX + bx + tremX, -0.26 + this.swayY - by + tremY, -0.44);

    if (this.discPlaceReach > 0.001 || this.discHandRetract > 0.001) {
      const r = this.discPlaceReach;
      const easeR = r * r * (3 - 2 * r);
      const ret = this.discHandRetract;
      const easeRet = ret * ret * (3 - 2 * ret);

      // Reach forward from resting left hand toward center mirror glass, then retract empty hand cleanly
      let dx = THREE.MathUtils.lerp(-0.24, -0.015, easeR);
      let dy = THREE.MathUtils.lerp(-0.22, -0.045, easeR);
      let dz = THREE.MathUtils.lerp(-0.38, -0.58, easeR);

      if (easeRet > 0.001) {
        dx = THREE.MathUtils.lerp(dx, -0.28, easeRet);
        dy = THREE.MathUtils.lerp(dy, -0.48, easeRet);
        dz = THREE.MathUtils.lerp(dz, -0.26, easeRet);
      }

      this.discGroup.position.set(dx, dy, dz);
      this.discGroup.rotation.set(
        THREE.MathUtils.lerp(0, 0.36, easeR) * (1 - easeRet * 0.6),
        THREE.MathUtils.lerp(0, -0.16, easeR) * (1 - easeRet),
        THREE.MathUtils.lerp(0, -0.18, easeR) * (1 - easeRet)
      );
    } else {
      this.discGroup.position.set(-0.24 + this.swayX * 0.7 - bx * 0.65, -0.22 + this.swayY * 0.7 - by * 0.65, -0.38);
      this.discGroup.rotation.set(0, 0, 0);
    }

    // Pistol recoil spring recovery & muzzle flash decay
    if (this.recoilAmt > 0.001) {
      this.recoilAmt = Math.max(0, this.recoilAmt - dt * 6.2);
    }
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    const recZ = this.recoilAmt * 0.085;
    const recPitch = this.recoilAmt * 0.42;
    this.pistolGroup.scale.setScalar(1.18);
    this.pistolGroup.position.set(
      0.165 + this.swayX * 0.85 + bx * 0.7 + tremX,
      -0.138 + this.swayY * 0.85 - by * 0.7 + tremY + this.recoilAmt * 0.025,
      -0.37 + recZ
    );
    this.pistolGroup.rotation.set(recPitch, 0, -this.recoilAmt * 0.08);
  }
}
