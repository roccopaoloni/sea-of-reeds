import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { createContactShadow } from '../engine/ps1Materials';
import { BoxCollider, hasLineOfSight, moveWithHorizontalCollisions } from './collision';
import { Figure } from './figure';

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

export interface AuditorSyncState {
  active: boolean;
  pos: [number, number, number];
  yaw: number;
  alert: number;
  staggerT: number;
  wpIdx: number;
}

/**
 * Tall (2.45m) corporate-liturgical apparition patrolling Floor -54 vault wing.
 * Respects colliders & real line-of-sight (no walking or seeing through solid walls!).
 */
export class TheAuditor {
  public readonly group = new THREE.Group();
  private faceWrap = new THREE.Group();
  private torso: THREE.Object3D | null = null;
  private head: THREE.Object3D | null = null;
  private armL: THREE.Object3D | null = null;
  private armR: THREE.Object3D | null = null;
  private torsoBaseY = 0;
  private fallback: THREE.Mesh;
  private lamp: THREE.PointLight;
  private shadow: THREE.Mesh;

  private waypoints: THREE.Vector3[];
  private wpIdx = 0;
  public alert = 0; // 0..1
  private scrapeTimer = 0;
  private rushTime = 0;
  private lastKnownPos = new THREE.Vector3();
  private hasLastKnown = false;
  public active = false;
  /** While > 0 the Auditor reels from a revolver hit: cannot walk or grab. */
  public staggerT = 0;

