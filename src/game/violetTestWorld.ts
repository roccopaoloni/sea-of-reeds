import * as THREE from 'three';
import { FinaleCallbacks, FinaleSync, VioletFinale } from './violetFinale';
import { LureId, TopFloorCallbacks, VioletTopFloor } from './violetTopFloor';
import { VioletWard, WardEvent } from './violetWard';
import type { ToyFx, VioletToys } from './violetToys';
import { DISC_COLORS } from '../content/intake';
import { loadGLBModel, loadGLBWithAnimations } from '../engine/assetLoader';
import { batchStatic } from '../engine/batchStatic';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { VioletActionType, VioletWorldSnapshot } from '../net/protocol';
import { BoxCollider, makeBoxFromCenter, resolveHorizontalCollisions } from './collision';
import { Interactable } from './interactable';
import { BluePS1Textures, createBluePS1Textures } from './ps1Textures';
import { VioletBlankCity } from './violetBlankCity';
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

export type VioletZone = 'street' | 'lobby' | 'floor114' | 'floor74';

export const VIOLET_SPAWN_POS = new THREE.Vector3(0, 0, 264.0);
export const VIOLET_RIFT_POS = new THREE.Vector3(0, 1.38, 269.2);
export const VIOLET_LOBBY_Y = 0.16;
export const VIOLET_F114_Y = 82.0;
export const VIOLET_F74_Y = 40.0;
/** When the chamber lights come on, after the charts, and how far off the figures are each time. */
const PANIC_FLASHES = [1.1, 2.6, 3.9, 5.0, 5.9];
const PANIC_RINGS = [2.1, 1.75, 1.4, 1.15, 1.0];

export interface VioletTestCallbacks {
  onWipeDirtyCar: () => void;
  onInspectDirtyCar: (carNum: number) => void;
  onEnterCleanCar: () => void;
  onInspectDashboard: () => void;
  onEscortArrived: () => void;
  onEscortCutTether: () => void;
  onExitCleanCarWireless: () => void;
  onOpenLobbyPC: () => void;
  onInspectBrokenElevator: () => void;
  onOpenElevatorKeypad: () => void;
  onStartElevatorBoarding?: (destFloor: 1 | 114 | 74) => void;
  onInspectF114TV: () => void;
  onViewF114South: () => void;
  onViewF114North: () => void;
  topFloor: TopFloorCallbacks;
  onWardEvent: (id: WardEvent, pos?: THREE.Vector3) => void;
  onF114Button74Lit: () => void;
  onInspectSignInSheet: () => void;
  onOpenF74PC: () => void;
  onInspectNotepad: () => void;
  onOpenBorisizkiDoor: () => void;
  onInspectEmptyMedCab: () => void;
  onInspectF74Xrays?: () => void;
  onPlayF74Tape?: () => void;
  onInspectF74Specimens?: () => void;
  onDetonateC4: () => void;
  onForceSecurityDoor?: () => void;
  onInspectChartMcZirka: () => void;
  onInspectChartFarafan: () => void;
  onWatchersPanicStart: () => void;
  onWatchersEscortRescue: () => void;
  onWatchersPanicEnd: () => void;
  onTakeLordsTearsBinder: () => void;
  onTakeTicket: () => void;
  onExpresswayBellow: () => void;
  onUncleanCaughtPlayer: () => void;
  onReturnTooEarly: () => void;
  onReturnThroughRift: () => void;
  onDiscoverBlankHouse?: () => void;
  onDiscoverBlankShop?: () => void;
  onReadCivicNotice?: () => void;
  onExamineHollowWall?: () => void;
  onExamineSubwayDeadEnd?: () => void;
  onUsePhoneBooth?: () => void;
  onInspectRouteMap?: () => void;
  onEnterXeaPlaza?: () => void;
  onEnterDowntown?: () => void;
  onCityEvent?: (id: string, pos?: THREE.Vector3) => void;
  toys?: ToyFx;
  onBlankWallKnock?: (pos: THREE.Vector3) => void;
  finale: Omit<FinaleCallbacks, 'onTaken'>;
  onSeepWhisper?: (pos: THREE.Vector3) => void;
  onSeepGrab?: (pos: THREE.Vector3) => void;
  onSeepShotHit?: (pos: THREE.Vector3) => void;
  onNetworkAction?: (action: VioletActionType, hitUnclean?: boolean) => void;
}

interface WatcherFigure {
  group: THREE.Group;
  head: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  basePos: THREE.Vector3;
  partOffset: THREE.Vector3;
  currentPart: number;
  baseHeadPitch: number;
  baseHeadRoll: number;
  turnSpeed: number;
}

export interface VioletPlayerRef {
  id: string;
  slot: number;
  pos: THREE.Vector3;
  running?: boolean;
}

export interface VioletClimaxSyncState {
  active: boolean;
  elapsed: number;
  finale: FinaleSync;
}

export interface ElevatorCabInfo {
  floor: 1 | 114 | 74;
  floorY: number;
  centerX: number;
  centerZ: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  doorZ: number;
  outsideZ: number;
  /** Yaw facing OUT the open elevator doors */
  faceYaw: number;
}

interface EscortAgent {
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Record<string, THREE.AnimationAction>;
  currentClip: string;
  targetPos: THREE.Vector3;
  targetYaw: number;
  active: boolean;
  /** Escort-4 lags behind during climax sprint for canon K.I.A. found-footage epilogue */
  isLeftBehindUnit: boolean;
  /** Live fate during the terrifying street climax escape */
  fate: 'alive' | 'firing' | 'pinned' | 'mauled' | 'dead';
  muzzleLight: THREE.PointLight;
  shotAccum: number;
  maulTimer: number;
}

interface ElevatorDoorPair {
  left: THREE.Object3D | null;
  right: THREE.Object3D | null;
  leftBaseX: number;
  rightBaseX: number;
}

/**
 * Canon SCP-093 Violet Test World (Act 2 — "Downtown & X.E.A. Research Partners Inc."):
 * Combines our 6 Blender 5.3 authored GLBs with Level Blue's signature analog-horror
 * shaders, atmospheric depth, and psychological pacing:
 * - Bruised-violet storm-strata Sky Dome & per-zone exponential fog/exposure choreography
 * - Volumetric Fresnel light shafts (lobby troffer, Floor 114 open windows, white clinic hall, amber capsules)
 * - 160 floating interior dust motes (intentionally absent in Floor 74's dust-free white hallway)
 * - Blue's exact 24-seg Lathe Achromatic Watchers (peering car face + 18 parting/closing chamber Watchers)
 * - Blue's exact Mist-Shroud Unclean Shader on the North & South expressway crawling torsos with elastic arms,
 *   the listening walk home (violetFinale.ts) and the recovered-camera epilogue.
 * - 4 articulated 1974 Foundation armed escort agents (co-op teammates replace NPC slots automatically)
 */
