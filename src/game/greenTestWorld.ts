import * as THREE from 'three';
import { Crawler } from './crawler';
import { DISC_COLORS } from '../content/intake';
import { loadGLBModel } from '../engine/assetLoader';
import { ReedField } from './reedField';
import { SoloWatcher, WatcherCrowd } from './watchers';
import { batchStatic } from '../engine/batchStatic';
import { PS1_SNAP_GLSL, ps1ifyStatic } from '../engine/ps1Materials';
import { GreenActionType, GreenWorldSnapshot } from '../net/protocol';
import { BoxCollider, makeBoxFromCenter } from './collision';
import { WallBlob } from './wallBlob';
import { Interactable } from './interactable';
import { BluePS1Textures, createBluePS1Textures } from './ps1Textures';
import {
  UncleanGiantRig,
  computeUncannyTwitch,
  createHorrorUncleanMistMaterial,
  createNightmareWatcherMaterial,
  instantiateUncleanGiant,
  instantiateWatcherHorror,
  loadUncleanGiantProto,
  loadWatcherHorrorProto,
} from './horrorModels';
import { animateGiantCrawl } from './giantAnimator';

export type GreenZone = 'exterior' | 'cellar' | 'bunker' | 'house1' | 'house2';

export const GREEN_SPAWN_POS = new THREE.Vector3(0, 0, 26);
export const GREEN_CELLAR_Y = -3.4;
export const GREEN_BUNKER_Y = -14.5;
export const GREEN_HOUSE1_Y = 0.2;
export const GREEN_HOUSE2_Y = 3.4;

/**
 * Vast rolling abandoned farmland heightfield.
 * Flat around the farmhouse footprint (X in [10..31], Z in [-23..-1.5])
 * with plowed tilled soil furrows in the dead abandoned field (X in [-26..9], Z in [-18..22]).
 */
export function greenTerrainHeight(x: number, z: number): number {
  const dxHouse = Math.max(0, 10.5 - x, x - 31.0);
  const dzHouse = Math.max(0, -23.0 - z, z - -1.5);
  const dHouse = Math.hypot(dxHouse, dzHouse);
  const houseFlat = THREE.MathUtils.smoothstep(dHouse, 0.0, 6.5);

  let furrow = 0;
  if (x > -26.5 && x < 9.5 && z > -18.5 && z < 21.5) {
    const fx = Math.min(x - -26.5, 9.5 - x, 3.0) / 3.0;
    const fz = Math.min(z - -18.5, 21.5 - z, 3.0) / 3.0;
    furrow = 0.09 * Math.sin(z * 2.15) * fx * fz;
  }

  const swell =
    0.85 * Math.sin(x * 0.013 + 0.5) * Math.cos(z * 0.011 - 0.3) +
    0.38 * Math.sin(x * 0.032 - z * 0.025 + 1.2) +
    0.14 * Math.cos(x * 0.068 + z * 0.052);

  const dMirror = Math.hypot(x, z - 26.0);
  const mirrorFlat = THREE.MathUtils.smoothstep(dMirror, 3.5, 11.5);

  return (swell * mirrorFlat + furrow) * houseFlat;
}

export interface GreenTestCallbacks {
  onHatchOpen: () => void;
  onDescendBunker: () => void;
  onTakeDiary: () => void;
  onTakeClippings: () => void;
  onInspectRevolver: () => void;
  onInspectEthernet: () => void;
  onNeedEthernetFirst: () => void;
  onNeedDocumentsFirst?: () => void;
  onTunnelFigureScare: () => void;
  onAscendBunker: () => void;
  onUncleanStealthStart: () => void;
  onUncleanStealthWarning: () => void;
  onUncleanAggroBellow: () => void;
  onUncleanShotRecoil?: () => void;
  onUncleanKilledPlayer: () => void;
  onUncleanStealthComplete: () => void;
  /** It has put its face to the shelter door, and later, something says it has gone. */
  onShelterFace: (beat: 'arrive' | 'ghost' | 'lunge') => void;
  onKitchenHatchLocked: () => void;
  onKitchenHatchClimb: (direction: 'up' | 'down') => void;
  onInspectFridge: () => void;
  onLaptopOpen: () => void;
  onLaptopPowerOff: () => void;
  onLaptopStuckPull: () => void;
  onInspectNailedDoor: () => void;
  onOpenMasterDoor: () => void;
  onOpenChildrenDoor: () => void;
  onInspectDumbwaiter: () => void;
  onInspectJewelry: () => void;
  onWipeWindowReveal300: () => void;
  onGroaningVibration: () => void;
  onWallBlobMumble: (pos: THREE.Vector3, muffled: boolean, whisperLine: string | null) => void;
  onWallBlobScreech: (pos: THREE.Vector3) => void;
  onLingerHouseCue: (stage: 1 | 2 | 3) => void;
  onCrowdBlinkStep: (nearestDist: number) => void;
  onCrowdCloseWarning?: () => void;
  onRiftWarning: (stage: 'degrading' | 'cable_snap' | 'closing') => void;
  onGreenSignalLost: (reason: 'watchers' | 'rift_closed', threatPos?: THREE.Vector3) => void;
  onReturnTooEarly: () => void;
  onReturnThroughRift: () => void;
  onNetworkAction?: (action: GreenActionType) => void;
}

export interface GreenUncleanSyncState {
  active: boolean;
  completed: boolean;
  progress: number;
  aggro: number;
  hunting: boolean;
  pos: [number, number, number];
  yaw: number;
  shotsHit: number;
  stagger: number;
  faceLunge: number;
}

export interface GreenExtraPlayerState {
  pos: THREE.Vector3;
  zone: GreenZone;
  lanternOn?: boolean;
  crouch?: number;
  speedRatio?: number;
  /** 0 silent, 1 shouting. */
  voice?: number;
}

interface CrawlingTorsoRig {
  rig: UncleanGiantRig;
  root: THREE.Group;
  torso: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armLU: THREE.Object3D | null;
  armLF: THREE.Object3D | null;
  armLH: THREE.Object3D | null;
  armRU: THREE.Object3D | null;
  armRF: THREE.Object3D | null;
  armRH: THREE.Object3D | null;
  hitMeshes: THREE.Object3D[];
  woundMarks: THREE.Group;
  baseX: number;
  baseZ: number;
  curX: number;
  curZ: number;
  curYaw: number;
  crawlPhase: number;
  phaseOffset: number;
  speed: number;
  scale: number;
  lastSlamSign: number;
}

interface AnimatedPivot {
  obj: THREE.Object3D | null;
  axis: 'x' | 'y' | 'z';
  current: number;
  target: number;
  speed: number;
  baseRot: THREE.Euler;
}

/**
 * Canon SCP-093 Green Test World (Act 1 — "The Farmhouse"):
 * Unifies Blender 5.3 authored architecture/props (green_farmhouse.glb, green_props.glb,
 * green_unclean_torso.glb) with Blue Test's signature shaders & atmospheric craft:
 * - Vast 1200m verdant farmland with vertex-colored dead tilled soil + 24,000 swaying emerald reed tufts
 * - Dynamic storm sky dome anchored to camera + exponential green horizon fog
 * - Custom Mist-Shroud Shader on TWO Blender-sculpted colossal crawling torso Unclean with elastic arms
 * - 300 smooth organic ink-charcoal achromatic Watchers (Lathe coat + curved arms + gaunt head)
 * - Volumetric Fresnel light shafts, flickering cellar bulb, warm bunker desk pool & 160 floating dust motes
 */
