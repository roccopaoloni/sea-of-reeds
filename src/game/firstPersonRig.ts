import * as THREE from 'three';
import { DISC_COLORS, DiscColor } from '../content/intake';
import { loadGLBModel } from '../engine/assetLoader';

/**
 * What the subject carries: battery lamp, revolver, disc, each in a gloved hand. One at a time, because the
 * dark and the gun are meant to be a choice.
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
  private serviceGun = new THREE.Group();
  private strangeGun = new THREE.Group();
  public strange = false;
  public maxAmmo = 5;
  private lowered = 0;
  private hideHands = false;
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

    // --- RIGHT HAND: CHUNKY 1960s FIELD LANTERN ---
    this.lanternGroup.position.set(0.27, -0.26, -0.44);
    this.root.add(this.lanternGroup);

    this.lanternBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffd796,
      emissive: 0xffb854,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.053, 0.053, 0.006, 12), this.lanternBulbMat);
    bulb.rotation.x = Math.PI / 2;
    bulb.position.set(0, 0, -0.1);
    this.lanternGroup.add(bulb);

    // Focused narrow claustrophobic beam + crisp 256px PS1 BasicShadowMap flashlight shadow!
    this.lanternSpot = new THREE.SpotLight(0xffcf8a, 0, 26.0, Math.PI / 4.8, 0.56, 1.55);
    this.lanternSpot.position.set(0, -0.02, -0.10);
    this.lanternSpot.castShadow = true;
    this.lanternSpot.shadow.mapSize.set(256, 256);
    this.lanternSpot.shadow.camera.near = 0.25;
    this.lanternSpot.shadow.camera.far = 22.0;
    this.lanternSpot.shadow.bias = -0.0025;
    this.lanternTarget.position.set(0, -0.04, -6.0);
    this.lanternGroup.add(this.lanternSpot);
    this.lanternGroup.add(this.lanternTarget);
    this.lanternSpot.target = this.lanternTarget;

    // Pull lanternFill close to camera so it NEVER clips through walls into adjacent rooms!
    this.lanternFill = new THREE.PointLight(0xffb866, 0, 4.4, 2.0);
    this.lanternFill.position.set(-0.10, 0.14, -0.14);
    this.lanternGroup.add(this.lanternFill);

    // --- CANON 1960s .38 SERVICE REVOLVER (5 ROUNDS) ---
    this.pistolGroup.position.set(0.22, -0.22, -0.44);
    this.root.add(this.pistolGroup);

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
    this.muzzleFlashMesh.position.set(0, 0.026, -0.25);
    this.muzzleFlashMesh.visible = false;
    this.pistolGroup.add(this.muzzleFlashMesh);

    this.muzzleLight = new THREE.PointLight(0xffb454, 0, 14.0, 1.8);
    this.muzzleLight.position.set(0, 0.04, -0.35);
    this.pistolGroup.add(this.muzzleLight);

    // --- LEFT HAND: PERSONAL COLOR-SHIFTED SCP-093 STONE DISC ---
    this.discGroup.position.set(-0.24, -0.22, -0.38);
    this.root.add(this.discGroup);

    this.discMat = new THREE.MeshStandardMaterial({
      color: DISC_COLORS.blue.hex,
      emissive: DISC_COLORS.blue.hex,
      emissiveIntensity: 0.95,
      roughness: 0.38,
      metalness: 0.12,
    });
    this.discMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.016, 20), this.discMat);
    this.discMesh.rotation.set(Math.PI / 2, 0, 0);
    this.discGroup.add(this.discMesh);

    this.discGlowLight = new THREE.PointLight(DISC_COLORS.blue.hex, 0, 2.8, 2.0);
    this.discGlowLight.position.set(0.03, 0.05, -0.06);
    this.discGroup.add(this.discGlowLight);

    this.setEquipped(false);
    void this.loadModels();
  }

  /** Hands, sleeves and tools come from models/scripts/build_props.py. */
  private async loadModels(): Promise<void> {
    const src = await loadGLBModel('./models/fp_rig.glb', true);
    const take = (prefix: string, into: THREE.Object3D): void => {
      for (const o of [...src.children]) {
        if (o.name !== prefix && !o.name.startsWith(prefix + '_')) continue;
        o.traverse((c) => {
          c.frustumCulled = false;
          const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m) {
            // The snap grid would make anything this close to the lens swim
            m.defines = { ...m.defines, PS1_NO_SNAP: '' };
            // A trace of fill so the hands never vanish into an unlit level
            m.emissive = new THREE.Color(0x0b0d10);
            m.emissiveIntensity = 1;
            // Bare metal this close to a lamp is nothing but sparkle at this resolution
            m.metalness = Math.min(m.metalness, 0.25);
            m.roughness = Math.max(m.roughness, 0.72);
            m.needsUpdate = true;
          }
        });
        into.add(o);
      }
    };
    take('FP_Lantern', this.lanternGroup);
    take('FP_Revolver', this.serviceGun);
    take('FP_Strange', this.strangeGun);
    take('FP_Disc', this.discGroup);
    // Load our dedicated sculpted Yellow Floor -54 Strange Revolver model cleanly into strangeGun!
    loadGLBModel('./models/strange_revolver.glb', true)
      .then((sr) => {
        sr.traverse((c) => {
          c.frustumCulled = false;
          const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m) {
            m.defines = { ...m.defines, PS1_NO_SNAP: '' };
            m.needsUpdate = true;
          }
        });
        sr.scale.setScalar(1.18);
        sr.position.set(0, 0.015, 0.02);
        this.strangeGun.clear();
        this.strangeGun.add(sr);
      })
      .catch(() => {
        // Fallback to FP_Strange if missing
      });
    // Respect current state even if setStrangeGun was called before GLB finished loading!
    this.serviceGun.visible = !this.strange;
    this.strangeGun.visible = this.strange;
    this.pistolGroup.add(this.serviceGun, this.strangeGun);
  }

  /** Swap the service revolver for the one from the safe on fifty-four. */
  public setStrangeGun(on: boolean, rounds = 6): void {
    this.strange = on;
    this.serviceGun.visible = !on;
    this.strangeGun.visible = on;
    this.maxAmmo = on ? rounds : 5;
    this.ammo = this.maxAmmo;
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
    this.ammo = this.maxAmmo;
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

  /** 0..1 strength of the lantern beam, for shaders that light themselves. */
  public get lampStrength(): number {
    return this.equipped && this.lanternOn && !this.pistolDrawn ? this.flickerMul : 0;
  }

  /** Drop the hands out of frame while the land camera is raised. */
  public setHandsHidden(hidden: boolean): void {
    this.hideHands = hidden;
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
    const smooth = 1 - Math.exp(-10 * dt);
    this.lowered = THREE.MathUtils.lerp(this.lowered, this.hideHands ? 1 : 0, smooth);
    this.root.position.y = -0.42 * this.lowered;

    const invDt = 1 / Math.max(dt, 1 / 240);
    const rateX = mouseDX * invDt * 0.016;
    const rateY = mouseDY * invDt * 0.016;
    const swayAlpha = 1 - Math.exp(-8.5 * dt);
    this.swayX = THREE.MathUtils.lerp(this.swayX, THREE.MathUtils.clamp(-rateX * 0.00045, -0.03, 0.03), swayAlpha);
    this.swayY = THREE.MathUtils.lerp(this.swayY, THREE.MathUtils.clamp(rateY * 0.00038, -0.025, 0.025), swayAlpha);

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

    this.lanternGroup.position.set(0.25 + this.swayX + bx + tremX, -0.275 + this.swayY - by + tremY, -0.5);
    this.lanternGroup.rotation.set(0.04 - by * 1.5, 0.1 + this.swayX * 1.4, -bx * 2.2);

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
    this.pistolGroup.position.set(
      0.125 + this.swayX * 0.85 + bx * 0.7 + tremX,
      -0.138 + this.swayY * 0.85 - by * 0.7 + tremY + this.recoilAmt * 0.025,
      -0.46 + recZ
    );
    this.pistolGroup.rotation.set(recPitch, 0.035, -this.recoilAmt * 0.08);
  }
}