  constructor(waypoints: THREE.Vector3[]) {
    this.waypoints = waypoints;
    this.group.visible = false;
    if (waypoints.length > 0) this.group.position.copy(waypoints[0]);

    // Blender +Y exports to Three.js -Z; rotate wrapper PI around Y so local front faces +Z (atan2(dx, dz)).
    this.faceWrap.rotation.y = Math.PI;
    this.group.add(this.faceWrap);

    // Immediate dark silhouette fallback until the_auditor.glb loads
    this.fallback = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.34, 2.35, 7),
      new THREE.MeshStandardMaterial({ color: 0x171512, roughness: 0.92 })
    );
    this.fallback.position.y = 1.18;
    this.group.add(this.fallback);

    this.lamp = new THREE.PointLight(0xd9c268, 0, 7.5, 1.8);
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
        if (n.startsWith('Auditor_Torso')) {
          this.torso = o;
          this.torsoBaseY = o.position.y;
        } else if (n.startsWith('Auditor_Head')) this.head = o;
        else if (n.startsWith('Auditor_ArmL')) this.armL = o;
        else if (n.startsWith('Auditor_ArmR')) this.armR = o;
      });
      this.fallback.visible = false;
      this.faceWrap.add(m);
    } catch (err) {
      console.warn('[TheAuditor] Failed to load the_auditor.glb:', err);
    }
  }

  public getSyncState(): AuditorSyncState {
    return {
      active: this.active,
      pos: [this.group.position.x, this.group.position.y, this.group.position.z],
      yaw: this.group.rotation.y,
      alert: this.alert,
      staggerT: this.staggerT,
      wpIdx: this.wpIdx,
    };
  }

  public applySyncState(s: AuditorSyncState): void {
    this.active = s.active;
    this.group.visible = s.active;
    this.group.position.set(s.pos[0], s.pos[1], s.pos[2]);
    this.group.rotation.y = s.yaw;
    this.alert = s.alert;
    this.staggerT = s.staggerT;
    this.wpIdx = s.wpIdx;
    if (!s.active) this.lamp.intensity = 0;
  }

  public setActive(on: boolean, nearPos?: THREE.Vector3): void {
    this.active = on;
    this.group.visible = on;
    this.hasLastKnown = false;
    this.staggerT = 0;
    this.group.rotation.z = 0;
    if (on && nearPos && this.waypoints.length > 0) {
      let best = 0;
      let bestScore = Infinity;
      for (let i = 0; i < this.waypoints.length; i++) {
        const d = this.waypoints[i].distanceTo(nearPos);
        const score = Math.abs(d - 13.5);
        if (d > 8.0 && score < bestScore) {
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

  /** Put the Auditor on a specific waypoint index (vault armory lock-in). */
  public place(pos: THREE.Vector3, wpIdx = 0): void {
    this.group.position.copy(pos);
    const n = this.waypoints.length;
    if (n > 0) this.wpIdx = ((wpIdx % n) + n) % n;
    this.alert = 0;
    this.hasLastKnown = false;
    this.rushTime = 0;
    this.staggerT = 0;
    this.group.rotation.z = 0;
  }

  /** Knocked reeling by a Strange Revolver round. */
  public stagger(dur = 3.2): void {
    this.staggerT = Math.max(this.staggerT, dur);
    this.alert = 0;
    this.hasLastKnown = false;
    this.rushTime = 0;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerMoving: boolean,
    playerCrouching: boolean,
    lanternOn: boolean,
    colliders: BoxCollider[] = [],
    extraTargets: Array<{ pos: THREE.Vector3; moving: boolean; crouching: boolean; lanternOn: boolean }> = []
  ): AuditorUpdateResult {
    const res: AuditorUpdateResult = { dist: 999, alerted: false, scrapeTick: false, caught: false, dread: 0 };
    if (!this.active) return res;

    _vA.set(playerPos.x - this.group.position.x, 0, playerPos.z - this.group.position.z);
    const dist = _vA.length();
    res.dist = dist;

    // Evaluate acoustic & visual detection across ALL living squad members in the vault (local + remote)
    const evalTarget = (tPos: THREE.Vector3, moving: boolean, crouching: boolean, lamp: boolean) => {
      const td = Math.hypot(tPos.x - this.group.position.x, tPos.z - this.group.position.z);
      const sY = tPos.y + (crouching ? 0.95 : 1.55);
      const los =
        colliders.length === 0 ||
        hasLineOfSight(this.group.position.x, this.group.position.z, tPos.x, tPos.z, sY, colliders, 0.05);
      let rate = -0.34;
      if (moving) {
        rate = crouching ? (td < 5.5 ? 0.32 : -0.14) : td < 17 ? 1.05 : 0.45;
      } else if (lamp && ((los && td < 15) || td < 4.8)) {
        rate = los ? 0.72 : 0.32;
      } else if (los && !crouching && td < 10) {
        rate = 0.55;
      }
      return { pos: tPos, dist: td, los, moving, rate };
    };

    const localEval = evalTarget(playerPos, playerMoving, playerCrouching, lanternOn);
    const hasLOS = localEval.los;
    let bestEval = localEval;
    for (let i = 0; i < extraTargets.length; i++) {
      const et = extraTargets[i];
      const ev = evalTarget(et.pos, et.moving, et.crouching, et.lanternOn);
      if (ev.rate > bestEval.rate || (ev.rate === bestEval.rate && ev.dist < bestEval.dist)) {
        bestEval = ev;
      }
    }

    this.alert = THREE.MathUtils.clamp(this.alert + bestEval.rate * dt, 0, 1);
    res.alerted = this.alert > 0.55;
    if (res.alerted && (bestEval.moving || bestEval.los)) {
      this.lastKnownPos.copy(bestEval.pos);
      this.hasLastKnown = true;
    }

    let target: THREE.Vector3;
    let speed: number;
    if (res.alerted && this.hasLastKnown) {
      target = this.lastKnownPos;
      this.rushTime += dt;
      // Cap alerted rush speed to 3.2..3.65 m/s (slower than 4.6 m/s sprint for tense pillar-kiting!)
      speed = 3.2 + Math.min(0.45, this.rushTime * 0.25);
      if (Math.hypot(target.x - this.group.position.x, target.z - this.group.position.z) < 0.7) {
        this.hasLastKnown = false;
      }
    } else {
      this.rushTime = 0;
      target = this.waypoints[this.wpIdx];
      speed = 2.35;
      if (Math.hypot(target.x - this.group.position.x, target.z - this.group.position.z) < 0.95) {
        this.wpIdx = (this.wpIdx + 1) % this.waypoints.length;
        target = this.waypoints[this.wpIdx];
      }
    }

    const reeling = this.staggerT > 0;
    if (reeling) {
      this.staggerT = Math.max(0, this.staggerT - dt);
      this.alert = 0;
      this.hasLastKnown = false;
      this.rushTime = 0;
      this.group.rotation.z = Math.sin(elapsed * 36) * 0.10 * Math.min(1, this.staggerT * 1.8);
    } else if (this.group.rotation.z !== 0) {
      this.group.rotation.z = 0;
    }

    _vB.set(target.x - this.group.position.x, 0, target.z - this.group.position.z);
    const stepD = _vB.length();
    if (!reeling && stepD > 0.05) {
      _vB.divideScalar(stepD);
      const moveAmt = Math.min(stepD, speed * dt);
      if (colliders.length > 0) {
        moveWithHorizontalCollisions(this.group.position, _vB.x * moveAmt, _vB.z * moveAmt, 0.36, 2.2, colliders);
      } else {
        this.group.position.x += _vB.x * moveAmt;
        this.group.position.z += _vB.z * moveAmt;
      }
      const desiredYaw = Math.atan2(_vB.x, _vB.z);
      let diff = desiredYaw - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * (1 - Math.exp(-(res.alerted ? 9 : 4.5) * dt));
    }

    // Stepped 10fps uncanny animation preserving Blender bind-pose Y!
    // Inside faceWrap (rotY = PI), local -Z is forward:
    //   torso.rotation.x < 0 hunches FORWARD; > 0 reels BACKWARD
    //   arm.rotation.x   > 0 reaches FORWARD; < 0 drags BACKWARD
    const qTime = Math.floor(elapsed * 10) / 10;
    const stride = res.alerted ? 1.8 : 1.0;
    if (this.torso) {
      // Asymmetrical gliding/limping lean (no comical pogo bounce!)
      this.torso.position.y = this.torsoBaseY - (res.alerted ? 0.045 : 0.015) + Math.sin(qTime * 2.2 * stride) * 0.018;
      this.torso.rotation.z = (res.alerted ? 0.14 : 0.08) + Math.sin(qTime * 2.2 * stride) * (res.alerted ? 0.065 : 0.03);
      this.torso.rotation.x = reeling
        ? 0.24 + Math.sin(elapsed * 26) * 0.08
        : res.alerted
          ? -0.20 - Math.sin(qTime * 2.2 * stride) * 0.045
          : -0.07;
    }
    if (this.head) {
      const snapGate = Math.sin(elapsed * 3.7) * Math.sin(elapsed * 1.9);
      const headSnap = snapGate > 0.72 ? (Math.sin(elapsed * 31) > 0 ? 0.42 : -0.34) : 0;
      const micro = res.alerted ? Math.sin(elapsed * 24) * 0.08 : Math.sin(qTime * 1.3) * 0.05;
      this.head.rotation.z = (res.alerted ? 0.28 : 0.14) + headSnap + micro;
      this.head.rotation.x = reeling ? 0.24 : res.alerted ? -0.18 : -0.04;
      this.head.rotation.y = Math.sin(qTime * 1.8) * 0.22 + headSnap * 0.4;
    }
    if (this.armL && this.armR) {
      // Single-arm forward reach + limp dragging opposite arm (not dual zombie arms!)
      const sway = Math.sin(qTime * 2.6 * stride) * (res.alerted ? 0.18 : 0.08);
      this.armL.rotation.x = (res.alerted ? 0.96 : 0.26) + sway;
      this.armL.rotation.z = res.alerted ? -0.12 : -0.06;
      this.armR.rotation.x = -0.08 - sway * 0.45;
      this.armR.rotation.z = 0.15;
    }

    this.lamp.intensity = reeling
      ? 2.2 * (Math.sin(elapsed * 44) > 0 ? 1 : 0.25)
      : (res.alerted ? 1.85 : 1.35) + Math.sin(elapsed * 19) * (res.alerted ? 0.22 : 0.12);

    this.scrapeTimer -= dt;
    if (!reeling && this.scrapeTimer <= 0 && dist < 17) {
      this.scrapeTimer = res.alerted ? 1.15 : 2.8 + Math.random() * 1.6;
      res.scrapeTick = true;
    }

    res.dread = THREE.MathUtils.clamp((1 - dist / 16) * (res.alerted ? 1.0 : 0.62), 0, 1);
    // Physical contact ALWAYS catches you (no crouch-invincibility cheese!) — unless it is reeling from a shot.
    if (!reeling && hasLOS && dist < (res.alerted ? 1.42 : 0.85)) {
      res.caught = true;
    }
    return res;
  }

  public dispose(): void {
    this.fallback.geometry.dispose();
    (this.fallback.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------------------
// 1b. THE DOUBLE / MIMIC (Yellow Floor +115 silence stalker — player.glb)
// ---------------------------------------------------------------------------
export interface MimicUpdateResult {
  dist: number;
  caught: boolean;
  frozen: boolean;
  stepTick: boolean;
  dread: number;
}

/**
 * The tape dies and something wearing your harness is standing behind you.
 * - It only moves while the hymn is silent AND you are not looking at it (it freezes in your view cone).
 * - It is set down behind you and never comes from the front: it walks BACKWARDS toward you, face-on.
 * - Wrong feature, obvious up close: its head sits on backwards, 180° round on the neck.
 * - Getting caught is a static blackout (world resets you), never an "eaten and respawn" loop.
 */
export class TheMimic {
  public readonly group = new THREE.Group();
  private figure: Figure;
  public active = false;

  private headCock = 0;
  private steerSign = 1;
  private steerTimer = 0;
  private stepAccum = 0;

  constructor() {
    // Same model as the player; the carried disc is the only thing it doesn't have.
    this.figure = new Figure('./models/player.glb', { hide: ['HeldDisc'], glow: 0.5 });
    // Slight, obvious wrongness: the head is on backwards and the neck is crooked.
    this.figure.headTurn.set(0.1, Math.PI - 0.22, 0.07);
    this.figure.frozen = false;
    this.group.add(this.figure.group);
    this.group.visible = false;
  }

  public setActive(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    if (!on) {
      this.headCock = 0;
      this.steerTimer = 0;
      this.stepAccum = 0;
    }
  }

  private overlapsWalls(x: number, y: number, z: number, pad: number, walls?: BoxCollider[]): boolean {
    if (!walls || walls.length === 0) return false;
    const headY = y + 1.8;
    for (let i = 0; i < walls.length; i++) {
      const c = walls[i];
      if (headY <= c.minY || y >= c.maxY) continue;
      if (x >= c.minX - pad && x <= c.maxX + pad && z >= c.minZ - pad && z <= c.maxZ + pad) return true;
    }
    return false;
  }

  /** Put the double on the ground behind the player, outside the view cone and clear of cubicle walls. */
  public placeBehind(
    playerPos: THREE.Vector3,
    camPos: THREE.Vector3,
    camDir: THREE.Vector3,
    valid: (x: number, z: number) => boolean,
    walls?: BoxCollider[]
  ): boolean {
    // Ground direction from player toward camera = "behind".
    let bx = camPos.x - playerPos.x;
    let bz = camPos.z - playerPos.z;
    const bl = Math.hypot(bx, bz);
    if (bl < 0.05) {
      bx = -camDir.x;
      bz = -camDir.z;
    } else {
      bx /= bl;
      bz /= bl;
    }
    const baseAng = Math.atan2(bx, bz);
    let best: { x: number; z: number; score: number } | null = null;
    for (let ring = 0; ring < 3 && !best; ring++) {
      const radius = ring === 0 ? 9.2 : ring === 1 ? 11.8 : 7.4;
      for (let k = 0; k < 20; k++) {
        const step = Math.ceil(k / 2) * 0.21;
        const off = (k % 2 === 0 ? 1 : -1) * step;
        const a = baseAng + off;
        const x = playerPos.x + Math.sin(a) * radius;
        const z = playerPos.z + Math.cos(a) * radius;
        if (!valid(x, z)) continue;
        if (this.overlapsWalls(x, playerPos.y, z, 0.42, walls)) continue;
        const dx = x - camPos.x;
        const dz = z - camPos.z;
        const d = Math.hypot(dx, dz) || 1;
        const view = (dx / d) * camDir.x + (dz / d) * camDir.z;
        if (view > 0.1) continue; // never sets down in front of you
        const score = d - Math.abs(off) * 2.2;
        if (!best || score > best.score) best = { x, z, score };
      }
    }
    if (!best) return false;
    this.group.position.set(best.x, playerPos.y, best.z);
    const yaw = Math.atan2(playerPos.x - best.x, playerPos.z - best.z);
    this.group.rotation.y = yaw;
    this.headCock = 0;
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camPos: THREE.Vector3,
    camDir: THREE.Vector3,
    silenceActive: boolean,
    valid: (x: number, z: number) => boolean,
    walls?: BoxCollider[]
  ): MimicUpdateResult {
    const res: MimicUpdateResult = { dist: 999, caught: false, frozen: true, stepTick: false, dread: 0 };
    if (!this.active) return res;
    const g = this.group.position;
    const dx = playerPos.x - g.x;
    const dz = playerPos.z - g.z;
    const dist = Math.hypot(dx, dz);
    res.dist = dist;

    // Require BOTH view-cone AND true line-of-sight before marking as watched!
    const tx = g.x - camPos.x;
    const tz = g.z - camPos.z;
    const tl = Math.hypot(tx, tz) || 1;
    const viewDot = (tx / tl) * camDir.x + (tz / tl) * camDir.z;
    const hasLOS =
      !walls ||
      walls.length === 0 ||
      hasLineOfSight(camPos.x, camPos.z, g.x, g.z, playerPos.y + 1.32, walls, 0.04);
    const watched = viewDot > 0.56 && hasLOS;
    const canMove = silenceActive && !watched;
    res.frozen = !canMove;

    // Always face the player (it sees you; you see the back of its head).
    const yaw = Math.atan2(dx, dz);
    let dy = yaw - this.group.rotation.y;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.group.rotation.y += dy * Math.min(1, dt * (canMove ? 6.5 : 2.5));

    let moved = false;
    if (canMove && dist > 1.02) {
      // Rapid stalking advance along aisles ONLY when genuinely out of sight!
      const speed = dist > 14 ? 4.1 : dist < 4.5 ? 2.65 : 3.45;
      const step = Math.min(dist - 0.95, speed * dt);
      const ux = dx / dist;
      const uz = dz / dist;
      const prevX = g.x;
      const prevZ = g.z;
      if (walls && walls.length > 0) {
        moveWithHorizontalCollisions(g, ux * step, uz * step, 0.36, 1.85, walls);
        const movedD = Math.hypot(g.x - prevX, g.z - prevZ);
        if (movedD < step * 0.35) {
          // Blocked by a cubicle partition: steer smoothly along the aisle tangent!
          if (this.steerTimer <= 0) {
            const leftX = g.x - uz * 0.85;
            const leftZ = g.z + ux * 0.85;
            const rightX = g.x + uz * 0.85;
            const rightZ = g.z - ux * 0.85;
            const leftBlocked = this.overlapsWalls(leftX, g.y, leftZ, 0.36, walls);
            const rightBlocked = this.overlapsWalls(rightX, g.y, rightZ, 0.36, walls);
            if (leftBlocked && !rightBlocked) this.steerSign = -1;
            else if (rightBlocked && !leftBlocked) this.steerSign = 1;
            else this.steerSign = -this.steerSign;
            this.steerTimer = 1.0;
          }
          const txDir = -uz * this.steerSign;
          const tzDir = ux * this.steerSign;
          moveWithHorizontalCollisions(g, txDir * step * 0.95, tzDir * step * 0.95, 0.36, 1.85, walls);
        }
        this.steerTimer = Math.max(0, this.steerTimer - dt);
        if (!valid(g.x, g.z)) {
          g.x = prevX;
          g.z = prevZ;
        } else {
          moved = Math.hypot(g.x - prevX, g.z - prevZ) > 0.004;
        }
      } else {
        const nx = g.x + ux * step;
        const nz = g.z + uz * step;
        if (valid(nx, nz)) {
          g.x = nx;
          g.z = nz;
          moved = true;
        } else if (valid(nx, g.z)) {
          g.x = nx;
          moved = true;
        } else if (valid(g.x, nz)) {
          g.z = nz;
          moved = true;
        }
      }
    }

    // Creepy stepped/twitching stillness when watched (NO comical -1.15 moonwalk!).
    if (watched || !moved) {
      this.figure.frozen = true;
      this.figure.play('Idle', 0.05);
      this.headCock = THREE.MathUtils.lerp(this.headCock, watched ? 0.38 : 0.08, Math.min(1, dt * 1.4));
      const snap = Math.sin(elapsed * 6.3) * Math.sin(elapsed * 2.9) > 0.82 ? (Math.sin(elapsed * 37) > 0 ? 0.14 : -0.14) : 0;
      this.figure.headTurn.set(0.1 + snap * 0.35, Math.PI - 0.20 + snap * 0.4, 0.07 + this.headCock + snap);
    } else {
      this.figure.frozen = false;
      this.figure.play('Walk', 1.35);
      this.headCock = THREE.MathUtils.lerp(this.headCock, 0, Math.min(1, dt * 6));
      this.figure.headTurn.set(0.08, Math.PI - 0.18, 0.06);
      this.stepAccum += dt;
      if (this.stepAccum >= 0.46) {
        this.stepAccum = 0;
        res.stepTick = true;
      }
    }
    this.figure.update(dt);

    res.caught = canMove && hasLOS && dist < 1.12;
    res.dread = THREE.MathUtils.clamp(1 - dist / 18, 0, 1) * (watched ? 0.92 : 1);
    return res;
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

export interface HarvesterSyncState {
  active: boolean;
  pos: [number, number, number];
  yaw: number;
  hitsTaken: number;
  stagger: number;
}

/**
 * Relentless unkillable pursuer for Red Test Act 3 (Tank Hall & Processing Conduit).
 * Respects specimen-tank colliders & line-of-sight, bleeds dark murky olive-brown Tears fluid on hit,
 * and can be blasted back with pressurized Purification Steam Valves!
 */
export class RedHarvester {
  public readonly group = new THREE.Group();
  private faceWrap = new THREE.Group();
  private torso: THREE.Object3D | null = null;
  private head: THREE.Object3D | null = null;
  private armR: THREE.Object3D | null = null;
  private armL: THREE.Object3D | null = null;
  private legL: THREE.Object3D | null = null;
  private legR: THREE.Object3D | null = null;
  private core: THREE.Object3D | null = null;
  private fallback: THREE.Mesh;
  private ichorLight: THREE.PointLight;
  private shadow: THREE.Mesh;

  private drops: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
  private dropGeo = new THREE.SphereGeometry(0.055, 5, 4);
  private dropMat = new THREE.MeshBasicMaterial({ color: 0x343a18 });

  public active = false;
  public hitsTaken = 0;
  private stagger = 0;
  private stepAccum = 0;
  private gaitPhase = 0;
  private steerSign = 1;
  private steerTimer = 0;

  constructor(private scene: THREE.Scene, startPos: THREE.Vector3) {
    this.group.position.copy(startPos);
    this.group.visible = false;

    // Blender +Y exports to Three.js -Z; rotate wrapper PI around Y so local front faces +Z!
    this.faceWrap.rotation.y = Math.PI;
    this.group.add(this.faceWrap);

    this.fallback = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.34, 2.0, 7),
      new THREE.MeshStandardMaterial({ color: 0x262119, emissive: 0x232610, emissiveIntensity: 0.35, roughness: 0.88 })
    );
    this.fallback.position.y = 1.0;
    this.group.add(this.fallback);

    this.ichorLight = new THREE.PointLight(0x6b7028, 0, 7.5, 1.8);
    this.ichorLight.position.set(0, 1.35, 0.35);
    this.group.add(this.ichorLight);

    this.shadow = createContactShadow(0.88, 0.8);
    this.group.add(this.shadow);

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
      this.fallback.visible = false;
      this.faceWrap.add(m);
    } catch (err) {
      console.warn('[RedHarvester] Failed to load red_harvester.glb:', err);
    }
  }

  public getSyncState(): HarvesterSyncState {
    return {
      active: this.active,
      pos: [this.group.position.x, this.group.position.y, this.group.position.z],
      yaw: this.group.rotation.y,
      hitsTaken: this.hitsTaken,
      stagger: this.stagger,
    };
  }

  public applySyncState(s: HarvesterSyncState): void {
    this.active = s.active;
    this.group.visible = s.active;
    this.group.position.set(s.pos[0], s.pos[1], s.pos[2]);
    this.group.rotation.y = s.yaw;
    this.hitsTaken = s.hitsTaken;
    this.stagger = s.stagger;
    this.ichorLight.intensity = s.active ? 1.4 : 0;
  }

  public spawn(pos: THREE.Vector3): void {
    this.group.position.copy(pos);
    this.group.visible = true;
    this.active = true;
    this.stagger = 0;
    this.hitsTaken = 0;
    this.steerTimer = 0;
    this.ichorLight.intensity = 1.4;
  }

  public deactivate(): void {
    this.active = false;
    this.group.visible = false;
    this.ichorLight.intensity = 0;
  }

  private emitSpray(): void {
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
  }

  /** Stagger the Harvester with a Purification Steam Valve blast! */
  public steamStagger(duration = 4.5): void {
    if (!this.active) return;
    this.stagger = Math.max(this.stagger, duration);
    this.emitSpray();
  }

  /** Test if camera shot hits the Harvester (with LOS & collider-safe knockback!). */
  public tryShoot(
    camPos: THREE.Vector3,
    camDir: THREE.Vector3,
    colliders: BoxCollider[] = [],
    constrain?: (p: THREE.Vector3) => void
  ): boolean {
    if (!this.active) return false;
    _vA.set(this.group.position.x, this.group.position.y + 1.25, this.group.position.z).sub(camPos);
    const d = _vA.length();
    if (d > 28 || d < 0.3) return false;
    const dot = _vA.divideScalar(d).dot(camDir);
    if (dot < 0.935) return false;
    if (
      colliders.length > 0 &&
      !hasLineOfSight(camPos.x, camPos.z, this.group.position.x, this.group.position.z, this.group.position.y + 1.2, colliders)
    ) {
      return false;
    }

    this.hitsTaken++;
    this.stagger = Math.max(2.0, 3.5 - this.hitsTaken * 0.22);
    if (colliders.length > 0) {
      moveWithHorizontalCollisions(this.group.position, camDir.x * 1.1, camDir.z * 1.1, 0.42, 2.0, colliders);
    } else {
      this.group.position.x += camDir.x * 1.1;
      this.group.position.z += camDir.z * 1.1;
    }
    if (constrain) constrain(this.group.position);
    this.emitSpray();
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    constrain?: (p: THREE.Vector3) => void,
    colliders: BoxCollider[] = [],
    extraTargets: Array<{ pos: THREE.Vector3 }> = []
  ): HarvesterUpdateResult {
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

    // Local distance drives local dread/proximity/catch; pursuit chases nearest living squad member in Vat Hall
    const localDist = Math.hypot(playerPos.x - this.group.position.x, playerPos.z - this.group.position.z);
    res.dist = localDist;

    let chasePos = playerPos;
    let chaseDist = localDist;
    for (let i = 0; i < extraTargets.length; i++) {
      const ep = extraTargets[i].pos;
      const d = Math.hypot(ep.x - this.group.position.x, ep.z - this.group.position.z);
      if (d < chaseDist) {
        chaseDist = d;
        chasePos = ep;
      }
    }
    _vC.set(chasePos.x - this.group.position.x, 0, chasePos.z - this.group.position.z);
    const dist = chaseDist;

    if (this.stagger > 0) {
      this.stagger = Math.max(0, this.stagger - dt);
      res.staggered = true;
      if (this.torso) {
        // Inside faceWrap (rotY = PI), +X reels torso BACKWARD
        this.torso.rotation.x = 0.28 + Math.sin(elapsed * 28) * 0.12;
        this.torso.rotation.z = Math.cos(elapsed * 25) * 0.16;
      }
      if (this.head) this.head.rotation.z = Math.sin(elapsed * 32) * 0.38;
      this.ichorLight.intensity = 1.65 + Math.sin(elapsed * 30) * 0.25;
      res.dread = THREE.MathUtils.clamp(1 - dist / 16, 0, 0.85);
      return res;
    }

    const baseSpeed = 2.65 + Math.min(0.65, this.hitsTaken * 0.12);
    const limpWave = 0.72 + 0.44 * Math.max(0, Math.sin(this.gaitPhase));
    const speed = Math.min(3.75, baseSpeed * limpWave);
    this.gaitPhase += dt * 4.8;
    this.steerTimer = Math.max(0, this.steerTimer - dt);

    if (dist > 0.2) {
      _vC.divideScalar(dist);
      const stepDist = speed * dt;
      const prevX = this.group.position.x;
      const prevZ = this.group.position.z;
      let moveDirX = _vC.x;
      let moveDirZ = _vC.z;
      if (colliders.length > 0) {
        moveWithHorizontalCollisions(this.group.position, _vC.x * stepDist, _vC.z * stepDist, 0.42, 2.0, colliders);
        const actualMoved = Math.hypot(this.group.position.x - prevX, this.group.position.z - prevZ);
        if (actualMoved < stepDist * 0.38) {
          // Blocked by a specimen tank or valve console -> steer smoothly left/right around obstacle!
          if (this.steerTimer <= 0) {
            const leftProbeX = prevX - _vC.z * 1.1;
            const leftProbeZ = prevZ + _vC.x * 1.1;
            const rightProbeX = prevX + _vC.z * 1.1;
            const rightProbeZ = prevZ - _vC.x * 1.1;
            const leftClear = hasLineOfSight(prevX, prevZ, leftProbeX, leftProbeZ, this.group.position.y + 1.0, colliders, 0.32);
            const rightClear = hasLineOfSight(prevX, prevZ, rightProbeX, rightProbeZ, this.group.position.y + 1.0, colliders, 0.32);
            if (leftClear && !rightClear) this.steerSign = 1;
            else if (rightClear && !leftClear) this.steerSign = -1;
            else this.steerSign = prevX > 0 ? -1 : 1; // bias toward central walkway
            this.steerTimer = 0.85;
          }
          const tx = -_vC.z * this.steerSign;
          const tz = _vC.x * this.steerSign;
          const blendX = tx * 0.88 + _vC.x * 0.25;
          const blendZ = tz * 0.88 + _vC.z * 0.25;
          const bl = Math.hypot(blendX, blendZ) || 1;
          moveDirX = blendX / bl;
          moveDirZ = blendZ / bl;
          moveWithHorizontalCollisions(this.group.position, moveDirX * stepDist * 0.95, moveDirZ * stepDist * 0.95, 0.42, 2.0, colliders);
        }
      } else {
        this.group.position.x += _vC.x * stepDist;
        this.group.position.z += _vC.z * stepDist;
      }
      if (constrain) constrain(this.group.position);
      const yaw = Math.atan2(moveDirX, moveDirZ);
      let diff = yaw - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * (1 - Math.exp(-7 * dt));
    }

    // Inside faceWrap (rotY = PI), local -Z is forward:
    //   torso.rotation.x < 0 hunches FORWARD; arm.rotation.x > 0 reaches FORWARD
    const s = Math.sin(this.gaitPhase);
    const c = Math.cos(this.gaitPhase);
    if (this.torso) {
      this.torso.rotation.x = -0.22 - Math.abs(s) * 0.06;
      this.torso.rotation.z = -0.12 + s * 0.10;
    }
    if (this.head) {
      this.head.rotation.x = -0.10 + Math.sin(elapsed * 18) * 0.07;
      this.head.rotation.z = 0.20 + Math.cos(elapsed * 22) * 0.09;
    }
    if (this.armR) {
      this.armR.rotation.x = 0.42 + s * 0.42;
      this.armR.rotation.z = 0.14;
    }
    if (this.armL) {
      this.armL.rotation.x = 0.68 - s * 0.34;
    }
    if (this.legL && this.legR) {
      this.legL.rotation.x = s * 0.52;
      this.legR.rotation.x = -s * 0.32;
    }
    if (this.core) {
      const pulse = 1 + Math.sin(elapsed * 6.5) * 0.08;
      this.core.scale.setScalar(pulse);
    }
    this.ichorLight.intensity = 1.32 + Math.sin(elapsed * 7.5) * 0.18 + (c > 0.7 ? 0.16 : 0);

    this.stepAccum += dt * 4.8;
    if (this.stepAccum >= Math.PI * 2) {
      this.stepAccum -= Math.PI * 2;
      res.stepTick = true;
    }

    const hasLOS =
      colliders.length === 0 ||
      hasLineOfSight(this.group.position.x, this.group.position.z, playerPos.x, playerPos.z, playerPos.y + 1.15, colliders, 0.04);
    res.dread = THREE.MathUtils.clamp(1 - localDist / 18, 0, 1);
    if (hasLOS && localDist < 1.22) res.caught = true;
    return res;
  }

  public dispose(): void {
    for (const dr of this.drops) this.scene.remove(dr.mesh);
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.fallback.geometry.dispose();
    (this.fallback.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------------------
// 3. HIM APPARITION (Red Test Observation Abyssal Colossus — him_apparition.glb)
// ---------------------------------------------------------------------------
export class HimApparition {
  public readonly group = new THREE.Group();
  private arms: THREE.Object3D[] = [];
  private core: THREE.Object3D | null = null;
  private coreBaseY = 0;
  private rimLight: THREE.PointLight;
  private frontRim: THREE.PointLight;

  constructor(pos: THREE.Vector3, scale = 0.72) {
    this.group.position.copy(pos);
    this.group.scale.setScalar(scale);

    // Dramatic crimson backlight behind upper torso/crowned skull so HIM silhouettes starkly through Act 2 glass!
    this.rimLight = new THREE.PointLight(0xc82214, 0, 48, 1.25);
    this.rimLight.position.set(0.0, 11.0, -3.2);
    this.frontRim = new THREE.PointLight(0x8a1a12, 0, 32, 1.4);
    this.frontRim.position.set(0.0, 8.2, 4.4);
    this.group.add(this.rimLight, this.frontRim);

    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const m = await loadGLBModel('./models/him_apparition.glb', true);
      m.traverse((o) => {
        if (o.name.startsWith('Him_Arm')) this.arms.push(o);
        else if (o.name.startsWith('Him_Core')) {
          this.core = o;
          this.coreBaseY = o.position.y;
        }
      });
      this.group.add(m);
    } catch (err) {
      console.warn('[HimApparition] Failed to load him_apparition.glb:', err);
    }
  }

  public update(elapsed: number, strobePower: number, pressForward = 0): void {
    // Slow, irregular, eerie stepped jerks + sudden dead-still freezes (no smooth rubber-noodle waving!)
    const coreFrozen = Math.sin(elapsed * 0.37) > 0.22 && pressForward < 0.2;
    const qCore = Math.floor(elapsed * 3.5) / 3.5;
    if (this.core) {
      if (!coreFrozen) {
        const j1 = Math.sin(qCore * 1.9) * 0.14 + Math.sin(qCore * 7.3) * 0.05;
        this.core.position.y = this.coreBaseY + j1;
        this.core.rotation.y = Math.sin(qCore * 0.9) * 0.09;
      }
      this.core.rotation.x = pressForward * 0.20;
    }
    for (let i = 0; i < this.arms.length; i++) {
      const a = this.arms[i];
      // Each cathedral limb independently freezes dead-still for ~55% of the cycle, then ratchets in 3-5fps jerks!
      const freezeWave = Math.sin(elapsed * (0.44 + (i % 3) * 0.11) + i * 2.17);
      if (freezeWave > -0.10 && pressForward < 0.35) continue;
      const tick = Math.floor(elapsed * (3.2 + (i % 4) * 0.65) + i * 1.7);
      const h1 = Math.sin(tick * 12.9898 + i * 78.233) * 43758.5453;
      const r1 = (h1 - Math.floor(h1)) * 2 - 1;
      const h2 = Math.sin(tick * 39.346 + i * 11.135) * 24634.6345;
      const r2 = (h2 - Math.floor(h2)) * 2 - 1;
      a.rotation.z = r1 * 0.13 + Math.sin(i * 1.3) * 0.06;
      a.rotation.x = r2 * 0.10 - pressForward * 0.44;
    }
    this.rimLight.intensity = 24 + 22 * strobePower;
    this.frontRim.intensity = 6 + 10 * strobePower;
  }
}
