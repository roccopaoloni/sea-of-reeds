import * as THREE from 'three';
import { DISC_COLORS, DiscColor } from '../content/intake';
import { loadGLBModel } from '../engine/assetLoader';

/** Smoothstep helper for gradual light lift/fall with hand animation. */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Generate a restrained PS1 amber-white muzzle flash texture (no cartoonish hard spikes). */
function createStarburstFlashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const cx = 32;
  const cy = 32;
  // Soft amber-white hot core with rapid natural falloff
  const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, 22);
  g.addColorStop(0.0, 'rgba(255, 248, 224, 0.92)');
  g.addColorStop(0.26, 'rgba(255, 206, 128, 0.62)');
  g.addColorStop(0.58, 'rgba(218, 124, 52, 0.16)');
  g.addColorStop(1.0, 'rgba(180, 74, 24, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);

  // Subtle short asymmetric gas-port wisps
  ctx.save();
  ctx.translate(cx, cy);
  const rays = [0.2, 1.4, 2.7, 4.1, 5.4];
  for (let i = 0; i < rays.length; i++) {
    ctx.save();
    ctx.rotate(rays[i]);
    const len = i % 2 === 0 ? 18 : 13;
    const w = i % 2 === 0 ? 2.6 : 1.8;
    ctx.fillStyle = 'rgba(255, 224, 158, 0.42)';
    ctx.beginPath();
    ctx.moveTo(0, -w);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, w);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.userData.__cachedAsset = true;
  return tex;
}

