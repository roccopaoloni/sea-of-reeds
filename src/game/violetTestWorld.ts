import * as THREE from 'three';
import { DISC_COLORS } from '../content/intake';
import { loadGLBModel } from '../engine/assetLoader';
import { VioletActionType, VioletWorldSnapshot } from '../net/protocol';
import { BoxCollider, makeBoxFromCenter } from './collision';
import { Interactable } from './interactable';
import { BluePS1Textures, createBluePS1Textures } from './ps1Textures';

export type VioletZone = 'street' | 'lobby' | 'floor114' | 'floor74';

export const VIOLET_SPAWN_POS = new THREE.Vector3(0, 0, 13.5);
export const VIOLET_LOBBY_Y = 0.16;
export const VIOLET_F114_Y = 82.0;
export const VIOLET_F74_Y = 40.0;

export interface VioletTestCallbacks {
  onWipeDirtyCar: () => void;
  onInspectDirtyCar: (carNum: number) => void;
  onEnterCleanCar: () => void;
  onInspectDashboard: () => void;
  onEscortArrived: () => void;
  onExitCleanCarWireless: () => void;
  onOpenLobbyPC: () => void;
  onInspectBrokenElevator: () => void;
  onOpenElevatorKeypad: () => void;
  onInspectF114TV: () => void;
  onViewF114South: () => void;
  onViewF114North: () => void;
  onF114Button74Lit: () => void;
  onInspectSignInSheet: () => void;
  onOpenF74PC: () => void;
  onInspectNotepad: () => void;
  onOpenBorisizkiDoor: () => void;
  onInspectEmptyMedCab: () => void;
  onDetonateC4: () => void;
  onInspectChartMcZirka: () => void;
  onInspectChartFarafan: () => void;
  onWatchersPanicStart: () => void;
  onWatchersEscortRescue: () => void;
  onWatchersPanicEnd: () => void;
  onTakeLordsTearsBinder: () => void;
  onExpresswayBellow: () => void;
  onUncleanCaughtPlayer: () => void;
  onReturnTooEarly: () => void;
  onReturnThroughRift: () => void;
  onNetworkAction?: (action: VioletActionType, hitUnclean?: boolean) => void;
}

interface WatcherFigure {
  group: THREE.Group;
  head: THREE.Mesh;
  basePos: THREE.Vector3;
  partOffset: THREE.Vector3;
  currentPart: number;
  baseHeadPitch: number;
  baseHeadRoll: number;
  turnSpeed: number;
}

interface EscortAgent {
  root: THREE.Group;
  legL: THREE.Object3D | null;
  legR: THREE.Object3D | null;
  armL: THREE.Object3D | null;
  armR: THREE.Object3D | null;
  targetPos: THREE.Vector3;
  targetYaw: number;
  walkPhase: number;
  active: boolean;
  /** Escort-4 lags behind during climax sprint for canon K.I.A. found-footage epilogue */
  isLeftBehindUnit: boolean;
}

interface UncleanRig {
  root: THREE.Group;
  torso: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armLU: THREE.Object3D | null;
  armLF: THREE.Object3D | null;
  armLH: THREE.Object3D | null;
  armRU: THREE.Object3D | null;
  armRF: THREE.Object3D | null;
  armRH: THREE.Object3D | null;
  drips: THREE.Object3D[];
  hitMeshes: THREE.Object3D[];
  woundMarks: THREE.Group;
}

interface GelDroplet {
  mesh: THREE.Mesh;
  velY: number;
  life: number;
  maxLife: number;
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
 *   evaporating brown gel drips, shootable face craters/liquid spray, and recovered found-footage epilogue!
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

  private tex: BluePS1Textures;
  private cb: VioletTestCallbacks;
  private loaded = false;

  // Atmosphere & Lighting (Blue-parity bruised-violet urban dusk)
  private streetFogColor = new THREE.Color(0x4b3d62);
  private lobbyFogColor = new THREE.Color(0x1a1626);
  private floor114FogColor = new THREE.Color(0x4b3d62);
  private clinicFogColor = new THREE.Color(0x1b1f1e);
  private chamberFogColor = new THREE.Color(0x101310);
  private fog: THREE.FogExp2;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private uncleanMistMat: THREE.ShaderMaterial | null = null;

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
  private c4Objects: THREE.Object3D[] = [];
  private binderMesh: THREE.Object3D | null = null;

  // Entry mirror rift & steel tether cable (retracted once escort arrives!)
  private entryRiftMesh: THREE.Mesh | null = null;
  private entryRiftGlow: THREE.PointLight | null = null;
  private tetherCableMesh: THREE.Mesh | null = null;
  private receiverLedLight: THREE.PointLight | null = null;

  // 4 Articulated 1974 Foundation Armed Escort Agents
  private escorts: EscortAgent[] = [];
  private coopTeammateCount = 0;

  // Peering Watcher outside immaculate 4th car + 18 Chamber Watchers (parting/closing ranks!)
  private carWatcher: THREE.Group;
  private carWatcherSeen = false;
  private carWatcherVanishTimer = -1;
  private chamberWatchersGroup = new THREE.Group();
  private chamberWatchers: WatcherFigure[] = [];
  private panicPhase: 'idle' | 'pending' | 'surrounded' | 'rescuing' | 'parted' | 'done' = 'idle';
  private panicTimer = 0;

