import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { ReedField } from './reedField';
import { PS1_SNAP_GLSL, ps1ifyStatic } from '../engine/ps1Materials';
import { worldFx } from '../engine/worldFx';
import { batchStatic } from '../engine/batchStatic';
import { DISC_COLORS, DiscColor } from '../content/intake';
import { BlueActionType, BlueWorldSnapshot, GiantSyncEvent } from '../net/protocol';
import { BoxCollider, makeBoxFromCenter } from './collision';
import { Interactable } from './interactable';
import { BluePS1Textures, createBluePS1Textures, createDoorStencilTexture } from './ps1Textures';
import {
  UncleanGiantRig,
  computeUncannyTwitch,
  createHorrorUncleanMistMaterial,
  createNightmareWatcherMaterial,
  instantiateUncleanGiant,
  instantiateWatcherHorror,
  loadUncleanGiantProto,
  loadAllWatcherProtos,
  watcherKindFor,
} from './horrorModels';
import { animateGiantWatcherStalk } from './giantAnimator';

export const BLUE_HOLE_Z = -74.0;
export const BLUE_SHAFT_BOTTOM_Y = -48.0;
export const BLUE_CORRIDOR_START_Z = -90.0;
export const BLUE_CORRIDOR_END_Z = -126.0;

/**
 * Gentle, vast lowland plain heightfield with a barren dip at (0, BLUE_HOLE_Z).
 */
export function blueCanonTerrainHeight(x: number, z: number): number {
  const h =
    0.75 * Math.sin(x * 0.013 + 0.3) * Math.cos(z * 0.011 - 0.2) +
    0.35 * Math.sin(x * 0.031 - z * 0.024 + 1.0) +
    0.12 * Math.cos(x * 0.068 + z * 0.052);

  const dx = x;
  const dz = z - BLUE_HOLE_Z;
  const r = Math.hypot(dx, dz);
  if (r < 16.0) {
    const t = THREE.MathUtils.clamp((r - 2.2) / 13.8, 0, 1);
    let out = h * t * t;
    const lip = Math.exp(-((r - 2.6) ** 2) / 1.4);
    out += lip * 0.32;
    if (r < 2.2) {
      out -= (2.2 - r) * 0.35;
    }
    return out;
  }
  return h;
}

export interface BlueTestCallbacks {
  onDescendHole: () => void;
  onLockedDoor: (doorLabel: string) => void;
  onDoorR2Push: (count: number) => void;
  onR2HandTwitch: () => void;
  onR2BlinkLunge?: () => void;
  onR2HandYankedAndSlam: () => void;
  onDoorL2Plugged: () => void;
  onDoorL3Open: () => void;
  onL3SludgeStep?: () => void;
  onL3SludgeHeave?: () => void;
  onDoorL1Unlock: () => void;
  onDoorL1Resist: (attempt: number) => void;
  onDoorL1SlamBehind: () => void;
  onDoor7ScareSilence: () => void;
  onDoor7ScareKnock: (knockNum: number, pos: THREE.Vector3) => void;
  onDoor7ScareReveal: () => void;
  onDoor7ScareSlam: () => void;
  onCorridorLampBlow: (pos: THREE.Vector3, isLast: boolean) => void;
  onTryReturnTooEarly: () => void;
  onTakeClipping: () => void;
  onApproachBookTriggerScreech: () => void;
  onDoor7Spotted: () => void;
  onDoor7SawAndClosed: () => void;
  onGiantUnseenAdvance: (distToPlayer: number) => void;
  onGiantStareDropout: (distToPlayer: number) => void;
  onGiantLoomClose: () => void;
  onGiantShotHit?: () => void;
  onGiantSnapKill: (targetId?: string, reason?: 'giant_stare' | 'giant_close') => void;
  onWatchersKill?: (targetId: string, watcherPos: THREE.Vector3) => void;
  onReturnThroughRift: () => void;
  /** Optional multiplayer hook: when set, interactions/triggers route through the network layer */
  onNetworkAction?: (action: BlueActionType) => void;
}

export interface SurfacePlayerTarget {
  id: string;
  pos: THREE.Vector3;
  camDir: THREE.Vector3;
}

interface WatcherFigure {
  group: THREE.Group;
  head: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  row: number;
  baseX: number;
  jitterZ: number;
  baseHeadPitch: number;
  baseHeadRoll: number;
  turnSpeed: number;
}

interface AnimatedDoor {
  pivot: THREE.Group;
  currentAngle: number;
  targetAngle: number;
  speed: number;
}

interface FlickerFixture {
  light: THREE.PointLight;
  tubeMat: THREE.MeshBasicMaterial;
  coneMat: THREE.ShaderMaterial;
  baseIntensity: number;
  seed: number;
  unstable: boolean;
  isEndFixture: boolean;
  z: number;
  blown: boolean;
  /** A dead lamp that has been turned back on, 0..1. */
  relit?: number;
}

/**
 * Canon SCP-093 Blue Test World — Analog Horror Edition:
 * - Vast, wall-free blue lowland plains with lone distant abandoned barn & parted-grass tether path
 * - 48m crude dug shaft -> dirt tunnel glowing with cold corridor spill -> 1950s brutalist concrete corridor
 * - Self-closing L-1 door with real collision & forced escape -> Door 07 gaunt peering figure -> R-2 articulated hand yank & slam
 * - Smooth organic 37 achromatic human silhouettes (non-polygonal Lathe + soft rim shader)
 * - Mist-shrouded monumental smooth faceless Unclean that watches you silently from the fog,
 *   tracking you with its head and closing distance ONLY when unseen or during a VHS tape dropout!
 */