/** Generate a carved cinnabar-stone texture for SCP-093 with canon concentric engravings. */
function createDiscEngravingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dcd4cc';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(24, 16, 14, 0.72)';
  ctx.lineWidth = 2;
  for (const r of [10, 18, 26]) {
    ctx.beginPath();
    ctx.arc(32, 32, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Canon deep radial cuts
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    ctx.moveTo(32 + Math.cos(a) * 10, 32 + Math.sin(a) * 10);
    ctx.lineTo(32 + Math.cos(a) * 26, 32 + Math.sin(a) * 26);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.userData.__cachedAsset = true;
  return tex;
}

/**
 * What the subject carries: battery lamp, revolver, disc, each in a gloved hand.
 * Smooth draw/holster/toggle transitions, starburst muzzle flash, and proper strange_revolver hand retention.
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
  private lanternLift = 0;
  private pistolLift = 0;
  private discLift = 0;
  private hideHands = false;
  private lanternSpot: THREE.SpotLight;
  private lanternTarget = new THREE.Object3D();
  private lanternFill: THREE.PointLight;
  private lanternBulbMat: THREE.MeshStandardMaterial;

  private muzzleFlashMesh: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  private muzzleTimer = 0;
  private recoilAmt = 0;
  private dryClickAmt = 0;

  public lanternOn = false;
  public pistolDrawn = false;
  public showDiscInHand = false;
  public ammo = 5;
  public equipped = false;

  private bobPhase = 0;
  private tremorClock = 0;
  private swayX = 0;
  private swayY = 0;
  private spotAimX = 0;
  private spotAimY = 0;
  private spotPosX = 0.22;
  private spotPosY = -0.24;
  private flickerMul = 1.0;

  constructor(camera: THREE.Camera) {
    camera.add(this.root);

    // --- RIGHT HAND: CHUNKY 1960s FIELD LANTERN ---
    this.lanternGroup.position.set(0.25, -0.275, -0.5);
    this.root.add(this.lanternGroup);

    this.lanternBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffd796,
      emissive: 0xffb854,
      emissiveIntensity: 0,
      roughness: 0.25,
      side: THREE.FrontSide,
    });
    this.lanternBulbMat.defines = { PS1_NO_SNAP: '' };
    this.lanternBulbMat.userData.alwaysNoSnap = true;
    // Front-facing single-sided lens disc so it NEVER shines back toward the camera!
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.042, 12), this.lanternBulbMat);
    bulb.rotation.y = Math.PI;
    bulb.position.set(0, 0, -0.100);
    bulb.frustumCulled = false;
    this.lanternGroup.add(bulb);

    // Focused narrow claustrophobic beam positioned AHEAD of the lantern bezel (-0.608) so it never blasts the cone back white!
    this.lanternSpot = new THREE.SpotLight(0xffcf8a, 0, 24.0, Math.PI / 4.8, 0.56, 1.55);
    this.lanternSpot.position.set(0.22, -0.24, -0.64);
    this.lanternSpot.castShadow = true;
    this.lanternSpot.shadow.mapSize.set(512, 512);
    this.lanternSpot.shadow.camera.near = 0.25;
    this.lanternSpot.shadow.camera.far = 17.0;
    this.lanternSpot.shadow.bias = -0.002;
    this.lanternTarget.position.set(0.08, -0.18, -6.5);
    this.root.add(this.lanternSpot);
    this.root.add(this.lanternTarget);
    this.lanternSpot.target = this.lanternTarget;

    // Gentle forward spill ahead of the bezel so nearby walls warm up without blasting the glove into bright peach skin
    this.lanternFill = new THREE.PointLight(0xd8a66c, 0, 4.6, 1.6);
    this.lanternFill.position.set(0.14, -0.18, -0.64);
    this.root.add(this.lanternFill);

    // --- CANON 1960s .38 SERVICE REVOLVER / STRANGE RAIL REVOLVER ---
    this.pistolGroup.position.set(0.125, -0.138, -0.46);
    this.root.add(this.pistolGroup);

    const flashMat = new THREE.MeshBasicMaterial({
      map: createStarburstFlashTexture(),
      color: 0xffdea0,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    flashMat.defines = { PS1_NO_SNAP: '' };
    flashMat.userData.alwaysNoSnap = true;
    const fGeo = new THREE.PlaneGeometry(0.16, 0.16);
    this.muzzleFlashMesh = new THREE.Mesh(fGeo, flashMat);
    this.muzzleFlashMesh.position.set(0, 0.036, -0.27);
    this.muzzleFlashMesh.frustumCulled = false;
    this.muzzleFlashMesh.visible = false;
    this.pistolGroup.add(this.muzzleFlashMesh);

    this.muzzleLight = new THREE.PointLight(0xffb454, 0, 14.0, 1.8);
    this.muzzleLight.position.set(0, 0.04, -0.35);
    this.pistolGroup.add(this.muzzleLight);

    // --- LEFT HAND: PERSONAL COLOR-SHIFTED SCP-093 STONE DISC ---
    this.discGroup.position.set(-0.23, -0.19, -0.38);
    this.root.add(this.discGroup);

    this.discMat = new THREE.MeshStandardMaterial({
      map: createDiscEngravingTexture(),
      color: DISC_COLORS.blue.hex,
      emissive: DISC_COLORS.blue.hex,
      emissiveIntensity: 0.85,
      roughness: 0.42,
      metalness: 0.12,
    });
    this.discMat.defines = { PS1_NO_SNAP: '' };
    this.discMat.userData.alwaysNoSnap = true;
    this.discMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.014, 18), this.discMat);
    this.discMesh.rotation.set(Math.PI / 2, 0, 0);
    this.discMesh.frustumCulled = false;
    this.discGroup.add(this.discMesh);

    this.discGlowLight = new THREE.PointLight(DISC_COLORS.blue.hex, 0, 2.8, 2.0);
    this.discGlowLight.position.set(0.03, 0.05, -0.06);
    this.discGroup.add(this.discGlowLight);

    this.setEquipped(false);
    void this.loadModels();
  }

  /** Hands, sleeves and tools come from models/scripts/build_props.py + strange_revolver.glb. */
  private async loadModels(): Promise<void> {
    const prepMesh = (o: THREE.Object3D): void => {
      o.traverse((c) => {
        c.frustumCulled = false;
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const fixMat = (srcMat: THREE.Material): THREE.Material => {
          const cloned = srcMat.clone();
          const m = cloned as THREE.MeshStandardMaterial;
          m.defines = { ...m.defines, PS1_NO_SNAP: '' };
          m.userData.alwaysNoSnap = true;
          // Never force grey ambient emissive onto hands/sleeves so pitch-black blackouts stay truly dark
          if (!m.emissive || m.emissive.getHex() === 0) {
            m.emissive = new THREE.Color(0x000000);
            m.emissiveIntensity = 0;
          }
          // Match 04a-art-direction-spec: dark oil-stained brown leather gloves & drab olive-khaki canvas sleeves (zero bare skin!)
          const isGlove = m.name === 'PR_glove' || /hand/i.test(mesh.name);
          const isSleeve = m.name === 'PR_canvas' || /sleeve/i.test(mesh.name);
          if (isGlove) {
            m.color.setHex(0x3a3028);
            m.roughness = 0.88;
            m.metalness = 0.05;
          } else if (isSleeve) {
            m.color.setHex(0x6b674f);
            m.roughness = 0.94;
            m.metalness = 0.02;
          } else {
            m.metalness = Math.min(m.metalness ?? 0, 0.25);
            m.roughness = Math.max(m.roughness ?? 0.8, 0.72);
          }
          m.needsUpdate = true;
          return m;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fixMat) : fixMat(mesh.material);
      });
    };

    try {
      const src = await loadGLBModel('./models/fp_rig.glb', true);
      const take = (prefix: string, into: THREE.Object3D): void => {
        for (const o of [...src.children]) {
          if (o.name !== prefix && !o.name.startsWith(prefix + '_')) continue;
          prepMesh(o);
          into.add(o);
        }
      };
      take('FP_Lantern', this.lanternGroup);
      take('FP_Revolver', this.serviceGun);
      take('FP_Strange', this.strangeGun);
      take('FP_Disc', this.discGroup);
    } catch (err) {
      console.warn('[FirstPersonRig] fp_rig.glb failed to load:', err);
    }

    // Load sculpted Yellow Floor -54 Strange Revolver WITHOUT deleting FP_Strange_Hand & FP_Strange_Sleeve!
    try {
      const sr = await loadGLBModel('./models/strange_revolver.glb', true);
      prepMesh(sr);
      sr.scale.setScalar(1.08);
      sr.position.set(0, 0.018, -0.02);
      // Remove only the old placeholder gun body, preserving the gloved hand and sleeve!
      for (const child of [...this.strangeGun.children]) {
        if (!/hand|sleeve/i.test(child.name)) {
          this.strangeGun.remove(child);
        }
      }
      this.strangeGun.add(sr);
    } catch {
      // Keep fallback FP_Strange mesh if strange_revolver.glb is unavailable
    }

    this.serviceGun.visible = !this.strange;
    this.strangeGun.visible = this.strange;
    this.pistolGroup.add(this.serviceGun, this.strangeGun);
  }

  /** Swap the service revolver for the magnetic-rail revolver from Safe -54. */
  public setStrangeGun(on: boolean, rounds = 6): void {
    this.strange = on;
    this.serviceGun.visible = !on;
    this.strangeGun.visible = on;
    this.maxAmmo = on ? rounds : 5;
    this.ammo = this.maxAmmo;
    // Tint muzzle flash cold amber-white for the rail revolver vs warm orange for .38 service
    const fMat = this.muzzleFlashMesh.material as THREE.MeshBasicMaterial;
    fMat.color.setHex(on ? 0xfff0b8 : 0xffe49e);
    this.muzzleFlashMesh.position.set(0, on ? 0.048 : 0.036, on ? -0.31 : -0.27);
    this.muzzleLight.color.setHex(on ? 0xffd27a : 0xffb454);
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
    if (!this.equipped || !this.pistolDrawn) return false;
    if (this.ammo <= 0) {
      this.dryClickAmt = 1.0;
      return false;
    }
    this.ammo--;
    this.recoilAmt = 1.0;
    this.muzzleTimer = 0.042;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
    this.muzzleFlashMesh.scale.setScalar(0.75 + Math.random() * 0.22);
    this.muzzleLight.intensity = this.strange ? 30.0 : 22.0;
    return true;
  }

  /** 0..1 strength of the lantern beam, for shaders that light themselves. */
  public get lampStrength(): number {
    if (!this.equipped || this.pistolDrawn) return 0;
    const liftFade = smoothstep(0.25, 0.85, this.lanternLift);
    return liftFade * this.flickerMul * (1 - this.lowered * 0.92);
  }

  /** Drop the hands out of frame while the land camera is raised. */
  public setHandsHidden(hidden: boolean): void {
    this.hideHands = hidden;
  }

  public setAnomalyFlicker(multiplier: number): void {
    const clamped = THREE.MathUtils.clamp(multiplier, 0, 1.3);
    if (Math.abs(clamped - this.flickerMul) < 0.005) return;
    this.flickerMul = clamped;
    this.applyLightState();
  }

  private applyLightState(): void {
    const camDim = 1 - this.lowered * 0.95;
    const liftFade = smoothstep(0.25, 0.85, this.lanternLift);
    const lanternMul = this.equipped && !this.pistolDrawn ? liftFade * this.flickerMul * camDim : 0.0;
    const discActive = this.equipped && this.showDiscInHand && !this.pistolDrawn;

    this.discMesh.visible = this.handDiscMeshVisible;
    this.discGlowLight.intensity = discActive && this.handDiscMeshVisible ? 1.55 * camDim : 0.0;

    this.lanternSpot.intensity = 24.0 * lanternMul;
    this.lanternFill.intensity = 0.95 * lanternMul;
    this.lanternBulbMat.emissiveIntensity = 1.15 * liftFade * (this.equipped && !this.pistolDrawn ? this.flickerMul : 0);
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
    const smooth = 1 - Math.exp(-11 * dt);
    const prevLowered = this.lowered;
    const prevLanternLift = this.lanternLift;
    this.lowered = THREE.MathUtils.lerp(this.lowered, this.hideHands ? 1 : 0, smooth);
    this.root.position.y = -0.42 * this.lowered;

    // Smooth draw/holster transitions instead of instant pop-in/out!
    const wantLantern = this.lanternOn && !this.pistolDrawn ? 1 : 0;
    const wantPistol = this.pistolDrawn ? 1 : 0;
    const wantDisc = this.showDiscInHand && !this.pistolDrawn ? 1 : 0;
    this.lanternLift = THREE.MathUtils.lerp(this.lanternLift, wantLantern, smooth);
    this.pistolLift = THREE.MathUtils.lerp(this.pistolLift, wantPistol, smooth);
    this.discLift = THREE.MathUtils.lerp(this.discLift, wantDisc, smooth);

    this.lanternGroup.visible = this.lanternLift > 0.03;
    this.pistolGroup.visible = this.pistolLift > 0.03;
    this.discGroup.visible = this.discLift > 0.03;
    if (Math.abs(this.lowered - prevLowered) > 0.004 || Math.abs(this.lanternLift - prevLanternLift) > 0.002) {
      this.applyLightState();
    }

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

    // Framerate-independent organic nervous hand tremor
    this.tremorClock += dt;
    const tremScale = this.pistolDrawn ? 0.0055 : 0.0032;
    const tremX =
      nervousTremor > 0.01
        ? (Math.sin(this.tremorClock * 31.3) * 0.6 + Math.sin(this.tremorClock * 53.7) * 0.4) * tremScale * nervousTremor
        : 0;
    const tremY =
      nervousTremor > 0.01
        ? (Math.cos(this.tremorClock * 27.9) * 0.6 + Math.sin(this.tremorClock * 46.1) * 0.4) * tremScale * nervousTremor
        : 0;

    const lDrop = (1 - this.lanternLift) * 0.28;
    this.lanternGroup.position.set(0.25 + this.swayX + bx + tremX, -0.275 + this.swayY - by + tremY - lDrop, -0.5);
    this.lanternGroup.rotation.set(0.04 - by * 1.5 - (1 - this.lanternLift) * 0.48, 0.1 + this.swayX * 1.4, -bx * 2.2);

    // Smoothly damp spotlight position & aim relative to camera (no 31Hz tremor -> zero shadow swimming on walls!)
    const spotSmooth = 1 - Math.exp(-7.5 * dt);
    this.spotPosX = THREE.MathUtils.lerp(this.spotPosX, 0.22 + this.swayX * 0.55 + bx * 0.45, spotSmooth);
    this.spotPosY = THREE.MathUtils.lerp(this.spotPosY, -0.23 + this.swayY * 0.55 - by * 0.45 - lDrop * 0.35, spotSmooth);
    this.spotAimX = THREE.MathUtils.lerp(this.spotAimX, 0.06 + this.swayX * 4.2 + bx * 2.0, spotSmooth);
    this.spotAimY = THREE.MathUtils.lerp(this.spotAimY, -0.14 + this.swayY * 3.8 - by * 2.4 - (1 - this.lanternLift) * 1.1, spotSmooth);
    this.lanternSpot.position.set(this.spotPosX, this.spotPosY, -0.64);
    this.lanternTarget.position.set(this.spotAimX, this.spotAimY, -6.5);

    if (this.discPlaceReach > 0.001 || this.discHandRetract > 0.001) {
      const r = this.discPlaceReach;
      const easeR = r * r * (3 - 2 * r);
      const ret = this.discHandRetract;
      const easeRet = ret * ret * (3 - 2 * ret);

      let dx = THREE.MathUtils.lerp(-0.23, -0.015, easeR);
      let dy = THREE.MathUtils.lerp(-0.19, -0.045, easeR);
      let dz = THREE.MathUtils.lerp(-0.38, -0.58, easeR);

      if (easeRet > 0.001) {
        dx = THREE.MathUtils.lerp(dx, -0.27, easeRet);
        dy = THREE.MathUtils.lerp(dy, -0.46, easeRet);
        dz = THREE.MathUtils.lerp(dz, -0.26, easeRet);
      }

      // Hold pose angles the left hand slightly inward; reaching straightens the palm/disc flush onto the mirror glass
      this.discGroup.position.set(dx, dy, dz);
      this.discGroup.rotation.set(
        THREE.MathUtils.lerp(-0.08, -0.02, easeR) - easeRet * 0.24,
        THREE.MathUtils.lerp(0.24, 0.03, easeR) * (1 - easeRet * 0.5),
        THREE.MathUtils.lerp(-0.06, -0.02, easeR) * (1 - easeRet)
      );
    } else {
      const dDrop = (1 - this.discLift) * 0.26;
      this.discGroup.position.set(-0.23 + this.swayX * 0.7 - bx * 0.65, -0.19 + this.swayY * 0.7 - by * 0.65 - dDrop, -0.38);
      this.discGroup.rotation.set(-0.08 - (1 - this.discLift) * 0.4, 0.24, -0.06);
    }

    // Exponential spring recoil + dry-fire hammer nudge + muzzle flash decay
    if (this.recoilAmt > 0.001) {
      this.recoilAmt *= Math.exp(-9.5 * dt);
      if (this.recoilAmt < 0.002) this.recoilAmt = 0;
    }
    if (this.dryClickAmt > 0.001) {
      this.dryClickAmt *= Math.exp(-16 * dt);
      if (this.dryClickAmt < 0.002) this.dryClickAmt = 0;
    }
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    const pDrop = (1 - this.pistolLift) * 0.28;
    const recZ = this.recoilAmt * 0.088;
    const recPitch = this.recoilAmt * 0.44 + this.dryClickAmt * 0.04;
    this.pistolGroup.position.set(
      0.125 + this.swayX * 0.85 + bx * 0.7 + tremX,
      -0.138 + this.swayY * 0.85 - by * 0.7 + tremY + this.recoilAmt * 0.028 - pDrop,
      -0.46 + recZ
    );
    this.pistolGroup.rotation.set(recPitch - (1 - this.pistolLift) * 0.65, 0.035, -this.recoilAmt * 0.085);
  }
}