export class VioletTestWorld {
  public readonly scene = new THREE.Scene();
  public readonly streetColliders: BoxCollider[] = [];
  public readonly lobbyColliders: BoxCollider[] = [];
  public readonly floor114Colliders: BoxCollider[] = [];
  public readonly floor74Colliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];

  public readonly spawnPos = VIOLET_SPAWN_POS.clone();
  public readonly spawnYaw = 0;
  /** Emergency extraction rift opened by the retrieval team at the Arrival Block / Underpass edge during climax! */
  public readonly extractionRiftPos = new THREE.Vector3(0, 1.38, 78.0);
  public waitingForSquadOn74 = false;
  /** Someone is still up in the tower. The walk home does not start without them. */
  private squadUpstairs = false;

  private tex: BluePS1Textures;
  private cb: VioletTestCallbacks;
  private loaded = false;

  // Atmosphere & Lighting (Readable bruised-violet twilight smog — chiaroscuro without pitch-black downtown!)
  private streetFogColor = new THREE.Color(0x2b223b);
  private lobbyFogColor = new THREE.Color(0x14101d);
  /** The same as the haze band in the sky dome, or the horizon is a hard line. */
  private floor114FogColor = new THREE.Color().setRGB(0.169, 0.133, 0.231);
  private clinicFogColor = new THREE.Color(0x191f1d);
  private chamberFogColor = new THREE.Color(0x0f130f);
  private fog: THREE.FogExp2;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private uncleanMistMat: THREE.ShaderMaterial | null = null;
  private southUncleanMistMat: THREE.ShaderMaterial | null = null;
  private watcherMat: THREE.ShaderMaterial | null = null;

  // Elevator cab lights & ceiling emissive panels (for Floor 13 emergency blackout/flicker!)
  private elevCabLights: Record<1 | 114 | 74, THREE.PointLight | null> = { 1: null, 114: null, 74: null };
  private elevCabFixtures: Record<1 | 114 | 74, THREE.Mesh | null> = { 1: null, 114: null, 74: null };
  private elevCabModes: Record<1 | 114 | 74, 'normal' | 'off' | 'emergency'> = { 1: 'normal', 114: 'normal', 74: 'normal' };

  // Floor 74 non-cab geometry & trimmed <=5 lights (hidden cleanly during the impossible 13th-floor stop!)
  private f74NonCabGroup = new THREE.Group();
  private f74WaitLight: THREE.PointLight | null = null;
  private f74HallLight: THREE.PointLight | null = null;
  private f74ChamberMainLight: THREE.PointLight | null = null;
  private f74ChamberAmberLight: THREE.PointLight | null = null;
  private thirteenthFloorActive = false;

  // Volumetric cones & dust motes (Blue-parity!)
  private dustPoints: THREE.Points | null = null;
  private dustBasePositions: Float32Array | null = null;
  private dustMat: THREE.PointsMaterial | null = null;
  private lobbyFlickerLight: THREE.PointLight | null = null;
  private lobbyConeMat: THREE.ShaderMaterial | null = null;

  // Loaded GLB scene roots
  private streetRoot = new THREE.Group();
  private lobbyRoot = new THREE.Group();
  private floor114Root = new THREE.Group();
  private floor74Root = new THREE.Group();

  // Named Blender objects for live animation & state swaps
  private wirelessReceiverGroup = new THREE.Group();
  private dirtyCarWipeGlass: THREE.Object3D | null = null;
  private cleanCarDoor: THREE.Object3D | null = null;
  private cleanCarDoorAngle = 0;
  private cleanCarDoorTarget = 0;
  private lobbyPcScreen: THREE.Mesh | null = null;
  private lobbyPcLight: THREE.PointLight | null = null;
  private f114Btn74Glow: THREE.Object3D | null = null;
  private borisizkiDoor: THREE.Object3D | null = null;
  private borisizkiDoorOpen = 0;
  private keyCodeDoor: THREE.Object3D | null = null;
  private binderMesh: THREE.Object3D | null = null;
  private keyCodeDoorOpen = 0;
  private dashBeaconLight: THREE.PointLight | null = null;
  private dashBeaconMesh: THREE.Mesh | null = null;
  private f114FillLight: THREE.PointLight | null = null;
  private returnRiftInteractable: Interactable | null = null;

  // Entry mirror rift, extraction beacon & steel tether cable (retracted once escort arrives!)
  private entryRiftMesh: THREE.Mesh | null = null;
  private entryRiftGlow: THREE.PointLight | null = null;
  private entryRiftBeacon: THREE.Mesh | null = null;
  private tetherCableMesh: THREE.Mesh | null = null;
  private receiverLedLight: THREE.PointLight | null = null;

  // 4 Articulated 1974 Foundation Armed Escort Agents
  private escorts: EscortAgent[] = [];
  private coopTeammateCount = 0;

  // Peering Watcher outside immaculate 4th car + 18 Chamber Watchers + 3 Floor 114 opposite-skyline Watchers!
  private carWatcher: THREE.Group;
  private carWatcherSeen = false;
  private carWatcherVanishTimer = -1;
  private chamberWatchersGroup = new THREE.Group();
  private chamberWatchers: WatcherFigure[] = [];
  public readonly topFloor: VioletTopFloor;
  public readonly ward: VioletWard;
  private f74Cones: THREE.Object3D[] = [];
  private wardLook = new THREE.Vector3();
  private topFloorPhaseSeen = 'idle';
  private f114Chandelier: THREE.Object3D | null = null;
  private f114Btn74DelayTimer = -1;
  /** The chamber's main light is off, and what is left comes and goes. */
  private get panicDark(): boolean {
    return this.panicPhase === 'surrounded';
  }

  /** Each flash a little longer than the last, and each time they are nearer. */
  private panicPulse(): number {
    const t = this.panicTimer;
    for (const [i, at] of PANIC_FLASHES.entries()) if (t >= at && t < at + 0.4 + i * 0.07) return Math.sin(t * 70) > -0.7 ? 1 : 0.4;
    return 0.015;
  }

  private panicPhase: 'idle' | 'pending' | 'surrounded' | 'rescuing' | 'parted' | 'done' = 'idle';
  private panicTimer = 0;

  // Two Colossal Expressway Crawling Torso Unclean (North F114 vista + South Climax — dedicated materials!)
  private northUnclean: UncleanGiantRig | null = null;
  private southUnclean: UncleanGiantRig | null = null;

  // Expanded Outer Blank-City Exploration + Climax FX
  private blankCity: VioletBlankCity;
  public playerSlowFactor = 1.0;
  private climaxElapsed = 0;
  private climaxStage = 0;
  private climaxAutoExtracted = false;

  // Functional sliding elevator doors + boarding state across all 3 floors (unified X = 3.5!)
  private elevatorDoors: Record<1 | 114 | 74, ElevatorDoorPair> = {
    1: { left: null, right: null, leftBaseX: 2.89, rightBaseX: 4.11 },
    114: { left: null, right: null, leftBaseX: 2.89, rightBaseX: 4.11 },
    74: { left: null, right: null, leftBaseX: 2.89, rightBaseX: 4.11 },
  };
  public elevatorDoorOpen: Record<1 | 114 | 74, number> = { 1: 0, 114: 0, 74: 0 };
  public elevatorDoorTarget: Record<1 | 114 | 74, number> = { 1: 0, 114: 0, 74: 0 };
  public elevatorBoardingFloor: 1 | 114 | 74 | null = null;
  private lobbyElevDoorColliderIdx = -1;
  private f114ElevDoorColliderIdx = -1;
  private f74ElevDoorColliderIdx = -1;
  private elevatorDisplays: Partial<Record<1 | 114 | 74, {
    ctx: CanvasRenderingContext2D;
    texture: THREE.CanvasTexture;
    text: string;
    bold: boolean;
  }>> = {};

  // Story progression state
  public dirtyCarWiped = false;
  public dirtyCarsChecked: Set<number> = new Set();
  public enteredCleanCar = false;
  public insideCleanCar = false;
  public dashboardInspected = false;
  public escortDeployed = false;
  public escortApproachTimer = -1;
  public escortCutTimer = -1;
  public wirelessActive = false;
  public lobbyPcLockedOut = false;
  public currentFloor: 1 | 114 | 74 = 1;
  public f114TvInspected = false;
  public f114SouthViewed = false;
  public f114NorthViewed = false;
  public f114Btn74Lit = false;
  public signInInspected = false;
  public f74PcInspected = false;
  public notepadInspected = false;
  public borisizkiDoorOpened = false;
  public medCabInspected = false;
  public c4Blown = false;
  public chartMcZirkaRead = false;
  public chartFarafanRead = false;
  public watchersPanicDone = false;
  public binderTaken = false;
  public climaxActive = false;
  public readonly finale: VioletFinale;
  private finaleDark = 0;
  private finaleFogColor = new THREE.Color(0x0d0a14);
  public climaxKilledPlayer = false;
  public uncleanShotsHit = 0;
  public epilogueActive = false;
  public ambientDread = 0.08;
  public isNetworkClient = false;

  // Dynamic collider indices to clear when doors open
  private borisizkiColliderIdx = -1;
  private keyCodeColliderIdx = -1;

  constructor(cb: VioletTestCallbacks) {
    this.cb = cb;
    this.topFloor = new VioletTopFloor(this.floor114Root, this.scene, cb.topFloor);
    this.ward = new VioletWard(this.f74NonCabGroup, VIOLET_F74_Y, (id, pos) => {
      if (id === 'cut') {
        this.setElevatorDoorsTarget(74, 0);
        this.repositionEscortsIntoCab(74);
      } else if (id === 'open') this.setElevatorDoorsTarget(74, 1);
      cb.onWardEvent(id, pos);
    });
    this.finale = new VioletFinale(this.scene, {
      ...cb.finale,
      onTaken: () => {
        this.climaxKilledPlayer = true;
        this.cb.onUncleanCaughtPlayer();
      },
    });
    this.tex = createBluePS1Textures();

    this.fog = new THREE.FogExp2(0x2b223b, 0.0145);
    this.scene.fog = this.fog;
    this.scene.background = this.streetFogColor.clone();

    // Readable overcast twilight-bruise fill so X.E.A. Plaza, cars & tower facades read cleanly in fog!
    this.hemi = new THREE.HemisphereLight(0x887ba8, 0x2e2540, 1.15);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xb2a4d4, 1.35);
    this.sun.position.set(-28, 52, 34);
    this.scene.add(this.sun);

    // Infinite urban city-floor apron placed cleanly below road slabs (zero far-plane Z-fighting!)
    const cityFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400),
      new THREE.MeshStandardMaterial({ color: 0x14121a, roughness: 0.96, metalness: 0.04 })
    );
    cityFloor.rotation.x = -Math.PI * 0.5;
    cityFloor.position.set(0, -0.45, 0);
    this.streetRoot.add(cityFloor);

    this.skyDome = this.buildSkyDome();
    this.scene.add(this.skyDome);

    this.scene.add(this.streetRoot);
    this.scene.add(this.lobbyRoot);
    this.floor114Root.position.set(0, VIOLET_F114_Y, 0);
    this.scene.add(this.floor114Root);
    this.floor74Root.position.set(0, VIOLET_F74_Y, 0);
    this.floor74Root.add(this.f74NonCabGroup);
    this.scene.add(this.floor74Root);

    this.buildEntryRiftAndTether();
    this.buildLobbyExteriorCallPanel();
    this.buildAtmosphericLightsAndCones();
    this.buildAtmosphericDust();
    this.carWatcher = this.buildCarPeeringWatcher();
    this.scene.add(this.carWatcher);
    this.buildChamberWatchers();

    // Expanded Outer Blank-City Neighborhood (pure eerie liminal exploration — zero out-of-place monsters!)
    this.blankCity = new VioletBlankCity(this.streetFogColor, {
      onDiscoverBlankHouse: () => this.cb.onDiscoverBlankHouse?.(),
      onDiscoverBlankShop: () => this.cb.onDiscoverBlankShop?.(),
      onReadCivicNotice: () => this.cb.onReadCivicNotice?.(),
      onExamineHollowWall: () => this.cb.onExamineHollowWall?.(),
      onExamineSubwayDeadEnd: () => this.cb.onExamineSubwayDeadEnd?.(),
      onUsePhoneBooth: () => this.cb.onUsePhoneBooth?.(),
      onInspectRouteMap: () => this.cb.onInspectRouteMap?.(),
      onBlankWallKnock: (p) => this.cb.onBlankWallKnock?.(p),
      onEnterXeaPlaza: () => this.cb.onEnterXeaPlaza?.(),
      onEnterDowntown: () => this.cb.onEnterDowntown?.(),
      onCityEvent: (id, pos) => this.cb.onCityEvent?.(id, pos),
      toys: this.cb.toys && { ...this.cb.toys, openStore: () => this.emitOrRun('city_store_open', () => this.applyAction('city_store_open')) },
    });
    this.streetRoot.add(this.blankCity.root);

    // Diegetic darkening asphalt contact shadow under the Giant's looming slam arm (replaces arcade MMO floor ring!)

    this.buildColliders();
    this.setupInteractables();
    // Append expanded city colliders & interactables
    this.streetColliders.push(...this.blankCity.colliders);
    this.interactables.push(...this.blankCity.interactables);
    ps1ifyStatic(this.scene);
    void this.loadBlenderAssets();
  }

  public isLoaded(): boolean {
    return this.loaded;
  }

  public getStreetGroundHeight(x: number, z: number): number {
    return this.blankCity.getGroundHeight(x, z);
  }

  /** Active extraction rift coordinates (emergency rift at Z=78 during climax; entry rift otherwise). */
  public getExtractionRiftPos(): THREE.Vector3 {
    return this.climaxActive ? this.extractionRiftPos : VIOLET_RIFT_POS;
  }

  /**
   * Hides all Floor 74 Waiting Room / Clinic / Chamber geometry & non-cab lights while the
   * impossible 13th-floor stop is active so the 13th-floor corridor & "13" sign are 100% unobstructed!
   */
  public setThirteenthFloorActive(active: boolean): void {
    this.thirteenthFloorActive = active;
    this.f74NonCabGroup.visible = !active;
    if (this.f74WaitLight) this.f74WaitLight.visible = !active;
    if (this.f74HallLight) this.f74HallLight.visible = !active;
    if (this.f74ChamberMainLight) this.f74ChamberMainLight.visible = !active;
    if (this.f74ChamberAmberLight) this.f74ChamberAmberLight.visible = !active;
  }

  /** Diegetic brass call-button panel on the exterior Lobby elevator jamb (Z = -40.52) so players are never locked out! */
  private buildLobbyExteriorCallPanel(): void {
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x8f7a4d, roughness: 0.36, metalness: 0.72 });
    const bezelMat = new THREE.MeshStandardMaterial({ color: 0x1c1a22, roughness: 0.55, metalness: 0.4 });
    const btnGlowMat = new THREE.MeshBasicMaterial({ color: 0xffc978 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.04), brassMat);
    plate.position.set(1.98, 1.44, -40.52);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.045), bezelMat);
    bezel.position.set(1.98, 1.46, -40.50);
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 10), btnGlowMat);
    btn.rotation.x = Math.PI * 0.5;
    btn.position.set(1.98, 1.46, -40.48);
    this.lobbyRoot.add(plate, bezel, btn);
  }

  private buildElevatorDisplays(): void {
    // Crisp glowing red LED floor indicators INSIDE each cab above the doors so passengers can
    // watch the floor number during the ride (especially the impossible 13th floor!)
    const specs: Array<{ floor: 1 | 114 | 74; root: THREE.Group; z: number; rotY: number; yOff: number }> = [
      { floor: 1, root: this.lobbyRoot, z: -40.98 - 0.30, rotY: Math.PI, yOff: 0 },
      { floor: 114, root: this.floor114Root, z: -33.32 - 0.30, rotY: Math.PI, yOff: 0 },
      { floor: 74, root: this.floor74Root, z: -20.02 + 0.30, rotY: 0, yOff: 0 },
    ];
    for (const sp of specs) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 144;
      const ctx = canvas.getContext('2d')!;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, fog: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.48), mat);
      mesh.position.set(3.5, 2.58 + sp.yOff, sp.z);
      mesh.rotation.y = sp.rotY;
      mesh.renderOrder = 4;
      sp.root.add(mesh);
      this.elevatorDisplays[sp.floor] = { ctx, texture, text: '', bold: false };
      this.drawElevatorDisplay(sp.floor, String(sp.floor), false);
    }
  }

  /** Update the red in-cab floor display (e.g. "13" while passing the impossible floor). */
  public setElevatorDisplay(floor: 1 | 114 | 74, text: string, bold = false): void {
    this.drawElevatorDisplay(floor, text, bold);
  }

  private drawElevatorDisplay(floor: 1 | 114 | 74, text: string, bold: boolean): void {
    const disp = this.elevatorDisplays[floor];
    if (!disp) return;
    if (disp.text === text && disp.bold === bold) return;
    disp.text = text;
    disp.bold = bold;
    const { ctx } = disp;
    const w = 256;
    const h = 144;
    ctx.fillStyle = '#0b0708';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = bold ? '#ffb0a0' : '#6b4c30';
    ctx.lineWidth = bold ? 12 : 7;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    // subtle scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${bold ? 104 : 92}px "Arial Black", Arial, sans-serif`;
    ctx.shadowColor = bold ? '#ff2a1a' : '#e23a22';
    ctx.shadowBlur = bold ? 26 : 14;
    ctx.fillStyle = bold ? '#ff3a24' : '#e0452c';
    ctx.fillText(text, w / 2, h / 2 + 6);
    ctx.shadowBlur = 0;
    disp.texture.needsUpdate = true;
  }

  /** Control elevator cab interior lighting & emissive ceiling panel (used by Floor 13 emergency blackout!). */
  public setElevatorCabLight(floor: 1 | 114 | 74, mode: 'normal' | 'off' | 'emergency'): void {
    this.elevCabModes[floor] = mode;
    const light = this.elevCabLights[floor];
    const fixture = this.elevCabFixtures[floor];
    if (light) {
      if (mode === 'off') {
        light.intensity = 0.0;
      } else if (mode === 'emergency') {
        light.color.setHex(0xd92818);
        light.intensity = 1.9;
      } else {
        light.color.setHex(0xffdfad);
        light.intensity = 3.4;
      }
    }
    if (fixture) {
      fixture.visible = mode !== 'off';
    }
    // Automatically hide/restore Floor 74 Waiting Room geometry & lights during the 13th-floor stop!
    if (floor === 74) {
      this.setThirteenthFloorActive(mode === 'emergency');
    }
  }

  public setCoopTeammateCount(count: number): void {
    this.coopTeammateCount = Math.max(0, Math.min(3, count));
    this.refreshEscortVisibility();
  }

  private refreshEscortVisibility(): void {
    // Keep at least Escort-4 (index 3, left-behind unit) visible in solo/small squads,
    // replacing early escort slots with live human co-op teammates!
    for (let i = 0; i < this.escorts.length; i++) {
      const e = this.escorts[i];
      const replacedByHuman = i < this.coopTeammateCount;
      e.root.visible = this.escortDeployed && e.active && !replacedByHuman;
    }
  }

  /**
   * Blue-parity Camera-Anchored Bruised-Violet Storm Strata Sky Dome.
   */
  private buildSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(520, 32, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uThreat: { value: 0 },
        uDim: { value: 1 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uThreat;
        uniform float uDim;
        varying vec3 vDir;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        void main() {
          float y = clamp(vDir.y, -0.25, 1.0);
          // Oppressive twilight-bruise smog: indigo-ash zenith -> readable dusk-violet horizon so towers silhouette cleanly!
          vec3 zenith = mix(vec3(0.068, 0.052, 0.108), vec3(0.038, 0.025, 0.064), uThreat);
          vec3 mid = mix(vec3(0.128, 0.102, 0.184), vec3(0.082, 0.058, 0.122), uThreat);
          vec3 horizon = mix(vec3(0.205, 0.165, 0.275), vec3(0.145, 0.102, 0.205), uThreat);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, y));
          col = mix(col, zenith, smoothstep(0.24, 0.85, y));

          vec2 cloudUv = vDir.xz / (max(0.14, y + 0.18)) * 1.45 + vec2(uTime * 0.0045, uTime * 0.002);
          float c1 = noise(cloudUv * 2.1);
          float c2 = noise(cloudUv * 4.7 + vec2(c1 * 1.4, -c1));
          float strata = smoothstep(0.38, 0.80, c1 * 0.62 + c2 * 0.38) * smoothstep(0.02, 0.25, y);
          col = mix(col, vec3(0.25, 0.20, 0.33) * (1.0 - uThreat * 0.28), strata * 0.30);

          float haze = smoothstep(0.18, -0.04, y);
          col = mix(col, vec3(0.169, 0.133, 0.231), haze);
          gl_FragColor = vec4(col * uDim, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -10;
    return mesh;
  }

  /**
   * Blue-parity Volumetric Fresnel Light Cone helper.
   */
  private createFresnelCone(
    topR: number,
    botR: number,
    height: number,
    colorHex: number,
    opacity: number
  ): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
    const geo = new THREE.CylinderGeometry(topR, botR, height, 16, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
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
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.55);
          float vert = smoothstep(0.0, 0.65, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
          float a = edge * vert * uOpacity;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    return { mesh: new THREE.Mesh(geo, mat), mat };
  }

  /**
   * Shared Grotesque Mist-Shroud Shader for the Colossal Expressway Crawling Torso Unclean.
   */
  private createUncleanMistMaterial(): THREE.ShaderMaterial {
    const mat = createHorrorUncleanMistMaterial(
      this.streetFogColor,
      13.0,
      new THREE.Color(0.016, 0.014, 0.022)
    );
    mat.uniforms.uMistScale.value = 0.0112;
    return mat;
  }

  /**
   * Shared Nightmare Watcher Shader (abyssal void core + eerie chalk-smoke rim + breathing shudder).
   */
  private createWatcherMaterial(): THREE.ShaderMaterial {
    if (!this.watcherMat) {
      this.watcherMat = createNightmareWatcherMaterial({
        instanced: false,
        rimStrength: 0.34,
        farFadeStart: 22.0,
        farFadeEnd: 56.0,
      });
    }
    return this.watcherMat;
  }

  private buildSmoothWatcherMesh(mat: THREE.Material): { group: THREE.Group; head: THREE.Mesh } {
    const bodyPoints = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.16, 0.02),
      new THREE.Vector2(0.175, 0.38),
      new THREE.Vector2(0.165, 0.78),
      new THREE.Vector2(0.155, 1.02),
      new THREE.Vector2(0.215, 1.32),
      new THREE.Vector2(0.205, 1.44),
      new THREE.Vector2(0.115, 1.50),
      new THREE.Vector2(0.068, 1.54),
      new THREE.Vector2(0.062, 1.60),
      new THREE.Vector2(0.01, 1.62),
    ];
    const bodyGeo = new THREE.LatheGeometry(bodyPoints, 20);
    bodyGeo.scale(1.0, 1.0, 0.62);
    bodyGeo.computeVertexNormals();

    const headGeo = new THREE.SphereGeometry(0.118, 20, 16);
    headGeo.scale(0.84, 1.24, 0.92);

    const makeArmGeo = (side: -1 | 1) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.195, 1.42, 0.0),
        new THREE.Vector3(side * 0.225, 1.16, 0.02),
        new THREE.Vector3(side * 0.205, 0.88, 0.045),
      ]);
      return new THREE.TubeGeometry(curve, 10, 0.044, 10, false);
    };

    const group = new THREE.Group();
    group.add(new THREE.Mesh(bodyGeo, mat));
    group.add(new THREE.Mesh(makeArmGeo(-1), mat));
    group.add(new THREE.Mesh(makeArmGeo(1), mat));

    const head = new THREE.Mesh(headGeo, mat);
    head.position.set(0, 1.71, 0.02);
    group.add(head);
    return { group, head };
  }

  private buildCarPeeringWatcher(): THREE.Group {
    const mat = this.createWatcherMaterial();
    const { group, head } = this.buildSmoothWatcherMesh(mat);
    // Standing inches outside the immaculate 4th car's passenger window with its wiped face at seated eye level!
    group.position.set(5.38, -0.35, -4.85);
    group.rotation.y = -Math.PI * 0.5 + 0.22;
    head.rotation.x = 0.12;
    group.visible = false;
    return group;
  }

  private buildChamberWatchers(): void {
    const mat = this.createWatcherMaterial();
    // 18 smooth achromatic Watchers surrounding the player in Floor 74's containment chamber!
    // Arranged in two arcs framing the center aisle so they physically part for the escort member!
    const count = 18;
    for (let i = 0; i < count; i++) {
      const { group, head } = this.buildSmoothWatcherMesh(mat);
      const ring = i < 10 ? 0 : 1;
      const idx = ring === 0 ? i : i - 10;
      const total = ring === 0 ? 10 : 8;
      const angle = ((idx / Math.max(1, total - 1)) - 0.5) * Math.PI * 1.18;
      const radius = ring === 0 ? 3.25 : 4.85;
      const bx = Math.sin(angle) * radius;
      const bz = -58.2 + Math.cos(angle) * radius;
      const basePos = new THREE.Vector3(bx, VIOLET_F74_Y, bz);

      // Part sideways away from the central rescue lane (X = 0) when escort walks in!
      const sideSign = bx >= 0 ? 1 : -1;
      const nearCenter = Math.abs(bx) < 2.2 ? 1.85 : 0.75;
      const partOffset = new THREE.Vector3(sideSign * nearCenter, 0, 0.25);

      const sc = 0.92 + ((i * 37) % 100) / 520;
      group.position.copy(basePos);
      group.scale.set(sc, sc, sc);
      const baseHeadPitch = 0.05 + ((i * 19) % 10 - 5) * 0.012;
      const baseHeadRoll = (((i * 23) % 10) - 5) * 0.032;
      head.rotation.set(baseHeadPitch, 0, baseHeadRoll);

      this.chamberWatchersGroup.add(group);
      this.chamberWatchers.push({
        group,
        head,
        basePos,
        partOffset,
        currentPart: 0,
        baseHeadPitch,
        baseHeadRoll,
        turnSpeed: 2.2 + (i % 4) * 0.55,
      });
    }
    this.chamberWatchersGroup.visible = false;
    this.scene.add(this.chamberWatchersGroup);

    // Upgrade Car Peering Watcher & all 18 Chamber Watchers to Blender-sculpted `watcher_horror.glb`!
    void loadAllWatcherProtos()
      .then((protos) => {
        const wMat = this.createWatcherMaterial();
        this.carWatcher.clear();
        const carRig = instantiateWatcherHorror(protos.woman, wMat);
        carRig.head.rotation.set(0.14, 0.06, 0.10);
        this.carWatcher.add(carRig.group);

        for (const [i, w] of this.chamberWatchers.entries()) {
          w.group.clear();
          const rig = instantiateWatcherHorror(protos[watcherKindFor(i)], wMat);
          w.group.add(rig.group);
          w.head = rig.head;
          w.armL = rig.armL;
          w.armR = rig.armR;
          w.head.rotation.set(w.baseHeadPitch, 0, w.baseHeadRoll);
        }

      })
      .catch(() => {});
  }

  private buildEntryRiftAndTether(): void {
    const violetHex = DISC_COLORS.violet.hex;
    const riftMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(violetHex) },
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
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p * vec2(1.18, 0.78));
          float edge = smoothstep(0.96, 0.58, r);
          float ring = sin(r * 16.0 - uTime * 3.2) * 0.5 + 0.5;
          vec3 col = mix(vec3(0.05, 0.03, 0.09), uColor, 0.42 + ring * 0.35);
          col += vec3(0.85, 0.75, 1.0) * smoothstep(0.68, 0.92, r) * edge * 0.45;
          if (edge < 0.04) discard;
          gl_FragColor = vec4(col, edge * 0.86);
        }
      `,
    });
    this.entryRiftMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.85), riftMat);
    this.entryRiftMesh.position.copy(VIOLET_RIFT_POS);
    this.scene.add(this.entryRiftMesh);

    this.entryRiftGlow = new THREE.PointLight(violetHex, 3.2, 18, 1.45);
    this.entryRiftGlow.position.set(VIOLET_RIFT_POS.x, VIOLET_RIFT_POS.y + 0.2, VIOLET_RIFT_POS.z - 0.8);
    this.scene.add(this.entryRiftGlow);

    // Tall vertical extraction shimmer beacon (illuminates during climax so the Mirror Rift is unmistakable down Vesper Ave!)
    const beacon = this.createFresnelCone(0.85, 1.75, 11.5, violetHex, 0.22);
    beacon.mesh.position.set(VIOLET_RIFT_POS.x, 5.75, VIOLET_RIFT_POS.z);
    beacon.mesh.visible = false;
    this.entryRiftBeacon = beacon.mesh;
    this.scene.add(this.entryRiftBeacon);

    // Physical steel tether cable trailing cleanly along the full Vesper Avenue route from the Mirror Rift
    // behind the residential district (Z=269.2), through residential, midtown, downtown and the underpass,
    // to the clean car.
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.85, VIOLET_RIFT_POS.z),
      new THREE.Vector3(0.4, 0.04, 252.0),
      new THREE.Vector3(-0.3, 0.04, 232.0),
      new THREE.Vector3(0.35, 0.04, 210.0),
      new THREE.Vector3(-0.45, 0.04, 188.0),
      new THREE.Vector3(0.3, 0.04, 164.0),
      new THREE.Vector3(-0.35, 0.04, 140.0),
      new THREE.Vector3(0.4, 0.04, 122.0),
      new THREE.Vector3(-0.3, 0.04, 98.0),
      new THREE.Vector3(0.35, 0.04, 78.0),
      new THREE.Vector3(-0.45, 0.04, 56.0),
      new THREE.Vector3(-0.75, 0.04, 36.0),
      new THREE.Vector3(-0.55, 0.04, 14.0),
      new THREE.Vector3(1.6, 0.04, 1.5),
      new THREE.Vector3(3.4, 0.04, -3.9),
    ]);
    this.tetherCableMesh = new THREE.Mesh(
      new THREE.TubeGeometry(cableCurve, 110, 0.024, 6, false),
      new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.55, metalness: 0.65 })
    );
    this.scene.add(this.tetherCableMesh);

    // Blinking carrier LED light for wireless video receiver
    this.receiverLedLight = new THREE.PointLight(0xff2a1e, 0, 5.5, 1.8);
    this.receiverLedLight.position.set(0.8, 1.15, 11.65);
    this.scene.add(this.receiverLedLight);

    // Amber dash transponder beacon inside the clean car: wakes up the moment you get in!
    this.dashBeaconMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.13),
      new THREE.MeshBasicMaterial({ color: 0xffb347, toneMapped: false, fog: false })
    );
    this.dashBeaconMesh.position.set(4.39, 0.965, -5.17);
    this.dashBeaconMesh.visible = false;
    this.streetRoot.add(this.dashBeaconMesh);
    this.dashBeaconLight = new THREE.PointLight(0xffa53a, 0, 3.8, 1.7);
    this.dashBeaconLight.position.set(4.39, 1.08, -5.02);
    this.streetRoot.add(this.dashBeaconLight);
  }

  private buildAtmosphericLightsAndCones(): void {
    // 0. Downtown X.E.A. Plaza streetlights so the 4 streamlined cars & X.E.A. facade are clearly legible in twilight fog!
    const plazaCarLamp = new THREE.PointLight(0xdcc29e, 3.4, 24, 1.35);
    plazaCarLamp.position.set(0.0, 7.2, 6.0);
    this.streetRoot.add(plazaCarLamp);
    const plazaTowerLamp = new THREE.PointLight(0xc8bce8, 3.2, 24, 1.35);
    plazaTowerLamp.position.set(0.0, 6.2, -16.5);
    this.streetRoot.add(plazaTowerLamp);

    // Subtle clean-car interior dome fill + cold rim behind the peering passenger-window Watcher
    const carCabinLight = new THREE.PointLight(0x9a90bd, 1.25, 3.6, 1.6);
    carCabinLight.position.set(4.15, 1.28, -4.65);
    this.streetRoot.add(carCabinLight);
    const carWatcherRim = new THREE.PointLight(0xbfa8f2, 1.5, 4.2, 1.6);
    carWatcherRim.position.set(5.95, 1.35, -5.25);
    this.streetRoot.add(carWatcherRim);

    // 1. X.E.A. Lobby chiaroscuro fluorescent light (trimmed to 5 PointLights total so lightBudget never pops!)
    this.lobbyFlickerLight = new THREE.PointLight(0xd4caf2, 4.8, 26, 1.15);
    this.lobbyFlickerLight.position.set(0, 4.5, -31.8);
    this.lobbyRoot.add(this.lobbyFlickerLight);

    const lobbyBackFill = new THREE.PointLight(0xb2a4dc, 3.8, 22, 1.25);
    lobbyBackFill.position.set(0, 3.6, -37.2);
    this.lobbyRoot.add(lobbyBackFill);

    const lobbyCone = this.createFresnelCone(0.65, 2.9, 4.4, 0xbfb2e8, 0.085);
    lobbyCone.mesh.position.set(0, 2.6, -31.8);
    this.lobbyConeMat = lobbyCone.mat;
    this.lobbyRoot.add(lobbyCone.mesh);

    this.lobbyPcLight = new THREE.PointLight(0x9a7af0, 1.8, 6.0, 1.5);
    this.lobbyPcLight.position.set(1.1, 1.75, -30.5);
    this.lobbyRoot.add(this.lobbyPcLight);

    // Unified spacious elevator cab lights on ALL 3 floors
    const elevWarm = new THREE.PointLight(0xffdfad, 3.4, 12.0, 1.35);
    elevWarm.position.set(3.5, 2.65, -42.98);
    this.lobbyRoot.add(elevWarm);
    this.elevCabLights[1] = elevWarm;

    const f114CabWarm = new THREE.PointLight(0xffdfad, 3.4, 12.0, 1.35);
    f114CabWarm.position.set(3.5, 2.55, -35.30);
    this.floor114Root.add(f114CabWarm);
    this.elevCabLights[114] = f114CabWarm;

    const f74CabWarm = new THREE.PointLight(0xffdfad, 3.4, 12.0, 1.35);
    f74CabWarm.position.set(3.5, 2.55, -18.04);
    this.floor74Root.add(f74CabWarm);
    this.elevCabLights[74] = f74CabWarm;

    const brokenShaftCold = new THREE.PointLight(0x8a7ec0, 2.6, 12.0, 1.35);
    brokenShaftCold.position.set(-3.0, 2.1, -41.4);
    this.lobbyRoot.add(brokenShaftCold);

    // 2. Floor 114 Abandoned Billionaire Executive Penthouse (warm chandelier gold + cool twilight panoramic contrast!)
    const f114Fill = new THREE.PointLight(0xe4c28d, 3.0, 28, 1.25);
    f114Fill.position.set(0, 3.55, -28.5);
    this.f114FillLight = f114Fill;
    this.floor114Root.add(f114Fill);

    const f114BoardWarm = new THREE.PointLight(0xffcb78, 3.6, 22, 1.3);
    f114BoardWarm.position.set(0, 3.55, -40.35);
    this.floor114Root.add(f114BoardWarm);

    const f114WestAmber = new THREE.PointLight(0xf0b565, 2.8, 16, 1.35);
    f114WestAmber.position.set(-8.8, 2.4, -34.2);
    this.floor114Root.add(f114WestAmber);

    const f114EastOnyx = new THREE.PointLight(0xe6a552, 2.6, 16, 1.35);
    f114EastOnyx.position.set(9.4, 2.35, -36.5);
    this.floor114Root.add(f114EastOnyx);

    for (const sx of [-4.5, 1.5, 4.5]) {
      const sunShaft = this.createFresnelCone(0.45, 1.35, 3.8, 0x8e7cb8, 0.048);
      sunShaft.mesh.position.set(sx, 1.35, -24.4);
      sunShaft.mesh.rotation.x = -0.68;
      this.floor114Root.add(sunShaft.mesh);
    }
    this.buildFloor114LuxuryExecutiveSuite();

    // 3. Floor 74 Trimmed High-Contrast Lighting (5 PointLights total including cab light — zero lightBudget popping!)
    //    All non-cab Floor 74 lights & volumetric cones live under f74NonCabGroup so Floor 13 hides them cleanly!
    const f74Wait = new THREE.PointLight(0xdfe6d8, 2.8, 18, 1.35);
    f74Wait.position.set(-0.5, 3.0, -25.0);
    this.f74NonCabGroup.add(f74Wait);
    this.f74WaitLight = f74Wait;

    const f74Hall = new THREE.PointLight(0xf2fff8, 3.2, 18, 1.3);
    f74Hall.position.set(0, 3.1, -37.0);
    this.f74NonCabGroup.add(f74Hall);
    this.f74HallLight = f74Hall;

    for (const hz of [-32.5, -37.0, -41.5]) {
      const hc = this.createFresnelCone(0.45, 1.45, 3.2, 0xf2fff8, 0.085);
      hc.mesh.position.set(0, 1.75, hz);
      this.f74Cones.push(hc.mesh);
      this.f74NonCabGroup.add(hc.mesh);
    }

    const chMain = new THREE.PointLight(0xc2ccb8, 2.8, 26, 1.25);
    chMain.position.set(0, 4.7, -53.5);
    this.f74NonCabGroup.add(chMain);
    this.f74ChamberMainLight = chMain;

    const chAmber = new THREE.PointLight(0xffa436, 3.2, 20, 1.35);
    chAmber.position.set(0, 2.5, -58.5);
    this.f74NonCabGroup.add(chAmber);
    this.f74ChamberAmberLight = chAmber;

    for (const [cx, cz] of [
      [5.2, -55.0],
      [-5.2, -60.0],
      [5.2, -60.0],
    ]) {
      const capCone = this.createFresnelCone(0.68, 1.15, 2.6, 0xffae42, 0.14);
      capCone.mesh.position.set(cx, 1.65, cz);
      this.f74NonCabGroup.add(capCone.mesh);
    }
  }

  /**
   * Transform Floor 114 into a jaw-dropping abandoned billionaire-tier brutalist-luxury executive penthouse:
   * - Dark veined marble inlays & gleaming brass floor strips
   * - Architectural fluted walnut vertical slat feature walls & coffered brass ceiling grid
   * - Dramatic tilted double-ring brass & warm crystal chandelier above the executive boardroom
   * - CEO West Corner Suite (banker's lamp, brass armillary globe, gilded dossiers, crooked abstract diptych)
   * - South Panoramic Salon (woven geometric luxury rug, smoked-glass table, crystal whiskey decanter & tumblers, brass arc floor lamp)
   * - East Wing Backlit Honey-Onyx Executive Whiskey & Espresso Bar
   * - Illuminated Architectural Scale Model of Vesper City & X.E.A. Tower under cracked glass vitrine
   * - Abandoned touches: scattered blueprints, tipped brass wastebasket, dead ornamental reeds, rain puddle
   */
  private buildFloor114LuxuryExecutiveSuite(): void {
    const root = this.floor114Root;

    // Procedural veined Nero Marquina marble canvas texture
    const marbleCanvas = document.createElement('canvas');
    marbleCanvas.width = 128;
    marbleCanvas.height = 128;
    const mctx = marbleCanvas.getContext('2d')!;
    mctx.fillStyle = '#15141a';
    mctx.fillRect(0, 0, 128, 128);
    mctx.strokeStyle = 'rgba(218, 192, 138, 0.28)';
    mctx.lineWidth = 1.4;
    for (let i = 0; i < 9; i++) {
      mctx.beginPath();
      mctx.moveTo((i * 19) % 128, 0);
      mctx.bezierCurveTo((i * 37) % 128, 42, (i * 53 + 20) % 128, 86, (i * 29 + 50) % 128, 128);
      mctx.stroke();
    }
    mctx.strokeStyle = 'rgba(240, 232, 224, 0.14)';
    mctx.lineWidth = 0.9;
    for (let i = 0; i < 6; i++) {
      mctx.beginPath();
      mctx.moveTo(0, (i * 23) % 128);
      mctx.lineTo(128, ((i * 23) + 48) % 128);
      mctx.stroke();
    }
    const marbleTex = new THREE.CanvasTexture(marbleCanvas);
    marbleTex.wrapS = marbleTex.wrapT = THREE.RepeatWrapping;
    marbleTex.repeat.set(3, 2);
    marbleTex.magFilter = THREE.NearestFilter;
    marbleTex.minFilter = THREE.NearestFilter;

    // Procedural woven luxury Persian / Art-Deco salon rug
    const rugCanvas = document.createElement('canvas');
    rugCanvas.width = 128;
    rugCanvas.height = 128;
    const rctx = rugCanvas.getContext('2d')!;
    rctx.fillStyle = '#2d151c';
    rctx.fillRect(0, 0, 128, 128);
    rctx.strokeStyle = '#b48d48';
    rctx.lineWidth = 5;
    rctx.strokeRect(8, 8, 112, 112);
    rctx.strokeStyle = '#6c4932';
    rctx.lineWidth = 2;
    rctx.strokeRect(17, 17, 94, 94);
    rctx.fillStyle = '#47222b';
    rctx.beginPath();
    rctx.moveTo(64, 28);
    rctx.lineTo(96, 64);
    rctx.lineTo(64, 100);
    rctx.lineTo(32, 64);
    rctx.closePath();
    rctx.fill();
    rctx.strokeStyle = '#c8a056';
    rctx.lineWidth = 2;
    rctx.stroke();
    const rugTex = new THREE.CanvasTexture(rugCanvas);
    rugTex.magFilter = THREE.NearestFilter;
    rugTex.minFilter = THREE.NearestFilter;

    const marbleMat = new THREE.MeshStandardMaterial({
      map: marbleTex,
      roughness: 0.22,
      metalness: 0.18,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const rugMat = new THREE.MeshStandardMaterial({
      map: rugTex,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -6,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a152, roughness: 0.28, metalness: 0.84 });
    const darkBrassMat = new THREE.MeshStandardMaterial({ color: 0x6e562a, roughness: 0.40, metalness: 0.72 });
    const walnutMat = new THREE.MeshStandardMaterial({ color: 0x3b2316, roughness: 0.46, metalness: 0.08 });
    const onyxGlowMat = new THREE.MeshStandardMaterial({
      color: 0xd69a4a,
      emissive: 0xc47e2c,
      emissiveIntensity: 0.65,
      roughness: 0.36,
    });
    const crystalGlassMat = new THREE.MeshStandardMaterial({
      color: 0xdce6f0,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.24,
      depthWrite: false,
    });
    const bulbWarmMat = new THREE.MeshBasicMaterial({ color: 0xffe2a4 });
    const paperMat = new THREE.MeshStandardMaterial({
      color: 0xd8cdb4,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    });

    const addBox = (
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      rx = 0,
      ry = 0,
      rz = 0
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      root.add(mesh);
      return mesh;
    };

    // 1. Dark Nero Marquina Marble Floor Inlays & Brushed Brass Borders (Boardroom North + Salon South)
    const addFloorInlay = (cx: number, cz: number, w: number, d: number, mat: THREE.Material) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      p.rotation.x = -Math.PI / 2;
      p.position.set(cx, 0.015, cz);
      p.renderOrder = 1;
      root.add(p);
      // Gleaming brass framing strips around the marble inlay
      const bThick = 0.06;
      addBox(brassMat, cx, 0.014, cz - d / 2, w + bThick, 0.012, bThick);
      addBox(brassMat, cx, 0.014, cz + d / 2, w + bThick, 0.012, bThick);
      addBox(brassMat, cx - w / 2, 0.014, cz, bThick, 0.012, d);
      addBox(brassMat, cx + w / 2, 0.014, cz, bThick, 0.012, d);
    };
    addFloorInlay(0, -40.35, 9.6, 4.6, marbleMat);
    addFloorInlay(-8.8, -34.2, 4.8, 5.4, marbleMat);
    // Plush woven Art-Deco luxury rug in the South Panoramic Salon
    const salonRug = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 6.2), rugMat);
    salonRug.rotation.x = -Math.PI / 2;
    salonRug.position.set(0.4, 0.022, -28.6);
    salonRug.renderOrder = 2;
    root.add(salonRug);

    // 2. Architectural Fluted Walnut Vertical Slat Feature Walls + Brass Dado Rails (West, East & Elevator Core)
    for (let z = -42.6; z <= -23.4; z += 0.42) {
      addBox(walnutMat, -11.54, 2.28, z, 0.07, 4.32, 0.14);
      addBox(walnutMat, 11.54, 2.28, z, 0.07, 4.32, 0.14);
    }
    // Horizontal brass crown & base plinth reveals along East/West walls
    for (const wx of [-11.50, 11.50]) {
      addBox(brassMat, wx, 0.14, -33.0, 0.09, 0.14, 20.8);
      addBox(brassMat, wx, 4.38, -33.0, 0.09, 0.10, 20.8);
    }
    // Walnut + brass fluted cladding wrapping the central elevator core island
    for (let x = -5.0; x <= 5.6; x += 0.44) {
      addBox(walnutMat, x, 2.28, -37.68, 0.14, 4.32, 0.06);
    }
    addBox(brassMat, 0.3, 4.38, -37.70, 11.2, 0.10, 0.08);
    addBox(brassMat, 0.3, 0.14, -37.70, 11.2, 0.14, 0.08);

    // 3. Coffered Architectural Ceiling Grid (dark walnut coffers + brushed brass undersides)
    for (const bx of [-7.5, 0, 7.5]) {
      addBox(walnutMat, bx, 4.46, -33.0, 0.36, 0.28, 21.2);
      addBox(brassMat, bx, 4.315, -33.0, 0.12, 0.02, 21.2);
    }
    for (const bz of [-26.2, -32.2, -38.4]) {
      addBox(walnutMat, 0, 4.472, bz, 23.0, 0.28, 0.36);
      addBox(brassMat, 0, 4.327, bz, 23.0, 0.02, 0.12);
    }

    // 4. Dramatic Tilted Double-Ring Brass & Crystal Architectural Chandelier over the Boardroom Table!
    {
      const chand = new THREE.Group();
      chand.position.set(0, 3.35, -40.35);
      // One suspension cable snapped years ago -> dramatic 8° abandoned tilt!
      chand.rotation.set(0.06, 0, -0.14);
      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.055, 8, 28), brassMat);
      outerRing.rotation.x = Math.PI / 2;
      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.045, 8, 22), brassMat);
      innerRing.rotation.x = Math.PI / 2;
      innerRing.position.y = -0.34;
      chand.add(outerRing, innerRing);
      // Warm architectural crystal diffuser cylinders around both rings
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const lit = i % 4 !== 1; // a few burned out for abandoned authenticity!
        const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.26, 6), lit ? bulbWarmMat : darkBrassMat);
        bulb.position.set(Math.cos(a) * 2.05, -0.14, Math.sin(a) * 2.05);
        chand.add(bulb);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.22, 6), i % 3 === 0 ? darkBrassMat : bulbWarmMat);
        bulb.position.set(Math.cos(a) * 1.18, -0.45, Math.sin(a) * 1.18);
        chand.add(bulb);
      }
      // Suspension cables up to ceiling
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.35, 5), darkBrassMat);
        cable.position.set(Math.cos(a) * 1.85, 0.65, Math.sin(a) * 1.85);
        chand.add(cable);
      }
      root.add(chand);
      this.f114Chandelier = chand;
    }

    // 5. CEO Corner Executive Suite (West Wall, X = -9.55, Z = -34.2)
    //    Massive Framed Gold-and-Obsidian Abstract Expressionist Diptych hung slightly crooked!
    {
      const artC = document.createElement('canvas');
      artC.width = 128;
      artC.height = 96;
      const actx = artC.getContext('2d')!;
      actx.fillStyle = '#121018';
      actx.fillRect(0, 0, 128, 96);
      actx.fillStyle = '#70202a';
      actx.fillRect(10, 14, 54, 68);
      actx.fillStyle = '#c89b44';
      actx.fillRect(50, 26, 64, 18);
      actx.fillStyle = '#e8dcc0';
      actx.beginPath();
      actx.arc(88, 60, 22, 0, Math.PI * 2);
      actx.fill();
      actx.strokeStyle = '#0c0b10';
      actx.lineWidth = 5;
      actx.beginPath();
      actx.moveTo(0, 82);
      actx.lineTo(128, 12);
      actx.stroke();
      const artTex = new THREE.CanvasTexture(artC);
      artTex.magFilter = THREE.NearestFilter;
      artTex.minFilter = THREE.NearestFilter;
      const artG = new THREE.Group();
      artG.position.set(-11.42, 2.38, -34.2);
      artG.rotation.set(0.07, Math.PI / 2, 0); // subtly crooked!
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.15, 0.08), brassMat);
      const canvasMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2.96, 1.92),
        new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.68 })
      );
      canvasMesh.position.z = 0.062;
      artG.add(frame, canvasMesh);
      root.add(artG);
    }
    // Executive Brass Banker's Lamp + Armillary Globe + Gilded Dossiers on West Desk (y = 0.81)
    {
      // Emerald-shade brass banker's lamp
      const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.04, 10), brassMat);
      lampBase.position.set(-9.42, 0.83, -33.25);
      const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), brassMat);
      lampStem.position.set(-9.42, 1.01, -33.25);
      const lampShade = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.11, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x1e5c3b, emissive: 0x164a2c, emissiveIntensity: 0.55, roughness: 0.25 })
      );
      lampShade.position.set(-9.42, 1.19, -33.25);
      const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), bulbWarmMat);
      lampBulb.position.set(-9.42, 1.14, -33.25);
      root.add(lampBase, lampStem, lampShade, lampBulb);

      // Gleaming Brass Executive Armillary Globe on a walnut pedestal beside the desk
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.88, 12), walnutMat);
      ped.position.set(-9.55, 0.44, -31.85);
      const globeAxis = new THREE.Group();
      globeAxis.position.set(-9.55, 1.18, -31.85);
      globeAxis.rotation.z = 0.36;
      const gCore = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), darkBrassMat);
      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.014, 6, 20), brassMat);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.014, 6, 20), brassMat);
      ring2.rotation.x = Math.PI / 2;
      const ring3 = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.014, 6, 20), brassMat);
      ring3.rotation.y = Math.PI / 2;
      globeAxis.add(gCore, ring1, ring2, ring3);
      root.add(ped, globeAxis);
    }

    // 6. South Panoramic Salon Luxury Props: Whiskey Decanter Set on Table + Tall Curved Brass Arc Floor Lamp!
    {
      // Cut-crystal whiskey decanter + 2 amber tumblers + brass serving tray on South coffee table (1.2, 0.38, -29.4)
      const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.30, 0.025, 16), brassMat);
      tray.position.set(1.15, 0.42, -29.38);
      const decBody = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.12), crystalGlassMat);
      decBody.position.set(1.12, 0.54, -29.42);
      const decLiquid = new THREE.Mesh(
        new THREE.BoxGeometry(0.10, 0.13, 0.10),
        new THREE.MeshStandardMaterial({ color: 0xb85a12, emissive: 0x3b1a04, roughness: 0.15 })
      );
      decLiquid.position.set(1.12, 0.50, -29.42);
      const decStopper = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), crystalGlassMat);
      decStopper.position.set(1.12, 0.68, -29.42);
      root.add(tray, decBody, decLiquid, decStopper);
      for (const [gx, gz] of [[1.28, -29.30], [1.02, -29.26]] as Array<[number, number]>) {
        const tGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.09, 10), crystalGlassMat);
        tGlass.position.set(gx, 0.475, gz);
        const tLiq = new THREE.Mesh(
          new THREE.CylinderGeometry(0.036, 0.034, 0.045, 10),
          new THREE.MeshStandardMaterial({ color: 0xb85a12, roughness: 0.18 })
        );
        tLiq.position.set(gx, 0.455, gz);
        root.add(tGlass, tLiq);
      }

      // Towering Brushed-Brass Designer Arc Floor Lamp arching over the West Lounge Sofa
      const arcBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.36, 12), marbleMat);
      arcBase.position.set(-8.6, 0.18, -30.2);
      const arcStem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 2.35, 8), brassMat);
      arcStem.position.set(-8.6, 1.50, -30.2);
      const arcBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.55, 8), brassMat);
      arcBoom.rotation.z = -1.15;
      arcBoom.position.set(-7.95, 2.68, -30.2);
      const arcDome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), brassMat);
      arcDome.position.set(-7.25, 2.74, -30.2);
      const arcGlow = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), bulbWarmMat);
      arcGlow.position.set(-7.25, 2.66, -30.2);
      root.add(arcBase, arcStem, arcBoom, arcDome, arcGlow);
    }

    // 7. East Wing Backlit Honey-Onyx Executive Liquor & Espresso Bar (X = 11.2, Z = -39.2)
    {
      // Warm glowing backlit onyx slab framed in brass behind the credenza
      addBox(brassMat, 11.45, 2.08, -39.2, 0.06, 2.16, 3.06);
      addBox(onyxGlowMat, 11.41, 2.08, -39.2, 0.04, 1.98, 2.86);
      // Floating glass liquor shelves + jewel-toned crystal decanters & bottles
      const bottleMats = [
        new THREE.MeshStandardMaterial({ color: 0x1b5e36, roughness: 0.18, metalness: 0.2 }),
        new THREE.MeshStandardMaterial({ color: 0x9c4812, roughness: 0.18, metalness: 0.2 }),
        new THREE.MeshStandardMaterial({ color: 0x6e1828, roughness: 0.18, metalness: 0.2 }),
        new THREE.MeshStandardMaterial({ color: 0xd4a442, roughness: 0.18, metalness: 0.2 }),
      ];
      for (const sy of [1.52, 2.12, 2.70]) {
        addBox(crystalGlassMat, 11.16, sy, -39.2, 0.42, 0.03, 2.74);
        for (let b = 0; b < 7; b++) {
          const bz = -40.3 + b * 0.36;
          const bh = 0.22 + ((b * 7 + Math.round(sy * 10)) % 3) * 0.06;
          const bMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, bh, 8), bottleMats[(b + Math.round(sy)) % 4]);
          bMesh.position.set(11.16, sy + 0.02 + bh * 0.5, bz);
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.022, 0.09, 6), brassMat);
          neck.position.set(11.16, sy + 0.02 + bh + 0.045, bz);
          root.add(bMesh, neck);
        }
      }
      // Ice bucket & brass cocktail shaker on the credenza top (y = 0.92)
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.20, 10), brassMat);
      bucket.position.set(11.08, 1.02, -38.45);
      const shaker = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.24, 10), brassMat);
      shaker.position.set(11.06, 1.04, -38.85);
      root.add(bucket, shaker);
    }

    // 8. Illuminated Architectural Scale Model of Vesper City & X.E.A. Tower under Glass Vitrine (X = 8.4, Z = -33.2)
    {
      const mx = 8.4, mz = -33.2;
      // Sleek black-marble museum plinth with brass base kick & collar
      addBox(marbleMat, mx, 0.44, mz, 1.96, 0.88, 1.96);
      addBox(brassMat, mx, 0.05, mz, 2.02, 0.10, 2.02);
      addBox(brassMat, mx, 0.90, mz, 2.04, 0.05, 2.04);
      // Glowing miniature city baseplate
      const mapBase = new THREE.Mesh(
        new THREE.BoxGeometry(1.76, 0.04, 1.76),
        new THREE.MeshStandardMaterial({ color: 0x241e2e, emissive: 0x322446, emissiveIntensity: 0.45, roughness: 0.6 })
      );
      mapBase.position.set(mx, 0.94, mz);
      root.add(mapBase);
      // Miniature ivory/brass city blocks + central X.E.A. skyscraper spire + miniature overpass!
      const ivoryMat = new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.55 });
      const towerBlocks: Array<[number, number, number, number, number]> = [
        [0, 0, 0.22, 0.72, 0.22], // X.E.A. Tower hero spire!
        [-0.45, -0.35, 0.24, 0.34, 0.22],
        [0.42, -0.32, 0.20, 0.40, 0.24],
        [-0.48, 0.28, 0.22, 0.28, 0.26],
        [0.46, 0.30, 0.26, 0.32, 0.22],
        [-0.18, -0.52, 0.18, 0.26, 0.18],
        [0.24, 0.54, 0.20, 0.22, 0.18],
        [-0.64, -0.02, 0.16, 0.20, 0.34],
        [0.64, -0.04, 0.18, 0.24, 0.30],
      ];
      for (const [bx, bz, bw, bh, bd] of towerBlocks) {
        addBox(bx === 0 && bz === 0 ? brassMat : ivoryMat, mx + bx, 0.96 + bh * 0.5, mz + bz, bw, bh, bd);
      }
      // Miniature raised expressway + tiny eerie crouching brass anomaly figure perched on it!
      addBox(darkBrassMat, mx, 1.09, mz + 0.38, 1.62, 0.035, 0.11);
      const miniGiant = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3b1f14, roughness: 0.4 }));
      miniGiant.scale.set(1.2, 1.4, 0.9);
      miniGiant.position.set(mx, 1.15, mz + 0.38);
      root.add(miniGiant);
      // Glass display case hood + brass corner posts
      addBox(crystalGlassMat, mx, 1.38, mz, 1.84, 0.88, 1.84);
      for (const sx of [-0.92, 0.92]) {
        for (const sz of [-0.92, 0.92]) {
          addBox(brassMat, mx + sx, 1.38, mz + sz, 0.035, 0.90, 0.035);
        }
      }
      addBox(brassMat, mx, 1.83, mz, 1.90, 0.03, 1.90);
    }

    // 9. Abandoned Decay Touches: Scattered Executive Blueprints/Papers, Tipped Wastebasket, Rainwater Puddle!
    const papers: Array<[number, number, number, number, number]> = [
      [-1.8, -38.4, 0.32, 0.24, 0.4],
      [-0.6, -38.7, 0.28, 0.36, -0.8],
      [1.4, -38.5, 0.44, 0.32, 0.25],
      [-8.1, -33.2, 0.34, 0.26, 1.1],
      [-7.6, -35.1, 0.38, 0.28, -0.5],
      [4.2, -29.2, 0.30, 0.22, 0.7],
      [6.4, -36.4, 0.42, 0.30, -0.35],
    ];
    for (const [px, pz, pw, pd, rot] of papers) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), paperMat);
      sheet.rotation.set(-Math.PI / 2, 0, rot);
      sheet.position.set(px, 0.028, pz);
      sheet.renderOrder = 3;
      root.add(sheet);
    }
    // Tipped-over brass executive wastebasket near West desk
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.34, 10, 1, true), darkBrassMat);
    basket.position.set(-8.25, 0.16, -35.5);
    basket.rotation.set(Math.PI / 2, 0, 0.65);
    root.add(basket);
    // Dark mirror-slick rainwater puddle seeping in beneath the open South panoramic casement windows
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(1.45, 16),
      new THREE.MeshStandardMaterial({
        color: 0x1e192a,
        roughness: 0.06,
        metalness: 0.72,
        transparent: true,
        opacity: 0.62,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
      })
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.scale.set(1.6, 0.72, 1);
    puddle.position.set(-1.6, 0.025, -23.5);
    puddle.renderOrder = 3;
    root.add(puddle);
  }

  /**
   * Blue-parity 160 floating interior dust motes (placed in Lobby, Floor 114 Lounge, & Capsule Chamber —
   * intentionally ZERO in Floor 74's canon "white dust-free hallway"!).
   */
  private buildAtmosphericDust(): void {
    const count = 160;
    const positions = new Float32Array(count * 3);
    this.dustBasePositions = new Float32Array(count * 3);
    let seed = 9303;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      if (i < 55) {
        // X.E.A. Lobby
        x = (rnd() - 0.5) * 18;
        y = 0.5 + rnd() * 3.8;
        z = -23.0 - rnd() * 16.5;
      } else if (i < 115) {
        // Floor 114 Dusty Lounge
        x = (rnd() - 0.5) * 20;
        y = VIOLET_F114_Y + 0.4 + rnd() * 3.8;
        z = -23.0 - rnd() * 19.5;
      } else {
        // Floor 74 Containment Chamber
        x = (rnd() - 0.5) * 19;
        y = VIOLET_F74_Y + 0.5 + rnd() * 4.4;
        z = -45.5 - rnd() * 15.5;
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.dustBasePositions[i * 3] = x;
      this.dustBasePositions[i * 3 + 1] = y;
      this.dustBasePositions[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    // Soft radial circular sprite texture prevents giant RGB-aberrated WebGL square blocks near the camera!
    const dotCanvas = document.createElement('canvas');
    dotCanvas.width = 16;
    dotCanvas.height = 16;
    const dctx = dotCanvas.getContext('2d')!;
    const grad = dctx.createRadialGradient(8, 8, 0, 8, 8, 7.5);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.5, 'rgba(215,205,235,0.42)');
    grad.addColorStop(1, 'rgba(215,205,235,0.0)');
    dctx.fillStyle = grad;
    dctx.fillRect(0, 0, 16, 16);
    const dotTex = new THREE.CanvasTexture(dotCanvas);

    this.dustMat = new THREE.PointsMaterial({
      color: 0xb6acc8,
      map: dotTex,
      size: 0.032,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(geo, this.dustMat);
    this.scene.add(this.dustPoints);
  }

  /**
   * The GLBs share faces: the whole floor of the lift on 114 lies in the plane of the room's floor, and every
   * door jamb is within 5 mm of the wall it is set in. Those flicker. Pull each pair a centimetre or two apart.
   */
  private separateCoplanarFaces(root: THREE.Object3D): void {
    root.traverse((o) => {
      const n = o.name;
      if (/_CabFloor$/.test(n)) o.position.y += 0.014;
      else if (/_PortalRevealL$/.test(n)) o.position.x += 0.028;
      else if (/_PortalRevealR$/.test(n)) o.position.x -= 0.028;
      // The two leaves only touched, and the light of the hall crawled along the join. Now one closes behind the other
      else if (/_(F114|F74)_ElevDoorL$|_LobbyElevR_DoorL$/.test(n)) o.scale.set(o.scale.x * 1.03, o.scale.y, o.scale.z * 0.86);
      // Its bright edge poked a centimetre into the cab, and crawled as a row of dots over the doors
      else if (/_PortalLintel$/.test(n)) o.scale.z *= 0.9;
      else if (/_FrameTop$/.test(n)) o.scale.set(o.scale.x * 1.012, o.scale.y, o.scale.z * 0.97);
      else if (/ElevHeader/.test(n)) o.scale.z *= 0.92;
      else if (/(ChamberWallSTop|WaitWallSTop|_DivTop)$/.test(n)) o.scale.z *= 0.94;
      else if (/_SpecCabBack$/.test(n)) o.scale.x *= 0.97;
      else if (/_CabCeil$/.test(n)) o.scale.set(o.scale.x * 1.01, o.scale.y, o.scale.z * 1.035);
      else if (n === 'V_F114_FramedPhoto_2' || n === 'V_F114_FramedPhotoArt_2') o.position.x -= 0.03;
      else if (/_ExamSmear$/.test(n)) o.position.y += 0.008;
      else {
        const desk = /V_LobbyDeskTop_(\d+)$/.exec(n);
        if (desk && Number(desk[1]) % 2) o.position.y += 0.009;
      }
    });
  }

  private async loadBlenderAssets(): Promise<void> {
    try {
      const [street, lobby, f114, f74, giantProto, ...escortAssets] = await Promise.all([
        loadGLBModel('./models/violet_street.glb', true),
        loadGLBModel('./models/violet_lobby.glb', true),
        loadGLBModel('./models/violet_floor114.glb', true),
        loadGLBModel('./models/violet_floor74.glb', true),
        loadUncleanGiantProto(),
        loadGLBWithAnimations('./models/violet_escort.glb', true),
        loadGLBWithAnimations('./models/violet_escort.glb', true),
        loadGLBWithAnimations('./models/violet_escort.glb', true),
        loadGLBWithAnimations('./models/violet_escort.glb', true),
      ]);

      // Rich wet dark-amber organic sludge (zero blown-out white glare plates!)
      const enhanceWetBrown = (root: THREE.Object3D) => {
        root.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const n = o.name;
          if (n.includes('Spill') || n.includes('BrownSeep') || n.includes('BaseSludge')) {
            o.material = new THREE.MeshStandardMaterial({
              map: this.tex.meltedBrown,
              color: new THREE.Color(0x6e3b1b),
              roughness: 0.36,
              metalness: 0.04,
              polygonOffset: true,
              polygonOffsetFactor: -3,
              polygonOffsetUnits: -6,
            });
            if (n.includes('BrownSeep')) {
              o.position.y += 0.014;
              o.renderOrder = 2;
            }
          }
        });
      };

      // 1. Street + Cars + Wireless Receiver + Skyscrapers + Expressways
      enhanceWetBrown(street);
      this.streetRoot.add(street);

      // Hide the GLB's old "South" skyline/shatter band & darken bright cartoon skyline windows to dead twilight charcoal!
      street.traverse((o) => {
        const n = o.name;
        if (
          n.startsWith('V_Skyline_South_') ||
          n.startsWith('V_SkylinePent_South_') ||
          n.startsWith('V_ShatteredBand_South_') ||
          n.startsWith('V_ShatOoze_South_') ||
          n.startsWith('V_ShatMull_South_') ||
          n.startsWith('V_BrownGrowth_South_')
        ) {
          o.visible = false;
          return;
        }
        if (o instanceof THREE.Mesh) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          if (n.startsWith('V_Skyline_')) {
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial && !mat.userData.__violetDarkened) {
                mat.userData.__violetDarkened = true;
                mat.color.multiplyScalar(0.86);
                if (mat.emissiveIntensity > 0.15) {
                  mat.emissive.multiplyScalar(0.42);
                  mat.emissiveIntensity *= 0.45;
                }
              }
            }
          } else if (n.startsWith('V_Car')) {
            // Clamp metallic car paints so they don't render pitch-black with zero IBL environment map!
            const isClean = n.startsWith('V_CarClean');
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial) {
                mat.metalness = Math.min(mat.metalness, isClean ? 0.30 : 0.18);
                mat.roughness = Math.max(mat.roughness, isClean ? 0.42 : 0.68);
              }
            }
          } else if (/Paint|Lane|Stripe|Mark|Crosswalk/i.test(n)) {
            o.position.y += 0.012;
            o.renderOrder = 2;
            for (const mat of mats) {
              mat.polygonOffset = true;
              mat.polygonOffsetFactor = -4;
              mat.polygonOffsetUnits = -8;
            }
          }
        }
      });

      const receiverMeshes: THREE.Object3D[] = [];
      street.traverse((o) => {
        if (o.name.startsWith('V_WirelessReceiver')) {
          receiverMeshes.push(o);
        } else if (o.name === 'V_CarDirty_1_WipeGlass') {
          this.dirtyCarWipeGlass = o;
        } else if (o.name === 'V_CarClean_DoorL') {
          this.cleanCarDoor = o;
          // Start closed (unlocked!) until player opens it
          o.rotation.y = -0.26;
          this.cleanCarDoorAngle = -0.26;
          this.cleanCarDoorTarget = -0.26;
        }
      });
      for (const rm of receiverMeshes) {
        this.wirelessReceiverGroup.attach(rm);
      }
      this.wirelessReceiverGroup.visible = false;
      this.scene.add(this.wirelessReceiverGroup);

      // 2. X.E.A. Lobby
      this.lobbyRoot.add(lobby);
      lobby.traverse((o) => {
        if (o.name === 'V_LobbyPCScreen' && o instanceof THREE.Mesh) {
          this.lobbyPcScreen = o;
        } else if (o.name === 'V_LobbyElevR_DoorL') {
          this.elevatorDoors[1].left = o;
          this.elevatorDoors[1].leftBaseX = o.position.x;
        } else if (o.name === 'V_LobbyElevR_DoorR') {
          this.elevatorDoors[1].right = o;
          this.elevatorDoors[1].rightBaseX = o.position.x;
        } else if (o.name === 'V_LobbyElevR_CabLight' && o instanceof THREE.Mesh) {
          this.elevCabFixtures[1] = o;
        }
      });

      // 3. Floor 114 Observation Lounge — upgrade GLB floor/walls/furniture finishes into dark marble, walnut & brass luxury!
      this.floor114Root.add(f114);
      f114.traverse((o) => {
        if (o.name === 'V_F114_Btn74Glow') {
          this.f114Btn74Glow = o;
          o.visible = false; // illuminates eerily on its own after viewing the windows!
        } else if (o.name === 'V_F114_ElevDoorL') {
          this.elevatorDoors[114].left = o;
          this.elevatorDoors[114].leftBaseX = o.position.x;
        } else if (o.name === 'V_F114_ElevDoorR') {
          this.elevatorDoors[114].right = o;
          this.elevatorDoors[114].rightBaseX = o.position.x;
        } else if (o.name === 'V_F114_CabLight' && o instanceof THREE.Mesh) {
          this.elevCabFixtures[114] = o;
        } else if (o instanceof THREE.Mesh) {
          const n = o.name;
          if (/^V_F114_(ClosedPane_South_(-9|6)|Mullion_South_(-9|-6|6|9)|OpenCasement_South_(-6|3))$/.test(n)) this.topFloor.breakable.push(o);
          if (n === 'V_F114_LCDTV') {
            o.visible = false; // VioletTopFloor has the screen
          } else if (n === 'V_F114_Floor') {
            // Deep polished dark travertine/slate penthouse floor
            const mat = (o.material as THREE.MeshStandardMaterial).clone();
            mat.color.setHex(0x28242c);
            mat.roughness = 0.34;
            mat.metalness = 0.14;
            o.material = mat;
          } else if (n === 'V_F114_BoardTableTop' || n === 'V_F114_ExecDeskTop' || n === 'V_F114_CredenzaTop') {
            // Polished dark walnut & obsidian lacquer executive surfaces
            const mat = (o.material as THREE.MeshStandardMaterial).clone();
            mat.color.setHex(0x2b1911);
            mat.roughness = 0.24;
            mat.metalness = 0.12;
            o.material = mat;
          } else if (n.startsWith('V_F114_Couch')) {
            // Rich cognac/oxblood executive leather
            const mat = (o.material as THREE.MeshStandardMaterial).clone();
            mat.color.setHex(0x47221c);
            mat.roughness = 0.44;
            mat.metalness = 0.08;
            o.material = mat;
          }
        }
      });

      // 4. Floor 74 Dr. Borisizki Clinic & Containment Chamber
      //    Reparent all non-cab Floor 74 nodes under f74NonCabGroup so Floor 13 hides Waiting Room cleanly!
      //    Also fix coplanar ExamDrawers / ExamBase Z-fighting (seen as large black diagonal triangles in Exam Rooms!)
      enhanceWetBrown(f74);
      this.floor74Root.add(f74);
      this.floor74Root.updateMatrixWorld(true);
      f74.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const n = o.name;
        if (n === 'V_F74_ExamDrawers_W') {
          o.position.x += 0.022;
        } else if (n === 'V_F74_ExamDrawers_E') {
          o.position.x -= 0.022;
        } else if (n.startsWith('V_F74_ExamPaper') || n === 'V_F74_ExamSmear') {
          o.position.y += 0.008;
        }
        if (/ExamDrawers|ExamPaper|ExamSmear|Poster|Chart|XrayScreen/i.test(n)) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const mat of mats) {
            mat.polygonOffset = true;
            mat.polygonOffsetFactor = -3;
            mat.polygonOffsetUnits = -6;
          }
        }
      });
      const nonCabChildren: THREE.Object3D[] = [];
      const isF74CabNode = (name: string): boolean =>
        /^V_F74_(Cab|ElevDoor|Rail|Frame|Portal|Marquee)/i.test(name);
      for (const ch of [...f74.children]) {
        if (!isF74CabNode(ch.name)) {
          nonCabChildren.push(ch);
        }
      }
      for (const nc of nonCabChildren) {
        this.f74NonCabGroup.attach(nc);
      }
      this.floor74Root.traverse((o) => {
        if (o.name === 'V_F74_DoctorDoor') {
          this.borisizkiDoor = o;
        } else if (o.name === 'V_F74_KeyCodeDoor') {
          this.keyCodeDoor = o;
        } else if (o.name === 'V_F74_LordsTearsBinder') {
          this.binderMesh = o;
        } else if (o.name === 'V_F74_ElevDoorL') {
          this.elevatorDoors[74].left = o;
          this.elevatorDoors[74].leftBaseX = o.position.x;
        } else if (o.name === 'V_F74_ElevDoorR') {
          this.elevatorDoors[74].right = o;
          this.elevatorDoors[74].rightBaseX = o.position.x;
        } else if (o.name === 'V_F74_CabLight' && o instanceof THREE.Mesh) {
          this.elevCabFixtures[74] = o;
        }
      });
      const tubes = (re: RegExp): THREE.Mesh[] => {
        const out: THREE.Mesh[] = [];
        this.floor74Root.traverse((o) => {
          if (o instanceof THREE.Mesh && re.test(o.name)) out.push(o);
        });
        return out;
      };
      this.ward.setTubes(tubes(/^V_F74_WaitFluor/), tubes(/^V_F74_HallLight/), this.f74Cones);
      if (this.thirteenthFloorActive) {
        this.f74NonCabGroup.visible = false;
      }

      for (const r of [lobby, f114, this.floor74Root]) this.separateCoplanarFaces(r);

      // 5. Instantiate 4 Rigged & Animated 1974 Foundation Armed Escort Agents
      for (let i = 0; i < 4; i++) {
        const asset = escortAssets[i];
        const clone = asset.scene;
        clone.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            (o as THREE.Mesh).frustumCulled = false;
          }
        });
        const root = new THREE.Group();
        root.add(clone);
        root.position.set(-1.8 + i * 1.2, 0, 14.8);
        root.visible = false;

        let mixer: THREE.AnimationMixer | null = null;
        const actions: Record<string, THREE.AnimationAction> = {};
        if (asset.animations.length > 0) {
          mixer = new THREE.AnimationMixer(clone);
          for (const clip of asset.animations) {
            const act = mixer.clipAction(clip);
            act.loop = THREE.LoopRepeat;
            actions[clip.name] = act;
          }
          const idleAct = actions['Idle'] ?? Object.values(actions)[0];
          if (idleAct) {
            idleAct.reset().play();
          }
        }

        const muzzleLight = new THREE.PointLight(0xffb862, 0, 10, 1.5);
        muzzleLight.position.set(0.22, 1.32, 0.85);
        root.add(muzzleLight);

        this.scene.add(root);
        this.escorts.push({
          root,
          mixer,
          actions,
          currentClip: 'Idle',
          targetPos: root.position.clone(),
          targetYaw: 0,
          active: true,
          isLeftBehindUnit: i === 3,
          fate: 'alive',
          muzzleLight,
          shotAccum: 0,
          maulTimer: 0,
        });
      }

      await this.finale.load();

      // 6. Instantiate Unified Dark Fog-Shrouded Unclean Giants with DEDICATED materials
      //    so South Giant's dynamic uGroundY on the street NEVER half-dissolves it when shot or descending!
      this.uncleanMistMat = this.createUncleanMistMaterial();
      this.uncleanMistMat.uniforms.uMistScale.value = 0.0042;
      this.uncleanMistMat.uniforms.uGroundY.value = 14.2;

      this.southUncleanMistMat = this.createUncleanMistMaterial();
      this.southUncleanMistMat.uniforms.uMistScale.value = 0.0055;
      this.southUncleanMistMat.uniforms.uGroundY.value = 14.35;
      this.southUncleanMistMat.uniforms.uCloseKill.value = 0.92;
      // Front-light the South Giant facing X.E.A. (-Z) so it reads as sculpted horror instead of a backlit black slab!
      (this.southUncleanMistMat.uniforms.uKey.value as THREE.Vector3).set(-0.35, 0.72, -0.58);

      const brownGelMat = new THREE.MeshStandardMaterial({
        map: this.tex.meltedBrown,
        color: new THREE.Color(0x2d170b),
        roughness: 0.24,
        metalness: 0.06,
      });

      const makeUncleanRig = (
        pos: THREE.Vector3,
        yaw: number,
        scale: number,
        mat: THREE.ShaderMaterial
      ): UncleanGiantRig => {
        const rig = instantiateUncleanGiant(
          giantProto,
          mat,
          brownGelMat,
          this.streetFogColor,
          { facePlusZ: false }
        );
        rig.root.position.copy(pos);
        rig.root.rotation.y = yaw;
        rig.root.scale.setScalar(scale);
        this.scene.add(rig.root);
        return rig;
      };

      // North Encircling Expressway Torso: resting directly on the actual highway deck at Z = -88.0, Y = 15.6
      // (already hidden outside Floor 114 so it never clips into Floor 74!)
      this.northUnclean = makeUncleanRig(
        new THREE.Vector3(-46, 15.6, -88.0),
        -Math.PI * 0.5, // crawling East along highway
        2.15,
        this.uncleanMistMat
      );
      this.northUnclean.root.visible = false;

      // South Climax Raised Expressway Torso (perched cleanly atop the Z = +36 overpass deck facing X.E.A.!)
      this.southUnclean = makeUncleanRig(
        new THREE.Vector3(0, 15.3, 36.0),
        0, // facing -Z straight down the avenue toward X.E.A.!
        1.22,
        this.southUncleanMistMat
      );
      this.southUnclean.root.visible = this.climaxActive;

      this.loaded = true;
      this.refreshEscortVisibility();
      batchStatic(this.scene, this, 64, 1000); // a whole city: far fewer, larger pieces
      this.buildElevatorDisplays();
    } catch (err) {
      console.error('[VioletTestWorld] Failed to load Blender GLBs:', err);
    }
  }

  private buildColliders(): void {
    // --- STREET COLLIDERS ---
    // Continuous West & East X.E.A. avenue walls (Z: -24..+24) seamlessly joining the South Outer City & Underpass!
    this.streetColliders.push(makeBoxFromCenter(-16.5, 4, 0.0, 1.0, 10, 48.0));
    this.streetColliders.push(makeBoxFromCenter(16.5, 4, 0.0, 1.0, 10, 48.0));
    // X.E.A. front piers (X = -12..+12) leaving ajar etched glass doorway open at X in [-1.45, +1.45]
    this.streetColliders.push(makeBoxFromCenter(-6.75, 2.5, -22.0, 10.5, 6, 1.0));
    this.streetColliders.push(makeBoxFromCenter(6.75, 2.5, -22.0, 10.5, 6, 1.0));
    // Gate X.E.A. glass doorway until wireless switch unlocks (prevents early sequence-break into dead lobby!)
    this.streetColliders.push(makeBoxFromCenter(0.0, 2.5, -22.0, 3.2, 6, 0.8));
    // North sidewalk end stops behind X.E.A.'s outer flanks
    this.streetColliders.push(makeBoxFromCenter(-14.2, 2.5, -22.0, 4.8, 6, 0.8));
    this.streetColliders.push(makeBoxFromCenter(14.2, 2.5, -22.0, 4.8, 6, 0.8));
    // 4 Streamlined Cars collision boxes
    this.streetColliders.push(makeBoxFromCenter(-4.6, 1.0, 5.2, 2.1, 2.2, 4.7));
    this.streetColliders.push(makeBoxFromCenter(-5.0, 1.0, -6.2, 2.1, 2.2, 4.7));
    this.streetColliders.push(makeBoxFromCenter(5.2, 1.0, 7.8, 2.1, 2.2, 4.7));
    this.streetColliders.push(makeBoxFromCenter(4.2, 1.0, -4.6, 2.0, 2.2, 4.5));

    // --- LOBBY COLLIDERS (X: -11..+11, Z: -22..-41, spacious right elevator cab X: 1.4..5.6, Z: -41..-44.9) ---
    this.lobbyColliders.push(makeBoxFromCenter(-11.0, 2.5, -31.5, 0.8, 6, 20));
    this.lobbyColliders.push(makeBoxFromCenter(11.0, 2.5, -31.5, 0.8, 6, 20));
    // Back elevator wall split cleanly around spacious right elevator doorway (X: 2.3..4.7)
    this.lobbyColliders.push(makeBoxFromCenter(-4.35, 2.5, -40.8, 13.3, 6, 0.9));
    this.lobbyColliders.push(makeBoxFromCenter(7.85, 2.5, -40.8, 6.3, 6, 0.9));
    // Spacious 4.2m x 3.8m right elevator cab interior walls
    this.lobbyColliders.push(makeBoxFromCenter(1.36, 2.5, -42.98, 0.24, 5, 4.0));
    this.lobbyColliders.push(makeBoxFromCenter(5.64, 2.5, -42.98, 0.24, 5, 4.0));
    this.lobbyColliders.push(makeBoxFromCenter(3.5, 2.5, -44.96, 4.5, 5, 0.28));
    // Front pocket return walls inside cab framing the 2.4m doorway
    this.lobbyColliders.push(makeBoxFromCenter(1.84, 2.5, -41.08, 0.92, 5, 0.24));
    this.lobbyColliders.push(makeBoxFromCenter(5.16, 2.5, -41.08, 0.92, 5, 0.24));
    this.lobbyElevDoorColliderIdx = this.lobbyColliders.length;
    this.lobbyColliders.push(makeBoxFromCenter(3.5, 2.5, -40.98, 2.45, 5, 0.26));
    // Front wall with open doorway at X in [-1.45, +1.45]
    this.lobbyColliders.push(makeBoxFromCenter(-6.5, 2.5, -22.0, 10.0, 6, 0.9));
    this.lobbyColliders.push(makeBoxFromCenter(6.5, 2.5, -22.0, 10.0, 6, 0.9));
    // C-Shaped Reception Desk core arc
    this.lobbyColliders.push(makeBoxFromCenter(0, 1.0, -30.0, 3.8, 2.0, 1.4));
    // Lobby pillars
    for (const cx of [-6.5, 6.5]) {
      for (const cz of [-27.5, -35.5]) {
        this.lobbyColliders.push(makeBoxFromCenter(cx, 2.5, cz, 1.0, 5, 1.0));
      }
    }

    // --- FLOOR 114 COLLIDERS (Y = 82.0, X: -12..+12, Z: -22..-44) ---
    const y114 = VIOLET_F114_Y + 2.0;
    this.floor114Colliders.push(makeBoxFromCenter(-12.0, y114, -33.0, 0.8, 5, 23));
    this.floor114Colliders.push(makeBoxFromCenter(12.0, y114, -33.0, 0.8, 5, 23));
    this.floor114Colliders.push(makeBoxFromCenter(0, y114, -22.05, 24.5, 5, 0.8));
    this.floor114Colliders.push(makeBoxFromCenter(0, y114, -43.95, 24.5, 5, 0.8));
    // Central elevator core island (X: -5.4..+6.0, Z: -33.2..-37.6) around spacious cab (X: 1.4..5.6, Z: -33.3..-37.2)
    this.floor114Colliders.push(makeBoxFromCenter(-2.0, y114, -35.4, 6.72, 5, 4.4));
    this.floor114Colliders.push(makeBoxFromCenter(5.82, y114, -35.4, 0.44, 5, 4.4));
    this.floor114Colliders.push(makeBoxFromCenter(3.5, y114, -37.38, 4.5, 5, 0.56));
    this.floor114Colliders.push(makeBoxFromCenter(1.84, y114, -33.40, 0.92, 5, 0.26));
    this.floor114Colliders.push(makeBoxFromCenter(5.16, y114, -33.40, 0.92, 5, 0.26));
    this.f114ElevDoorColliderIdx = this.floor114Colliders.length;
    this.floor114Colliders.push(makeBoxFromCenter(3.5, y114, -33.32, 2.45, 5, 0.26));
    this.floor114Colliders.push(makeBoxFromCenter(1.2, y114, -27.7, 4.7, 4, 0.7));
    // Top-floor abandoned executive furniture colliders: boardroom table, west desk, east credenza, architectural model vitrine.
    this.floor114Colliders.push(
      makeBoxFromCenter(0, VIOLET_F114_Y + 0.82, -40.35, 5.35, 1.64, 1.85),
      makeBoxFromCenter(-9.55, VIOLET_F114_Y + 0.9, -34.2, 1.4, 1.8, 2.75),
      makeBoxFromCenter(11.2, VIOLET_F114_Y + 0.9, -39.2, 1.0, 1.8, 3.0),
      makeBoxFromCenter(8.4, VIOLET_F114_Y + 0.95, -33.2, 2.1, 1.9, 2.1)
    );

    // --- FLOOR 74 COLLIDERS (Y = 40.0, Waiting -> White Hallway & Exam Rooms -> Capsule Chamber) ---
    const y74 = VIOLET_F74_Y + 2.0;
    // Waiting room South wall split cleanly around Floor 74 spacious elevator doorway (X: 2.3..4.7, cab Z: -16.1..-20.0)
    this.floor74Colliders.push(makeBoxFromCenter(-2.35, y74, -20.0, 9.3, 4, 0.7));
    this.floor74Colliders.push(makeBoxFromCenter(5.85, y74, -20.0, 2.3, 4, 0.7));
    this.floor74Colliders.push(makeBoxFromCenter(1.36, y74, -18.04, 0.24, 4, 4.0));
    this.floor74Colliders.push(makeBoxFromCenter(5.64, y74, -18.04, 0.24, 4, 4.0));
    this.floor74Colliders.push(makeBoxFromCenter(3.5, y74, -16.06, 4.5, 4, 0.28));
    this.floor74Colliders.push(makeBoxFromCenter(1.84, y74, -19.92, 0.92, 4, 0.24));
    this.floor74Colliders.push(makeBoxFromCenter(5.16, y74, -19.92, 0.92, 4, 0.24));
    this.f74ElevDoorColliderIdx = this.floor74Colliders.length;
    this.floor74Colliders.push(makeBoxFromCenter(3.5, y74, -20.02, 2.45, 4, 0.26));
    this.floor74Colliders.push(makeBoxFromCenter(-7.0, y74, -32.0, 0.8, 4, 24.5));
    this.floor74Colliders.push(makeBoxFromCenter(7.0, y74, -32.0, 0.8, 4, 24.5));
    // Waiting reception desk
    this.floor74Colliders.push(makeBoxFromCenter(3.4, y74 - 1.0, -26.2, 1.4, 2.0, 3.6));
    // Partition at Z = -30 with Dr. Borisizki door gap X in [-0.9, +0.9]
    this.floor74Colliders.push(makeBoxFromCenter(-3.95, y74, -30.0, 6.1, 4, 0.6));
    this.floor74Colliders.push(makeBoxFromCenter(3.95, y74, -30.0, 6.1, 4, 0.6));
    this.borisizkiColliderIdx = this.floor74Colliders.length;
    this.floor74Colliders.push(makeBoxFromCenter(0, y74, -30.0, 1.8, 4, 0.5));

    // White hallway partition walls (X = ±1.9) with exam room doorway gaps at Z in [-37.1, -35.5]
    for (const sx of [-1.9, 1.9]) {
      this.floor74Colliders.push(makeBoxFromCenter(sx, y74, -32.75, 0.45, 4, 5.4));
      this.floor74Colliders.push(makeBoxFromCenter(sx, y74, -40.55, 0.45, 4, 6.8));
    }
    // Exam Room 01 (West) & Exam Room 02 (East) hero furniture colliders
    this.floor74Colliders.push(
      makeBoxFromCenter(-4.5, y74 - 1.0, -37.0, 1.05, 1.4, 2.05),
      makeBoxFromCenter(4.5, y74 - 1.0, -37.0, 1.05, 1.4, 2.05),
      makeBoxFromCenter(-5.4, y74 - 1.0, -33.4, 1.0, 1.2, 0.7),
      makeBoxFromCenter(-4.5, y74 - 1.0, -43.35, 1.35, 1.4, 0.7),
      makeBoxFromCenter(5.3, y74 - 1.0, -33.0, 1.7, 1.4, 0.95),
      makeBoxFromCenter(4.6, y74 - 0.5, -43.35, 1.75, 2.4, 0.7)
    );
    // End of white hallway at Z = -44 with Key-Coded door gap X in [-0.95, +0.95]
    this.floor74Colliders.push(makeBoxFromCenter(-6.3, y74, -44.1, 10.6, 5, 0.8));
    this.floor74Colliders.push(makeBoxFromCenter(6.3, y74, -44.1, 10.6, 5, 0.8));
    this.keyCodeColliderIdx = this.floor74Colliders.length;
    this.floor74Colliders.push(makeBoxFromCenter(0, y74, -44.0, 2.0, 4, 0.6));

    // Vast Containment Chamber walls (X: -11.5..+11.5, Z: -44.2..-62.6)
    this.floor74Colliders.push(makeBoxFromCenter(-11.5, y74, -53.4, 0.8, 6, 19.0));
    this.floor74Colliders.push(makeBoxFromCenter(11.5, y74, -53.4, 0.8, 6, 19.0));
    this.floor74Colliders.push(makeBoxFromCenter(0, y74, -62.6, 23.5, 6, 0.8));
    // 6 Containment Capsule cylindrical plinth colliders
    for (const [cx, cz] of [
      [-4.8, -50.0],
      [4.8, -50.0],
      [-5.2, -55.0],
      [5.2, -55.0],
      [-5.2, -60.0],
      [5.2, -60.0],
    ]) {
      this.floor74Colliders.push(makeBoxFromCenter(cx, y74, cz, 1.75, 4.5, 1.75));
    }
  }

  public getCollidersForZone(zone: VioletZone): BoxCollider[] {
    if (zone === 'street') return this.streetColliders;
    if (zone === 'lobby') return this.lobbyColliders;
    if (zone === 'floor114') return this.floor114Colliders;
    return this.floor74Colliders;
  }

  private emitOrRun(action: VioletActionType, localFn: () => void, hitUnclean?: boolean): void {
    if (this.cb.onNetworkAction) {
      this.cb.onNetworkAction(action, hitUnclean);
    } else {
      localFn();
    }
  }

  private setupInteractables(): void {
    const add = (
      id: string,
      label: string,
      x: number,
      y: number,
      z: number,
      maxDist: number,
      size: readonly [number, number, number],
      onInteract: () => void,
      isEnabled?: () => boolean
    ) => {
      this.interactables.push({
        id,
        label,
        position: new THREE.Vector3(x, y, z),
        size,
        radius: maxDist,
        onInteract,
        enabled: isEnabled,
      });
    };

    // === STREET ===
    add(
      'v_dirty_car_1',
      'E · WIPE THE GLASS',
      -4.6,
      0.85,
      5.2,
      2.3,
      [2.0, 1.35, 4.7],
      () => this.emitOrRun('wipe_dirty_car', () => this.applyAction('wipe_dirty_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.dirtyCarWiped
    );
    add(
      'v_dirty_car_2',
      'E · LOOK INSIDE',
      -5.0,
      0.85,
      -6.2,
      2.3,
      [2.0, 1.35, 4.7],
      () => this.emitOrRun('inspect_dirty_car', () => this.applyAction('inspect_dirty_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.dirtyCarsChecked.has(2)
    );
    add(
      'v_dirty_car_3',
      'E · LOOK INSIDE',
      5.2,
      0.85,
      7.8,
      2.3,
      [2.0, 1.35, 4.7],
      () => this.emitOrRun('inspect_dirty_car', () => this.applyAction('inspect_dirty_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.dirtyCarsChecked.has(3)
    );
    add(
      'v_clean_car_enter',
      'E · GET IN',
      4.08,
      0.85,
      -4.6,
      2.4,
      [2.1, 1.35, 4.5],
      () => this.emitOrRun('enter_clean_car', () => this.applyAction('enter_clean_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.wirelessActive
    );
    add(
      'v_clean_car_dash',
      'E · DASHBOARD',
      4.39,
      0.84,
      -5.22,
      1.9,
      [1.66, 0.38, 0.52],
      () => this.emitOrRun('inspect_dashboard', () => this.applyAction('inspect_dashboard')),
      () => this.insideCleanCar && !this.dashboardInspected
    );
    add(
      'v_clean_car_exit',
      'E · GET OUT',
      3.1,
      0.85,
      -4.75,
      2.2,
      [0.45, 1.1, 1.75],
      () => this.emitOrRun('exit_clean_car_wireless', () => this.applyAction('exit_clean_car_wireless')),
      () => this.insideCleanCar && this.wirelessActive
    );
    add(
      'v_xea_early_doors',
      'SEALED',
      0.04,
      1.76,
      -22.33,
      2.5,
      [3.2, 3.2, 0.35],
      () => this.cb.onReturnTooEarly(),
      () => this.currentFloor === 1 && !this.wirelessActive && !this.insideCleanCar
    );

    // === LOBBY ===
    add(
      'v_lobby_pc',
      'E · USE',
      1.35,
      1.52,
      -30.35,
      2.1,
      [0.62, 0.58, 0.28],
      () => this.cb.onOpenLobbyPC(),
      () => this.currentFloor === 1 && this.wirelessActive && !this.lobbyPcLockedOut
    );
    add(
      'v_broken_elev',
      'E · SHAFT',
      -3.0,
      1.5,
      -41.02,
      2.3,
      [2.1, 2.68, 0.5],
      () => this.cb.onInspectBrokenElevator(),
      () => this.currentFloor === 1 && this.wirelessActive
    );
    add(
      'v_lobby_elev_call',
      'E · CALL ELEVATOR',
      1.98,
      1.46,
      -40.50,
      2.4,
      [0.55, 0.85, 0.45],
      () => {
        this.elevatorDoorTarget[1] = 1;
      },
      () => this.currentFloor === 1 && this.wirelessActive && !this.climaxActive && this.elevatorDoorTarget[1] < 0.5
    );
    add(
      'v_lobby_elev_cabpad',
      'E · KEYPAD',
      1.94,
      1.54,
      -41.22,
      2.5,
      [0.65, 1.1, 0.55],
      () => this.cb.onOpenElevatorKeypad(),
      () => this.currentFloor === 1 && this.wirelessActive && !this.climaxActive && this.elevatorDoorOpen[1] > 0.35
    );

    // === FLOOR 114 ===
    add(
      'v_f114_tv',
      'E · SCREEN',
      1.2,
      VIOLET_F114_Y + 1.85,
      -27.86,
      2.8,
      [2.1, 1.18, 0.24],
      () => this.emitOrRun('inspect_f114_tv', () => this.applyAction('inspect_f114_tv')),
      () => this.currentFloor === 114 && !this.f114TvInspected
    );
    add(
      'v_f114_win_south',
      'E · LOOK OUT',
      0.0,
      VIOLET_F114_Y + 1.6,
      -22.8,
      3.8,
      [6.2, 2.4, 0.8],
      () => this.emitOrRun('view_f114_south', () => this.applyAction('view_f114_south')),
      () => this.currentFloor === 114 && !this.f114SouthViewed
    );
    add(
      'v_f114_win_north',
      'E · LOOK OUT',
      0.0,
      VIOLET_F114_Y + 1.6,
      -43.0,
      3.8,
      [6.2, 2.4, 0.8],
      () => this.emitOrRun('view_f114_north', () => this.applyAction('view_f114_north')),
      () => this.currentFloor === 114 && !this.f114NorthViewed
    );
    add(
      'v_f114_elev_cabpad',
      'E · KEYPAD',
      1.94,
      VIOLET_F114_Y + 1.38,
      -33.56,
      2.5,
      [0.65, 1.1, 0.55],
      () => this.cb.onOpenElevatorKeypad(),
      () => this.currentFloor === 114 && this.topFloor.liftHere
    );
    add(
      'v_f114_bar',
      'E · EXECUTIVE BAR',
      11.0,
      VIOLET_F114_Y + 1.25,
      -40.1,
      2.8,
      [1.2, 1.6, 1.6],
      () => this.cb.onCityEvent?.('f114_bar'),
      () => this.currentFloor === 114
    );
    add(
      'v_f114_model',
      'E · ARCHITECTURAL MODEL',
      8.4,
      VIOLET_F114_Y + 1.25,
      -33.2,
      3.0,
      [2.1, 1.8, 2.1],
      () => this.cb.onCityEvent?.('f114_model'),
      () => this.currentFloor === 114
    );

    const lure = (id: LureId, label: string, x: number, y: number, z: number, size: readonly [number, number, number]): void =>
      add(
        `v_f114_lure_${id}`,
        label,
        x,
        VIOLET_F114_Y + y,
        z,
        2.6,
        size,
        () => this.emitOrRun(`f114_lure_${id}`, () => this.applyAction(`f114_lure_${id}`)),
        () => this.currentFloor === 114 && this.topFloor.canUseLure(id)
      );
    lure('phone', 'E · DIAL THE PHONE', -9.45, 0.95, -35.0, [0.6, 0.5, 0.6]);
    lure('coffee', 'E · START THE COFFEE MACHINE', 10.95, 1.15, -38.15, [0.7, 0.8, 0.8]);
    lure('box', 'E · WIND THE MUSIC BOX', -6.0, 0.5, -26.8, [0.7, 0.6, 0.6]);

    // === FLOOR 74 ===
    add(
      'v_f74_signin',
      'E · SIGN-IN SHEET',
      3.06,
      VIOLET_F74_Y + 1.04,
      -25.15,
      1.9,
      [0.32, 0.14, 0.38],
      () => this.emitOrRun('inspect_signin', () => this.applyAction('inspect_signin')),
      () => this.currentFloor === 74 && !this.signInInspected
    );
    add(
      'v_f74_pc',
      'E · USE',
      3.44,
      VIOLET_F74_Y + 1.28,
      -26.2,
      2.1,
      [0.32, 0.54, 0.62],
      () => this.cb.onOpenF74PC(),
      () => this.currentFloor === 74
    );
    add(
      'v_f74_notepad',
      'E · READ',
      3.14,
      VIOLET_F74_Y + 1.04,
      -27.15,
      1.9,
      [0.26, 0.12, 0.3],
      () => this.emitOrRun('inspect_notepad', () => this.applyAction('inspect_notepad')),
      () => this.currentFloor === 74 && !this.notepadInspected
    );
    add(
      'v_f74_binder',
      'E · TAKE THE BINDER',
      3.1,
      VIOLET_F74_Y + 1.06,
      -27.62,
      1.95,
      [0.34, 0.14, 0.38],
      () => this.emitOrRun('take_lords_tears_binder', () => this.applyAction('take_lords_tears_binder')),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened && !this.binderTaken
    );
    add(
      'v_f74_doctor_door',
      'E · OPEN',
      0.0,
      VIOLET_F74_Y + 1.19,
      -30.0,
      2.2,
      [1.62, 2.38, 0.24],
      () => this.emitOrRun('open_borisizki_door', () => this.applyAction('open_borisizki_door')),
      () => this.currentFloor === 74 && !this.borisizkiDoorOpened
    );
    add(
      'v_f74_medcab_w',
      'E · CABINET',
      -6.55,
      VIOLET_F74_Y + 1.55,
      -39.8,
      2.2,
      [0.52, 0.96, 1.16],
      () => this.emitOrRun('inspect_med_cab', () => this.applyAction('inspect_med_cab')),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened && !this.medCabInspected
    );
    add(
      'v_f74_xray_panel',
      'E · X-RAYS',
      -6.62,
      VIOLET_F74_Y + 1.65,
      -36.2,
      2.4,
      [0.45, 0.95, 1.65],
      () => this.cb.onInspectF74Xrays?.(),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened
    );
    // (Dictation Tape #74-B removed: its audio/toast contradicted the removal of Chamber Seep from Capsule 002-1.)
    add(
      'v_f74_specimens',
      'E · SPECIMENS',
      4.6,
      VIOLET_F74_Y + 1.3,
      -42.95,
      2.3,
      [1.65, 1.85, 0.65],
      () => this.cb.onInspectF74Specimens?.(),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened
    );
    add(
      'v_f74_force_door',
      'E · FORCE DOOR',
      0.0,
      VIOLET_F74_Y + 1.21,
      -44.0,
      2.3,
      [1.82, 2.42, 0.28],
      () => this.emitOrRun('detonate_c4', () => this.applyAction('detonate_c4')),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened && !this.c4Blown
    );
    add(
      'v_f74_chart_mczirka',
      'E · CHART',
      4.15,
      VIOLET_F74_Y + 1.3,
      -54.65,
      2.2,
      [0.65, 0.85, 0.45],
      () => this.emitOrRun('inspect_chart_mczirka', () => this.applyAction('inspect_chart_mczirka')),
      () => this.currentFloor === 74 && this.c4Blown
    );
    add(
      'v_f74_chart_farafan',
      'E · CHART',
      -4.15,
      VIOLET_F74_Y + 1.3,
      -59.65,
      2.2,
      [0.65, 0.85, 0.45],
      () => this.emitOrRun('inspect_chart_farafan', () => this.applyAction('inspect_chart_farafan')),
      () => this.currentFloor === 74 && this.c4Blown
    );
    add(
      'v_f74_elev_cabpad',
      'E · KEYPAD',
      1.94,
      VIOLET_F74_Y + 1.38,
      -19.78,
      2.5,
      [0.65, 1.1, 0.55],
      () => this.cb.onOpenElevatorKeypad(),
      () => this.currentFloor === 74 && this.ward.liftHere
    );
    add(
      'v_f74_ticket',
      'E · TAKE A NUMBER',
      1.0,
      VIOLET_F74_Y + 1.14,
      -20.8,
      2.1,
      [0.4, 0.6, 0.4],
      () => this.emitOrRun('f74_ticket', () => this.applyAction('f74_ticket')),
      () => this.currentFloor === 74 && this.ward.canTakeTicket
    );
    add(
      'v_f74_handin',
      'E · HAND IN 093',
      3.62,
      VIOLET_F74_Y + 1.16,
      -24.85,
      2.2,
      [0.5, 0.45, 0.5],
      () => this.emitOrRun('f74_handin', () => this.applyAction('f74_handin')),
      () => this.currentFloor === 74 && this.ward.canHandIn
    );

    // === ENTRY / EXTRACTION MIRROR RIFT (relocates to Z=78.0 during climax!) ===
    add(
      'v_return_rift',
      'E · THE GLASS',
      VIOLET_RIFT_POS.x,
      VIOLET_RIFT_POS.y,
      VIOLET_RIFT_POS.z - 0.35,
      3.4,
      [2.4, 2.8, 0.9],
      () => {
        if (!this.climaxActive) {
          this.cb.onReturnTooEarly();
          return;
        }
        this.cb.onReturnThroughRift();
      },
      () => this.currentFloor === 1 && !this.insideCleanCar
    );
    this.returnRiftInteractable = this.interactables[this.interactables.length - 1] ?? null;
  }

  public applyAction(
    action: VioletActionType,
    hitUnclean?: boolean,
    opts?: { remote?: boolean; silent?: boolean }
  ): void {
    const remote = Boolean(opts?.remote);
    const silent = Boolean(opts?.silent);
    const localCb = !remote && !silent;
    const sharedCb = !silent;
    const authority = !this.isNetworkClient;
    switch (action) {
      case 'wipe_dirty_car': {
        if (this.dirtyCarWiped) return;
        this.dirtyCarWiped = true;
        this.dirtyCarsChecked.add(1);
        if (this.dirtyCarWipeGlass) {
          // Reveal glistening solid brown matter right behind the wiped window!
          this.dirtyCarWipeGlass.visible = false;
        }
        if (localCb) this.cb.onWipeDirtyCar();
        break;
      }

      case 'inspect_dirty_car': {
        const nextNum = !this.dirtyCarsChecked.has(2) ? 2 : 3;
        this.dirtyCarsChecked.add(nextNum);
        if (localCb) this.cb.onInspectDirtyCar(nextNum);
        break;
      }

      case 'enter_clean_car': {
        this.enteredCleanCar = true;
        this.cleanCarDoorTarget = -0.26; // shut door behind player!
        this.carWatcher.visible = true;
        this.carWatcherSeen = false;
        this.carWatcherVanishTimer = -1;
        if (localCb) {
          this.insideCleanCar = true;
          this.cb.onEnterCleanCar();
        }
        break;
      }

      case 'inspect_dashboard': {
        if (this.dashboardInspected) return;
        this.dashboardInspected = true;
        // Authority (host or solo) owns the retrieval-team timer so timers never diverge/duplicate.
        if (authority && !this.escortDeployed) this.escortApproachTimer = 3.2;
        if (localCb) this.cb.onInspectDashboard();
        break;
      }

      case 'escort_arrived': {
        if (this.escortDeployed) return;
        this.escortDeployed = true;
        this.wirelessReceiverGroup.visible = true;
        this.refreshEscortVisibility();
        // Position the 4 armed escorts marching up from under the expressway overpass toward the clean car
        const spots = [
          new THREE.Vector3(1.4, 0, -2.8),
          new THREE.Vector3(2.4, 0, -1.6),
          new THREE.Vector3(-0.4, 0, -2.0),
          new THREE.Vector3(0.4, 0, 8.8), // Escort-4 placing the wireless receiver!
        ];
        this.escorts.forEach((e, i) => {
          e.root.position.set(-1.5 + i * 1.0, 0, 22.0);
          e.targetPos.copy(spots[i]);
        });
        // Retrieval team reaches the car, Escort-1 cuts the hardline tether automatically.
        if (authority && !this.wirelessActive) this.escortCutTimer = 4.8;
        if (sharedCb) this.cb.onEscortArrived();
        break;
      }

      case 'escort_cut_tether': {
        if (this.wirelessActive) return;
        this.wirelessActive = true;
        // Start Lobby elevator doors OPEN as soon as wireless unlocks the lobby so players NEVER click through closed doors!
        this.elevatorDoorTarget[1] = 1;
        this.elevatorDoorOpen[1] = 1;
        // Disable early X.E.A. door gate collider so players can enter the lobby now!
        for (const c of this.streetColliders) {
          if (Math.abs(c.minZ - -22.4) < 0.05 && Math.abs(c.maxZ - -21.6) < 0.05 && c.minX > -2 && c.maxX < 2) {
            c.maxY = -99;
          }
        }
        this.carWatcher.visible = false;
        if (this.tetherCableMesh) this.tetherCableMesh.visible = false; // harness recovered!
        if (sharedCb) this.cb.onEscortCutTether();
        break;
      }

      case 'exit_clean_car_wireless': {
        if (!localCb) break;
        if (!this.insideCleanCar) break;
        this.insideCleanCar = false;
        this.cleanCarDoorTarget = 0.65;
        this.cb.onExitCleanCarWireless();
        break;
      }

      case 'lobby_pc_lockout': {
        this.lobbyPcLockedOut = true;
        if (this.lobbyPcScreen) {
          this.lobbyPcScreen.material = new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.2 });
        }
        if (this.lobbyPcLight) this.lobbyPcLight.intensity = 0;
        break;
      }

      case 'elevator_board_114': {
        if (localCb) this.cb.onStartElevatorBoarding?.(114);
        break;
      }

      case 'elevator_board_74': {
        if (localCb) this.cb.onStartElevatorBoarding?.(74);
        break;
      }

      case 'elevator_board_ground': {
        if (localCb) this.cb.onStartElevatorBoarding?.(1);
        break;
      }

      case 'elevator_go_114': {
        if (this.currentFloor === 114) return;
        if (!localCb) break;
        this.currentFloor = 114;
        this.repositionEscortsIntoCab(114);
        break;
      }

      case 'inspect_f114_tv': {
        this.f114TvInspected = true;
        if (localCb) this.cb.onInspectF114TV();
        break;
      }

      case 'view_f114_south': {
        this.f114SouthViewed = true;
        if (!silent) this.topFloor.start();
        if (localCb) this.cb.onViewF114South();
        break;
      }

      case 'view_f114_north': {
        this.f114NorthViewed = true;
        if (localCb) this.cb.onViewF114North();
        break;
      }

      case 'elevator_go_74': {
        if (this.currentFloor === 74) return;
        if (!localCb) break;
        this.currentFloor = 74;
        this.repositionEscortsIntoCab(74);
        break;
      }

      case 'inspect_signin': {
        this.signInInspected = true;
        if (localCb) this.cb.onInspectSignInSheet();
        break;
      }

      case 'inspect_f74_pc': {
        this.f74PcInspected = true;
        break;
      }

      case 'inspect_notepad': {
        this.notepadInspected = true;
        if (localCb) this.cb.onInspectNotepad();
        break;
      }

      case 'open_borisizki_door': {
        if (this.borisizkiDoorOpened) return;
        this.borisizkiDoorOpened = true;
        if (this.borisizkiColliderIdx >= 0) {
          this.floor74Colliders[this.borisizkiColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
        }
        if (sharedCb) this.cb.onOpenBorisizkiDoor();
        break;
      }

      case 'inspect_med_cab': {
        this.medCabInspected = true;
        if (localCb) this.cb.onInspectEmptyMedCab();
        break;
      }

      case 'detonate_c4': {
        if (this.c4Blown) return;
        this.c4Blown = true;
        this.keyCodeDoorOpen = 0;
        if (this.keyCodeColliderIdx >= 0) {
          this.floor74Colliders[this.keyCodeColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
        }
        if (sharedCb) (this.cb.onForceSecurityDoor ?? this.cb.onDetonateC4)();
        break;
      }

      case 'inspect_chart_mczirka': {
        this.chartMcZirkaRead = true;
        if (localCb) this.cb.onInspectChartMcZirka();
        this.maybeTriggerWatchersPanic();
        break;
      }

      case 'inspect_chart_farafan': {
        this.chartFarafanRead = true;
        if (localCb) this.cb.onInspectChartFarafan();
        this.maybeTriggerWatchersPanic();
        break;
      }

      case 'watchers_panic_start': {
        if (this.panicPhase !== 'idle' && this.panicPhase !== 'pending') return;
        this.panicPhase = 'surrounded';
        this.panicTimer = 0;
        // Materialize in a tight surrounding circle (currentPart = 0), then physically part when Escort-1 enters!
        this.chamberWatchersGroup.visible = true;
        for (const w of this.chamberWatchers) {
          w.currentPart = 0;
          w.group.position.copy(w.basePos);
          const dx = 0 - w.group.position.x;
          const dz = -58.2 - w.group.position.z;
          w.group.rotation.y = Math.atan2(dx, dz);
        }
        // Stage Escort-1 dramatically silhouetted at the bright white hallway threshold so you see them
        // walk straight down the parting aisle of 18 Watchers to recover you!
        if (this.escorts[0]) {
          this.escorts[0].root.position.set(0.0, VIOLET_F74_Y, -46.2);
          this.escorts[0].targetPos.set(0.0, VIOLET_F74_Y, -46.2);
        }
        if (sharedCb) this.cb.onWatchersPanicStart();
        break;
      }

      case 'watchers_rescue_start': {
        if (this.panicPhase !== 'surrounded') return;
        this.panicPhase = 'rescuing';
        if (this.escorts[0]) {
          this.escorts[0].targetPos.set(0.0, VIOLET_F74_Y, -49.0);
        }
        if (sharedCb) this.cb.onWatchersEscortRescue();
        break;
      }

      case 'watchers_parted': {
        if (this.panicPhase !== 'surrounded' && this.panicPhase !== 'rescuing') return;
        this.panicPhase = 'parted';
        // Escort leads player back toward the breached hallway door while figures close ranks behind!
        if (this.escorts[0]) {
          this.escorts[0].targetPos.set(0.0, VIOLET_F74_Y, -46.2);
        }
        break;
      }

      case 'watchers_rescued': {
        if (this.watchersPanicDone) return;
        this.panicPhase = 'done';
        this.watchersPanicDone = true;
        if (sharedCb) this.cb.onWatchersPanicEnd();
        break;
      }

      case 'take_lords_tears_binder': {
        if (this.binderTaken) return;
        this.binderTaken = true;
        if (this.binderMesh) this.binderMesh.visible = false;
        if (localCb) this.cb.onTakeLordsTearsBinder();
        break;
      }

      case 'elevator_go_ground': {
        if (this.currentFloor === 1) return;
        if (!localCb) break;
        this.currentFloor = 1;
        this.repositionEscortsIntoCab(1);
        break;
      }

      case 'expressway_bellow': {
        if (this.climaxActive) return;
        this.startClimaxAssault();
        if (sharedCb) this.cb.onExpresswayBellow();
        break;
      }

      case 'f114_lure_phone':
      case 'f114_lure_coffee':
      case 'f114_lure_box':
        this.topFloor.useLure(action.slice(10) as LureId);
        break;

      case 'city_store_open':
        this.toys.openStore();
        break;

      case 'f74_ticket':
        if (this.ward.ticket) return;
        this.ward.ticket = true;
        if (localCb) this.cb.onTakeTicket();
        break;

      case 'f74_handin':
        if (this.ward.canHandIn) this.ward.handed = true;
        break;

      case 'pistol_shot': {
        break;
      }

      default:
        break;
    }
  }

  private maybeTriggerWatchersPanic(): void {
    if (this.chartMcZirkaRead && this.chartFarafanRead && this.panicPhase === 'idle' && !this.watchersPanicDone) {
      // Wait cleanly until player closes the 2nd chart modal and returns to live view before Watchers materialize!
      this.panicPhase = 'pending';
      this.panicTimer = 0;
    }
  }

  public get toys(): VioletToys {
    return this.blankCity.outerCity.toys;
  }

  public getElevatorCabInfo(floor: 1 | 114 | 74): ElevatorCabInfo {
    if (floor === 114) {
      return {
        floor: 114,
        floorY: VIOLET_F114_Y,
        centerX: 3.5,
        centerZ: -35.30,
        minX: 1.55,
        maxX: 5.45,
        minZ: -37.05,
        maxZ: -33.48,
        doorZ: -33.32,
        outsideZ: -31.9,
        faceYaw: 0, // doors face +Z (south into lounge)
      };
    }
    if (floor === 74) {
      return {
        floor: 74,
        floorY: VIOLET_F74_Y,
        centerX: 3.5,
        centerZ: -18.04,
        minX: 1.55,
        maxX: 5.45,
        minZ: -19.86,
        maxZ: -16.28,
        doorZ: -20.02,
        outsideZ: -21.45,
        faceYaw: Math.PI, // doors face -Z (north into waiting room)
      };
    }
    return {
      floor: 1,
      floorY: VIOLET_LOBBY_Y,
      centerX: 3.5,
      centerZ: -42.98,
      minX: 1.55,
      maxX: 5.45,
      minZ: -44.72,
      maxZ: -41.12,
      doorZ: -40.98,
      outsideZ: -39.6,
      faceYaw: 0, // doors face +Z (south into lobby)
    };
  }

  public isInsideElevatorCab(pos: THREE.Vector3, floor: 1 | 114 | 74, margin = 0.08): boolean {
    const cab = this.getElevatorCabInfo(floor);
    if (Math.abs(pos.y - cab.floorY) > 3.5) return false;
    return (
      pos.x >= cab.minX - margin &&
      pos.x <= cab.maxX + margin &&
      pos.z >= cab.minZ - margin &&
      pos.z <= cab.maxZ + margin
    );
  }

  public setElevatorDoorsTarget(floor: 1 | 114 | 74, open01: number): void {
    this.elevatorDoorTarget[floor] = THREE.MathUtils.clamp(open01, 0, 1);
  }

  public setElevatorBoarding(floor: 1 | 114 | 74 | null): void {
    this.elevatorBoardingFloor = floor;
  }

  public getEscortsInsideElevatorCount(floor: 1 | 114 | 74): { inside: number; total: number } {
    let inside = 0;
    let total = 0;
    for (const e of this.escorts) {
      if (!e.root.visible) continue;
      total++;
      if (this.isInsideElevatorCab(e.root.position, floor, 0.16)) {
        inside++;
      }
    }
    return { inside, total };
  }

  private getEscortCabSlot(floor: 1 | 114 | 74, escortIdx: number): THREE.Vector3 {
    const cab = this.getElevatorCabInfo(floor);
    // Stand guards cleanly along the wide left & right walls so up to 5 multiplayer players fit comfortably in the center
    // with a totally unobstructed sightline out the doors (especially for the Floor 13 stop!)
    const backDir = floor === 74 ? 1 : -1;
    const localOffsets: Array<[number, number]> = [
      [-1.42, backDir * 1.15],
      [1.42, backDir * 1.15],
      [-1.48, backDir * 0.20],
      [1.48, backDir * 0.20],
    ];
    const [ox, oz] = localOffsets[escortIdx % localOffsets.length];
    return new THREE.Vector3(cab.centerX + ox, cab.floorY, cab.centerZ + oz);
  }

  public snapActiveEscortsIntoCab(floor: 1 | 114 | 74): void {
    const cab = this.getElevatorCabInfo(floor);
    this.escorts.forEach((e, i) => {
      if (!e.root.visible) return;
      if (!this.isInsideElevatorCab(e.root.position, floor, 0.12)) {
        const slot = this.getEscortCabSlot(floor, i);
        e.root.position.copy(slot);
        e.targetPos.copy(slot);
        e.root.rotation.y = cab.faceYaw;
      }
    });
  }

  public repositionEscortsIntoCab(floor: 1 | 114 | 74): void {
    if (!this.escortDeployed) return;
    const cab = this.getElevatorCabInfo(floor);
    this.escorts.forEach((e, i) => {
      const slot = this.getEscortCabSlot(floor, i);
      e.root.position.copy(slot);
      e.targetPos.copy(slot);
      e.root.rotation.y = cab.faceYaw;
    });
  }

  private updateElevatorDoors(dt: number): void {
    const floors: Array<1 | 114 | 74> = [1, 114, 74];
    for (const fl of floors) {
      const prev = this.elevatorDoorOpen[fl];
      const target = this.elevatorDoorTarget[fl];
      const next = THREE.MathUtils.lerp(prev, target, Math.min(1, dt * 4.4));
      this.elevatorDoorOpen[fl] = Math.abs(next - target) < 0.004 ? target : next;

      const pair = this.elevatorDoors[fl];
      const slide = this.elevatorDoorOpen[fl] * 1.12;
      if (pair.left) pair.left.position.x = pair.leftBaseX - slide;
      if (pair.right) pair.right.position.x = pair.rightBaseX + slide;

      const isOpen = this.elevatorDoorOpen[fl] >= 0.55;
      if (fl === 1 && this.lobbyElevDoorColliderIdx >= 0) {
        this.lobbyColliders[this.lobbyElevDoorColliderIdx] = isOpen
          ? makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1)
          : makeBoxFromCenter(3.5, 2.5, -40.98, 2.45, 5, 0.26);
      } else if (fl === 114 && this.f114ElevDoorColliderIdx >= 0) {
        this.floor114Colliders[this.f114ElevDoorColliderIdx] = isOpen
          ? makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1)
          : makeBoxFromCenter(3.5, VIOLET_F114_Y + 2.0, -33.32, 2.45, 5, 0.26);
      } else if (fl === 74 && this.f74ElevDoorColliderIdx >= 0) {
        this.floor74Colliders[this.f74ElevDoorColliderIdx] = isOpen
          ? makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1)
          : makeBoxFromCenter(3.5, VIOLET_F74_Y + 2.0, -20.02, 2.45, 4, 0.26);
      }
    }
  }

  public repositionEscortsForFloor(floor: 1 | 114 | 74): void {
    if (!this.escortDeployed) return;
    if (floor === 114) {
      const spots = [
        new THREE.Vector3(-2.4, VIOLET_F114_Y, -31.2),
        new THREE.Vector3(5.4, VIOLET_F114_Y, -31.0),
        new THREE.Vector3(-1.5, VIOLET_F114_Y, -41.5), // calling player to North city-edge windows!
        new THREE.Vector3(5.0, VIOLET_F114_Y, -25.2),
      ];
      this.escorts.forEach((e, i) => {
        e.root.position.copy(spots[i]);
        e.targetPos.copy(spots[i]);
      });
    } else if (floor === 74) {
      const spots = [
        new THREE.Vector3(-2.6, VIOLET_F74_Y, -23.5),
        new THREE.Vector3(0.6, VIOLET_F74_Y, -27.2),
        new THREE.Vector3(-1.4, VIOLET_F74_Y, -27.8),
        new THREE.Vector3(4.8, VIOLET_F74_Y, -23.0),
      ];
      this.escorts.forEach((e, i) => {
        e.root.position.copy(spots[i]);
        e.targetPos.copy(spots[i]);
      });
    } else {
      // Back on ground floor lobby heading out to the street!
      const spots = [
        new THREE.Vector3(-2.4, VIOLET_LOBBY_Y, -25.5),
        new THREE.Vector3(2.4, VIOLET_LOBBY_Y, -25.5),
        new THREE.Vector3(-1.8, VIOLET_LOBBY_Y, -36.5),
        new THREE.Vector3(1.8, VIOLET_LOBBY_Y, -37.2),
      ];
      this.escorts.forEach((e, i) => {
        e.root.position.copy(spots[i]);
        e.targetPos.copy(spots[i]);
      });
    }
  }

  private repositionRiftVisuals(pos: THREE.Vector3): void {
    if (this.entryRiftMesh) this.entryRiftMesh.position.copy(pos);
    if (this.entryRiftGlow) this.entryRiftGlow.position.set(pos.x, pos.y + 0.2, pos.z - 0.8);
    if (this.entryRiftBeacon) this.entryRiftBeacon.position.set(pos.x, 5.75, pos.z);
    if (this.returnRiftInteractable) {
      this.returnRiftInteractable.position.set(pos.x, pos.y, pos.z - 0.35);
    }
  }

  private startClimaxAssault(): void {
    this.climaxActive = true;
    this.epilogueActive = false;
    this.climaxKilledPlayer = false;
    this.climaxAutoExtracted = false;
    this.climaxElapsed = 0;
    this.climaxStage = 0;

    // The retrieval team opened a nearer glass on the arrival block. Nothing marks it but its own light.
    this.repositionRiftVisuals(this.extractionRiftPos);
    if (this.entryRiftBeacon) this.entryRiftBeacon.visible = false;
    if (this.entryRiftGlow) this.entryRiftGlow.intensity = 4.2;

    const at: Array<[number, number]> = [
      [-1.0, -11.5],
      [1.4, -13.2],
      [-2.3, -15.0],
      [1.0, -20.6],
    ];
    this.escorts.forEach((e, i) => {
      e.active = true;
      e.root.rotation.set(0, 0, 0);
      e.root.position.set(at[i][0], 0, at[i][1]);
      e.muzzleLight.position.set(0.24, 1.0, 0.4);
    });
    this.refreshEscortVisibility();
    this.finale.start();
  }

  public getClimaxSyncState(): VioletClimaxSyncState {
    return { active: this.climaxActive, elapsed: this.climaxElapsed, finale: this.finale.getSync() };
  }

  /** The host owns the clock of the walk; everyone else follows it. */
  public applyClimaxSyncState(s: VioletClimaxSyncState): void {
    if (s.active && !this.climaxActive) this.applyAction('expressway_bellow', undefined, { remote: true, silent: s.elapsed >= 8 });
    if (!s.active) return;
    this.climaxElapsed = s.elapsed;
    this.climaxStage = s.finale.taken;
    this.finale.applySync(s.finale);
  }

  /** A gunshot, or a footstep in the silence. It turns toward it. */
  public finaleNoise(pos: THREE.Vector3): void {
    if (this.climaxActive) this.finale.hear(pos, !this.isNetworkClient);
    else if (Math.abs(pos.y - VIOLET_F114_Y) < 4) this.topFloor.hear(pos);
  }

  public resetForExpresswaySprintRetry(): void {
    this.currentFloor = 1;
    this.startClimaxAssault();
  }

  /** Recovered camera: an empty avenue, the glass, and the one who was never sent. */
  public setEpiloguePose(elapsed: number, dt: number): void {
    this.epilogueActive = true;
    for (const e of this.escorts) {
      e.root.visible = false;
      e.muzzleLight.intensity = 0;
    }
    if (this.southUnclean) this.southUnclean.root.visible = false;
    if (this.entryRiftBeacon) this.entryRiftBeacon.visible = false;
    if (this.entryRiftGlow) this.entryRiftGlow.intensity = elapsed > 11.0 ? Math.max(0, 5 - (elapsed - 11.0) * 9) : 5;
    this.finale.epilogue(elapsed, dt);
  }

  public getCurrentObjectiveHint(): string {
    if (this.climaxActive) return this.finale.listening ? 'DO NOT MOVE' : this.finale.phase === 'after' ? 'THE GLASS' : 'WALK';
    if (this.currentFloor === 1) {
      if (this.insideCleanCar) {
        if (!this.dashboardInspected) return 'READ THE DASH';
        if (!this.escortDeployed) return 'WAIT FOR THE ESCORTS';
        if (!this.wirelessActive) return 'WAIT FOR THE TETHER CUT';
        return 'GET OUT';
      }
      if (!this.wirelessActive) {
        if (this.blankCity.district === 'residential') return 'NORTH ON VESPER';
        if (this.blankCity.district === 'midtown') return 'NORTH ON VESPER';
        if (!this.blankCity.hasReachedXeaPlaza) return 'TOWARD THE TOWER';
        return this.dirtyCarWiped ? 'ONE OF THEM IS CLEAN' : 'CHECK THE CARS';
      }
      if (this.binderTaken) return this.squadUpstairs ? 'WAIT FOR THE OTHERS' : 'THE GLASS';
      return this.lobbyPcLockedOut || this.f114SouthViewed ? '114' : 'INTO THE TOWER';
    }
    if (this.currentFloor === 114) {
      if (!this.f114SouthViewed) return 'THE WINDOWS';
      return this.topFloor.hint ?? 'SOMEONE PRESSED 74';
    }
    if (!this.borisizkiDoorOpened) return 'THE DOCTOR\'S DOOR';
    if (!this.c4Blown) return 'THE LOCKED DOOR';
    if (!this.chartMcZirkaRead || !this.chartFarafanRead) return 'THE CHARTS';
    if (this.waitingForSquadOn74) return 'WAIT FOR THE OTHERS';
    if (!this.watchersPanicDone) return 'DO NOT MOVE';
    return this.binderTaken ? this.ward.hint ?? 'DOWN. ALL OF YOU.' : 'THE BINDER';
  }

  public getSnapshot(tapeTimeSec: number): VioletWorldSnapshot {
    return {
      dirtyCarWiped: this.dirtyCarWiped,
      dirtyCarsChecked: this.dirtyCarsChecked.size,
      enteredCleanCar: this.enteredCleanCar,
      dashboardInspected: this.dashboardInspected,
      escortDeployed: this.escortDeployed,
      wirelessActive: this.wirelessActive,
      lobbyPcLockedOut: this.lobbyPcLockedOut,
      currentFloor: this.currentFloor,
      f114TvInspected: this.f114TvInspected,
      f114SouthViewed: this.f114SouthViewed,
      f114NorthViewed: this.f114NorthViewed,
      f114Btn74Lit: this.f114Btn74Lit,
      signInInspected: this.signInInspected,
      f74PcInspected: this.f74PcInspected,
      notepadInspected: this.notepadInspected,
      borisizkiDoorOpened: this.borisizkiDoorOpened,
      medCabInspected: this.medCabInspected,
      c4Blown: this.c4Blown,
      chartMcZirkaRead: this.chartMcZirkaRead,
      chartFarafanRead: this.chartFarafanRead,
      watchersPanicPhase: this.panicPhase,
      watchersPanicTimer: this.panicTimer,
      watchersPanicDone: this.watchersPanicDone,
      binderTaken: this.binderTaken,
      climaxActive: this.climaxActive,
      climaxStage: this.climaxStage,
      climaxElapsed: this.climaxElapsed,
      uncleanShotsHit: this.uncleanShotsHit,
      topFloor: this.topFloor.getSync(),
      ward: this.ward.getSync(),
      storeOpen: this.toys.storeOpen,
      tapeTimeSec,
    };
  }

  public applySnapshot(snap: VioletWorldSnapshot): void {
    const silent = { remote: true, silent: true } as const;
    if (snap.dirtyCarWiped && !this.dirtyCarWiped) this.applyAction('wipe_dirty_car', undefined, silent);
    const checkedFlags: Array<[number, boolean]> = [
      [1, snap.dirtyCarWiped],
      [2, snap.dirtyCarsChecked >= 2],
      [3, snap.dirtyCarsChecked >= 3],
    ];
    for (const [n, on] of checkedFlags) {
      if (on) this.dirtyCarsChecked.add(n);
    }
    if (snap.enteredCleanCar && !this.enteredCleanCar) {
      this.enteredCleanCar = true;
      this.cleanCarDoorTarget = -0.26;
      this.carWatcher.visible = true;
    }
    this.dashboardInspected = snap.dashboardInspected;
    if (snap.escortDeployed && !this.escortDeployed) this.applyAction('escort_arrived', undefined, silent);
    if (snap.wirelessActive && !this.wirelessActive) this.applyAction('escort_cut_tether', undefined, silent);
    if (snap.lobbyPcLockedOut && !this.lobbyPcLockedOut) this.applyAction('lobby_pc_lockout', undefined, silent);
    // currentFloor is intentionally NOT copied from the host snapshot: each peer's local floor is
    // derived from their own player Y so splitting up across floors in co-op never teleports anyone.
    this.f114TvInspected = snap.f114TvInspected;
    this.f114SouthViewed = snap.f114SouthViewed;
    this.f114NorthViewed = snap.f114NorthViewed;
    this.f114Btn74Lit = snap.f114Btn74Lit;
    if (this.f114Btn74Glow) this.f114Btn74Glow.visible = snap.f114Btn74Lit;
    if (snap.topFloor) {
      this.topFloor.applySync(snap.topFloor);
      this.onTopFloorPhase();
    }
    if (snap.ward) this.ward.applySync(snap.ward);
    if (snap.storeOpen) this.toys.openStore();
    this.signInInspected = snap.signInInspected;
    this.f74PcInspected = snap.f74PcInspected;
    this.notepadInspected = snap.notepadInspected;
    this.medCabInspected = snap.medCabInspected;
    if (snap.borisizkiDoorOpened && !this.borisizkiDoorOpened) this.applyAction('open_borisizki_door', undefined, silent);
    if (snap.c4Blown && !this.c4Blown) this.applyAction('detonate_c4', undefined, silent);
    this.chartMcZirkaRead = snap.chartMcZirkaRead;
    this.chartFarafanRead = snap.chartFarafanRead;
    if (snap.binderTaken && !this.binderTaken) this.applyAction('take_lords_tears_binder', undefined, silent);

    // Sync watcher panic phase + timer (join mid-event or recover any missed action).
    const hostPhase = snap.watchersPanicPhase;
    if (hostPhase === 'pending' && this.panicPhase === 'idle' && !snap.watchersPanicDone) {
      this.panicPhase = 'pending';
    }
    if (hostPhase !== 'idle' && hostPhase !== 'pending') {
      if (hostPhase === 'done') {
        this.watchersPanicDone = true;
        if (this.panicPhase !== 'done') {
          this.chamberWatchersGroup.visible = true;
          for (const w of this.chamberWatchers) {
            w.currentPart = 1;
            w.group.position.copy(w.basePos).addScaledVector(w.partOffset, 1);
          }
          this.panicPhase = 'done';
        }
      } else {
        if (this.panicPhase === 'idle' || this.panicPhase === 'pending') {
          this.applyAction('watchers_panic_start', undefined, silent);
        }
        if ((hostPhase === 'rescuing' || hostPhase === 'parted') && this.panicPhase === 'surrounded') {
          this.applyAction('watchers_rescue_start', undefined, silent);
        }
        if (hostPhase === 'parted' && this.panicPhase === 'rescuing') {
          this.applyAction('watchers_parted', undefined, silent);
        }
      }
      this.panicTimer = snap.watchersPanicTimer;
    }
    if (snap.watchersPanicDone) {
      this.watchersPanicDone = true;
      this.panicPhase = 'done';
    }

    // The snapshot can beat the event here. Someone who just missed it still has to be told the rule.
    if (snap.climaxActive && !this.climaxActive) {
      this.applyAction('expressway_bellow', undefined, snap.climaxElapsed < 8 ? { ...silent, silent: false } : silent);
    }
    if (snap.climaxActive) {
      if (snap.climaxStage > this.climaxStage) this.climaxStage = snap.climaxStage;
      this.climaxElapsed = Math.max(this.climaxElapsed, snap.climaxElapsed);
    }
    this.uncleanShotsHit = Math.max(this.uncleanShotsHit, snap.uncleanShotsHit);
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    zone: VioletZone,
    isPlaying = true,
    allPlayers?: VioletPlayerRef[],
    isSpectating = false
  ): void {
    // Zone-based GLB visibility: prevents exterior X.E.A. tower shell from intersecting interior Floor 74
    // AND hides Lobby PointLights when out on the street (z > -16) so they never steal lightBudget slots!
    this.streetRoot.visible = zone !== 'floor74';
    this.lobbyRoot.visible = zone === 'lobby' || (zone === 'street' && playerPos.z <= -16.0);
    this.floor114Root.visible = zone === 'floor114';
    this.floor74Root.visible = zone === 'floor74';

    if (this.f114Btn74DelayTimer > 0) {
      this.f114Btn74DelayTimer -= dt;
      if (this.f114Btn74DelayTimer <= 0) {
        this.f114Btn74DelayTimer = -1;
        this.cb.onF114Button74Lit();
      }
    }

    this.updateElevatorDoors(dt);

    if (this.watcherMat) {
      this.watcherMat.uniforms.uTime.value = elapsed;
    }
    if (this.uncleanMistMat) {
      this.uncleanMistMat.uniforms.uTime.value = elapsed;
    }
    if (this.southUncleanMistMat) {
      this.southUncleanMistMat.uniforms.uTime.value = elapsed;
      this.southUncleanMistMat.uniforms.uMistScale.value = 0.0052;
    }
    if (this.northUnclean) {
      this.northUnclean.fogShroudMat.uniforms.uTime.value = elapsed;
      this.northUnclean.fogShroudMat.uniforms.uIntensity.value = 0.65;
    }
    if (this.southUnclean) {
      this.southUnclean.fogShroudMat.uniforms.uTime.value = elapsed;
    }

    // Flicker elevator emergency lighting during Floor 13 stop!
    for (const fl of [1, 74] as const) {
      const cabL = this.elevCabLights[fl];
      if (cabL && this.elevCabModes[fl] === 'emergency') {
        const emFlick = Math.sin(elapsed * 26.0) * Math.sin(elapsed * 9.7) > 0.68 ? 0.28 : 1.0;
        cabL.intensity = 2.0 * emFlick;
      }
    }
    // Keep camera-anchored sky dome centered on camera
    this.skyDome.position.copy(playerPos);
    const skyMat = this.skyDome.material as THREE.ShaderMaterial;
    skyMat.uniforms.uTime.value = elapsed;
    skyMat.uniforms.uThreat.value = THREE.MathUtils.lerp(
      skyMat.uniforms.uThreat.value,
      this.climaxActive ? 0.0 : this.panicPhase !== 'idle' && this.panicPhase !== 'done' ? 0.65 : 0.18,
      dt * 1.4
    );

    // Smooth per-zone atmosphere, fog & lighting transitions (Oppressive twilight smog — never pastel daylight!)
    const inChamber = zone === 'floor74' && playerPos.z < -44.0;
    if (zone === 'floor74' && !this.thirteenthFloorActive) {
      if (this.f74WaitLight) this.f74WaitLight.visible = !inChamber;
      if (this.f74HallLight) this.f74HallLight.visible = !inChamber;
      if (this.f74ChamberMainLight) this.f74ChamberMainLight.visible = inChamber;
      if (this.f74ChamberAmberLight) this.f74ChamberAmberLight.visible = inChamber;
    }
    const targetFog =
      zone === 'street'
        ? this.climaxActive
          ? this.finaleFogColor
          : this.streetFogColor
        : zone === 'lobby'
          ? this.lobbyFogColor
          : zone === 'floor114'
            ? this.floor114FogColor
            : inChamber
              ? this.chamberFogColor
              : this.clinicFogColor;
    const targetDensity =
      zone === 'street'
        ? 0.0145 + this.finaleDark * 0.012
        : zone === 'lobby'
          ? 0.019
          : zone === 'floor114'
            ? 0.0085
            : inChamber
              ? 0.022
              : 0.015;

    this.fog.color.lerp(targetFog, Math.min(1, dt * 3.5));
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, targetDensity, Math.min(1, dt * 3.5));
    (this.scene.background as THREE.Color).copy(this.fog.color);
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uDim.value = 1 - this.finaleDark * 0.72;

    const targetHemi =
      zone === 'street'
        ? 1.15 - this.finaleDark * 0.78
        : zone === 'floor114'
          ? 0.68
          : zone === 'lobby'
            ? 0.48
            : inChamber
              ? this.panicDark ? 0.05 : 0.34
              : this.ward.called && !this.ward.liftHere ? 0.07 : 0.52;
    const targetSun = zone === 'street' ? 1.35 - this.finaleDark * 1.12 : zone === 'floor114' ? 0.85 : 0.0;
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, targetHemi, dt * 3.5);
    this.sun.intensity = THREE.MathUtils.lerp(this.sun.intensity, targetSun, dt * 3.5);
    if (zone === 'floor74') {
      if (this.f74WaitLight) this.f74WaitLight.intensity = 2.8 * this.ward.waitLight;
      if (this.f74HallLight) this.f74HallLight.intensity = 3.2 * this.ward.hallLight;
      const pulse = this.panicDark ? this.panicPulse() : 1;
      if (this.f74ChamberMainLight) this.f74ChamberMainLight.intensity = this.panicDark ? 0 : 2.8;
      if (this.f74ChamberAmberLight) this.f74ChamberAmberLight.intensity = 3.2 * pulse * (this.panicDark ? 1.5 : 1);
      if (this.watcherMat) this.watcherMat.uniforms.uExposure.value = 0.42 * Math.max(0.03, pulse);
    }

    // Abandoned top-floor fluorescent decay: warm dusty fill flickers weakly instead of clean office light.
    if (this.f114FillLight) {
      const dustFlicker = Math.sin(elapsed * 17.0) * Math.sin(elapsed * 5.3) > 0.88 ? 0.35 : 1.0;
      const slowSag = 0.86 + Math.sin(elapsed * 0.9) * 0.08;
      this.f114FillLight.intensity = zone === 'floor114' ? 2.3 * dustFlicker * slowSag : 2.3;
    }

    // Update entry mirror rift & wireless receiver LED blink
    if (this.entryRiftMesh) {
      (this.entryRiftMesh.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsed;
    }
    if (this.receiverLedLight) {
      this.receiverLedLight.intensity = this.wirelessReceiverGroup.visible
        ? 1.4 + (Math.sin(elapsed * 5.2) > 0.25 ? 1.6 : 0.1)
        : 0;
    }

    // Subtle dying lobby fluorescent flicker (Blue bunker parity!)
    if (this.lobbyFlickerLight && this.lobbyConeMat) {
      const flick = Math.sin(elapsed * 23.0) * Math.sin(elapsed * 7.3) > 0.86 ? 0.55 : 1.0;
      this.lobbyFlickerLight.intensity = 5.2 * flick;
      this.lobbyConeMat.uniforms.uOpacity.value = 0.085 * flick;
    }

    // Drifting atmospheric dust motes (skip CPU upload completely when hidden!)
    if (this.dustPoints && this.dustBasePositions && this.dustMat) {
      const hideDust =
        zone === 'street' || (zone === 'floor74' && playerPos.z > -44.0 && playerPos.z < -30.0);
      const targetDust = zone === 'floor114' ? 0.42 : 0.22;
      this.dustMat.opacity = THREE.MathUtils.lerp(this.dustMat.opacity, hideDust ? 0.0 : targetDust, dt * 4.0);
      this.dustPoints.visible = this.dustMat.opacity > 0.01;
      if (this.dustPoints.visible) {
        const posAttr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < posAttr.count; i++) {
          const bx = this.dustBasePositions[i * 3];
          const by = this.dustBasePositions[i * 3 + 1];
          const bz = this.dustBasePositions[i * 3 + 2];
          posAttr.setXYZ(
            i,
            bx + Math.sin(elapsed * 0.45 + i * 0.7) * 0.22,
            by + Math.cos(elapsed * 0.35 + i * 1.1) * 0.16,
            bz + Math.sin(elapsed * 0.38 + i * 1.4) * 0.22
          );
        }
        posAttr.needsUpdate = true;
      }
    }

    // Smooth door animations (Immaculate 4th car door & PROPERLY HINGED Dr. Borisizki crucifix door!)
    if (this.cleanCarDoor) {
      this.cleanCarDoorAngle = THREE.MathUtils.lerp(this.cleanCarDoorAngle, this.cleanCarDoorTarget, dt * 4.2);
      this.cleanCarDoor.rotation.y = this.cleanCarDoorAngle;
    }
    if (this.borisizkiDoor && this.borisizkiDoorOpened) {
      // Smooth cubic ease-out swing strictly around the left hinge pivot (zero position lerping / wall clipping!)
      this.borisizkiDoorOpen = Math.min(1, this.borisizkiDoorOpen + dt * 1.65);
      const ease = 1 - Math.pow(1 - this.borisizkiDoorOpen, 3);
      this.borisizkiDoor.rotation.y = ease * 1.62;
    }
    if (this.keyCodeDoor && this.c4Blown) {
      // Warped security door wrenched open on its left hinge into the chamber.
      this.keyCodeDoorOpen = Math.min(1, this.keyCodeDoorOpen + dt * 1.35);
      const ease = 1 - Math.pow(1 - this.keyCodeDoorOpen, 3);
      const ang = ease * 1.52;
      this.keyCodeDoor.position.set(-0.91 + 0.91 * Math.cos(ang), 1.21, -44.0 - 0.91 * Math.sin(ang));
      this.keyCodeDoor.rotation.y = ang;
    }

    // Amber dash transponder beacon blinking inside the clean car once someone gets in.
    if (this.dashBeaconLight && this.dashBeaconMesh) {
      const beaconOn = this.enteredCleanCar && !this.wirelessActive;
      this.dashBeaconMesh.visible = beaconOn;
      const blink = Math.sin(elapsed * 8.5) > 0.15 ? 1.0 : 0.22;
      this.dashBeaconLight.intensity = beaconOn ? 2.2 * blink : 0;
      (this.dashBeaconMesh.material as THREE.MeshBasicMaterial).color.setHex(blink > 0.5 ? 0xffc15a : 0x8a4a12);
    }

    // Peering Watcher outside the 4th car window (unnoticed until camera pans right at eye level!)
    if (this.insideCleanCar && this.carWatcher.visible) {
      const camEye = new THREE.Vector3();
      const camDir = new THREE.Vector3();
      camera.getWorldPosition(camEye);
      camera.getWorldDirection(camDir);
      const watcherFace = this.carWatcher.position.clone().add(new THREE.Vector3(0, 1.52, 0));
      const toWatcher = watcherFace.sub(camEye).normalize();
      if (!this.carWatcherSeen && camDir.dot(toWatcher) > 0.74) {
        this.carWatcherSeen = true;
        this.carWatcherVanishTimer = 1.65;
      }
      if (this.carWatcherVanishTimer > 0) {
        this.carWatcherVanishTimer -= dt;
        if (this.carWatcherVanishTimer <= 0) {
          this.carWatcher.visible = false;
        }
      }
    }

    // Authority-owned timers: get-in -> dashboard beacon -> retrieval team arrives -> Escort-1 cuts tether!
    if (isPlaying && !this.isNetworkClient && this.escortApproachTimer > 0 && !this.escortDeployed) {
      this.escortApproachTimer -= dt;
      if (this.escortApproachTimer <= 0) {
        this.emitOrRun('escort_arrived', () => this.applyAction('escort_arrived'));
      }
    }
    if (isPlaying && !this.isNetworkClient && this.escortDeployed && !this.wirelessActive && this.escortCutTimer > 0) {
      this.escortCutTimer -= dt;
      if (this.escortCutTimer <= 0) {
        this.emitOrRun('escort_cut_tether', () => this.applyAction('escort_cut_tether'));
      }
    }

    // Fire Watchers Panic once the chart is closed AND every player currently on Floor 74 has reached the chamber
    // (scoped to Floor 74 so a teammate still on Floor 1/114 never hangs co-op progress!).
    const inP74Chamber = (pos: THREE.Vector3): boolean =>
      Math.abs(pos.y - VIOLET_F74_Y) < 2.4 && Math.abs(pos.x) < 11.2 && pos.z < -44.0 && pos.z > -63.0;
    const watcherGroup = allPlayers && allPlayers.length > 0 ? allPlayers : null;
    const playersOn74 = watcherGroup
      ? watcherGroup.filter((p) => Math.abs(p.pos.y - VIOLET_F74_Y) < 3.0)
      : [];
    const allInChamber =
      playersOn74.length > 0
        ? playersOn74.every((p) => inP74Chamber(p.pos))
        : inP74Chamber(playerPos);
    this.squadUpstairs = (allPlayers ?? []).some((q) => q.pos.y > 10);
    this.waitingForSquadOn74 = this.panicPhase === 'pending' && playersOn74.length > 1 && !allInChamber;
    if (this.panicPhase === 'pending' && isPlaying && allInChamber) {
      if (!this.isNetworkClient) {
        this.panicTimer += dt;
        if (this.panicTimer >= 0.9) {
          this.emitOrRun('watchers_panic_start', () => this.applyAction('watchers_panic_start'));
        }
      }
    } else if (this.panicPhase === 'pending' && !allInChamber) {
      if (!this.isNetworkClient) this.panicTimer = 0;
    }

    // Floor 74 Panic & Parting Watchers Choreography (Blue D-047 Always-Tracking + Canon Parting Ranks!)
    if (this.panicPhase !== 'idle' && this.panicPhase !== 'pending') {
      if (isPlaying && this.panicPhase !== 'done' && !this.isNetworkClient) this.panicTimer += dt;
      if (this.panicPhase !== 'done') this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, 0.88, dt * 2.5);

      if (!this.isNetworkClient) {
        if (this.panicPhase === 'surrounded' && this.panicTimer >= 6.4) {
          this.emitOrRun('watchers_rescue_start', () => this.applyAction('watchers_rescue_start'));
        } else if (this.panicPhase === 'rescuing' && this.panicTimer >= 9.6) {
          this.emitOrRun('watchers_parted', () => this.applyAction('watchers_parted'));
        } else if (this.panicPhase === 'parted' && this.panicTimer >= 12.8) {
          this.emitOrRun('watchers_rescued', () => this.applyAction('watchers_rescued'));
        }
      }
    }

    if (this.chamberWatchersGroup.visible && this.panicPhase !== 'idle' && this.panicPhase !== 'pending') {
      // Surrounded -> physically part ranks when Escort-1 enters ('rescuing'/'parted'/'done')!
      const watchersPts = watcherGroup ? watcherGroup.map((p) => p.pos) : [playerPos];
      for (let wi = 0; wi < this.chamberWatchers.length; wi++) {
        const w = this.chamberWatchers[wi];
        const wx = w.basePos.x + w.partOffset.x * w.currentPart;
        const wz = w.basePos.z + w.partOffset.z * w.currentPart;
        let nearest = 99;
        for (const pp of watchersPts) {
          const d = Math.hypot(pp.x - wx, pp.z - wz);
          if (d < nearest) nearest = d;
        }
        const partGoal = this.panicPhase === 'surrounded' ? 0 : nearest < 2.2 ? 0.25 : 1;
        w.currentPart = THREE.MathUtils.lerp(w.currentPart, partGoal, dt * (this.panicPhase === 'surrounded' ? 3.2 : 1.9));
        w.group.position.copy(w.basePos).addScaledVector(w.partOffset, w.currentPart);
        if (this.panicDark) {
          // Not there, then there, then nearer
          const n = PANIC_FLASHES.filter((f) => this.panicTimer >= f - 0.3).length;
          const k = PANIC_RINGS[Math.max(0, n - 1)];
          w.group.position.x = THREE.MathUtils.clamp(w.basePos.x * k, -10.6, 10.6);
          w.group.position.z = THREE.MathUtils.clamp(-58.2 + (w.basePos.z + 58.2) * k, -62, -45);
          w.group.visible = n > 1 || (n === 1 && wi % 3 === 0);
        } else w.group.visible = true;
        const dx = playerPos.x - w.group.position.x;
        const dz = playerPos.z - w.group.position.z;
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - w.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        w.group.rotation.y += diff * Math.min(1, dt * w.turnSpeed);
        w.head.rotation.z = w.baseHeadRoll + computeUncannyTwitch(elapsed, wi + 11);
        if (w.armL) w.armL.rotation.x = Math.sin(elapsed * 0.95 + wi) * 0.045;
        if (w.armR) w.armR.rotation.x = -Math.sin(elapsed * 0.88 + wi * 1.3) * 0.045;
      }
    }

    // Update 4 Rigged 1974 Escort Agents (forward-facing, wall-colliding, group/split multi-player following!)
    this.updateEscorts(dt, playerPos, zone, allPlayers);

    // Update Expanded Outer Blank-City Exploration (pure eerie liminal dread — no out-of-place monsters!)
    const cityDread = this.blankCity.update(dt, elapsed, playerPos, camera, {
      active: zone === 'street' && isPlaying,
      climaxActive: this.climaxActive,
      escortDeployed: this.escortDeployed,
    });
    if (cityDread > 0 && !this.climaxActive && this.panicPhase === 'idle') {
      this.ambientDread = Math.max(this.ambientDread, cityDread);
    }

    // (Floor 74 chamber seep removed.)

    if (isPlaying) this.toys.tick(dt);
    this.playerSlowFactor = this.climaxActive ? 1 : this.toys.speed;

    // Floor 74's waiting room. See violetWard.ts.
    if (!this.thirteenthFloorActive) {
      this.ward.update(dt, elapsed, {
        here: zone === 'floor74',
        me: isSpectating ? null : playerPos,
        look: camera.getWorldDirection(this.wardLook),
        playing: isPlaying && (zone === 'floor74' || this.ward.call >= 0),
        leads: !this.isNetworkClient,
        stage: this.watchersPanicDone ? 3 : this.c4Blown ? 2 : this.borisizkiDoorOpened ? 1 : 0,
        binder: this.binderTaken,
      });
      if (zone === 'floor74') this.ambientDread = Math.max(this.ambientDread, this.ward.dread);
    }

    // Floor 114. See violetTopFloor.ts.
    const up = (allPlayers?.length ? allPlayers : [{ id: 'local', slot: 1, pos: playerPos }]).filter((p) => Math.abs(p.pos.y - VIOLET_F114_Y) < 4);
    if (isPlaying) {
      this.topFloor.update(dt, elapsed, {
        here: zone === 'floor114',
        players: up,
        me: isSpectating ? null : playerPos,
        leads: !this.isNetworkClient,
        rig: this.northUnclean,
        mat: this.uncleanMistMat,
        cabBusy: this.elevatorBoardingFloor === 114 || up.some((p) => this.isInsideElevatorCab(p.pos, 114, 0.3)),
        northViewed: this.f114NorthViewed,
        chandelier: this.f114Chandelier,
        eye: playerPos,
      });
      this.onTopFloorPhase();
      if (this.topFloor.active && zone === 'floor114') {
        this.ambientDread = Math.max(this.ambientDread, this.topFloor.phase === 'lamps' ? 0.45 : this.topFloor.listening ? 0.92 : 0.7);
      }
    }

    // Trigger Expressway Climax the instant the player exits X.E.A. back onto the street after Floor 74!
    if (
      !isSpectating &&
      zone === 'street' &&
      this.watchersPanicDone &&
      !this.climaxActive &&
      playerPos.z > -20.5 &&
      !this.squadUpstairs
    ) {
      this.emitOrRun('expressway_bellow', () => this.applyAction('expressway_bellow'));
    }

    this.finaleDark = this.climaxActive ? this.finale.darkness : 0;
    if (isPlaying && !this.epilogueActive && this.climaxActive && this.southUnclean && (!this.climaxKilledPlayer || isSpectating)) {
      this.updateClimaxAssault(dt, elapsed, playerPos, zone, isSpectating, allPlayers);
    }

    // Ambient baseline dread
    if (this.panicPhase === 'idle' && !this.climaxActive) {
      const baseDread =
        zone === 'floor74' && inChamber
          ? 0.42
          : zone === 'floor114'
            ? 0.22
            : this.wirelessActive
              ? 0.18
              : 0.10;
      this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, Math.max(baseDread, cityDread), dt * 1.2);
    }
  }

  /** The lift goes away when it starts climbing, and comes back in the middle of things. */
  private onTopFloorPhase(): void {
    const p = this.topFloor.phase;
    if (p === this.topFloorPhaseSeen) return;
    this.topFloorPhaseSeen = p;
    if (!this.topFloor.liftHere) this.setElevatorDoorsTarget(114, 0);
    if (p !== 'lift') return;
    this.setElevatorDoorsTarget(114, 1);
    this.f114Btn74Lit = true;
    if (this.f114Btn74Glow) this.f114Btn74Glow.visible = true;
    this.f114Btn74DelayTimer = 1.6;
  }

  /** The walk home. See violetFinale.ts. */
  private updateClimaxAssault(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    zone: VioletZone,
    isSpectating: boolean,
    allPlayers?: VioletPlayerRef[]
  ): void {
    this.climaxElapsed += dt;
    const onFoot = !isSpectating && zone === 'street';
    const squad = this.escorts
      .filter((_, i) => i >= this.coopTeammateCount)
      .map((e) => ({
        root: e.root,
        lamp: e.muzzleLight,
        setClip: (c: 'Idle' | 'Walk') => this.setEscortClip(e, c),
        tick: (d: number) => e.mixer?.update(d),
      }));
    const players = allPlayers?.length ? allPlayers : onFoot ? [{ id: 'local', slot: 1, pos: playerPos, running: this.finale.feet > 0.8 }] : [];
    this.finale.update(
      dt,
      elapsed,
      this.southUnclean!,
      this.southUncleanMistMat,
      squad,
      players,
      onFoot && !this.climaxKilledPlayer ? playerPos : null,
      !this.isNetworkClient
    );
    this.climaxStage = this.finale.taken;
    this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, this.finale.phase === 'listen' ? 0.95 : 0.6, Math.min(1, dt * 1.6));
    const rift = this.extractionRiftPos;
    if (onFoot && !this.climaxAutoExtracted && Math.hypot(playerPos.x - rift.x, playerPos.z - rift.z) < 2.6) {
      this.climaxAutoExtracted = true;
      this.cb.onReturnThroughRift();
    }
  }

  private setEscortClip(e: EscortAgent, clipName: 'Idle' | 'Walk' | 'Run'): void {
    if (!e.mixer || e.currentClip === clipName) return;
    const next = e.actions[clipName] ?? e.actions['Idle'] ?? Object.values(e.actions)[0];
    if (!next) return;
    const prev = e.actions[e.currentClip];
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, 0.2, false);
    }
    e.currentClip = clipName;
  }

  /**
   * Steer escort agents cleanly through open doorways and around the Floor 114 core
   * so they never try to walk straight through walls.
   */
  private computeEscortSteerGoal(
    pos: THREE.Vector3,
    goal: THREE.Vector3,
    zone: VioletZone,
    boardingCab: ElevatorCabInfo | null
  ): THREE.Vector3 {
    const out = goal.clone();

    // When boarding an elevator, align with the open doorway vestibule before stepping into the cab
    if (boardingCab) {
      const inCab = this.isInsideElevatorCab(pos, boardingCab.floor, 0.05);
      if (!inCab) {
        const alignedX = Math.abs(pos.x - boardingCab.centerX) < 0.72;
        const nearDoor =
          boardingCab.floor === 74
            ? pos.z <= boardingCab.doorZ + 0.15 && pos.z >= boardingCab.outsideZ - 1.2
            : pos.z >= boardingCab.doorZ - 0.15 && pos.z <= boardingCab.outsideZ + 1.2;
        if (!alignedX || !nearDoor) {
          // On Floor 114, if guard is on the NORTH side of the central core (Z < -37.2), walk around the core first!
          if (boardingCab.floor === 114 && pos.z < -37.2 && pos.x > -5.8 && pos.x < 6.4) {
            const sideX = pos.x >= 0 ? 7.2 : -6.6;
            return new THREE.Vector3(sideX, boardingCab.floorY, -35.2);
          }
          // On Floor 74, if guard is in hallway or chamber (Z < -30.2), steer through Dr. Borisizki & C4 doorways first!
          if (boardingCab.floor === 74) {
            if (pos.z < -44.2 && Math.abs(pos.x) > 0.75) {
              return new THREE.Vector3(0.0, VIOLET_F74_Y, -44.0);
            }
            if (pos.z < -30.2 && Math.abs(pos.x) > 0.75) {
              return new THREE.Vector3(0.0, VIOLET_F74_Y, -30.0);
            }
          }
          // On Floor 1, if guard is still out on the Street (Z > -22.2), route through X.E.A. front glass doors!
          if (boardingCab.floor === 1 && pos.z > -22.2 && Math.abs(pos.x) > 1.05) {
            return new THREE.Vector3(0.0, VIOLET_LOBBY_Y, -22.0);
          }
          return new THREE.Vector3(boardingCab.centerX, boardingCab.floorY, boardingCab.outsideZ);
        }
      }
      return out;
    }

    // Floor 1: Street <-> Lobby glass doorway at (0, -22.0)
    if (zone === 'street' || zone === 'lobby') {
      const crossingDoor = (pos.z > -22.0 && goal.z < -22.0) || (pos.z < -22.0 && goal.z > -22.0);
      if (crossingDoor && Math.abs(pos.x) > 1.0) {
        return new THREE.Vector3(0.0, goal.y, -22.0);
      }
      // Also avoid getting stuck inside an elevator cab when doors open to exit
      if (pos.z < -40.9 && goal.z > -40.8 && Math.abs(pos.x - 3.5) > 0.95) {
        return new THREE.Vector3(3.5, VIOLET_LOBBY_Y, -39.6);
      }
      return out;
    }

    // Floor 114: route cleanly around central elevator core island (X in [-5.6, 6.2], Z in [-37.6, -33.0])
    if (zone === 'floor114') {
      if (pos.z < -33.3 && pos.x > 1.4 && pos.x < 5.6 && pos.z > -37.2 && goal.z > -33.2) {
        // Stepping straight out of the elevator cab
        return new THREE.Vector3(3.5, VIOLET_F114_Y, -31.9);
      }
      const crossingCore =
        (pos.z > -33.0 && goal.z < -37.6) || (pos.z < -37.6 && goal.z > -33.0);
      if (crossingCore && pos.x > -5.8 && pos.x < 6.4 && goal.x > -5.8 && goal.x < 6.4) {
        const sideX = pos.x >= 0 ? 7.2 : -6.6;
        return new THREE.Vector3(sideX, VIOLET_F114_Y, -35.3);
      }
      return out;
    }

    // Floor 74: Waiting <-> White Hallway (Z = -30.0) & Hallway <-> Chamber (Z = -44.0)
    if (zone === 'floor74') {
      if (pos.z > -20.0 && pos.x > 1.4 && pos.x < 5.6 && goal.z < -20.2) {
        // Stepping straight out of Floor 74 elevator cab
        return new THREE.Vector3(3.5, VIOLET_F74_Y, -21.45);
      }
      const crossingDoc = (pos.z > -30.0 && goal.z < -30.0) || (pos.z < -30.0 && goal.z > -30.0);
      if (crossingDoc && Math.abs(pos.x) > 0.72) {
        return new THREE.Vector3(0.0, VIOLET_F74_Y, -30.0);
      }
      const crossingC4 = (pos.z > -44.0 && goal.z < -44.0) || (pos.z < -44.0 && goal.z > -44.0);
      if (crossingC4 && Math.abs(pos.x) > 0.75) {
        return new THREE.Vector3(0.0, VIOLET_F74_Y, -44.0);
      }
      return out;
    }

    return out;
  }

  private updateEscorts(
    dt: number,
    playerPos: THREE.Vector3,
    zone: VioletZone,
    allPlayers?: VioletPlayerRef[]
  ): void {
    if (!this.escortDeployed) return;
    if (this.epilogueActive || this.climaxActive) return;
    const floorY =
      zone === 'floor114'
        ? VIOLET_F114_Y
        : zone === 'floor74'
          ? VIOLET_F74_Y
          : zone === 'lobby'
            ? VIOLET_LOBBY_Y
            : 0;

    // Build deterministic list of all living squad members on this floor
    const sameFloorPlayers: VioletPlayerRef[] = (allPlayers && allPlayers.length > 0
      ? allPlayers
      : [{ id: 'local', slot: 1, pos: playerPos }]
    )
      .filter((p) => Math.abs(p.pos.y - floorY) < 4.5)
      .sort((a, b) => a.slot - b.slot);

    if (sameFloorPlayers.length === 0) {
      sameFloorPlayers.push({ id: 'local', slot: 1, pos: playerPos });
    }

    // Decide whether squad is grouped together (follow centroid) or split apart (split guards across players)
    let maxSpread = 0;
    const groupCentroid = new THREE.Vector3();
    for (const p of sameFloorPlayers) {
      groupCentroid.add(p.pos);
    }
    groupCentroid.divideScalar(sameFloorPlayers.length);
    for (let a = 0; a < sameFloorPlayers.length; a++) {
      for (let b = a + 1; b < sameFloorPlayers.length; b++) {
        const d = Math.hypot(
          sameFloorPlayers[a].pos.x - sameFloorPlayers[b].pos.x,
          sameFloorPlayers[a].pos.z - sameFloorPlayers[b].pos.z
        );
        if (d > maxSpread) maxSpread = d;
      }
    }
    const squadIsSplit = sameFloorPlayers.length > 1 && maxSpread > 7.0;

    // Colliders for escort movement so guards NEVER walk through walls or cars!
    const colliders: BoxCollider[] =
      zone === 'street' || zone === 'lobby'
        ? [...this.streetColliders, ...this.lobbyColliders]
        : zone === 'floor114'
          ? this.floor114Colliders
          : this.floor74Colliders;

    const boardingCab =
      this.elevatorBoardingFloor !== null
        ? this.getElevatorCabInfo(this.elevatorBoardingFloor)
        : this.ward.guardsInLift && this.escorts[0]?.root.position.y > VIOLET_F74_Y - 3
          ? this.getElevatorCabInfo(74)
          : null;

    // Track visible escort index for even round-robin splitting
    let visibleIdx = 0;
    for (let i = 0; i < this.escorts.length; i++) {
      const e = this.escorts[i];
      if (!e.root.visible) continue;
      e.muzzleLight.intensity = Math.max(0, e.muzzleLight.intensity - dt * 120);

      const myVisibleIdx = visibleIdx++;

      // Pick which anchor position this escort follows (group centroid vs individual split teammate)
      const anchorPos = squadIsSplit
        ? sameFloorPlayers[myVisibleIdx % sameFloorPlayers.length].pos
        : groupCentroid;

      if (boardingCab) {
        // Walk into the elevator cab slot during boarding!
        e.targetPos.copy(this.getEscortCabSlot(boardingCab.floor, i));
      } else if (
        this.wirelessActive &&
        (this.panicPhase === 'idle' || this.panicPhase === 'done')
      ) {
        const offsets = [
          new THREE.Vector3(-1.85, 0, 1.9),
          new THREE.Vector3(1.85, 0, 2.0),
          new THREE.Vector3(-1.35, 0, 3.4),
          new THREE.Vector3(1.4, 0, 3.5),
        ];
        // On Floor 114, keep Escort-3 beckoning by the North city-edge windows until viewed
        if (zone === 'floor114' && (this.topFloor.active || (i === 2 && !this.f114NorthViewed))) {
          // They know better than to move
          const post = [[-7.4, -42.4], [7.2, -42.2], [-1.5, -41.9], [4.2, -42.4]][i];
          e.targetPos.set(post[0], VIOLET_F114_Y, post[1]);
        } else {
          const desired = anchorPos.clone().add(offsets[i % offsets.length]);
          desired.y = anchorPos.z < -22.0 && (zone === 'street' || zone === 'lobby') ? VIOLET_LOBBY_Y : floorY;
          if (zone === 'lobby' || (zone === 'street' && anchorPos.z < -22.0)) {
            desired.x = THREE.MathUtils.clamp(desired.x, -9.2, 9.2);
            desired.z = THREE.MathUtils.clamp(desired.z, -39.2, -23.5);
          } else if (zone === 'floor114') {
            desired.x = THREE.MathUtils.clamp(desired.x, -10.2, 10.2);
            desired.z = THREE.MathUtils.clamp(desired.z, -42.5, -23.2);
          } else if (zone === 'floor74') {
            const minZ = this.c4Blown ? -60.5 : this.borisizkiDoorOpened ? -43.0 : -29.0;
            const maxX =
              this.c4Blown && anchorPos.z < -44.0
                ? 8.5
                : this.borisizkiDoorOpened && anchorPos.z < -30.0
                  ? 1.3
                  : 5.8;
            desired.x = THREE.MathUtils.clamp(desired.x, -maxX, maxX);
            desired.z = THREE.MathUtils.clamp(desired.z, minZ, -21.2);
          } else {
            desired.x = THREE.MathUtils.clamp(desired.x, -9.0, 9.0);
            desired.z = THREE.MathUtils.clamp(desired.z, -21.0, 14.5);
          }
          if (desired.distanceTo(e.root.position) > 2.0) {
            e.targetPos.copy(desired);
          }
        }
      }

      // Nobody stands on the air outside the hundred and fourteenth floor
      const at = e.root.position;
      if (zone === 'floor114' && !boardingCab && (at.z > -22.4 || at.z < -43.6 || Math.abs(at.x) > 11.6)) at.copy(e.targetPos);
      if (zone === 'floor74' && at.z > -15.8) at.copy(e.targetPos);

      const steerGoal = this.computeEscortSteerGoal(e.root.position, e.targetPos, zone, boardingCab);
      const delta = steerGoal.clone().sub(e.root.position);
      delta.y = 0;
      const dist = delta.length();
      const moveSpeed = boardingCab
          ? 3.8
          : 3.4;

      const prevX = e.root.position.x;
      const prevZ = e.root.position.z;

      if (dist > 0.22) {
        const step = Math.min(dist, moveSpeed * dt);
        delta.normalize();
        e.root.position.x += delta.x * step;
        e.root.position.z += delta.z * step;
        const targetY =
          zone === 'street' || zone === 'lobby'
            ? e.root.position.z < -22.0
              ? VIOLET_LOBBY_Y
              : 0
            : floorY;
        e.root.position.y = THREE.MathUtils.lerp(e.root.position.y, targetY, dt * 8);

        // Enforce wall, pillar, desk & car collisions so guards NEVER walk through walls!
        resolveHorizontalCollisions(e.root.position, 0.34, 1.75, colliders);

        // Compute actual horizontal displacement after collision resolution
        const movedX = e.root.position.x - prevX;
        const movedZ = e.root.position.z - prevZ;
        const actualSpeed = dt > 1e-4 ? Math.hypot(movedX, movedZ) / dt : 0;

        // Forward-facing yaw (violet_escort.glb faces +Z in Three.js, so Math.atan2(dx, dz) — NO + Math.PI!)
        const faceDx = actualSpeed > 0.25 ? movedX : delta.x;
        const faceDz = actualSpeed > 0.25 ? movedZ : delta.z;
        const yaw = Math.atan2(faceDx, faceDz);
        let diff = yaw - e.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        e.root.rotation.y += diff * Math.min(1, dt * 8);

        if (actualSpeed > 4.2) {
          this.setEscortClip(e, 'Run');
        } else if (actualSpeed > 0.35) {
          this.setEscortClip(e, 'Walk');
        } else {
          this.setEscortClip(e, 'Idle');
        }
      } else {
        this.setEscortClip(e, 'Idle');
        // Inside boarding elevator: face OUT the elevator doors; otherwise face assigned player or expressway threat!
        let desiredYaw: number;
        if (boardingCab && this.isInsideElevatorCab(e.root.position, boardingCab.floor, 0.16)) {
          desiredYaw = boardingCab.faceYaw;
        } else {
          const lookTarget = anchorPos;
          desiredYaw = Math.atan2(lookTarget.x - e.root.position.x, lookTarget.z - e.root.position.z);
        }
        let diff = desiredYaw - e.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        e.root.rotation.y += diff * Math.min(1, dt * 5);
      }

      if (e.mixer) {
        e.mixer.update(dt);
      }
    }
  }
}