export class BlueTestWorld {
  public readonly scene = new THREE.Scene();
  public readonly surfaceColliders: BoxCollider[] = [];
  public readonly bunkerColliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];

  public readonly spawnPos: THREE.Vector3;
  public readonly spawnYaw = 0;

  private tex: BluePS1Textures;
  private surfaceFogColor = new THREE.Color(0x1d3a58);
  private returnFogColor = new THREE.Color(0x112438);
  private bunkerFogColor = new THREE.Color(0x020304);
  private fog: THREE.FogExp2;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private grassMat: THREE.ShaderMaterial | null = null;
  private grassInst: THREE.InstancedMesh | null = null;
  private reeds!: ReedField;
  private reedFlatten = 0;
  private readonly _bgScratch = new THREE.Color();
  private readonly _surfScratch = new THREE.Color();
  public playerSlowFactor = 1.0;
  /** 0..1 psychic/tape gaze-lock paralysis when staring too long at the Giant. */
  public giantGazeLock = 0;
  /** True when the player's crosshair is lined up to shoot the active Giant with the .38. */
  public giantAimed = false;
  /** True while the Giant is recoiling/staggered from a revolver shot. */
  public giantStaggered = false;

  // Fine underground dust motes
  private dustPoints: THREE.Points | null = null;
  private dustBasePositions: Float32Array | null = null;

  // Return-sequence dynamic world objects
  private straightCable: THREE.Mesh | null = null;
  private angledCableGroup = new THREE.Group();
  private angledEastCable: THREE.Mesh | null = null;
  private cableTwangEnergy = 0;
  private watchersGroup = new THREE.Group();
  private watcherMat: THREE.ShaderMaterial | null = null;
  private watcherFigures: WatcherFigure[] = [];
  private entryRiftMesh: THREE.Mesh | null = null;
  private entryRiftGlow: THREE.PointLight | null = null;

  // Unified Colossal Dark Fog-Shrouded Unclean Giant (shared unclean_giant.glb!)
  private giantGroup = new THREE.Group();
  private giantRig: UncleanGiantRig | null = null;
  private giantHeadPivot = new THREE.Group();
  private giantHitMeshes: THREE.Object3D[] = [];
  private giantBulletMarksGroup = new THREE.Group();
  private giantShaderMat: THREE.ShaderMaterial | null = null;
  private giantIchorDrops: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
  public giantShotsHit = 0;
  public giantKilledPlayer = false;
  private giantActive = false;
  private giantPos = new THREE.Vector3(18, 0, -90);
  private giantAuthoritativeYaw = 0;
  private giantCurrentHeadYaw = 0;
  private giantHeadTilt = 0;
  private giantHeadTiltTarget = 0;
  private giantStareTimer = 0;
  private giantContinuousStare = 0;
  private giantUnseenTimer = 0;
  private playerStareTimers = new Map<string, number>();
  private playerContinuousStare = new Map<string, number>();
  private playerUnseenTimers = new Map<string, number>();
  private giantCloseGraceTimer = 0;
  private giantStaggerTimer = 0;
  private giantStaggerDir = 1;
  private giantCloseWarned = false;
  private giantAdvanceStep = 0;
  private giantKillCooldown = 0;
  private killedTargetIds = new Set<string>();

  /** Hauled back out: it may be hunted again. */
  public spareTarget(id: string): void {
    this.killedTargetIds.delete(id);
  }

  private watcherCloseTimer = 0;
  private watcherStaggerTimer = 0;
  private watcherBlinkTimer = 2.8;

  // Bunker animated doors, fixtures & scares
  private doors: Record<string, AnimatedDoor> = {};
  private fixtures: FlickerFixture[] = [];
  private l1Light: THREE.PointLight | null = null;
  private l1ScreechTimer = 0;
  private doorL1ColliderIdx = -1;
  private doorL3ColliderIdx = -1;
  private l1ForceAttempts = 0;
  private l1SlammedBehind = false;
  private l1SlamPlayed = false;
  private l1AutoCloseTimer: number | null = null;

  // Door 7 gaunt peering figure + close-up Door 07 scare (silence -> 3 knocks -> silhouette -> slam + sludge + lamp blowout)
  private door7Figure = new THREE.Group();
  private door7State: 'hidden' | 'peering' | 'spotted' | 'closing' | 'closed' = 'hidden';
  private door7SpotTimer = 0;
  private door7Silhouette = new THREE.Group();
  private door7VoidLight: THREE.PointLight | null = null;
  private door7SludgePool: THREE.Mesh | null = null;
  private door7SludgeSpread = 0;
  private door7ScarePhase: 'idle' | 'silence' | 'knocks' | 'reveal' | 'slammed' | 'done' = 'idle';
  private door7ScareTimer = 0;
  private door7KnocksDone = 0;
  private door7BlowNextIdx = -1;
  private door7BlowTimer = 0;
  public corridorBlackout = false;

  // Room L3 living sludge room horror
  private l3SludgeMat: THREE.ShaderMaterial | null = null;
  private l3Light: THREE.PointLight | null = null;
  private l3FillLight: THREE.PointLight | null = null;
  private l3SludgeDrops: Array<{ mesh: THREE.Mesh; x: number; z: number; startY: number; y: number; vy: number; wait: number; scale: number }> = [];
  private l3SludgeBubbles: Array<{ mesh: THREE.Mesh; phase: number; speed: number; maxR: number }> = [];
  private l3HeaveTriggered = false;
  private l3HeavePulse = 0;
  private l3StepCooldown = 0;

  // Room R2 horrifying sculpted arm + crouched pale Watcher lunge scare
  private r2Light: THREE.PointLight | null = null;
  private r2HandGroup = new THREE.Group();
  private r2ArmMat: THREE.ShaderMaterial | null = null;
  private r2CrouchWatcher = new THREE.Group();
  private r2WatcherHead: THREE.Object3D | null = null;
  private r2Fingers: THREE.Group[] = [];
  private r2HandBasePos = new THREE.Vector3();
  private r2HandState: 'idle' | 'watching' | 'twitching' | 'lunge' | 'yanked' | 'slammed' = 'idle';
  private r2HandTimer = 0;
  private r2BlinkDone = false;
  private r2SlamBackTimer = -1;

  // Crumbling ash particles when clipping is taken
  private crumbleParticles: THREE.Points | null = null;
  private crumbleTimer = 0;

  // Story progression state inside Blue Test
  public checkedDoors: Set<string> = new Set();
  public l3Opened = false;
  public l1Unlocked = false;
  public clippingTaken = false;
  public screechTriggered = false;
  public door7Seen = false;
  public r2BashCount = 0;
  public r2ScareCompleted = false;
  public returnPhaseActive = false;
  public ambushStaged = false;
  public watchersRevealed = false;
  public ambientDread = 0;

  /** When true, this world is driven by a remote host's authoritative state */
  public isNetworkClient = false;
  private remoteGiantTargetPos = new THREE.Vector3(36, 0, -126);
  private remoteGiantTargetYaw = 0;
  private remoteGiantTargetHeadYaw = 0;

  private clippingMeshes: THREE.Object3D[] = [];
  private cb: BlueTestCallbacks;

  constructor(cb: BlueTestCallbacks) {
    this.cb = cb;
    this.tex = createBluePS1Textures();
    this.spawnPos = new THREE.Vector3(0, blueCanonTerrainHeight(0, 0), 0);

    this.fog = new THREE.FogExp2(0x1d3a58, 0.0138);
    this.scene.fog = this.fog;
    this.scene.background = this.surfaceFogColor.clone();

    this.hemi = new THREE.HemisphereLight(0x5d86b4, 0x14202e, 0.8);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0x86aed6, 0.7);
    this.sun.position.set(-40, 32, -25);
    this.scene.add(this.sun);

    this.skyDome = this.buildSkyDome();
    this.scene.add(this.skyDome);

    this.buildVastPlains();
    this.buildDistantBarn();
    this.buildEntryRiftAndCable();
    this.buildShaftAndDirtTunnel();
    this.buildConcreteBunker();
    this.build37Watchers();
    this.buildWatchingColossus();
    this.buildAtmosphericDust();
    this.setupInteractables();
    ps1ifyStatic(this.scene);
    batchStatic(this.scene, this);
  }

  public isCorridorLightsDeadOrSilenced(): boolean {
    return (
      this.corridorBlackout ||
      this.door7ScarePhase === 'silence' ||
      this.door7ScarePhase === 'knocks' ||
      this.door7ScarePhase === 'reveal'
    );
  }

  public getMissingBunkerDoorLabels(): string[] {
    // Gate progression strictly on the 4 meaningful rooms (R-1, R-3, L-2 are optional atmospheric haunts).
    const missing: string[] = [];
    if (!this.l1Unlocked || !this.screechTriggered) missing.push('L-1');
    if (!this.r2ScareCompleted) missing.push('R-2');
    if (!this.l3Opened) missing.push('L-3');
    if (this.door7ScarePhase !== 'done') missing.push('07');
    return missing;
  }

  public areAllBunkerDoorsExplored(): boolean {
    return (
      this.l1Unlocked &&
      this.screechTriggered &&
      this.r2ScareCompleted &&
      this.l3Opened &&
      this.door7ScarePhase === 'done'
    );
  }

  public getCurrentObjectiveHint(underground: boolean): string {
    if (this.returnPhaseActive) {
      if (this.giantActive) {
        return this.giantGazeLock > 0.35 ? 'LOOK AWAY' : 'THE MIRROR';
      }
      return this.watchersRevealed ? 'THE MIRROR' : 'FOLLOW THE CABLE';
    }
    if (!underground) return 'FOLLOW THE CABLE';
    const missing = this.getMissingBunkerDoorLabels();
    // The last one is often a door that refused you before. Say which.
    if (missing.length === 1) return `3/4 DOORS · ${missing[0]}`;
    return missing.length > 0 ? `${4 - missing.length}/4 DOORS` : 'BACK TO THE CABLE';
  }

  public getGiantWorldPosition(): THREE.Vector3 {
    return this.giantGroup.position.clone();
  }

  public getGiantHeadWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.giantRig?.head) {
      this.giantRig.head.getWorldPosition(out);
      out.y += 5.2;
      return out;
    }
    return out.copy(this.giantGroup.position).add(new THREE.Vector3(0, 22.0, 0));
  }

  public isGiantActive(): boolean {
    return this.giantActive;
  }

  public getGiantSyncState(): { active: boolean; pos: [number, number, number]; yaw: number; headYaw: number; shotsHit: number } {
    return {
      active: this.giantActive,
      pos: [this.giantPos.x, this.giantPos.y, this.giantPos.z],
      yaw: this.giantAuthoritativeYaw,
      headYaw: this.giantCurrentHeadYaw,
      shotsHit: this.giantShotsHit,
    };
  }

  public setCrossingTintColor(color: DiscColor): void {
    const hex = DISC_COLORS[color].hex;
    if (this.entryRiftGlow) {
      this.entryRiftGlow.color.setHex(hex);
    }
  }

  public getSnapshot(tapeTimeSec: number): BlueWorldSnapshot {
    return {
      checkedDoors: [...this.checkedDoors],
      l3Opened: this.l3Opened,
      l1Unlocked: this.l1Unlocked,
      clippingTaken: this.clippingTaken,
      screechTriggered: this.screechTriggered,
      l1SlammedBehind: this.l1SlammedBehind,
      door7Seen: this.door7Seen,
      door7ScareStarted: this.door7ScarePhase !== 'idle',
      corridorBlackout: this.corridorBlackout,
      r2BashCount: this.r2BashCount,
      r2ScareTriggered: this.r2HandState !== 'idle',
      r2ScareCompleted: this.r2ScareCompleted,
      returnPhaseActive: this.returnPhaseActive,
      watchersRevealed: this.watchersRevealed,
      giantActive: this.giantActive,
      giantPos: [this.giantPos.x, this.giantPos.y, this.giantPos.z],
      giantYaw: this.giantGroup.rotation.y,
      giantHeadYaw: this.giantCurrentHeadYaw,
      giantShotsHit: this.giantShotsHit,
      tapeTimeSec,
    };
  }

  public applySnapshot(snap: BlueWorldSnapshot): void {
    this.checkedDoors = new Set(snap.checkedDoors);

    const setLabel = (id: string, label: string) => {
      const it = this.interactables.find((i) => i.id === id);
      if (it) it.label = label;
    };
    if (this.checkedDoors.has('R1')) setLabel('door_r1', 'LOCKED');
    if (this.checkedDoors.has('R3')) setLabel('door_r3', 'LOCKED');
    if (this.checkedDoors.has('L2')) setLabel('door_l2', 'NO HANDLE');

    if (snap.l3Opened && !this.l3Opened) {
      this.l3Opened = true;
      this.doors['L3'].currentAngle = 1.65;
      this.doors['L3'].targetAngle = 1.65;
      this.doors['L3'].pivot.rotation.y = 1.65;
      this.bunkerColliders[this.doorL3ColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
    }

    if (snap.l1Unlocked && !this.l1Unlocked) {
      this.l1Unlocked = true;
      const openAngle = snap.l1SlammedBehind ? 0.0 : 1.55;
      this.doors['L1'].currentAngle = openAngle;
      this.doors['L1'].targetAngle = openAngle;
      this.doors['L1'].pivot.rotation.y = openAngle;
    }

    if (snap.clippingTaken && !this.clippingTaken) {
      this.clippingTaken = true;
      for (const m of this.clippingMeshes) m.visible = false;
    }

    if (snap.screechTriggered && !this.screechTriggered) {
      this.screechTriggered = true;
      setLabel('door_r2', 'E · HIT IT');
    }

    if (snap.l1SlammedBehind) {
      this.l1SlammedBehind = true;
      this.l1SlamPlayed = true;
      this.l1ForceAttempts = Math.max(this.l1ForceAttempts, 2);
      this.doors['L1'].currentAngle = 0.0;
      this.doors['L1'].targetAngle = 0.0;
      this.doors['L1'].pivot.rotation.y = 0.0;
    }

    this.door7Seen = snap.door7Seen;
    if (snap.door7ScareStarted || snap.corridorBlackout) {
      this.door7ScarePhase = 'done';
      this.corridorBlackout = true;
      setLabel('door_07', 'SEALED FROM INSIDE');
      this.doors['D7'].currentAngle = 0;
      this.doors['D7'].targetAngle = 0;
      this.doors['D7'].pivot.rotation.y = 0;
      this.door7Figure.visible = false;
      this.door7Silhouette.visible = false;
      if (this.door7VoidLight) this.door7VoidLight.intensity = 0;
      if (this.door7SludgePool) {
        this.door7SludgePool.visible = true;
        this.door7SludgeSpread = 1.38;
        this.door7SludgePool.scale.set(1.38 * 1.15, 1.38, 1.0);
        this.door7SludgePool.position.z = BLUE_CORRIDOR_END_Z + 0.35 + 1.38 * 0.52;
      }
      for (const f of this.fixtures) f.blown = true;
    }

    this.r2BashCount = snap.r2BashCount;
    if (snap.r2ScareCompleted) {
      this.r2ScareCompleted = true;
      this.r2HandState = 'slammed';
      if (this.r2Light) this.r2Light.intensity = 0;
      this.doors['R2'].currentAngle = 0;
      this.doors['R2'].targetAngle = 0;
      this.doors['R2'].pivot.rotation.y = 0;
    }

    if (snap.returnPhaseActive) {
      this.activateReturnSurfaceState();
    }
    this.watchersRevealed = snap.watchersRevealed;
    if (snap.watchersRevealed || snap.giantActive) {
      this.ambushStaged = true;
      this.watchersGroup.visible = true;
    }

    if (snap.giantActive) {
      this.giantActive = true;
      this.giantGroup.visible = true;
      this.setRemoteGiantPose(snap.giantPos, snap.giantYaw, snap.giantHeadYaw, snap.giantShotsHit, true);
    }
  }

  public addGiantBulletMarksUpTo(targetCount: number): void {
    while (this.giantShotsHit < targetCount) {
      this.giantShotsHit++;
      const markMat = new THREE.MeshBasicMaterial({ color: 0x0b0504 });
      const mark = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 10), markMat);
      const angle = (this.giantShotsHit - 1) * 1.38;
      if (this.giantRig?.head) {
        mark.position.set(Math.cos(angle) * 0.9, 3.6 + Math.sin(angle) * 1.1, -2.85);
        this.giantRig.woundMarks.add(mark);
      } else {
        mark.position.set(Math.cos(angle) * 1.15, 3.3 + Math.sin(angle) * 1.35, 3.65);
        this.giantBulletMarksGroup.add(mark);
      }
    }
  }

  private spawnGiantIchorSpray(): void {
    const origin = new THREE.Vector3();
    if (this.giantRig?.head) {
      this.giantRig.head.getWorldPosition(origin);
      origin.y += 3.2;
    } else {
      origin.copy(this.giantGroup.position).add(new THREE.Vector3(0, 26, 0));
    }
    const dropMat = new THREE.MeshBasicMaterial({ color: 0x2a1408 });
    for (let i = 0; i < 14; i++) {
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.38 + Math.random() * 0.28, 6, 6), dropMat);
      drop.position.copy(origin).add(
        new THREE.Vector3((Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 4.5)
      );
      this.scene.add(drop);
      this.giantIchorDrops.push({
        mesh: drop,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 14.0,
          4.0 + Math.random() * 7.5,
          (Math.random() - 0.5) * 14.0
        ),
        life: 1.35 + Math.random() * 0.4,
      });
    }
  }

  public recordGiantShotHit(shooterPos?: THREE.Vector3): void {
    if (!this.giantActive) return;
    this.addGiantBulletMarksUpTo(this.giantShotsHit + 1);
    this.giantStaggerDir = this.giantShotsHit % 2 === 1 ? 1 : -1;
    this.giantHeadTiltTarget = this.giantStaggerDir * 0.48;
    // Shatters gaze paralysis immediately & buys a clean ~5.2s window to sprint away!
    this.giantStareTimer = 0;
    this.giantContinuousStare = 0;
    this.playerStareTimers.clear();
    this.playerContinuousStare.clear();
    this.playerUnseenTimers.clear();
    this.giantCloseGraceTimer = 0;
    this.giantGazeLock = 0;
    this.playerSlowFactor = 1.0;
    this.giantUnseenTimer = -1.6;
    this.giantStaggerTimer = 3.6;
    this.watcherStaggerTimer = 2.4;
    this.watcherCloseTimer = 0;

    // Knock the Giant slightly back north if it was looming dangerously close
    if (shooterPos) {
      const dx = this.giantPos.x - shooterPos.x;
      const dz = this.giantPos.z - shooterPos.z;
      const d = Math.hypot(dx, dz);
      if (d < 26.0 && d > 0.1) {
        const push = 5.5;
        this.giantPos.x += (dx / d) * push;
        this.giantPos.z = Math.min(this.giantPos.z - 4.0, this.giantPos.z + (dz / d) * push);
        const gy = blueCanonTerrainHeight(this.giantPos.x, this.giantPos.z);
        this.giantGroup.position.set(this.giantPos.x, gy - 1.4, this.giantPos.z);
        if (this.giantShaderMat) this.giantShaderMat.uniforms.uGroundY.value = gy;
      }
    }

    this.spawnGiantIchorSpray();
    this.cb.onGiantShotHit?.();
  }

  public setRemoteGiantPose(
    pos: [number, number, number],
    yaw: number,
    headYaw: number,
    shotsHit: number,
    snap = false
  ): void {
    this.remoteGiantTargetPos.set(pos[0], pos[1], pos[2]);
    this.remoteGiantTargetYaw = yaw;
    this.remoteGiantTargetHeadYaw = headYaw;
    this.addGiantBulletMarksUpTo(shotsHit);
    if (this.giantKilledPlayer) return;
    if (snap || !this.giantActive) {
      this.giantPos.set(pos[0], pos[1], pos[2]);
      const gy = blueCanonTerrainHeight(pos[0], pos[2]);
      this.giantGroup.position.set(pos[0], gy - 1.4, pos[2]);
      this.giantGroup.rotation.y = yaw;
      this.giantCurrentHeadYaw = headYaw;
      if (this.giantShaderMat) this.giantShaderMat.uniforms.uGroundY.value = gy;
    }
  }

  public applyRemoteGiantEvent(
    ev: GiantSyncEvent,
    localIsTarget: boolean,
    localPlayerPos: THREE.Vector3,
    camera: THREE.Camera
  ): void {
    if (ev.kind === 'spawn') {
      this.giantActive = true;
      this.giantKilledPlayer = false;
      this.giantGroup.visible = true;
      if (this.giantShaderMat) this.giantShaderMat.uniforms.uCloseKill.value = 0.0;
      this.setRemoteGiantPose(ev.pos, ev.yaw, ev.headYaw, ev.shotsHit, true);
      return;
    }
    if (ev.kind === 'shot_hit') {
      this.addGiantBulletMarksUpTo(ev.shotsHit);
      this.giantStaggerDir = this.giantShotsHit % 2 === 1 ? 1 : -1;
      this.giantHeadTiltTarget = this.giantStaggerDir * 0.48;
      this.giantStareTimer = 0;
      this.giantGazeLock = 0;
      this.playerSlowFactor = 1.0;
      this.giantStaggerTimer = 3.6;
      this.spawnGiantIchorSpray();
      this.cb.onGiantShotHit?.();
      return;
    }
    if (ev.kind === 'unseen_advance') {
      this.setRemoteGiantPose(ev.pos, ev.yaw, ev.headYaw, ev.shotsHit, true);
      this.escalateWatchersToward(localPlayerPos, ev.dist ?? 34);
      this.cb.onGiantUnseenAdvance(ev.dist ?? 34);
      return;
    }
    if (ev.kind === 'stare_dropout') {
      this.setRemoteGiantPose(ev.pos, ev.yaw, ev.headYaw, ev.shotsHit, true);
      this.escalateWatchersToward(localPlayerPos, ev.dist ?? 34);
      this.cb.onGiantStareDropout(ev.dist ?? 34);
      return;
    }
    if (ev.kind === 'loom_close') {
      this.cb.onGiantLoomClose();
      return;
    }
    if (ev.kind === 'snap_kill') {
      this.addGiantBulletMarksUpTo(ev.shotsHit);
      // Always keep the authoritative shared Giant ground position synced for everyone!
      this.setRemoteGiantPose(ev.pos, ev.yaw, ev.headYaw, ev.shotsHit, true);
      if (localIsTarget) {
        if (ev.killReason === 'watchers') {
          const wp = ev.watcherPos
            ? new THREE.Vector3(...ev.watcherPos)
            : localPlayerPos.clone().add(new THREE.Vector3(0, 1.56, -1.2));
          this.cb.onWatchersKill?.(ev.targetId ?? 'local', wp);
        } else {
          this.snapGiantInFrontOfFace(localPlayerPos, camera);
          this.cb.onGiantSnapKill(ev.targetId, ev.killReason ?? 'giant_close');
        }
      }
    }
  }

  /** Turn one of the blown hall lamps back on. 0 puts it out again. */
  public relight(z: number, on: number): void {
    const f = this.fixtures.find((x) => Math.abs(x.z - z) < 0.2);
    if (f) f.relit = on;
  }

  public resetCloseKillVisual(): void {
    this.giantKilledPlayer = false;
    if (this.giantShaderMat) {
      this.giantShaderMat.uniforms.uCloseKill.value = 0.0;
    }
    const gy = blueCanonTerrainHeight(this.giantPos.x, this.giantPos.z);
    this.giantGroup.position.set(this.giantPos.x, gy - 1.4, this.giantPos.z);
    this.giantGroup.rotation.y = this.giantAuthoritativeYaw;
    if (this.giantShaderMat) this.giantShaderMat.uniforms.uGroundY.value = gy;
  }

  private buildSkyDome(): THREE.Mesh {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: this.surfaceFogColor.clone() },
        uThreat: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform float uThreat;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 deck = uFogColor * vec3(0.16, 0.17, 0.20);
          vec3 col = mix(uFogColor, uFogColor * 1.55, smoothstep(0.0, 0.045, h) * (1.0 - smoothstep(0.05, 0.13, h)));
          col = mix(col, deck, smoothstep(0.05, 0.42, h));
          // Cloud deck projected flat overhead so it slides the way real weather does
          vec2 cp = vDir.xz / max(h, 0.06) * 1.3 + uTime * vec2(0.012, 0.007);
          float c1 = sin(cp.x * 1.3 + sin(cp.y * 0.9) * 1.4) * sin(cp.y * 1.1 + sin(cp.x * 0.6) * 1.2);
          float c2 = sin(cp.x * 3.7 - cp.y * 2.9 + c1 * 2.0);
          col *= 1.0 + (c1 * 0.34 + c2 * 0.16) * smoothstep(0.06, 0.30, h);
          col = mix(col, col * vec3(0.75, 0.72, 0.80), uThreat);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(new THREE.SphereGeometry(520, 24, 14), mat);
  }

  private buildAtmosphericDust(): void {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(8, 8, 0.5, 8, 8, 7.5);
    g.addColorStop(0, 'rgba(220, 232, 240, 0.85)');
    g.addColorStop(0.45, 'rgba(200, 218, 230, 0.28)');
    g.addColorStop(1, 'rgba(200, 218, 230, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
    const moteTex = new THREE.CanvasTexture(c);

    const count = 180;
    const pos = new Float32Array(count * 3);
    let seed = 7711;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // Fixed world-space underground dust motes distributed along the dirt tunnel, concrete corridor & side rooms!
    const tunSpan = Math.abs(BLUE_CORRIDOR_START_Z - (BLUE_HOLE_Z - 1.5));
    for (let i = 0; i < count; i++) {
      let x: number;
      let z: number;
      if (i < 45) {
        x = (rnd() - 0.5) * 2.4;
        z = BLUE_HOLE_Z - 1.5 - rnd() * tunSpan;
      } else if (i < 135) {
        x = (rnd() - 0.5) * 2.9;
        z = BLUE_CORRIDOR_START_Z - rnd() * 35.0;
      } else {
        x = -1.8 - rnd() * 3.8;
        z = (i % 2 === 0 ? BLUE_CORRIDOR_START_Z - 10 : BLUE_CORRIDOR_START_Z - 30) + (rnd() - 0.5) * 4.2;
      }
      pos[i * 3] = x;
      pos[i * 3 + 1] = BLUE_SHAFT_BOTTOM_Y + 0.35 + rnd() * 2.4;
      pos[i * 3 + 2] = z;
    }
    this.dustBasePositions = new Float32Array(pos);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: moteTex,
      color: 0xc2d4dc,
      size: 0.036,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);
  }

  private buildVastPlains(): void {
    const size = 1200;
    const segs = 160;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const vy = blueCanonTerrainHeight(vx, vz);
      const dHole = Math.hypot(vx, vz - BLUE_HOLE_Z);
      pos.setY(i, vy);

      const barrenT = THREE.MathUtils.clamp((dHole - 3.5) / 18.0, 0, 1);
      // Slight worn earth hint right along the straight tether cable corridor (x ≈ 0, z ∈ -105..2)
      const onTrack = vz <= 3 && vz >= BLUE_HOLE_Z ? Math.exp(-(vx * vx) / 1.1) * 0.22 : 0;
      const r = THREE.MathUtils.lerp(0.32, 0.62, barrenT) - onTrack * 0.14;
      const g = THREE.MathUtils.lerp(0.28, 0.70, barrenT) - onTrack * 0.14;
      const b = THREE.MathUtils.lerp(0.25, 0.70, barrenT) - onTrack * 0.08;
      colors[i * 3] = Math.max(0.18, r);
      colors[i * 3 + 1] = Math.max(0.18, g);
      colors[i * 3 + 2] = Math.max(0.2, b);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Cut out terrain triangles overlapping the vertical shaft mouth (r < 2.2m) so zero ground polygons slice inside the shaft!
    if (geo.index) {
      const srcIdx = geo.index.array;
      const kept: number[] = [];
      for (let i = 0; i < srcIdx.length; i += 3) {
        const a = srcIdx[i], b = srcIdx[i + 1], c = srcIdx[i + 2];
        const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
        const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
        if (Math.hypot(cx, cz - BLUE_HOLE_Z) < 2.35) continue;
        kept.push(a, b, c);
      }
      geo.setIndex(kept);
    }
    geo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map: this.tex.plainsGround,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(geo, groundMat);
    this.scene.add(ground);

    // 32,000 wind-swaying wild grass & reed tufts (parted slightly along the steel tether path for crystal-clear wayfinding!)
    const crossGeo = new THREE.PlaneGeometry(1.18, 0.82);
    crossGeo.translate(0, 0.38, 0);
    const g1 = crossGeo.clone();
    const g2 = crossGeo.clone();
    g2.rotateY(Math.PI * 0.5);
    const mergedPos = new Float32Array(g1.attributes.position.array.length + g2.attributes.position.array.length);
    mergedPos.set(g1.attributes.position.array, 0);
    mergedPos.set(g2.attributes.position.array, g1.attributes.position.array.length);

    const mergedUv = new Float32Array(g1.attributes.uv.array.length + g2.attributes.uv.array.length);
    mergedUv.set(g1.attributes.uv.array, 0);
    mergedUv.set(g2.attributes.uv.array, g1.attributes.uv.array.length);

    const idx1 = g1.index!.array;
    const idx2 = g2.index!.array;
    const mergedIdx = new Uint16Array(idx1.length + idx2.length);
    mergedIdx.set(idx1, 0);
    for (let i = 0; i < idx2.length; i++) mergedIdx[idx1.length + i] = idx2[i] + 4;

    const tuftGeo = new THREE.BufferGeometry();
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    tuftGeo.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
    tuftGeo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));

    this.grassMat = new THREE.ShaderMaterial({
      transparent: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: this.tex.grassBlade },
        uTime: { value: 0 },
        uFogColor: { value: this.surfaceFogColor.clone() },
        uFogDensity: { value: 0.0138 },
        uWindBoost: { value: 1.0 },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uWindBoost;
        varying vec2 vUv;
        varying float vFogDepth;
        varying float vShade;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          float tip = smoothstep(0.05, 0.85, uv.y);
          float gust = (sin(uTime * 1.55 + worldPos.x * 0.09 + worldPos.z * 0.07) * 0.17
                      + sin(uTime * 3.1 + worldPos.x * 0.21 - worldPos.z * 0.18) * 0.06) * uWindBoost;
          worldPos.x += gust * tip;
          worldPos.z += gust * 0.45 * tip;
          vShade = 0.56 + 0.44 * uv.y;
          vec4 mv = viewMatrix * worldPos;
          vFogDepth = -mv.z;
          if (vFogDepth > 76.0 || vFogDepth < -2.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          gl_Position = projectionMatrix * mv;
          ${PS1_SNAP_GLSL}
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec2 vUv;
        varying float vFogDepth;
        varying float vShade;
        void main() {
          vec4 texel = texture2D(uMap, vUv);
          if (texel.a < 0.45) discard;
          vec3 linTex = pow(texel.rgb, vec3(2.2));
          vec3 grassCol = linTex * vec3(0.17, 0.29, 0.44) * (0.48 + 0.58 * vShade);
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          vec3 col = mix(grassCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    // Potato-optimized sea of reeds: 5,200 lush clumps with vertex-level fog culling
    this.reeds = new ReedField({
      count: 5200,
      minX: -46,
      maxX: 46,
      minZ: BLUE_HOLE_Z + 8,
      maxZ: 24,
      heightAt: blueCanonTerrainHeight,
      tint: new THREE.Color(0.30, 0.46, 0.66),
      fogColor: this.surfaceFogColor,
      fogDensity: 0.026,
      density: (x, z) => {
        const start = THREE.MathUtils.smoothstep(-z, 5, 16);
        const end = 1 - THREE.MathUtils.smoothstep(-z, 54, 65);
        const pinch = Math.exp(-((z + 24) ** 2) / 70) + Math.exp(-((z + 48) ** 2) / 60);
        const half = 1.55 - pinch * 0.55 + Math.sin(z * 0.21) * 0.18;
        const side = THREE.MathUtils.smoothstep(Math.abs(x), half, half + 0.9);
        const thin = 1 - THREE.MathUtils.smoothstep(Math.abs(x), 12, 46) * 0.82;
        return start * end * side * thin;
      },
    });
    this.scene.add(this.reeds.mesh);

    // 7,500 potato-friendly grass tufts (down from 32,000!) + hidden completely underground
    const count = 7500;
    const inst = new THREE.InstancedMesh(tuftGeo, this.grassMat, count);
    inst.frustumCulled = false;
    this.grassInst = inst;
    const dummy = new THREE.Object3D();
    let placed = 0;
    let seed = 9301;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count * 2 && placed < count; i++) {
      const rx = (nextRand() - 0.5) * 210;
      const rz = -145 + nextRand() * 205;
      const dHole = Math.hypot(rx, rz - BLUE_HOLE_Z);
      if (dHole < 7.2) continue;
      if (dHole < 18.0 && nextRand() > (dHole - 7.2) / 10.8) continue;
      // Leave a natural narrow parted track right along the steel tether cable so the route is unmistakable
      if (rz > BLUE_HOLE_Z + 2 && rz < 3.0 && Math.abs(rx) < 0.72) continue;

      const ry = blueCanonTerrainHeight(rx, rz);
      const dyingScale = dHole < 22 ? THREE.MathUtils.lerp(0.32, 1.0, (dHole - 7.2) / 14.8) : 1.0;
      const s = (0.62 + nextRand() * 0.76) * dyingScale;
      dummy.position.set(rx, ry - 0.05, rz);
      dummy.rotation.set(0, nextRand() * Math.PI, 0);
      dummy.scale.set(s, s * (0.85 + nextRand() * 0.48), s);
      dummy.updateMatrix();
      inst.setMatrixAt(placed++, dummy.matrix);
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);

    // Ragged barren dirt collar around the primitively dug hole
    const collarGeo = new THREE.RingGeometry(1.72, 9.5, 32, 8);
    collarGeo.rotateX(-Math.PI / 2);
    const cp = collarGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const lx = cp.getX(i);
      const lz = cp.getZ(i);
      const r = Math.hypot(lx, lz);
      const ang = Math.atan2(lz, lx);
      const jagged = 1.0 + 0.13 * Math.sin(ang * 5.0 + 0.4) + 0.08 * Math.cos(ang * 7.0 - 1.1);
      const sx = lx * (r < 2.1 ? jagged : 1.0);
      const sz = lz * (r < 2.1 ? jagged : 1.0);
      let y = blueCanonTerrainHeight(sx, BLUE_HOLE_Z + sz) + 0.04;
      if (r < 2.15) {
        y -= (2.15 - r) * 0.55;
      } else if (r < 4.2) {
        const mound = Math.exp(-((r - 2.9) ** 2) / 0.85) * (0.45 + 0.55 * Math.sin(ang * 3.0 + 0.7));
        y += mound * 0.42;
      } else {
        y -= ((r - 4.2) / 5.3) * 0.07;
      }
      cp.setXYZ(i, sx, y, sz);
    }
    collarGeo.computeVertexNormals();
    const collar = new THREE.Mesh(
      collarGeo,
      new THREE.MeshStandardMaterial({ map: this.tex.barrenDirt, roughness: 0.98 })
    );
    collar.position.set(0, 0, BLUE_HOLE_Z);
    this.scene.add(collar);

    // Weathered timber pulley tripod, rim shoring & dangling shaft work-lamp (matching 04b-blue-prologue-world-sketch.md!)
    const holeY = blueCanonTerrainHeight(0, BLUE_HOLE_Z);
    const holeWoodMat = new THREE.MeshStandardMaterial({ map: this.tex.woodCrate, color: 0x5c4a38, roughness: 0.96, flatShading: true });
    const holeIronMat = new THREE.MeshStandardMaterial({ color: 0x26282a, roughness: 0.72, metalness: 0.45, flatShading: true });
    const tripodApex = new THREE.Vector3(0, holeY + 2.45, BLUE_HOLE_Z);
    const legAngles = [0.35, 2.45, 4.55];
    for (const ang of legAngles) {
      const foot = new THREE.Vector3(Math.cos(ang) * 2.25, holeY - 0.15, BLUE_HOLE_Z + Math.sin(ang) * 2.25);
      const dir = tripodApex.clone().sub(foot);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, dir.length(), 6), holeWoodMat);
      leg.position.copy(foot).addScaledVector(dir, 0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      this.scene.add(leg);
    }
    const pulleyWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 6, 12), holeIronMat);
    pulleyWheel.position.set(0, holeY + 2.22, BLUE_HOLE_Z);
    pulleyWheel.rotation.y = Math.PI * 0.5;
    this.scene.add(pulleyWheel);
    // Splintered timber rim planks & jabbed trench shovel around the collar
    for (let k = 0; k < 5; k++) {
      const ang = k * 1.26 + 0.5;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.24), holeWoodMat);
      plank.position.set(Math.cos(ang) * 2.15, holeY + 0.08, BLUE_HOLE_Z + Math.sin(ang) * 2.15);
      plank.rotation.set((k % 2 ? 0.08 : -0.06), ang + Math.PI * 0.5, 0.04);
      this.scene.add(plank);
    }
    const shovelHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.15, 5), holeWoodMat);
    shovelHandle.position.set(1.95, holeY + 0.58, BLUE_HOLE_Z + 1.45);
    shovelHandle.rotation.set(0.18, 0.2, -0.22);
    this.scene.add(shovelHandle);
    // Solitary warm tungsten caged work-lamp hanging inside the earthen shaft mouth for unmistakable depth & horror!
    const shaftBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd088 })
    );
    shaftBulb.position.set(0.65, holeY - 2.35, BLUE_HOLE_Z - 0.55);
    this.scene.add(shaftBulb);
    const shaftMouthLamp = new THREE.PointLight(0xffb45c, 5.5, 13.5, 1.55);
    shaftMouthLamp.position.set(0.45, holeY - 1.95, BLUE_HOLE_Z - 0.35);
    this.scene.add(shaftMouthLamp);

    this.surfaceColliders.push(makeBoxFromCenter(0, 0, BLUE_HOLE_Z, 3.8, 8.0, 3.8));
  }

  /**
   * Sole distant landmark across the empty cerulean steppe:
   * Abandoned 1950s wooden barn + leaning grain silo far west (~88m out in the haze).
   * Concrete walls & telegraph poles removed for vast, open, desolate plains!
   */
  private buildDistantBarn(): void {
    const barnWoodMat = new THREE.MeshStandardMaterial({
      map: this.tex.woodCrate,
      color: 0x6c665d,
      roughness: 0.96,
    });
    const barnRoofMat = new THREE.MeshStandardMaterial({
      color: 0x262a2e,
      roughness: 0.92,
    });
    const siloMat = new THREE.MeshStandardMaterial({
      map: this.tex.concreteWall,
      color: 0x767c7e,
      roughness: 0.95,
    });
    const voidMat = new THREE.MeshBasicMaterial({ color: 0x05080d });

    const bx = -76;
    const bz = -48;
    const by = blueCanonTerrainHeight(bx, bz);
    const barn = new THREE.Group();
    barn.position.set(bx, by, bz);
    barn.rotation.y = 0.42;

    const body = new THREE.Mesh(new THREE.BoxGeometry(14.0, 7.6, 20.0), barnWoodMat);
    body.position.y = 3.8;
    barn.add(body);

    // Proper 1950s pitched gable barn roof (replaces primitive 4-sided pyramid!)
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-7.6, 0);
    gableShape.lineTo(0, 5.4);
    gableShape.lineTo(7.6, 0);
    gableShape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 20.8, bevelEnabled: false });
    roofGeo.translate(0, 0, -10.4);
    const roof = new THREE.Mesh(roofGeo, barnRoofMat);
    roof.position.y = 7.55;
    barn.add(roof);

    const doorVoid = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.6, 4.2), voidMat);
    doorVoid.position.set(7.05, 2.3, 0);
    barn.add(doorVoid);

    const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 15.5, 18), siloMat);
    silo.position.set(-4.5, 7.2, -12.8);
    silo.rotation.z = 0.06;
    barn.add(silo);

    // Parent silo dome directly to silo cylinder so it sits flush with matching lean!
    const siloDome = new THREE.Mesh(
      new THREE.SphereGeometry(3.22, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      barnRoofMat
    );
    siloDome.position.set(0, 7.75, 0);
    silo.add(siloDome);

    this.scene.add(barn);
  }

  private buildEntryRiftAndCable(): void {
    const riftY = blueCanonTerrainHeight(0, 2.6) + 1.38;
    const riftMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uUrgent: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uUrgent;
        void main() {
          vec2 c = vUv * 2.0 - 1.0;
          float d = length(vec2(c.x * 1.45, c.y));
          float edge = smoothstep(1.0, 0.28, d);
          float ripple = sin(d * 18.0 - uTime * 4.5) * 0.5 + 0.5;
          vec3 col = mix(vec3(0.62, 0.84, 1.0), vec3(0.96, 0.99, 1.0), ripple * 0.7);
          float alpha = edge * (0.32 + ripple * 0.24 + uUrgent * 0.34);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.entryRiftMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 2.45), riftMat);
    this.entryRiftMesh.position.set(0, riftY, 2.6);
    this.scene.add(this.entryRiftMesh);

    this.entryRiftGlow = new THREE.PointLight(0x96ccff, 2.6, 10.0, 1.7);
    this.entryRiftGlow.position.set(0, riftY, 2.2);
    this.scene.add(this.entryRiftGlow);

    // Clearer weathered steel tether cable (high-contrast metallic dark iron so it guides your eye!)
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0x262e38,
      emissive: 0x0a1018,
      emissiveIntensity: 0.45,
      roughness: 0.45,
      metalness: 0.35,
    });

    const pts: THREE.Vector3[] = [new THREE.Vector3(0, riftY - 0.15, 2.6)];
    for (let z = 0; z >= BLUE_HOLE_Z + 2.0; z -= 4.0) {
      pts.push(new THREE.Vector3(0, blueCanonTerrainHeight(0, z) + 0.11, z));
    }
    pts.push(new THREE.Vector3(0, blueCanonTerrainHeight(0, BLUE_HOLE_Z + 1.8) + 0.05, BLUE_HOLE_Z + 1.4));
    pts.push(new THREE.Vector3(0, -1.5, BLUE_HOLE_Z + 0.2));
    pts.push(new THREE.Vector3(0, BLUE_SHAFT_BOTTOM_Y + 0.4, BLUE_HOLE_Z + 0.1));

    const curve = new THREE.CatmullRomCurve3(pts);
    this.straightCable = new THREE.Mesh(new THREE.TubeGeometry(curve, 128, 0.028, 6, false), cableMat);
    this.scene.add(this.straightCable);

    // Canon 90-degree bent cable revealed during return walk (shifted proportionally for BLUE_HOLE_Z = -74)
    const bendZ = -40.0;
    const bendY = blueCanonTerrainHeight(0, bendZ) + 0.14;

    const angPtsSouth: THREE.Vector3[] = [];
    for (let z = BLUE_HOLE_Z + 2.0; z <= bendZ; z += 4.0) {
      angPtsSouth.push(new THREE.Vector3(0, blueCanonTerrainHeight(0, z) + 0.11, z));
    }
    angPtsSouth.push(new THREE.Vector3(0, bendY, bendZ));
    this.angledCableGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(angPtsSouth), 40, 0.028, 6, false), cableMat)
    );

    const angPtsEast: THREE.Vector3[] = [new THREE.Vector3(0, bendY, bendZ)];
    for (let x = 2.0; x <= 78.0; x += 4.0) {
      angPtsEast.push(new THREE.Vector3(x, blueCanonTerrainHeight(x, bendZ) + 0.16, bendZ));
    }
    this.angledEastCable = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(angPtsEast), 64, 0.028, 6, false),
      cableMat
    );
    this.angledCableGroup.add(this.angledEastCable);

    // Pure canon 90-degree bend (no awkward 3-way T-junction; the glowing Entry Rift ahead at z=+2.6 guides your sprint home!)
    const shaftCablePts = [
      new THREE.Vector3(0, 0.2, BLUE_HOLE_Z + 0.15),
      new THREE.Vector3(0, BLUE_SHAFT_BOTTOM_Y + 0.3, BLUE_HOLE_Z + 0.15),
    ];
    this.angledCableGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.LineCurve3(shaftCablePts[0], shaftCablePts[1]), 16, 0.024, 6, false),
        cableMat
      )
    );

    this.angledCableGroup.visible = false;
    this.scene.add(this.angledCableGroup);
  }

  private buildShaftAndDirtTunnel(): void {
    const dirtWallMat = new THREE.MeshStandardMaterial({
      map: this.tex.barrenDirt,
      roughness: 0.98,
      metalness: 0.0,
    });
    const rootMat = new THREE.MeshStandardMaterial({
      color: 0x261d14,
      roughness: 0.95,
    });

    const radialSegs = 20;
    const heightSegs = 28;
    const shaftPositions: number[] = [];
    const shaftUvs: number[] = [];
    const shaftIndices: number[] = [];
    const topY = 0.6;
    const botY = BLUE_SHAFT_BOTTOM_Y;

    for (let iy = 0; iy <= heightSegs; iy++) {
      const v = iy / heightSegs;
      const y = THREE.MathUtils.lerp(botY, topY, v);
      const baseR = THREE.MathUtils.lerp(1.88, 1.74, v);
      for (let ix = 0; ix <= radialSegs; ix++) {
        const u = ix / radialSegs;
        const theta = u * Math.PI * 2;
        const nx = Math.cos(theta);
        const nz = Math.sin(theta);
        const wob = 1.0 + 0.13 * Math.sin(y * 0.65 + nx * 2.1) * Math.cos(nz * 1.9 - y * 0.4);
        const r = baseR * wob;
        shaftPositions.push(nx * r, y, nz * r);
        shaftUvs.push(u * 4.0, v * 12.0);
      }
    }

    const row = radialSegs + 1;
    for (let iy = 0; iy < heightSegs; iy++) {
      const yMid = THREE.MathUtils.lerp(botY, topY, (iy + 0.5) / heightSegs);
      for (let ix = 0; ix < radialSegs; ix++) {
        const thetaMid = ((ix + 0.5) / radialSegs) * Math.PI * 2;
        const nzMid = Math.sin(thetaMid);
        if (yMid < botY + 2.9 && nzMid < -0.52) continue;
        const a = iy * row + ix;
        const b = a + 1;
        const c = (iy + 1) * row + ix;
        const d = c + 1;
        shaftIndices.push(a, b, c);
        shaftIndices.push(b, d, c);
      }
    }

    const shaftGeo = new THREE.BufferGeometry();
    shaftGeo.setAttribute('position', new THREE.Float32BufferAttribute(shaftPositions, 3));
    shaftGeo.setAttribute('uv', new THREE.Float32BufferAttribute(shaftUvs, 2));
    shaftGeo.setIndex(shaftIndices);
    shaftGeo.computeVertexNormals();
    const shaft = new THREE.Mesh(shaftGeo, dirtWallMat);
    shaft.position.set(0, 0, BLUE_HOLE_Z);
    this.scene.add(shaft);

    // Tapered organic gnarled roots jutting out of the earthen shaft walls (replaces Jenga boxes!)
    const rootGeo = new THREE.CylinderGeometry(0.018, 0.085, 0.78, 6);
    rootGeo.rotateX(Math.PI * 0.5);
    for (let i = 0; i < 24; i++) {
      const y = -1.2 - i * 1.92;
      const ang = i * 2.35;
      const r = 1.62;
      const root = new THREE.Mesh(rootGeo, rootMat);
      const lenScale = 0.75 + (i % 4) * 0.22;
      const thickScale = 0.72 + (i % 3) * 0.25;
      root.scale.set(thickScale, thickScale, lenScale);
      root.position.set(Math.cos(ang) * r, y, BLUE_HOLE_Z + Math.sin(ang) * r);
      root.lookAt(0, y - 0.32 - (i % 3) * 0.14, BLUE_HOLE_Z);
      root.rotation.z += ((i % 5) - 2) * 0.18;
      this.scene.add(root);
    }

    const shaftFloor = new THREE.Mesh(new THREE.CircleGeometry(2.6, 16), dirtWallMat);
    shaftFloor.rotation.x = -Math.PI / 2;
    shaftFloor.position.set(0, BLUE_SHAFT_BOTTOM_Y, BLUE_HOLE_Z);
    this.scene.add(shaftFloor);

    // Hand-dug dirt tunnel
    const tunStartZ = BLUE_HOLE_Z - 1.5;
    const tunLen = Math.abs(BLUE_CORRIDOR_START_Z - tunStartZ);
    const tunMidZ = (tunStartZ + BLUE_CORRIDOR_START_Z) * 0.5;
    const y0 = BLUE_SHAFT_BOTTOM_Y;

    const tunFloor = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.2, tunLen + 1.2), dirtWallMat);
    tunFloor.position.set(0, y0 - 0.1, tunMidZ);
    this.scene.add(tunFloor);

    const tunCeil = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.25, tunLen + 0.6), dirtWallMat);
    tunCeil.position.set(0, y0 + 2.85, tunMidZ);
    this.scene.add(tunCeil);

    const tunL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.1, tunLen + 1.0), dirtWallMat);
    tunL.position.set(-1.38, y0 + 1.5, tunMidZ);
    this.scene.add(tunL);

    const tunR = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.1, tunLen + 1.0), dirtWallMat);
    tunR.position.set(1.38, y0 + 1.5, tunMidZ);
    this.scene.add(tunR);

    // Timber mine-shoring frames every 4.2m along the compact 14.5m hand-dug dirt passage
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x2f251b, roughness: 0.96, flatShading: true });
    for (let pz = tunStartZ - 3.2; pz > BLUE_CORRIDOR_START_Z + 1.8; pz -= 4.2) {
      const postL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.18), timberMat);
      postL.position.set(-1.16, y0 + 1.4, pz);
      const postR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.18), timberMat);
      postR.position.set(1.16, y0 + 1.4, pz);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.18, 0.2), timberMat);
      beam.position.set(0, y0 + 2.72, pz);
      this.scene.add(postL, postR, beam);
    }

    // Visible steel cable leading straight down the dirt passage toward the corridor light
    const tunCable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, tunLen + 4, 6),
      new THREE.MeshStandardMaterial({ color: 0x242c34, roughness: 0.48, metalness: 0.35 })
    );
    tunCable.rotation.x = Math.PI / 2;
    tunCable.position.set(0.18, y0 + 0.04, tunMidZ - 1.0);
    this.scene.add(tunCable);

    const yMid = y0 + 1.5;
    // Close the 2.05m uncollided void gap around the shaft base (z = BLUE_HOLE_Z+2.0 -> BLUE_CORRIDOR_START_Z)
    const wallSpan = Math.abs(BLUE_CORRIDOR_START_Z - (BLUE_HOLE_Z + 2.0));
    const wallCenterZ = (BLUE_CORRIDOR_START_Z + (BLUE_HOLE_Z + 2.0)) * 0.5;
    this.bunkerColliders.push(makeBoxFromCenter(0, yMid, BLUE_HOLE_Z + 1.8, 4.0, 3.2, 0.5));
    this.bunkerColliders.push(makeBoxFromCenter(-1.42, yMid, wallCenterZ, 0.4, 3.2, wallSpan));
    this.bunkerColliders.push(makeBoxFromCenter(1.42, yMid, wallCenterZ, 0.4, 3.2, wallSpan));
  }

  private buildConcreteBunker(): void {
    const y0 = BLUE_SHAFT_BOTTOM_Y;
    const h = 3.1;
    const zStart = BLUE_CORRIDOR_START_Z;
    const zEnd = BLUE_CORRIDOR_END_Z;
    const len = Math.abs(zEnd - zStart);
    const zMid = (zStart + zEnd) * 0.5;

    const wallMat = new THREE.MeshStandardMaterial({ map: this.tex.concreteWall, roughness: 0.94 });
    const floorMat = new THREE.MeshStandardMaterial({ map: this.tex.concreteFloor, roughness: 0.86 });
    const ceilMat = new THREE.MeshStandardMaterial({ map: this.tex.concreteCeiling, roughness: 0.96 });
    const doorMat = new THREE.MeshStandardMaterial({ map: this.tex.steelDoor, roughness: 0.64, metalness: 0.32 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1b1f1f, roughness: 0.7, metalness: 0.45 });
    const rustMat = new THREE.MeshStandardMaterial({ color: 0x4c2b1c, roughness: 0.82, metalness: 0.38 });
    const brownSludgeMat = new THREE.MeshStandardMaterial({
      map: this.tex.meltedBrown,
      bumpMap: this.tex.meltedBrownBump,
      bumpScale: 0.14,
      roughness: 0.14,
      metalness: 0.12,
    });
    const darkSmearMat = new THREE.MeshStandardMaterial({
      color: 0x170d08,
      roughness: 0.18,
      metalness: 0.08,
    });
    const voidMat = new THREE.MeshBasicMaterial({ color: 0x010202, side: THREE.BackSide });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, len + 0.6), floorMat);
    floor.position.set(0, y0 - 0.1, zMid);
    this.scene.add(floor);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, len + 0.6), ceilMat);
    ceil.position.set(0, y0 + h + 0.12, zMid);
    this.scene.add(ceil);

    for (const px of [-1.22, -1.08, 1.24]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, len, 6), rustMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(px, y0 + h - 0.12, zMid);
      this.scene.add(pipe);
    }

    const doorZs = [-100, -110, -120];
    const addWallSeg = (x: number, zA: number, zB: number) => {
      const segLen = Math.abs(zB - zA);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, h, segLen), wallMat);
      m.position.set(x, y0 + h * 0.5, (zA + zB) * 0.5);
      this.scene.add(m);
    };

    const segs: Array<[number, number]> = [
      [zStart, -99.35],
      [-100.65, -109.35],
      [-110.65, -119.35],
      [-120.65, zEnd],
    ];
    for (const wx of [-1.62, 1.62]) {
      for (const [za, zb] of segs) addWallSeg(wx, za, zb);
      for (const dz of doorZs) {
        const hdr = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 1.3), wallMat);
        hdr.position.set(wx, y0 + h - 0.36, dz);
        this.scene.add(hdr);
      }
    }

    // Ceiling fluorescent fixtures: 3 moody lit pools (stays within 4-light Potato budget & preserves suffocating darkness!)
    const lampZs = [-94, -99.5, -104.5, -110, -114.5, -120, -124.2];
    const brokenIdx = new Set([1, 2, 4, 5]);
    const unstableIdx = new Set([3, 6]);
    // Narrower 1.22m cone stays strictly inside the 3.24m corridor (never clips into L-1 / R-2 / L-3!)
    const coneGeo = new THREE.ConeGeometry(1.22, 2.75, 16, 1, true);

    lampZs.forEach((lz, i) => {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 1.25), ironMat);
      housing.position.set(0, y0 + h - 0.04, lz);
      this.scene.add(housing);

      const isBroken = brokenIdx.has(i);
      const tubeMat = new THREE.MeshBasicMaterial({ color: isBroken ? 0x151817 : 0xdaf0e6 });
      const tube = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 1.15), tubeMat);
      tube.position.set(0, y0 + h - 0.1, lz);
      this.scene.add(tube);

      if (!isBroken) {
        const baseIntensity = i === 6 ? 2.8 : 3.2;
        const pt = new THREE.PointLight(0xcbe4dc, baseIntensity, 8.8, 1.8);
        pt.position.set(0, y0 + h - 0.25, lz);
        this.scene.add(pt);

        const coneMat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uOpacity: { value: 0.085 },
            uColor: { value: new THREE.Color(0x9ec8be) },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalView;
            varying vec3 vViewDir;
            void main() {
              vUv = uv;
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vNormalView = normalize(normalMatrix * normal);
              vViewDir = normalize(-mv.xyz);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: `
            uniform float uOpacity;
            uniform vec3 uColor;
            varying vec2 vUv;
            varying vec3 vNormalView;
            varying vec3 vViewDir;
            void main() {
              float vert = smoothstep(0.0, 0.65, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
              float fres = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.2);
              gl_FragColor = vec4(uColor, vert * fres * uOpacity);
            }
          `,
        });
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(0, y0 + h - 1.48, lz);
        this.scene.add(cone);

        this.fixtures.push({
          light: pt,
          tubeMat,
          coneMat,
          baseIntensity,
          seed: i * 19.37 + 1.1,
          unstable: unstableIdx.has(i),
          isEndFixture: i === 6,
          z: lz,
          blown: false,
        });
      }
    });

    const addSideDoor = (
      id: string,
      stencilLabel: string,
      side: -1 | 1,
      dz: number,
      opts?: { noHandle?: boolean; brokenKey?: boolean; smear?: boolean }
    ) => {
      const x = side * 1.58;
      const fTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 1.36), ironMat);
      fTop.position.set(x, y0 + 2.38, dz);
      this.scene.add(fTop);

      const plateMat = new THREE.MeshStandardMaterial({
        map: createDoorStencilTexture(stencilLabel),
        roughness: 0.85,
      });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21), plateMat);
      plate.position.set(side * 1.485, y0 + 1.88, dz + 0.94);
      plate.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      this.scene.add(plate);

      const pivot = new THREE.Group();
      pivot.position.set(x, y0, dz + 0.58);
      this.scene.add(pivot);

      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.34, 1.16), doorMat);
      slab.position.set(0, 1.17, -0.58);
      pivot.add(slab);

      if (opts?.noHandle) {
        const plug = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), brownSludgeMat);
        plug.scale.set(0.95, 1.25, 1.05);
        plug.position.set(-side * 0.03, 1.05, -0.99);
        pivot.add(plug);
        const drip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.055), brownSludgeMat);
        drip.position.set(-side * 0.04, 0.82, -0.99);
        pivot.add(drip);
      } else {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.16), ironMat);
        handle.position.set(-side * 0.045, 1.05, -0.98);
        pivot.add(handle);
      }

      if (opts?.brokenKey) {
        const lockPlate = new THREE.Mesh(
          new THREE.BoxGeometry(0.025, 0.14, 0.08),
          new THREE.MeshStandardMaterial({ color: 0x262928, metalness: 0.5, roughness: 0.5 })
        );
        lockPlate.position.set(-side * 0.045, 0.95, -0.98);
        pivot.add(lockPlate);
        const keyStem = new THREE.Mesh(
          new THREE.BoxGeometry(0.15, 0.034, 0.03),
          new THREE.MeshStandardMaterial({
            color: 0xd9b65c,
            emissive: 0x4c3810,
            emissiveIntensity: 0.55,
            metalness: 0.45,
            roughness: 0.3,
          })
        );
        keyStem.position.set(-side * 0.095, 0.94, -0.98);
        pivot.add(keyStem);
      }

      if (opts?.smear) {
        const smear = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.65), darkSmearMat);
        smear.rotation.x = -Math.PI / 2;
        smear.position.set(side * 1.18, y0 + 0.012, dz - 0.1);
        this.scene.add(smear);
      }

      this.doors[id] = { pivot, currentAngle: 0, targetAngle: 0, speed: 2.2 };
    };

    addSideDoor('R1', 'R-1', 1, -100);
    addSideDoor('R2', 'R-2', 1, -110, { smear: true });
    addSideDoor('R3', 'R-3', 1, -120);
    addSideDoor('L1', 'L-1', -1, -100, { brokenKey: true });
    addSideDoor('L2', 'L-2', -1, -110, { noHandle: true });
    addSideDoor('L3', 'L-3', -1, -120);

    // --- ROOM L1 (Survivor Shelter — warm fragile tungsten pool per 04b spec, matte damp ceiling, book on crate!) ---
    this.buildRoomShell(-3.8, -100, 4.4, 4.6, y0, h, wallMat, floorMat, ceilMat);

    this.l1Light = new THREE.PointLight(0xffb868, 2.5, 7.2, 1.85);
    this.l1Light.position.set(-4.15, y0 + 1.45, -98.7);
    this.scene.add(this.l1Light);

    const crateMat = new THREE.MeshStandardMaterial({ map: this.tex.woodCrate, roughness: 0.9 });
    const cerealMat = new THREE.MeshStandardMaterial({ map: this.tex.cerealBox, roughness: 0.85 });
    const blankMat = new THREE.MeshStandardMaterial({ map: this.tex.blanket, roughness: 0.95 });
    const bottleMat = new THREE.MeshStandardMaterial({
      color: 0xaabcc4,
      transparent: true,
      opacity: 0.48,
      roughness: 0.25,
    });

    const cot = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.24, 2.04), blankMat);
    cot.position.set(-5.15, y0 + 0.12, -100.8);
    this.scene.add(cot);
    const pillow = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.15, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x857f70, roughness: 0.95 })
    );
    pillow.position.set(-5.15, y0 + 0.28, -101.55);
    this.scene.add(pillow);

    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.52, 0.65), crateMat);
    crate1.position.set(-3.2, y0 + 0.26, -98.4);
    this.scene.add(crate1);
    for (let i = 0; i < 2; i++) {
      const cb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, 0.08), cerealMat);
      cb.position.set(-3.32 + i * 0.24, y0 + 0.66, -98.42 + i * 0.08);
      cb.rotation.y = i === 0 ? 0.3 : -0.4;
      this.scene.add(cb);
    }

    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.46, 0.6), crateMat);
    crate2.position.set(-4.35, y0 + 0.23, -98.45);
    this.scene.add(crate2);
    // Bound unmarked book sits visibly atop crate2 in the warm desk pool (never lost on the floor!)
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.068, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x382012, roughness: 0.78 })
    );
    book.position.set(-4.26, y0 + 0.495, -98.45);
    book.rotation.y = 0.28;
    this.scene.add(book);
    for (let i = 0; i < 3; i++) {
      const bt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.22, 8), bottleMat);
      bt.position.set(-4.56 + i * 0.10, y0 + 0.56, -98.62 + (i % 2) * 0.12);
      this.scene.add(bt);
    }

    const paperMat = new THREE.MeshStandardMaterial({ map: this.tex.clippingPaper, roughness: 0.92 });
    const clipCoords: Array<[number, number]> = [
      [-3.75, y0 + 1.56],
      [-3.36, y0 + 1.7],
      [-2.98, y0 + 1.49],
      [-3.42, y0 + 1.3],
    ];
    clipCoords.forEach(([cx, cy], idx) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.38), paperMat);
      p.position.set(cx, cy, -102.16);
      p.rotation.z = (idx - 1.5) * 0.08;
      this.scene.add(p);
      this.clippingMeshes.push(p);
    });

    // --- ROOM L3 (Living Melted Unclean Sludge Chamber) ---
    // Custom animated living wet-sludge shader (slow gravity ooze, peristaltic heave, wet flashlight sheen)
    this.tex.meltedBrown.wrapS = THREE.RepeatWrapping;
    this.tex.meltedBrown.wrapT = THREE.RepeatWrapping;
    this.l3SludgeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uMap: { value: this.tex.meltedBrown },
        uFogColor: { value: this.bunkerFogColor.clone() },
        uFogDensity: { value: 0.056 },
        uLampPos: worldFx.uLampPos,
        uLampDir: worldFx.uLampDir,
        uLamp: worldFx.uLamp,
      },
      vertexShader: `
        attribute vec3 aTint;
        uniform float uTime;
        uniform float uPulse;
        varying vec2 vUv;
        varying vec3 vTint;
        varying vec3 vN;
        varying vec3 vNV;
        varying vec3 vWorldPos;
        varying vec3 vViewDir;
        varying float vDist;
        void main() {
          vUv = uv;
          vTint = length(aTint) > 0.001 ? aTint : vec3(1.0);
          vec3 p = position;
          float wave = sin(p.y * 4.4 - uTime * 2.1 + p.x * 3.1 + p.z * 2.7) * (0.012 + uPulse * 0.042);
          p += normal * wave;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          vec4 mv = viewMatrix * wp;
          vNV = normalize(normalMatrix * normal);
          vDist = -mv.z;
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
          ${PS1_SNAP_GLSL}
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        uniform sampler2D uMap;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uLampPos;
        uniform vec3 uLampDir;
        uniform float uLamp;
        varying vec2 vUv;
        varying vec3 vTint;
        varying vec3 vN;
        varying vec3 vNV;
        varying vec3 vWorldPos;
        varying vec3 vViewDir;
        varying float vDist;
        void main() {
          vec3 n = normalize(vN);
          vec3 nv = normalize(vNV);
          vec3 vd = normalize(vViewDir);
          vec2 uvSlide = vUv + vec2(sin(vUv.y * 5.0 + uTime * 0.4) * 0.015, -uTime * (0.022 + uPulse * 0.05));
          vec3 texRaw = texture2D(uMap, uvSlide).rgb;
          vec3 texLin = pow(max(texRaw, vec3(0.002)), vec3(1.95));
          vec3 base = texLin * vTint * vec3(1.05, 0.92, 0.80);

          float key = clamp(dot(n, normalize(vec3(0.45, 0.82, 0.25))), 0.0, 1.0);
          float rim = pow(1.0 - clamp(dot(nv, vd), 0.0, 1.0), 2.2);
          vec3 light = vec3(0.11, 0.075, 0.045) + vec3(0.56, 0.44, 0.30) * (0.16 + key * 0.58);

          vec3 toLamp = uLampPos - vWorldPos;
          float ld = length(toLamp);
          vec3 ldir = toLamp / max(ld, 0.001);
          float cone = smoothstep(0.75, 0.94, dot(-ldir, uLampDir));
          float lampHit = uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * min(1.8, 7.2 / (2.2 + ld * ld * 0.22));
          light += vec3(1.0, 0.88, 0.68) * lampHit;

          // World-space view direction so specular never swims across faces when turning the camera!
          vec3 worldViewDir = normalize(cameraPosition - vWorldPos);
          float wet = pow(clamp(dot(n, normalize(vec3(0.25, 0.85, 0.45) + worldViewDir)), 0.0, 1.0), 26.0);
          float lampSpec = pow(clamp(dot(n, normalize(ldir + worldViewDir)), 0.0, 1.0), 28.0) * lampHit;
          vec3 col = base * light;
          // Muted dark viscous tar-ochre sheen (zero bright circular bulb glare!)
          col += vec3(0.18, 0.12, 0.06) * (wet * 0.16 + lampSpec * 0.18);
          col += vec3(0.14, 0.08, 0.04) * rim * (0.06 + uPulse * 0.14 + lampHit * 0.10);

          float fogF = 1.0 - exp(-pow(vDist * uFogDensity, 1.5));
          col = mix(col, uFogColor, clamp(fogF, 0.0, 0.88));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const assignDefaultTint = (g: THREE.BufferGeometry) => {
      if (!g.attributes.aTint) {
        const n = g.attributes.position.count;
        g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      }
      return g;
    };

    this.buildRoomShell(-3.8, -120, 4.4, 4.6, y0, h, brownSludgeMat, floorMat, brownSludgeMat);
    // Dim sickly ochre overhead bulb (no burnt-orange plastic flood!)
    this.l3Light = new THREE.PointLight(0xb89c74, 2.2, 7.6, 1.8);
    this.l3Light.position.set(-3.7, y0 + h - 0.34, -120);
    this.scene.add(this.l3Light);
    this.l3FillLight = new THREE.PointLight(0x4a3824, 0.85, 5.5, 1.85);
    this.l3FillLight.position.set(-4.6, y0 + 1.15, -120);
    this.scene.add(this.l3FillLight);

    // Sculpted 3D thick sagging living sludge curtains hugging all interior walls
    const makeSludgeCurtain = (width: number, height: number, seed: number): THREE.Mesh => {
      const geo = assignDefaultTint(new THREE.PlaneGeometry(width, height, 18, 12));
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const u = px / width + 0.5;
        const v = py / height + 0.5;
        const baseSlump = Math.pow(Math.max(0, 1.0 - v * 2.3), 2.0) * 0.28;
        const ceilSag = Math.pow(Math.max(0, (v - 0.72) / 0.28), 2.0) * 0.16;
        const cornerBulge = Math.pow(Math.max(0, Math.abs(u - 0.5) * 2.0 - 0.72) / 0.28, 2.0) * 0.16;
        const lobe1 = Math.sin(px * 2.7 + seed + Math.sin(py * 1.9 + seed) * 0.8) * 0.075;
        const lobe2 = Math.cos(py * 3.4 - px * 1.4 + seed * 1.7) * 0.05;
        const dripRib = Math.pow(0.5 + 0.5 * Math.sin(px * 6.2 + seed * 2.3), 2.2) * (0.05 + (1.0 - v) * 0.055);
        const edgeFade = Math.min(1, Math.min(u, 1 - u) * 14.0) * Math.min(1, Math.min(v, 1 - v) * 14.0);
        const thickness = 0.045 + (baseSlump + ceilSag + cornerBulge + Math.max(0, lobe1 + lobe2 + dripRib)) * (0.35 + 0.65 * edgeFade);
        pos.setZ(i, thickness);
      }
      geo.computeVertexNormals();
      return new THREE.Mesh(geo, this.l3SludgeMat!);
    };

    // Recessed back goo curtain (leaves center clear for sculpted Sludge_BackMass faces/ribs so zero planes slice through them!)
    const l3BackGoo = makeSludgeCurtain(4.45, h, 1.1);
    l3BackGoo.position.set(-5.94, y0 + h * 0.5, -120);
    l3BackGoo.rotation.y = Math.PI / 2;
    l3BackGoo.scale.z = 0.22;
    this.scene.add(l3BackGoo);

    const l3NorthGoo = makeSludgeCurtain(4.25, h, 3.7);
    l3NorthGoo.position.set(-3.8, y0 + h * 0.5, -122.17);
    this.scene.add(l3NorthGoo);

    const l3SouthGoo = makeSludgeCurtain(4.25, h, 6.4);
    l3SouthGoo.position.set(-3.8, y0 + h * 0.5, -117.83);
    l3SouthGoo.rotation.y = Math.PI;
    this.scene.add(l3SouthGoo);

    const l3EastNorthGoo = makeSludgeCurtain(1.55, h, 9.2);
    l3EastNorthGoo.position.set(-1.73, y0 + h * 0.5, -121.48);
    l3EastNorthGoo.rotation.y = -Math.PI / 2;
    this.scene.add(l3EastNorthGoo);
    const l3EastSouthGoo = makeSludgeCurtain(1.55, h, 11.8);
    l3EastSouthGoo.position.set(-1.73, y0 + h * 0.5, -118.52);
    l3EastSouthGoo.rotation.y = -Math.PI / 2;
    this.scene.add(l3EastSouthGoo);

    // Ceiling sagging living goo sheet
    const l3CeilGooGeo = assignDefaultTint(new THREE.PlaneGeometry(4.3, 4.45, 14, 14));
    l3CeilGooGeo.rotateX(Math.PI / 2);
    const l3CeilPos = l3CeilGooGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < l3CeilPos.count; i++) {
      const cx = l3CeilPos.getX(i);
      const cz = l3CeilPos.getZ(i);
      const sag =
        0.05 +
        Math.pow(0.5 + 0.5 * Math.sin(cx * 2.1 + 0.4) * Math.cos(cz * 2.3 - 0.8), 1.6) * 0.16 +
        Math.pow(0.5 + 0.5 * Math.sin(cx * 4.5 - cz * 3.8), 2.0) * 0.07;
      l3CeilPos.setY(i, -sag);
    }
    l3CeilGooGeo.computeVertexNormals();
    const l3CeilGoo = new THREE.Mesh(l3CeilGooGeo, this.l3SludgeMat!);
    l3CeilGoo.position.set(-3.8, y0 + h, -120);
    this.scene.add(l3CeilGoo);

    // Continuous undulating ankle-deep floor sludge tide slumping toward a clogged rusted center drain!
    const l3FloorGeo = assignDefaultTint(new THREE.PlaneGeometry(4.25, 4.45, 22, 22));
    l3FloorGeo.rotateX(-Math.PI / 2);
    const l3FloorPos = l3FloorGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < l3FloorPos.count; i++) {
      const fx = l3FloorPos.getX(i);
      const fz = l3FloorPos.getZ(i);
      const dDrain = Math.hypot(fx - 0.55, fz);
      const wallRise = Math.pow(Math.max(0, Math.abs(fx) / 2.12 - 0.55) / 0.45, 2.0) * 0.16 +
                       Math.pow(Math.max(0, Math.abs(fz) / 2.22 - 0.55) / 0.45, 2.0) * 0.16;
      const swell = Math.sin(fx * 2.8 + 0.7) * Math.cos(fz * 2.6 - 0.5) * 0.032 + Math.sin(fx * 5.2 - fz * 4.1) * 0.015;
      const dip = Math.exp(-(dDrain * dDrain) / 0.35) * 0.05;
      l3FloorPos.setY(i, Math.max(0.012, 0.068 + wallRise + swell - dip));
    }
    l3FloorGeo.computeVertexNormals();
    const l3FloorSludge = new THREE.Mesh(l3FloorGeo, this.l3SludgeMat!);
    l3FloorSludge.position.set(-3.8, y0, -120);
    this.scene.add(l3FloorSludge);

    // Clogged rusted floor drain grate in the middle of Room L-3
    const drainRim = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.32, 16), rustMat);
    drainRim.rotation.x = -Math.PI / 2;
    drainRim.position.set(-3.25, y0 + 0.025, -120.0);
    this.scene.add(drainRim);
    for (let b = -2; b <= 2; b++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.018, 0.024), ironMat);
      bar.position.set(-3.25, y0 + 0.026, -120.0 + b * 0.085);
      this.scene.add(bar);
    }

    // Half-submerged rusted metal desk/cot corner sinking at a sickening angle into the back-left sludge!
    const sunkFrame = new THREE.Group();
    sunkFrame.position.set(-5.05, y0 + 0.36, -118.55);
    sunkFrame.rotation.set(0.32, 0.42, -0.38);
    const sfTop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 0.62), rustMat);
    sunkFrame.add(sfTop);
    for (const lx of [-0.42, 0.42]) {
      for (const lz of [-0.26, 0.26]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.68, 0.05), ironMat);
        leg.position.set(lx, -0.34, lz);
        sunkFrame.add(leg);
      }
    }
    this.scene.add(sunkFrame);

    // Hanging viscous ceiling stalactites + animated falling amber droplets!
    const dripCoords: Array<[number, number, number, number]> = [
      [-5.1, -121.4, 0.58, 0.085],
      [-4.5, -119.2, 0.72, 0.095],
      [-3.8, -121.1, 0.50, 0.080],
      [-3.0, -118.7, 0.64, 0.090],
      [-5.2, -118.9, 0.46, 0.075],
      [-2.5, -121.3, 0.52, 0.082],
      [-4.1, -120.2, 0.80, 0.095],
      [-2.8, -119.6, 0.40, 0.070],
      [-4.9, -120.4, 0.62, 0.085],
    ];
    const dropGeo = new THREE.SphereGeometry(0.028, 7, 6);
    const dropMat = new THREE.MeshStandardMaterial({ color: 0x3b1b09, roughness: 0.42, metalness: 0.08 });
    dripCoords.forEach(([dx, dz, len, rad], idx) => {
      const stalk = new THREE.Mesh(assignDefaultTint(new THREE.ConeGeometry(rad, len, 9)), this.l3SludgeMat!);
      stalk.rotation.x = Math.PI;
      stalk.position.set(dx, y0 + h - len * 0.5 - 0.02, dz);
      this.scene.add(stalk);
      const drop = new THREE.Mesh(dropGeo, dropMat);
      drop.visible = false;
      drop.frustumCulled = false;
      this.scene.add(drop);
      this.l3SludgeDrops.push({
        mesh: drop,
        x: dx,
        z: dz,
        startY: y0 + h - len - 0.04,
        y: y0 + h - len - 0.04,
        vy: 0,
        wait: 0.3 + idx * 0.55,
        scale: 0.8 + (idx % 3) * 0.25,
      });
    });

    // Slowly swelling & popping gas bubbles across the thick floor sludge
    const bubbleGeo = new THREE.SphereGeometry(0.11, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const bubbleSpots: Array<[number, number, number]> = [
      [-3.32, -119.92, 0.95],
      [-3.18, -120.14, 0.72],
      [-4.45, -120.85, 1.10],
      [-4.85, -119.55, 0.88],
      [-3.85, -118.85, 0.92],
      [-2.65, -120.65, 0.76],
      [-4.12, -121.42, 1.05],
    ];
    bubbleSpots.forEach(([bx, bz, maxR], idx) => {
      const bm = new THREE.Mesh(bubbleGeo, dropMat);
      bm.position.set(bx, y0 + 0.052, bz);
      bm.frustumCulled = false;
      this.scene.add(bm);
      this.l3SludgeBubbles.push({ mesh: bm, phase: idx * 1.37, speed: 0.42 + (idx % 3) * 0.16, maxR });
    });

    // Load Blender-sculpted high-detail melted faces, ribs & drowning hands into Room L-3!
    // Collect meshes BEFORE reparenting so scene.add() never mutates sludgeGlb.children mid-traverse!
    void loadGLBModel('./models/blue_sludge_horror.glb', false)
      .then((sludgeGlb) => {
        const collected: THREE.Mesh[] = [];
        sludgeGlb.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) collected.push(m);
        });
        for (const m of collected) {
          m.frustumCulled = false;
          const src = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
          const n = m.geometry.attributes.position.count;
          const out = new Float32Array(n * 3).fill(1);
          if (src) {
            for (let i = 0; i < n; i++) {
              out[i * 3] = src.getX(i);
              out[i * 3 + 1] = src.getY(i);
              out[i * 3 + 2] = src.getZ(i);
            }
          }
          m.geometry.setAttribute('aTint', new THREE.BufferAttribute(out, 3));
          m.material = this.l3SludgeMat!;
          if (m.name.startsWith('Sludge_BackMass')) {
            m.position.set(-5.82, y0, -120.0);
            this.scene.add(m);
          } else if (m.name.startsWith('Sludge_FloorMound')) {
            m.position.set(-4.35, y0 + 0.04, -120.18);
            this.scene.add(m);
          }
        }
      })
      .catch(() => {});

    // --- ROOM R2 (Overhauled Door R-2 Horror: Sculpted Cadaver Arm + Crouched Pale Watcher Lunge!) ---
    this.buildRoomShell(3.8, -110, 4.4, 4.6, y0, h, wallMat, floorMat, ceilMat);
    this.r2Light = new THREE.PointLight(0xb2c8be, 3.2, 7.2, 1.75);
    this.r2Light.position.set(2.65, y0 + h - 0.55, -110.2);
    this.scene.add(this.r2Light);

    const cork = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 1.05, 1.55),
      new THREE.MeshStandardMaterial({ color: 0x4b3520, roughness: 0.94 })
    );
    cork.position.set(5.85, y0 + 1.55, -110.2);
    this.scene.add(cork);
    for (let k = 0; k < 5; k++) {
      const cp = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.3), paperMat);
      cp.rotation.y = -Math.PI / 2;
      cp.position.set(5.79, y0 + 1.35 + (k % 2) * 0.36, -110.75 + k * 0.28);
      cp.rotation.z = ((k % 3) - 1) * 0.09;
      this.scene.add(cp);
    }

    const r2Cereal = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.34), cerealMat);
    r2Cereal.position.set(2.82, y0 + 0.045, -109.68);
    r2Cereal.rotation.y = 0.62;
    this.scene.add(r2Cereal);

    const r2Pool = new THREE.Mesh(new THREE.CircleGeometry(0.95, 16), darkSmearMat);
    r2Pool.rotation.x = -Math.PI / 2;
    r2Pool.position.set(2.35, y0 + 0.012, -110.24);
    this.scene.add(r2Pool);

    // Sculpted cadaver arm positioned clear of the wider-opening (-1.25 rad) R-2 steel door slab!
    this.r2HandBasePos.set(2.82, y0 + 0.02, -110.42);
    this.r2HandGroup.position.copy(this.r2HandBasePos);
    this.r2HandGroup.rotation.y = -0.18;
    this.r2HandGroup.scale.setScalar(1.38);
    this.scene.add(this.r2HandGroup);

    // Custom high-contrast cadaver skin shader for blue_r2_arm.glb
    this.r2ArmMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.tex.paleSkin },
        uFogColor: { value: this.bunkerFogColor.clone() },
        uFogDensity: { value: 0.056 },
        uLampPos: worldFx.uLampPos,
        uLampDir: worldFx.uLampDir,
        uLamp: worldFx.uLamp,
      },
      vertexShader: `
        attribute vec3 aTint;
        varying vec2 vUv;
        varying vec3 vTint;
        varying vec3 vN;
        varying vec3 vWorldPos;
        varying float vDist;
        void main() {
          vUv = uv;
          vTint = length(aTint) > 0.001 ? aTint : vec3(1.0);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          vec4 mv = viewMatrix * wp;
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
          ${PS1_SNAP_GLSL}
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uLampPos;
        uniform vec3 uLampDir;
        uniform float uLamp;
        varying vec2 vUv;
        varying vec3 vTint;
        varying vec3 vN;
        varying vec3 vWorldPos;
        varying float vDist;
        void main() {
          vec3 n = normalize(vN);
          vec3 texLin = pow(max(texture2D(uMap, vUv).rgb, vec3(0.002)), vec3(1.9));
          vec3 base = texLin * vTint;
          float key = clamp(dot(n, normalize(vec3(-0.35, 0.85, 0.25))), 0.0, 1.0);
          vec3 light = vec3(0.16, 0.19, 0.20) + vec3(0.68, 0.76, 0.74) * (0.22 + key * 0.65);
          vec3 toLamp = uLampPos - vWorldPos;
          float ld = length(toLamp);
          vec3 ldir = toLamp / max(ld, 0.001);
          float cone = smoothstep(0.75, 0.94, dot(-ldir, uLampDir));
          float lampHit = uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * min(1.75, 7.0 / (2.0 + ld * ld * 0.25));
          light += vec3(1.0, 0.92, 0.78) * lampHit;
          vec3 col = base * light;
          float fogF = 1.0 - exp(-pow(vDist * uFogDensity, 1.5));
          col = mix(col, uFogColor, clamp(fogF, 0.0, 0.88));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    void loadGLBModel('./models/blue_r2_arm.glb', false)
      .then((armGlb) => {
        const collected: THREE.Mesh[] = [];
        armGlb.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) collected.push(m);
        });
        for (const m of collected) {
          m.frustumCulled = false;
          const std = m.material as THREE.MeshStandardMaterial | undefined;
          if (std?.map && this.r2ArmMat) {
            this.r2ArmMat.uniforms.uMap.value = std.map;
          }
          const src = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
          const n = m.geometry.attributes.position.count;
          const out = new Float32Array(n * 3).fill(1);
          if (src) {
            for (let i = 0; i < n; i++) {
              out[i * 3] = src.getX(i);
              out[i * 3 + 1] = src.getY(i);
              out[i * 3 + 2] = src.getZ(i);
            }
          }
          m.geometry.setAttribute('aTint', new THREE.BufferAttribute(out, 3));
          m.material = this.r2ArmMat!;
          this.r2HandGroup.add(m);
        }
      })
      .catch(() => {});

    // Crouched pale Watcher figure lurking in Room R-2's shadows -> hidden until R-2 actually opens!
    this.r2CrouchWatcher.position.set(3.65, y0 - 0.06, -110.52);
    this.r2CrouchWatcher.scale.set(1.0, 0.86, 1.0);
    this.r2CrouchWatcher.rotation.y = -Math.PI * 0.5;
    this.r2CrouchWatcher.visible = false;
    this.scene.add(this.r2CrouchWatcher);

    // --- DOOR 07 AT CORRIDOR END ---
    const endWallL = new THREE.Mesh(new THREE.BoxGeometry(1.1, h, 0.28), wallMat);
    endWallL.position.set(-1.12, y0 + h * 0.5, zEnd);
    this.scene.add(endWallL);
    const endWallR = new THREE.Mesh(new THREE.BoxGeometry(1.1, h, 0.28), wallMat);
    endWallR.position.set(1.12, y0 + h * 0.5, zEnd);
    this.scene.add(endWallR);
    const endWallTop = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.72, 0.28), wallMat);
    endWallTop.position.set(0, y0 + h - 0.36, zEnd);
    this.scene.add(endWallTop);

    const plate07 = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.22),
      new THREE.MeshStandardMaterial({ map: createDoorStencilTexture('07'), roughness: 0.85 })
    );
    plate07.position.set(0, y0 + 2.66, zEnd + 0.15);
    this.scene.add(plate07);

    const d7Void = new THREE.Mesh(new THREE.BoxGeometry(3.4, h, 3.2), voidMat);
    d7Void.position.set(0, y0 + h * 0.5, zEnd - 1.65);
    this.scene.add(d7Void);

    const d7Pivot = new THREE.Group();
    d7Pivot.position.set(-0.58, y0, zEnd);
    this.scene.add(d7Pivot);
    const d7Slab = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.36, 0.08), doorMat);
    d7Slab.position.set(0.58, 1.18, 0);
    d7Pivot.add(d7Slab);
    this.doors['D7'] = { pivot: d7Pivot, currentAngle: 0, targetAngle: 0, speed: 1.0 };

    // Door 07 peering figure: populated by a real sculpted `watcher_horror.glb` instance in build37Watchers()!
    this.door7Figure.position.set(0.50, y0, zEnd - 0.28);
    this.door7Figure.visible = false;
    this.scene.add(this.door7Figure);

    // Door 07 close-up scare: uncanny achromatic Watcher silhouette standing inches behind the crack
    const d7SilMat = new THREE.MeshBasicMaterial({ color: 0x050607 });
    const d7SilBodyPts = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.17, 0.02),
      new THREE.Vector2(0.18, 0.65),
      new THREE.Vector2(0.22, 1.38),
      new THREE.Vector2(0.12, 1.54),
      new THREE.Vector2(0.07, 1.64),
      new THREE.Vector2(0.01, 1.66),
    ];
    const d7SilBodyGeo = new THREE.LatheGeometry(d7SilBodyPts, 20);
    d7SilBodyGeo.scale(1.0, 1.0, 0.62);
    this.door7Silhouette.add(new THREE.Mesh(d7SilBodyGeo, d7SilMat));
    const d7SilHeadGeo = new THREE.SphereGeometry(0.125, 20, 16);
    d7SilHeadGeo.scale(0.82, 1.30, 0.90);
    const d7SilHead = new THREE.Mesh(d7SilHeadGeo, d7SilMat);
    d7SilHead.position.set(0, 1.76, 0.02);
    d7SilHead.rotation.z = 0.09;
    this.door7Silhouette.add(d7SilHead);
    this.door7Silhouette.position.set(0.26, y0, zEnd - 0.34);
    this.door7Silhouette.visible = false;
    this.scene.add(this.door7Silhouette);

    // Cold rim backlight inside Door 07 void so the silhouette pops sharply in the crack during reveal
    this.door7VoidLight = new THREE.PointLight(0x9ac0d8, 0, 5.5, 1.6);
    this.door7VoidLight.position.set(0.22, y0 + 1.75, zEnd - 1.15);
    this.scene.add(this.door7VoidLight);

    // Wet dark-brown sludge that seeps out underneath Door 07 right after it slams shut
    this.door7SludgePool = new THREE.Mesh(new THREE.CircleGeometry(0.95, 20), brownSludgeMat);
    this.door7SludgePool.rotation.x = -Math.PI / 2;
    this.door7SludgePool.position.set(0.0, y0 + 0.014, zEnd + 0.42);
    this.door7SludgePool.scale.set(0.12, 0.12, 0.12);
    this.door7SludgePool.visible = false;
    this.scene.add(this.door7SludgePool);

    // Toppled rusted retail shelving
    const shelfGroup = new THREE.Group();
    shelfGroup.position.set(-0.28, y0 + 0.62, zEnd + 0.52);
    shelfGroup.rotation.set(0.16, 0.18, -0.58);
    for (const sx of [-0.65, 0.65]) {
      for (const sz of [-0.22, 0.22]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.1, 0.05), rustMat);
        post.position.set(sx, 0, sz);
        shelfGroup.add(post);
      }
    }
    for (let k = -2; k <= 2; k++) {
      const tray = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.04, 0.46), ironMat);
      tray.position.set(0, k * 0.46, 0);
      shelfGroup.add(tray);
    }
    this.scene.add(shelfGroup);

    // --- BUNKER COLLIDERS ---
    const yMid = y0 + 1.5;
    this.bunkerColliders.push(makeBoxFromCenter(-1.65, yMid, -94.6, 0.3, h, 9.4));
    this.bunkerColliders.push(makeBoxFromCenter(-1.65, yMid, -110.0, 0.3, h, 18.6));
    this.bunkerColliders.push(makeBoxFromCenter(-1.65, yMid, -123.4, 0.3, h, 5.4));
    this.bunkerColliders.push(makeBoxFromCenter(1.65, yMid, zMid, 0.3, h, len + 0.5));
    this.bunkerColliders.push(makeBoxFromCenter(0, yMid, zEnd - 0.52, 3.4, h, 0.8));

    this.doorL1ColliderIdx = this.bunkerColliders.length;
    this.bunkerColliders.push(makeBoxFromCenter(-1.6, yMid, -100, 0.35, h, 1.3));
    this.doorL3ColliderIdx = this.bunkerColliders.length;
    this.bunkerColliders.push(makeBoxFromCenter(-1.6, yMid, -120, 0.35, h, 1.3));

    for (const rz of [-100, -120]) {
      this.bunkerColliders.push(makeBoxFromCenter(-6.0, yMid, rz, 0.3, h, 4.8));
      this.bunkerColliders.push(makeBoxFromCenter(-3.8, yMid, rz - 2.35, 4.6, h, 0.3));
      this.bunkerColliders.push(makeBoxFromCenter(-3.8, yMid, rz + 2.35, 4.6, h, 0.3));
    }
    // Solid prop colliders in L-1 (cot + crates) & L-3 (sunk metal frame) so player can't walk through furniture
    this.bunkerColliders.push(makeBoxFromCenter(-5.15, y0 + 0.4, -100.8, 1.15, 0.8, 2.05));
    this.bunkerColliders.push(makeBoxFromCenter(-3.78, y0 + 0.35, -98.42, 1.95, 0.7, 0.7));
    this.bunkerColliders.push(makeBoxFromCenter(-5.05, y0 + 0.4, -118.55, 1.0, 0.8, 0.7));
  }

  private buildRoomShell(
    cx: number,
    cz: number,
    w: number,
    d: number,
    y0: number,
    h: number,
    wallMat: THREE.Material,
    floorMat: THREE.Material,
    ceilMat: THREE.Material
  ): void {
    const fl = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), floorMat);
    fl.position.set(cx, y0 - 0.1, cz);
    this.scene.add(fl);
    const ce = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), ceilMat);
    ce.position.set(cx, y0 + h + 0.1, cz);
    this.scene.add(ce);
    const backX = cx < 0 ? cx - w * 0.5 : cx + w * 0.5;
    const wb = new THREE.Mesh(new THREE.BoxGeometry(0.24, h, d), wallMat);
    wb.position.set(backX, y0 + h * 0.5, cz);
    this.scene.add(wb);
    const wn = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.24), wallMat);
    wn.position.set(cx, y0 + h * 0.5, cz - d * 0.5);
    this.scene.add(wn);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.24), wallMat);
    ws.position.set(cx, y0 + h * 0.5, cz + d * 0.5);
    this.scene.add(ws);
  }

  /** Thirty-seven people who were not there on the way out. */
  private build37Watchers(): void {
    const watcherMat = createNightmareWatcherMaterial({
      instanced: false,
      rimStrength: 0.28,
      farFadeStart: 58.0,
      farFadeEnd: 138.0,
    });
    this.watcherMat = watcherMat;

    let seed = 3737;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 37; i++) {
      const row = Math.floor(i / 12);
      const col = (i % 12) - 5.5;
      const wx = col * (2.95 + row * 0.85) + (rnd() - 0.5) * 1.9;
      const jitterZ = rnd() * 3.6;
      // Place Row 0 at z = -54..-57.6 (12-16m behind the z=-40..-44 bend trigger — eerie framing, zero unfair instant grab!)
      const wz = -54 - row * 4.6 - jitterZ;
      const wy = blueCanonTerrainHeight(wx, wz);
      const sc = 0.90 + rnd() * 0.20;

      const fig = new THREE.Group();
      fig.position.set(wx, wy - 0.05, wz);
      fig.rotation.y = Math.atan2(-wx, -40 - wz);
      fig.scale.set(sc * (0.94 + rnd() * 0.14), sc, sc);

      const baseHeadPitch = 0.06 + (rnd() - 0.5) * 0.08;
      const baseHeadRoll = (rnd() - 0.5) * 0.24;
      const head: THREE.Object3D = new THREE.Object3D();

      this.watchersGroup.add(fig);
      this.watcherFigures.push({
        group: fig,
        head,
        row,
        baseX: wx,
        jitterZ,
        baseHeadPitch,
        baseHeadRoll,
        turnSpeed: 3.0 + rnd() * 2.4,
      });
    }

    this.watchersGroup.visible = false;
    this.scene.add(this.watchersGroup);

    void loadAllWatcherProtos()
      .then((protos) => {
        this.watcherFigures.forEach((w, i) => {
          const rig = instantiateWatcherHorror(protos[watcherKindFor(i)], watcherMat);
          w.group.add(rig.group);
          w.head = rig.head;
          w.armL = rig.armL;
          w.armR = rig.armR;
          w.head.rotation.set(w.baseHeadPitch, 0, w.baseHeadRoll);
        });
        this.door7Silhouette.clear();
        const d7Rig = instantiateWatcherHorror(protos.man, watcherMat);
        d7Rig.head.rotation.z = 0.14;
        this.door7Silhouette.add(d7Rig.group);

        // Replace primitive Door 07 peering figure with a real sculpted watcher_horror.glb instance!
        this.door7Figure.clear();
        const d7PeerRig = instantiateWatcherHorror(protos.man, watcherMat);
        d7PeerRig.group.position.set(0.08, -0.02, 0.0);
        d7PeerRig.group.rotation.set(0.05, -0.18, -0.10);
        d7PeerRig.head.rotation.set(0.04, 0.14, -0.22);
        this.door7Figure.add(d7PeerRig.group);

        // Populate Room R-2's crouched pale lurking figure!
        this.r2CrouchWatcher.clear();
        const r2Rig = instantiateWatcherHorror(protos.woman, watcherMat);
        r2Rig.group.rotation.x = 0.32;
        r2Rig.head.rotation.set(-0.24, 0, 0.36);
        r2Rig.armL.rotation.set(-0.85, 0, -0.18);
        r2Rig.armR.rotation.set(-0.85, 0, 0.18);
        this.r2WatcherHead = r2Rig.head;
        this.r2CrouchWatcher.add(r2Rig.group);
      })
      .catch(() => {});
  }

  /**
   * Monumental, smooth, non-polygonal mist-shrouded Unclean colossus:
   * - High-segment organic sculpted smooth torso, hunched shoulders, short stubby arms, and
   *   completely blank featureless oval head (ZERO flatShading!).
   * - Custom Mist-Shroud Shader heavily dissolves it into the cerulean horizon fog so it is
   *   barely discernible and hauntingly colossal instead of an overly bright statue.
   * - Motionless while observed; its featureless head silently tracks your position, and it
   *   advances closer ONLY when unseen or during a 0.28s VHS tape dropout!
   */
  private buildWatchingColossus(): void {
    // Dark bruised-charcoal mist-shroud material (NEVER looks bright/white in cerulean haze!)
    this.giantShaderMat = createHorrorUncleanMistMaterial(
      this.surfaceFogColor,
      0.0,
      new THREE.Color(0.015, 0.017, 0.022)
    );
    this.giantShaderMat.uniforms.uMistScale.value = 0.0155;

    const viscMat = new THREE.MeshStandardMaterial({
      color: 0x160a06,
      roughness: 0.22,
      metalness: 0.06,
    });

    const gyInit = blueCanonTerrainHeight(18, -90);
    this.giantPos.set(18, gyInit, -90);
    this.remoteGiantTargetPos.set(18, gyInit, -90);
    this.giantGroup.position.set(18, gyInit - 1.4, -90);
    this.giantGroup.visible = false;
    this.scene.add(this.giantGroup);

    // Load the SINGLE UNIFIED `unclean_giant.glb` reused across Blue, Green, and Violet!
    void loadUncleanGiantProto()
      .then((proto) => {
        if (!this.giantShaderMat) return;
        this.giantGroup.clear();
        this.giantHitMeshes = [];

        const rig = instantiateUncleanGiant(proto, this.giantShaderMat, viscMat, this.surfaceFogColor, {
          facePlusZ: true,
        });
        // Towering ~27.8m colossal scale — overwhelmingly huge yet keeps skull & shoulders cleanly framed in FOV!
        rig.root.scale.setScalar(1.38);
        // Pose arms hanging/hunched forward menacingly down into the rolling fog
        if (rig.armLU) rig.armLU.rotation.set(-0.55, 0.14, 0.08);
        if (rig.armLF) rig.armLF.rotation.set(-0.32, 0, 0);
        if (rig.armRU) rig.armRU.rotation.set(-0.52, -0.14, -0.08);
        if (rig.armRF) rig.armRF.rotation.set(-0.30, 0, 0);

        this.giantRig = rig;
        this.giantHitMeshes = rig.hitMeshes;
        this.giantGroup.add(rig.root);
      })
      .catch(() => {});
  }

  public isAimingAtGiant(camera: THREE.Camera): boolean {
    if (!this.giantActive || this.giantKilledPlayer) return false;
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camDir);

    const headWorld = this.getGiantHeadWorldPosition();
    const torsoWorld = this.giantGroup.position.clone().add(new THREE.Vector3(0, 15.0, 0));
    const toHead = headWorld.sub(camPos);
    const toTorso = torsoWorld.sub(camPos);
    const dist = Math.min(toHead.length(), toTorso.length());
    if (dist > 165) return false;
    const dot = Math.max(toHead.normalize().dot(camDir), toTorso.normalize().dot(camDir));
    return dot >= 0.88;
  }

  /**
   * Player fires the canon 5-shot .38 revolver at the watching Giant:
   * Leaves dark scarred craters across its featureless face, sprays dark ichor,
   * shatters gaze-lock paralysis, and triggers a violent recoil stagger!
   */
  public fireAtGiant(camera: THREE.Camera, applyLocally = true, shooterPos?: THREE.Vector3): boolean {
    if (!this.giantActive) return false;
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camDir);

    const raycaster = new THREE.Raycaster(camPos, camDir, 1.0, 200.0);
    const hits = raycaster.intersectObjects(this.giantHitMeshes, false);

    if (hits.length === 0 && !this.isAimingAtGiant(camera)) {
      return false;
    }

    if (applyLocally) {
      this.recordGiantShotHit(shooterPos ?? camPos);
    }
    return true;
  }

  /**
   * Escalate all 37 Watchers closer toward the target player from ANY direction whenever the Giant advances.
   */
  private escalateWatchersToward(targetPos: THREE.Vector3, giantDist: number): void {
    if (!this.watchersGroup.visible) return;
    const stepFrac = THREE.MathUtils.clamp(0.24 + (50.0 - giantDist) * 0.004, 0.22, 0.42);
    for (const w of this.watcherFigures) {
      const dx = targetPos.x - w.group.position.x;
      const dz = targetPos.z - w.group.position.z;
      const d = Math.hypot(dx, dz);
      if (d <= 2.4) continue;
      const move = Math.min(d - 2.2, Math.max(2.4, d * stepFrac));
      const nx = w.group.position.x + (dx / d) * move;
      const nz = w.group.position.z + (dz / d) * move;
      // Never clip physically into the exit mirror plane itself
      if (Math.hypot(nx, nz - 2.6) < 3.4) continue;
      const nextY = blueCanonTerrainHeight(nx, nz) - 0.05;
      w.group.position.set(nx, nextY, nz);
    }
  }

  /**
   * Relocates the Giant proportionally closer directly toward WHERE THE TARGET PLAYER IS
   * (from any direction across the plains, never camping on the portal!).
   */
  private relocateGiantCloser(
    targetPos: THREE.Vector3,
    targetDir: THREE.Vector3,
    snapLocalFace: boolean
  ): number {
    this.giantAdvanceStep++;
    // Only protect the immediate mirror contact threshold (< 2.4m) so you can step through cleanly
    const distToPortal = Math.hypot(targetPos.x, targetPos.z - 2.6);
    if (distToPortal < 2.4) {
      return Math.hypot(targetPos.x - this.giantPos.x, targetPos.z - this.giantPos.z);
    }

    const toPlayer = new THREE.Vector3(targetPos.x - this.giantPos.x, 0, targetPos.z - this.giantPos.z);
    const dist = toPlayer.length();

    // Final stage: already looming within close kill threshold (<= 10.5m) -> let snap-kill fire!
    if (dist <= 10.5) {
      return -1;
    }

    // Fixed world-space stride (18m toward the player) instead of player-relative instant-kill snaps!
    const step = Math.min(18.0, Math.max(0, dist - 10.2));
    if (step > 1.0) {
      toPlayer.normalize();
      let nextX = this.giantPos.x + toPlayer.x * step;
      let nextZ = this.giantPos.z + toPlayer.z * step;

      // Only gently deflect around the mirror glass itself (4.5m radius) so it never clips through the rift,
      // while freely pursuing the player in ANY direction (North, South, East, West)!
      const portalDx = nextX;
      const portalDz = nextZ - 2.6;
      const portalDist = Math.hypot(portalDx, portalDz);
      if (portalDist < 4.5) {
        const pushScale = 4.5 / Math.max(0.1, portalDist);
        nextX = portalDx * pushScale;
        nextZ = 2.6 + portalDz * pushScale;
      }

      this.giantPos.x = nextX;
      this.giantPos.z = nextZ;
      const gy = blueCanonTerrainHeight(this.giantPos.x, this.giantPos.z);
      this.giantGroup.position.set(this.giantPos.x, gy - 1.4, this.giantPos.z);
      if (this.giantShaderMat) this.giantShaderMat.uniforms.uGroundY.value = gy;
      const bodyYaw = Math.atan2(targetPos.x - this.giantPos.x, targetPos.z - this.giantPos.z);
      this.giantAuthoritativeYaw = bodyYaw;
      this.giantGroup.rotation.y = bodyYaw;
    }
    const newDist = Math.hypot(targetPos.x - this.giantPos.x, targetPos.z - this.giantPos.z);
    this.escalateWatchersToward(targetPos, newDist);
    if (newDist <= 24.0 && !this.giantCloseWarned) {
      this.giantCloseWarned = true;
      this.cb.onGiantLoomClose();
    }
    return newDist;
  }

  /**
   * Positions the Giant's colossal smooth featureless face inches in front of the player's lens
   * during the VHS dropout snap-kill so it fills the entire screen!
   */
  private snapGiantInFrontOfFace(playerPos: THREE.Vector3, camera: THREE.Camera): void {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    this.snapGiantInFrontOfFaceDir(playerPos, fwd);
  }

  private snapGiantInFrontOfFaceDir(playerPos: THREE.Vector3, dir: THREE.Vector3): void {
    this.giantKilledPlayer = true;
    const fwd = dir.clone();
    fwd.y = 0;
    if (fwd.lengthSq() < 0.001) fwd.set(0, 0, -1);
    fwd.normalize();

    const gx = playerPos.x + fwd.x * 18.5;
    const gz = playerPos.z + fwd.z * 18.5;
    const eyeY = playerPos.y + 1.56;
    this.giantGroup.position.set(gx, eyeY - 23.8, gz);
    this.giantGroup.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    if (this.giantRig?.head) {
      this.giantRig.head.rotation.set(0.08, 0, 0.06);
    }
    if (this.giantRig?.fogShroud) {
      this.giantRig.fogShroud.visible = false;
    }
    if (this.giantShaderMat) {
      this.giantShaderMat.uniforms.uGroundY.value = eyeY - 40.0;
      this.giantShaderMat.uniforms.uCloseKill.value = 1.0;
    }
  }

  private spawnClippingCrumble(): void {
    const count = 48;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = -3.38 + (Math.random() - 0.5) * 0.9;
      pos[i * 3 + 1] = BLUE_SHAFT_BOTTOM_Y + 1.52 + (Math.random() - 0.5) * 0.5;
      pos[i * 3 + 2] = -102.08 + (Math.random() - 0.5) * 0.14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xc2b698,
      size: 0.05,
      transparent: true,
      opacity: 0.85,
    });
    this.crumbleParticles = new THREE.Points(geo, mat);
    this.crumbleTimer = 2.4;
    this.scene.add(this.crumbleParticles);
  }

  public execDoorR1(): void {
    this.checkedDoors.add('R1');
    const item = this.interactables.find((i) => i.id === 'door_r1');
    if (item) item.label = 'LOCKED';
    this.cb.onLockedDoor('R1');
  }

  public execDoorR2Push(): void {
    if (this.r2HandState !== 'idle') return;
    this.checkedDoors.add('R2');
    this.r2BashCount++;
    const item = this.interactables.find((i) => i.id === 'door_r2');
    if (this.screechTriggered && this.r2BashCount >= 2) {
      this.doors['R2'].speed = 2.8;
      // Swing wider (-1.25 rad) so sculpted arm & crouched Watcher sit cleanly in the open doorway with zero slab clipping!
      this.doors['R2'].targetAngle = -1.25;
      this.r2HandState = 'watching';
      this.r2HandTimer = 0;
      this.r2BlinkDone = false;
      this.r2SlamBackTimer = -1;
      this.r2CrouchWatcher.visible = true;
    } else {
      this.doors['R2'].speed = 3.2;
      this.doors['R2'].targetAngle = -0.17;
      // On first push, something inside yanks Door R-2 violently back shut after 0.36s!
      this.r2SlamBackTimer = 0.36;
      if (item) {
        item.label = this.screechTriggered ? 'E · FORCE IT' : 'IT IS HELD SHUT';
      }
    }
    this.cb.onDoorR2Push(this.r2BashCount);
  }

  public execDoorR3(): void {
    this.checkedDoors.add('R3');
    const item = this.interactables.find((i) => i.id === 'door_r3');
    if (item) item.label = 'LOCKED';
    this.cb.onLockedDoor('R3');
  }

  public execDoorL3Open(): void {
    if (this.l3Opened) return;
    this.checkedDoors.add('L3');
    this.l3Opened = true;
    this.doors['L3'].targetAngle = 1.65;
    this.bunkerColliders[this.doorL3ColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
    this.cb.onDoorL3Open();
  }

  public execDoorL2(): void {
    this.checkedDoors.add('L2');
    const item = this.interactables.find((i) => i.id === 'door_l2');
    if (item) item.label = 'NO HANDLE';
    this.cb.onDoorL2Plugged();
  }

  public execDoorL1Unlock(): void {
    if (this.l1Unlocked) return;
    this.checkedDoors.add('L1');
    this.l1Unlocked = true;
    this.doors['L1'].speed = 2.0;
    this.doors['L1'].targetAngle = 1.55;
    this.cb.onDoorL1Unlock();
  }

  public execDoorL1Force(): void {
    if (!this.screechTriggered) return;
    const l1ForceItem = this.interactables.find((i) => i.id === 'door_l1_force');
    if (this.l1AutoCloseTimer !== null) {
      window.clearTimeout(this.l1AutoCloseTimer);
      this.l1AutoCloseTimer = null;
    }
    this.l1ForceAttempts++;
    if (this.l1ForceAttempts === 1 && !this.l1SlamPlayed) {
      this.doors['L1'].speed = 2.4;
      this.doors['L1'].targetAngle = 0.42;
      if (l1ForceItem) l1ForceItem.label = 'E · PUSH';
      this.cb.onDoorL1Resist(1);
    } else {
      // Allow re-forcing Door L-1 open even after it has slammed shut (prevents multiplayer trap!)
      this.l1SlammedBehind = false;
      this.doors['L1'].speed = 3.4;
      this.doors['L1'].targetAngle = 1.42;
      if (l1ForceItem) l1ForceItem.label = 'E · PUSH';
      this.cb.onDoorL1Resist(2);
      this.l1AutoCloseTimer = window.setTimeout(() => {
        this.l1AutoCloseTimer = null;
        if (!this.l1SlammedBehind) {
          this.doors['L1'].speed = 0.34;
          this.doors['L1'].targetAngle = 0.0;
        }
      }, 3200);
    }
  }

  public execDoorL1SlamBehind(): void {
    if (this.l1SlammedBehind) return;
    if (this.l1AutoCloseTimer !== null) {
      window.clearTimeout(this.l1AutoCloseTimer);
      this.l1AutoCloseTimer = null;
    }
    this.l1SlammedBehind = true;
    this.doors['L1'].speed = 5.5;
    this.doors['L1'].targetAngle = 0.0;
    if (!this.l1SlamPlayed) {
      this.l1SlamPlayed = true;
      this.cb.onDoorL1SlamBehind();
    }
  }

  public execClippingTaken(openModal: boolean): void {
    if (this.clippingTaken) return;
    this.clippingTaken = true;
    for (const m of this.clippingMeshes) m.visible = false;
    this.spawnClippingCrumble();
    if (openModal) {
      this.cb.onTakeClipping();
    }
  }

  public execDoor7Spotted(): void {
    if (this.door7State !== 'peering') return;
    this.door7State = 'spotted';
    this.door7SpotTimer = 0.85;
    this.cb.onDoor7Spotted();
  }

  public execDoor7Scare(): void {
    this.checkedDoors.add('D7');
    const d7Item = this.interactables.find((i) => i.id === 'door_07');
    if (this.door7ScarePhase === 'idle') {
      if (d7Item) d7Item.label = 'SEALED FROM INSIDE';
      this.startDoor7ScareSequence();
    } else {
      this.cb.onLockedDoor('D7');
    }
  }

  private dispatchOrExec(action: BlueActionType, localExec: () => void): void {
    if (this.cb.onNetworkAction) {
      this.cb.onNetworkAction(action);
    } else {
      localExec();
    }
  }

  private setupInteractables(): void {
    const y0 = BLUE_SHAFT_BOTTOM_Y;
    const holeY = blueCanonTerrainHeight(0, BLUE_HOLE_Z + 2.4);

    this.interactables.push({
      id: 'hole_descend',
      label: 'E · GO DOWN',
      position: new THREE.Vector3(0, holeY + 0.1, BLUE_HOLE_Z),
      size: [3.2, 1.4, 3.2],
      radius: 2.6,
      enabled: () => !this.returnPhaseActive,
      onInteract: () => this.cb.onDescendHole(),
    });

    this.interactables.push({
      id: 'entry_rift',
      label: 'E · GO HOME',
      position: new THREE.Vector3(0, blueCanonTerrainHeight(0, 2.6) + 1.38, 2.6),
      size: [1.8, 2.5, 0.7],
      radius: 2.8,
      enabled: () => this.returnPhaseActive,
      onInteract: () => this.cb.onReturnThroughRift(),
    });

    const r1Item: Interactable = {
      id: 'door_r1',
      label: 'E · TRY IT',
      position: new THREE.Vector3(1.58, y0 + 1.17, -100),
      size: [0.22, 2.34, 1.16],
      radius: 1.9,
      onInteract: () => this.dispatchOrExec('door_r1', () => this.execDoorR1()),
    };
    this.interactables.push(r1Item);

    const r2Item: Interactable = {
      id: 'door_r2',
      label: 'E · PUSH',
      position: new THREE.Vector3(1.58, y0 + 1.17, -110),
      size: [0.22, 2.34, 1.16],
      radius: 1.9,
      enabled: () => this.r2HandState === 'idle',
      onInteract: () => this.dispatchOrExec('door_r2_push', () => this.execDoorR2Push()),
    };
    this.interactables.push(r2Item);

    const r3Item: Interactable = {
      id: 'door_r3',
      label: 'E · TRY IT',
      position: new THREE.Vector3(1.58, y0 + 1.17, -120),
      size: [0.22, 2.34, 1.16],
      radius: 1.9,
      onInteract: () => this.dispatchOrExec('door_r3', () => this.execDoorR3()),
    };
    this.interactables.push(r3Item);

    this.interactables.push({
      id: 'door_l3',
      label: 'E · OPEN',
      position: new THREE.Vector3(-1.58, y0 + 1.17, -120),
      size: [0.22, 2.34, 1.16],
      radius: 1.9,
      enabled: () => !this.l3Opened,
      onInteract: () => this.dispatchOrExec('door_l3_open', () => this.execDoorL3Open()),
    });

    const l2Item: Interactable = {
      id: 'door_l2',
      label: 'E · LOOK',
      position: new THREE.Vector3(-1.58, y0 + 1.17, -110),
      size: [0.22, 2.34, 1.16],
      radius: 1.9,
      onInteract: () => this.dispatchOrExec('door_l2', () => this.execDoorL2()),
    };
    this.interactables.push(l2Item);

    this.interactables.push({
      id: 'door_l1',
      label: 'E · TURN THE KEY',
      position: new THREE.Vector3(-1.58, y0 + 1.17, -100),
      size: [0.22, 2.34, 1.16],
      radius: 1.9,
      enabled: () => !this.l1Unlocked,
      onInteract: () => this.dispatchOrExec('door_l1_unlock', () => this.execDoorL1Unlock()),
    });

    const l1ForceItem: Interactable = {
      id: 'door_l1_force',
      label: 'E · PUSH',
      // Fitted to Door L-1's slab so both trapped players inside L-1 AND teammates in the corridor can force it open
      position: new THREE.Vector3(-1.58, y0 + 1.17, -100),
      size: [0.28, 2.34, 1.16],
      radius: 2.0,
      enabled: () =>
        this.screechTriggered &&
        this.doors['L1'].currentAngle < 0.72,
      onInteract: () => this.dispatchOrExec('door_l1_force', () => this.execDoorL1Force()),
    };
    this.interactables.push(l1ForceItem);

    this.interactables.push({
      id: 'l1_clipping',
      label: 'E · TAKE CLIPPINGS',
      position: new THREE.Vector3(-3.38, y0 + 1.52, -102.16),
      size: [1.05, 0.72, 0.14],
      radius: 1.85,
      enabled: () => this.l1Unlocked && !this.clippingTaken,
      onInteract: () => this.dispatchOrExec('l1_clipping', () => this.execClippingTaken(true)),
    });

    this.interactables.push({
      id: 'l1_book',
      label: 'E · READ',
      position: new THREE.Vector3(-4.26, y0 + 0.50, -98.45),
      size: [0.34, 0.16, 0.40],
      radius: 1.95,
      enabled: () => this.l1Unlocked && !this.screechTriggered,
      onInteract: () => this.dispatchOrExec('l1_book_screech', () => this.triggerScreechEvent()),
    });

    const d7Item: Interactable = {
      id: 'door_07',
      label: 'E · LISTEN',
      position: new THREE.Vector3(0, y0 + 1.17, BLUE_CORRIDOR_END_Z),
      size: [1.16, 2.34, 0.24],
      radius: 2.05,
      enabled: () => this.door7ScarePhase === 'idle' || this.door7ScarePhase === 'done',
      onInteract: () => this.dispatchOrExec('door7_scare', () => this.execDoor7Scare()),
    };
    this.interactables.push(d7Item);

    this.interactables.push({
      id: 'shaft_cable_blocked',
      label: 'E · PULL THE CABLE',
      position: new THREE.Vector3(0, y0 + 1.35, BLUE_HOLE_Z + 0.1),
      size: [0.55, 2.6, 0.55],
      radius: 2.3,
      enabled: () => !this.returnPhaseActive && !this.areAllBunkerDoorsExplored(),
      onInteract: () => this.cb.onTryReturnTooEarly(),
    });
  }

  public triggerScreechEvent(): void {
    if (this.screechTriggered) return;
    this.screechTriggered = true;
    this.l1ScreechTimer = 3.6;

    const r2 = this.interactables.find((i) => i.id === 'door_r2');
    if (r2) r2.label = this.r2BashCount > 0 ? 'E · FORCE IT' : 'E · HIT IT';

    this.doors['L1'].speed = 0.28;
    this.doors['L1'].targetAngle = 0.0;

    // Positive rotation swings Door 07 INWARD into the dark void, completely clear of the toppled shelving!
    this.doors['D7'].currentAngle = 0.34;
    this.doors['D7'].targetAngle = 0.34;
    this.doors['D7'].pivot.rotation.y = 0.34;
    this.door7Figure.visible = true;
    this.door7State = 'peering';

    this.cb.onApproachBookTriggerScreech();
  }

  public activateReturnSurfaceState(): void {
    this.returnPhaseActive = true;
    // Immediately flatten the reeds so they are ALREADY pressed flat when the player emerges (no slow-mo droop!)
    this.reedFlatten = 1.0;
    this.reeds.flatten = 1.0;
    if (this.straightCable) this.straightCable.visible = false;
    this.angledCableGroup.visible = true;
    // Keep the 37 Watchers & Giant hidden while the player walks back over the empty plains;
    // they materialize silently behind the player's back once they reach the 90-degree cable bend!
    this.watchersGroup.visible = this.ambushStaged || this.watchersRevealed;
    if (this.entryRiftMesh) {
      (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uUrgent.value = 1.0;
    }
    if (this.grassMat) {
      this.grassMat.uniforms.uWindBoost.value = 1.75;
    }
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uThreat.value = 0.85;
  }

  /**
   * Silently place BOTH the 37 Watchers and the looming Giant behind the player's back
   * (out of sight!) so they are ALREADY standing motionless in the fog the moment you turn around!
   */
  public stageReturnAmbushBehindPlayer(playerPos?: THREE.Vector3): void {
    if (this.ambushStaged) return;
    this.ambushStaged = true;
    this.watchersGroup.visible = true;

    const px = playerPos?.x ?? 0;
    const pz = playerPos?.z ?? -40;
    // Looming ~50m behind the bend in the storm fog, framed right behind the 37 Watchers
    const gx = 18;
    const gz = Math.min(-88, pz - 40);
    const gy = blueCanonTerrainHeight(gx, gz);
    this.giantPos.set(gx, gy, gz);
    this.remoteGiantTargetPos.set(gx, gy, gz);
    this.giantGroup.position.set(gx, gy - 1.4, gz);
    if (this.giantShaderMat) {
      this.giantShaderMat.uniforms.uGroundY.value = gy;
      this.giantShaderMat.uniforms.uCloseKill.value = 0.0;
    }
    const startYaw = Math.atan2(px - gx, pz - gz);
    this.giantAuthoritativeYaw = startYaw;
    this.giantGroup.rotation.y = startYaw;
    this.remoteGiantTargetYaw = startYaw;
    this.giantGroup.visible = true;
    this.applyGiantPoseAndStagger(0, 0.22, 0);
  }

  public showWatchersImmediately(): void {
    // Only reveal the Watchers; do NOT mark ambushStaged so spawnWatchingColossus still places the Giant properly!
    this.watchersGroup.visible = true;
  }

  public triggerCableTwang(): void {
    this.cableTwangEnergy = 1.0;
  }

  /**
   * Place the monumental smooth Unclean far out in the thick cerulean haze watching you!
   * (Far enough to be eerie and half-dissolved in the fog—NOT overly bright or right in your face!)
   */
  private startDoor7ScareSequence(): void {
    if (this.door7ScarePhase !== 'idle') return;
    // If the earlier peering figure was still active, resolve it cleanly & still crack R-2 open
    if (this.door7State === 'peering' || this.door7State === 'spotted') {
      this.door7State = 'closed';
      this.door7Seen = true;
      this.door7Figure.visible = false;
      this.doors['R2'].speed = 0.65;
      this.doors['R2'].targetAngle = -0.14;
    }
    this.doors['D7'].speed = 3.0;
    this.doors['D7'].targetAngle = 0.0;
    this.door7ScarePhase = 'silence';
    this.door7ScareTimer = 0;
    this.door7KnocksDone = 0;
    this.cb.onDoor7ScareSilence();
  }

  public spawnWatchingColossus(playerPos?: THREE.Vector3): void {
    if (this.giantActive) return;
    // If already silently staged behind the player's back, preserve its exact position so there is ZERO pop-in!
    if (!this.ambushStaged) {
      this.stageReturnAmbushBehindPlayer(playerPos);
    }
    this.giantActive = true;
    this.giantKilledPlayer = false;
    this.giantStareTimer = 0;
    this.giantContinuousStare = 0;
    this.giantUnseenTimer = 0;
    this.playerStareTimers.clear();
    this.playerContinuousStare.clear();
    this.playerUnseenTimers.clear();
    this.giantCloseGraceTimer = 0;
    this.giantStaggerTimer = 0;
    this.giantCloseWarned = false;
    this.giantAdvanceStep = 0;
    this.giantKillCooldown = 0;
    this.killedTargetIds.clear();
    this.watcherCloseTimer = 0;
    this.watcherStaggerTimer = 0;
    this.watcherBlinkTimer = 2.8;
    this.giantHeadTilt = 0;
    this.giantHeadTiltTarget = 0;
    if (this.giantShaderMat) this.giantShaderMat.uniforms.uCloseKill.value = 0.0;
    this.giantGroup.visible = true;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    surfaceTargets?: SurfacePlayerTarget[],
    localPlayerId = 'local',
    allUndergroundPositions?: THREE.Vector3[]
  ): void {
    this.skyDome.position.copy(camera.position);
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsed;
    if (this.grassMat) {
      this.grassMat.uniforms.uTime.value = elapsed;
    }

    if (this.watcherMat) {
      this.watcherMat.uniforms.uTime.value = elapsed;
    }
    if (this.giantShaderMat) {
      this.giantShaderMat.uniforms.uTime.value = elapsed;
    }
    if (this.giantRig) {
      this.giantRig.fogShroudMat.uniforms.uTime.value = elapsed;
    }
    // Update dark ichor splatter droplets when giant is shot
    for (let i = this.giantIchorDrops.length - 1; i >= 0; i--) {
      const d = this.giantIchorDrops[i];
      d.life -= dt;
      d.vel.y -= 13.5 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        this.giantIchorDrops.splice(i, 1);
      }
    }
    this.playerSlowFactor = 1.0;
    if (this.dustPoints && this.dustBasePositions) {
      const isUnder = playerPos.y < -15;
      this.dustPoints.visible = isUnder;
      if (isUnder) {
        const pAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
        const arr = pAttr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = this.dustBasePositions[i];
          const by = this.dustBasePositions[i + 1];
          const bz = this.dustBasePositions[i + 2];
          arr[i] = bx + Math.sin(elapsed * 0.35 + i * 0.7) * 0.16;
          arr[i + 1] = by + Math.cos(elapsed * 0.28 + i * 1.1) * 0.12;
          arr[i + 2] = bz + Math.sin(elapsed * 0.31 + i * 1.3) * 0.16;
        }
        pAttr.needsUpdate = true;
      }
    }

    if (this.crumbleParticles && this.crumbleTimer > 0) {
      this.crumbleTimer -= dt;
      const pAttr = this.crumbleParticles.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pAttr.count; i++) {
        pAttr.setY(i, Math.max(BLUE_SHAFT_BOTTOM_Y + 0.02, pAttr.getY(i) - dt * (0.65 + (i % 5) * 0.12)));
        pAttr.setX(i, pAttr.getX(i) + Math.sin(elapsed * 5 + i) * dt * 0.12);
      }
      pAttr.needsUpdate = true;
      (this.crumbleParticles.material as THREE.PointsMaterial).opacity = Math.max(0, this.crumbleTimer / 2.4);
      if (this.crumbleTimer <= 0) {
        this.scene.remove(this.crumbleParticles);
        this.crumbleParticles = null;
      }
    }

    // Atmosphere depth transition (darker, denser storm fog on return climax!)
    const depthT = THREE.MathUtils.clamp((-1.0 - playerPos.y) / 14.0, 0, 1);
    const surfCol = this._surfScratch.copy(this.returnPhaseActive ? this.returnFogColor : this.surfaceFogColor);
    const bg = this._bgScratch.copy(surfCol).lerp(this.bunkerFogColor, depthT);
    (this.scene.background as THREE.Color).copy(bg);
    this.fog.color.copy(bg);
    // Outbound fog 0.0155 lets the distant gable barn loom in mist; return climax thickens to 0.022 storm dread!
    const surfaceFog = this.returnPhaseActive ? 0.022 : 0.0155;
    this.fog.density = THREE.MathUtils.lerp(surfaceFog, 0.056, depthT);
    this.reedFlatten = THREE.MathUtils.lerp(this.reedFlatten, this.returnPhaseActive ? 1 : 0, this.returnPhaseActive ? 1 : dt * 0.8);
    this.reeds.flatten = this.reedFlatten;
    this.reeds.update(elapsed, surfCol, surfaceFog);
    this.reeds.mesh.visible = depthT < 0.95;
    if (this.grassInst) this.grassInst.visible = depthT < 0.95;
    if (this.grassMat) {
      (this.grassMat.uniforms.uFogColor.value as THREE.Color).copy(surfCol);
      this.grassMat.uniforms.uFogDensity.value = surfaceFog;
    }
    ((this.skyDome.material as THREE.ShaderMaterial).uniforms.uFogColor.value as THREE.Color).copy(surfCol);
    if (this.giantShaderMat) (this.giantShaderMat.uniforms.uFogColor.value as THREE.Color).copy(surfCol);
    if (this.giantRig) (this.giantRig.fogShroudMat.uniforms.uFogColor.value as THREE.Color).copy(surfCol);
    this.hemi.intensity = THREE.MathUtils.lerp(this.returnPhaseActive ? 0.52 : 0.8, 0.04, depthT);
    this.sun.intensity = THREE.MathUtils.lerp(this.returnPhaseActive ? 0.45 : 0.7, 0.0, depthT);
    this.skyDome.visible = depthT < 0.85;

    if (this.entryRiftMesh) {
      (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsed;
    }
    if (this.entryRiftGlow) {
      this.entryRiftGlow.intensity = (this.returnPhaseActive ? 5.5 : 2.2) + Math.sin(elapsed * 3.1) * 0.7;
    }

    // Bunker fluorescent fixtures: dim during Door 07 peering/silence, and stay pitch-dark once blown out!
    const pullToDoor7 = this.door7State === 'peering' || this.door7State === 'spotted';
    const d7SilenceDim =
      this.door7ScarePhase === 'silence' || this.door7ScarePhase === 'knocks' || this.door7ScarePhase === 'reveal';
    for (const f of this.fixtures) {
      if (f.blown) {
        const on = f.relit ?? 0;
        f.light.intensity = f.baseIntensity * on;
        f.tubeMat.color.setHex(on > 0.35 ? 0xdaf0e6 : 0x0a0d0c);
        f.coneMat.uniforms.uOpacity.value = 0.045 * on;
        continue;
      }
      let mul = 1.0;
      if (f.unstable || this.l1ScreechTimer > 0) {
        const n = Math.sin(elapsed * 29.0 + f.seed) * Math.sin(elapsed * 13.7 + f.seed * 2.1);
        mul = n > 0.42 ? 0.18 : n > 0.15 ? 0.65 : 1.0;
      } else {
        mul = 0.96 + Math.sin(elapsed * 8.0 + f.seed) * 0.04;
      }
      if (pullToDoor7 && !f.isEndFixture) {
        mul *= 0.42;
      }
      if (d7SilenceDim) {
        mul *= f.isEndFixture ? 0.28 : 0.45;
      }
      f.light.intensity = f.baseIntensity * mul;
      f.tubeMat.color.setHex(mul < 0.35 ? 0x26322f : 0xdaf0e6);
      f.coneMat.uniforms.uOpacity.value = 0.085 * mul;
    }

    // Door 07 Scare Sequence: Dead Silence -> 3 Heavy Knocks -> Achromatic Silhouette Reveal -> Violent Slam + Sludge Seep + Corridor Lamp Blowout!
    if (this.door7ScarePhase === 'silence') {
      this.door7ScareTimer += dt;
      if (this.door7ScareTimer >= 0.9) {
        this.door7ScarePhase = 'knocks';
        this.door7ScareTimer = 0;
        this.door7KnocksDone = 0;
      }
    } else if (this.door7ScarePhase === 'knocks') {
      this.door7ScareTimer += dt;
      const knockTimes = [0.05, 0.78, 1.52];
      if (this.door7KnocksDone < 3 && this.door7ScareTimer >= knockTimes[this.door7KnocksDone]) {
        this.door7KnocksDone++;
        // Tiny physical rattle on Door 07 slab
        this.doors['D7'].pivot.rotation.y = -0.025;
        this.cb.onDoor7ScareKnock(
          this.door7KnocksDone,
          new THREE.Vector3(0, BLUE_SHAFT_BOTTOM_Y + 1.45, BLUE_CORRIDOR_END_Z)
        );
      }
      if (this.door7ScareTimer >= 2.15) {
        this.door7ScarePhase = 'reveal';
        this.door7ScareTimer = 0;
        this.doors['D7'].speed = 0.68;
        // Swing INWARD (+0.52 rad) into the dark void behind Door 07 so the Watcher silhouette is unmistakable!
        this.doors['D7'].targetAngle = 0.52;
        this.door7Silhouette.visible = true;
        if (this.watcherMat) this.watcherMat.uniforms.uExposure.value = 0.62;
        if (this.door7VoidLight) this.door7VoidLight.intensity = 3.2;
        this.cb.onDoor7ScareReveal();
      }
    } else if (this.door7ScarePhase === 'reveal') {
      this.door7ScareTimer += dt;
      // Subtle uncanny sway on the silhouette inches behind the crack
      this.door7Silhouette.rotation.y = Math.atan2(
        playerPos.x - this.door7Silhouette.position.x,
        playerPos.z - this.door7Silhouette.position.z
      );
      if (this.door7VoidLight) {
        this.door7VoidLight.intensity = 2.8 + Math.sin(elapsed * 21.0) * 0.6;
      }
      if (this.door7ScareTimer >= 1.55) {
        this.door7ScarePhase = 'slammed';
        this.door7ScareTimer = 0;
        this.doors['D7'].speed = 11.0;
        this.doors['D7'].targetAngle = 0.0;
        this.door7Silhouette.visible = false;
        if (this.watcherMat) this.watcherMat.uniforms.uExposure.value = 0.42;
        if (this.door7VoidLight) this.door7VoidLight.intensity = 0;
        if (this.l1Light) this.l1Light.intensity = 0;
        if (this.l3Light) this.l3Light.intensity = 0;
        if (this.l3FillLight) this.l3FillLight.intensity = 0;
        if (this.door7SludgePool) {
          this.door7SludgePool.visible = true;
          this.door7SludgeSpread = 0.14;
        }
        this.corridorBlackout = true;
        this.door7BlowNextIdx = this.fixtures.length - 1;
        this.door7BlowTimer = 0.12;
        this.cb.onDoor7ScareSlam();
      }
    } else if (this.door7ScarePhase === 'slammed') {
      // Cascading blowout of every corridor fluorescent lamp from Door 07 back toward the dirt tunnel!
      this.door7BlowTimer -= dt;
      if (this.door7BlowTimer <= 0 && this.door7BlowNextIdx >= 0) {
        const f = this.fixtures[this.door7BlowNextIdx];
        f.blown = true;
        const isLast = this.door7BlowNextIdx === 0;
        this.cb.onCorridorLampBlow(new THREE.Vector3(0, BLUE_SHAFT_BOTTOM_Y + 2.85, f.z), isLast);
        this.door7BlowNextIdx--;
        this.door7BlowTimer = 0.34;
        if (isLast) {
          this.door7ScarePhase = 'done';
        }
      }
    }

    // Smoothly ooze the wet brown sludge pool forward beneath Door 07 after it slams shut
    if (this.door7SludgePool && this.door7SludgePool.visible && this.door7SludgeSpread < 1.38) {
      this.door7SludgeSpread = Math.min(1.38, this.door7SludgeSpread + dt * 0.45);
      this.door7SludgePool.scale.set(this.door7SludgeSpread * 1.15, this.door7SludgeSpread, 1.0);
      this.door7SludgePool.position.z = BLUE_CORRIDOR_END_Z + 0.35 + this.door7SludgeSpread * 0.52;
    }

    if (this.l1Light && !this.corridorBlackout) {
      if (this.l1ScreechTimer > 0) {
        this.l1ScreechTimer = Math.max(0, this.l1ScreechTimer - dt);
        this.l1Light.intensity = Math.sin(elapsed * 47.0) > 0.65 ? 2.4 : 0.12;
      } else if (this.screechTriggered) {
        this.l1Light.intensity = Math.sin(elapsed * 19.0) * Math.cos(elapsed * 7.3) > 0.55 ? 0.35 : 1.25;
      }
    }

    // Smooth door swing animation + real dynamic L1 door collision
    for (const d of Object.values(this.doors)) {
      if (Math.abs(d.currentAngle - d.targetAngle) > 0.001) {
        const diff = d.targetAngle - d.currentAngle;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), d.speed * dt);
        d.currentAngle += step;
        d.pivot.rotation.y = d.currentAngle;
      }
    }

    const l1Angle = this.doors['L1'].currentAngle;
    const yMid = BLUE_SHAFT_BOTTOM_Y + 1.5;
    if (l1Angle < 0.62) {
      this.bunkerColliders[this.doorL1ColliderIdx] = makeBoxFromCenter(-1.6, yMid, -100, 0.35, 3.1, 1.3);
    } else {
      this.bunkerColliders[this.doorL1ColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
    }

    // Only slam L-1 behind once it was actually forced open AND zero players remain inside Room L-1
    const isInsideRoomL1 = (p: THREE.Vector3) =>
      p.y < -40 && p.x < -1.48 && Math.abs(p.z - -100) < 3.4;
    const anyPlayerInsideL1 =
      isInsideRoomL1(playerPos) ||
      (allUndergroundPositions ? allUndergroundPositions.some(isInsideRoomL1) : false);

    if (
      this.screechTriggered &&
      !this.l1SlammedBehind &&
      this.doors['L1'].currentAngle > 0.12 &&
      !anyPlayerInsideL1 &&
      playerPos.y < -40 &&
      playerPos.x > -1.25 &&
      Math.abs(playerPos.z - -100) < 4.5
    ) {
      this.dispatchOrExec('door_l1_slam_behind', () => this.execDoorL1SlamBehind());
    }

    if (
      this.clippingTaken &&
      !this.screechTriggered &&
      playerPos.y < -40 &&
      Math.hypot(playerPos.x - -4.26, playerPos.z - -98.45) < 1.05
    ) {
      this.dispatchOrExec('l1_book_screech', () => this.triggerScreechEvent());
    }

    // Door 07 silent gaze & close: only trigger once player is close enough to actually see it through fog!
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    if (this.door7State === 'peering' && playerPos.y < -40 && playerPos.x > -1.35 && playerPos.z < -112) {
      if (camDir.z < -0.64) {
        this.dispatchOrExec('door7_spotted', () => this.execDoor7Spotted());
      }
    } else if (this.door7State === 'spotted') {
      this.door7SpotTimer -= dt;
      if (this.door7SpotTimer <= 0) {
        this.door7State = 'closing';
        this.door7Seen = true;
        this.doors['D7'].speed = 0.52;
        this.doors['D7'].targetAngle = 0.0;
        // Subtly shift R-2 slightly ajar so light leaks out & guides player visually with ZERO narration needed!
        this.doors['R2'].speed = 0.65;
        this.doors['R2'].targetAngle = -0.14;
        this.cb.onDoor7SawAndClosed();
      }
    } else if (this.door7State === 'closing' && Math.abs(this.doors['D7'].currentAngle) < 0.04) {
      this.door7State = 'closed';
      this.door7Figure.visible = false;
    }

    // --- Room L3 Living Sludge Chamber animation, wading slowdown, ceiling drips, floor bubbles & heave ---
    if (this.l3SludgeMat) {
      this.l3SludgeMat.uniforms.uTime.value = elapsed;
      this.l3HeavePulse = Math.max(0, this.l3HeavePulse - dt * 0.55);
      this.l3SludgeMat.uniforms.uPulse.value = this.l3HeavePulse;
    }
    const inL3 = playerPos.y < -40 && playerPos.x < -1.85 && Math.abs(playerPos.z + 162.0) < 2.25;
    if (this.l3Light) {
      const dip = this.l3HeavePulse > 0.35 ? 0.15 : Math.sin(elapsed * 19.0) * Math.sin(elapsed * 7.7) > 0.68 ? 0.65 : 1.0;
      this.l3Light.intensity = 2.8 * dip;
    }
    if (this.l3FillLight) {
      this.l3FillLight.intensity = 1.45 + this.l3HeavePulse * 1.8 + Math.sin(elapsed * 2.2) * 0.25;
    }
    if (playerPos.y < -38 && this.l3Opened) {
      // Animate ceiling droplets dripping into floor sludge
      for (const d of this.l3SludgeDrops) {
        if (d.wait > 0) {
          d.wait -= dt;
          d.mesh.visible = false;
          continue;
        }
        if (!d.mesh.visible) {
          d.y = d.startY;
          d.vy = -0.25;
          d.mesh.visible = true;
        }
        d.vy -= 6.2 * dt;
        d.y += d.vy * dt;
        const stretch = THREE.MathUtils.clamp(1.0 + Math.abs(d.vy) * 0.45, 1.0, 2.5);
        d.mesh.position.set(d.x, Math.max(BLUE_SHAFT_BOTTOM_Y + 0.05, d.y), d.z);
        d.mesh.scale.set(d.scale * 0.72, d.scale * stretch, d.scale * 0.72);
        if (d.y <= BLUE_SHAFT_BOTTOM_Y + 0.06) {
          d.mesh.visible = false;
          d.wait = 0.8 + Math.random() * 2.4;
        }
      }
      // Animate floor gas bubbles swelling & popping
      for (const b of this.l3SludgeBubbles) {
        const cyc = (elapsed * b.speed + b.phase) % 1.0;
        if (cyc < 0.86) {
          const t = cyc / 0.86;
          const r = b.maxR * Math.sin(t * Math.PI * 0.5);
          b.mesh.visible = true;
          b.mesh.scale.set(r, r * (0.65 + t * 0.55), r);
        } else {
          b.mesh.visible = false;
        }
      }
    }
    if (inL3) {
      this.playerSlowFactor = Math.min(this.playerSlowFactor, 0.56);
      this.l3StepCooldown = Math.max(0, this.l3StepCooldown - dt);
      if (this.l3StepCooldown <= 0) {
        this.l3StepCooldown = 1.45;
        this.cb.onL3SludgeStep?.();
      }
      if (!this.l3HeaveTriggered && playerPos.x < -3.05) {
        this.l3HeaveTriggered = true;
        this.l3HeavePulse = 1.0;
        this.cb.onL3SludgeHeave?.();
      }
    }

    // Room R2 Overhauled Scare: door yank-back on 1st push -> sculpted arm + crouched pale Watcher blink-lunge -> violent drag & slam!
    if (this.r2SlamBackTimer > 0) {
      this.r2SlamBackTimer -= dt;
      if (this.r2SlamBackTimer <= 0 && this.r2HandState === 'idle') {
        this.doors['R2'].speed = 7.2;
        this.doors['R2'].targetAngle = 0.0;
      }
    }
    if (this.r2Light && this.r2HandState !== 'slammed') {
      if (this.r2HandState === 'twitching' && this.r2HandTimer > 0.36 && this.r2HandTimer < 0.52) {
        this.r2Light.intensity = 0.0; // Pitch-black blink frame right before Watcher & arm snap to the doorway!
      } else {
        const sputter = Math.sin(elapsed * 23.0) * Math.sin(elapsed * 9.1);
        this.r2Light.intensity = sputter > 0.55 ? 0.45 : 3.4;
      }
    }
    if (this.r2WatcherHead && this.r2HandState !== 'slammed') {
      this.r2WatcherHead.rotation.z = 0.34 + computeUncannyTwitch(elapsed, 11) * (this.r2HandState === 'lunge' ? 2.4 : 1.0);
    }

    if (this.r2HandState === 'watching') {
      const nearR2 = playerPos.y < -40 && Math.abs(playerPos.z - -110) < 3.2;
      if (nearR2 && camDir.x > 0.30) {
        this.r2HandTimer += dt;
      } else if (nearR2) {
        this.r2HandTimer += dt * 0.45;
      }
      // Subtle sickening tremor on the sculpted fingers
      this.r2HandGroup.position.x = this.r2HandBasePos.x + Math.sin(elapsed * 18.0) * 0.008;
      if (this.r2HandTimer >= 0.85) {
        this.r2HandState = 'twitching';
        this.r2HandTimer = 0;
        this.cb.onR2HandTwitch();
      }
    } else if (this.r2HandState === 'twitching') {
      this.r2HandTimer += dt;
      const t = this.r2HandTimer;
      // Sculpted arm crawls slowly forward across the concrete toward the threshold
      this.r2HandGroup.position.set(
        this.r2HandBasePos.x - t * 0.38 + Math.sin(t * 34.0) * 0.016,
        this.r2HandBasePos.y + Math.abs(Math.sin(t * 16.0)) * 0.025,
        this.r2HandBasePos.z + Math.cos(t * 24.0) * 0.014
      );
      this.r2HandGroup.rotation.z = Math.sin(t * 22.0) * 0.08;

      // Sync blink-lunge right at t = 0.36 when r2Light cuts out so the Watcher never glows grey during blackout!
      if (!this.r2BlinkDone && t >= 0.36) {
        this.r2BlinkDone = true;
        this.r2CrouchWatcher.position.set(2.14, BLUE_SHAFT_BOTTOM_Y - 0.04, -110.42);
        this.r2CrouchWatcher.rotation.y = Math.atan2(playerPos.x - 2.14, playerPos.z - -110.42);
        this.cb.onR2BlinkLunge?.();
      }
      if (t >= 0.52) {
        this.r2HandState = 'lunge';
        this.r2HandTimer = 0;
      }
    } else if (this.r2HandState === 'lunge') {
      this.r2HandTimer += dt;
      const p = Math.min(1, this.r2HandTimer / 0.42);
      // Arm shoots forward RIGHT across the threshold toward the player's boots while Watcher looms inches away!
      const lungeX = THREE.MathUtils.lerp(this.r2HandBasePos.x - 0.22, 1.88, 1 - (1 - p) * (1 - p));
      this.r2HandGroup.position.set(
        lungeX,
        this.r2HandBasePos.y + Math.sin(p * Math.PI) * 0.09,
        this.r2HandBasePos.z + 0.10 * p + Math.sin(elapsed * 42.0) * 0.018
      );
      this.r2HandGroup.rotation.z = -0.18 * p + Math.sin(elapsed * 38.0) * 0.10;
      this.r2CrouchWatcher.position.x = THREE.MathUtils.lerp(2.14, 1.98, p);
      if (this.r2HandTimer >= 0.52) {
        this.r2HandState = 'yanked';
        this.r2HandTimer = 0;
        this.r2ScareCompleted = true;
        if (this.r2Light) this.r2Light.intensity = 0;
        this.cb.onR2HandYankedAndSlam();
      }
    } else if (this.r2HandState === 'yanked') {
      this.r2HandTimer += dt;
      const p = Math.min(1, this.r2HandTimer / 0.28);
      // Violent drag of BOTH the pale Watcher and clawing arm back into the dark shadows!
      this.r2HandGroup.position.set(
        THREE.MathUtils.lerp(1.88, 4.45, p * p),
        this.r2HandBasePos.y + Math.sin(p * Math.PI) * 0.06,
        THREE.MathUtils.lerp(this.r2HandBasePos.z + 0.10, this.r2HandBasePos.z - 0.72, p)
      );
      this.r2CrouchWatcher.position.set(
        THREE.MathUtils.lerp(1.98, 4.75, p * p),
        BLUE_SHAFT_BOTTOM_Y - 0.14 - p * 0.22,
        THREE.MathUtils.lerp(-110.42, -111.15, p)
      );
      if (this.r2HandTimer >= 0.30) {
        this.r2HandState = 'slammed';
        this.r2CrouchWatcher.visible = false;
        this.doors['R2'].speed = 9.5;
        this.doors['R2'].targetAngle = 0.0;
      }
    }

    // Vibrating 90° cable TWANG
    if (this.cableTwangEnergy > 0.002 && this.angledEastCable) {
      this.cableTwangEnergy = Math.max(0, this.cableTwangEnergy - dt * 0.65);
      this.angledEastCable.position.y = Math.sin(elapsed * 52.0) * 0.24 * this.cableTwangEnergy;
      this.angledEastCable.position.z = Math.cos(elapsed * 47.0) * 0.18 * this.cableTwangEnergy;
    } else if (this.angledEastCable) {
      this.angledEastCable.position.set(0, 0, 0);
    }

    // 37 Watchers: always eerily turned toward the nearest living surface player, tracking continuously
    // (They escalate closer in lockstep with the Giant via escalateWatchersToward — never attacking on their own!)
    const rawSurfaceTargets: SurfacePlayerTarget[] =
      surfaceTargets && surfaceTargets.length > 0
        ? surfaceTargets
        : playerPos.y > -10
          ? [{ id: localPlayerId, pos: playerPos, camDir }]
          : [];
    // Filter out any player already killed in this climax so Giant & Watchers never double-kill the same victim!
    const activeSurfaceTargets = rawSurfaceTargets.filter((t) => !this.killedTargetIds.has(t.id));
    this.giantKillCooldown = Math.max(0, this.giantKillCooldown - dt);

    if (this.watchersGroup.visible && activeSurfaceTargets.length > 0) {
      this.watcherStaggerTimer = Math.max(0, this.watcherStaggerTimer - dt);
      let nearestWatcherDist = Infinity;
      let nearestWatcherPos = new THREE.Vector3();
      let nearestWatcherTargetId = localPlayerId;
      const canWatchersStep =
        this.giantActive && !this.giantKilledPlayer && this.watcherStaggerTimer <= 0 && this.giantKillCooldown <= 0;
      // Dead-still statues while observed — snap-step closer ONLY outside view cones on periodic beats (no roller-skating!)
      let doUnseenBlinkStep = false;
      if (canWatchersStep) {
        this.watcherBlinkTimer -= dt;
        if (this.watcherBlinkTimer <= 0) {
          this.watcherBlinkTimer = this.giantGazeLock > 0.25 ? 2.2 : 3.2;
          doUnseenBlinkStep = true;
        }
      }

      for (let wIdx = 0; wIdx < this.watcherFigures.length; wIdx++) {
        const w = this.watcherFigures[wIdx];
        let bestTarget = activeSurfaceTargets[0];
        let bestDistSq = Infinity;
        let seenByAny = false;
        for (const t of activeSurfaceTargets) {
          const dtx = w.group.position.x - t.pos.x;
          const dtz = w.group.position.z - t.pos.z;
          const dSq = dtx * dtx + dtz * dtz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestTarget = t;
          }
          if (dSq > 0.01) {
            const invD = 1 / Math.sqrt(dSq);
            const dot = (dtx * invD) * t.camDir.x + (dtz * invD) * t.camDir.z;
            if (dot > 0.35) seenByAny = true;
          }
        }
        const playerEyeY = bestTarget.pos.y + 1.56;
        const dx = bestTarget.pos.x - w.group.position.x;
        const dz = bestTarget.pos.z - w.group.position.z;
        let horizDist = Math.hypot(dx, dz);
        if (horizDist < 0.05) continue;

        // Snap-step closer ONLY when genuinely outside every player's view cone (never roller-skate while watched!)
        if (doUnseenBlinkStep && !seenByAny && horizDist > 1.25 && horizDist < 72.0) {
          const stepAmt = Math.min(horizDist - 1.2, 2.4 + ((wIdx * 17) % 9) * 0.22);
          const nx = w.group.position.x + (dx / horizDist) * stepAmt;
          const nz = w.group.position.z + (dz / horizDist) * stepAmt;
          if (Math.hypot(nx, nz - 2.6) > 3.2) {
            w.group.position.set(nx, blueCanonTerrainHeight(nx, nz) - 0.05, nz);
            horizDist = Math.hypot(bestTarget.pos.x - nx, bestTarget.pos.z - nz);
          }
        }

        if (horizDist < nearestWatcherDist) {
          nearestWatcherDist = horizDist;
          nearestWatcherPos.set(w.group.position.x, w.group.position.y + 1.62, w.group.position.z);
          nearestWatcherTargetId = bestTarget.id;
        }

        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - w.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        // Keep Watcher bodies dead-still statues while observed (no motorized turntable spin!); snap body only when unseen,
        // while their heads eerily crane & track you!
        let step = 0;
        if (!seenByAny) {
          step = diff * Math.min(1, dt * 8.0);
          w.group.rotation.y += step;
        }
        const remainingDiff = diff - step;
        const headLeadYaw = THREE.MathUtils.clamp(remainingDiff, -1.05, 1.05);
        const headWorldY = w.group.position.y + 1.71 * w.group.scale.y;
        const eyeDy = playerEyeY - headWorldY;
        const targetPitch =
          w.baseHeadPitch - THREE.MathUtils.clamp(Math.atan2(eyeDy, Math.max(1.2, horizDist)), -0.35, 0.35);

        const idxSeed = wIdx + 1;
        const twitch = computeUncannyTwitch(elapsed, idxSeed);
        w.head.rotation.x = THREE.MathUtils.lerp(w.head.rotation.x, targetPitch, Math.min(1, dt * 6.0));
        w.head.rotation.y = THREE.MathUtils.lerp(w.head.rotation.y, headLeadYaw, Math.min(1, dt * 8.0));
        w.head.rotation.z = w.baseHeadRoll + twitch;
        if (w.armL) w.armL.rotation.x = Math.sin(elapsed * 0.9 + idxSeed) * 0.04;
        if (w.armR) w.armR.rotation.x = -Math.sin(elapsed * 0.85 + idxSeed * 1.4) * 0.04;
      }

      // Watchers getting too close -> lethal grab kill ONE player at a time!
      if (canWatchersStep && !this.isNetworkClient) {
        if (nearestWatcherDist < 1.32) {
          this.killedTargetIds.add(nearestWatcherTargetId);
          this.giantKillCooldown = 3.2;
          this.watcherCloseTimer = 0;
          this.giantStareTimer = 0;
          this.giantContinuousStare = 0;
          this.playerStareTimers.delete(nearestWatcherTargetId);
          this.playerContinuousStare.delete(nearestWatcherTargetId);
          this.playerUnseenTimers.delete(nearestWatcherTargetId);
          this.cb.onWatchersKill?.(nearestWatcherTargetId, nearestWatcherPos);
        } else if (nearestWatcherDist < 2.05) {
          this.watcherCloseTimer += dt;
          if (this.watcherCloseTimer >= 0.68) {
            this.killedTargetIds.add(nearestWatcherTargetId);
            this.giantKillCooldown = 3.2;
            this.watcherCloseTimer = 0;
            this.giantStareTimer = 0;
            this.giantContinuousStare = 0;
            this.playerStareTimers.delete(nearestWatcherTargetId);
            this.playerContinuousStare.delete(nearestWatcherTargetId);
            this.playerUnseenTimers.delete(nearestWatcherTargetId);
            this.cb.onWatchersKill?.(nearestWatcherTargetId, nearestWatcherPos);
          }
        } else {
          this.watcherCloseTimer = Math.max(0, this.watcherCloseTimer - dt * 1.8);
        }
      }
    }

    // Auto-extract cleanly if player sprints straight into the open blue mirror rift!
    if (this.returnPhaseActive && !this.giantKilledPlayer && !this.killedTargetIds.has(localPlayerId) && playerPos.y > -10) {
      if (Math.hypot(playerPos.x, playerPos.z - 2.6) < 1.55) {
        this.cb.onReturnThroughRift();
        return;
      }
    }

    // Monumental Mist-Shrouded Watching Giant (Host-authoritative AI; Clients interpolate host state)
    let giantStareDread = 0;
    this.giantAimed = this.giantActive && !this.giantKilledPlayer ? this.isAimingAtGiant(camera) : false;
    this.giantStaggered = this.giantStaggerTimer > 0;
    if (!this.giantActive || this.giantKilledPlayer) {
      this.giantGazeLock = Math.max(0, this.giantGazeLock - dt * 4.0);
    }

    if (this.giantActive && !this.giantKilledPlayer && this.isNetworkClient) {
      this.giantPos.lerp(this.remoteGiantTargetPos, Math.min(1, dt * 10.0));
      const gy = blueCanonTerrainHeight(this.giantPos.x, this.giantPos.z);
      this.giantGroup.position.set(this.giantPos.x, gy - 1.4, this.giantPos.z);
      if (this.giantShaderMat) this.giantShaderMat.uniforms.uGroundY.value = gy;

      let yawDiff = this.remoteGiantTargetYaw - this.giantGroup.rotation.y;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.giantGroup.rotation.y += yawDiff * Math.min(1, dt * 8.0);
      this.giantCurrentHeadYaw = THREE.MathUtils.lerp(this.giantCurrentHeadYaw, this.remoteGiantTargetHeadYaw, dt * 8.0);
      this.giantHeadTilt = THREE.MathUtils.lerp(this.giantHeadTilt, this.giantHeadTiltTarget, dt * 2.0);
      this.giantHeadTiltTarget = THREE.MathUtils.lerp(this.giantHeadTiltTarget, 0, dt * 0.35);

      const horizDist = Math.hypot(this.giantPos.x - playerPos.x, this.giantPos.z - playerPos.z);
      const pitchDown = THREE.MathUtils.clamp((26.0 / Math.max(16.0, horizDist)) * 0.35, 0.05, 0.52);
      if (this.giantStaggerTimer > 0) {
        this.giantStaggerTimer = Math.max(0, this.giantStaggerTimer - dt);
        this.giantStareTimer = 0;
        this.giantGazeLock = 0;
      } else if (playerPos.y > -10) {
        const localToGiant = new THREE.Vector3(this.giantPos.x - playerPos.x, 14.0 - playerPos.y, this.giantPos.z - playerPos.z);
        const localLookDot = localToGiant.normalize().dot(camDir);
        const stareLimit = horizDist <= 22.0 ? 2.4 : 2.8;
        if (localLookDot > 0.50) {
          this.giantStareTimer = Math.min(stareLimit, this.giantStareTimer + dt);
          const rawLock = THREE.MathUtils.clamp((this.giantStareTimer - 0.55) / (stareLimit - 0.55), 0, 1);
          this.giantGazeLock = THREE.MathUtils.lerp(this.giantGazeLock, rawLock, 1 - Math.exp(-9 * dt));
        } else {
          this.giantStareTimer = Math.max(0, this.giantStareTimer - dt * 3.6);
          this.giantGazeLock = THREE.MathUtils.lerp(this.giantGazeLock, 0, 1 - Math.exp(-10 * dt));
        }
        this.playerSlowFactor = THREE.MathUtils.lerp(1.0, 0.38, Math.pow(this.giantGazeLock, 1.15));
        giantStareDread = this.giantGazeLock;
      }
      this.applyGiantPoseAndStagger(elapsed, pitchDown, giantStareDread);
    } else if (this.giantActive && !this.giantKilledPlayer && activeSurfaceTargets.length > 0) {
      // Pick closest living surface player as Giant's primary target
      let target = activeSurfaceTargets[0];
      let bestDistSq = Infinity;
      for (const t of activeSurfaceTargets) {
        const dSq = (t.pos.x - this.giantPos.x) ** 2 + (t.pos.z - this.giantPos.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          target = t;
        }
      }

      const lookDotFor = (t: SurfacePlayerTarget): number => {
        const v = new THREE.Vector3(this.giantPos.x - t.pos.x, 14.0 - t.pos.y, this.giantPos.z - t.pos.z);
        return v.normalize().dot(t.camDir);
      };
      const horizDist = Math.hypot(this.giantPos.x - target.pos.x, this.giantPos.z - target.pos.z);
      const lookDot = lookDotFor(target);

      // 1. Silent, eerie head-tracking: its colossal featureless face ALWAYS turns slowly to watch its target!
      const worldYawToPlayer = Math.atan2(target.pos.x - this.giantPos.x, target.pos.z - this.giantPos.z);
      let relYaw = worldYawToPlayer - this.giantGroup.rotation.y;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      relYaw = THREE.MathUtils.clamp(relYaw, -0.95, 0.95);
      this.giantCurrentHeadYaw = THREE.MathUtils.lerp(this.giantCurrentHeadYaw, relYaw, dt * 1.4);

      const subtleTilt = lookDot > 0.50 ? Math.sin(elapsed * 0.45) * 0.085 : 0;
      this.giantHeadTilt = THREE.MathUtils.lerp(this.giantHeadTilt, this.giantHeadTiltTarget + subtleTilt, dt * 2.2);
      this.giantHeadTiltTarget = THREE.MathUtils.lerp(this.giantHeadTiltTarget, 0, dt * 0.45);

      const pitchDown = THREE.MathUtils.clamp((26.0 / Math.max(16.0, horizDist)) * 0.35, 0.05, 0.52);

      const commitGiantKill = (victim: SurfacePlayerTarget, reason: 'giant_stare' | 'giant_close') => {
        this.killedTargetIds.add(victim.id);
        this.giantKillCooldown = 3.2;
        this.giantStareTimer = 0;
        this.giantContinuousStare = 0;
        this.giantUnseenTimer = 0;
        this.giantCloseGraceTimer = 0;
        this.playerStareTimers.delete(victim.id);
        this.playerContinuousStare.delete(victim.id);
        this.playerUnseenTimers.delete(victim.id);
        this.watcherCloseTimer = 0;
        if (victim.id === localPlayerId) {
          this.snapGiantInFrontOfFaceDir(victim.pos, victim.camDir);
        }
        this.cb.onGiantSnapKill(victim.id, reason);
      };

      // Close-proximity kill with 10.5m threshold + 0.6s looming grace window (never unfair instant snap!)
      const inCloseRange =
        this.giantKillCooldown <= 0 &&
        this.giantStaggerTimer <= 0 &&
        horizDist <= 10.5 &&
        Math.hypot(target.pos.x, target.pos.z - 2.6) > 2.4;

      if (inCloseRange) {
        this.giantCloseGraceTimer += dt;
        giantStareDread = Math.max(giantStareDread, THREE.MathUtils.clamp(this.giantCloseGraceTimer / 0.6, 0.5, 1));
        if (this.giantCloseGraceTimer >= 0.6) {
          commitGiantKill(target, 'giant_close');
        }
      } else {
        this.giantCloseGraceTimer = Math.max(0, this.giantCloseGraceTimer - dt * 2.0);
      }

      if (this.giantKillCooldown > 0) {
        this.giantGazeLock = THREE.MathUtils.lerp(this.giantGazeLock, 0, 1 - Math.exp(-8 * dt));
      } else if (this.giantStaggerTimer > 0) {
        this.giantStaggerTimer = Math.max(0, this.giantStaggerTimer - dt);
        this.giantStareTimer = 0;
        this.giantContinuousStare = 0;
        this.playerStareTimers.clear();
        this.playerContinuousStare.clear();
        this.playerUnseenTimers.clear();
        this.giantGazeLock = THREE.MathUtils.lerp(this.giantGazeLock, 0, 1 - Math.exp(-12 * dt));
        this.playerSlowFactor = 1.0;
      } else if (!inCloseRange) {
        // Track stareTimer, continuousStare, and unseenTimer PER PLAYER ID so co-op teammates never instakill each other!
        let killedThisFrame = false;
        for (const t of activeSurfaceTargets) {
          const tDist = Math.hypot(this.giantPos.x - t.pos.x, this.giantPos.z - t.pos.z);
          const tDot = lookDotFor(t);
          let st = this.playerStareTimers.get(t.id) ?? 0;
          let cs = this.playerContinuousStare.get(t.id) ?? 0;
          let un = this.playerUnseenTimers.get(t.id) ?? 0;

          if (tDot < 0.28) {
            st = Math.max(0, st - dt * 3.8);
            cs = Math.max(0, cs - dt * 2.5);
            un += dt;
          } else if (tDot > 0.48) {
            un = Math.min(0, un);
            st += dt;
            cs += dt;
          } else {
            // Diagonal glance (0.28..0.48): breaks stare paralysis and does NOT advance unseenTimer!
            st = Math.max(0, st - dt * 2.4);
            cs = Math.max(0, cs - dt * 1.4);
            un = Math.max(0, un - dt * 0.4);
          }

          this.playerStareTimers.set(t.id, st);
          this.playerContinuousStare.set(t.id, cs);
          this.playerUnseenTimers.set(t.id, un);

          const stareLimit = tDist <= 28.0 ? 2.1 : 2.5;
          const lethalStareLimit = tDist <= 34.0 ? 2.8 : 3.6;

          if (t.id === localPlayerId) {
            const rawLock = tDot > 0.48 ? THREE.MathUtils.clamp((cs - 0.35) / (lethalStareLimit - 0.35), 0, 1) : 0;
            this.giantGazeLock = THREE.MathUtils.lerp(this.giantGazeLock, rawLock, 1 - Math.exp(-(tDot > 0.48 ? 9 : 10) * dt));
            giantStareDread = Math.max(giantStareDread, this.giantGazeLock);
            this.playerSlowFactor = THREE.MathUtils.lerp(1.0, 0.38, Math.pow(this.giantGazeLock, 1.1));
          }

          if (!killedThisFrame && tDot > 0.48) {
            if (cs >= lethalStareLimit && tDist <= 24.0) {
              commitGiantKill(t, 'giant_stare');
              killedThisFrame = true;
            } else if (st >= stareLimit) {
              this.playerStareTimers.set(t.id, 0);
              this.playerContinuousStare.set(t.id, Math.max(0, cs - 1.45));
              const newDist = this.relocateGiantCloser(t.pos, t.camDir, t.id === localPlayerId);
              if (newDist < 0) {
                commitGiantKill(t, 'giant_stare');
                killedThisFrame = true;
              } else {
                this.cb.onGiantStareDropout(newDist);
              }
            }
          }
        }

        // Unseen advance (3.6s limit) only fires when primary target has been looking away AND no teammate is watching!
        if (!killedThisFrame) {
          const anyWatching = activeSurfaceTargets.some((t) => lookDotFor(t) >= 0.28);
          const targetUnseen = this.playerUnseenTimers.get(target.id) ?? 0;
          this.giantUnseenTimer = targetUnseen;
          if (!anyWatching && targetUnseen >= 3.6) {
            this.playerUnseenTimers.set(target.id, 0);
            this.giantUnseenTimer = 0;
            const newDist = this.relocateGiantCloser(target.pos, target.camDir, target.id === localPlayerId);
            if (newDist < 0) {
              commitGiantKill(target, 'giant_close');
            } else {
              this.cb.onGiantUnseenAdvance(newDist);
            }
          }
        }
      }
      this.applyGiantPoseAndStagger(elapsed, pitchDown, giantStareDread);
    } else if (this.giantActive && this.giantKilledPlayer) {
      this.giantGazeLock = 1.0;
      this.applyGiantPoseAndStagger(elapsed, 0.56, 1.0);
    } else if (this.ambushStaged && !this.giantActive && this.giantGroup.visible) {
      // Silently standing motionless behind the player's back waiting for them to turn around
      const horizDist = Math.hypot(this.giantPos.x - playerPos.x, this.giantPos.z - playerPos.z);
      const pitchDown = THREE.MathUtils.clamp((26.0 / Math.max(16.0, horizDist)) * 0.35, 0.05, 0.45);
      this.applyGiantPoseAndStagger(elapsed, pitchDown, 0);
    }

    // Continuous ambient dread level (0..1)
    let targetDread = 0.04;
    if (playerPos.y < -10) {
      targetDread = this.corridorBlackout ? 0.68 : 0.22;
      if (this.screechTriggered) targetDread = Math.max(targetDread, 0.52);
      if (
        this.door7State === 'spotted' ||
        this.door7ScarePhase === 'knocks' ||
        this.door7ScarePhase === 'reveal' ||
        this.door7ScarePhase === 'slammed' ||
        this.r2HandState === 'twitching' ||
        this.r2HandState === 'lunge' ||
        this.r2HandState === 'yanked'
      ) {
        targetDread = 0.96;
      }
    } else if (this.returnPhaseActive) {
      targetDread = this.watchersRevealed ? 0.58 : 0.30;
      if (this.giantKilledPlayer) {
        targetDread = 1.0;
      } else if (this.giantActive) {
        const dGiant = Math.hypot(this.giantPos.x - playerPos.x, this.giantPos.z - playerPos.z);
        const proxDread = THREE.MathUtils.clamp(0.55 + (1.0 - dGiant / 110.0) * 0.43, 0.52, 0.98);
        targetDread = Math.max(proxDread, 0.52 + giantStareDread * 0.48);
      }
    }
    this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, targetDread, dt * 2.5);
  }

  /**
   * Drives the unified Giant's escalating weeping-angel horror silhouette, crooked broken-neck
   * tracking, Jacob's Ladder stare-dread seizures, violent hit-stagger recoil, and wrap-around kill lunge!
   */
  private applyGiantPoseAndStagger(elapsed: number, pitchDown: number, stareDread = 0): void {
    const staggerT = THREE.MathUtils.clamp(this.giantStaggerTimer / 3.6, 0, 1);
    const closeKill = this.giantKilledPlayer ? 1.0 : 0.0;

    if (this.giantShaderMat) {
      this.giantShaderMat.uniforms.uStagger.value = staggerT;
      this.giantShaderMat.uniforms.uAlert.value = Math.max(
        stareDread,
        closeKill,
        THREE.MathUtils.clamp(this.giantAdvanceStep * 0.22, 0, 0.72)
      );
      this.giantShaderMat.uniforms.uCloseKill.value = closeKill;
    }

    const rig = this.giantRig;
    if (!rig) return;

    animateGiantWatcherStalk(rig, this.giantShaderMat, {
      elapsed,
      pitchDown,
      headYaw: this.giantCurrentHeadYaw,
      headTilt: this.giantHeadTilt,
      stareDread,
      staggerT,
      staggerDir: this.giantStaggerDir,
      advanceStep: this.giantAdvanceStep,
      closeKill,
    });
  }
}