export class GreenTestWorld {
  public readonly scene = new THREE.Scene();
  public readonly exteriorColliders: BoxCollider[] = [];
  public readonly cellarColliders: BoxCollider[] = [];
  public readonly bunkerColliders: BoxCollider[] = [];
  public readonly house1Colliders: BoxCollider[] = [];
  public readonly house2Colliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];

  public readonly spawnPos: THREE.Vector3;
  public readonly spawnYaw = 0;

  private tex: BluePS1Textures;
  private cb: GreenTestCallbacks;
  private loaded = false;

  // Atmosphere & Lighting (Blue-parity verdant palette + oppressive window gloom!)
  private surfaceFogColor = new THREE.Color(0x1d3424);
  private windowGloomFogColor = new THREE.Color(0x14261a);
  private interiorFogColor = new THREE.Color(0x040805);
  private bunkerFogColor = new THREE.Color(0x09110b);
  private fog: THREE.FogExp2;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private grassMat: THREE.ShaderMaterial | null = null;
  private uncleanMistMat: THREE.ShaderMaterial | null = null;
  private tunnelWatcherMat: THREE.ShaderMaterial | null = null;
  private tunnelWatcherHead: THREE.Object3D | null = null;
  private tunnelDripAccum = 0;
  private tunnelDrips: Array<{ mesh: THREE.Mesh; velY: number; life: number }> = [];
  private windowGrimeFrame: THREE.Mesh | null = null;

  // Floating atmospheric dust motes & volumetric cones
  private dustPoints: THREE.Points | null = null;
  private dustBasePositions: Float32Array | null = null;
  private cellarFlickerLight: THREE.PointLight | null = null;
  private windowBeamMat: THREE.ShaderMaterial | null = null;
  private bunkerOverheadLight: THREE.PointLight | null = null;
  private bunkerDeskLight: THREE.PointLight | null = null;

  // Loaded Blender scene roots & named animated nodes
  private bunkerHatchPivot: AnimatedPivot = { obj: null, axis: 'x', current: 0, target: 0, speed: 2.2, baseRot: new THREE.Euler() };
  private kitchenHatchPivot: AnimatedPivot = { obj: null, axis: 'x', current: 0, target: 0, speed: 1.8, baseRot: new THREE.Euler() };
  private masterDoorPivot: AnimatedPivot = { obj: null, axis: 'y', current: 0, target: 0, speed: 2.8, baseRot: new THREE.Euler() };
  private kidsDoorPivot: AnimatedPivot = { obj: null, axis: 'y', current: 0, target: 0, speed: 2.8, baseRot: new THREE.Euler() };
  private laptopLidObj: THREE.Object3D | null = null;
  private laptopScrObj: THREE.Object3D | null = null;
  private laptopBaseObj: THREE.Object3D | null = null;
  private reclinerCushionObj: THREE.Object3D | null = null;
  private laptopLidBaseQuat = new THREE.Quaternion();
  private laptopScrBaseQuat = new THREE.Quaternion();
  private laptopOpenBlend = 0;
  private laptopTargetOpen = 0;
  private laptopLiftTimer = 0;
  private laptopScreenTimer = -1;
  private laptopBaseOriginY = 0;
  private laptopLidOriginY = 0;
  private laptopScrOriginY = 0;
  private cushionOriginY = 0;
  private laptopScreenMat: THREE.MeshStandardMaterial | null = null;
  private laptopGlowLight: THREE.PointLight;
  private cellarLamp1: THREE.Object3D | null = null;
  private cellarLamp2: THREE.Object3D | null = null;
  private cellarLamp1BaseX = 0;
  private cellarLamp2BaseX = 0;
  private bookMesh: THREE.Object3D | null = null;
  private clippingsMesh: THREE.Object3D | null = null;
  private dustyWindowMesh: THREE.Object3D | null = null;
  private ethernetPlateObj: THREE.Object3D | null = null;
  private ethernetPortObj: THREE.Object3D | null = null;
  private ethernetPlateOriginPos = new THREE.Vector3();
  private ethernetPlateOriginRot = new THREE.Euler();

  // Dynamic world props
  private entryRiftMesh: THREE.Mesh | null = null;
  private entryRiftGlow: THREE.PointLight | null = null;
  private bunkerTetherDrop: THREE.Mesh | null = null;
  private tunnelPeeringFigure: THREE.Group;
  private tunnelVoidLight: THREE.PointLight;
  private bunkerBlob: WallBlob;
  private fenceWatcher: SoloWatcher;
  private fenceWatcherSeen = false;
  private scarecrowColliderIdx = -1;
  private grassInst: THREE.InstancedMesh | null = null;
  public playerSlowFactor = 1.0;
  private readonly _scareTo = new THREE.Vector3();
  private readonly _scareDir = new THREE.Vector3();
  private tunnelFigureTimer = -1;
  private tunnelFigureWithdrawing = false;

  // Two Colossal Mist-Shrouded Crawling Torso Unclean (with REAL Aggro, Pursuit, Shooting & Kill!)
  private torsoRigs: CrawlingTorsoRig[] = [];
  private uncleanGroup = new THREE.Group();
  public uncleanStealthActive = false;
  private shelterFace = new Crawler(new THREE.Color(0x2c4a34), -60, 0.46, 0.002);
  private faceLight = new THREE.PointLight(0xa6e0b4, 0, 9, 1.4);
  private faceCues = new Set<string>();
  private faceLunge = 0;
  private faceFlinchTimer = 0;
  private faceCentre: THREE.Vector3 | null = null;
  private faceNoise = 0;
  public uncleanStealthCompleted = false;
  public uncleanStealthProgress = 0; // 0..1 over ~36 seconds
  public uncleanAggro = 0; // 0 = crawling past peacefully, >= 0.55 = turns & hunts player!
  public uncleanHunting = false;
  /** Co-op with microphones: it can hear people talk. */
  public hearsVoices = false;
  /** How loudly this player is talking, 0 to 1. */
  public localVoice = 0;
  /** The first time is a warning. Seconds left in which talking is forgiven, or -1 if it has not warned anybody yet. */
  private voiceGrace = -1;
  /** It waits a moment for the next word before it goes back to crawling. */
  private voiceHold = 0;
  public uncleanKilledPlayer = false;
  public uncleanShotsHit = 0;
  private uncleanStaggerTimer = 0;
  private uncleanWarningCooldown = 0;
  private uncleanAlertLook = 0;
  private uncleanSprayDrops: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];

  // ~300 Sculpted Nightmare Achromatic Watchers around the farmhouse (InstancedMesh from watcher_horror.glb!)
  private crowdGroup = new THREE.Group();
  private crowd = new WatcherCrowd({ farFadeStart: 28, farFadeEnd: 88 });
  private crowdInitialPos: Array<{ x: number; z: number; yaw: number }> = [];

  // Post-window lingering escalation (slow visible closing-in + fair closing rift -> Signal Lost)
  public lingerElapsed = 0;
  public riftCloseProgress = 0;
  public signalLostReason: null | 'watchers' | 'rift_closed' = null;
  private houseLingerStage = 0;
  private crowdStepTimer = 2.8;
  private watcherEncircleTimer = 0;
  private watcherCloseWarned = false;
  private riftWarn55 = false;
  private riftWarn68 = false;
  private riftWarn84 = false;

  // Story progression state flags
  public hatchOpened = false;
  public bunkerEntered = false;
  public diaryTaken = false;
  public clippingsTaken = false;
  public revolverInspected = false;
  public ethernetInspected = false;
  public tunnelFigureSeen = false;
  public hatchClosedAfterBunker = false;
  public kitchenHatchOpened = false;
  public fridgeInspected = false;
  public laptopState: 'closed' | 'booting' | 'dead' | 'stuck' = 'closed';
  public nailedDoorInspected = false;
  public masterDoorOpened = false;
  public kidsDoorOpened = false;
  public dumbwaiterInspected = false;
  public jewelryInspected = false;
  public windowWiped = false;
  public crowdRevealed = false;
  public groanTriggered = false;

  constructor(cb: GreenTestCallbacks) {
    this.cb = cb;
    this.tex = createBluePS1Textures();
    const sy = greenTerrainHeight(GREEN_SPAWN_POS.x, GREEN_SPAWN_POS.z);
    this.spawnPos = new THREE.Vector3(GREEN_SPAWN_POS.x, sy, GREEN_SPAWN_POS.z);

    this.fog = new THREE.FogExp2(0x1d3424, 0.021);
    this.scene.fog = this.fog;
    this.scene.background = this.surfaceFogColor.clone();

    // Initialize exterior lighting at exact steady-state target (no bright entry pop!)
    this.hemi = new THREE.HemisphereLight(0x96d6a2, 0x203224, 0.72);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xd2ebd0, 0.80);
    this.sun.position.set(-48, 32, 24);
    this.scene.add(this.sun);

    this.skyDome = this.buildGreenSkyDome();
    this.scene.add(this.skyDome);

    this.buildVastVerdantFarmland();
    this.buildTetherAndRift();
    this.buildCrop();
    this.buildChiaroscuroInteriorLights();
    ps1ifyStatic(this.scene);
    this.buildAtmosphericDust();

    this.laptopGlowLight = new THREE.PointLight(0x4aff7e, 0.0, 4.5, 1.9);
    this.laptopGlowLight.position.set(18.5, 1.05, -15.0);
    this.scene.add(this.laptopGlowLight);

    this.tunnelPeeringFigure = this.buildTunnelPeeringFigure();
    this.tunnelPeeringFigure.visible = false;
    this.scene.add(this.tunnelPeeringFigure);

    this.tunnelVoidLight = new THREE.PointLight(0xa8e0b8, 0.0, 9.5, 1.7);
    this.tunnelVoidLight.position.set(20.5, -4.4, -14.5);
    this.scene.add(this.tunnelVoidLight);

    this.uncleanGroup.visible = false;
    this.scene.add(this.uncleanGroup);

    this.build300StaringCrowd();
    this.crowdGroup.visible = false;
    this.scene.add(this.crowdGroup);

    // Canon Green Test extra horrors:
    // 1) Pitiful wall-trapped amalgamated-people blob emerging from the bunker's Ethernet wall port
    //    Mounted flush on the South concrete wall inner face (Z = -11.63) so it protrudes cleanly into the bunker
    this.bunkerBlob = new WallBlob(this.bunkerFogColor, 0.022);
    this.bunkerBlob.group.position.set(21.35, GREEN_BUNKER_Y, -11.63);
    this.scene.add(this.bunkerBlob.group);

    // 2) Distant motionless monochrome Watcher silhouette by the west fence (vanishes on look-away/blink)
    this.fenceWatcher = new SoloWatcher('man', 0.34);
    const fwx = -26.4;
    const fwz = -18.5;
    this.fenceWatcher.group.position.set(fwx, greenTerrainHeight(fwx, fwz) - 0.04, fwz);
    this.fenceWatcher.group.rotation.y = Math.atan2(18 - fwx, -4 - fwz);
    this.scene.add(this.fenceWatcher.group);

    this.setupColliders();
    this.setupInteractables();
  }

  private crop!: ReedField;
  /** The thing on the pole. It is only ever seen to have moved. */
  private scarecrow: THREE.Group | null = null;
  private scarecrowFacing = 0;
  public scarecrowTurned = false;

  /** Dead standing crop, taller than the player, on both sides of the cable from the mirror to the house. */
  private buildCrop(): void {
    this.crop = new ReedField({
      count: 4200,
      minX: -44, maxX: 48, minZ: -40, maxZ: 52,
      heightAt: greenTerrainHeight,
      tint: new THREE.Color(0.27, 0.34, 0.21),
      fogColor: this.surfaceFogColor,
      fogDensity: 0.021,
      density: (x, z) => {
        // Canon: NOTHING grows in the barren plowed tilled field (X in [-25.5..8.5], Z in [-17.5..19.5])!
        if (x > -25.2 && x < 8.4 && z > -17.2 && z < 19.2) return 0;
        // Align cleared path to the EXACT quadratic curve of the steel tether cable (pathX = lerp(0, 17.5, t*t))!
        const t = THREE.MathUtils.clamp((26 - z) / 24, 0, 1);
        const cableX = THREE.MathUtils.lerp(0, 17.5, t * t);
        const cableDist = z >= 0 && z <= 29 ? Math.abs(x - cableX) : 99;
        // Yard around the farmhouse & a round clearing where the scarecrow stands
        const yard = Math.hypot(Math.max(0, 9 - x, x - 32), Math.max(0, -25 - z, z - 2.5));
        const clearing = Math.hypot(x + 2.5, z - 2);
        const way = THREE.MathUtils.smoothstep(cableDist, 2.1 + Math.sin(t * 9) * 0.5, 4.4);
        return way * THREE.MathUtils.smoothstep(yard, 2, 7) * THREE.MathUtils.smoothstep(clearing, 3.2, 5.2);
      },
    });
    this.scene.add(this.crop.mesh);
  }

  private scarecrowMovedToYard = false;

  private gatherScarecrow(props: THREE.Object3D): void {
    const parts: THREE.Object3D[] = [];
    props.traverse((o) => {
      if (o.name.startsWith('G_Scarecrow') && !o.parent?.name.startsWith('G_Scarecrow')) parts.push(o);
    });
    if (parts.length === 0) return;
    const g = new THREE.Group();
    const baseY = greenTerrainHeight(-2.5, 2) - 0.05;
    g.position.set(-2.5, baseY, 2);
    this.scene.add(g);
    g.updateMatrixWorld(true);
    parts.forEach((p) => {
      p.position.y += baseY;
      g.attach(p);
    });
    this.scarecrow = g;
    this.scarecrowMovedToYard = false;
    this.scarecrowFacing = 0;
  }

  private updateScarecrow(playerPos: THREE.Vector3, camera: THREE.Camera, zone: GreenZone): void {
    const g = this.scarecrow;
    if (!g || zone !== 'exterior') return;
    this._scareTo.set(g.position.x - camera.position.x, g.position.y + 1.6 - camera.position.y, g.position.z - camera.position.z);
    const dist = this._scareTo.length();
    camera.getWorldDirection(this._scareDir);
    const seen = dist > 0.01 && this._scareTo.divideScalar(dist).dot(this._scareDir) > 0.55;
    if (!seen) {
      if (this.hatchClosedAfterBunker && !this.scarecrowMovedToYard) {
        this.scarecrowMovedToYard = true;
        // Down from the field, and waiting in the yard — update collider once!
        const sy = greenTerrainHeight(13.2, 3.6);
        g.position.set(13.2, sy, 3.6);
        if (this.scarecrowColliderIdx >= 0) {
          this.exteriorColliders[this.scarecrowColliderIdx] = makeBoxFromCenter(13.2, sy + 1.2, 3.6, 0.6, 2.8, 0.6);
        }
      }
      if (dist < 30 && playerPos.z < 22) {
        this.scarecrowFacing = Math.atan2(playerPos.x - g.position.x, playerPos.z - g.position.z) + Math.PI;
        g.userData.moved = true;
      }
      g.rotation.y = this.scarecrowFacing;
    } else if (g.userData.moved && dist < 26) {
      this.scarecrowTurned = true;
    }
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;

    const [farmhouse, props, giantProto] = await Promise.all([
      loadGLBModel('./models/green_farmhouse.glb', true),
      loadGLBModel('./models/green_props.glb', true),
      loadUncleanGiantProto(),
    ]);

    this.scene.add(farmhouse);
    this.scene.add(props);
    this.gatherScarecrow(props);

    const bindPivot = (name: string, pivot: AnimatedPivot, axis: 'x' | 'y' | 'z', speed: number) => {
      const obj = farmhouse.getObjectByName(name) ?? null;
      pivot.obj = obj;
      pivot.axis = axis;
      pivot.speed = speed;
      if (obj) {
        pivot.baseRot.copy(obj.rotation);
      }
    };

    bindPivot('G_BunkerHatchLid', this.bunkerHatchPivot, 'x', 2.2);
    bindPivot('G_KitchenFloorHatch', this.kitchenHatchPivot, 'x', 1.8);
    bindPivot('G_DoorMaster', this.masterDoorPivot, 'y', 2.8);
    bindPivot('G_DoorChildren', this.kidsDoorPivot, 'y', 2.8);

    this.laptopLidObj = farmhouse.getObjectByName('G_LaptopLid') ?? null;
    this.laptopScrObj = farmhouse.getObjectByName('G_LaptopScreen') ?? null;
    this.laptopBaseObj = farmhouse.getObjectByName('G_LaptopBase') ?? null;
    this.reclinerCushionObj = farmhouse.getObjectByName('G_ReclinerCushion') ?? null;

    if (this.laptopBaseObj) this.laptopBaseOriginY = this.laptopBaseObj.position.y;
    if (this.laptopLidObj) {
      this.laptopLidOriginY = this.laptopLidObj.position.y;
      this.laptopLidBaseQuat.copy(this.laptopLidObj.quaternion);
    }
    if (this.laptopScrObj) {
      this.laptopScrOriginY = this.laptopScrObj.position.y;
      this.laptopScrBaseQuat.copy(this.laptopScrObj.quaternion);
      this.laptopScrObj.traverse((c) => {
        const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && m.isMeshStandardMaterial) {
          this.laptopScreenMat = m;
          m.emissiveIntensity = 0.0;
          m.color.setHex(0x161c17);
        }
      });
    }
    if (this.reclinerCushionObj) this.cushionOriginY = this.reclinerCushionObj.position.y;

    this.cellarLamp1 = farmhouse.getObjectByName('G_CellarLamp1') ?? null;
    this.cellarLamp2 = farmhouse.getObjectByName('G_CellarLamp2') ?? null;
    if (this.cellarLamp1) this.cellarLamp1BaseX = this.cellarLamp1.position.x;
    if (this.cellarLamp2) this.cellarLamp2BaseX = this.cellarLamp2.position.x;

    this.bookMesh = farmhouse.getObjectByName('G_BoundBook') ?? null;
    this.clippingsMesh = farmhouse.getObjectByName('G_NewspaperClippings') ?? null;
    this.dustyWindowMesh = farmhouse.getObjectByName('G_DustyWindowGlass') ?? null;
    this.ethernetPlateObj = farmhouse.getObjectByName('G_EthernetPlate') ?? null;
    this.ethernetPortObj = farmhouse.getObjectByName('G_EthernetPort') ?? null;
    if (this.ethernetPlateObj) {
      this.ethernetPlateOriginPos.copy(this.ethernetPlateObj.position);
      this.ethernetPlateOriginRot.copy(this.ethernetPlateObj.rotation);
    }

    // 1. Sync loaded meshes to current state flags (prevents async load() race leaving G_DustyWindowGlass opaque!)
    if (this.bookMesh) this.bookMesh.visible = !this.diaryTaken;
    if (this.clippingsMesh) this.clippingsMesh.visible = !this.clippingsTaken;
    if (this.dustyWindowMesh) {
      this.dustyWindowMesh.visible = !this.windowWiped;
      // Make dusty window glass single-sided & semi-translucent (not a 97.8% opaque double-sided green wall!)
      this.dustyWindowMesh.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        const fixGlass = (mat: THREE.Material) => {
          const cl = mat.clone() as THREE.MeshStandardMaterial;
          cl.side = THREE.FrontSide;
          cl.transparent = true;
          cl.opacity = 0.66;
          cl.depthWrite = false;
          return cl;
        };
        m.material = Array.isArray(m.material) ? m.material.map(fixGlass) : fixGlass(m.material);
      });
    }
    // 2. Remove G_TrashBag_2 which clipped directly through WallBlob's drip curtain & arms, and raise buried Harrow/Wheel!
    const trashClip = farmhouse.getObjectByName('G_TrashBag_2') ?? props.getObjectByName('G_TrashBag_2');
    if (trashClip) trashClip.visible = false;
    const harrowLift = greenTerrainHeight(-10, -9);
    props.traverse((o) => {
      if (o.name.startsWith('G_Harrow') || o.name.startsWith('G_BrokenWheel')) {
        o.position.y += harrowLift;
      }
    });
    // 3. Raise eye-level horizontal mullion on Children's Window so it doesn't cross directly over the 300 Watchers!
    const kidsMullH = farmhouse.getObjectByName('G_KidsWin_MullionH');
    if (kidsMullH) kidsMullH.position.y = 5.34;

    // 4. Replace the boxy plank-textured GLB TV (which looked like a crate with crossed sticks!)
    //    with an unmistakable 1950s mid-century walnut console CRT television facing the living room!
    for (const tvNodeName of ['G_TVConsole', 'G_TVScreen', 'G_TVAntL', 'G_TVAntR']) {
      const node = farmhouse.getObjectByName(tvNodeName);
      if (node) node.visible = false;
    }
    this.buildRetroConsoleTV();

    this.buildSingleCrawlingUnclean(giantProto);
    batchStatic(this.scene, this);
  }

  /** Hand-built 1950s walnut console CRT TV facing into the farmhouse living room. */
  private buildRetroConsoleTV(): void {
    const g = new THREE.Group();
    g.position.set(16.25, GREEN_HOUSE1_Y, -18.38);
    // Aim the front (+Z) cleanly toward the couch & center of the living room
    g.rotation.y = 0.52;

    const walnutMat = new THREE.MeshStandardMaterial({ color: 0x4b2f1c, roughness: 0.56, metalness: 0.08 });
    const walnutTrimMat = new THREE.MeshStandardMaterial({ color: 0x321d10, roughness: 0.50, metalness: 0.12 });
    const bezelCreamMat = new THREE.MeshStandardMaterial({ color: 0x767060, roughness: 0.68, metalness: 0.05 });
    const crtGlassMat = new THREE.MeshStandardMaterial({
      color: 0x16221c,
      emissive: 0x0a140f,
      emissiveIntensity: 0.32,
      roughness: 0.16,
      metalness: 0.42,
    });
    const speakerMat = new THREE.MeshStandardMaterial({ color: 0x261f18, roughness: 0.94 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xb89448, roughness: 0.34, metalness: 0.78 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xbec4c8, roughness: 0.22, metalness: 0.86 });

    // Four tapered mid-century console legs (bottom at y = 0, top at y = 0.22)
    for (const lx of [-0.42, 0.42]) {
      for (const lz of [-0.22, 0.22]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.018, 0.24, 8), walnutTrimMat);
        leg.position.set(lx, 0.12, lz);
        leg.rotation.z = lx > 0 ? 0.10 : -0.10;
        leg.rotation.x = lz > 0 ? -0.08 : 0.08;
        g.add(leg);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 8), brassMat);
        foot.position.set(lx * 1.03, 0.025, lz * 1.04);
        g.add(foot);
      }
    }

    // Main polished walnut cabinet body (y = 0.22..0.94)
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.72, 0.56), walnutMat);
    cab.position.set(0, 0.58, 0);
    g.add(cab);

    // Top overhang lip & dark rear CRT tube housing bulge
    const topLip = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.045, 0.60), walnutTrimMat);
    topLip.position.set(0, 0.955, 0);
    g.add(topLip);
    const tubeBack = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.18, 12), walnutTrimMat);
    tubeBack.rotation.x = Math.PI / 2;
    tubeBack.position.set(-0.08, 0.60, -0.34);
    g.add(tubeBack);

    // Recessed ivory/putty CRT bezel mask on the left-center of the front (+Z = +0.28)
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.54, 0.036), bezelCreamMat);
    bezel.position.set(-0.13, 0.60, 0.285);
    g.add(bezel);

    // Dark recessed 4:3 CRT picture tube frame + gently convex phosphor glass face (unrotated so scale stays 4:3!)
    const crtBack = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.025), crtGlassMat);
    crtBack.position.set(-0.13, 0.60, 0.302);
    g.add(crtBack);
    const crt = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), crtGlassMat);
    crt.scale.set(1.02, 0.76, 0.14);
    crt.position.set(-0.13, 0.60, 0.295);
    g.add(crt);

    // Right-hand control strip: VHF & UHF rotary dials + brass tuning knobs + speaker grille
    const ctrlPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.56, 0.025), walnutTrimMat);
    ctrlPlate.position.set(0.36, 0.60, 0.285);
    g.add(ctrlPlate);
    for (const [ky, r] of [[0.78, 0.045], [0.66, 0.045], [0.55, 0.026]] as Array<[number, number]>) {
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, 0.035, 12), brassMat);
      dial.rotation.x = Math.PI / 2;
      dial.position.set(0.36, ky, 0.305);
      g.add(dial);
      const knobCenter = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.045, 10), walnutTrimMat);
      knobCenter.rotation.x = Math.PI / 2;
      knobCenter.position.set(0.36, ky, 0.312);
      g.add(knobCenter);
    }
    // Slatted speaker grille below the dials
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.16, 0.02), speakerMat);
    grille.position.set(0.36, 0.41, 0.295);
    g.add(grille);
    for (let s = 0; s < 5; s++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.008, 0.012), brassMat);
      slat.position.set(0.36, 0.355 + s * 0.028, 0.305);
      g.add(slat);
    }

    // Proper V-shaped telescoping rabbit-ear antenna on a weighted round tabletop base
    const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.045, 14), walnutTrimMat);
    antBase.position.set(0.0, 1.00, -0.04);
    g.add(antBase);
    const antHub = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), chromeMat);
    antHub.position.set(0.0, 1.03, -0.04);
    g.add(antHub);
    for (const side of [-1, 1]) {
      const rodGroup = new THREE.Group();
      rodGroup.position.set(0, 1.03, -0.04);
      rodGroup.rotation.z = side * 0.52;
      rodGroup.rotation.x = -0.14;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 0.64, 6), chromeMat);
      rod.position.y = 0.32;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), chromeMat);
      tip.position.y = 0.64;
      rodGroup.add(rod, tip);
      g.add(rodGroup);
    }

    this.scene.add(g);
  }

  private buildGreenSkyDome(): THREE.Mesh {
    // Exact Blue sky dome architecture adapted for verdant storm overcast + uThreat darkening!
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
          vec3 horizon = uFogColor;
          vec3 mid = uFogColor * mix(vec3(0.54, 0.72, 0.56), vec3(0.32, 0.48, 0.34), uThreat);
          vec3 zenith = uFogColor * mix(vec3(0.14, 0.28, 0.16), vec3(0.06, 0.14, 0.08), uThreat);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.26, h));
          col = mix(col, zenith, smoothstep(0.22, 0.86, h));
          float c1 = sin(vDir.x * 5.2 + uTime * 0.018) * cos(vDir.z * 6.4 - uTime * 0.014);
          float c2 = sin(vDir.x * 13.0 - vDir.z * 11.0 + uTime * 0.03);
          float cloud = c1 * 0.65 + c2 * 0.35;
          col *= 1.0 + cloud * 0.11 * smoothstep(0.05, 0.52, h);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(new THREE.SphereGeometry(520, 24, 14), mat);
  }

  private buildAtmosphericDust(): void {
    // Exact Blue dust mote sprite & drifting system for the dusty 1950s farmhouse, cellar & bunker!
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(8, 8, 0.5, 8, 8, 7.5);
    g.addColorStop(0, 'rgba(215, 238, 218, 0.85)');
    g.addColorStop(0.45, 'rgba(185, 215, 188, 0.28)');
    g.addColorStop(1, 'rgba(185, 215, 188, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
    const moteTex = new THREE.CanvasTexture(c);

    const count = 180;
    const pos = new Float32Array(count * 3);
    let seed = 8841;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // Fixed world-space drifting dust motes distributed inside Cellar, Bunker, 1F & 2F (NEVER follow camera!)
    for (let i = 0; i < count; i++) {
      let x = 21.0;
      let y = 1.5;
      let z = -13.0;
      if (i < 48) {
        // Cellar (X=14.8..27.2, Y=-3.1..-0.7, Z=-19.2..-6.8)
        x = 14.8 + rnd() * 12.4;
        y = GREEN_CELLAR_Y + 0.35 + rnd() * 2.4;
        z = -19.2 + rnd() * 12.4;
      } else if (i < 92) {
        // White Bunker (X=17.4..24.6, Y=-14.2..-11.8, Z=-18.2..-11.8)
        x = 17.4 + rnd() * 7.2;
        y = GREEN_BUNKER_Y + 0.35 + rnd() * 2.3;
        z = -18.2 + rnd() * 6.4;
      } else if (i < 138) {
        // 1F Kitchen & Living Room
        x = 14.8 + rnd() * 12.4;
        y = GREEN_HOUSE1_Y + 0.35 + rnd() * 2.5;
        z = -19.2 + rnd() * 12.4;
      } else {
        // 2F Hallway, Master & Children's Bedrooms
        x = 14.8 + rnd() * 12.4;
        y = GREEN_HOUSE2_Y + 0.35 + rnd() * 2.5;
        z = -19.2 + rnd() * 12.4;
      }
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
    }
    this.dustBasePositions = new Float32Array(pos);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: moteTex,
      color: 0xc2dec4,
      size: 0.04,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);
  }

  private buildVolumetricCone(
    colorHex: number,
    baseOpacity: number,
    radius: number,
    height: number,
    pos: THREE.Vector3,
    rot?: THREE.Euler
  ): THREE.ShaderMaterial {
    // Exact Fresnel additive volumetric light beam shader from Blue's bunker corridor!
    const geo = new THREE.ConeGeometry(radius, height, 16, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uOpacity: { value: baseOpacity },
        uColor: { value: new THREE.Color(colorHex) },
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
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    if (rot) mesh.rotation.copy(rot);
    this.scene.add(mesh);
    return mat;
  }

  private buildVastVerdantFarmland(): void {
    // Vast 1200m x 1200m rolling farmland (exact scale & vertex-color blend language as Blue!)
    const size = 1200;
    const segs = 160;
    const cell = size / segs; // 7.5m exact coarse grid spacing
    const rawGeo = new THREE.PlaneGeometry(size, size, segs, segs);
    rawGeo.rotateX(-Math.PI / 2);

    const writeGroundColor = (out: Float32Array, idx: number, vx: number, vz: number) => {
      // Blend dead dark barren tilled soil inside the abandoned field -> deep verdant meadow outside!
      const dxTilled = Math.max(0, -26.0 - vx, vx - 9.0);
      const dzTilled = Math.max(0, -18.0 - vz, vz - 20.0);
      const dTilled = Math.hypot(dxTilled, dzTilled);
      const meadowT = THREE.MathUtils.smoothstep(dTilled, 0.0, 6.5);

      // Subtle worn soil track curving along the tether cable toward the shelter entrance
      let onTrack = 0;
      if (vz >= -3.0 && vz <= 28.0) {
        const t = THREE.MathUtils.clamp((28.0 - vz) / 31.0, 0, 1);
        const pathX = THREE.MathUtils.lerp(0.0, 17.5, t * t);
        onTrack = Math.exp(-((vx - pathX) ** 2) / 1.4) * 0.24;
      }

      const furrowDark = meadowT < 0.8 ? (Math.sin(vz * 2.15) * 0.5 + 0.5) * 0.14 * (1.0 - meadowT) : 0;
      const r = THREE.MathUtils.lerp(0.28, 0.42, meadowT) - furrowDark - onTrack * 0.10;
      const g = THREE.MathUtils.lerp(0.26, 0.64, meadowT) - furrowDark - onTrack * 0.12;
      const b = THREE.MathUtils.lerp(0.20, 0.40, meadowT) - furrowDark * 0.7 - onTrack * 0.08;
      out[idx * 3] = Math.max(0.12, r);
      out[idx * 3 + 1] = Math.max(0.14, g);
      out[idx * 3 + 2] = Math.max(0.11, b);
    };

    const pos = rawGeo.attributes.position as THREE.BufferAttribute;
    const uv = rawGeo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, greenTerrainHeight(vx, vz));
      writeGroundColor(colors, i, vx, vz);
    }

    // Carve an EXACT 4x5 coarse-grid cutout (X in [7.5..37.5], Z in [-30.0..7.5]) so the
    // high-res inner yard meets the outer mesh edge-to-edge with ZERO overlap and ZERO z-fighting seam!
    const yMinX = 7.5;
    const yMaxX = 37.5;
    const yMinZ = -30.0;
    const yMaxZ = 7.5;

    const idxAttr = rawGeo.index!;
    const kept: number[] = [];
    for (let i = 0; i < idxAttr.count; i += 3) {
      const a = idxAttr.getX(i);
      const b = idxAttr.getX(i + 1);
      const c = idxAttr.getX(i + 2);
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      const inInnerYard = cx > yMinX && cx < yMaxX && cz > yMinZ && cz < yMaxZ;
      if (!inInnerYard) {
        kept.push(a, b, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', pos);
    geo.setAttribute('uv', uv);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(kept);
    geo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map: this.tex.plainsGround,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.scene.add(new THREE.Mesh(geo, groundMat));

    // High-resolution 0.25m inner yard patch filling [7.5..37.5] x [-30.0..7.5] with identical UVs & vertex colors
    const yardW = yMaxX - yMinX; // 30m
    const yardD = yMaxZ - yMinZ; // 37.5m
    const yardGeoRaw = new THREE.PlaneGeometry(yardW, yardD, Math.round(yardW * 4), Math.round(yardD * 4));
    yardGeoRaw.rotateX(-Math.PI / 2);
    yardGeoRaw.translate(0.5 * (yMinX + yMaxX), 0.0, 0.5 * (yMinZ + yMaxZ));
    const yPos = yardGeoRaw.attributes.position as THREE.BufferAttribute;
    const yUv = yardGeoRaw.attributes.uv as THREE.BufferAttribute;
    const yCols = new Float32Array(yPos.count * 3);
    const sampleCoarseEdgeY = (vx: number, vz: number): number => {
      const onXEdge = Math.abs(vx - yMinX) < 1e-3 || Math.abs(vx - yMaxX) < 1e-3;
      const onZEdge = Math.abs(vz - yMinZ) < 1e-3 || Math.abs(vz - yMaxZ) < 1e-3;
      if (onXEdge && !onZEdge) {
        const z0 = Math.floor(vz / cell) * cell;
        const t = (vz - z0) / cell;
        return THREE.MathUtils.lerp(greenTerrainHeight(vx, z0), greenTerrainHeight(vx, z0 + cell), t);
      }
      if (onZEdge && !onXEdge) {
        const x0 = Math.floor(vx / cell) * cell;
        const t = (vx - x0) / cell;
        return THREE.MathUtils.lerp(greenTerrainHeight(x0, vz), greenTerrainHeight(x0 + cell, vz), t);
      }
      return greenTerrainHeight(vx, vz);
    };
    for (let i = 0; i < yPos.count; i++) {
      const vx = yPos.getX(i);
      const vz = yPos.getZ(i);
      yPos.setY(i, sampleCoarseEdgeY(vx, vz));
      // Match PlaneGeometry(1200, 1200) UV mapping exactly so plainsGround.repeat (140x140) tiles seamlessly!
      yUv.setXY(i, (vx + size * 0.5) / size, (size * 0.5 - vz) / size);
      writeGroundColor(yCols, i, vx, vz);
    }
    const yIdx = yardGeoRaw.index!;
    const yKept: number[] = [];
    for (let i = 0; i < yIdx.count; i += 3) {
      const a = yIdx.getX(i);
      const b = yIdx.getX(i + 1);
      const c = yIdx.getX(i + 2);
      const cx = (yPos.getX(a) + yPos.getX(b) + yPos.getX(c)) / 3;
      const cz = (yPos.getZ(a) + yPos.getZ(b) + yPos.getZ(c)) / 3;
      const inExactStairwell = cx > 17.0 && cx < 19.0 && cz > -6.25 && cz < -2.75;
      const inExactHouse = cx > 14.25 && cx < 27.75 && cz > -19.75 && cz < -6.25;
      if (!inExactStairwell && !inExactHouse) {
        yKept.push(a, b, c);
      }
    }
    const yardGeo = new THREE.BufferGeometry();
    yardGeo.setAttribute('position', yPos);
    yardGeo.setAttribute('uv', yUv);
    yardGeo.setAttribute('color', new THREE.BufferAttribute(yCols, 3));
    yardGeo.setIndex(yKept);
    yardGeo.computeVertexNormals();
    this.scene.add(new THREE.Mesh(yardGeo, groundMat));

    // 24,000 Wind-Swaying Deep Emerald Grass & Reed Tufts (exact Blue shader & cross-card geometry!)
    // Deliberately absent inside the dead tilled field ("Nothing grows in the tilled land") & parted along the tether!
    const crossGeo = new THREE.PlaneGeometry(1.14, 0.78);
    crossGeo.translate(0, 0.36, 0);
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
        uFogDensity: { value: 0.0128 },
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
          float gust = (sin(uTime * 1.45 + worldPos.x * 0.09 + worldPos.z * 0.07) * 0.16
                      + sin(uTime * 2.9 + worldPos.x * 0.21 - worldPos.z * 0.18) * 0.06) * uWindBoost;
          worldPos.x += gust * tip;
          worldPos.z += gust * 0.45 * tip;
          vShade = 0.54 + 0.46 * uv.y;
          vec4 mv = viewMatrix * worldPos;
          vFogDepth = -mv.z;
          if (vFogDepth > 74.0 || vFogDepth < -2.0) {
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
          // Muted eerie farmland green matching SCP-093 Green Test (no radioactive neon!)
          vec3 grassCol = linTex * vec3(0.26, 0.50, 0.24) * (0.44 + 0.60 * vShade);
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          vec3 col = mix(grassCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const count = 6000;
    const inst = new THREE.InstancedMesh(tuftGeo, this.grassMat, count);
    inst.frustumCulled = false;
    this.grassInst = inst;
    const dummy = new THREE.Object3D();
    let placed = 0;
    let seed = 9302;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count * 3 && placed < count; i++) {
      const rx = -115 + nextRand() * 230;
      const rz = -125 + nextRand() * 215;

      // Canon: Nothing grows inside the abandoned tilled field!
      if (rx > -25.5 && rx < 8.5 && rz > -17.5 && rz < 19.5) continue;
      // Exclude farmhouse hull, porch & cellar shelter steps
      if (rx > 10.6 && rx < 29.0 && rz > -21.0 && rz < -2.0) continue;
      // Leave clean parted walking track along the steel tether cable
      if (rz >= -2.5 && rz <= 29.0) {
        const t = THREE.MathUtils.clamp((28.0 - rz) / 30.5, 0, 1);
        const pathX = THREE.MathUtils.lerp(0.0, 17.5, t * t);
        if (Math.abs(rx - pathX) < 1.15) continue;
      }

      const ry = greenTerrainHeight(rx, rz);
      const s = 0.56 + nextRand() * 0.72;
      dummy.position.set(rx, ry - 0.05, rz);
      dummy.rotation.set(0, nextRand() * Math.PI, 0);
      dummy.scale.set(s, s * (0.82 + nextRand() * 0.45), s);
      dummy.updateMatrix();
      inst.setMatrixAt(placed++, dummy.matrix);
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);

    // Crooked weathered wooden fence posts + sagging wire framing the west side of the tilled field
    const postGeo = new THREE.BoxGeometry(0.14, 1.38, 0.14);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x352e22, roughness: 0.95 });
    const wirePts: THREE.Vector3[] = [];
    for (let fz = -24; fz <= 28; fz += 5.2) {
      const fx = -27.2 + Math.sin(fz * 0.22) * 0.45;
      const fy = greenTerrainHeight(fx, fz);
      const m = new THREE.Mesh(postGeo, postMat);
      m.position.set(fx, fy + 0.62, fz);
      m.rotation.z = Math.sin(fz * 0.7) * 0.11;
      this.scene.add(m);
      wirePts.push(new THREE.Vector3(fx, fy + 0.96, fz));
    }
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x222623, roughness: 0.65, metalness: 0.6 });
    const wireGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wirePts), 48, 0.012, 4, false);
    this.scene.add(new THREE.Mesh(wireGeo, wireMat));
  }

  private buildTetherAndRift(): void {
    const riftY = greenTerrainHeight(0, 28.4) + 1.42;
    const riftMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uUrgent: { value: 0 },
        uColor: { value: new THREE.Color(DISC_COLORS.green.hex) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uUrgent;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 c = vUv * 2.0 - 1.0;
          float d = length(vec2(c.x * 1.42, c.y));
          float edge = smoothstep(1.0, 0.28, d);
          float ripple = sin(d * 18.0 - uTime * 4.2) * 0.5 + 0.5;
          vec3 col = mix(uColor * 0.72, vec3(0.92, 1.0, 0.94), ripple * 0.68);
          float alpha = edge * (0.36 + ripple * 0.26 + uUrgent * 0.34);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.entryRiftMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 2.5), riftMat);
    this.entryRiftMesh.position.set(0, riftY, 28.4);
    this.scene.add(this.entryRiftMesh);

    this.entryRiftGlow = new THREE.PointLight(0x78e69a, 2.8, 10.5, 1.7);
    this.entryRiftGlow.position.set(0, riftY, 27.6);
    this.scene.add(this.entryRiftGlow);

    // High-contrast weathered dark steel tether cable matching Blue Test's crystal-clear wayfinding!
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0x222a24,
      emissive: 0x09140c,
      emissiveIntensity: 0.42,
      roughness: 0.45,
      metalness: 0.38,
    });

    const cablePts = [
      new THREE.Vector3(0, riftY - 0.15, 28.35),
      new THREE.Vector3(0.4, greenTerrainHeight(0.4, 21) + 0.10, 21),
      new THREE.Vector3(2.8, greenTerrainHeight(2.8, 13) + 0.10, 13),
      new THREE.Vector3(8.4, greenTerrainHeight(8.4, 5) + 0.10, 5),
      new THREE.Vector3(15.2, 0.10, -0.6),
      new THREE.Vector3(18.0, 0.06, -2.7),
      new THREE.Vector3(18.0, -3.28, -6.5),
      new THREE.Vector3(19.6, -3.30, -10.8),
      new THREE.Vector3(20.5, -3.28, -14.2),
    ];
    const curve = new THREE.CatmullRomCurve3(cablePts);
    this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 0.026, 6, false), cableMat));

    // Route bunker tether neatly pinned along the South-West corner of the concrete shaft (NEVER hanging through the ladder!)
    const dropGeo = new THREE.CylinderGeometry(0.016, 0.016, 11.1, 6);
    this.bunkerTetherDrop = new THREE.Mesh(dropGeo, cableMat);
    this.bunkerTetherDrop.position.set(19.96, -8.95, -13.94);
    this.bunkerTetherDrop.visible = false;
    this.scene.add(this.bunkerTetherDrop);

    // Subtle corner-only condensation border flush against the Children's window glass (alpha = 0 in center 75% + preserves otherFilm B&W Watchers!)
    const grimeC = document.createElement('canvas');
    grimeC.width = 128;
    grimeC.height = 128;
    const gctx = grimeC.getContext('2d')!;
    const gr = gctx.createRadialGradient(64, 64, 42, 64, 64, 82);
    gr.addColorStop(0, 'rgba(6, 14, 8, 0.0)');
    gr.addColorStop(0.68, 'rgba(6, 14, 8, 0.0)');
    gr.addColorStop(1, 'rgba(3, 8, 5, 0.58)');
    gctx.fillStyle = gr;
    gctx.fillRect(0, 0, 128, 128);
    const grimeTex = new THREE.CanvasTexture(grimeC);
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      // Never overwrite destination alpha (preserves otherFilm = 0.0 B&W mask on Watchers!)
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.windowGrimeFrame = new THREE.Mesh(new THREE.PlaneGeometry(2.14, 1.50), grimeMat);
    this.windowGrimeFrame.position.set(14.23, GREEN_HOUSE2_Y + 1.48, -11.5);
    this.windowGrimeFrame.rotation.y = Math.PI * 0.5;
    this.windowGrimeFrame.visible = false;
    this.scene.add(this.windowGrimeFrame);
  }

  private buildChiaroscuroInteriorLights(): void {
    // High-contrast chiaroscuro pools inspired by Blue's Room 2 & Hub (dark corners cut by intentional pools!)
    const addPt = (color: number, intensity: number, dist: number, x: number, y: number, z: number) => {
      const l = new THREE.PointLight(color, intensity, dist, 1.85);
      l.position.set(x, y, z);
      this.scene.add(l);
      return l;
    };

    // 1. Cellar: slanted green daylight spill down shelter stairs onto boy's clothes + dim dying cellar bulb!
    addPt(0x7cd48c, 2.8, 9.0, 18.0, -0.5, -4.6);
    this.faceLight.position.set(18, -1.5, -3.6);
    this.shelterFace.material.uniforms.uKey.value.set(0.5, -0.1, -0.8);
    this.shelterFace.material.uniforms.uBright.value = 1.9;
    this.shelterFace.group.visible = false;
    this.scene.add(this.faceLight, this.shelterFace.group);
    this.buildVolumetricCone(0x78c884, 0.065, 1.4, 4.2, new THREE.Vector3(18.0, -1.35, -5.2), new THREE.Euler(0.42, 0, 0));
    this.cellarFlickerLight = addPt(0x98ad8a, 1.45, 9.0, 20.5, -1.35, -14.5);

    // 2. White Concrete Bunker: stark clinical overhead bulb cone + WARM tungsten desk lamp positioned inside actual lamp!
    this.bunkerOverheadLight = addPt(0xcbe8d2, 2.3, 10.5, 21.0, -11.9, -16.2);
    this.buildVolumetricCone(0xb2dec0, 0.055, 1.8, 2.6, new THREE.Vector3(21.0, -13.0, -16.2));
    this.bunkerDeskLight = addPt(0xffb45c, 2.8, 6.2, 24.42, -13.36, -14.76);
    addPt(0xb8d4be, 1.2, 8.0, 20.5, -8.5, -14.5); // white shaft bounce

    // 3. 1st Floor Kitchen & Living Room: restrained window moonlight pools (lantern carves shadows!)
    addPt(0x88aa8e, 1.15, 8.5, 24.8, 2.5, -11.5);
    addPt(0x8fa892, 1.15, 8.5, 17.8, 2.5, -13.0);
    addPt(0xffcc84, 0.85, 5.2, 15.35, 1.72, -8.55); // subtle dusty floor-lamp shade spill

    // 4. 2nd Floor Hallway, Master Bedroom & Children's Bedroom (restrained moonlight — zero blown-out green drywall!)
    addPt(0x7d9e82, 0.95, 7.8, 21.0, 5.6, -12.0);
    addPt(0x9ba68e, 1.1, 8.0, 25.0, 5.5, -10.6);
    addPt(0x8ac494, 1.45, 8.2, 16.0, 5.35, -11.5);
    this.windowBeamMat = this.buildVolumetricCone(
      0x86da94,
      0.04,
      1.35,
      3.6,
      new THREE.Vector3(15.6, 4.6, -11.5),
      new THREE.Euler(0, 0, -0.78)
    );
  }

  private buildTunnelPeeringFigure(): THREE.Group {
    // Terrifying sculpted Nightmare Watcher kneeling on the South cellar edge of the open hatch,
    // leaning North (-Z) right over the shaft opening so its skull & hands hang cleanly inside the
    // shaft looking STRAIGHT DOWN (-Y) at the player at the bottom of the ladder (ZERO wall clipping!).
    this.tunnelWatcherMat = createNightmareWatcherMaterial({
      instanced: false,
      rimStrength: 0.56,
      farFadeStart: 14.0,
      farFadeEnd: 34.0,
    });
    // Light from below/shaft side so the downward-facing skull & hands read starkly against the opening
    this.tunnelWatcherMat.uniforms.uKey.value.set(0.18, -0.88, 0.42);
    this.tunnelWatcherMat.uniforms.uExposure.value = 0.78;

    const g = new THREE.Group();
    // Face North (-Z) from the South rim of the shaft (opposite the North ladder & open hatch lid)
    g.rotation.y = Math.PI;
    const fallbackHead = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), this.tunnelWatcherMat);
    fallbackHead.scale.set(0.84, 1.24, 0.90);
    fallbackHead.position.set(0, 0.08, 1.35);
    g.add(fallbackHead);
    this.tunnelWatcherHead = fallbackHead;

    void loadWatcherHorrorProto()
      .then((proto) => {
        g.clear();
        const rig = instantiateWatcherHorror(proto, this.tunnelWatcherMat!);
        // Kneeling/crouched on the cellar floor (Y = -3.40) at South edge Z = -13.18;
        // bending forward (+X around local X while facing -Z) places shoulders at Z ≈ -14.45 and
        // head at Z ≈ -14.72 (dead center inside the [-15.12..-13.88] shaft opening!), facing straight down!
        rig.group.position.set(0, -0.42, 0.0);
        rig.group.rotation.x = 1.24;
        rig.head.rotation.set(0.24, 0, 0.14);
        rig.armL.rotation.set(-0.95, 0, -0.22);
        rig.armR.rotation.set(-0.95, 0, 0.22);
        g.add(rig.group);
        this.tunnelWatcherHead = rig.head;
      })
      .catch(() => {});

    g.position.set(20.5, GREEN_CELLAR_Y, -13.18);
    return g;
  }

  private buildSingleCrawlingUnclean(proto: THREE.Group): void {
    // Unified dark fog-shrouded Giant shader (deep shadowed flesh + heavy swirling mist so it's scary & hard to see!)
    this.uncleanMistMat = createHorrorUncleanMistMaterial(
      this.surfaceFogColor,
      0.0,
      new THREE.Color(0.015, 0.019, 0.014)
    );
    this.uncleanMistMat.uniforms.uMistScale.value = 0.0155;

    const viscMat = new THREE.MeshStandardMaterial({
      color: 0x160a05,
      roughness: 0.20,
      metalness: 0.08,
    });

    // Grounded colossal crawling Unclean (1.28x = ~27m prone across the dead field — torso, head & arms stay cleanly framed!)
    const cfg = { baseX: -30, baseZ: 22, phaseOffset: 0.0, speed: 0.92, scale: 1.28 };
    const uRig = instantiateUncleanGiant(proto, this.uncleanMistMat, viscMat, this.surfaceFogColor, {
      facePlusZ: false,
    });
    const root = uRig.root;
    root.scale.setScalar(cfg.scale);
    // Pitch bodyPivot forward into a true prone earth-hugging crawl so arms sweep low over the field (never pointing up!)
    uRig.bodyPivot.rotation.x = -0.52;
    const startYaw = -Math.PI * 0.44;
    root.rotation.y = startYaw;
    root.position.set(cfg.baseX, greenTerrainHeight(cfg.baseX, cfg.baseZ) - 0.5, cfg.baseZ);
    this.uncleanGroup.add(root);

    this.torsoRigs.push({
      rig: uRig,
      root,
      torso: uRig.torso,
      head: uRig.head,
      armLU: uRig.armLU,
      armLF: uRig.armLF,
      armLH: uRig.armLH,
      armRU: uRig.armRU,
      armRF: uRig.armRF,
      armRH: uRig.armRH,
      hitMeshes: uRig.hitMeshes,
      woundMarks: uRig.woundMarks,
      baseX: cfg.baseX,
      baseZ: cfg.baseZ,
      curX: cfg.baseX,
      curZ: cfg.baseZ,
      curYaw: startYaw,
      crawlPhase: cfg.phaseOffset,
      phaseOffset: cfg.phaseOffset,
      speed: cfg.speed,
      scale: cfg.scale,
      lastSlamSign: 1,
    });
  }

  public getSyncState(): GreenUncleanSyncState {
    const r = this.torsoRigs[0];
    return {
      active: this.uncleanStealthActive,
      completed: this.uncleanStealthCompleted,
      progress: this.uncleanStealthProgress,
      aggro: this.uncleanAggro,
      hunting: this.uncleanHunting,
      pos: r ? [r.curX, r.root.position.y, r.curZ] : [-48, 0, 52],
      yaw: r ? r.curYaw : -Math.PI * 0.44,
      shotsHit: this.uncleanShotsHit,
      stagger: this.uncleanStaggerTimer,
      faceLunge: this.faceLunge,
    };
  }

  public applySyncState(s: GreenUncleanSyncState): void {
    this.uncleanStealthActive = s.active;
    this.uncleanStealthCompleted = s.completed;
    this.uncleanStealthProgress = s.progress;
    this.uncleanAggro = s.aggro;
    this.uncleanHunting = s.hunting;
    this.uncleanShotsHit = s.shotsHit;
    this.uncleanStaggerTimer = s.stagger;
    this.faceLunge = s.faceLunge;
    this.uncleanGroup.visible = s.active;
    const r = this.torsoRigs[0];
    if (r) {
      r.curX = s.pos[0];
      r.curZ = s.pos[2];
      r.curYaw = s.yaw;
      r.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
      r.root.rotation.y = s.yaw;
    }
  }

  /**
   * Player fires their .38 revolver at the peering shelterFace or crawling Unclean!
   * Instead of an unfair wall-piercing kill, a solid hit makes it FLINCH BACK and recoil into the fog,
   * buying breathing room and driving it onward.
   */
  public fireAtUnclean(camera: THREE.Camera): boolean {
    if (!this.uncleanStealthActive || this.uncleanKilledPlayer || this.torsoRigs.length === 0) {
      return false;
    }
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camDir);

    // Check if player shot the peering shelterFace at the torn bulkhead doorway first!
    let hitShelterFace = false;
    if (this.shelterFace.group.visible) {
      const doorPos = new THREE.Vector3(18.0, -0.35, -2.5);
      if (this.shelterFace.rig?.head) {
        this.shelterFace.rig.head.getWorldPosition(doorPos);
      }
      const toDoor = doorPos.clone().sub(camPos);
      const dDoor = toDoor.length();
      if (dDoor < 16.0 && toDoor.normalize().dot(camDir) > 0.80) {
        hitShelterFace = true;
      }
    }

    const allMeshes = this.torsoRigs.flatMap((r) => r.hitMeshes);
    const raycaster = new THREE.Raycaster(camPos, camDir, 1.0, 180.0);
    const hits = raycaster.intersectObjects(allMeshes, false);

    const rig = this.torsoRigs[0];
    const headW = new THREE.Vector3();
    if (rig.head) {
      rig.head.getWorldPosition(headW);
    } else {
      headW.copy(rig.root.position).add(new THREE.Vector3(0, 26, 0));
    }
    const dot = headW.clone().sub(camPos).normalize().dot(camDir);
    if (!hitShelterFace && hits.length === 0 && dot < 0.86) return false;

    this.uncleanShotsHit++;
    if (this.cb.onNetworkAction) {
      this.cb.onNetworkAction('pistol_shot_unclean');
    } else {
      this.applyUncleanShotRecoil();
    }

    // Plant dark bullet crater on the smooth stretched-skin face
    const mark = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x160a05 })
    );
    const ang = (this.uncleanShotsHit - 1) * 1.45;
    mark.position.set(Math.cos(ang) * 0.9, 1.8 + Math.sin(ang) * 1.1, -2.35);
    rig.woundMarks.add(mark);

    // Spray dark brown fluid droplets from impact point!
    const sprayOrigin = hitShelterFace ? new THREE.Vector3(18.0, -0.35, -2.6) : headW;
    const sprayMat = new THREE.MeshBasicMaterial({ color: 0x3b220d });
    for (let i = 0; i < 8; i++) {
      const drop = new THREE.Mesh(new THREE.SphereGeometry(hitShelterFace ? 0.08 : 0.24, 6, 6), sprayMat);
      const spread = hitShelterFace ? 0.45 : 2.5;
      drop.position.copy(sprayOrigin).add(
        new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.8, (Math.random() - 0.5) * spread)
      );
      this.scene.add(drop);
      const velScale = hitShelterFace ? 2.6 : 7.5;
      this.uncleanSprayDrops.push({
        mesh: drop,
        vel: new THREE.Vector3((Math.random() - 0.5) * velScale, 1.4 + Math.random() * 2.8, (Math.random() - 0.5) * velScale),
        life: 1.0,
      });
    }
    return true;
  }

  /**
   * The one that looks in. Players crouching still in darkness on the cellar steps (z <= -5.2)
   * can safely watch it peer into the bulkhead without unfair kills!
   */
  private updateShelterFace(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerSpeed: number,
    lanternOn: boolean,
    crouch: number,
    safe: boolean,
    isSpectating = false
  ): void {
    const c = this.shelterFace;
    const u = this.uncleanStealthProgress;
    if (this.faceFlinchTimer > 0) {
      this.faceFlinchTimer = Math.max(0, this.faceFlinchTimer - dt);
    }
    const cue = (id: 'arrive' | 'ghost' | 'lunge', at: boolean): void => {
      if (!at || this.faceCues.has(id)) return;
      this.faceCues.add(id);
      this.cb.onShelterFace(id);
    };
    cue('arrive', u > 0.24);
    cue('ghost', u > 0.68 && !this.uncleanHunting);
    const flinchMask = 1 - THREE.MathUtils.clamp(this.faceFlinchTimer / 1.2, 0, 1);
    const here =
      THREE.MathUtils.smoothstep(u, 0.22, 0.34) *
      (1 - THREE.MathUtils.smoothstep(u, 0.62, 0.72)) *
      flinchMask;
    const nearSteps = playerPos.z > -7.8 && playerPos.x > 15 && playerPos.x < 21;
    // Safe to watch crouched in darkness from cellar steps (z <= -4.0, lantern OFF, still) + 1.5s start grace (u < 0.06)!
    const exposedToDoor =
      u >= 0.06 && (playerPos.z > -4.0 || lanternOn || (nearSteps && (playerSpeed > 0.18 || crouch < 0.28)));
    // D-064 ghost-voice trap: obeying the tone-less "come up" voice between u=0.68..0.98 springs an immediate ambush lunge!
    if (!isSpectating && this.faceFlinchTimer <= 0 && u > 0.68 && u < 0.98 && playerPos.z > -3.6 && nearSteps && !safe) {
      this.faceNoise += dt * 2.4;
    }
    if (!isSpectating && this.faceFlinchTimer <= 0 && here > 0.65 && nearSteps && !safe && exposedToDoor) {
      this.faceNoise += dt;
    } else {
      this.faceNoise = Math.max(0, this.faceNoise - dt * 0.75);
    }

    // It is already looking for you, and you are still talking
    if (!isSpectating && this.uncleanHunting && this.localVoice > 0 && playerPos.y < 0.5 && playerPos.z < -2 && playerPos.x > 14 && playerPos.x < 22) {
      this.faceNoise += dt * (1.25 + this.localVoice * 0.5);
    }

    if (this.faceNoise > 1.35 && this.faceLunge === 0) this.faceLunge = 0.02;
    if (this.faceLunge > 0) {
      if ((safe || isSpectating || this.faceFlinchTimer > 0) && this.faceLunge < 0.45) {
        this.faceLunge = Math.max(0, this.faceLunge - dt * 1.4);
      } else {
        this.faceLunge += dt;
      }
    }
    cue('lunge', this.faceLunge > 0);
    const go = THREE.MathUtils.clamp(this.faceLunge / 0.65, 0, 1);
    const show = Math.max(here, go);
    // Keep strictly ONE giant visible: when the exterior giant is actively hunting outside, don't show a duplicate face unless lunging!
    c.group.visible = show > 0.01 && (!this.uncleanHunting || go > 0.01);
    this.faceLight.intensity = 2.2 * (c.group.visible ? show : 0);
    if (!c.group.visible) return;
    // Sync shelterFace fog color every frame so it never glows brighter than the dark exterior fog!
    (c.material.uniforms.uFogColor.value as THREE.Color).copy(this.fog.color);
    c.mode = 'peer';
    c.lunge = go;
    c.headYaw = Math.sin(elapsed * 0.5) * 0.22 * (1 - go);
    c.headPitch = -0.16 - Math.sin(elapsed * 0.83) * 0.06;
    c.rear = 0;
    c.material.uniforms.uAlert.value = 0.45 + go * 0.55;
    c.material.uniforms.uCloseKill.value = go;
    c.group.rotation.y = Math.PI;
    c.update(elapsed);
    const head = c.rig?.head;
    if (!head) return;
    c.group.updateMatrixWorld(true);
    this.faceCentre ??= new THREE.Box3().setFromObject(head).getCenter(new THREE.Vector3()).sub(head.getWorldPosition(new THREE.Vector3()));
    const w = head.getWorldPosition(new THREE.Vector3()).add(this.faceCentre);
    const rest = new THREE.Vector3(18 + Math.sin(elapsed * 0.31) * 0.2, -0.05 + Math.sin(elapsed * 0.6) * 0.08, -1.8 - here * 0.45 - THREE.MathUtils.smoothstep(u, 0.44, 0.60) * 0.35);
    const away = new THREE.Vector3(19.5, 3.6, 7);
    const want = away.lerp(rest, THREE.MathUtils.smoothstep(show, 0, 1));
    if (go > 0) want.lerp(new THREE.Vector3(playerPos.x, playerPos.y + 1.3, playerPos.z + 1.5), go * go);
    c.group.position.add(want.sub(w));
    if (!isSpectating && this.faceLunge > 0.72 && !this.uncleanKilledPlayer) {
      this.uncleanKilledPlayer = true;
      this.cb.onUncleanKilledPlayer();
    }
  }

  private clearShelterFace(): void {
    this.faceCues.clear();
    this.faceLunge = 0;
    this.faceFlinchTimer = 0;
    this.faceNoise = 0;
    this.shelterFace.group.visible = false;
    this.faceLight.intensity = 0;
  }

  public resetUncleanStealthForRetry(): void {
    this.clearShelterFace();
    this.uncleanStealthActive = true;
    this.uncleanStealthCompleted = false;
    this.uncleanStealthProgress = 0;
    this.uncleanAggro = 0;
    this.voiceGrace = -1;
    this.voiceHold = 0;
    this.uncleanHunting = false;
    this.uncleanKilledPlayer = false;
    this.uncleanStaggerTimer = 0;
    this.uncleanWarningCooldown = 0;
    this.uncleanAlertLook = 0;
    this.uncleanGroup.visible = true;
    if (this.uncleanMistMat) {
      this.uncleanMistMat.uniforms.uCloseKill.value = 0.0;
      this.uncleanMistMat.uniforms.uAlert.value = 0.0;
    }
    for (const rig of this.torsoRigs) {
      rig.curX = rig.baseX;
      rig.curZ = rig.baseZ;
      rig.curYaw = -Math.PI * 0.44;
      rig.root.position.set(rig.baseX, greenTerrainHeight(rig.baseX, rig.baseZ) - 0.5, rig.baseZ);
      rig.root.rotation.set(0, rig.curYaw, 0);
    }
  }

  /** Three hundred people in their Sunday clothes, standing in the yard, facing the window. */
  private build300StaringCrowd(): void {
    const count = 300;
    let seed = 9300300;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const houseCX = 21.0;
    const houseCZ = -13.0;
    let placed = 0;
    let guard = 0;
    while (placed < count && guard < 5500) {
      guard++;
      const westBias = rand() < 0.64;
      const angle = westBias
        ? Math.PI * 0.64 + rand() * Math.PI * 0.74
        : rand() * Math.PI * 2.0;
      const dist = 12.2 + Math.pow(rand(), 0.78) * 28.5;
      const x = houseCX + Math.cos(angle) * dist;
      const z = houseCZ + Math.sin(angle) * dist;

      // Keep clear of farmhouse footprint, cellar stairwell mouth, escape cable corridor & mirror rift!
      if (x > 10.2 && x < 29.4 && z > -21.4 && z < -1.5) continue;
      if (Math.hypot(x - 18.0, z + 3.0) < 5.8) continue;
      if (Math.hypot(x - 0.0, z - 28.4) < 6.4) continue;
      if (z > -3.5 && z < 30.0) {
        const t = THREE.MathUtils.clamp((28.0 - z) / 30.5, 0, 1);
        const pathX = THREE.MathUtils.lerp(0.0, 17.5, t * t);
        if (Math.abs(x - pathX) < 2.2) continue;
      }

      const y = greenTerrainHeight(x, z);
      const yaw = Math.atan2(14.3 - x, -11.5 - z);
      const scale = 0.90 + rand() * 0.21;
      const roll = (rand() - 0.5) * 0.22;
      this.crowd.add(x, y - 0.04, z, yaw, scale, roll);
      this.crowdInitialPos.push({ x, z, yaw });
      placed++;
    }

    this.crowdGroup.add(this.crowd.group);
    this.crowd.build();
  }

  private setupColliders(): void {
    // Exterior farmhouse walls split cleanly around the South cellar stairwell mouth (X in [16.9..19.1], Z = -6.2)
    this.exteriorColliders.push(
      makeBoxFromCenter(21.0, 3.0, -13.4, 14.0, 7.0, 13.2), // main house body behind stairwell
      makeBoxFromCenter(15.5, 3.0, -6.4, 2.8, 7.0, 0.8),    // South wall West of stairwell
      makeBoxFromCenter(23.5, 3.0, -6.4, 8.8, 7.0, 0.8),    // South wall East of stairwell
      makeBoxFromCenter(16.85, 0.5, -4.5, 0.35, 2.0, 3.8),
      makeBoxFromCenter(19.15, 0.5, -4.5, 0.35, 2.0, 3.8)
    );
    this.scarecrowColliderIdx = this.exteriorColliders.length;
    this.exteriorColliders.push(makeBoxFromCenter(-2.5, 1.2, 2.0, 0.6, 2.8, 0.6));

    this.cellarColliders.push(
      makeBoxFromCenter(14.3, -1.8, -13.0, 0.4, 3.5, 13.6),
      makeBoxFromCenter(27.7, -1.8, -13.0, 0.4, 3.5, 13.6),
      makeBoxFromCenter(21.0, -1.8, -19.7, 13.6, 3.5, 0.4),
      makeBoxFromCenter(15.65, -1.8, -6.3, 2.7, 3.5, 0.4),
      makeBoxFromCenter(23.4, -1.8, -6.3, 8.8, 3.5, 0.4),
      makeBoxFromCenter(16.85, -1.8, -4.5, 0.35, 3.5, 3.8),
      makeBoxFromCenter(19.15, -1.8, -4.5, 0.35, 3.5, 3.8),
      makeBoxFromCenter(20.6, -2.0, -19.1, 10.6, 2.6, 0.7)
    );

    this.bunkerColliders.push(
      makeBoxFromCenter(16.9, -13.0, -15.0, 0.4, 3.4, 7.6),
      makeBoxFromCenter(25.1, -13.0, -15.0, 0.4, 3.4, 7.6),
      makeBoxFromCenter(21.0, -13.0, -18.6, 8.6, 3.4, 0.4),
      makeBoxFromCenter(21.0, -13.0, -11.4, 8.6, 3.4, 0.4),
      makeBoxFromCenter(18.2, -13.8, -16.9, 1.75, 1.2, 2.2),
      makeBoxFromCenter(18.0, -13.8, -13.4, 1.15, 1.2, 2.1),
      makeBoxFromCenter(23.8, -13.8, -17.0, 1.15, 1.2, 2.1),
      makeBoxFromCenter(24.35, -13.8, -14.3, 1.0, 1.2, 1.7),
      makeBoxFromCenter(19.15, -14.0, -14.85, 0.8, 1.0, 0.8)
    );

    this.house1Colliders.push(
      makeBoxFromCenter(14.2, 1.7, -13.0, 0.4, 3.4, 13.8),
      makeBoxFromCenter(27.8, 1.7, -13.0, 0.4, 3.4, 13.8),
      makeBoxFromCenter(21.0, 1.7, -19.8, 13.8, 3.4, 0.4),
      makeBoxFromCenter(21.0, 1.7, -6.2, 13.8, 3.4, 0.4),
      makeBoxFromCenter(21.65, 1.7, -7.3, 0.28, 3.4, 2.2),
      makeBoxFromCenter(21.65, 1.7, -15.55, 0.28, 3.4, 8.3),
      makeBoxFromCenter(23.85, 1.7, -17.2, 0.24, 3.4, 5.0),
      makeBoxFromCenter(27.05, 1.0, -13.5, 1.1, 2.0, 1.2),
      makeBoxFromCenter(27.15, 0.7, -9.0, 0.95, 1.2, 4.8),
      makeBoxFromCenter(24.8, 0.7, -6.85, 4.8, 1.2, 0.95),
      makeBoxFromCenter(23.6, 0.6, -12.6, 1.3, 1.0, 1.7),
      makeBoxFromCenter(15.5, 0.6, -10.2, 1.05, 1.0, 2.4),
      makeBoxFromCenter(17.15, 0.4, -10.2, 0.75, 0.8, 1.4),
      makeBoxFromCenter(16.2, 0.7, -18.4, 0.9, 1.2, 1.25),
      makeBoxFromCenter(18.5, 0.6, -15.0, 1.15, 1.1, 1.15),
      makeBoxFromCenter(17.8, 0.7, -6.58, 1.9, 1.4, 0.65) // Fireplace hearth
    );

    this.house2Colliders.push(
      makeBoxFromCenter(14.2, 4.9, -13.0, 0.4, 3.4, 13.8),
      makeBoxFromCenter(27.8, 4.9, -13.0, 0.4, 3.4, 13.8),
      makeBoxFromCenter(21.0, 4.9, -19.8, 13.8, 3.4, 0.4),
      makeBoxFromCenter(21.0, 4.9, -6.2, 13.8, 3.4, 0.4),
      makeBoxFromCenter(22.2, 4.9, -8.85, 0.26, 3.4, 4.9),
      makeBoxFromCenter(22.2, 4.9, -13.55, 0.26, 3.4, 2.1),
      makeBoxFromCenter(19.8, 4.9, -8.85, 0.26, 3.4, 4.9),
      makeBoxFromCenter(19.8, 4.9, -14.55, 0.26, 3.4, 4.1),
      makeBoxFromCenter(17.1, 4.9, -16.6, 5.4, 3.4, 0.26),
      makeBoxFromCenter(24.9, 4.9, -14.6, 5.4, 3.4, 0.26),
      makeBoxFromCenter(22.8, 4.0, -14.62, 2.2, 1.2, 0.2),
      makeBoxFromCenter(21.72, 4.0, -16.0, 0.2, 1.2, 2.8),
      makeBoxFromCenter(26.1, 3.9, -10.6, 2.15, 1.0, 1.9),
      makeBoxFromCenter(26.95, 4.4, -7.8, 0.85, 2.2, 1.55),
      makeBoxFromCenter(15.6, 3.8, -15.2, 2.0, 0.9, 1.1),
      makeBoxFromCenter(15.6, 3.8, -7.8, 2.0, 0.9, 1.1)
    );
  }

  public getCollidersForZone(zone: GreenZone): BoxCollider[] {
    let base: BoxCollider[];
    switch (zone) {
      case 'exterior':
        base = this.exteriorColliders;
        break;
      case 'cellar':
        base = this.cellarColliders;
        break;
      case 'bunker':
        base = this.bunkerColliders;
        break;
      case 'house1':
        base = this.house1Colliders;
        break;
      case 'house2':
        base = this.house2Colliders;
        break;
    }

    if (zone === 'house2') {
      const out = [...base];
      if (!this.masterDoorOpened) {
        out.push(makeBoxFromCenter(22.2, 4.6, -11.9, 0.28, 2.4, 1.25));
      }
      if (!this.kidsDoorOpened) {
        out.push(makeBoxFromCenter(19.8, 4.6, -11.9, 0.28, 2.4, 1.25));
      }
      return out;
    }
    return base;
  }

  public resolveZoneAndFloor(x: number, z: number, currentZone: GreenZone): { zone: GreenZone; floorY: number; onSilentStairs: boolean } {
    if (currentZone === 'bunker') {
      return { zone: 'bunker', floorY: GREEN_BUNKER_Y, onSilentStairs: false };
    }

    if (currentZone === 'exterior' || currentZone === 'cellar') {
      const inStairs = x >= 16.85 && x <= 19.15 && z >= -6.6 && z <= -2.6;
      if (inStairs) {
        const t = THREE.MathUtils.clamp((-2.8 - z) / 3.6, 0, 1);
        const stairY = THREE.MathUtils.lerp(0.0, GREEN_CELLAR_Y, t);
        const nextZone: GreenZone = t > 0.38 ? 'cellar' : 'exterior';
        return { zone: nextZone, floorY: stairY, onSilentStairs: false };
      }
      if (currentZone === 'cellar') {
        return { zone: 'cellar', floorY: GREEN_CELLAR_Y, onSilentStairs: false };
      }
      return { zone: 'exterior', floorY: greenTerrainHeight(x, z), onSilentStairs: false };
    }

    const inHouseStairs = x >= 21.75 && x <= 23.85 && z <= -14.6 && z >= -19.4;
    if (inHouseStairs) {
      const t = THREE.MathUtils.clamp((-14.8 - z) / 4.2, 0, 1);
      const stairY = THREE.MathUtils.lerp(GREEN_HOUSE1_Y, GREEN_HOUSE2_Y, t);
      const nextZone: GreenZone = t > 0.55 ? 'house2' : 'house1';
      return { zone: nextZone, floorY: stairY, onSilentStairs: true };
    }

    if (currentZone === 'house2') {
      return { zone: 'house2', floorY: GREEN_HOUSE2_Y, onSilentStairs: false };
    }
    return { zone: 'house1', floorY: GREEN_HOUSE1_Y, onSilentStairs: false };
  }

  private setupInteractables(): void {
    const self = this;

    this.interactables.push({
      id: 'green_bunker_hatch',
      position: new THREE.Vector3(20.5, GREEN_CELLAR_Y + 0.18, -14.5),
      size: [1.45, 0.28, 1.45],
      radius: 2.2,
      enabled: () => true,
      get label() {
        if (!self.hatchOpened) return 'E · TURN THE WHEEL';
        if (self.hatchClosedAfterBunker) return 'BULKHEAD HATCH · SEALED SHUT';
        return 'E · DOWN';
      },
      onInteract: () => {
        if (this.hatchClosedAfterBunker) return;
        if (!this.hatchOpened) {
          this.dispatchOrApply('hatch_open');
        } else {
          this.cb.onDescendBunker();
        }
      },
    });

    this.interactables.push({
      id: 'green_diary',
      position: new THREE.Vector3(20.55, GREEN_BUNKER_Y + 0.2, -16.75),
      size: [0.36, 0.16, 0.42],
      radius: 2.0,
      enabled: () => !this.diaryTaken,
      label: 'E · TAKE THE BOOK',
      onInteract: () => this.dispatchOrApply('take_diary'),
    });

    this.interactables.push({
      id: 'green_clippings',
      position: new THREE.Vector3(24.28, -13.7, -14.25),
      size: [0.46, 0.14, 0.58],
      radius: 1.9,
      enabled: () => !this.clippingsTaken,
      label: 'E · TAKE THE CLIPPINGS',
      onInteract: () => this.dispatchOrApply('take_clippings'),
    });

    this.interactables.push({
      id: 'green_revolver',
      position: new THREE.Vector3(22.02, -14.47, -16.07),
      size: [0.34, 0.16, 0.24],
      radius: 2.0,
      enabled: () => true,
      get label() {
        return self.revolverInspected ? 'EMPTY' : 'E · REVOLVER';
      },
      onInteract: () => {
        if (!this.revolverInspected) {
          this.revolverInspected = true;
          this.cb.onInspectRevolver();
        }
      },
    });

    this.interactables.push({
      id: 'green_ethernet',
      position: new THREE.Vector3(21.35, -13.24, -11.68),
      size: [0.28, 0.34, 0.14],
      radius: 1.9,
      enabled: () => true,
      get label() {
        return self.ethernetInspected ? 'NO' : 'E · TOUCH IT';
      },
      onInteract: () => this.dispatchOrApply('inspect_ethernet'),
    });

    this.interactables.push({
      id: 'green_bunker_ladder',
      position: new THREE.Vector3(20.5, GREEN_BUNKER_Y + 1.35, -15.02),
      size: [0.75, 2.5, 0.4],
      radius: 1.95,
      enabled: () => this.tunnelFigureTimer <= 0,
      label: 'E · CLIMB',
      onInteract: () => {
        // Diary + clippings suffice; Ethernet socket is an optional horror discovery (never hard-blocks exit!)
        if (!this.diaryTaken || !this.clippingsTaken) {
          (this.cb.onNeedDocumentsFirst ?? this.cb.onNeedEthernetFirst)();
          return;
        }
        if (!this.tunnelFigureSeen) {
          this.dispatchOrApply('tunnel_figure_scare');
        } else {
          this.cb.onAscendBunker();
        }
      },
    });

    this.interactables.push({
      id: 'green_kitchen_hatch_up',
      position: new THREE.Vector3(25.0, GREEN_CELLAR_Y + 1.5, -10.52),
      size: [1.05, 2.6, 0.65],
      radius: 2.1,
      enabled: () => true,
      get label() {
        if (!self.uncleanStealthCompleted) return 'HATCH · BOLTED FROM ABOVE';
        return 'E · UP';
      },
      onInteract: () => {
        if (!this.uncleanStealthCompleted) {
          this.cb.onKitchenHatchLocked();
          return;
        }
        this.dispatchOrApply('kitchen_hatch_open');
        this.cb.onKitchenHatchClimb('up');
      },
    });

    this.interactables.push({
      id: 'green_kitchen_hatch_down',
      position: new THREE.Vector3(25.0, GREEN_HOUSE1_Y + 0.24, -9.98),
      size: [1.28, 0.24, 1.28],
      radius: 2.1,
      enabled: () => this.kitchenHatchOpened,
      label: 'E · DOWN',
      onInteract: () => this.cb.onKitchenHatchClimb('down'),
    });

    this.interactables.push({
      id: 'green_fridge',
      position: new THREE.Vector3(26.75, GREEN_HOUSE1_Y + 1.14, -13.35),
      size: [1.4, 1.9, 1.15],
      radius: 2.0,
      enabled: () => !this.fridgeInspected,
      label: 'E · LOOK INSIDE',
      onInteract: () => {
        this.fridgeInspected = true;
        this.cb.onInspectFridge();
      },
    });

    this.interactables.push({
      id: 'green_laptop',
      position: new THREE.Vector3(18.6, GREEN_HOUSE1_Y + 0.78, -15.02),
      size: [0.56, 0.24, 0.48],
      radius: 1.95,
      enabled: () => true,
      get label() {
        if (self.laptopState === 'closed') return 'E · OPEN IT';
        if (self.laptopState === 'booting') return 'FAITHFUL OS · SHUTTING DOWN...';
        if (self.laptopState === 'dead') return 'E · TRY IT';
        return 'IT WON’T MOVE';
      },
      onInteract: () => {
        if (this.laptopState === 'closed') {
          this.dispatchOrApply('laptop_open');
        } else if (this.laptopState === 'dead') {
          this.dispatchOrApply('laptop_pull');
        }
      },
    });

    this.interactables.push({
      id: 'green_front_door',
      position: new THREE.Vector3(14.2, GREEN_HOUSE1_Y + 1.32, -12.8),
      size: [0.24, 2.24, 1.38],
      radius: 2.0,
      enabled: () => !this.nailedDoorInspected,
      label: 'E · FRONT DOOR',
      onInteract: () => {
        this.nailedDoorInspected = true;
        this.cb.onInspectNailedDoor();
      },
    });

    this.interactables.push({
      id: 'green_door_master',
      position: new THREE.Vector3(22.2, 4.51, -11.91),
      size: [0.22, 2.22, 1.18],
      radius: 1.95,
      enabled: () => !this.masterDoorOpened,
      label: 'E · OPEN',
      onInteract: () => this.dispatchOrApply('open_master_door'),
    });

    this.interactables.push({
      id: 'green_jewelry',
      position: new THREE.Vector3(25.95, 4.09, -10.58),
      size: [0.52, 0.16, 0.85],
      radius: 1.9,
      enabled: () => this.masterDoorOpened && !this.jewelryInspected,
      label: 'E · JEWELRY',
      onInteract: () => this.dispatchOrApply('inspect_jewelry'),
    });

    this.interactables.push({
      id: 'green_dumbwaiter',
      position: new THREE.Vector3(21.0, 4.66, -6.54),
      size: [1.06, 1.24, 0.24],
      radius: 1.9,
      enabled: () => !this.dumbwaiterInspected,
      label: 'E · DUMBWAITER',
      onInteract: () => {
        this.dumbwaiterInspected = true;
        this.cb.onInspectDumbwaiter();
      },
    });

    this.interactables.push({
      id: 'green_door_kids',
      position: new THREE.Vector3(19.8, 4.51, -11.91),
      size: [0.22, 2.22, 1.18],
      radius: 1.95,
      enabled: () => !this.kidsDoorOpened,
      label: 'E · OPEN',
      onInteract: () => this.dispatchOrApply('open_children_door'),
    });

    this.interactables.push({
      id: 'green_kids_window',
      position: new THREE.Vector3(14.22, 4.92, -11.5),
      size: [0.2, 1.5, 2.16],
      radius: 2.1,
      enabled: () => this.kidsDoorOpened && !this.windowWiped,
      label: 'E · WIPE THE GLASS',
      onInteract: () => this.dispatchOrApply('wipe_window'),
    });

    this.interactables.push({
      id: 'green_return_rift',
      position: new THREE.Vector3(0, greenTerrainHeight(0, 28.4) + 1.4, 28.0),
      size: [1.8, 2.5, 0.7],
      radius: 2.6,
      enabled: () => this.riftCloseProgress < 1.0 && !this.signalLostReason,
      get label() {
        return self.windowWiped ? 'E · GO HOME' : 'NOT YET';
      },
      onInteract: () => {
        if (!this.windowWiped) {
          this.cb.onReturnTooEarly();
          return;
        }
        this.cb.onReturnThroughRift();
      },
    });
  }

  private dispatchOrApply(action: GreenActionType): void {
    if (this.cb.onNetworkAction) {
      this.cb.onNetworkAction(action);
      return;
    }
    this.applyAction(action);
  }

  private applyUncleanShotRecoil(): void {
    // Flinch back and recoil into the fog — buys breathing room & pushes completion forward!
    this.uncleanStaggerTimer = 2.6;
    this.faceFlinchTimer = 3.2;
    this.faceLunge = 0;
    this.faceNoise = 0;
    this.uncleanAggro = Math.max(0, this.uncleanAggro - 0.55);
    this.uncleanHunting = false;
    this.uncleanStealthProgress = Math.min(0.96, this.uncleanStealthProgress + 0.24);
    if (this.cb.onUncleanShotRecoil) {
      this.cb.onUncleanShotRecoil();
    } else {
      this.cb.onUncleanAggroBellow();
    }
  }

  public applyAction(action: GreenActionType): void {
    switch (action) {
      case 'hatch_open':
        if (this.hatchOpened) return;
        this.hatchOpened = true;
        this.bunkerHatchPivot.target = -1.78;
        if (this.bunkerTetherDrop) this.bunkerTetherDrop.visible = true;
        this.cb.onHatchOpen();
        break;

      case 'take_diary':
        if (this.diaryTaken) return;
        this.diaryTaken = true;
        if (this.bookMesh) this.bookMesh.visible = false;
        this.cb.onTakeDiary();
        break;

      case 'take_clippings':
        if (this.clippingsTaken) return;
        this.clippingsTaken = true;
        if (this.clippingsMesh) this.clippingsMesh.visible = false;
        this.cb.onTakeClippings();
        break;

      case 'inspect_ethernet':
        if (this.ethernetInspected) return;
        this.ethernetInspected = true;
        this.bunkerBlob.triggerEmerge();
        this.cb.onInspectEthernet();
        break;

      case 'tunnel_figure_scare':
        if (this.tunnelFigureSeen) return;
        this.tunnelFigureSeen = true;
        this.tunnelPeeringFigure.visible = true;
        this.tunnelPeeringFigure.position.set(20.5, GREEN_CELLAR_Y, -13.18);
        this.tunnelVoidLight.intensity = 4.6;
        this.tunnelFigureTimer = 3.8;
        this.tunnelFigureWithdrawing = false;
        this.cb.onTunnelFigureScare();
        break;

      case 'close_hatch_after_bunker':
        if (this.hatchClosedAfterBunker) return;
        this.hatchClosedAfterBunker = true;
        this.bunkerHatchPivot.target = 0.0;
        if (this.bunkerTetherDrop) this.bunkerTetherDrop.visible = false;
        break;

      case 'start_unclean_stealth':
        if (this.uncleanStealthActive || this.uncleanStealthCompleted) return;
        this.uncleanStealthActive = true;
        this.uncleanStealthProgress = 0;
        this.uncleanGroup.visible = true;
        if (this.grassMat) this.grassMat.uniforms.uWindBoost.value = 1.65;
        (this.skyDome.material as THREE.ShaderMaterial).uniforms.uThreat.value = 0.65;
        this.cb.onUncleanStealthStart();
        break;

      case 'complete_unclean_stealth':
        if (this.uncleanStealthCompleted) return;
        this.uncleanStealthActive = false;
        this.uncleanStealthCompleted = true;
        this.uncleanStealthProgress = 1;
        this.uncleanGroup.visible = false;
        if (this.grassMat) this.grassMat.uniforms.uWindBoost.value = 1.05;
        (this.skyDome.material as THREE.ShaderMaterial).uniforms.uThreat.value = 0.28;
        this.cb.onUncleanStealthComplete();
        break;

      case 'pistol_shot_unclean':
        if (!this.uncleanStealthActive || this.uncleanKilledPlayer) return;
        this.applyUncleanShotRecoil();
        break;

      case 'kitchen_hatch_open':
        if (this.kitchenHatchOpened) return;
        this.kitchenHatchOpened = true;
        this.kitchenHatchPivot.target = -1.72;
        break;

      case 'laptop_open':
        if (this.laptopState !== 'closed') return;
        this.laptopState = 'booting';
        this.laptopTargetOpen = 1.0;
        this.laptopScreenTimer = 2.6;
        if (this.laptopScreenMat) {
          this.laptopScreenMat.color.setHex(0xffffff);
          this.laptopScreenMat.emissiveIntensity = 1.9;
        }
        this.laptopGlowLight.intensity = 2.8;
        this.cb.onLaptopOpen();
        break;

      case 'laptop_pull':
        if (this.laptopState !== 'dead') return;
        this.laptopState = 'stuck';
        this.laptopLiftTimer = 1.5;
        this.cb.onLaptopStuckPull();
        break;

      case 'open_master_door':
        if (this.masterDoorOpened) return;
        this.masterDoorOpened = true;
        this.masterDoorPivot.target = 1.48;
        this.cb.onOpenMasterDoor();
        break;

      case 'inspect_jewelry':
        if (this.jewelryInspected) return;
        this.jewelryInspected = true;
        this.cb.onInspectJewelry();
        break;

      case 'open_children_door':
        if (this.kidsDoorOpened) return;
        this.kidsDoorOpened = true;
        this.kidsDoorPivot.target = -1.48;
        this.cb.onOpenChildrenDoor();
        break;

      case 'wipe_window':
        if (this.windowWiped) return;
        this.windowWiped = true;
        this.crowdRevealed = true;
        if (this.dustyWindowMesh) this.dustyWindowMesh.visible = false;
        if (this.windowGrimeFrame) this.windowGrimeFrame.visible = true;
        if (this.windowBeamMat) this.windowBeamMat.uniforms.uOpacity.value = 0.0;
        if (this.entryRiftMesh) (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uUrgent.value = 1.0;
        if (this.grassMat) this.grassMat.uniforms.uWindBoost.value = 1.95;
        this.crop.flatten = 0.92;
        (this.skyDome.material as THREE.ShaderMaterial).uniforms.uThreat.value = 0.56;
        this.crowd.material.uniforms.uExposure.value = 0.54;
        this.crowdGroup.visible = true;
        this.crowd.update(new THREE.Vector3(14.3, 4.8, -11.5), 0, true);
        this.cb.onWipeWindowReveal300();
        break;

      case 'groaning_vibration':
        if (this.groanTriggered) return;
        this.groanTriggered = true;
        this.cb.onGroaningVibration();
        break;
    }
  }

  public getSnapshot(tapeTimeSec: number): GreenWorldSnapshot {
    return {
      hatchOpened: this.hatchOpened,
      diaryTaken: this.diaryTaken,
      clippingsTaken: this.clippingsTaken,
      ethernetInspected: this.ethernetInspected,
      tunnelFigureSeen: this.tunnelFigureSeen,
      hatchClosedAfterBunker: this.hatchClosedAfterBunker,
      uncleanStealthActive: this.uncleanStealthActive,
      uncleanStealthCompleted: this.uncleanStealthCompleted,
      uncleanStealthProgress: this.uncleanStealthProgress,
      kitchenHatchOpened: this.kitchenHatchOpened,
      laptopState: this.laptopState,
      masterDoorOpened: this.masterDoorOpened,
      jewelryInspected: this.jewelryInspected,
      kidsDoorOpened: this.kidsDoorOpened,
      windowWiped: this.windowWiped,
      groanTriggered: this.groanTriggered,
      tapeTimeSec,
    };
  }

  public applySnapshot(snap: GreenWorldSnapshot): void {
    if (snap.hatchOpened && !this.hatchOpened) {
      this.hatchOpened = true;
      this.bunkerHatchPivot.target = -1.78;
      if (this.bunkerTetherDrop) this.bunkerTetherDrop.visible = true;
    }
    if (snap.diaryTaken) {
      this.diaryTaken = true;
      if (this.bookMesh) this.bookMesh.visible = false;
    }
    if (snap.clippingsTaken) {
      this.clippingsTaken = true;
      if (this.clippingsMesh) this.clippingsMesh.visible = false;
    }
    if (snap.ethernetInspected) {
      this.ethernetInspected = true;
      this.bunkerBlob.snapEmerged();
    }
    if (snap.tunnelFigureSeen) this.tunnelFigureSeen = true;
    if (snap.hatchClosedAfterBunker) {
      this.hatchClosedAfterBunker = true;
      this.bunkerHatchPivot.target = 0;
      if (this.bunkerTetherDrop) this.bunkerTetherDrop.visible = false;
    }
    this.uncleanStealthActive = snap.uncleanStealthActive;
    this.uncleanStealthCompleted = snap.uncleanStealthCompleted;
    this.uncleanStealthProgress = snap.uncleanStealthProgress;
    this.uncleanGroup.visible = this.uncleanStealthActive;
    if (snap.kitchenHatchOpened) {
      this.kitchenHatchOpened = true;
      this.kitchenHatchPivot.target = -1.72;
    }
    this.laptopState = snap.laptopState;
    if (this.laptopState !== 'closed') {
      this.laptopTargetOpen = 1.0;
    }
    if (snap.masterDoorOpened) {
      this.masterDoorOpened = true;
      this.masterDoorPivot.target = 1.48;
    }
    if (snap.jewelryInspected) this.jewelryInspected = true;
    if (snap.kidsDoorOpened) {
      this.kidsDoorOpened = true;
      this.kidsDoorPivot.target = -1.48;
    }
    if (snap.windowWiped) {
      this.windowWiped = true;
      this.crowdRevealed = true;
      if (this.dustyWindowMesh) this.dustyWindowMesh.visible = false;
      this.crowdGroup.visible = true;
    }
    this.groanTriggered = snap.groanTriggered;
  }

  /** Reset post-window escape sprint cleanly after a Signal Lost failure so retry starts fresh. */
  public resetWindowEscapeForRetry(): void {
    this.lingerElapsed = 0;
    this.riftCloseProgress = 0;
    this.signalLostReason = null;
    this.houseLingerStage = 0;
    this.crowdStepTimer = 2.8;
    this.watcherEncircleTimer = 0;
    this.watcherCloseWarned = false;
    this.riftWarn55 = false;
    this.riftWarn68 = false;
    this.riftWarn84 = false;
    this.groanTriggered = false;
    this.restoreCrowdPositions();
    if (this.entryRiftMesh) {
      this.entryRiftMesh.visible = true;
      this.entryRiftMesh.scale.set(1, 1, 1);
      (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uUrgent.value = 1.0;
    }
    if (this.entryRiftGlow) {
      this.entryRiftGlow.intensity = 5.2;
    }
  }

  private restoreCrowdPositions(): void {
    const n = Math.min(this.crowd.members.length, this.crowdInitialPos.length);
    for (let i = 0; i < n; i++) {
      const m = this.crowd.members[i];
      const init = this.crowdInitialPos[i];
      m.x = init.x;
      m.z = init.z;
      m.y = greenTerrainHeight(init.x, init.z) - 0.04;
      m.yaw = init.yaw;
    }
    if (this.crowdRevealed) {
      this.crowd.update(new THREE.Vector3(14.3, 4.85, -11.5), 0, true);
    }
  }

  /** Step all 300 Watchers slightly inward toward `goal`, keeping them outside house, stairs & mirror rift. */
  private advanceCrowdToward(
    goalX: number,
    goalZ: number,
    stepMin: number,
    stepMax: number,
    keepStairsClear = false
  ): { nearest: number; nearestX: number; nearestZ: number } {
    let nearest = Infinity;
    let nearestX = goalX;
    let nearestZ = goalZ;
    for (let i = 0; i < this.crowd.members.length; i++) {
      const m = this.crowd.members[i];
      // Slight deterministic angular spread so Watchers encircle instead of collapsing into a single point!
      const spreadAngle = ((i * 2.39996) % (Math.PI * 2));
      const ringR = 1.8 + (i % 7) * 0.45;
      const tx = goalX + Math.cos(spreadAngle) * ringR;
      const tz = goalZ + Math.sin(spreadAngle) * ringR;
      const dx = tx - m.x;
      const dz = tz - m.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.15) {
        const step = Math.min(Math.max(0, d - 1.1), stepMin + (((i * 37) % 11) / 10) * (stepMax - stepMin));
        const nx = m.x + (dx / d) * step;
        const nz = m.z + (dz / d) * step;
        const insideHouse = nx > 13.5 && nx < 28.5 && nz > -20.5 && nz < -5.6;
        const blocksStairs = keepStairsClear && nx > 15.0 && nx < 21.0 && nz > -6.8 && nz < 1.2;
        const blocksRift = Math.hypot(nx - 0.0, nz - 28.4) < 3.4;
        if (!insideHouse && !blocksStairs && !blocksRift) {
          m.x = nx;
          m.z = nz;
          m.y = greenTerrainHeight(nx, nz) - 0.04;
        }
      }
      const nd = Math.hypot(goalX - m.x, goalZ - m.z);
      if (nd < nearest) {
        nearest = nd;
        nearestX = m.x;
        nearestZ = m.z;
      }
    }
    return { nearest, nearestX, nearestZ };
  }

  /** Find closest Watcher distance to (goalX, goalZ) without sliding them smoothly. */
  private nearestCrowdMember(goalX: number, goalZ: number): { nearest: number; nearestX: number; nearestZ: number } {
    let nearest = Infinity;
    let nearestX = goalX;
    let nearestZ = goalZ;
    for (let i = 0; i < this.crowd.members.length; i++) {
      const m = this.crowd.members[i];
      const nd = Math.hypot(goalX - m.x, goalZ - m.z);
      if (nd < nearest) {
        nearest = nd;
        nearestX = m.x;
        nearestZ = m.z;
      }
    }
    return { nearest, nearestX, nearestZ };
  }

  public reset(): void {
    this.clearShelterFace();
    this.bunkerBlob.reset();
    this.lingerElapsed = 0;
    this.riftCloseProgress = 0;
    this.signalLostReason = null;
    this.houseLingerStage = 0;
    this.crowdStepTimer = 2.8;
    this.watcherEncircleTimer = 0;
    this.watcherCloseWarned = false;
    this.fenceWatcherSeen = false;
    this.fenceWatcher.group.visible = true;
    this.riftWarn55 = false;
    this.riftWarn68 = false;
    this.riftWarn84 = false;
    if (this.ethernetPlateObj) {
      this.ethernetPlateObj.position.copy(this.ethernetPlateOriginPos);
      this.ethernetPlateObj.rotation.copy(this.ethernetPlateOriginRot);
      this.ethernetPlateObj.visible = true;
    }
    if (this.ethernetPortObj) {
      this.ethernetPortObj.visible = true;
    }
    this.restoreCrowdPositions();
    this.crop.flatten = 0;
    this.crowdStepTimer = 1.2;
    this.scarecrowTurned = false;
    this.scarecrowMovedToYard = false;
    this.scarecrowFacing = 0;
    if (this.scarecrow) {
      const baseY = greenTerrainHeight(-2.5, 2) - 0.05;
      this.scarecrow.position.set(-2.5, baseY, 2);
      this.scarecrow.rotation.y = 0;
      this.scarecrow.userData.moved = false;
    }
    if (this.scarecrowColliderIdx >= 0) {
      const baseY = greenTerrainHeight(-2.5, 2);
      this.exteriorColliders[this.scarecrowColliderIdx] = makeBoxFromCenter(-2.5, baseY + 1.2, 2.0, 0.6, 2.8, 0.6);
    }
    this.hatchOpened = false;
    this.bunkerEntered = false;
    this.diaryTaken = false;
    this.clippingsTaken = false;
    this.revolverInspected = false;
    this.ethernetInspected = false;
    this.tunnelFigureSeen = false;
    this.hatchClosedAfterBunker = false;
    this.uncleanStealthActive = false;
    this.uncleanStealthCompleted = false;
    this.uncleanStealthProgress = 0;
    this.uncleanAggro = 0;
    this.uncleanHunting = false;
    this.uncleanKilledPlayer = false;
    this.uncleanShotsHit = 0;
    this.uncleanStaggerTimer = 0;
    this.uncleanAlertLook = 0;
    this.kitchenHatchOpened = false;
    this.fridgeInspected = false;
    this.laptopState = 'closed';
    this.laptopOpenBlend = 0;
    this.laptopTargetOpen = 0;
    this.laptopScreenTimer = -1;
    this.laptopLiftTimer = 0;
    this.nailedDoorInspected = false;
    this.masterDoorOpened = false;
    this.kidsDoorOpened = false;
    this.dumbwaiterInspected = false;
    this.jewelryInspected = false;
    this.windowWiped = false;
    this.crowdRevealed = false;
    this.groanTriggered = false;
    this.tunnelFigureTimer = -1;
    this.tunnelPeeringFigure.visible = false;
    this.tunnelVoidLight.intensity = 0;
    this.uncleanGroup.visible = false;
    this.crowdGroup.visible = false;

    this.bunkerHatchPivot.current = 0;
    this.bunkerHatchPivot.target = 0;
    this.kitchenHatchPivot.current = 0;
    this.kitchenHatchPivot.target = 0;
    this.masterDoorPivot.current = 0;
    this.masterDoorPivot.target = 0;
    this.kidsDoorPivot.current = 0;
    this.kidsDoorPivot.target = 0;

    if (this.bunkerTetherDrop) this.bunkerTetherDrop.visible = false;
    if (this.bookMesh) this.bookMesh.visible = true;
    if (this.clippingsMesh) this.clippingsMesh.visible = true;
    if (this.dustyWindowMesh) this.dustyWindowMesh.visible = true;
    if (this.windowGrimeFrame) this.windowGrimeFrame.visible = false;
    if (this.windowBeamMat) this.windowBeamMat.uniforms.uOpacity.value = 0.06;
    if (this.grassMat) this.grassMat.uniforms.uWindBoost.value = 1.0;
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uThreat.value = 0.0;
    if (this.entryRiftMesh) {
      this.entryRiftMesh.visible = true;
      this.entryRiftMesh.scale.set(1, 1, 1);
      (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uUrgent.value = 0.0;
    }
    if (this.laptopScreenMat) {
      this.laptopScreenMat.emissiveIntensity = 0;
      this.laptopScreenMat.color.setHex(0x161c17);
    }
    this.laptopGlowLight.intensity = 0;
  }

  public getCurrentObjectiveHint(zone: GreenZone): string {
    if (this.groanTriggered) return 'GET OUT';
    if (this.windowWiped) return 'GO HOME';
    if (zone === 'house1') return this.laptopState === 'closed' ? 'THE LIVING ROOM' : 'UPSTAIRS';
    if (zone === 'house2') return this.kidsDoorOpened ? 'THE WINDOW' : this.masterDoorOpened ? 'THE OTHER DOOR' : 'TWO DOORS';
    if (this.uncleanStealthActive) return this.uncleanHunting ? 'BACK INTO THE DARK' : this.hearsVoices ? 'CROUCH · LIGHT OFF · QUIET' : 'CROUCH · LIGHT OFF';
    if (this.uncleanStealthCompleted) return 'THE HATCH ABOVE YOU';
    if (this.hatchClosedAfterBunker) return 'LOOK OUTSIDE';
    if (zone === 'bunker' || this.bunkerEntered) {
      if (!this.diaryTaken) return 'THE BOOK';
      if (!this.clippingsTaken) return 'THE CLIPPINGS';
      return 'CLIMB';
    }
    if (this.hatchOpened) return 'DOWN';
    return zone === 'exterior' ? 'THE HOUSE' : 'A HATCH IN THE FLOOR';
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    zone: GreenZone,
    crouchBlend: number,
    lanternOn: boolean,
    speedRatio: number,
    isHostOrSolo: boolean,
    isSpectating = false,
    allPlayerPositions?: GreenExtraPlayerState[]
  ): { dreadBoost: number } {
    let dreadBoost = 0;

    // 1. Anchor sky dome to camera & drive wind grass + rift shaders (exact Blue pattern!)
    this.skyDome.position.copy(camera.position);
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsed;
    if (this.grassMat) {
      this.grassMat.uniforms.uTime.value = elapsed;
    }
    this.updateScarecrow(playerPos, camera, zone);
    const showFoliage = zone === 'exterior' || zone === 'cellar' || zone === 'house1' || zone === 'house2';
    this.crop.mesh.visible = showFoliage;
    if (this.grassInst) this.grassInst.visible = showFoliage;
    this.crop.update(elapsed, this.fog.color, this.fog.density);
    if (this.entryRiftMesh) {
      (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsed;
    }
    if (this.entryRiftGlow && !this.crowdRevealed) {
      this.entryRiftGlow.intensity = 2.6 + Math.sin(elapsed * 3.0) * 0.65;
    }

    if (this.tunnelWatcherMat) {
      this.tunnelWatcherMat.uniforms.uTime.value = elapsed;
    }
    if (this.uncleanMistMat) {
      this.uncleanMistMat.uniforms.uTime.value = elapsed;
      this.uncleanMistMat.uniforms.uStagger.value = THREE.MathUtils.clamp(this.uncleanStaggerTimer / 1.8, 0, 1);
      this.uncleanMistMat.uniforms.uAlert.value = THREE.MathUtils.lerp(
        this.uncleanMistMat.uniforms.uAlert.value,
        this.uncleanHunting ? 1.0 : this.uncleanAlertLook * 0.5,
        dt * 3.0
      );
    }
    for (const r of this.torsoRigs) {
      r.rig.fogShroudMat.uniforms.uTime.value = elapsed;
      (r.rig.fogShroudMat.uniforms.uFogColor.value as THREE.Color).copy(this.fog.color);
    }

    // 2. Fixed world-space drifting atmospheric dust motes (NEVER follow the camera/player!)
    if (this.dustPoints && this.dustBasePositions) {
      const indoors = zone !== 'exterior';
      this.dustPoints.visible = indoors;
      if (indoors) {
        const pAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
        const arr = pAttr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = this.dustBasePositions[i];
          const by = this.dustBasePositions[i + 1];
          const bz = this.dustBasePositions[i + 2];
          arr[i] = bx + Math.sin(elapsed * 0.34 + i * 0.7) * 0.16;
          arr[i + 1] = by + Math.cos(elapsed * 0.26 + i * 1.1) * 0.12;
          arr[i + 2] = bz + Math.sin(elapsed * 0.29 + i * 1.3) * 0.16;
        }
        pAttr.needsUpdate = true;
      }
    }

    // 3. Flickering weak cellar bulb & subtle bunker desk lamp warmth
    if (this.cellarFlickerLight) {
      const f = Math.sin(elapsed * 23.0) * Math.sin(elapsed * 11.3);
      this.cellarFlickerLight.intensity = f > 0.58 ? 0.42 : 1.55 + Math.sin(elapsed * 5.0) * 0.12;
    }
    if (this.bunkerDeskLight) {
      this.bunkerDeskLight.intensity = 2.8 + Math.sin(elapsed * 6.5) * 0.14;
    }

    // 4. Smoothly adapt fog & daylight — keep post-wipe window skyline readable so Silver Feathers & 300 Watchers stand out!
    const windowNightmare = this.windowWiped && (zone === 'house2' || zone === 'exterior');
    const giantFog = this.uncleanStealthActive;
    const outdoorVis =
      zone === 'exterior'
        ? windowNightmare
          ? 0.56
          : giantFog
            ? 0.58
            : 1.0
        : zone === 'house2'
          ? windowNightmare
            ? 0.68
            : 0.62
          : 0.18;
    const targetFogColor =
      windowNightmare
        ? this.windowGloomFogColor
        : giantFog && (zone === 'exterior' || zone === 'cellar')
          ? this.windowGloomFogColor
          : zone === 'exterior'
            ? this.surfaceFogColor
            : zone === 'bunker'
              ? this.bunkerFogColor
              : this.interiorFogColor;
    const targetFogDensity =
      zone === 'exterior'
        ? windowNightmare || giantFog
          ? 0.020
          : 0.0195
        : zone === 'house2'
          ? windowNightmare
            ? 0.0095
            : 0.0155
          : zone === 'bunker'
            ? 0.022
            : 0.030;
    this.fog.color.lerp(targetFogColor, Math.min(1, dt * 4.5));
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, targetFogDensity, Math.min(1, dt * 4.5));
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.fog.color);
    }
    if (this.grassMat) {
      (this.grassMat.uniforms.uFogColor.value as THREE.Color).copy(this.fog.color);
      this.grassMat.uniforms.uFogDensity.value = this.fog.density;
    }
    if (this.uncleanMistMat) {
      (this.uncleanMistMat.uniforms.uFogColor.value as THREE.Color).copy(this.fog.color);
    }
    ((this.skyDome.material as THREE.ShaderMaterial).uniforms.uFogColor.value as THREE.Color).copy(this.fog.color);
    this.sun.intensity = THREE.MathUtils.lerp(this.sun.intensity, 0.82 * outdoorVis, Math.min(1, dt * 4.0));
    this.hemi.intensity = THREE.MathUtils.lerp(
      this.hemi.intensity,
      zone === 'exterior' ? (windowNightmare ? 0.48 : 0.74) : zone === 'house2' && windowNightmare ? 0.44 : 0.28,
      Math.min(1, dt * 4.0)
    );
    this.skyDome.visible = zone === 'exterior' || zone === 'house2';

    // 5. Animate hinged doors & hatches
    for (const piv of [this.bunkerHatchPivot, this.kitchenHatchPivot, this.masterDoorPivot, this.kidsDoorPivot]) {
      if (!piv.obj) continue;
      piv.current = THREE.MathUtils.lerp(piv.current, piv.target, Math.min(1, dt * piv.speed * 2.5));
      piv.obj.rotation.copy(piv.baseRot);
      piv.obj.rotation[piv.axis] += piv.current;
    }

    // Update Bunker Pitiful Wall-Trapped Amalgam Blob & Farmland Militia Stalker
    this.playerSlowFactor = 1.0;
    const blobRes = this.bunkerBlob.update(dt, elapsed, playerPos, camera, lanternOn, zone === 'bunker');
    // Force the crooked Ethernet wall faceplate off the concrete & tumble it to the bunker floor as the blob oozes out!
    if (this.ethernetPlateObj) {
      const popT = THREE.MathUtils.clamp(this.bunkerBlob.emergeProgress / 0.26, 0, 1);
      if (popT <= 0.001) {
        this.ethernetPlateObj.position.copy(this.ethernetPlateOriginPos);
        this.ethernetPlateObj.rotation.copy(this.ethernetPlateOriginRot);
      } else {
        const dropEase = popT * popT;
        this.ethernetPlateObj.position.set(
          this.ethernetPlateOriginPos.x + popT * 0.14,
          THREE.MathUtils.lerp(this.ethernetPlateOriginPos.y, GREEN_BUNKER_Y + 0.025, dropEase),
          this.ethernetPlateOriginPos.z - popT * 0.42
        );
        this.ethernetPlateObj.rotation.set(
          this.ethernetPlateOriginRot.x - popT * 1.42,
          this.ethernetPlateOriginRot.y + popT * 0.48,
          this.ethernetPlateOriginRot.z + popT * 0.62
        );
      }
    }
    if (this.ethernetPortObj) {
      this.ethernetPortObj.visible = this.bunkerBlob.emergeProgress < 0.08;
    }
    if (zone === 'bunker') {
      const blobPos = new THREE.Vector3(21.35, GREEN_BUNKER_Y + 1.26, -12.05);
      if (blobRes.muffledTick) {
        this.cb.onWallBlobMumble(blobPos, true, null);
      } else if (blobRes.mumbleTick) {
        this.cb.onWallBlobMumble(blobPos, false, blobRes.whisperLine);
      }
      if (blobRes.screechTick) {
        this.cb.onWallBlobScreech(blobPos);
      }
      if (this.bunkerOverheadLight) {
        if (blobRes.pain > 0.15) {
          const flick = Math.sin(elapsed * 41.0) * Math.sin(elapsed * 19.0) > 0.25 ? 0.45 : 2.3;
          this.bunkerOverheadLight.intensity = flick;
        } else {
          this.bunkerOverheadLight.intensity = 2.3;
        }
        this.bunkerBlob.setRoomLight(this.bunkerOverheadLight.intensity / 2.3);
      }
      if (blobRes.proximity > 0.2) {
        dreadBoost = Math.max(dreadBoost, blobRes.proximity * 0.36 + blobRes.pain * 0.45);
      }
    }
    if (zone === 'exterior' && this.fenceWatcher.group.visible) {
      // Distant motionless monochrome silhouette by the west fence; vanishes on look-away/blink after being spotted!
      this.fenceWatcher.update(elapsed);
      this.fenceWatcher.face(camera.position, 0.12);
      this._scareTo.set(
        this.fenceWatcher.group.position.x - camera.position.x,
        1.55 - camera.position.y,
        this.fenceWatcher.group.position.z - camera.position.z
      );
      const fwDist = this._scareTo.length();
      camera.getWorldDirection(this._scareDir);
      const fwDot = fwDist > 0.01 ? this._scareTo.divideScalar(fwDist).dot(this._scareDir) : 0;
      if (fwDist < 38 && fwDot > 0.65) {
        this.fenceWatcherSeen = true;
        dreadBoost = Math.max(dreadBoost, THREE.MathUtils.clamp(1 - fwDist / 38, 0.12, 0.45));
      } else if (this.fenceWatcherSeen && fwDot < 0.25) {
        this.fenceWatcher.group.visible = false;
      }
      if (fwDist < 12.5) {
        this.fenceWatcher.group.visible = false;
      }
    }

    // 6. Gently swaying broken cellar light fixtures
    if (this.cellarLamp1) {
      this.cellarLamp1.position.x = this.cellarLamp1BaseX + Math.sin(elapsed * 1.15) * 0.06;
      this.cellarLamp1.rotation.z = Math.sin(elapsed * 1.15) * 0.09;
    }
    if (this.cellarLamp2) {
      this.cellarLamp2.position.x = this.cellarLamp2BaseX + Math.cos(elapsed * 0.92 + 1.1) * 0.05;
      this.cellarLamp2.rotation.z = Math.cos(elapsed * 0.92 + 1.1) * 0.08;
    }

    // 7. Faithful OS Laptop lid open (quaternion local-Z hinge opens upright facing the player!), abrupt power-off, and fused cushion lift
    this.laptopOpenBlend = THREE.MathUtils.lerp(this.laptopOpenBlend, this.laptopTargetOpen, Math.min(1, dt * 4.2));
    if (this.laptopLidObj && this.laptopScrObj) {
      const hingeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.75 * this.laptopOpenBlend);
      this.laptopLidObj.quaternion.copy(this.laptopLidBaseQuat).multiply(hingeQ);
      this.laptopScrObj.quaternion.copy(this.laptopScrBaseQuat).multiply(hingeQ);
    }
    if (this.laptopScreenTimer > 0) {
      this.laptopScreenTimer -= dt;
      if (this.laptopScreenTimer <= 0) {
        this.laptopScreenTimer = -1;
        this.laptopState = 'dead';
        if (this.laptopScreenMat) {
          this.laptopScreenMat.emissiveIntensity = 0.0;
          this.laptopScreenMat.color.setHex(0x121714);
        }
        this.laptopGlowLight.intensity = 0.0;
        this.cb.onLaptopPowerOff();
      }
    }
    if (this.laptopLiftTimer > 0) {
      this.laptopLiftTimer = Math.max(0, this.laptopLiftTimer - dt);
      const lift = Math.sin((this.laptopLiftTimer / 1.5) * Math.PI) * 0.24;
      if (this.reclinerCushionObj) this.reclinerCushionObj.position.y = this.cushionOriginY + lift;
      if (this.laptopBaseObj) this.laptopBaseObj.position.y = this.laptopBaseOriginY + lift;
      if (this.laptopLidObj) this.laptopLidObj.position.y = this.laptopLidOriginY + lift;
      if (this.laptopScrObj) this.laptopScrObj.position.y = this.laptopScrOriginY + lift;
    }

    // 8. Forced Terrifying Tunnel Peering Horror -> looms over the bright circular rim dripping dark drops down the shaft!
    if (this.tunnelFigureTimer > 0) {
      this.tunnelFigureTimer -= dt;
      dreadBoost = Math.max(dreadBoost, 0.92);
      if (this.tunnelWatcherHead) {
        this.tunnelWatcherHead.rotation.z = 0.16 + computeUncannyTwitch(elapsed * 1.4, 7.7);
      }
      // Drip dark viscous droplets down the white shaft right past the player's upturned lens!
      this.tunnelDripAccum += dt;
      if (this.tunnelDripAccum > 0.32 && !this.tunnelFigureWithdrawing && this.tunnelDrips.length < 10) {
        this.tunnelDripAccum = 0;
        const drop = new THREE.Mesh(
          new THREE.SphereGeometry(0.032, 6, 6),
          new THREE.MeshBasicMaterial({ color: 0x261408 })
        );
        drop.position.set(20.5 + (Math.random() - 0.5) * 0.35, -3.7, -14.4 + (Math.random() - 0.5) * 0.35);
        this.scene.add(drop);
        this.tunnelDrips.push({ mesh: drop, velY: -4.2, life: 2.2 });
      }
      if (this.tunnelFigureTimer < 0.85) {
        this.tunnelFigureWithdrawing = true;
      }
      if (this.tunnelFigureWithdrawing) {
        // Pull back South along the cellar floor (never floating up into midair!)
        this.tunnelPeeringFigure.position.z += dt * 1.45;
        this.tunnelPeeringFigure.position.y = GREEN_CELLAR_Y;
        this.tunnelVoidLight.intensity = Math.max(0, this.tunnelVoidLight.intensity - dt * 5.5);
      }
      if (this.tunnelFigureTimer <= 0) {
        this.tunnelFigureTimer = -1;
        this.tunnelPeeringFigure.visible = false;
        this.tunnelVoidLight.intensity = 0;
        this.cb.onAscendBunker();
      }
    }
    for (let i = this.tunnelDrips.length - 1; i >= 0; i--) {
      const d = this.tunnelDrips[i];
      d.life -= dt;
      d.velY -= 9.8 * dt;
      d.mesh.position.y += d.velY * dt;
      if (d.life <= 0 || d.mesh.position.y < GREEN_BUNKER_Y) {
        this.scene.remove(d.mesh);
        this.tunnelDrips.splice(i, 1);
      }
    }
    for (let i = this.uncleanSprayDrops.length - 1; i >= 0; i--) {
      const p = this.uncleanSprayDrops[i];
      p.life -= dt;
      p.vel.y -= 11.0 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.uncleanSprayDrops.splice(i, 1);
      }
    }

    // 9. Trigger Crawling Torso Unclean Stealth Watch when approaching cellar shelter steps after bunker!
    if (
      !isSpectating &&
      isHostOrSolo &&
      this.hatchClosedAfterBunker &&
      !this.uncleanStealthActive &&
      !this.uncleanStealthCompleted &&
      playerPos.x > 16.5 &&
      playerPos.x < 19.6 &&
      playerPos.z > -6.8 &&
      playerPos.z < -4.2
    ) {
      this.dispatchOrApply('start_unclean_stealth');
    }

    // 10. Unified 26-second Doorway Stealth Setpiece (allows the D-064 ghost-voice trap at u=0.68 to play out!)
    if (this.uncleanStealthActive && (!this.uncleanKilledPlayer || isSpectating)) {
      dreadBoost = Math.max(dreadBoost, this.uncleanHunting ? 0.96 : 0.68);
      const stealthDurationSec = 26.0;
      if (isHostOrSolo && !this.uncleanHunting) {
        this.uncleanStealthProgress = Math.min(1.0, this.uncleanStealthProgress + dt / stealthDurationSec);
      }
      if (this.uncleanStaggerTimer > 0) {
        this.uncleanStaggerTimer = Math.max(0, this.uncleanStaggerTimer - dt);
      }

      this.uncleanWarningCooldown = Math.max(0, this.uncleanWarningCooldown - dt);
      const evalPlayerStealth = (
        pPos: THREE.Vector3,
        pZone: GreenZone,
        pLantern: boolean,
        pCrouch: number,
        pSpeed: number,
        pVoice: number
      ) => {
        const outOpen = pZone === 'exterior' && pPos.z > -2.4;
        const crouchedSafeOnSteps =
          pZone === 'cellar' && pPos.z <= -4.0 && !pLantern && pCrouch >= 0.28 && pSpeed < 0.16;
        const deepDark = pZone === 'cellar' && pPos.z < -7.5 && !pLantern;
        // The dark hides you. It does not hide your voice, but it is further to listen.
        const voice = pZone === 'cellar' ? pVoice * (pPos.z < -7.5 ? 0.6 : 1) : pZone === 'exterior' ? pVoice : 0;
        const safe = (deepDark || crouchedSafeOnSteps) && voice <= 0;
        const lightExposed = pLantern && (pZone === 'exterior' || pPos.z > -7.2);
        const stepExposed = (pZone === 'exterior' || pPos.z > -4.0) && (pSpeed > 0.34 || pCrouch < 0.28);
        const noisy = outOpen || lightExposed || (!safe && stepExposed) || voice > 0;
        return { outOpen, lightExposed, safe, noisy, voice };
      };

      const localEval = evalPlayerStealth(playerPos, zone, lanternOn, crouchBlend, speedRatio, isSpectating ? 0 : this.localVoice);
      this.updateShelterFace(dt, elapsed, playerPos, speedRatio, lanternOn, crouchBlend, localEval.safe, isSpectating);

      // Evaluate aggro across all co-op players (if provided) so teammates share the Unclean threat!
      let outsideInOpen = !isSpectating && localEval.outOpen;
      let shiningLight = !isSpectating && localEval.lightExposed;
      let noisy = !isSpectating && localEval.noisy;
      let allSafe = isSpectating || localEval.safe;
      let huntTargetPos = playerPos;
      let huntTargetZone = zone;
      let voice = isSpectating ? 0 : localEval.voice;

      if (allPlayerPositions && allPlayerPositions.length > 0) {
        let bestNoiseRank = outsideInOpen ? 3 : shiningLight ? 2 : noisy ? 1 : 0;
        for (const ep of allPlayerPositions) {
          const ev = evalPlayerStealth(
            ep.pos,
            ep.zone,
            ep.lanternOn ?? false,
            ep.crouch ?? 0,
            ep.speedRatio ?? 0,
            ep.voice ?? 0
          );
          voice = Math.max(voice, ev.voice);
          if (ev.outOpen) outsideInOpen = true;
          if (ev.lightExposed) shiningLight = true;
          if (ev.noisy) noisy = true;
          if (!ev.safe) allSafe = false;
          const rank = ev.outOpen ? 3 : ev.lightExposed ? 2 : ev.noisy ? 1 : 0;
          if (rank > bestNoiseRank) {
            bestNoiseRank = rank;
            huntTargetPos = ep.pos;
            huntTargetZone = ep.zone;
          }
        }
      }

      this.voiceHold = voice > 0 ? 2.2 : Math.max(0, this.voiceHold - dt);
      if (this.voiceGrace > 0) this.voiceGrace = Math.max(0, this.voiceGrace - dt);
      this.uncleanAlertLook = THREE.MathUtils.lerp(this.uncleanAlertLook, noisy || this.uncleanHunting ? 1.0 : 0.0, Math.min(1, dt * 3.0));

      if (this.uncleanStaggerTimer <= 0) {
        if (outsideInOpen) {
          this.uncleanAggro = Math.min(1.0, this.uncleanAggro + dt * 0.72);
        } else if (shiningLight) {
          this.uncleanAggro = Math.min(1.0, this.uncleanAggro + dt * 0.40);
        } else if (voice > 0) {
          // A murmur takes seconds. A shout does not.
          if (this.voiceGrace <= 0) {
            const was = this.uncleanAggro;
            this.uncleanAggro = Math.min(1.0, was + dt * (0.12 + voice * 0.6));
            if (this.voiceGrace < 0 && !this.uncleanHunting && this.uncleanAggro >= 0.5) {
              this.uncleanAggro = Math.max(was, 0.4);
              this.voiceGrace = 2.5;
              this.uncleanWarningCooldown = 0;
            }
          }
        } else if (noisy) {
          this.uncleanAggro = Math.min(1.0, this.uncleanAggro + dt * 0.22);
        } else if (allSafe) {
          this.uncleanAggro = Math.max(0.0, this.uncleanAggro - dt * (this.voiceHold > 0 ? 0.05 : 0.34));
        } else {
          this.uncleanAggro = Math.max(0.0, this.uncleanAggro - dt * 0.10);
        }
      }

      if (!this.uncleanHunting && this.uncleanAggro >= 0.55) {
        this.uncleanHunting = true;
        this.cb.onUncleanAggroBellow();
      } else if (this.uncleanHunting && this.uncleanAggro <= 0.08 && allSafe) {
        this.uncleanHunting = false;
      }

      // Single unified Unclean Giant choreography:
      // 1) u = 0.00..0.24: crawls from the west field toward the cellar bulkhead
      // 2) u = 0.24..0.68: pauses right at the bulkhead — exterior body hides while its face (shelterFace) peers down the stairs!
      // 3) u = 0.68..1.00: pulls back from the stairs and crawls away eastward into the green fog.
      // Result: NEVER two giants visible simultaneously!
      const peeringInCellar = this.shelterFace.group.visible && !this.uncleanHunting;
      this.uncleanGroup.visible = this.uncleanStealthActive && !peeringInCellar;

      for (let i = 0; i < this.torsoRigs.length; i++) {
        const rig = this.torsoRigs[i];
        const isHunter = i === 0 && this.uncleanHunting;
        const prevX = rig.curX;
        const prevZ = rig.curZ;
        const heave = Math.max(0, Math.cos(rig.crawlPhase * 2.0));

        if (isHunter) {
          const targetX = huntTargetZone === 'cellar' ? 18.0 : huntTargetPos.x;
          const targetZ = huntTargetZone === 'cellar' ? -2.2 : huntTargetPos.z;
          const dx = targetX - rig.curX;
          const dz = targetZ - rig.curZ;
          const dist = Math.hypot(dx, dz);
          const desiredYaw = Math.atan2(dx, dz) + Math.PI;
          let yDiff = desiredYaw - rig.curYaw;
          while (yDiff > Math.PI) yDiff -= Math.PI * 2;
          while (yDiff < -Math.PI) yDiff += Math.PI * 2;
          rig.curYaw += yDiff * Math.min(1, dt * 3.8);

          if (this.uncleanStaggerTimer <= 0 && dist > 3.2) {
            // Cap aggro surge speed to 5.5 m/s pulsing organically with arm pulls!
            const surgeSpeed = Math.min(5.5, 2.2 + heave * 3.3);
            const surge = Math.min(dist - 3.0, surgeSpeed * dt);
            rig.curX += (dx / dist) * surge;
            rig.curZ += (dz / dist) * surge;
          }

          // Fair kill radius (4.8m) requiring player to be outside or exposed at top of steps (z > -4.6)!
          const distToPlayer = Math.hypot(playerPos.x - rig.curX, playerPos.z - rig.curZ);
          const canBeKilled = zone === 'exterior' || playerPos.z > -4.6;
          if (!isSpectating && this.uncleanStaggerTimer <= 0 && canBeKilled && distToPlayer < 4.8 && !this.uncleanKilledPlayer) {
            this.uncleanKilledPlayer = true;
            if (this.uncleanMistMat) this.uncleanMistMat.uniforms.uCloseKill.value = 0.95;
            this.cb.onUncleanKilledPlayer();
          }
        } else {
          // Single-giant path paused cleanly while peering into the cellar stairwell (u = 0.24..0.68)
          let targetX: number;
          let targetZ: number;
          const u = this.uncleanStealthProgress;
          if (u < 0.24) {
            const p1 = u / 0.24;
            targetX = THREE.MathUtils.lerp(rig.baseX, 17.5, p1);
            targetZ = THREE.MathUtils.lerp(rig.baseZ, 6.5, p1);
          } else if (u < 0.68) {
            // Holding right outside the bulkhead while peering down the stairs
            targetX = 18.0;
            targetZ = 6.2;
          } else {
            const p2 = (u - 0.68) / 0.32;
            targetX = THREE.MathUtils.lerp(18.0, 82.0, p2);
            targetZ = THREE.MathUtils.lerp(6.2, -12.0, p2);
          }
          rig.curX = THREE.MathUtils.lerp(rig.curX, targetX, Math.min(1, dt * 2.8));
          rig.curZ = THREE.MathUtils.lerp(rig.curZ, targetZ, Math.min(1, dt * 2.8));
          const crawlYaw = -Math.PI * 0.42;
          let yDiff = crawlYaw - rig.curYaw;
          while (yDiff > Math.PI) yDiff -= Math.PI * 2;
          while (yDiff < -Math.PI) yDiff += Math.PI * 2;
          rig.curYaw += yDiff * Math.min(1, dt * 2.0);
        }

        // Advance crawl animation phase from ACTUAL world displacement (eliminates ice-skating!)
        const moved = Math.hypot(rig.curX - prevX, rig.curZ - prevZ);
        if (this.uncleanStaggerTimer <= 0) {
          rig.crawlPhase += moved * 0.28 + dt * 0.14;
        }
        const postHeave = Math.max(0, Math.cos(rig.crawlPhase * 2.0));
        const curY = greenTerrainHeight(rig.curX, rig.curZ) - 0.55 + postHeave * 0.58;
        rig.root.position.set(rig.curX, curY, rig.curZ);
        rig.root.rotation.set(0, rig.curYaw, 0);

        const staggerNorm = i === 0 ? THREE.MathUtils.clamp(this.uncleanStaggerTimer / 2.6, 0, 1) : 0;
        const alertTurn = i === 0 ? -this.uncleanAlertLook * 0.85 : 0.0;
        const headYawTarget = isHunter ? 0 : Math.sin(rig.crawlPhase * 0.45) * 0.22 + alertTurn;
        const headPitchTarget = isHunter ? -0.22 : -0.10 + postHeave * 0.08;

        animateGiantCrawl(rig.rig, this.uncleanMistMat, {
          elapsed,
          phase: rig.crawlPhase,
          aggro: isHunter ? 1.0 : this.uncleanAlertLook * 0.65,
          rear: isHunter ? 0.22 : 0.0,
          staggerT: staggerNorm,
          headYaw: headYawTarget,
          headPitch: headPitchTarget,
          elasticStretch: isHunter ? 0.26 : 0.18,
          seed: 3.1 + i * 2.7,
        });
      }

      if (noisy && !this.uncleanHunting) {
        dreadBoost = Math.max(dreadBoost, 0.86);
        if (this.uncleanWarningCooldown <= 0) {
          this.uncleanWarningCooldown = 6.5;
          this.cb.onUncleanStealthWarning();
        }
      }

      if (isHostOrSolo && !this.uncleanHunting && this.faceLunge <= 0 && this.uncleanStealthProgress >= 1.0) {
        this.dispatchOrApply('complete_unclean_stealth');
      }
    }

    if (!this.uncleanStealthActive && this.shelterFace.group.visible) this.clearShelterFace();

    // 11. Update ~300 Sculpted Nightmare Watchers + Post-Window Closing-In Escape
    if (this.crowdRevealed) {
      const lookUp = zone !== 'exterior';
      const target = lookUp
        ? new THREE.Vector3(14.3, 4.85, -11.5)
        : new THREE.Vector3(playerPos.x, playerPos.y + 1.55, playerPos.z);
      this.crowd.update(target, elapsed);

      if (!this.signalLostReason || isSpectating) {
        this.lingerElapsed += dt;
        // Tighter, urgent rift collapse: 34s outdoors / 52s indoors!
        const closeRate = zone === 'exterior' ? 1 / 34 : 1 / 52;
        this.riftCloseProgress = Math.min(1, this.riftCloseProgress + dt * closeRate);

        const p = this.riftCloseProgress;
        if (this.entryRiftMesh) {
          this.entryRiftMesh.visible = p < 1.0;
          this.entryRiftMesh.scale.set(Math.max(0.06, 1 - p * 0.90), Math.max(0.14, 1 - p * 0.78), 1);
        }
        if (this.entryRiftGlow) {
          const flick = p > 0.55 && Math.sin(elapsed * (16 + p * 30)) > 0.65 ? 0.35 : 1.0;
          this.entryRiftGlow.intensity =
            p >= 1.0 ? 0 : Math.max(0, (5.2 * (1 - p * 0.85) + Math.sin(elapsed * (3.2 + p * 12)) * 0.7) * flick);
        }

        if (!isSpectating) {
          if (!this.riftWarn55 && p >= 0.55) {
            this.riftWarn55 = true;
            this.cb.onRiftWarning('degrading');
          }
          if (!this.riftWarn68 && p >= 0.72) {
            this.riftWarn68 = true;
            this.cb.onRiftWarning('cable_snap');
          }
          if (!this.riftWarn84 && p >= 0.86) {
            this.riftWarn84 = true;
            this.cb.onRiftWarning('closing');
          }
        }

        if (lookUp) {
          dreadBoost = Math.max(dreadBoost, 0.58 + p * 0.28);
          if (this.houseLingerStage < 1 && this.lingerElapsed >= 18) {
            this.houseLingerStage = 1;
            this.cb.onLingerHouseCue(1);
          } else if (this.houseLingerStage < 2 && this.lingerElapsed >= 32) {
            this.houseLingerStage = 2;
            // Subtle creep closer to house exterior, ALWAYS keeping the cellar stairwell exit clear!
            this.advanceCrowdToward(21.0, -13.0, 1.1, 1.8, true);
            this.crowd.update(target, elapsed, true);
            this.cb.onLingerHouseCue(2);
          } else if (this.houseLingerStage < 3 && this.lingerElapsed >= 48) {
            this.houseLingerStage = 3;
            this.advanceCrowdToward(21.0, -13.0, 1.2, 1.9, true);
            this.crowd.update(target, elapsed, true);
            this.cb.onLingerHouseCue(3);
          }
        } else if (zone === 'exterior') {
          if (!isSpectating && isHostOrSolo && !this.groanTriggered && playerPos.z > 3.5) {
            this.dispatchOrApply('groaning_vibration');
          }

          // Auto-extract cleanly if the player sprints straight into the open green mirror rift!
          const distToRift = Math.hypot(playerPos.x - 0.0, playerPos.z - 28.4);
          if (!isSpectating && this.windowWiped && p < 1.0 && distToRift < 1.65) {
            this.cb.onReturnThroughRift();
            return { dreadBoost };
          }

          // Unsettling dead-still statues that VHS blink-step 1.6..2.4m closer every 2.1s (first step at 1.2s!)
          let closest = this.nearestCrowdMember(playerPos.x, playerPos.z);
          this.crowdStepTimer -= dt;
          if (this.crowdStepTimer <= 0) {
            this.crowdStepTimer = 2.1;
            closest = this.advanceCrowdToward(playerPos.x, playerPos.z, 1.6, 2.4, false);
            this.crowd.update(target, elapsed, true);
            this.cb.onCrowdBlinkStep(closest.nearest);
          }

          dreadBoost = Math.max(dreadBoost, 0.62, THREE.MathUtils.clamp(1 - (closest.nearest - 1.6) / 14.0, 0.62, 0.98));

          if (!isSpectating && !this.watcherCloseWarned && closest.nearest < 3.6) {
            this.watcherCloseWarned = true;
            this.cb.onCrowdCloseWarning?.();
          }

          // Readable encirclement escalation instead of unexplained instant death:
          // Only if you stay completely surrounded within arm's reach (~1.85m) for ~2.6s do they take you!
          if (!isSpectating && closest.nearest < 1.85) {
            const trapRate = speedRatio < 0.12 ? 1.25 : 0.78;
            this.watcherEncircleTimer += dt * trapRate;
            dreadBoost = Math.max(dreadBoost, 0.86 + THREE.MathUtils.clamp(this.watcherEncircleTimer / 2.6, 0, 1) * 0.14);
            if (this.watcherEncircleTimer >= 2.6) {
              this.signalLostReason = 'watchers';
              const threatPos = new THREE.Vector3(
                closest.nearestX,
                greenTerrainHeight(closest.nearestX, closest.nearestZ) + 1.55,
                closest.nearestZ
              );
              this.cb.onGreenSignalLost('watchers', threatPos);
            }
          } else {
            this.watcherEncircleTimer = Math.max(0, this.watcherEncircleTimer - dt * 1.45);
          }
        } else {
          this.watcherEncircleTimer = Math.max(0, this.watcherEncircleTimer - dt * 2.0);
          dreadBoost = Math.max(dreadBoost, 0.52 + p * 0.28);
        }

        if (!isSpectating && !this.signalLostReason && p >= 1.0) {
          this.signalLostReason = 'rift_closed';
          this.cb.onGreenSignalLost('rift_closed');
        }
      }
    }

    return { dreadBoost };
  }
}
