import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { createContactShadow } from '../engine/ps1Materials';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();

// ---------------------------------------------------------------------------
// 1. THE AUDITOR (Yellow Test Floor +115 Acoustic Stalker — the_auditor.glb)
// ---------------------------------------------------------------------------
export interface AuditorUpdateResult {
  dist: number;
  alerted: boolean;
  scrapeTick: boolean;
  caught: boolean;
  dread: number;
}

/**
 * Tall (2.45m) corporate-liturgical apparition patrolling Floor +115 aisles during Hymn silences.
 * Listens for movement & flashlight clicks; crouching behind desks breaks its notice while its
 * needle-thin porcelain hands scrape the metal partitions right above your head.
 */
export class TheAuditor {
  public readonly group = new THREE.Group();
  private torso: THREE.Object3D | null = null;
  private head: THREE.Object3D | null = null;
  private armL: THREE.Object3D | null = null;
  private armR: THREE.Object3D | null = null;
  private lamp: THREE.PointLight;
  private shadow: THREE.Mesh;

  private waypoints: THREE.Vector3[];
  private wpIdx = 0;
  public alert = 0; // 0..1
  private scrapeTimer = 0;
  private rushTime = 0;
  public active = false;

  constructor(waypoints: THREE.Vector3[]) {
    this.waypoints = waypoints;
    this.group.visible = false;
    if (waypoints.length > 0) this.group.position.copy(waypoints[0]);

    // Sickly cold sodium-green halo when its porcelain mask turns toward you
    this.lamp = new THREE.PointLight(0xd9c268, 0, 8.5, 1.8);
    this.lamp.position.set(0, 2.05, 0.25);
    this.group.add(this.lamp);

    this.shadow = createContactShadow(0.92, 0.78);
    this.group.add(this.shadow);

    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const m = await loadGLBModel('./models/the_auditor.glb', true);
      m.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = false;
        }
        const n = o.name;
        if (n.startsWith('Auditor_Torso')) this.torso = o;
        else if (n.startsWith('Auditor_Head')) this.head = o;
        else if (n.startsWith('Auditor_ArmL')) this.armL = o;
        else if (n.startsWith('Auditor_ArmR')) this.armR = o;
      });
      this.group.add(m);
    } catch (err) {
      console.warn('[TheAuditor] Failed to load the_auditor.glb:', err);
    }
  }

  public setActive(on: boolean, nearPos?: THREE.Vector3): void {
    this.active = on;
    this.group.visible = on;
    if (on && nearPos && this.waypoints.length > 0) {
      // Spawn at a waypoint 10-18m away from the player so it stalks INTO view through the aisles!
      let best = 0;
      let bestScore = Infinity;
      for (let i = 0; i < this.waypoints.length; i++) {
        const d = this.waypoints[i].distanceTo(nearPos);
        const score = Math.abs(d - 13.5);
        if (d > 7.5 && score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      this.wpIdx = best;
      this.group.position.copy(this.waypoints[best]);
      this.alert = 0;
      this.rushTime = 0;
    } else if (!on) {
      this.lamp.intensity = 0;
      this.alert = 0;
      this.rushTime = 0;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerMoving: boolean,
    playerCrouching: boolean,
    lanternOn: boolean
  ): AuditorUpdateResult {
    const res: AuditorUpdateResult = { dist: 999, alerted: false, scrapeTick: false, caught: false, dread: 0 };
    if (!this.active) return res;

    _vA.set(playerPos.x - this.group.position.x, 0, playerPos.z - this.group.position.z);
    const dist = _vA.length();
    res.dist = dist;

    // Acoustic detection: moving upright or shining flashlight close alerts it rapidly; crouching dark hides you!
    let hearRate = -0.35;
    if (playerMoving) {
      hearRate = playerCrouching ? (dist < 6.5 ? 0.25 : -0.1) : dist < 18 ? 0.95 : 0.48;
    } else if (lanternOn && dist < 11) {
      hearRate = 0.42;
    }
    this.alert = THREE.MathUtils.clamp(this.alert + hearRate * dt, 0, 1);
    res.alerted = this.alert > 0.55;

    // Movement: glides silently between aisle waypoints, or lurches relentlessly toward player when alerted
    let target: THREE.Vector3;
    let speed: number;
    if (this.alert > 0.55) {
      target = playerPos;
      this.rushTime += dt;
      speed = 3.8 + Math.min(2.4, this.rushTime * 0.7);
    } else {
      this.rushTime = 0;
      target = this.waypoints[this.wpIdx];
      speed = 2.4;
      if (Math.hypot(target.x - this.group.position.x, target.z - this.group.position.z) < 0.85) {
        this.wpIdx = (this.wpIdx + 1) % this.waypoints.length;
        target = this.waypoints[this.wpIdx];
      }
    }

    _vB.set(target.x - this.group.position.x, 0, target.z - this.group.position.z);
    const stepD = _vB.length();
    if (stepD > 0.05) {
      _vB.divideScalar(stepD);
      this.group.position.x += _vB.x * Math.min(stepD, speed * dt);
      this.group.position.z += _vB.z * Math.min(stepD, speed * dt);
      const desiredYaw = Math.atan2(_vB.x, _vB.z);
      let diff = desiredYaw - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * Math.min(1, dt * (res.alerted ? 9 : 4));
    }

    // Stepped 10fps uncanny animation: hovering cassock sway, cracking vertical-slit head tilt, raking arms
    const qTime = Math.floor(elapsed * 10) / 10;
    if (this.torso) {
      this.torso.position.y = Math.sin(qTime * 2.4) * 0.05;
      this.torso.rotation.z = Math.sin(qTime * 1.9) * 0.04;
    }
    if (this.head) {
      const twitch = res.alerted ? Math.sin(elapsed * 34) * 0.14 : Math.sin(qTime * 1.3) * 0.08;
      this.head.rotation.z = (res.alerted ? 0.34 : 0.12) + twitch;
      this.head.rotation.x = res.alerted ? -0.18 : 0.06;
    }
    if (this.armL && this.armR) {
      const reach = res.alerted ? -0.88 : -0.22;
      this.armL.rotation.x = reach + Math.sin(qTime * 4.5) * 0.16;
      this.armR.rotation.x = reach - Math.sin(qTime * 4.5) * 0.16;
      this.armL.rotation.z = res.alerted ? -0.28 : -0.14;
      this.armR.rotation.z = res.alerted ? 0.28 : 0.14;
    }

    this.lamp.intensity = (res.alerted ? 5.2 : 1.1) + Math.sin(elapsed * 19) * (res.alerted ? 1.2 : 0.2);

    // Periodic porcelain claw-on-cubicle scrape cue
    this.scrapeTimer -= dt;
    if (this.scrapeTimer <= 0 && dist < 17) {
      this.scrapeTimer = res.alerted ? 1.15 : 2.8 + Math.random() * 1.6;
      res.scrapeTick = true;
    }

    res.dread = THREE.MathUtils.clamp((1 - dist / 16) * (res.alerted ? 1.0 : 0.58), 0, 1);
    if (dist < (res.alerted ? 1.45 : 0.95) && !(playerCrouching && !playerMoving && !res.alerted)) {
      res.caught = true;
    }
    return res;
  }

  public dispose(): void {
    this.shadow.material instanceof THREE.Material && this.shadow.material.dispose();
  }
}

// ---------------------------------------------------------------------------
// 2. RED HARVESTER (Canon SCP-093 Red Test Unclean Technician — red_harvester.glb)
// ---------------------------------------------------------------------------
export interface HarvesterUpdateResult {
  dist: number;
  stepTick: boolean;
  caught: boolean;
  dread: number;
  staggered: boolean;
}

/**
 * Relentless unkillable pursuer for Red Test Act 3 (Tank Hall & Processing Conduit).
 * Based on the canon Red Test Technician who leaked green-brown Tears fluid under gunfire
 * and refused to go down: shooting sprays glowing fluid and knocks it back for 3.2s,
 * after which it rises angrier and faster!
 */
export class RedHarvester {
  public readonly group = new THREE.Group();
  private torso: THREE.Object3D | null = null;
  private head: THREE.Object3D | null = null;
  private armR: THREE.Object3D | null = null;
  private armL: THREE.Object3D | null = null;
  private legL: THREE.Object3D | null = null;
  private legR: THREE.Object3D | null = null;
  private core: THREE.Object3D | null = null;
  private ichorLight: THREE.PointLight;
  private shadow: THREE.Mesh;

  // Pooled green-brown fluid splatter particles (zero per-shot allocation!)
  private drops: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
  private dropGeo = new THREE.SphereGeometry(0.055, 5, 4);
  private dropMat = new THREE.MeshBasicMaterial({ color: 0x6b8f24 });

  public active = false;
  public hitsTaken = 0;
  private stagger = 0;
  private stepAccum = 0;
  private gaitPhase = 0;

  constructor(private scene: THREE.Scene, startPos: THREE.Vector3) {
    this.group.position.copy(startPos);
    this.group.visible = false;

    this.ichorLight = new THREE.PointLight(0x7ca82c, 0, 9.5, 1.7);
    this.ichorLight.position.set(0, 1.35, 0.35);
    this.group.add(this.ichorLight);

    this.shadow = createContactShadow(0.88, 0.8);
    this.group.add(this.shadow);

    // Pre-allocate 14 fluid droplets in pool
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(this.dropGeo, this.dropMat);
      m.visible = false;
      scene.add(m);
      this.drops.push({ mesh: m, vel: new THREE.Vector3(), life: 0 });
    }

    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const m = await loadGLBModel('./models/red_harvester.glb', true);
      m.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = false;
        }
        const n = o.name;
        if (n.startsWith('Harv_Torso')) this.torso = o;
        else if (n.startsWith('Harv_Head')) this.head = o;
        else if (n.startsWith('Harv_ArmR')) this.armR = o;
        else if (n.startsWith('Harv_ArmL')) this.armL = o;
        else if (n.startsWith('Harv_LegL')) this.legL = o;
        else if (n.startsWith('Harv_LegR')) this.legR = o;
        else if (n.startsWith('Harv_FluidCore')) this.core = o;
      });
      this.group.add(m);
    } catch (err) {
      console.warn('[RedHarvester] Failed to load red_harvester.glb:', err);
    }
  }

  public spawn(pos: THREE.Vector3): void {
    this.group.position.copy(pos);
    this.group.visible = true;
    this.active = true;
    this.stagger = 0;
    this.hitsTaken = 0;
    this.ichorLight.intensity = 4.2;
  }

  public deactivate(): void {
    this.active = false;
    this.group.visible = false;
    this.ichorLight.intensity = 0;
  }

  /** Test if camera shot hits the Harvester; if so, sprays glowing green-brown Tears fluid & staggers it! */
  public tryShoot(camPos: THREE.Vector3, camDir: THREE.Vector3): boolean {
    if (!this.active) return false;
    _vA.set(this.group.position.x, this.group.position.y + 1.25, this.group.position.z).sub(camPos);
    const d = _vA.length();
    if (d > 28 || d < 0.3) return false;
    const dot = _vA.divideScalar(d).dot(camDir);
    if (dot < 0.935) return false;

    this.hitsTaken++;
    this.stagger = Math.max(1.9, 3.4 - this.hitsTaken * 0.25);
    // Knock back slightly along shot direction
    this.group.position.x += camDir.x * 1.15;
    this.group.position.z += camDir.z * 1.15;

    // Emit pooled green-brown fluid spray!
    for (let i = 0; i < this.drops.length; i++) {
      const dr = this.drops[i];
      dr.mesh.position.set(
        this.group.position.x + (Math.random() - 0.5) * 0.45,
        this.group.position.y + 1.1 + (Math.random() - 0.5) * 0.45,
        this.group.position.z + (Math.random() - 0.5) * 0.45
      );
      dr.vel.set((Math.random() - 0.5) * 3.4, 1.4 + Math.random() * 2.5, (Math.random() - 0.5) * 3.4);
      dr.life = 0.7 + Math.random() * 0.55;
      dr.mesh.visible = true;
    }
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    constrain?: (p: THREE.Vector3) => void
  ): HarvesterUpdateResult {
    // Always update fluid splatter pool
    for (let i = 0; i < this.drops.length; i++) {
      const dr = this.drops[i];
      if (dr.life <= 0) continue;
      dr.life -= dt;
      if (dr.life <= 0) {
        dr.mesh.visible = false;
        continue;
      }
      dr.vel.y -= 9.5 * dt;
      dr.mesh.position.addScaledVector(dr.vel, dt);
    }

    const res: HarvesterUpdateResult = {
      dist: 999,
      stepTick: false,
      caught: false,
      dread: 0,
      staggered: this.stagger > 0,
    };
    if (!this.active) return res;

    _vC.set(playerPos.x - this.group.position.x, 0, playerPos.z - this.group.position.z);
    const dist = _vC.length();
    res.dist = dist;

    if (this.stagger > 0) {
      this.stagger = Math.max(0, this.stagger - dt);
      res.staggered = true;
      // Violent convulsion while leaking fluid
      if (this.torso) {
        this.torso.rotation.x = -0.32 + Math.sin(elapsed * 32) * 0.14;
        this.torso.rotation.z = Math.cos(elapsed * 29) * 0.18;
      }
      if (this.head) this.head.rotation.z = Math.sin(elapsed * 42) * 0.45;
      this.ichorLight.intensity = 6.5 + Math.sin(elapsed * 36) * 2.2;
      res.dread = THREE.MathUtils.clamp(1 - dist / 16, 0, 0.85);
      return res;
    }

    // Relentless asymmetric limping pursuit (accelerates slightly each time you shoot it!)
    const baseSpeed = 2.72 + Math.min(0.85, this.hitsTaken * 0.16);
    const limpWave = 0.68 + 0.52 * Math.max(0, Math.sin(this.gaitPhase));
    const speed = baseSpeed * limpWave;
    this.gaitPhase += dt * 4.8;

    if (dist > 0.2) {
      _vC.divideScalar(dist);
      this.group.position.x += _vC.x * speed * dt;
      this.group.position.z += _vC.z * speed * dt;
      if (constrain) constrain(this.group.position);
      const yaw = Math.atan2(_vC.x, _vC.z);
      let diff = yaw - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * Math.min(1, dt * 7);
    }

    // Asymmetric dragging animation (right meat-claw sweeps floor, left leg drags)
    const s = Math.sin(this.gaitPhase);
    const c = Math.cos(this.gaitPhase);
    if (this.torso) {
      this.torso.rotation.x = 0.24 + Math.abs(s) * 0.08;
      this.torso.rotation.z = -0.14 + s * 0.12;
    }
    if (this.head) {
      this.head.rotation.x = -0.12 + Math.sin(elapsed * 24) * 0.09;
      this.head.rotation.z = 0.22 + Math.cos(elapsed * 31) * 0.11;
    }
    if (this.armR) {
      this.armR.rotation.x = -0.35 + s * 0.45;
      this.armR.rotation.z = 0.16;
    }
    if (this.armL) {
      this.armL.rotation.x = -0.65 - s * 0.35;
    }
    if (this.legL && this.legR) {
      this.legL.rotation.x = s * 0.55;
      this.legR.rotation.x = -s * 0.32;
    }
    if (this.core) {
      const pulse = 1 + Math.sin(elapsed * 6.5) * 0.09;
      this.core.scale.setScalar(pulse);
    }
    this.ichorLight.intensity = 3.6 + Math.sin(elapsed * 7.5) * 0.9 + (c > 0.7 ? 0.8 : 0);

    this.stepAccum += dt * 4.8;
    if (this.stepAccum >= Math.PI * 2) {
      this.stepAccum -= Math.PI * 2;
      res.stepTick = true;
    }

    res.dread = THREE.MathUtils.clamp(1 - dist / 18, 0, 1);
    if (dist < 1.25) res.caught = true;
    return res;
  }

  public dispose(): void {
    for (const dr of this.drops) this.scene.remove(dr.mesh);
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.shadow.material instanceof THREE.Material && this.shadow.material.dispose();
  }
}