  // Two Colossal Expressway Crawling Torso Unclean (North F114 vista + South Climax!)
  private northUnclean: UncleanRig | null = null;
  private northUncleanX = -58;
  private southUnclean: UncleanRig | null = null;
  private southUncleanReach = 0; // 0 = crouched on highway, 1 = arm slammed onto street!
  private southUncleanStagger = 0;
  private southUncleanBellowTimer = 0;
  private southUncleanLungeTimer = 0;
  private gelDroplets: GelDroplet[] = [];
  private gelSpawnAccum = 0;
  private brownSprayParticles: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];

  // Story progression state
  public dirtyCarWiped = false;
  public dirtyCarsChecked: Set<number> = new Set();
  public enteredCleanCar = false;
  public insideCleanCar = false;
  public dashboardInspected = false;
  public escortDeployed = false;
  public escortApproachTimer = -1;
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
  public climaxKilledPlayer = false;
  public uncleanShotsHit = 0;
  public ambientDread = 0.08;
  public isNetworkClient = false;

  // Dynamic collider indices to clear when doors open
  private borisizkiColliderIdx = -1;
  private keyCodeColliderIdx = -1;

  constructor(cb: VioletTestCallbacks) {
    this.cb = cb;
    this.tex = createBluePS1Textures();

    this.fog = new THREE.FogExp2(0x4b3d62, 0.0116);
    this.scene.fog = this.fog;
    this.scene.background = this.streetFogColor.clone();

    this.hemi = new THREE.HemisphereLight(0xb2a0dc, 0x332b45, 1.52);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xd8c6ff, 2.25);
    this.sun.position.set(-28, 52, 34);
    this.scene.add(this.sun);

    // Infinite urban city-floor apron (eliminates every horizon sky slit between outer skyscrapers!)
    const cityFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(1200, 1200),
      new THREE.MeshStandardMaterial({ color: 0x1e1b26, roughness: 0.96, metalness: 0.04 })
    );
    cityFloor.rotation.x = -Math.PI * 0.5;
    cityFloor.position.set(0, -0.18, 0);
    this.streetRoot.add(cityFloor);

    this.skyDome = this.buildSkyDome();
    this.scene.add(this.skyDome);

    this.scene.add(this.streetRoot);
    this.scene.add(this.lobbyRoot);
    this.floor114Root.position.set(0, VIOLET_F114_Y, 0);
    this.scene.add(this.floor114Root);
    this.floor74Root.position.set(0, VIOLET_F74_Y, 0);
    this.scene.add(this.floor74Root);

    this.buildEntryRiftAndTether();
    this.buildAtmosphericLightsAndCones();
    this.buildAtmosphericDust();
    this.carWatcher = this.buildCarPeeringWatcher();
    this.scene.add(this.carWatcher);
    this.buildChamberWatchers();
    this.buildColliders();
    this.setupInteractables();
    void this.loadBlenderAssets();
  }

  public isLoaded(): boolean {
    return this.loaded;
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
          vec3 zenith = mix(vec3(0.09, 0.07, 0.16), vec3(0.05, 0.03, 0.09), uThreat);
          vec3 mid = mix(vec3(0.24, 0.19, 0.34), vec3(0.16, 0.12, 0.24), uThreat);
          vec3 horizon = mix(vec3(0.39, 0.32, 0.50), vec3(0.28, 0.21, 0.36), uThreat);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, y));
          col = mix(col, zenith, smoothstep(0.24, 0.85, y));

          vec2 cloudUv = vDir.xz / (max(0.14, y + 0.18)) * 1.45 + vec2(uTime * 0.0045, uTime * 0.002);
          float c1 = noise(cloudUv * 2.1);
          float c2 = noise(cloudUv * 4.7 + vec2(c1 * 1.4, -c1));
          float strata = smoothstep(0.36, 0.78, c1 * 0.62 + c2 * 0.38) * smoothstep(0.02, 0.25, y);
          col = mix(col, vec3(0.46, 0.39, 0.58) * (1.0 - uThreat * 0.28), strata * 0.36);

          float haze = smoothstep(0.16, -0.04, y);
          col = mix(col, horizon * 0.88, haze);
          gl_FragColor = vec4(col, 1.0);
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
   * Blue-parity Mist-Shroud Shader for the Colossal Expressway Crawling Torso Unclean.
   */
  private createUncleanMistMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      uniforms: {
        uFogColor: { value: this.streetFogColor.clone() },
        uGroundY: { value: 13.5 },
        uVisibility: { value: 1.0 },
        uCloseKill: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vDist;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vec4 mv = viewMatrix * wp;
          vDist = -mv.z;
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uFogColor;
        uniform float uGroundY;
        uniform float uVisibility;
        uniform float uCloseKill;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vDist;
        void main() {
          vec3 n = normalize(vNormalWorld);
          float skyLight = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
          float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
          // Dark mottled corpse-charcoal & ochre undertones matching Blue's monstrous scale & high silhouette readability
          vec3 bodyCol = mix(vec3(0.005, 0.004, 0.007), vec3(0.036, 0.028, 0.038), skyLight * 0.78);
          float distMist = clamp(1.0 - exp(-pow(vDist * 0.0108, 1.75)), 0.10, 0.56);
          float heightFade = smoothstep(-2.0, 6.0, vWorldPos.y - uGroundY);
          float baseMist = clamp(mix(0.45, distMist, heightFade), 0.10, 0.58);
          float totalMist = mix(baseMist, 0.05, uCloseKill);
          vec3 col = mix(bodyCol, uFogColor, totalMist);
          float alpha = smoothstep(0.02, 0.20, ndv) * uVisibility;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  /**
   * Blue-parity Smooth 24-Segment Lathe Achromatic Watcher material (linear ink charcoal, immune to violet light!).
   */
  private createWatcherMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      vertexShader: `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vDist;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDist = -mv.z;
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vDist;
        void main() {
          float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
          float coreShade = mix(0.003, 0.012, pow(ndv, 1.35));
          float rim = pow(1.0 - ndv, 2.15);
          vec3 col = vec3(coreShade) + vec3(0.25, 0.25, 0.28) * rim * 0.42;
          float farFade = smoothstep(24.0, 60.0, vDist) * 0.18;
          col = mix(col, vec3(0.022, 0.022, 0.025), farFade);
          float alpha = smoothstep(0.02, 0.22, ndv);
          if (alpha < 0.04) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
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
    // Standing inches outside the immaculate 4th car's passenger window staring right into the cabin!
    group.position.set(5.38, -0.42, -4.85);
    group.rotation.y = -Math.PI * 0.5 + 0.26;
    head.rotation.x = 0.14;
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
    this.entryRiftMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.55), riftMat);
    this.entryRiftMesh.position.set(0, 1.38, 15.2);
    this.scene.add(this.entryRiftMesh);

    this.entryRiftGlow = new THREE.PointLight(violetHex, 2.4, 14, 1.6);
    this.entryRiftGlow.position.set(0, 1.45, 14.5);
    this.scene.add(this.entryRiftGlow);

    // Physical steel tether cable extending from mirror rift to the player's initial street exploration
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.85, 15.2),
      new THREE.Vector3(-0.35, 0.04, 12.2),
      new THREE.Vector3(-0.8, 0.04, 7.5),
      new THREE.Vector3(1.6, 0.04, 1.5),
      new THREE.Vector3(3.4, 0.04, -3.9),
    ]);
    this.tetherCableMesh = new THREE.Mesh(
      new THREE.TubeGeometry(cableCurve, 28, 0.024, 6, false),
      new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.55, metalness: 0.65 })
    );
    this.scene.add(this.tetherCableMesh);

    // Blinking carrier LED light for wireless video receiver
    this.receiverLedLight = new THREE.PointLight(0xff2a1e, 0, 5.5, 1.8);
    this.receiverLedLight.position.set(0.8, 1.15, 11.65);
    this.scene.add(this.receiverLedLight);
  }

  private buildAtmosphericLightsAndCones(): void {
    // Subtle clean-car interior dome fill + cold rim behind the peering passenger-window Watcher
    const carCabinLight = new THREE.PointLight(0x9a90bd, 1.25, 3.6, 1.6);
    carCabinLight.position.set(4.15, 1.28, -4.65);
    this.streetRoot.add(carCabinLight);
    const carWatcherRim = new THREE.PointLight(0xbfa8f2, 1.5, 4.2, 1.6);
    carWatcherRim.position.set(5.95, 1.35, -5.25);
    this.streetRoot.add(carWatcherRim);

    // 1. X.E.A. Lobby chiaroscuro fluorescent light + volumetric Fresnel cone + daylight spill from ajar glass doors
    const lobbyDoorSpill = new THREE.PointLight(0xbba8ea, 3.8, 20, 1.25);
    lobbyDoorSpill.position.set(0, 3.1, -23.6);
    this.scene.add(lobbyDoorSpill);

    this.lobbyFlickerLight = new THREE.PointLight(0xd4caf2, 5.2, 26, 1.15);
    this.lobbyFlickerLight.position.set(0, 4.5, -31.8);
    this.scene.add(this.lobbyFlickerLight);

    const lobbyBackFill = new THREE.PointLight(0xb2a4dc, 4.4, 22, 1.2);
    lobbyBackFill.position.set(0, 3.6, -37.2);
    this.scene.add(lobbyBackFill);

    const lobbyCone = this.createFresnelCone(0.65, 2.9, 4.4, 0xbfb2e8, 0.085);
    lobbyCone.mesh.position.set(0, 2.6, -31.8);
    this.lobbyConeMat = lobbyCone.mat;
    this.scene.add(lobbyCone.mesh);

    this.lobbyPcLight = new THREE.PointLight(0x9a7af0, 1.8, 6.0, 1.5);
    this.lobbyPcLight.position.set(1.1, 1.75, -30.5);
    this.scene.add(this.lobbyPcLight);

    const elevWarm = new THREE.PointLight(0xffdfad, 3.2, 10.0, 1.4);
    elevWarm.position.set(3.0, 2.5, -42.0);
    this.scene.add(elevWarm);

    const brokenShaftCold = new THREE.PointLight(0x8a7ec0, 3.0, 12.0, 1.35);
    brokenShaftCold.position.set(-3.0, 2.1, -41.4);
    this.scene.add(brokenShaftCold);

    // 2. Floor 114 Dusty Lounge — subtle angled violet sunlight shafts staying cleanly below the ceiling soffit
    const f114Fill = new THREE.PointLight(0xcab8f2, 3.4, 28, 1.2);
    f114Fill.position.set(0, VIOLET_F114_Y + 3.8, -31.0);
    this.scene.add(f114Fill);

    for (const sx of [-4.5, 1.5, 4.5]) {
      const sunShaft = this.createFresnelCone(0.45, 1.35, 3.8, 0xc9b4f2, 0.042);
      sunShaft.mesh.position.set(sx, VIOLET_F114_Y + 1.35, -24.4);
      sunShaft.mesh.rotation.x = -0.68;
      this.scene.add(sunShaft.mesh);
    }

    // 3. Floor 74 Waiting Area, Sterile White Dust-Free Hallway & Vast Containment Capsule Chamber!
    const f74Wait = new THREE.PointLight(0xedf2e6, 2.9, 18, 1.35);
    f74Wait.position.set(-0.5, VIOLET_F74_Y + 3.0, -25.0);
    this.scene.add(f74Wait);

    const f74PcGlow = new THREE.PointLight(0xffd78a, 1.4, 5.5, 1.5);
    f74PcGlow.position.set(2.9, VIOLET_F74_Y + 1.55, -26.2);
    this.scene.add(f74PcGlow);

    // Stark bright white clinical hallway lights + sterile cones
    for (const hz of [-32.5, -37.0, -41.5]) {
      const hl = new THREE.PointLight(0xf8fffc, 2.6, 11, 1.4);
      hl.position.set(0, VIOLET_F74_Y + 3.1, hz);
      this.scene.add(hl);
      const hc = this.createFresnelCone(0.45, 1.45, 3.2, 0xf2fff8, 0.08);
      hc.mesh.position.set(0, VIOLET_F74_Y + 1.75, hz);
      this.scene.add(hc.mesh);
    }

    // Vast Containment Chamber moody overhead + amber Lord's Tears uplights on occupied capsules!
    const chLight1 = new THREE.PointLight(0xc2ccb8, 2.4, 24, 1.3);
    chLight1.position.set(0, VIOLET_F74_Y + 4.7, -50.0);
    this.scene.add(chLight1);
    const chLight2 = new THREE.PointLight(0xdcb472, 2.8, 24, 1.3);
    chLight2.position.set(0, VIOLET_F74_Y + 4.7, -58.0);
    this.scene.add(chLight2);

    for (const [cx, cz] of [
      [5.2, -55.0],
      [-5.2, -60.0],
      [5.2, -60.0],
    ]) {
      const capGlow = new THREE.PointLight(0xffa436, 2.6, 8.5, 1.45);
      capGlow.position.set(cx, VIOLET_F74_Y + 1.85, cz);
      this.scene.add(capGlow);
      const capCone = this.createFresnelCone(0.68, 1.15, 2.6, 0xffae42, 0.13);
      capCone.mesh.position.set(cx, VIOLET_F74_Y + 1.65, cz);
      this.scene.add(capCone.mesh);
    }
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

  private async loadBlenderAssets(): Promise<void> {
    try {
      const [street, lobby, f114, f74, escortSrc, uncleanSrc] = await Promise.all([
        loadGLBModel('./models/violet_street.glb'),
        loadGLBModel('./models/violet_lobby.glb'),
        loadGLBModel('./models/violet_floor114.glb'),
        loadGLBModel('./models/violet_floor74.glb'),
        loadGLBModel('./models/violet_escort.glb'),
        loadGLBModel('./models/violet_unclean_torso.glb'),
      ]);

      // Apply Blue-parity glossy wet sludge specular enhancement on brown matter spills!
      const enhanceWetBrown = (root: THREE.Object3D) => {
        root.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const n = o.name;
          if (n.includes('Spill') || n.includes('BrownSeep') || n.includes('BaseSludge')) {
            o.material = new THREE.MeshStandardMaterial({
              map: this.tex.meltedBrown,
              roughness: 0.14,
              metalness: 0.08,
            });
          }
        });
      };

      // 1. Street + Cars + Wireless Receiver + Skyscrapers + Expressways
      enhanceWetBrown(street);
      this.streetRoot.add(street);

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
        }
      });

      // 3. Floor 114 Observation Lounge
      this.floor114Root.add(f114);
      f114.traverse((o) => {
        if (o.name === 'V_F114_Btn74Glow') {
          this.f114Btn74Glow = o;
          o.visible = false; // illuminates eerily on its own after viewing the windows!
        }
      });

      // 4. Floor 74 Dr. Borisizki Clinic & Containment Chamber
      enhanceWetBrown(f74);
      this.floor74Root.add(f74);
      f74.traverse((o) => {
        if (o.name === 'V_F74_DoctorDoor') {
          this.borisizkiDoor = o;
        } else if (o.name === 'V_F74_KeyCodeDoor') {
          this.keyCodeDoor = o;
        } else if (o.name === 'V_F74_C4Charge' || o.name === 'V_F74_C4LED') {
          this.c4Objects.push(o);
          o.visible = false; // planted visibly when escort approaches the key-coded door!
        } else if (o.name === 'V_F74_LordsTearsBinder') {
          this.binderMesh = o;
        }
      });

      // 5. Instantiate 4 Articulated 1974 Foundation Armed Escort Agents
      for (let i = 0; i < 4; i++) {
        const clone = escortSrc.clone(true);
        const root = new THREE.Group();
        root.add(clone);
        root.position.set(-1.8 + i * 1.2, 0, 14.8);
        root.visible = false;

        let legL: THREE.Object3D | null = null;
        let legR: THREE.Object3D | null = null;
        let armL: THREE.Object3D | null = null;
        let armR: THREE.Object3D | null = null;
        clone.traverse((o) => {
          if (o.name === 'V_Escort_LegL') legL = o;
          else if (o.name === 'V_Escort_LegR') legR = o;
          else if (o.name === 'V_Escort_ArmL') armL = o;
          else if (o.name === 'V_Escort_ArmR') armR = o;
        });

        this.scene.add(root);
        this.escorts.push({
          root,
          legL,
          legR,
          armL,
          armR,
          targetPos: root.position.clone(),
          targetYaw: 0,
          walkPhase: i * 1.4,
          active: true,
          isLeftBehindUnit: i === 3,
        });
      }

      // 6. Instantiate TWO Colossal Expressway Crawling Torso Unclean with Blue's Mist-Shroud Shader!
      this.uncleanMistMat = this.createUncleanMistMaterial();
      const brownGelMat = new THREE.MeshStandardMaterial({
        map: this.tex.meltedBrown,
        roughness: 0.16,
        metalness: 0.08,
      });

      const makeUncleanRig = (src: THREE.Group, pos: THREE.Vector3, yaw: number, scale: number): UncleanRig => {
        const clone = src.clone(true);
        const root = new THREE.Group();
        root.position.copy(pos);
        root.rotation.y = yaw;
        root.scale.setScalar(scale);
        root.add(clone);

        const rig: UncleanRig = {
          root,
          torso: null,
          head: null,
          armLU: null,
          armLF: null,
          armLH: null,
          armRU: null,
          armRF: null,
          armRH: null,
          drips: [],
          hitMeshes: [],
          woundMarks: new THREE.Group(),
        };

        clone.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            if (o.name.includes('GelDrip')) {
              o.material = brownGelMat;
              rig.drips.push(o);
            } else {
              o.material = this.uncleanMistMat!;
              rig.hitMeshes.push(o);
            }
          }
          if (o.name === 'V_Unclean_Torso') rig.torso = o;
          else if (o.name === 'V_Unclean_Head') rig.head = o;
          else if (o.name === 'V_Unclean_ArmLeft_Upper') rig.armLU = o;
          else if (o.name === 'V_Unclean_ArmLeft_Fore') rig.armLF = o;
          else if (o.name === 'V_Unclean_ArmLeft_Hand') rig.armLH = o;
          else if (o.name === 'V_Unclean_ArmRight_Upper') rig.armRU = o;
          else if (o.name === 'V_Unclean_ArmRight_Fore') rig.armRF = o;
          else if (o.name === 'V_Unclean_ArmRight_Hand') rig.armRH = o;
        });
        if (rig.head) {
          rig.head.add(rig.woundMarks);
        }
        // Reparent Forearm -> UpperArm and Hand -> Forearm preserving world transforms so 3-segment elastic
        // arms stay 100% seamlessly connected at shoulder, elbow & wrist at every stretch angle!
        root.updateMatrixWorld(true);
        if (rig.armLU && rig.armLF) {
          rig.armLU.attach(rig.armLF);
          if (rig.armLH) rig.armLF.attach(rig.armLH);
        }
        if (rig.armRU && rig.armRF) {
          rig.armRU.attach(rig.armRF);
          if (rig.armRH) rig.armRF.attach(rig.armRH);
        }
        this.scene.add(root);
        return rig;
      };

      // North Encircling Expressway Torso (witnessed crawling from Floor 114's opposite windows!)
      this.northUnclean = makeUncleanRig(
        uncleanSrc,
        new THREE.Vector3(-58, 14.6, -106.0),
        -Math.PI * 0.5, // crawling East along highway
        1.15
      );

      // South Climax Raised Expressway Torso (appears on exit from X.E.A., bellows & stretches arm down!)
      this.southUnclean = makeUncleanRig(
        uncleanSrc,
        new THREE.Vector3(0, 14.5, 36.0),
        0, // facing -Z straight down the avenue toward X.E.A.!
        1.05
      );
      this.southUnclean.root.visible = false;

      this.loaded = true;
      this.refreshEscortVisibility();
    } catch (err) {
      console.error('[VioletTestWorld] Failed to load Blender GLBs:', err);
    }
  }

  private buildColliders(): void {
    // --- STREET COLLIDERS ---
    // Sidewalk skyscraper walls (X = ±14.5), South expressway barrier (Z = +20), X.E.A. exterior walls with open door gap!
    this.streetColliders.push(makeBoxFromCenter(-15.5, 4, -5, 2.0, 10, 62));
    this.streetColliders.push(makeBoxFromCenter(15.5, 4, -5, 2.0, 10, 62));
    this.streetColliders.push(makeBoxFromCenter(0, 4, 21.0, 32, 10, 1.5));
    // X.E.A. front piers leaving ajar etched glass doorway open at X in [-1.45, +1.45]
    this.streetColliders.push(makeBoxFromCenter(-8.5, 2.5, -22.0, 14.0, 6, 1.0));
    this.streetColliders.push(makeBoxFromCenter(8.5, 2.5, -22.0, 14.0, 6, 1.0));
    // 4 Streamlined Cars collision boxes
    this.streetColliders.push(makeBoxFromCenter(-4.6, 1.0, 5.2, 2.1, 2.2, 4.7));
    this.streetColliders.push(makeBoxFromCenter(-5.0, 1.0, -6.2, 2.1, 2.2, 4.7));
    this.streetColliders.push(makeBoxFromCenter(5.2, 1.0, 7.8, 2.1, 2.2, 4.7));
    this.streetColliders.push(makeBoxFromCenter(4.2, 1.0, -4.6, 2.0, 2.2, 4.5));

    // --- LOBBY COLLIDERS (X: -11..+11, Z: -22..-41) ---
    this.lobbyColliders.push(makeBoxFromCenter(-11.0, 2.5, -31.5, 0.8, 6, 20));
    this.lobbyColliders.push(makeBoxFromCenter(11.0, 2.5, -31.5, 0.8, 6, 20));
    // Back elevator wall (solid across Z = -40.8)
    this.lobbyColliders.push(makeBoxFromCenter(0, 2.5, -40.8, 22.0, 6, 0.9));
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
    // Central elevator core island & 60" LCD TV divider wall
    this.floor114Colliders.push(makeBoxFromCenter(0, y114, -34.8, 10.2, 5, 3.4));
    this.floor114Colliders.push(makeBoxFromCenter(1.2, y114, -27.7, 4.7, 4, 0.7));

    // --- FLOOR 74 COLLIDERS (Y = 40.0, Waiting -> White Hallway -> Capsule Chamber) ---
    const y74 = VIOLET_F74_Y + 2.0;
    // Waiting room outer walls (X: -7..+7, Z: -20..-30)
    this.floor74Colliders.push(makeBoxFromCenter(0, y74, -20.0, 14.5, 4, 0.8));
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
      onInteract: () => void,
      isEnabled?: () => boolean
    ) => {
      this.interactables.push({
        id,
        label,
        position: new THREE.Vector3(x, y, z),
        radius: maxDist,
        onInteract,
        enabled: isEnabled,
      });
    };

    // === STREET ===
    add(
      'v_dirty_car_1',
      'E · WIPE DIRTY CAR WINDOW',
      -3.4,
      1.15,
      5.2,
      3.4,
      () => this.emitOrRun('wipe_dirty_car', () => this.applyAction('wipe_dirty_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.dirtyCarWiped
    );
    add(
      'v_dirty_car_2',
      'E · INSPECT STREAMLINED CAR',
      -3.7,
      1.15,
      -6.2,
      3.4,
      () => this.emitOrRun('inspect_dirty_car', () => this.applyAction('inspect_dirty_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.dirtyCarsChecked.has(2)
    );
    add(
      'v_dirty_car_3',
      'E · INSPECT STREAMLINED CAR',
      3.9,
      1.15,
      7.8,
      3.4,
      () => this.emitOrRun('inspect_dirty_car', () => this.applyAction('inspect_dirty_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.dirtyCarsChecked.has(3)
    );
    add(
      'v_clean_car_enter',
      'E · ENTER IMMACULATE CAR',
      3.0,
      1.15,
      -4.6,
      3.6,
      () => this.emitOrRun('enter_clean_car', () => this.applyAction('enter_clean_car')),
      () => this.currentFloor === 1 && !this.insideCleanCar && !this.wirelessActive
    );
    add(
      'v_clean_car_dash',
      'E · INSPECT BLANK DASHBOARD',
      4.35,
      0.95,
      -5.2,
      2.6,
      () => this.emitOrRun('inspect_dashboard', () => this.applyAction('inspect_dashboard')),
      () => this.insideCleanCar && !this.dashboardInspected
    );
    add(
      'v_clean_car_exit',
      'E · REMOVE HARNESS & JOIN ESCORT TEAM',
      3.5,
      1.15,
      -4.6,
      3.2,
      () => this.emitOrRun('exit_clean_car_wireless', () => this.applyAction('exit_clean_car_wireless')),
      () => this.insideCleanCar && this.escortDeployed && !this.wirelessActive
    );
    add(
      'v_xea_early_doors',
      'X.E.A. DOORS · INSPECT STREAMLINED CARS FIRST',
      0.0,
      1.5,
      -21.5,
      3.4,
      () => this.cb.onReturnTooEarly(),
      () => this.currentFloor === 1 && !this.wirelessActive && !this.insideCleanCar
    );

    // === LOBBY ===
    add(
      'v_lobby_pc',
      'E · EXAMINE FAITHFUL OS TERMINAL',
      1.1,
      1.55,
      -30.4,
      3.2,
      () => this.cb.onOpenLobbyPC(),
      () => this.currentFloor === 1 && this.wirelessActive && !this.lobbyPcLockedOut
    );
    add(
      'v_broken_elev',
      'E · INSPECT BROKEN LEFT SHAFT',
      -3.0,
      1.45,
      -40.1,
      3.2,
      () => this.cb.onInspectBrokenElevator(),
      () => this.currentFloor === 1 && this.wirelessActive
    );
    add(
      'v_lobby_elev',
      'E · USE ELEVATOR KEYPAD',
      2.6,
      1.45,
      -40.1,
      3.5,
      () => this.cb.onOpenElevatorKeypad(),
      () => this.currentFloor === 1 && this.wirelessActive && !this.climaxActive
    );

    // === FLOOR 114 ===
    add(
      'v_f114_tv',
      'E · INSPECT 60" DEAD LCD TV',
      1.2,
      VIOLET_F114_Y + 1.8,
      -28.1,
      4.2,
      () => this.emitOrRun('inspect_f114_tv', () => this.applyAction('inspect_f114_tv')),
      () => this.currentFloor === 114 && !this.f114TvInspected
    );
    add(
      'v_f114_win_south',
      'E · ANGLE CAMERA OUT DOWNTOWN WINDOWS',
      0.0,
      VIOLET_F114_Y + 1.6,
      -22.8,
      5.5,
      () => this.emitOrRun('view_f114_south', () => this.applyAction('view_f114_south')),
      () => this.currentFloor === 114 && !this.f114SouthViewed
    );
    add(
      'v_f114_win_north',
      'E · LOOK OUT CITY-EDGE EXPRESSWAY WINDOWS',
      0.0,
      VIOLET_F114_Y + 1.6,
      -43.0,
      6.0,
      () => this.emitOrRun('view_f114_north', () => this.applyAction('view_f114_north')),
      () => this.currentFloor === 114 && this.f114SouthViewed && !this.f114NorthViewed
    );
    add(
      'v_f114_elev',
      'E · USE ELEVATOR (FLOOR 74 ACTIVATED)',
      2.6,
      VIOLET_F114_Y + 1.4,
      -32.9,
      3.8,
      () => this.cb.onOpenElevatorKeypad(),
      () => this.currentFloor === 114
    );

    // === FLOOR 74 ===
    add(
      'v_f74_signin',
      'E · CHECK 1953 SIGN-IN SHEET',
      3.0,
      VIOLET_F74_Y + 1.15,
      -25.15,
      2.8,
      () => this.emitOrRun('inspect_signin', () => this.applyAction('inspect_signin')),
      () => this.currentFloor === 74 && !this.signInInspected
    );
    add(
      'v_f74_pc',
      'E · EXAMINE FAITHFUL OS DESKTOP',
      3.15,
      VIOLET_F74_Y + 1.35,
      -26.2,
      2.8,
      () => this.cb.onOpenF74PC(),
      () => this.currentFloor === 74
    );
    add(
      'v_f74_notepad',
      'E · READ DR. BORISIZKI NOTEPAD',
      3.0,
      VIOLET_F74_Y + 1.12,
      -27.15,
      2.6,
      () => this.emitOrRun('inspect_notepad', () => this.applyAction('inspect_notepad')),
      () => this.currentFloor === 74 && !this.notepadInspected
    );
    add(
      'v_f74_binder',
      'E · RECOVER "THE LORD\'S TEARS" BINDER',
      3.0,
      VIOLET_F74_Y + 1.15,
      -27.65,
      3.0,
      () => this.emitOrRun('take_lords_tears_binder', () => this.applyAction('take_lords_tears_binder')),
      () => this.currentFloor === 74 && !this.binderTaken
    );
    add(
      'v_f74_doctor_door',
      'E · OPEN DR. BORISIZKI DOOR',
      0.0,
      VIOLET_F74_Y + 1.35,
      -29.8,
      3.2,
      () => this.emitOrRun('open_borisizki_door', () => this.applyAction('open_borisizki_door')),
      () => this.currentFloor === 74 && !this.borisizkiDoorOpened
    );
    add(
      'v_f74_medcab_w',
      'E · CHECK MEDICINE CABINET',
      -6.2,
      VIOLET_F74_Y + 1.5,
      -39.5,
      3.2,
      () => this.emitOrRun('inspect_med_cab', () => this.applyAction('inspect_med_cab')),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened && !this.medCabInspected
    );
    add(
      'v_f74_c4_door',
      'E · PLANT & DETONATE C4 ON KEY-CODED LOCK',
      0.0,
      VIOLET_F74_Y + 1.35,
      -43.5,
      3.5,
      () => this.emitOrRun('detonate_c4', () => this.applyAction('detonate_c4')),
      () => this.currentFloor === 74 && this.borisizkiDoorOpened && !this.c4Blown
    );
    add(
      'v_f74_chart_mczirka',
      'E · ZOOM PATIENT CHART (CAPSULE 04)',
      4.15,
      VIOLET_F74_Y + 1.3,
      -54.65,
      3.4,
      () => this.emitOrRun('inspect_chart_mczirka', () => this.applyAction('inspect_chart_mczirka')),
      () => this.currentFloor === 74 && this.c4Blown
    );
    add(
      'v_f74_chart_farafan',
      'E · ZOOM PATIENT CHART (CAPSULE 05)',
      -4.15,
      VIOLET_F74_Y + 1.3,
      -59.65,
      3.4,
      () => this.emitOrRun('inspect_chart_farafan', () => this.applyAction('inspect_chart_farafan')),
      () => this.currentFloor === 74 && this.c4Blown
    );
    add(
      'v_f74_elev',
      'E · USE ELEVATOR TO GROUND FLOOR',
      3.0,
      VIOLET_F74_Y + 1.4,
      -20.5,
      3.6,
      () => this.cb.onOpenElevatorKeypad(),
      () => this.currentFloor === 74
    );

    // === ENTRY MIRROR RIFT (EXTRACTION) ===
    add(
      'v_return_rift',
      'E · CROSS BACK THROUGH VIOLET RIFT',
      0.0,
      1.4,
      14.8,
      3.8,
      () => {
        if (!this.climaxActive) {
          this.cb.onReturnTooEarly();
          return;
        }
        this.cb.onReturnThroughRift();
      },
      () => this.currentFloor === 1 && !this.insideCleanCar
    );
  }

  public applyAction(action: VioletActionType, hitUnclean?: boolean): void {
    switch (action) {
      case 'wipe_dirty_car': {
        if (this.dirtyCarWiped) return;
        this.dirtyCarWiped = true;
        this.dirtyCarsChecked.add(1);
        if (this.dirtyCarWipeGlass) {
          // Reveal glistening solid brown matter right behind the wiped window!
          this.dirtyCarWipeGlass.visible = false;
        }
        this.cb.onWipeDirtyCar();
        break;
      }

      case 'inspect_dirty_car': {
        const nextNum = !this.dirtyCarsChecked.has(2) ? 2 : 3;
        this.dirtyCarsChecked.add(nextNum);
        this.cb.onInspectDirtyCar(nextNum);
        break;
      }

      case 'enter_clean_car': {
        this.enteredCleanCar = true;
        this.insideCleanCar = true;
        this.cleanCarDoorTarget = -0.26; // shut door behind player!
        this.carWatcher.visible = true;
        this.carWatcherSeen = false;
        this.carWatcherVanishTimer = -1;
        this.cb.onEnterCleanCar();
        break;
      }

      case 'inspect_dashboard': {
        if (this.dashboardInspected) return;
        this.dashboardInspected = true;
        this.escortApproachTimer = 3.2; // Control dispatches the 4-person armed escort squad!
        this.cb.onInspectDashboard();
        break;
      }

      case 'escort_arrived': {
        if (this.escortDeployed) return;
        this.escortDeployed = true;
        this.wirelessReceiverGroup.visible = true;
        this.refreshEscortVisibility();
        // Position the 4 armed escorts walking from the mirror exit toward the clean car
        const spots = [
          new THREE.Vector3(1.4, 0, -2.8),
          new THREE.Vector3(2.4, 0, -1.6),
          new THREE.Vector3(-0.4, 0, -2.0),
          new THREE.Vector3(0.4, 0, 8.8), // Escort-4 placing the wireless receiver!
        ];
        this.escorts.forEach((e, i) => {
          e.root.position.set(-1.5 + i * 1.0, 0, 13.8);
          e.targetPos.copy(spots[i]);
        });
        this.cb.onEscortArrived();
        break;
      }

      case 'exit_clean_car_wireless': {
        this.insideCleanCar = false;
        this.wirelessActive = true;
        this.cleanCarDoorTarget = 0.65;
        this.carWatcher.visible = false;
        if (this.tetherCableMesh) this.tetherCableMesh.visible = false; // harness recovered!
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

      case 'elevator_go_114': {
        this.currentFloor = 114;
        this.repositionEscortsForFloor(114);
        break;
      }

      case 'inspect_f114_tv': {
        this.f114TvInspected = true;
        this.cb.onInspectF114TV();
        break;
      }

      case 'view_f114_south': {
        this.f114SouthViewed = true;
        this.cb.onViewF114South();
        break;
      }

      case 'view_f114_north': {
        this.f114NorthViewed = true;
        this.f114Btn74Lit = true;
        if (this.f114Btn74Glow) this.f114Btn74Glow.visible = true;
        this.cb.onViewF114North();
        this.cb.onF114Button74Lit();
        break;
      }

      case 'elevator_go_74': {
        this.currentFloor = 74;
        this.repositionEscortsForFloor(74);
        break;
      }

      case 'inspect_signin': {
        this.signInInspected = true;
        this.cb.onInspectSignInSheet();
        break;
      }

      case 'inspect_f74_pc': {
        this.f74PcInspected = true;
        break;
      }

      case 'inspect_notepad': {
        this.notepadInspected = true;
        this.cb.onInspectNotepad();
        break;
      }

      case 'open_borisizki_door': {
        if (this.borisizkiDoorOpened) return;
        this.borisizkiDoorOpened = true;
        if (this.borisizkiColliderIdx >= 0) {
          this.floor74Colliders[this.borisizkiColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
        }
        for (const c4 of this.c4Objects) c4.visible = true;
        this.cb.onOpenBorisizkiDoor();
        break;
      }

      case 'inspect_med_cab': {
        this.medCabInspected = true;
        this.cb.onInspectEmptyMedCab();
        break;
      }

      case 'detonate_c4': {
        if (this.c4Blown) return;
        this.c4Blown = true;
        for (const c4 of this.c4Objects) c4.visible = false;
        if (this.keyCodeDoor) {
          // Blast steel door off its lock & swung inward into the chamber!
          this.keyCodeDoor.position.set(1.25, 1.21, -44.85);
          this.keyCodeDoor.rotation.y = -1.35;
        }
        if (this.keyCodeColliderIdx >= 0) {
          this.floor74Colliders[this.keyCodeColliderIdx] = makeBoxFromCenter(0, -999, 0, 0.1, 0.1, 0.1);
        }
        this.cb.onDetonateC4();
        break;
      }

      case 'inspect_chart_mczirka': {
        this.chartMcZirkaRead = true;
        this.cb.onInspectChartMcZirka();
        this.maybeTriggerWatchersPanic();
        break;
      }

      case 'inspect_chart_farafan': {
        this.chartFarafanRead = true;
        this.cb.onInspectChartFarafan();
        this.maybeTriggerWatchersPanic();
        break;
      }

      case 'watchers_panic_start': {
        if (this.panicPhase !== 'idle' && this.panicPhase !== 'pending') return;
        this.panicPhase = 'surrounded';
        this.panicTimer = 0;
        this.chamberWatchersGroup.visible = true;
        // Stage Escort-1 dramatically silhouetted at the bright white hallway threshold so you see them
        // walk straight down the parting aisle of 18 Watchers to recover you!
        if (this.escorts[0]) {
          this.escorts[0].root.position.set(0.0, VIOLET_F74_Y, -46.2);
          this.escorts[0].targetPos.set(0.0, VIOLET_F74_Y, -46.2);
        }
        this.cb.onWatchersPanicStart();
        break;
      }

      case 'watchers_rescued': {
        this.panicPhase = 'done';
        this.watchersPanicDone = true;
        this.cb.onWatchersPanicEnd();
        break;
      }

      case 'take_lords_tears_binder': {
        if (this.binderTaken) return;
        this.binderTaken = true;
        if (this.binderMesh) this.binderMesh.visible = false;
        this.cb.onTakeLordsTearsBinder();
        break;
      }

      case 'elevator_go_ground': {
        this.currentFloor = 1;
        this.repositionEscortsForFloor(1);
        break;
      }

      case 'expressway_bellow': {
        if (this.climaxActive) return;
        this.climaxActive = true;
        this.climaxKilledPlayer = false;
        this.southUncleanReach = 0;
        this.southUncleanBellowTimer = 3.8;
        this.southUncleanLungeTimer = 0;
        if (this.southUnclean) {
          this.southUnclean.root.visible = true;
          this.southUnclean.root.position.set(0, 14.5, 36.0);
          if (this.uncleanMistMat) {
            this.uncleanMistMat.uniforms.uCloseKill.value = 0.0;
          }
        }
        // 3 escorts sprint for the wireless receiver; Escort-4 covers the rear & lags behind!
        this.escorts.forEach((e, i) => {
          if (e.isLeftBehindUnit) {
            e.targetPos.set(-1.6, 0, 5.5);
          } else {
            e.targetPos.set(-1.2 + i * 1.1, 0, 13.8);
          }
        });
        this.cb.onExpresswayBellow();
        break;
      }

      case 'pistol_shot': {
        if (hitUnclean) {
          this.recordUncleanShotHit();
        }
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

  /**
   * Fire at the colossal South expressway Unclean during the return sprint:
   * Leaves dark bullet craters on its smooth featureless face, sprays less-viscous brown fluid,
   * and staggers its elastic arm reach for 2.2s!
   */
  public fireAtUnclean(camera: THREE.Camera, applyLocally = true): boolean {
    if (!this.climaxActive || !this.southUnclean || !this.southUnclean.root.visible) return false;
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camDir);

    const raycaster = new THREE.Raycaster(camPos, camDir, 1.0, 120.0);
    const hits = raycaster.intersectObjects(this.southUnclean.hitMeshes, false);

    const headWorld = new THREE.Vector3(0, 28, 36);
    if (this.southUnclean.head) {
      this.southUnclean.head.getWorldPosition(headWorld);
    }
    const toHead = headWorld.clone().sub(camPos);
    const dot = toHead.normalize().dot(camDir);
    if (hits.length === 0 && dot < 0.84) return false;

    if (applyLocally) {
      this.recordUncleanShotHit();
    }
    return true;
  }

  public recordUncleanShotHit(): void {
    this.uncleanShotsHit++;
    this.southUncleanStagger = 2.2;
    this.southUncleanLungeTimer = Math.max(0, this.southUncleanLungeTimer - 2.6);
    if (this.southUnclean) {
      // Dark bullet crater on the smooth featureless face
      const mark = new THREE.Mesh(
        new THREE.SphereGeometry(0.38, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x160a05 })
      );
      const ang = (this.uncleanShotsHit - 1) * 1.45;
      mark.position.set(Math.cos(ang) * 0.95, 1.5 + Math.sin(ang) * 1.1, 2.15);
      this.southUnclean.woundMarks.add(mark);

      // Spray of less-viscous brown liquid pouring forth from the facial wound!
      const headW = new THREE.Vector3();
      if (this.southUnclean.head) {
        this.southUnclean.head.getWorldPosition(headW);
      } else {
        headW.set(0, 27, 36);
      }
      const sprayMat = new THREE.MeshBasicMaterial({ color: 0x4b2810 });
      for (let i = 0; i < 8; i++) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), sprayMat);
        drop.position.copy(headW).add(new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.8, -1.5));
        this.scene.add(drop);
        this.brownSprayParticles.push({
          mesh: drop,
          vel: new THREE.Vector3((Math.random() - 0.5) * 6.5, 1.5 + Math.random() * 4.0, -5.0 - Math.random() * 6.5),
          life: 1.1,
        });
      }
    }
  }

  public resetForExpresswaySprintRetry(): void {
    this.currentFloor = 1;
    this.climaxActive = true;
    this.climaxKilledPlayer = false;
    this.southUncleanReach = 0.25;
    this.southUncleanBellowTimer = 1.2;
    this.southUncleanLungeTimer = 0;
    this.southUncleanStagger = 0;
    if (this.southUnclean) {
      this.southUnclean.root.visible = true;
      this.southUnclean.root.position.set(0, 14.5, 36.0);
      this.southUnclean.root.rotation.set(0, 0, 0);
      if (this.uncleanMistMat) this.uncleanMistMat.uniforms.uCloseKill.value = 0.0;
    }
    this.escorts.forEach((e, i) => {
      if (e.isLeftBehindUnit) {
        e.root.position.set(-1.8, 0, -14.0);
        e.targetPos.set(-1.6, 0, 5.5);
      } else {
        e.root.position.set(-1.2 + i * 1.1, 0, -16.0);
        e.targetPos.set(-1.2 + i * 1.1, 0, 13.8);
      }
    });
  }

  /**
   * Position the South expressway Unclean descending over Escort-4 for the canon recovered-camera epilogue!
   */
  public setEpiloguePose(progress: number): void {
    if (!this.southUnclean) return;
    this.southUnclean.root.visible = true;
    if (this.uncleanMistMat) {
      this.uncleanMistMat.uniforms.uCloseKill.value = progress < 0.58 ? 0.92 : 0.22;
    }
    if (progress < 0.52) {
      // Descending featureless face closing straight over the fallen wireless camera on the asphalt!
      const t = progress / 0.52;
      this.southUnclean.root.position.set(0, THREE.MathUtils.lerp(13.5, 1.2, t), THREE.MathUtils.lerp(28.0, 13.5, t));
      if (this.southUnclean.head) {
        this.southUnclean.head.rotation.x = THREE.MathUtils.lerp(0.15, 0.72, t);
      }
    } else {
      // After 65s of darkness: creature crawls back up onto the raised expressway & continues away!
      const t = (progress - 0.52) / 0.48;
      this.southUnclean.root.position.set(t * 28.0, 14.5, 36.0);
      this.southUnclean.root.rotation.y = Math.PI * 0.5;
      if (this.southUnclean.head) {
        this.southUnclean.head.rotation.x = 0.08;
      }
    }
  }

  public getCurrentObjectiveHint(): string {
    if (this.climaxActive) {
      return 'RUN TO WIRELESS RECEIVER & MIRROR RIFT · LMB FIREARM';
    }
    if (this.currentFloor === 1) {
      if (this.insideCleanCar) {
        if (!this.dashboardInspected) return 'INSPECT BLANK DASHBOARD INSIDE CAR [E]';
        if (!this.escortDeployed) return 'REMAIN IN CAR · ESCORT TEAM INBOUND';
        return 'REMOVE HARNESS & JOIN ESCORT TEAM [E]';
      }
      if (!this.wirelessActive) {
        if (!this.dirtyCarWiped) return 'INSPECT STREAMLINED CARS · WIPE DIRTY WINDOW [E]';
        if (!this.enteredCleanCar) return 'CHECK IMMACULATE 4TH CAR ACROSS AVENUE';
      }
      if (!this.lobbyPcLockedOut) return 'ENTER X.E.A. LOBBY · EXAMINE FAITHFUL OS PC';
      if (!this.f114SouthViewed) return 'USE RIGHT ELEVATOR → FLOOR 114';
      return 'EXIT X.E.A. DOORS TOWARD MIRROR ENTRY POINT';
    }
    if (this.currentFloor === 114) {
      if (!this.f114SouthViewed) return 'FLOOR 114 · CHECK DEAD TV & SOUTH SKYLINE WINDOWS';
      if (!this.f114NorthViewed) return 'MOVE TO OPPOSITE (NORTH) WINDOWS · CITY EDGE';
      return 'RETURN TO ELEVATOR · FLOOR 74 ALREADY ACTIVATED';
    }
    // Floor 74
    if (!this.borisizkiDoorOpened) return 'FLOOR 74 · INSPECT DESK & OPEN DR. BORISIZKI DOOR';
    if (!this.c4Blown) return 'WHITE HALLWAY · BREACH KEY-CODED DOOR WITH C4 [E]';
    if (!this.chartMcZirkaRead || !this.chartFarafanRead) {
      const done = (this.chartMcZirkaRead ? 1 : 0) + (this.chartFarafanRead ? 1 : 0);
      return `CAPSULE CHAMBER · EXAMINE PATIENT CHARTS (${done}/2)`;
    }
    if (!this.watchersPanicDone) return 'HOLD STILL · ESCORT UNIT APPROACHING THROUGH FIGURES';
    if (!this.binderTaken) return 'RECOVER "THE LORD\'S TEARS" BINDER AT RECEPTION DESK';
    return 'RETURN TO ELEVATOR → GROUND FLOOR';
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
      f114SouthViewed: this.f114SouthViewed,
      f114NorthViewed: this.f114NorthViewed,
      f114Btn74Lit: this.f114Btn74Lit,
      borisizkiDoorOpened: this.borisizkiDoorOpened,
      c4Blown: this.c4Blown,
      chartMcZirkaRead: this.chartMcZirkaRead,
      chartFarafanRead: this.chartFarafanRead,
      watchersPanicDone: this.watchersPanicDone,
      binderTaken: this.binderTaken,
      climaxActive: this.climaxActive,
      uncleanShotsHit: this.uncleanShotsHit,
      tapeTimeSec,
    };
  }

  public applySnapshot(snap: VioletWorldSnapshot): void {
    if (snap.dirtyCarWiped && !this.dirtyCarWiped) this.applyAction('wipe_dirty_car');
    if (snap.escortDeployed && !this.escortDeployed) this.applyAction('escort_arrived');
    if (snap.wirelessActive && !this.wirelessActive) this.applyAction('exit_clean_car_wireless');
    if (snap.lobbyPcLockedOut && !this.lobbyPcLockedOut) this.applyAction('lobby_pc_lockout');
    this.currentFloor = snap.currentFloor;
    this.f114SouthViewed = snap.f114SouthViewed;
    this.f114NorthViewed = snap.f114NorthViewed;
    this.f114Btn74Lit = snap.f114Btn74Lit;
    if (this.f114Btn74Glow) this.f114Btn74Glow.visible = snap.f114Btn74Lit;
    if (snap.borisizkiDoorOpened && !this.borisizkiDoorOpened) this.applyAction('open_borisizki_door');
    if (snap.c4Blown && !this.c4Blown) this.applyAction('detonate_c4');
    this.chartMcZirkaRead = snap.chartMcZirkaRead;
    this.chartFarafanRead = snap.chartFarafanRead;
    this.watchersPanicDone = snap.watchersPanicDone;
    if (snap.binderTaken && !this.binderTaken) this.applyAction('take_lords_tears_binder');
    if (snap.climaxActive && !this.climaxActive) this.applyAction('expressway_bellow');
    this.uncleanShotsHit = snap.uncleanShotsHit;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    zone: VioletZone,
    isPlaying = true
  ): void {
    // Zone-based GLB visibility: prevents exterior X.E.A. tower shell from intersecting interior Floor 74
    // while keeping the full real downtown skyline & expressways live outside Street, Lobby & Floor 114 windows!
    this.streetRoot.visible = zone !== 'floor74';
    this.lobbyRoot.visible = zone === 'street' || zone === 'lobby';
    this.floor114Root.visible = zone === 'floor114';
    this.floor74Root.visible = zone === 'floor74';

    // Keep camera-anchored sky dome centered on camera
    this.skyDome.position.copy(playerPos);
    const skyMat = this.skyDome.material as THREE.ShaderMaterial;
    skyMat.uniforms.uTime.value = elapsed;
    skyMat.uniforms.uThreat.value = THREE.MathUtils.lerp(
      skyMat.uniforms.uThreat.value,
      this.climaxActive ? 0.92 : this.panicPhase !== 'idle' && this.panicPhase !== 'done' ? 0.65 : 0.18,
      dt * 1.4
    );

    // Smooth per-zone atmosphere, fog & lighting transitions (Blue-parity!)
    const inChamber = zone === 'floor74' && playerPos.z < -44.0;
    const targetFog =
      zone === 'street'
        ? this.streetFogColor
        : zone === 'lobby'
          ? this.lobbyFogColor
          : zone === 'floor114'
            ? this.floor114FogColor
            : inChamber
              ? this.chamberFogColor
              : this.clinicFogColor;
    const targetDensity =
      zone === 'street'
        ? 0.0116
        : zone === 'lobby'
          ? 0.019
          : zone === 'floor114'
            ? 0.0078
            : inChamber
              ? 0.024
              : 0.015;

    this.fog.color.lerp(targetFog, Math.min(1, dt * 3.5));
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, targetDensity, Math.min(1, dt * 3.5));
    (this.scene.background as THREE.Color).copy(this.fog.color);

    const exteriorFactor = zone === 'street' || zone === 'floor114' ? 1 : 0;
    const targetHemi =
      exteriorFactor
        ? 1.52
        : zone === 'lobby'
          ? 0.78
          : inChamber
            ? 0.58
            : 0.84;
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, targetHemi, dt * 3.5);
    this.sun.intensity = THREE.MathUtils.lerp(this.sun.intensity, exteriorFactor ? 2.25 : 0.0, dt * 3.5);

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

    // Drifting atmospheric dust motes (hidden on street & inside Floor 74's canon dust-free white hallway!)
    if (this.dustPoints && this.dustBasePositions && this.dustMat) {
      const hideDust =
        zone === 'street' || (zone === 'floor74' && playerPos.z > -44.0 && playerPos.z < -30.0);
      this.dustMat.opacity = THREE.MathUtils.lerp(this.dustMat.opacity, hideDust ? 0.0 : 0.22, dt * 4.0);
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

    // Smooth door animations (Immaculate 4th car door & Dr. Borisizki crucifix door)
    if (this.cleanCarDoor) {
      this.cleanCarDoorAngle = THREE.MathUtils.lerp(this.cleanCarDoorAngle, this.cleanCarDoorTarget, dt * 4.2);
      this.cleanCarDoor.rotation.y = this.cleanCarDoorAngle;
    }
    if (this.borisizkiDoor && this.borisizkiDoorOpened) {
      this.borisizkiDoorOpen = Math.min(1, this.borisizkiDoorOpen + dt * 2.2);
      this.borisizkiDoor.position.x = THREE.MathUtils.lerp(0, 1.35, this.borisizkiDoorOpen);
      this.borisizkiDoor.position.z = THREE.MathUtils.lerp(-30.0, -30.7, this.borisizkiDoorOpen);
      this.borisizkiDoor.rotation.y = -this.borisizkiDoorOpen * 1.45;
    }

    // Peering Watcher outside the 4th car window (unnoticed until camera pans right!)
    if (this.insideCleanCar && this.carWatcher.visible) {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const toWatcher = this.carWatcher.position.clone().sub(playerPos).normalize();
      if (!this.carWatcherSeen && camDir.dot(toWatcher) > 0.76) {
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

    // Escort arrival countdown after inspecting blank dashboard (only while actively playing!)
    if (isPlaying && this.escortApproachTimer > 0 && !this.escortDeployed) {
      this.escortApproachTimer -= dt;
      if (this.escortApproachTimer <= 0) {
        this.emitOrRun('escort_arrived', () => this.applyAction('escort_arrived'));
      }
    }

    // Fire Watchers Panic cleanly the moment player closes the 2nd chart modal and is back in live first-person view!
    if (this.panicPhase === 'pending' && isPlaying) {
      this.panicTimer += dt;
      if (this.panicTimer >= 0.45) {
        this.emitOrRun('watchers_panic_start', () => this.applyAction('watchers_panic_start'));
      }
    }

    // Floor 74 Panic & Parting Watchers Choreography (Blue D-047 Always-Tracking + Canon Parting Ranks!)
    if (this.panicPhase !== 'idle' && this.panicPhase !== 'pending' && this.panicPhase !== 'done') {
      if (isPlaying) this.panicTimer += dt;
      this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, 0.88, dt * 2.5);

      if (this.panicPhase === 'surrounded' && this.panicTimer >= 3.2) {
        this.panicPhase = 'rescuing';
        this.cb.onWatchersEscortRescue();
        // Send Escort-1 directly down the center lane toward the player!
        if (this.escorts[0]) {
          this.escorts[0].targetPos.set(playerPos.x, VIOLET_F74_Y, playerPos.z + 1.1);
        }
      } else if (this.panicPhase === 'rescuing' && this.panicTimer >= 6.4) {
        this.panicPhase = 'parted';
        // Escort leads player back toward the breached hallway door while figures close ranks behind!
        if (this.escorts[0]) {
          this.escorts[0].targetPos.set(0.0, VIOLET_F74_Y, -46.2);
        }
      } else if (this.panicPhase === 'parted' && this.panicTimer >= 9.6) {
        this.emitOrRun('watchers_rescued', () => this.applyAction('watchers_rescued'));
      }

      // Every single Watcher continuously pivots to stay locked onto the player, and parts cleanly during rescue!
      const partGoal = this.panicPhase === 'rescuing' ? 1.0 : 0.0;
      for (const w of this.chamberWatchers) {
        w.currentPart = THREE.MathUtils.lerp(w.currentPart, partGoal, dt * 2.4);
        w.group.position.copy(w.basePos).addScaledVector(w.partOffset, w.currentPart);
        const dx = playerPos.x - w.group.position.x;
        const dz = playerPos.z - w.group.position.z;
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - w.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        w.group.rotation.y += diff * Math.min(1, dt * w.turnSpeed);
      }
    } else if (this.watchersPanicDone && this.chamberWatchersGroup.visible) {
      // Keep Watchers steadfastly staring at the player as they exit the chamber!
      for (const w of this.chamberWatchers) {
        w.currentPart = THREE.MathUtils.lerp(w.currentPart, 0.0, dt * 2.0);
        w.group.position.copy(w.basePos).addScaledVector(w.partOffset, w.currentPart);
        const dx = playerPos.x - w.group.position.x;
        const dz = playerPos.z - w.group.position.z;
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - w.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        w.group.rotation.y += diff * Math.min(1, dt * w.turnSpeed);
      }
    }

    // Update 4 Articulated 1974 Escort Agents (formation following + limb walk cycle!)
    this.updateEscorts(dt, playerPos, zone);

    // Animate North Encircling Expressway Crawling Torso (seen from Floor 114 North windows!)
    if (this.northUnclean) {
      this.northUncleanX += dt * 2.15;
      if (this.northUncleanX > 88) this.northUncleanX = -82;
      this.northUnclean.root.position.x = this.northUncleanX;
      const pull = Math.sin(elapsed * 1.15);
      if (this.northUnclean.armLU) this.northUnclean.armLU.rotation.x = -0.35 + pull * 0.25;
      if (this.northUnclean.armRU) this.northUnclean.armRU.rotation.x = -0.35 - pull * 0.25;
      if (this.northUnclean.armLF) this.northUnclean.armLF.scale.set(1, 1, 1.0 + Math.max(0, pull) * 0.55);
      if (this.northUnclean.armRF) this.northUnclean.armRF.scale.set(1, 1, 1.0 + Math.max(0, -pull) * 0.55);
    }

    // Trigger Expressway Climax the instant the player exits X.E.A. back onto the street after Floor 74!
    if (
      zone === 'street' &&
      this.watchersPanicDone &&
      !this.climaxActive &&
      playerPos.z > -20.5
    ) {
      this.emitOrRun('expressway_bellow', () => this.applyAction('expressway_bellow'));
    }

    // Animate South Expressway Climax Torso (Bellow -> Elastic Arm Stretching to Street -> Gel Drips -> Catch!)
    if (isPlaying && this.climaxActive && this.southUnclean && !this.climaxKilledPlayer) {
      this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, 0.94, dt * 1.6);

      if (this.southUncleanBellowTimer > 0) {
        this.southUncleanBellowTimer -= dt;
        // Tilt featureless oval head straight up to the sky during the bellow!
        if (this.southUnclean.head) {
          this.southUnclean.head.rotation.x = THREE.MathUtils.lerp(this.southUnclean.head.rotation.x, -0.52, dt * 2.8);
        }
      } else {
        // Lock featureless head onto the fleeing squad & extend massive elastic arm down onto the asphalt!
        if (this.southUnclean.head) {
          this.southUnclean.head.rotation.x = THREE.MathUtils.lerp(this.southUnclean.head.rotation.x, 0.24, dt * 2.5);
        }
        if (this.southUncleanStagger > 0) {
          this.southUncleanStagger -= dt;
          if (this.southUnclean.head) {
            this.southUnclean.head.rotation.z = Math.sin(elapsed * 16) * 0.16;
          }
        } else {
          this.southUncleanReach = Math.min(1, this.southUncleanReach + dt * 0.34);
          this.southUncleanLungeTimer += dt;
        }
        // Stretch hierarchically connected 3-segment elastic right arm smoothly DOWNWARD (-X rot pitches -Z down!)
        const r = this.southUncleanReach;
        if (this.southUnclean.armRU) {
          this.southUnclean.armRU.rotation.x = -0.22 - r * 0.52;
        }
        if (this.southUnclean.armRF) {
          this.southUnclean.armRF.rotation.x = -0.18 - r * 0.36;
          this.southUnclean.armRF.scale.set(1, 1, 1.0 + r * 1.15);
        }
        if (this.southUnclean.armLU) {
          this.southUnclean.armLU.rotation.x = -0.18 - Math.sin(elapsed * 1.8) * 0.12;
        }

        // Dripping brown gel globs falling off the torso & evaporating shortly after dislodging!
        this.gelSpawnAccum += dt;
        if (this.gelSpawnAccum > 0.32 && this.gelDroplets.length < 18) {
          this.gelSpawnAccum = 0;
          const drop = new THREE.Mesh(
            new THREE.SphereGeometry(0.32, 7, 7),
            new THREE.MeshBasicMaterial({ color: 0x3b1f0b, transparent: true, opacity: 0.92 })
          );
          drop.position.set((Math.random() - 0.5) * 9.0, 16.5 + Math.random() * 5.0, 32.0 + Math.random() * 3.0);
          this.scene.add(drop);
          this.gelDroplets.push({ mesh: drop, velY: -3.2, life: 1.5, maxLife: 1.5 });
        }

        // If player lingers too long on the street (> 15.5s without staggering or crossing the mirror), elastic reach catches them!
        if (!this.isNetworkClient && zone === 'street' && this.southUncleanLungeTimer > 15.5 && playerPos.z < 12.2) {
          this.climaxKilledPlayer = true;
          this.cb.onUncleanCaughtPlayer();
        }
      }
    }

    // Update evaporating brown gel droplets & facial wound liquid spray particles
    for (let i = this.gelDroplets.length - 1; i >= 0; i--) {
      const d = this.gelDroplets[i];
      d.life -= dt;
      d.velY -= 9.5 * dt;
      d.mesh.position.y += d.velY * dt;
      const t = Math.max(0, d.life / d.maxLife);
      (d.mesh.material as THREE.MeshBasicMaterial).opacity = t * 0.92;
      d.mesh.scale.setScalar(0.5 + t * 0.5);
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.gelDroplets.splice(i, 1);
      }
    }
    for (let i = this.brownSprayParticles.length - 1; i >= 0; i--) {
      const p = this.brownSprayParticles[i];
      p.life -= dt;
      p.vel.y -= 11.0 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.brownSprayParticles.splice(i, 1);
      }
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
      this.ambientDread = THREE.MathUtils.lerp(this.ambientDread, baseDread, dt * 1.2);
    }
  }

  private updateEscorts(dt: number, playerPos: THREE.Vector3, zone: VioletZone): void {
    if (!this.escortDeployed) return;
    const floorY =
      zone === 'floor114'
        ? VIOLET_F114_Y
        : zone === 'floor74'
          ? VIOLET_F74_Y
          : zone === 'lobby'
            ? VIOLET_LOBBY_Y
            : 0;

    for (let i = 0; i < this.escorts.length; i++) {
      const e = this.escorts[i];
      if (!e.root.visible) continue;

      // Dynamic formation following during normal exploration
      if (
        this.wirelessActive &&
        !this.climaxActive &&
        (this.panicPhase === 'idle' || this.panicPhase === 'done')
      ) {
        const offsets = [
          new THREE.Vector3(-2.1, 0, 2.2),
          new THREE.Vector3(2.1, 0, 2.4),
          new THREE.Vector3(-1.4, 0, 4.2),
          new THREE.Vector3(1.5, 0, 4.4),
        ];
        // On Floor 114, keep Escort-3 beckoning by the North city-edge windows until player views them!
        if (zone === 'floor114' && i === 2 && !this.f114NorthViewed) {
          e.targetPos.set(-1.5, VIOLET_F114_Y, -41.5);
        } else {
          const desired = playerPos.clone().add(offsets[i]);
          desired.y = floorY;
          // Clamp within current zone's clean interior footprint
          if (zone === 'lobby') {
            desired.x = THREE.MathUtils.clamp(desired.x, -9.2, 9.2);
            desired.z = THREE.MathUtils.clamp(desired.z, -39.2, -23.5);
          } else if (zone === 'floor114') {
            desired.x = THREE.MathUtils.clamp(desired.x, -10.2, 10.2);
            desired.z = THREE.MathUtils.clamp(desired.z, -42.5, -23.2);
          } else if (zone === 'floor74') {
            const minZ = this.c4Blown ? -60.5 : this.borisizkiDoorOpened ? -43.0 : -29.0;
            const maxX = this.c4Blown && playerPos.z < -44.0 ? 8.5 : this.borisizkiDoorOpened && playerPos.z < -30.0 ? 1.4 : 5.8;
            desired.x = THREE.MathUtils.clamp(desired.x, -maxX, maxX);
            desired.z = THREE.MathUtils.clamp(desired.z, minZ, -21.2);
          } else {
            desired.x = THREE.MathUtils.clamp(desired.x, -9.0, 9.0);
            desired.z = THREE.MathUtils.clamp(desired.z, -21.0, 14.5);
          }
          if (desired.distanceTo(e.root.position) > 2.2) {
            e.targetPos.copy(desired);
          }
        }
      }

      const delta = e.targetPos.clone().sub(e.root.position);
      delta.y = 0;
      const dist = delta.length();
      const moveSpeed = this.climaxActive ? (e.isLeftBehindUnit ? 2.4 : 6.4) : 3.4;

      if (dist > 0.25) {
        const step = Math.min(dist, moveSpeed * dt);
        delta.normalize();
        e.root.position.x += delta.x * step;
        e.root.position.z += delta.z * step;
        e.root.position.y = THREE.MathUtils.lerp(e.root.position.y, e.targetPos.y, dt * 8);
        const yaw = Math.atan2(delta.x, delta.z) + Math.PI;
        let diff = yaw - e.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        e.root.rotation.y += diff * Math.min(1, dt * 7);

        e.walkPhase += dt * (this.climaxActive ? 11.5 : 7.5);
        const swing = Math.sin(e.walkPhase) * 0.28;
        if (e.legL) e.legL.rotation.x = swing;
        if (e.legR) e.legR.rotation.x = -swing;
      } else {
        if (e.legL) e.legL.rotation.x = THREE.MathUtils.lerp(e.legL.rotation.x, 0, dt * 8);
        if (e.legR) e.legR.rotation.x = THREE.MathUtils.lerp(e.legR.rotation.x, 0, dt * 8);
        // Face player or expressway threat when stationary
        const lookTarget = this.climaxActive && e.isLeftBehindUnit ? new THREE.Vector3(0, 0, 36) : playerPos;
        const yaw = Math.atan2(lookTarget.x - e.root.position.x, lookTarget.z - e.root.position.z) + Math.PI;
        let diff = yaw - e.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        e.root.rotation.y += diff * Math.min(1, dt * 4);
      }
    }
  }
}