// ---------------------------------------------------------------------------
// 3. HIM APPARITION (Red Test Observation Abyssal Colossus — him_apparition.glb)
// ---------------------------------------------------------------------------
export class HimApparition {
  public readonly group = new THREE.Group();
  private arms: THREE.Object3D[] = [];
  private core: THREE.Object3D | null = null;
  private rimLight: THREE.PointLight;

  constructor(pos: THREE.Vector3, scale = 1.65) {
    this.group.position.copy(pos);
    this.group.scale.setScalar(scale);

    // Subtle crimson-amber backlight that silhouettes the cathedral tendrils during strobe flashes
    this.rimLight = new THREE.PointLight(0xa82018, 0, 60, 1.3);
    this.rimLight.position.set(0, 9.5, -3.5);
    this.group.add(this.rimLight);

    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const m = await loadGLBModel('./models/him_apparition.glb', true);
      m.traverse((o) => {
        if (o.name.startsWith('Him_Arm')) this.arms.push(o);
        else if (o.name.startsWith('Him_Core')) this.core = o;
      });
      this.group.add(m);
    } catch (err) {
      console.warn('[HimApparition] Failed to load him_apparition.glb:', err);
    }
  }

  public update(elapsed: number, strobePower: number): void {
    // Slow, impossible pendulum breathing + out-of-phase swaying of all 6 cathedral tendrils
    if (this.core) {
      this.core.position.y = Math.sin(elapsed * 0.42) * 0.35;
      this.core.rotation.y = Math.sin(elapsed * 0.18) * 0.12;
    }
    for (let i = 0; i < this.arms.length; i++) {
      const a = this.arms[i];
      const phase = elapsed * (0.35 + i * 0.07) + i * 1.15;
      a.rotation.z = Math.sin(phase) * 0.16;
      a.rotation.x = Math.cos(phase * 0.7) * 0.12;
    }
    this.rimLight.intensity = 18 * strobePower;
  }
}
