import * as THREE from 'three';
import { DOCUMENTS } from '../content/documents';
import {
  DISC_COLORS,
  DiscColor,
  MAX_LOBBY_PLAYERS,
  getRequiredCanonColor,
  pickRandomDiscColor,
} from '../content/intake';
import { AudioEngine } from '../engine/audio';
import { AcousticSpace, HorrorAudio } from '../engine/horrorAudio';
import { InputManager } from '../engine/input';
import { PS1Pipeline } from '../engine/ps1Pipeline';
import { RadioVoiceEngine } from '../engine/radioVoice';
import { GameSettings, settingsManager } from '../engine/settings';
import { TouchControls, shouldUseTouchControls } from '../engine/touchControls';
import { NetworkManager, buildInviteLink, sanitizeRoomCode } from '../net/networkManager';
import {
  BlueActionPayload,
  BlueWorldSnapshot,
  CoopEvent,
  DirectorHauntKind,
  GiantSyncEvent,
  GreenActionPayload,
  GreenUncleanSyncState,
  GreenWorldSnapshot,
  LevelActionPayload,
  LobbySnapshot,
  RedWorldSnapshot,
  PlayerPose,
  SharedLevelArea,
  VioletActionPayload,
  VioletActionType,
  VioletWorldSnapshot,
  YellowWorldSnapshot,
} from '../net/protocol';
import { VoiceAudioManager } from '../net/voiceAudio';
import { SELF_EAR, VoiceHaunts, type VoiceFrame } from './voiceHaunts';
import { updateWorldFx, resetPushers, setSecondLamp } from '../engine/worldFx';
import { applyPs1ModeToScene } from '../engine/ps1Materials';
import { UIManager } from '../ui/uiManager';
import {
  BLUE_CORRIDOR_START_Z,
  BLUE_HOLE_Z,
  BLUE_SHAFT_BOTTOM_Y,
  BlueTestWorld,
  SurfacePlayerTarget,
  blueCanonTerrainHeight,
} from './blueTestWorld';
import {
  BoxCollider,
  clampCeilingHit,
  hasLineOfSight,
  hasOverheadClearance,
  moveWithHorizontalCollisions,
  resolveHorizontalCollisions,
} from './collision';
import { CoopFrame, CoopLine } from './coop';
import { HorrorDirector } from './director';
import { ENDING_SEC, EndingId, EndingWorld } from './endingWorld';
import { FirstPersonRig } from './firstPersonRig';
import {
  GREEN_BUNKER_Y,
  GREEN_CELLAR_Y,
  GREEN_HOUSE1_Y,
  GREEN_HOUSE2_Y,
  GREEN_SPAWN_POS,
  GreenExtraPlayerState,
  GreenTestWorld,
  GreenZone,
  greenTerrainHeight,
} from './greenTestWorld';
import { HubScene } from './hubScene';
import { InsideWorld } from './insideWorld';
import { findFocusedInteractable } from './interactable';
import { LevelHost, LevelWorld, disposeSceneResources } from './level';
import { PhotoSystem } from './photoSystem';
import { RedTestWorld } from './redTestWorld';
import { RemotePlayerAvatar } from './remotePlayerAvatar';
import { BlueHall, THIRTEEN_RIDE, ThirteenthFloor, WetFeet } from './setPieces';
import { GameStateStore } from './state';
import {
  VIOLET_F114_Y,
  VIOLET_F74_Y,
  VIOLET_LOBBY_Y,
  VIOLET_SPAWN_POS,
  VioletPlayerRef,
  VioletTestWorld,
  VioletZone,
} from './violetTestWorld';
import { TopEvent } from './violetTopFloor';
import { WardEvent } from './violetWard';
import { YellowTestWorld } from './yellowTestWorld';

type Area = 'hub' | 'blue' | 'green' | 'violet' | 'yellow' | 'red' | 'inside' | 'ending';

/** What the ambient systems need to know about wherever the player is standing. */
interface Place {
  area: string;
  space: AcousticSpace;
  outdoors: boolean;
  reeds: boolean;
  hush: boolean;
  camera: boolean;
  ground: (x: number, z: number) => number | null;
  photo: () => string | null;
}

/** One line on black between a test and the Annex. */
const HOMECOMING: Record<DiscColor, string> = {
  blue: 'Subject returned. Thirty-seven handprints on the glass. All of them on the far side.',
  green: 'Subject returned. Cable paid out: 53 m. Cable recovered: 61 m.',
  violet: 'Four escorts sent. None returned. Five signed back in.',
  yellow: 'Subject returned. The hymn on the tape is in his own voice. We do not have a second subject.',
  red: '',
};

interface VioletElevatorSequence {
  phase: 'boarding' | 'closing' | 'transit' | 'opening';
  fromFloor: 1 | 114 | 74;
  toFloor: 1 | 114 | 74;
  elapsed: number;
  phaseElapsed: number;
  allPlayersInElapsed: number;
  duration: number;
  currentDisplayFloor: number;
  passed13: boolean;
  passed113: boolean;
  cabOffsetX: number;
  cabOffsetZ: number;
}

interface VioletEpilogueSequence {
  elapsed: number;
}

interface GreenLadderSequence {
  startPos: THREE.Vector3;
  ladderStartPos: THREE.Vector3;
  ladderEndPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startYaw: number;
  ladderYaw: number;
  startPitch: number;
  climbPitch: number;
  rungs: number;
  lastRungIdx: number;
  progress: number;
  duration: number;
  targetZone: GreenZone;
  lightOnMidway: boolean;
  lightSwitched: boolean;
  onDone?: () => void;
}

interface GreenShaftScareSequence {
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  footPos: THREE.Vector3;
  startYaw: number;
  targetYaw: number;
  startPitch: number;
  targetPitch: number;
}

interface ShaftSequence {
  direction: 'down' | 'up';
  progress: number;
  duration: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  lightSwitchedOn: boolean;
  creakAccum: number;
}

interface MirrorPlaceSequence {
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  standPos: THREE.Vector3;
  enterPos: THREE.Vector3;
  startYaw: number;
  targetYaw: number;
  startPitch: number;
  targetPitch: number;
  discPlacedOnGlass: boolean;
  fadeStarted: boolean;
  color: DiscColor;
}

interface RemoteMirrorSequence {
  elapsed: number;
  color: DiscColor;
  discPlacedOnGlass: boolean;
  committed: boolean;
}

/** Between the tanks, where the wet footprints start. */
const WET_FEET_FROM = new THREE.Vector3(0.4, VIOLET_F74_Y, -55);

/** The reception machine on Floor 74. The last entry is for a man who has not walked in yet. */
const F74_LEDGER = [
  { name: '1950', body: '14 MAR  HARRILL ......... DOUBT. 12 HRS.\n02 JUL  TALVON .......... DREAMS.\n19 NOV  TANKS 01-06 DELIVERED.' },
  { name: '1951', body: '08 FEB  OLVEN ........... SPOKE. 48 HRS.\n21 AUG  THREE MILITIA ... NO NAMES GIVEN.\n04 DEC  FLOORS 13 AND 113 ARE CLOSED.\n        DO NOT LET THE LIFT STOP.' },
  { name: '1952', body: '17 APR  PERKIS .......... SAW ONE.\n29 SEP  STOCK LOW. WHERE IS IT COMING FROM?\n11 NOV  TANK 01 LEAKING.\n        IT GOES TOWARD PEOPLE.' },
  { name: '1953', body: '06 APR  McZIRKA ......... TANK 04\n12 MAY  FARAFAN ......... TANK 05\n03 JUN  ALL APPOINTMENTS CANCELLED.\n\nTODAY   ONE GENTLEMAN, WORKS NIGHTS.\n        TANK 06 IS WARM.\n        HE IS AT THE DESK.' },
];

export class GameApp {
  private pipeline: PS1Pipeline;
  private audio: AudioEngine;
  private voice: RadioVoiceEngine;
  private voiceAudio: VoiceAudioManager;
  private haunts!: VoiceHaunts;
  /** Just behind it. */
  private readonly r2Door = new THREE.Vector3(2.2, BLUE_SHAFT_BOTTOM_Y + 1.2, -110.2);
  /** Somebody on the talk indicator who is not in the lobby. */
  private phantom = { slot: 0, until: 0 };
  private net: NetworkManager;
  private input: InputManager;
  private ui: UIManager;
  private touch: TouchControls;
  private store = new GameStateStore();
  private violetHuskHits = 0;

  // Sprint stamina (breath): sprinting is limited, walking is the default pace.
  private stamina = 1;
  private staminaRegenDelay = 0;
  private staminaExhausted = false;

  private camera: THREE.PerspectiveCamera;
  private fpRig: FirstPersonRig;
  private hubScene: HubScene;
  private blueWorld: BlueTestWorld;
  private greenWorld: GreenTestWorld;
  private _violetWorld: VioletTestWorld | null = null;
  private get violetWorld(): VioletTestWorld {
    if (!this._violetWorld) this._violetWorld = this.createVioletWorld();
    return this._violetWorld;
  }
  private set violetWorld(v: VioletTestWorld) {
    this._violetWorld = v;
  }

  private activeArea: Area = 'hub';
  private greenZone: GreenZone = 'exterior';
  private violetZone: VioletZone = 'street';
  private violetElevSeq: VioletElevatorSequence | null = null;
  private violetEpilogueSeq: VioletEpilogueSequence | null = null;
  private pendingVioletSnapshot: VioletWorldSnapshot | null = null;
  private violetSnapshotAccum = 0;
  private pendingYellowSnapshot: YellowWorldSnapshot | null = null;
  private yellowSnapshotAccum = 0;
  private pendingRedSnapshot: RedWorldSnapshot | null = null;
  private redSnapshotAccum = 0;
  private monsterSyncAccum = 0;
  /** Seconds this player's ending finishes before the longest one in the lobby. */
  private endingSlack = 0;
  private violetStinkCoughCooldown = 0;
  private crouchToggled = false;
  private moveVelX = 0;
  private moveVelZ = 0;
  private recoilPitch = 0;
  private shakeSeed = 0;
  private wasGrounded = true;
  private secondLampPos = new THREE.Vector3();
  private secondLampDir = new THREE.Vector3();
  private lastPeerAliveMap = new Map<string, boolean>();
  private greenLadderSeq: GreenLadderSequence | null = null;
  private pendingGreenSnapshot: GreenWorldSnapshot | null = null;
  private greenSawClothesCue = false;
  private greenEnteredCellarCue = false;
  private greenSilentStairsCue = false;
  private greenUpstairsHallCue = false;
  private greenOnSilentStairs = false;
  private greenStealthDragAccum = 0;
  private inTitle = true;
  private hasDisc = false;
  private horror: HorrorAudio;
  private photos: PhotoSystem;
  private director: HorrorDirector;
  private coop: CoopLine;
  /** Hauled out a moment ago: nothing may take them again yet. */
  private actingRemote: string | null = null;
  private graceUntil = new Map<string, number>();
  private blueHall: BlueHall;
  private wetFeet: WetFeet;
  private thirteenth: ThirteenthFloor;
  private level: LevelWorld | null = null;
  private levelHost: LevelHost;
  /** Where the player goes when they have crawled back out. */
  private outside: { area: Area; level: LevelWorld | null } | null = null;
  private timesTaken = 0;
  /** Runs at the top of the next frame, so a level can end itself without pulling the floor out from under update(). */
  private pending: (() => void) | null = null;
  private blueCues = new Set<string>();

  private get soloCanonStageIndex(): number {
    return this.store.data.stage;
  }

  private get seenDread(): number {
    return Math.min(1, this.dreadLevel + this.director.dread);
  }

  // Multiplayer avatars, spectator mode & sync timers
  private remoteAvatars: Map<string, RemotePlayerAvatar> = new Map();
  private remoteMirrorSeq: RemoteMirrorSequence | null = null;
  private pendingBlueSnapshot: BlueWorldSnapshot | null = null;
  private localDead = false;
  private localExtracted = false;
  private spectating = false;
  private spectateReason: 'dead' | 'extracted' | null = null;
  private mpAutoRetryTimer = 0;
  private spectateTargetId: string | null = null;
  private mpRoundEnded = false;
  private lastSpeedRatio = 0;
  private mpHudAccum = 0;
  private giantPoseSyncAccum = 0;
  private gazePulseCooldown = 0;
  private knownLobbyPeers: Set<string> = new Set();

  // Player kinematic capsule
  private playerPos = new THREE.Vector3(0, 0, 1.55);
  private playerVelY = 0;
  private yaw = 0;
  private pitch = 0;
  private isGrounded = true;
  private crouchBlend = 0;
  private stepDistAccum = 0;
  private bobTime = 0;
  private underground = false;

  // Scripted canon Blue Test milestones (pared down for maximum dread & silence!)
  private tapeTimeSec = 0;
  private sawHoleCue = false;
  private enteredConcreteCue = false;
  private allDoorsDoneCue = false;
  private greenHush = 0;
  private blobWhisperText: string | null = null;
  private blobWhisperTimer = 0;
  private earlyReturnWarnCooldown = 0;
  private autoPullTriggered = false;
  private sawBendCue = false;
  private bendCueTimer = 0;
  private bendTwangPlayed = false;
  private sawWatchersCue = false;
  private giantSpawned = false;
  private extractionTriggered = false;

  // Dynamic analog horror shader & audio FX drivers
  private dreadLevel = 0;
  private glitchLevel = 0;
  private flashLevel = 0;
  private dropoutBlackTimer = 0;
  private heartbeatAccum = 0;
  private fireCooldown = 0;

  // Transitions & effects
  private shaftSeq: ShaftSequence | null = null;
  private greenShaftScareSeq: GreenShaftScareSequence | null = null;
  private climbRollOffset = 0;
  private mirrorPlaceSeq: MirrorPlaceSequence | null = null;
  private giantKillTimer = -1;
  private blueKillReason: 'giant_stare' | 'giant_close' | 'watchers' = 'giant_close';
  private fadeAlpha = 0;
  private fadeTarget = 0;
  private fadeDone: (() => void) | null = null;
  private shakeIntensity = 0;
  private pauseOpenedAt = 0;

  private clock = new THREE.Clock();
  private running = false;

  constructor(viewportEl: HTMLElement, uiRoot: HTMLElement) {
    const settings = settingsManager.get();
    this.pipeline = new PS1Pipeline(viewportEl, settings);
    this.audio = new AudioEngine(settings);
    this.voice = new RadioVoiceEngine(this.audio);
    this.voiceAudio = new VoiceAudioManager(this.audio, settings);
    this.horror = new HorrorAudio(this.audio);
    this.input = new InputManager(this.pipeline.renderer.domElement);

    this.net = new NetworkManager(this.voiceAudio, {
      onLobbyUpdated: (lobby) => this.handleLobbyUpdated(lobby),
      onPoseReceived: (pose) => this.handleRemotePose(pose),
      onHubMirrorSequence: (placerId, color) => this.handleHubMirrorSequence(placerId, color),
      onHubMirrorRejected: (reqColor, stageNum) => this.handleHubMirrorRejected(reqColor, stageNum),
      onEnterBlue: (crossingColor) => this.handleNetEnterBlue(crossingColor),
      onEnterGreen: (crossingColor) => this.handleNetEnterGreen(crossingColor),
      onEnterViolet: (crossingColor) => this.handleNetEnterViolet(crossingColor),
      onEnterLevel: (area) => this.handleNetEnterLevel(area),
      onLevelAction: (payload) => this.handleNetLevelAction(payload),
      onEnterHub: (lobby) => this.handleNetEnterHub(lobby),
      onRetryReturnSprint: (lobby) => this.handleNetRetryReturnSprint(lobby),
      onBlueAction: (payload) => this.handleNetBlueAction(payload),
      onBlueSnapshot: (snap) => this.handleNetBlueSnapshot(snap),
      onGreenAction: (payload) => this.handleNetGreenAction(payload),
      onGreenSnapshot: (snap) => this.handleNetGreenSnapshot(snap),
      onVioletAction: (payload) => this.handleNetVioletAction(payload),
      onVioletSnapshot: (snap) => this.handleNetVioletSnapshot(snap),
      onLevelStream: (from, data) => this.level?.onStream(from, data),
      onYellowSnapshot: (snap) => this.handleNetYellowSnapshot(snap),
      onRedSnapshot: (snap) => this.handleNetRedSnapshot(snap),
      onGreenMonsterSync: (sync) => {
        if (this.activeArea === 'green' && !this.net.isHost()) {
          this.greenWorld.applySyncState(sync);
        }
      },
      onVioletClimaxSync: (sync) => {
        if (this.activeArea === 'violet' && !this.net.isHost()) {
          this.violetWorld.applyClimaxSyncState(sync);
        }
      },
      onGiantEvent: (ev) => this.handleNetGiantEvent(ev),
      onGiantPose: (pos, yaw, headYaw, shotsHit) => {
        if (this.activeArea === 'blue' && !this.net.isHost()) {
          this.blueWorld.setRemoteGiantPose(pos, yaw, headYaw, shotsHit);
        }
      },
      onDirectorHaunt: (targetId, kind) => this.handleDirectorHaunt(targetId, kind),
      onCoop: (ev) => this.handleCoop(ev),
      onCameraFlash: (peerId, pos) => {
        const av = this.remoteAvatars.get(peerId);
        if (av && av.currentArea === this.activeArea && av.alive && !av.extracted) {
          av.triggerCameraFlash();
          this.audio.playOneShot('sfx_clasp', {
            volume: 0.44,
            rate: 1.85,
            position: new THREE.Vector3(pos[0], pos[1], pos[2]),
            refDistance: 5,
            maxDistance: 32,
          });
        }
      },
      onRemoteShot: (peerId, pos) => {
        const av = this.remoteAvatars.get(peerId);
        if (av && av.currentArea === this.activeArea && av.alive && !av.extracted) {
          av.triggerMuzzleFlash();
          this.audio.playGunshot(new THREE.Vector3(pos[0], pos[1], pos[2]));
        }
      },
      onPeerDisconnected: (peerId) => this.handlePeerDisconnected(peerId),
      onHostDisconnected: (reason) => this.handleHostDisconnected(reason),
      getBlueSnapshotForJoiner: () =>
        this.activeArea === 'blue' ? this.blueWorld.getSnapshot(this.tapeTimeSec) : undefined,
      getGreenSnapshotForJoiner: () =>
        this.activeArea === 'green' ? this.greenWorld.getSnapshot(this.tapeTimeSec) : undefined,
      getVioletSnapshotForJoiner: () =>
        this.activeArea === 'violet' ? this.violetWorld.getSnapshot(this.tapeTimeSec) : undefined,
      getYellowSnapshotForJoiner: () =>
        this.activeArea === 'yellow' && this.level instanceof YellowTestWorld
          ? this.level.getSnapshot(this.tapeTimeSec)
          : undefined,
      getRedSnapshotForJoiner: () =>
        this.activeArea === 'red' && this.level instanceof RedTestWorld
          ? this.level.getSnapshot(this.tapeTimeSec)
          : undefined,
    });

    this.camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.15, 650);
    this.fpRig = new FirstPersonRig(this.camera);

    this.ui = new UIManager(uiRoot, {
      onStartHub: () => {
        this.leaveLobbySilent();
        this.enterHub();
      },
      onStartBlueDirect: () => {
        this.leaveLobbySilent();
        this.enterBlueTest();
      },
      onStartGreenDirect: () => {
        this.leaveLobbySilent();
        this.enterGreenTest();
      },
      onStartVioletDirect: () => {
        this.leaveLobbySilent();
        this.enterVioletTest();
      },
      onStartYellowDirect: () => {
        this.leaveLobbySilent();
        this.enterLevel('yellow');
      },
      onStartRedDirect: () => {
        this.leaveLobbySilent();
        this.enterLevel('red');
      },
      onNewSubject: () => {
        this.leaveLobbySilent();
        this.store.beginAgain();
        this.photos.forget();
        this.enterHub();
      },
      getProgress: () => ({ stage: this.store.data.stage, endings: this.store.data.endings, started: this.store.data.started, coopStage: this.store.data.coopStage }),
      onHostLobby: (stage) => this.hostMultiplayerLobby(stage),
      onJoinLobby: (code) => this.joinMultiplayerLobby(code),
      onMicChoice: (allowed) => (this.voiceAudio.micAllowed = allowed),
      onCopyInviteLink: () => this.copyInviteLink(),
      onLeaveLobby: () => this.leaveLobbyToTitle(),
      onRetryReturnSprint: () => {
        this.clearMpAutoRetry();
        if (this.net.isOnline()) {
          if (this.net.isHost()) {
            this.net.hostRetryReturnSprint();
          }
        } else {
          this.retryReturnSprint();
        }
      },
      onResume: () => this.resumeGame(),
      onRequestLock: () => {
        this.audio.unlock();
        this.input.requestPointerLock();
      },
      onOpenPause: () => this.openPause(),
      onReturnToHub: () => {
        this.clearMpAutoRetry();
        if (this.net.isOnline()) {
          if (this.net.isHost()) {
            const advance = this.mpRoundEnded && this.hasAnySurvivorExtracted();
            this.net.hostReturnToHub(advance);
          }
        } else {
          this.fadeTo(() => this.enterHub());
        }
      },
      onReturnToTitle: () => this.leaveLobbyToTitle(),
      onCloseModal: () => this.resumeGame(),
      onClickSound: () => {
        this.audio.unlock();
        this.audio.playOneShot('sfx_switch', { volume: 0.28, rate: 1.05 });
      },
      onDiscoverDoc: (docId) => this.store.discoverDoc(docId),
    });
    this.touch = new TouchControls(uiRoot, this.input, {
      onPause: () => this.openPause(),
    });

    this.photos = new PhotoSystem(this.pipeline.renderer, this.horror, this.voice, uiRoot);
    this.director = new HorrorDirector(this.audio, this.horror, this.voice, {
      glitch: (n) => (this.glitchLevel = Math.max(this.glitchLevel, n)),
      shake: (n) => (this.shakeIntensity = Math.max(this.shakeIntensity, n)),
      blackout: (sec) => (this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, sec)),
      setLantern: (on) => this.fpRig.setLanternOn(on),
      onRequestHaunt: (kind) => this.net.requestDirectorHaunt(kind),
    });
    this.coop = new CoopLine(this.audio, this.horror, this.voice, {
      send: (ev) => this.net.sendCoop(ev),
      glitch: (n) => (this.glitchLevel = Math.max(this.glitchLevel, n)),
      shake: (n) => (this.shakeIntensity = Math.max(this.shakeIntensity, n)),
      blackout: (sec) => (this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, sec)),
      lampCut: (sec) => {
        if (!this.fpRig.lanternOn) return;
        this.fpRig.setLanternOn(false);
        this.audio.playOneShot('sfx_switch', { volume: 0.3, rate: 0.8 });
        window.setTimeout(() => {
          if (!this.spectating && !this.localDead && this.fpRig.equipped) this.fpRig.setLanternOn(true);
        }, sec * 1000);
      },
      whisper: (text, sec) => {
        this.blobWhisperText = text;
        this.blobWhisperTimer = sec;
      },
      onHauledOut: (pos) => this.hauledOut(pos),
      hint: () => this.ui.showToast(this.input.touchMode ? 'TUG · PULL THE CABLE' : 'T · PULL THE CABLE', 5),
      onGrace: (id) => {
        this.graceUntil.set(id, performance.now() + 6500);
        this.blueWorld.spareTarget(id);
      },
    });
    this.voice.busyWhile = () => this.remoteAnyoneTalking();
    this.haunts = new VoiceHaunts(this.audio, this.horror, this.voiceAudio, {
      send: (ev) => this.net.sendCoop(ev),
      phantom: (slot, sec) => (this.phantom = { slot, until: performance.now() + sec * 1000 }),
      loadPlan: () => this.store.data.haunts,
      savePlan: (plan) => {
        this.store.data.haunts = plan;
        this.store.save();
      },
    });
    const kit = {
      audio: this.audio,
      horror: this.horror,
      voice: this.voice,
      glitch: (n: number) => (this.glitchLevel = Math.max(this.glitchLevel, n)),
      shake: (n: number) => (this.shakeIntensity = Math.max(this.shakeIntensity, n)),
      dark: (sec: number) => (this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, sec)),
      lantern: (on: boolean) => this.fpRig.setLanternOn(on),
    };
    this.blueHall = new BlueHall(kit);
    this.wetFeet = new WetFeet(kit);
    this.thirteenth = new ThirteenthFloor(kit);
    this.levelHost = this.createLevelHost();

    this.hubScene = new HubScene({
      onTakeDisc: () => {
        this.equipHubDisc();
      },
      onCrossMirror: () => {
        if (this.mirrorPlaceSeq || this.remoteMirrorSeq) return;
        if (!this.hasDisc) {
          this.voice.line('hub_take_disc', true);
          return;
        }
        if (this.net.isOnline()) {
          this.net.requestMirrorActivation();
        } else {
          const req = getRequiredCanonColor(this.soloCanonStageIndex);
          if (this.store.data.discColor !== req) {
            this.handleHubMirrorRejected(req, this.soloCanonStageIndex + 1);
            return;
          }
          this.startMirrorPlacement(this.store.data.discColor);
        }
      },
      onInspectBoard: () => {
        const discovered = this.store.data.discoveredDocs
          .filter((id): id is keyof typeof DOCUMENTS => id in DOCUMENTS)
          .map((id) => ({ id, doc: DOCUMENTS[id] }));
        const photoItems = this.photos.photos.map((p) => ({
          area: p.area,
          url: p.prints[0],
          figure: p.figure,
        }));
        this.ui.showArchive(discovered, photoItems, this.photos.evidence, 3);
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
      },
      hasDisc: () => this.hasDisc,
      getDiscColor: () => this.store.data.discColor,
      voices: {
        say: (id, interrupt) => this.voice.line(id, interrupt),
        ring: (at) => void this.audio.playOneShot('sfx_phone', { volume: 0.75, position: at, refDistance: 1.6, maxDistance: 12, maxDuration: 2 }),
        pickUp: () => void this.audio.playOneShot('sfx_clasp', { volume: 0.4, rate: 1.3, maxDuration: 0.3 }),
        sting: (p) => {
          this.horror.stinger(p, 1.6);
          this.glitchLevel = Math.max(this.glitchLevel, 0.32);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.03);
        },
        blink: (sec) => (this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, sec)),
      },
    });

    this.blueWorld = this.createBlueWorld();
    this.greenWorld = this.createGreenWorld();
    // Lazy-build VioletTestWorld only when entering Violet so boot is instant and never builds twice!

    settingsManager.subscribe((s) => this.applySettings(s));
    this.applySettings(settingsManager.get());
    // Single-Escape pause flow: exiting pointer lock while playing opens Pause directly,
    // except during protected cinematics/endings where a click-to-resume banner handles re-lock.
    this.input.onPointerLockChange((locked) => {
      const mode = this.ui.getMode();
      if (locked) {
        this.ui.setPointerLockVisible(false);
        return;
      }
      if (mode === 'playing' && !this.inTitle) {
        if (this.canOpenPause()) {
          this.openPause();
        } else if (this.activeArea !== 'ending') {
          this.ui.setPointerLockVisible(true);
        }
      }
    });
    // Clicking the canvas while playing (e.g. if browser rejected an automatic lock request) re-acquires pointer lock
    this.pipeline.renderer.domElement.addEventListener('click', () => {
      if (this.ui.getMode() === 'playing' && !this.inTitle && !this.input.isPointerLocked && !this.input.touchMode) {
        this.audio.unlock();
        this.input.requestPointerLock();
      }
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.pipeline.resize(window.innerWidth, window.innerHeight);
    });

    const unlockOnce = () => {
      this.audio.unlock();
      if (this.inTitle) {
        this.startTitleAudio();
      }
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce);
    window.addEventListener('keydown', unlockOnce);

    // Expose debug/playtest helpers
    (window as unknown as Record<string, unknown>).__SEA_DEBUG__ = {
      app: () => this,
      enterBlue: () => this.enterBlueTest(),
      enterGreen: () => this.enterGreenTest(),
      enterViolet: () => this.enterVioletTest(),
      enterHub: () => this.enterHub(),
      enterYellow: () => this.enterLevel('yellow'),
      enterRed: () => this.enterLevel('red'),
      enterInside: () => this.enterInside(),
      enterEnding: (id: EndingId) => this.enterEnding(id),
      setStage: (n: number) => {
        this.store.data.stage = n;
        this.store.save();
      },
      level: () => this.level,
      act: (a: string) => this.level?.apply(a),
      director: () => this.director,
      look: (yaw: number, pitch = 0) => { this.yaw = yaw; this.pitch = pitch; },
      tp: (x: number, y: number, z: number) => this.playerPos.set(x, y, z),
      shoot: () => { this.photos.raised = 1; this.takePhoto(); },
      hub: () => this.hubScene,
      store: () => this.store.data,
      photos: () => this.photos,
      voice: () => this.voice,
      gotoVioletLobby: () => {
        this.enterVioletTest();
        this.violetWorld.applyAction('wipe_dirty_car');
        this.violetWorld.enteredCleanCar = true;
        this.violetWorld.dashboardInspected = true;
        this.violetWorld.applyAction('escort_arrived');
        this.violetWorld.applyAction('escort_cut_tether');
        this.violetWorld.applyAction('exit_clean_car_wireless');
        this.violetZone = 'lobby';
        this.playerPos.set(-3.2, VIOLET_LOBBY_Y, -26.2);
        this.yaw = -0.35;
        this.pitch = -0.04;
      },
      gotoVioletF114: () => {
        this.enterVioletTest();
        this.violetWorld.enteredCleanCar = true;
        this.violetWorld.applyAction('escort_arrived');
        this.violetWorld.applyAction('escort_cut_tether');
        this.violetWorld.applyAction('exit_clean_car_wireless');
        this.violetWorld.applyAction('lobby_pc_lockout');
        this.violetWorld.applyAction('elevator_go_114');
        this.violetZone = 'floor114';
        this.playerPos.set(-4.5, VIOLET_F114_Y, -31.2);
        this.yaw = Math.PI + 0.35;
        this.pitch = -0.04;
      },
      gotoVioletF74: () => {
        this.enterVioletTest();
        this.violetWorld.enteredCleanCar = true;
        this.violetWorld.applyAction('escort_arrived');
        this.violetWorld.applyAction('escort_cut_tether');
        this.violetWorld.applyAction('exit_clean_car_wireless');
        this.violetWorld.applyAction('view_f114_south');
        this.violetWorld.applyAction('view_f114_north');
        this.violetWorld.applyAction('elevator_go_74');
        this.violetZone = 'floor74';
        this.playerPos.set(-2.2, VIOLET_F74_Y, -22.8);
        this.yaw = -0.4;
        this.pitch = -0.04;
      },
      gotoVioletCapsules: () => {
        this.enterVioletTest();
        this.violetWorld.enteredCleanCar = true;
        this.violetWorld.applyAction('escort_arrived');
        this.violetWorld.applyAction('escort_cut_tether');
        this.violetWorld.applyAction('exit_clean_car_wireless');
        this.violetWorld.applyAction('elevator_go_74');
        this.violetWorld.applyAction('open_borisizki_door');
        this.violetWorld.applyAction('detonate_c4');
        this.violetZone = 'floor74';
        this.playerPos.set(0.0, VIOLET_F74_Y, -46.2);
        this.yaw = 0;
        this.pitch = -0.04;
      },
      gotoVioletClimax: () => {
        this.enterVioletTest();
        this.violetWorld.enteredCleanCar = true;
        this.violetWorld.applyAction('escort_arrived');
        this.violetWorld.applyAction('escort_cut_tether');
        this.violetWorld.applyAction('exit_clean_car_wireless');
        this.violetWorld.applyAction('watchers_rescued');
        this.violetWorld.binderTaken = true;
        this.violetWorld.applyAction('elevator_go_ground');
        this.violetZone = 'street';
        this.playerPos.set(0.0, 0, -18.5);
        this.yaw = Math.PI;
        this.pitch = 0.16;
        this.violetWorld.applyAction('expressway_bellow');
        this.glitchLevel = 0.18;
      },
      gotoGreenBunker: () => {
        if (this.activeArea !== 'green') this.enterGreenTest();
        this.greenWorld.applyAction('hatch_open');
        this.greenWorld.bunkerEntered = true;
        this.greenZone = 'bunker';
        this.underground = true;
        this.playerPos.set(20.5, GREEN_BUNKER_Y, -14.2);
        this.yaw = 0;
        this.pitch = -0.05;
        this.fpRig.setLanternOn(true);
      },
      gotoGreenStealth: () => {
        if (this.activeArea !== 'green') this.enterGreenTest();
        this.greenSawClothesCue = true;
        this.greenEnteredCellarCue = true;
        this.greenWorld.applyAction('hatch_open');
        this.greenWorld.bunkerEntered = true;
        this.greenWorld.applyAction('close_hatch_after_bunker');
        this.greenZone = 'cellar';
        this.underground = false;
        this.playerPos.set(18.0, -0.42, -3.2);
        this.yaw = 2.62; // facing South-West straight out the open cellar steps toward BOTH crawling Unclean!
        this.pitch = 0.08;
        this.fpRig.setLanternOn(false);
        this.greenWorld.applyAction('start_unclean_stealth');
        this.fpRig.setPistolDrawn(false);
      },
      gotoGreenHouse: () => {
        if (this.activeArea !== 'green') this.enterGreenTest();
        this.greenWorld.applyAction('complete_unclean_stealth');
        this.greenWorld.applyAction('kitchen_hatch_open');
        this.greenZone = 'house1';
        this.underground = false;
        this.playerPos.set(17.2, GREEN_HOUSE1_Y, -13.2);
        this.yaw = -0.7;
        this.pitch = -0.15;
        this.fpRig.setLanternOn(true);
      },
      gotoGreenWindow: () => {
        if (this.activeArea !== 'green') this.enterGreenTest();
        this.greenWorld.applyAction('complete_unclean_stealth');
        this.greenWorld.applyAction('kitchen_hatch_open');
        this.greenWorld.applyAction('open_master_door');
        this.greenWorld.applyAction('open_children_door');
        this.greenZone = 'house2';
        this.underground = false;
        this.playerPos.set(16.2, GREEN_HOUSE2_Y, -11.5);
        this.yaw = Math.PI * 0.5;
        this.pitch = -0.08;
        this.fpRig.setLanternOn(false);
      },
      setLook: (yaw: number, pitch = 0) => {
        this.yaw = yaw;
        this.pitch = pitch;
      },
      teleport: (x: number, y: number, z: number, yaw = 0, pitch = 0, isUnderground = false) => {
        this.underground = isUnderground;
        this.playerPos.set(x, y, z);
        this.yaw = yaw;
        this.pitch = pitch;
        this.fpRig.setLanternOn(isUnderground);
      },
      gotoCorridor: () => {
        this.underground = true;
        this.playerPos.set(0, BLUE_SHAFT_BOTTOM_Y, -93.5);
        this.yaw = 0;
        this.pitch = -0.02;
        this.fpRig.setLanternOn(true);
      },
      triggerReturnClimax: () => {
        this.underground = false;
        this.blueWorld.activateReturnSurfaceState();
        this.blueWorld.watchersRevealed = true;
        this.sawBendCue = true;
        this.sawWatchersCue = true;
        this.giantSpawned = true;
        this.playerPos.set(0, blueCanonTerrainHeight(0, -38), -38);
        this.blueWorld.spawnWatchingColossus(this.playerPos);
        this.fpRig.setPistolDrawn(true);
        // Facing -Z slightly east: frames BOTH the 37 Watchers in the foreground AND the distant mist-shrouded watching Giant!
        this.yaw = -0.26;
        this.pitch = 0.06;
      },
      triggerWatchersView: () => {
        this.underground = false;
        this.blueWorld.activateReturnSurfaceState();
        this.blueWorld.showWatchersImmediately();
        this.blueWorld.watchersRevealed = true;
        this.playerPos.set(0, blueCanonTerrainHeight(0, -38), -38);
        this.yaw = 0;
        this.pitch = 0.02;
      },
      fireShot: () => this.tryFirePistol(),
      getState: () => ({
        area: this.activeArea,
        mode: this.ui.getMode(),
        pos: this.playerPos.toArray(),
        yaw: this.yaw,
        pitch: this.pitch,
        underground: this.underground,
        dread: this.dreadLevel,
        glitch: this.glitchLevel,
        ammo: this.fpRig.ammo,
        pistolDrawn: this.fpRig.pistolDrawn,
        equipped: this.fpRig.equipped,
        discColor: this.store.data.discColor,
        missingDoors: this.blueWorld.getMissingBunkerDoorLabels(),
        giantShotsHit: this.blueWorld.giantShotsHit,
        greenZone: this.greenZone,
        violetZone: this.violetZone,
        violetFloor: this._violetWorld?.currentFloor ?? 1,
        dead: this.localDead,
        line: this.voice.current,
        objective: this.level
          ? this.level.objective
          : this.activeArea === 'violet'
            ? this.violetWorld.getCurrentObjectiveHint()
            : this.activeArea === 'green'
              ? this.greenWorld.getCurrentObjectiveHint(this.greenZone)
              : this.blueWorld.getCurrentObjectiveHint(this.underground),
      }),
    };
  }

  private createGreenWorld(): GreenTestWorld {
    return new GreenTestWorld({
      onHatchOpen: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.72, rate: 0.68, maxDuration: 1.5 });
        this.audio.playOneShot('sfx_cough', { volume: 0.62, rate: 1.0 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.018);
        this.glitchLevel = Math.max(this.glitchLevel, 0.28);
        this.voice.line('green_hatch_open', true);
      },
      onDescendBunker: () => this.startGreenLadder('bunker'),
      onTakeDiary: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.45, maxDuration: 0.5 });
        this.store.discoverDoc('green_jakulsiv_diary');
        this.readDocument(DOCUMENTS.green_jakulsiv_diary);
        this.voice.line('green_diary_taken', true);
      },
      onTakeClippings: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.45, maxDuration: 0.5 });
        this.store.discoverDoc('green_silver_feathers_clippings');
        this.readDocument(DOCUMENTS.green_silver_feathers_clippings);
        this.voice.line('green_clippings_taken', true);
      },
      onInspectRevolver: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 1.15, maxDuration: 0.35 });
        this.voice.line('green_revolver_leave', true);
      },
      onNeedEthernetFirst: () => {
        this.voice.line('green_wait_ethernet', true);
      },
      onNeedDocumentsFirst: () => {
        this.audio.playTouchKeyBeep(true);
        this.note('The book. The clippings. Not without them.');
      },
      onInspectEthernet: () => {
        const portPos = new THREE.Vector3(21.35, GREEN_BUNKER_Y + 1.26, -11.75);
        // Plastic faceplate snaps off the concrete wall + long wet viscous ooze rupture out of the socket!
        this.audio.playOneShot('sfx_clasp', { volume: 0.62, rate: 1.32, position: portPos, maxDuration: 0.35 });
        this.audio.playWetDrag(0.76, 3.2, portPos);
        this.horror.fleshCrunch(portPos, 0.95);
        this.horror.seepGrab(portPos, 0.80);
        window.setTimeout(() => {
          if (this.activeArea === 'green' && this.greenZone === 'bunker') {
            this.audio.playWetDrag(0.64, 2.0, portPos);
          }
        }, 1250);
        this.audio.playOneShot('sfx_cough', { volume: 0.56, rate: 0.96 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.42);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        this.voice.line(['green_ethernet_control', 'green_ethernet_subject', 'green_ethernet_ok'], true);
      },
      onTunnelFigureScare: () => {
        this.audio.playSubDrop(0.95, 2.0);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.58, lowpassHz: 2200, maxDuration: 0.4 });
        this.audio.playOneShot('sfx_whisper', { volume: 0.62, rate: 0.72, maxDuration: 2.8 });
        this.glitchLevel = 0.88;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.032);
        // Only run the forced look-up camera sequence for players actually down in the bunker,
        // spreading each player onto a distinct semicircle spot so teammates never stack or block the view!
        if (this.greenZone === 'bunker' && !this.spectating) {
          const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
          const total = Math.max(1, this.net.lobby?.players.length ?? 1);
          const spreadAngle = total > 1 ? ((slot - 1) / (total - 1) - 0.5) * 1.15 : 0;
          const standRadius = total > 1 ? 0.82 : 0.0;
          const footPos = new THREE.Vector3(
            20.5 + Math.sin(spreadAngle) * standRadius,
            GREEN_BUNKER_Y,
            -14.52 + Math.cos(spreadAngle) * standRadius * 0.65
          );
          // Aim directly up at the gripping horror peering down from the top rim of the shaft
          const rimTarget = new THREE.Vector3(20.5, -3.30, -14.55);
          const dx = rimTarget.x - footPos.x;
          const dy = rimTarget.y - (footPos.y + 1.56);
          const dz = rimTarget.z - footPos.z;
          const targetYaw = Math.atan2(-dx, -dz);
          const targetPitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(0.25, Math.hypot(dx, dz))), 0.95, 1.36);

          this.greenShaftScareSeq = {
            elapsed: 0,
            duration: 3.8,
            startPos: this.playerPos.clone(),
            footPos,
            startYaw: this.yaw,
            targetYaw,
            startPitch: this.pitch,
            targetPitch,
          };
          this.ui.setPrompt(null);
        }
        setTimeout(() => {
          if (this.activeArea !== 'green') return;
          this.dropoutBlackTimer = 0.14;
          this.glitchLevel = Math.max(this.glitchLevel, 0.78);
        }, 1450);
        this.voice.line(['green_tunnel_figure_ctrl', 'green_tunnel_figure_subj'], true);
      },
      onAscendBunker: () => {
        this.greenShaftScareSeq = null;
        this.startGreenLadder('cellar');
      },
      onUncleanStealthStart: () => {
        this.audio.playSubDrop(0.85, 2.2);
        this.audio.playWetDrag(0.55, 1.8);
        this.glitchLevel = Math.max(this.glitchLevel, 0.52);
        // Keep hands empty/lantern-ready during stealth so hiding in the dark is the clear instinct (revolver remains available via [R]).
        if (!this.spectating) {
          this.fpRig.resetAmmo();
          this.fpRig.setPistolDrawn(false);
        }
        this.voice.line('green_unclean_stealth', true);
      },
      onUncleanStealthWarning: () => {
        this.audio.playSubDrop(0.72, 1.2);
        this.glitchLevel = Math.max(this.glitchLevel, 0.65);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        this.voice.line('green_unclean_warn', true);
      },
      onUncleanAggroBellow: () => {
        this.audio.playUncleanBellow(3.4);
        this.audio.playSubDrop(1.0, 2.4);
        this.audio.playWetDrag(0.75, 2.2);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.048);
        this.glitchLevel = Math.max(this.glitchLevel, 0.85);
        this.voice.line('green_unclean_aggro', true);
      },
      onUncleanShotRecoil: () => {
        this.audio.playUncleanBellow(2.2);
        this.audio.playSubDrop(0.85, 1.8);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.036);
        this.glitchLevel = Math.max(this.glitchLevel, 0.62);
      },
      onUncleanKilledPlayer: () => {
        this.finishLocalGreenKill();
      },
      onShelterFace: (beat) => {
        if (this.spectating || this.activeArea !== 'green') return;
        if (beat === 'arrive') {
          this.audio.playWetDrag(0.7, 2.4);
          this.horror.holdBreath(14);
          this.voice.line('green_unclean_door', true);
          for (const t of [4200, 7600, 11000]) window.setTimeout(() => this.greenWorld.uncleanStealthActive && this.horror.breath(0, 1.3), t);
        } else if (beat === 'ghost') {
          this.voice.line('ghost_green_up');
        } else {
          this.horror.stinger(1.2, 1.6);
          this.audio.playUncleanBellow(1.6);
          this.glitchLevel = Math.max(this.glitchLevel, 0.6);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.05);
        }
      },
      onUncleanStealthComplete: () => {
        this.fpRig.setPistolDrawn(false);
        this.voice.line('green_unclean_clear', true);
      },
      onKitchenHatchLocked: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 0.85, maxDuration: 0.35 });
        this.voice.line(this.greenWorld.hatchClosedAfterBunker ? 'green_kitchen_wait' : 'green_kitchen_hatch_first', true);
      },
      onKitchenHatchClimb: (direction) => {
        this.audio.playOneShot('sfx_creak', { volume: 0.78, rate: 0.62, maxDuration: 1.6 });
        if (direction === 'up') {
          this.startGreenLadder('house1');
        } else {
          this.startGreenLadder('cellar');
        }
      },
      onInspectFridge: () => {
        this.audio.playOneShot('sfx_cough', { volume: 0.36, rate: 1.05 });
        this.voice.line('green_fridge_spoiled', true);
      },
      onLaptopOpen: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.42, rate: 1.1, maxDuration: 0.35 });
        this.audio.playFaithfulOSChime();
        this.glitchLevel = Math.max(this.glitchLevel, 0.32);
        this.voice.line('green_faithful_os', true);
      },
      onLaptopPowerOff: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.85 });
        this.voice.line('green_laptop_dead', true);
      },
      onLaptopStuckPull: () => {
        this.audio.playWetDrag(0.45, 0.8);
        this.voice.line('green_laptop_stuck', true);
      },
      onInspectNailedDoor: () => {
        this.audio.playOneShot('sfx_step_thud', { volume: 0.5, rate: 0.72 });
        this.voice.line('green_nailed_door', true);
      },
      onOpenMasterDoor: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.52, rate: 0.85, maxDuration: 1.2 });
        this.voice.line('green_master_room', true);
      },
      onInspectJewelry: () => {
        this.audio.playOneShot('sfx_cough', { volume: 0.48, rate: 1.0 });
        this.voice.line('green_jewelry_stink', true);
      },
      onOpenChildrenDoor: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.52, rate: 0.9, maxDuration: 1.2 });
        this.voice.line('green_kids_room', true);
      },
      onInspectDumbwaiter: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.42, rate: 0.72, maxDuration: 0.9 });
        this.voice.line('green_dumbwaiter', true);
      },
      onWipeWindowReveal300: () => {
        this.audio.playSubDrop(1.0, 2.2);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2200, maxDuration: 0.42 });
        this.audio.playOneShot('sfx_whisper', { volume: 0.34, rate: 0.66, lowpassHz: 1100 });
        this.glitchLevel = 0.34;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.018);
        this.voice.line(['green_window_city', 'green_window_subj', 'green_window_return'], true);
      },
      onGroaningVibration: () => {
        this.audio.playSubterraneanGroan(4.8);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.58, lowpassHz: 1900, maxDuration: 0.45 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.048);
        this.glitchLevel = Math.max(this.glitchLevel, 0.84);
        this.voice.line('green_groan_vibe', true);
      },
      onWallBlobMumble: (pos, muffled, whisperLine) => {
        this.horror.blobMumble(pos, 1.0, muffled);
        if (!muffled && whisperLine && !this.voice.busy && this.activeArea === 'green' && this.greenZone === 'bunker') {
          this.blobWhisperText = whisperLine;
          this.blobWhisperTimer = 3.2;
        }
      },
      onWallBlobScreech: (pos) => {
        this.horror.blobLightScreech(pos, 1.05);
        this.glitchLevel = Math.max(this.glitchLevel, 0.34);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.015);
        this.blobWhisperText = null;
        this.blobWhisperTimer = 0;
      },
      onLingerHouseCue: (stage) => {
        if (stage === 1) {
          // Heavy slow creaks rising on the "silent" wooden staircase
          const stairPos = new THREE.Vector3(22.8, 2.2, -17.0);
          this.audio.playOneShot('sfx_creak', { volume: 0.62, rate: 0.62, position: stairPos, maxDuration: 1.5 });
          window.setTimeout(() => {
            if (this.activeArea === 'green' && !this.localDead) {
              this.audio.playOneShot('sfx_step_thud', { volume: 0.54, rate: 0.68, position: new THREE.Vector3(22.2, 3.3, -15.6) });
            }
          }, 950);
          this.glitchLevel = Math.max(this.glitchLevel, 0.28);
        } else if (stage === 2) {
          // Soft insistent knocking at the upstairs bedroom door + VHS blink as crowd draws in
          this.horror.occludedKnock(new THREE.Vector3(19.8, 4.6, -11.9), 4, false);
          this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, 0.11);
          this.glitchLevel = Math.max(this.glitchLevel, 0.56);
        } else {
          // Downstairs nailed front door splinters and groans under pressure
          const doorPos = new THREE.Vector3(14.2, 1.4, -12.8);
          this.audio.playOneShot('sfx_slam', { volume: 0.78, rate: 0.64, position: doorPos });
          this.audio.playOneShot('sfx_creak', { volume: 0.72, rate: 0.52, position: doorPos, maxDuration: 1.8 });
          this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, 0.14);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.026);
          this.glitchLevel = Math.max(this.glitchLevel, 0.72);
        }
      },
      onCrowdBlinkStep: (nearestDist) => {
        const closeness = THREE.MathUtils.clamp(1 - (nearestDist - 1.8) / 16.0, 0, 1);
        this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, 0.07 + closeness * 0.04);
        this.glitchLevel = Math.max(this.glitchLevel, 0.34 + closeness * 0.42);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.20 + closeness * 0.30, lowpassHz: 1800, maxDuration: 0.14 });
        if (closeness > 0.32) {
          this.audio.playOneShot('sfx_whisper', { volume: 0.26 + closeness * 0.40, rate: 0.66, maxDuration: 1.4 });
        }
      },
      onCrowdCloseWarning: () => {
        this.audio.playOneShot('sfx_whisper', { volume: 0.52, rate: 0.62, maxDuration: 1.9 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.48);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.014);
      },
      onRiftWarning: (stage) => {
        if (stage === 'degrading') {
          this.audio.playOneShot('sfx_static_burst', { volume: 0.42, lowpassHz: 2100, maxDuration: 0.32 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.44);
        } else if (stage === 'cable_snap') {
          this.audio.playOneShot('sfx_wire_twang', { volume: 0.78, rate: 0.78 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.58);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        } else {
          this.horror.vacuumDrop(0.55);
          this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2400, maxDuration: 0.42 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.74);
        }
      },
      onGreenSignalLost: (reason, threatPos) => {
        this.finishLocalGreenSignalLost(reason, threatPos);
      },
      onReturnTooEarly: () => {
        this.audio.playTouchKeyBeep(true);
        this.note('Not yet. There is still the house. There is still what is under it.');
        if (!this.voice.busy) this.voice.line('green_return_early');
      },
      onReturnThroughRift: () => this.triggerGreenExtractionSequence(),
      onNetworkAction: (action) => {
        if (this.net.isOnline()) {
          this.net.sendGreenAction({ action });
        } else {
          this.greenWorld.applyAction(action);
        }
      },
    });
  }

  private createBlueWorld(): BlueTestWorld {
    return new BlueTestWorld({
      onDescendHole: () => this.startShaft('down'),
      // Locked doors & plugged handle: pure physical SFX, ZERO voice chatter!
      onLockedDoor: (label) => {
        this.blueHall.tried(label);
        this.audio.playOneShot('sfx_clasp', { volume: 0.42, lowpassHz: 1100, maxDuration: 0.42 });
      },
      onDoorL2Plugged: () => {
        this.blueHall.tried('L2');
        this.audio.playOneShot('sfx_step_thud', { volume: 0.36, rate: 0.78 });
      },
      onDoorR2Push: (count) => {
        const r2Pos = new THREE.Vector3(1.6, BLUE_SHAFT_BOTTOM_Y + 1.2, -110);
        this.audio.playOneShot('sfx_step_thud', { volume: 0.72, rate: 0.68, position: r2Pos });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.015);
        if (count === 1) {
          // Something alive breathes right behind the crack and violently yanks Door R-2 back shut!
          this.audio.playWetDrag(0.42, 0.55, r2Pos);
          this.audio.playOneShot('sfx_whisper', { volume: 0.44, rate: 0.68, lowpassHz: 1100, position: r2Pos, maxDuration: 0.65 });
          window.setTimeout(() => {
            if (this.activeArea === 'blue' && this.underground) {
              this.audio.playOneShot('sfx_slam', { volume: 0.72, rate: 0.94, position: r2Pos });
              this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
            }
          }, 360);
        } else if (count >= 2) {
          this.audio.playOneShot('sfx_creak', { volume: 0.62, rate: 0.74, maxDuration: 1.3, position: r2Pos });
          this.glitchLevel = Math.max(this.glitchLevel, 0.30);
        }
      },
      onR2HandTwitch: () => {
        const r2Pos = new THREE.Vector3(2.2, BLUE_SHAFT_BOTTOM_Y + 0.4, -110.2);
        this.audio.playWetDrag(0.54, 0.95, r2Pos);
        this.audio.playOneShot('sfx_whisper', { volume: 0.42, rate: 0.72, lowpassHz: 1300, position: r2Pos });
        this.glitchLevel = Math.max(this.glitchLevel, 0.58);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.018);
      },
      onR2BlinkLunge: () => {
        // Pitch-black blink frame -> crouched pale Watcher snaps inches behind Door R-2 & arm lunges out!
        const r2Pos = new THREE.Vector3(1.85, BLUE_SHAFT_BOTTOM_Y + 1.1, -110.1);
        this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, 0.11);
        this.horror.fleshCrunch(r2Pos, 0.95);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.72, lowpassHz: 2600, maxDuration: 0.24 });
        this.audio.playOneShot('sfx_whisper', { volume: 0.76, rate: 0.56, lowpassHz: 1200, position: r2Pos, maxDuration: 0.9 });
        this.audio.playSubDrop(0.88, 1.1);
        this.glitchLevel = 0.96;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.042);
      },
      onR2HandYankedAndSlam: () => {
        const r2Pos = new THREE.Vector3(2.0, BLUE_SHAFT_BOTTOM_Y + 0.9, -110.2);
        this.audio.playWetDrag(0.92, 0.52, r2Pos);
        this.horror.fleshCrunch(r2Pos, 1.0);
        this.audio.playSubDrop(0.98, 1.45);
        this.glitchLevel = 0.98;
        this.flashLevel = 0.24;
        this.shakeIntensity = 0.048;
        const allDone = this.blueWorld.areAllBunkerDoorsExplored();
        if (allDone) {
          this.allDoorsDoneCue = true;
        }
        setTimeout(() => {
          if (this.activeArea !== 'blue') return;
          this.audio.playOneShot('sfx_slam', { volume: 0.96, rate: 0.86, position: r2Pos });
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.056);
          this.glitchLevel = 0.94;
          // Three frantic muffled thumps pounding from INSIDE steel Door R-2 right after the slam!
          this.horror.occludedKnock(new THREE.Vector3(1.6, BLUE_SHAFT_BOTTOM_Y + 1.25, -110.0), 3, true);
          this.voice.line(allDone ? 'blue_r2_hand' : 'blue_r2_hand_more_doors', true);
        }, 290);
      },
      onDoorL3Open: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.54, maxDuration: 1.3 });
        if (this.underground) {
          this.glitchLevel = Math.max(this.glitchLevel, 0.25);
        }
        this.voice.line('blue_l3_melted', true);
      },
      onL3SludgeStep: () => {
        this.audio.playWetDrag(0.32, 0.48, this.playerPos);
      },
      onL3SludgeHeave: () => {
        const wallPos = new THREE.Vector3(-5.2, BLUE_SHAFT_BOTTOM_Y + 1.3, -120.0);
        this.audio.playWetDrag(0.82, 1.85, wallPos);
        this.audio.playSubDrop(0.76, 1.4);
        this.horror.seepGrab(wallPos, 0.72);
        this.audio.playOneShot('sfx_whisper', { volume: 0.42, rate: 0.54, lowpassHz: 850, position: wallPos, maxDuration: 1.6 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.024);
        this.glitchLevel = Math.max(this.glitchLevel, 0.56);
      },
      onDoorL1Unlock: () => {
        // Pure eerie immersion: broken key snaps, door creaks, subject coughs from the stench — zero Control chatter!
        this.audio.playOneShot('sfx_clasp', { volume: 0.48, maxDuration: 0.8 });
        setTimeout(() => {
          this.audio.playOneShot('sfx_creak', { volume: 0.56, maxDuration: 1.4 });
          this.audio.playOneShot('sfx_cough', { volume: 0.62 });
        }, 350);
      },
      onDoorL1Resist: (attempt) => {
        if (attempt === 1) {
          this.audio.playOneShot('sfx_step_thud', { volume: 0.78, rate: 0.65 });
          this.audio.playOneShot('sfx_creak', { volume: 0.48, rate: 0.72, maxDuration: 0.7 });
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.025);
          this.glitchLevel = Math.max(this.glitchLevel, 0.52);
        } else {
          this.audio.playOneShot('sfx_creak', { volume: 0.68, rate: 0.85, maxDuration: 1.0 });
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        }
      },
      onDoorL1SlamBehind: () => {
        this.audio.playOneShot('sfx_slam', { volume: 0.86, rate: 0.92 });
        this.audio.playSubDrop(0.75, 1.1);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.036);
        this.glitchLevel = Math.max(this.glitchLevel, 0.62);
      },
      onDoor7ScareSilence: () => {
        // Sudden dead silence as fluorescent hum dies right before the 3 knocks
        this.voice.clear();
        this.audio.setLoopVolume('bunker_fluorescent', 0.0001, 0.12);
        this.audio.playOneShot('sfx_switch', { volume: 0.28, rate: 0.75 });
      },
      onDoor7ScareKnock: (knockNum, pos) => {
        // Three slow, heavy knocks from inches behind Door 07
        this.audio.playOneShot('sfx_step_thud', {
          volume: 0.72 + knockNum * 0.08,
          rate: 0.56 - knockNum * 0.03,
          lowpassHz: 750,
          position: pos,
        });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.012 + knockNum * 0.004);
      },
      onDoor7ScareReveal: () => {
        // Door 07 eases open revealing the motionless achromatic silhouette inches away
        this.audio.playOneShot('sfx_creak', { volume: 0.62, rate: 0.66, maxDuration: 1.5 });
        this.audio.playOneShot('sfx_whisper', { volume: 0.42, rate: 0.65, lowpassHz: 1100 });
        this.audio.playSubDrop(0.88, 1.5);
        this.glitchLevel = Math.max(this.glitchLevel, 0.75);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.018);
      },
      onDoor7ScareSlam: () => {
        // Violent steel slam + wet dark sludge seeping out under the threshold!
        this.audio.playOneShot('sfx_slam', { volume: 0.96, rate: 0.84 });
        this.audio.playWetDrag(0.62, 1.35);
        this.audio.playSubDrop(1.0, 1.7);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.056);
        this.glitchLevel = 1.0;
        this.flashLevel = 0.34;
      },
      onCorridorLampBlow: (pos, isLast) => {
        // Cascading fluorescent tube blowouts from Door 07 back toward the dirt tunnel!
        this.audio.playOneShot('sfx_switch', { volume: 0.65, rate: 1.35, position: pos });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.36, lowpassHz: 2400, maxDuration: 0.16, position: pos });
        this.glitchLevel = Math.max(this.glitchLevel, 0.42);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.014);

        if (isLast) {
          const allDone = this.blueWorld.areAllBunkerDoorsExplored();
          if (allDone) {
            this.allDoorsDoneCue = true;
            this.voice.line('blue_door7_blackout_retreat', true);
          } else {
            this.voice.line('blue_door7_blackout_more', true);
          }
        }
      },
      onTryReturnTooEarly: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 0.85, lowpassHz: 1000, maxDuration: 0.35 });
        if (this.earlyReturnWarnCooldown <= 0) {
          this.earlyReturnWarnCooldown = 10.0;
          this.voice.line('blue_doors_incomplete', true);
        }
      },
      onTakeClipping: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.26, rate: 0.8 });
        this.ui.showDocument(DOCUMENTS.blue_clipping);
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
      },
      onApproachBookTriggerScreech: () => {
        this.voice.clear();
        this.shakeIntensity = 0.042;
        this.glitchLevel = 1.0;
        this.flashLevel = 0.25;
        this.audio.playSubDrop(0.85, 1.6);
        this.audio.playOneShot('sfx_screech', {
          volume: 0.86,
          rate: 1.28,
          highpassHz: 420,
          maxDuration: 3.5,
        });
        setTimeout(() => {
          if (this.activeArea !== 'blue') return;
          this.audio.playOneShot('sfx_creak', { volume: 0.58, rate: 0.62, maxDuration: 2.8 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.55);
          this.voice.line(['blue_screech_subject', 'blue_screech_control'], true);
        }, 3550);
      },
      onDoor7Spotted: () => {
        this.audio.playSubDrop(0.72, 1.5);
        this.audio.playOneShot('sfx_whisper', { volume: 0.26, rate: 0.72, lowpassHz: 1200 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.65);
      },
      onDoor7SawAndClosed: () => {
        // Pure silent horror on Door 07 close -> muffled thump from Door R-2 draws your eyes right to it!
        setTimeout(() => {
          if (this.activeArea !== 'blue') return;
          this.audio.playOneShot('sfx_step_thud', {
            volume: 0.68,
            rate: 0.58,
            position: new THREE.Vector3(1.5, BLUE_SHAFT_BOTTOM_Y + 1.2, -110),
          });
        }, 700);
      },
      onGiantUnseenAdvance: (distToPlayer) => {
        // Heavy distant earth-shudder behind your back while you aren't looking!
        const prox = THREE.MathUtils.clamp(1.0 - distToPlayer / 110.0, 0.2, 1.0);
        this.audio.playSubDrop(0.55 + prox * 0.4, 1.6);
        this.audio.playWetDrag(0.25 + prox * 0.35, 1.1);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.012 + prox * 0.02);
        this.glitchLevel = Math.max(this.glitchLevel, 0.28 + prox * 0.35);
        if (this.net.isHost()) {
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantEvent({
            kind: 'unseen_advance',
            pos: g.pos,
            yaw: g.yaw,
            headYaw: g.headYaw,
            dist: distToPlayer,
            shotsHit: g.shotsHit,
          });
        }
      },
      onGiantStareDropout: (distToPlayer) => {
        // Authentic analog-horror 0.28s VHS black tape dropout -> giant silently snaps closer!
        this.dropoutBlackTimer = 0.28;
        this.glitchLevel = 1.0;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.045);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.75, lowpassHz: 2600, maxDuration: 0.32 });
        this.audio.playSubDrop(1.0, 1.8);
        if (distToPlayer < 45) {
          this.audio.playOneShot('sfx_whisper', { volume: 0.36, rate: 0.62, lowpassHz: 950 });
        }
        if (this.net.isHost()) {
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantEvent({
            kind: 'stare_dropout',
            pos: g.pos,
            yaw: g.yaw,
            headYaw: g.headYaw,
            dist: distToPlayer,
            shotsHit: g.shotsHit,
          });
        }
      },
      onGiantLoomClose: () => {
        this.voice.line('blue_giant_overhead', true);
        if (this.net.isHost()) {
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantEvent({
            kind: 'loom_close',
            pos: g.pos,
            yaw: g.yaw,
            headYaw: g.headYaw,
            shotsHit: g.shotsHit,
          });
        }
      },
      onGiantShotHit: () => {
        this.audio.playWetDrag(0.72, 0.9);
        this.audio.playSubDrop(0.92, 1.35);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.026);
        this.glitchLevel = Math.max(this.glitchLevel, 0.65);
      },
      onGiantSnapKill: (targetId?: string, reason: 'giant_stare' | 'giant_close' = 'giant_close') => {
        const isLocalTarget = !this.net.isOnline() || !targetId || targetId === this.net.myId;
        if (this.net.isHost() && targetId) {
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantEvent({
            kind: 'snap_kill',
            pos: g.pos,
            yaw: g.yaw,
            headYaw: g.headYaw,
            shotsHit: g.shotsHit,
            targetId,
            killReason: reason,
          });
          if (!isLocalTarget) {
            this.checkMultiplayerRoundEnd();
            return;
          }
        }
        if (!isLocalTarget) return;
        this.beginLocalGiantSnapKill(reason);
      },
      onWatchersKill: (targetId, watcherPos) => {
        const isLocalTarget = !this.net.isOnline() || !targetId || targetId === this.net.myId;
        if (this.net.isHost() && targetId) {
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantEvent({
            kind: 'snap_kill',
            pos: g.pos,
            yaw: g.yaw,
            headYaw: g.headYaw,
            shotsHit: g.shotsHit,
            targetId,
            killReason: 'watchers',
            watcherPos: [watcherPos.x, watcherPos.y, watcherPos.z],
          });
          if (!isLocalTarget) {
            this.checkMultiplayerRoundEnd();
            return;
          }
        }
        if (!isLocalTarget) return;
        if (this.giantKillTimer >= 0 || this.extractionTriggered || this.localExtracted || this.localDead || this.graced()) return;
        // Whip camera straight toward the pale Watcher inches in front of you before SIGNAL LOST!
        const dx = watcherPos.x - this.playerPos.x;
        const dy = watcherPos.y - (this.playerPos.y + 1.56);
        const dz = watcherPos.z - this.playerPos.z;
        this.yaw = Math.atan2(-dx, -dz);
        this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(0.25, Math.hypot(dx, dz))), -0.35, 0.45);
        this.audio.playOneShot('sfx_whisper', { volume: 0.88, rate: 0.56, maxDuration: 1.5 });
        this.beginLocalGiantSnapKill('watchers');
      },
      onReturnThroughRift: () => this.triggerExtractionSequence(),
      onNetworkAction: (action) => {
        if (this.net.isOnline()) {
          this.net.sendBlueAction({ action });
        } else {
          this.handleNetBlueAction({ action, actorId: this.net.myId });
        }
      },
    });
  }

  private beginLocalGiantSnapKill(reason: 'giant_stare' | 'giant_close' | 'watchers' = 'giant_close'): void {
    if (this.giantKillTimer >= 0 || this.extractionTriggered || this.localExtracted || this.localDead || this.graced()) return;
    this.blueKillReason = reason;
    this.localDead = true;
    this.giantKillTimer = 0;
    this.voice.clear();
    this.dropoutBlackTimer = reason === 'watchers' ? 0.14 : 0.30;
    this.glitchLevel = 1.0;
    this.flashLevel = 0.32;
    this.shakeIntensity = 0.055;
    if (reason !== 'watchers') {
      this.pitch = 0.04;
    }
    this.audio.playOneShot('sfx_static_burst', { volume: 0.92, lowpassHz: 2800, maxDuration: 0.42 });
    this.audio.playSubDrop(1.0, 2.0);
    setTimeout(() => {
      if (this.activeArea !== 'blue' || this.giantKillTimer < 0) return;
      this.audio.playOneShot('sfx_whisper', { volume: 0.55, rate: 0.54, lowpassHz: 900 });
      this.audio.playSubDrop(1.0, 1.5);
    }, 320);
  }

  private triggerExtractionSequence(): void {
    if (this.extractionTriggered || this.giantKillTimer >= 0 || this.localDead) return;
    this.extractionTriggered = true;
    this.localExtracted = true;
    this.voice.clear();
    this.audio.playOneShot('sfx_static_burst', { volume: 0.65, lowpassHz: 2400, maxDuration: 0.55 });
    this.audio.playSubDrop(0.95, 1.8);
    this.glitchLevel = 1.0;
    this.flashLevel = 0.45;

    if (this.net.isOnline()) {
      this.markLocalLobbyStatusOptimistic('extracted');
      this.net.sendBlueAction({ action: 'player_extracted' });
      // If teammates are still alive and running, spectate their live feeds until the whole squad extracts or falls
      const remainingRunners = this.getAliveUnextractedPeerIds();
      if (remainingRunners.length > 0) {
        this.enterSpectatorMode('extracted');
        this.ui.showToast('YOU ARE OUT. THEY ARE NOT.');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    this.comeHome('blue');
  }

  private sayRetry(id: string): void {
    this.voice.line(this.timesTaken === 1 ? ['inside_out', id] : id, true);
  }

  private retryReturnSprint(): void {
    this.coop.reset(this.activeArea);
    this.clearMpAutoRetry();
    this.spectateTargetId = null;
    if (this.level && (this.activeArea === 'yellow' || this.activeArea === 'red')) {
      this.localDead = false;
      this.localExtracted = false;
      this.spectating = false;
      this.spectateReason = null;
      this.mpRoundEnded = false;
      this.extractionTriggered = false;
      this.fpRig.setEquipped(true);
      this.ui.setSpectatorBanner(null);
      this.ui.showPlaying();
      this.glitchLevel = 0.5;
      this.startLevelLoops(this.activeArea);
      this.level.retry();
      this.input.requestPointerLock();
      return;
    }
    if (this.activeArea === 'green') {
      this.localDead = false;
      this.localExtracted = false;
      this.extractionTriggered = false;
      this.spectating = false;
      this.spectateReason = null;
      this.mpRoundEnded = false;
      this.greenLadderSeq = null;
      this.greenShaftScareSeq = null;
      this.climbRollOffset = 0;
      this.blobWhisperText = null;
      this.blobWhisperTimer = 0;
      this.fpRig.setEquipped(true);

      const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
      const total = Math.max(1, this.net.lobby?.players.length ?? 1);
      const xSpread = total > 1 ? ((slot - 1) / (total - 1) - 0.5) * 0.9 : 0;

      if (this.greenWorld.windowWiped) {
        // Post-window lingering / Signal Lost retry: spawn right at cellar steps heading out for the final sprint!
        this.greenZone = 'cellar';
        this.underground = false;
        this.greenWorld.resetWindowEscapeForRetry();
        this.playerPos.set(18.0 + xSpread, GREEN_CELLAR_Y + 0.55, -5.6);
        this.yaw = Math.PI;
        this.pitch = 0.06;
        this.fpRig.setLanternOn(true);
        this.fpRig.setPistolDrawn(false);
        this.dreadLevel = 0.68;
        this.glitchLevel = 0.42;
        this.ui.setSpectatorBanner(null);
        this.ui.showPlaying();
        this.startGreenLoops();
        this.audio.playOneShot('sfx_static_burst', { volume: 0.42, lowpassHz: 2000, maxDuration: 0.28 });
        this.voice.line('green_window_return', true);
        this.input.requestPointerLock();
        return;
      }

      this.greenZone = 'cellar';
      this.underground = false;
      this.greenWorld.resetUncleanStealthForRetry();
      this.playerPos.set(18.0 + xSpread, GREEN_CELLAR_Y, -6.2);
      this.yaw = Math.PI;
      this.pitch = 0.06;
      this.fpRig.resetAmmo();
      this.fpRig.setLanternOn(false);
      this.fpRig.setPistolDrawn(false);
      this.dreadLevel = 0.62;
      this.glitchLevel = 0.35;
      this.ui.setSpectatorBanner(null);
      this.ui.showPlaying();
      this.startGreenLoops();
      this.audio.playWetDrag(0.5, 1.4);
      this.sayRetry('green_stealth_retry');
      this.input.requestPointerLock();
      return;
    }
    if (this.activeArea === 'violet') {
      this.localDead = false;
      this.localExtracted = false;
      this.extractionTriggered = false;
      this.violetHuskHits = 0;
      this.spectating = false;
      this.spectateReason = null;
      this.mpRoundEnded = false;
      this.violetEpilogueSeq = null;
      this.violetElevSeq = null;
      this.violetZone = 'street';
      this.violetWorld.climaxKilledPlayer = false;
      this.fpRig.setEquipped(true);
      this.ui.setSpectatorBanner(null);
      this.fpRig.resetAmmo();
      this.ui.showPlaying();
      this.startVioletLoops();
      const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
      const total = Math.max(1, this.net.lobby?.players.length ?? 1);
      const xSpread = total > 1 ? ((slot - 1) / (total - 1) - 0.5) * 1.6 : 0;
      // Only trigger expressway sprint retry if already in the climax — Blank City death must NOT skip the level!
      if (this.violetWorld.climaxActive) {
        this.violetWorld.resetForExpresswaySprintRetry();
        this.playerPos.set(xSpread, 0, -18.5);
        this.yaw = Math.PI;
        this.pitch = 0.06;
        this.fpRig.setPistolDrawn(false);
        this.fpRig.setLanternOn(true);
        this.dreadLevel = 0.6;
        this.glitchLevel = 0.35;
        this.sayRetry('violet_sprint_retry');
      } else if (this.violetWorld.topFloor.active) {
        // Still up there, behind the lift, and it still has not found you
        this.violetWorld.topFloor.retry();
        this.violetWorld.setElevatorBoarding(null);
        this.violetWorld.setElevatorDoorsTarget(114, 0);
        this.violetWorld.currentFloor = 114;
        this.violetZone = 'floor114';
        this.playerPos.set(xSpread, VIOLET_F114_Y, -41.8);
        this.yaw = Math.PI / 2;
        this.pitch = 0;
        this.fpRig.setPistolDrawn(false);
        this.fpRig.setLanternOn(true);
        this.dreadLevel = 0.6;
        this.glitchLevel = 0.35;
      } else {
        this.playerPos.set(xSpread * 0.5, 0, 56.0);
        this.yaw = 0;
        this.pitch = 0;
        this.fpRig.setPistolDrawn(false);
        this.fpRig.setLanternOn(true);
        this.dreadLevel = 0.25;
        this.glitchLevel = 0.35;
      }
      this.input.requestPointerLock();
      return;
    }

    const crossingColor = this.net.lobby?.crossingColor ?? this.store.data.discColor;
    this.enterBlueTest(crossingColor, true);
    this.underground = false;
    this.blueWorld.activateReturnSurfaceState();
    this.blueWorld.showWatchersImmediately();
    this.blueWorld.watchersRevealed = true;
    this.sawHoleCue = true;
    this.enteredConcreteCue = true;
    this.allDoorsDoneCue = true;
    this.autoPullTriggered = true;
    this.sawBendCue = true;
    this.bendCueTimer = 5;
    this.bendTwangPlayed = true;
    this.sawWatchersCue = true;
    this.giantSpawned = true;

    const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
    const xOff = (slot - 1 - ((this.net.lobby?.players.length ?? 1) - 1) * 0.5) * 1.4;
    this.playerPos.set(xOff, blueCanonTerrainHeight(xOff, -38), -38);
    // Stage Giant cleanly at (24, -112) behind the bend on ALL peers so it NEVER starts on the portal!
    this.blueWorld.stageReturnAmbushBehindPlayer(this.playerPos);
    if (!this.net.isOnline() || this.net.isHost()) {
      this.blueWorld.spawnWatchingColossus(this.playerPos);
      if (this.net.isHost()) {
        const g = this.blueWorld.getGiantSyncState();
        this.net.hostBroadcastGiantEvent({
          kind: 'spawn',
          pos: g.pos,
          yaw: g.yaw,
          headYaw: g.headYaw,
          shotsHit: g.shotsHit,
        });
      }
    }
    this.fpRig.resetAmmo();
    this.fpRig.setPistolDrawn(true);
    this.audio.playOneShot('sfx_clasp', { volume: 0.44, rate: 1.48, maxDuration: 0.25 });
    this.yaw = Math.PI; // facing south (+Z) toward the mirror rift so you can run or glance back
    this.pitch = 0.02;
    this.sayRetry('blue_sprint_retry');
  }

  private tryFirePistol(): void {
    if (this.level) {
      if (this.spectating || this.fireCooldown > 0 || !this.fpRig.pistolDrawn || this.level.locked) return;
      if (this.fpRig.ammo <= 0) {
        this.fireCooldown = 0.25;
        this.audio.playDryClick();
        return;
      }
      if (!this.fpRig.firePistol()) return;
      this.fireCooldown = 0.42;
      this.audio.playGunshot();
      this.recoilPitch = Math.min(0.11, this.recoilPitch + 0.052);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.028);
      this.flashLevel = 0.22;
      if (this.net.isOnline()) {
        this.net.sendRemoteShot([this.playerPos.x, this.playerPos.y + 1.3, this.playerPos.z]);
      }
      if (this.level.fire(this.camera)) {
        this.audio.playSubDrop(0.95, 1.5);
        this.glitchLevel = Math.max(this.glitchLevel, 0.8);
      }
      return;
    }
    if (this.activeArea === 'violet') {
      if (
        this.violetWorld.insideCleanCar ||
        this.violetEpilogueSeq ||
        this.violetElevSeq ||
        this.spectating ||
        this.fireCooldown > 0
      ) {
        return;
      }
      if (!this.fpRig.pistolDrawn) return;
      if (this.fpRig.ammo <= 0) {
        this.fireCooldown = 0.25;
        this.audio.playDryClick();
        return;
      }
      if (this.fpRig.firePistol()) {
        this.fireCooldown = 0.32;
        this.audio.playGunshot();
        this.recoilPitch = Math.min(0.11, this.recoilPitch + 0.048);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.026);
        this.flashLevel = 0.22;
        this.glitchLevel = Math.max(this.glitchLevel, 0.44);

        const at: [number, number, number] = [this.playerPos.x, this.playerPos.y, this.playerPos.z];
        if (this.net.isOnline()) this.net.sendRemoteShot([at[0], at[1] + 1.3, at[2]]);
        // There is nothing out here to hit. There is something out here to hear it.
        if (this.violetWorld.climaxActive || this.violetWorld.topFloor.active) this.makeFinaleNoise(at);
      }
      return;
    }
    if (this.activeArea === 'green') {
      if (this.greenLadderSeq || this.greenShaftScareSeq || this.spectating || this.fireCooldown > 0) {
        return;
      }
      if (!this.fpRig.pistolDrawn) return;
      if (this.fpRig.ammo <= 0) {
        this.fireCooldown = 0.25;
        this.audio.playDryClick();
        return;
      }
      if (this.fpRig.firePistol()) {
        this.fireCooldown = 0.34;
        this.audio.playGunshot();
        this.recoilPitch = Math.min(0.11, this.recoilPitch + 0.052);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.028);
        this.flashLevel = 0.22;
        this.glitchLevel = Math.max(this.glitchLevel, 0.52);
        if (this.net.isOnline()) {
          this.net.sendRemoteShot([this.playerPos.x, this.playerPos.y + 1.3, this.playerPos.z]);
        }

        const hit = this.greenWorld.fireAtUnclean(this.camera);
        if (hit) {
          this.audio.playWetDrag(0.62, 0.85);
          this.audio.playSubDrop(0.85, 1.3);
          this.glitchLevel = Math.max(this.glitchLevel, 0.78);
        }
      }
      return;
    }
    if (
      this.activeArea !== 'blue' ||
      this.shaftSeq ||
      this.giantKillTimer >= 0 ||
      this.spectating ||
      this.fireCooldown > 0
    ) {
      return;
    }
    if (!this.fpRig.pistolDrawn) return;

    if (this.fpRig.ammo <= 0) {
      this.fireCooldown = 0.25;
      this.audio.playDryClick();
      return;
    }

    if (this.fpRig.firePistol()) {
      this.fireCooldown = 0.36;
      this.audio.playGunshot();
      this.recoilPitch = Math.min(0.11, this.recoilPitch + 0.052);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.026);
      this.flashLevel = 0.22;
      this.glitchLevel = Math.max(this.glitchLevel, 0.46);

      const isClient = this.net.isOnline() && !this.net.isHost();
      const hit = this.blueWorld.fireAtGiant(this.camera, !isClient, this.playerPos);
      if (hit) {
        this.audio.playSubDrop(0.95, 1.5);
        this.glitchLevel = Math.max(this.glitchLevel, 0.8);
      }
      if (this.net.isOnline()) {
        this.net.sendBlueAction({
          action: 'pistol_shot',
          shotPos: [this.playerPos.x, this.playerPos.y + 1.3, this.playerPos.z],
          hitGiant: hit,
        });
      }
    }
  }

  private applySettings(s: GameSettings): void {
    this.pipeline.applySettings(s);
    this.audio.applySettings(s);
    this.voiceAudio.applySettings(s);
    applyPs1ModeToScene(this.currentScene(), s.ps1Enabled);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();

    // Mobile / touch controls (auto-detected on phones/tablets, or forced from Settings).
    const useTouch = shouldUseTouchControls(s.touchControls);
    if (useTouch !== this.input.touchMode) {
      if (!useTouch) this.touch.setActive(false);
      this.input.setTouchMode(useTouch);
      this.touch.setActive(false);
      this.ui.setTouchMode(useTouch);
      this.ui.setPointerLockVisible(false);
      document.body.classList.toggle('touch-controls', useTouch);
      if (!useTouch) {
        // Returning to mouse play: re-acquire pointer lock if we are mid-run.
        if (this.ui.getMode() === 'playing' && !this.inTitle) this.input.requestPointerLock();
      }
    }
  }

  public async init(): Promise<void> {
    // Only block startup on the lightweight Hub (~786KB) so title screen opens instantly on potato PCs!
    await this.hubScene.load();
    void this.greenWorld.load();
    this.enterTitle();
    this.running = true;

    const joinParam = new URLSearchParams(window.location.search).get('join');
    if (joinParam) {
      this.ui.showLobbyModal(sanitizeRoomCode(joinParam));
    }

    this.tick();
    void this.warmEverything();
  }

  /** Warm only the Hub shader pipeline cleanly (avoid constructing 4 extra worlds on title screen!). */
  private async warmEverything(): Promise<void> {
    const eye = new THREE.PerspectiveCamera(70, 1.6, 0.15, 650);
    try {
      await this.pipeline.warm(this.hubScene.scene, eye);
    } catch (err) {
      console.warn('Could not prepare shaders early:', err);
    }
  }

  /** Safely release per-scene GPU memory after detaching shared camera/avatars/director (no use-after-free!). */
  private releaseScene(scene: THREE.Scene): void {
    if (this.camera.parent === scene) scene.remove(this.camera);
    for (const av of this.remoteAvatars.values()) {
      if (av.root.parent === scene) scene.remove(av.root);
    }
    this.director.reset('transition');
    resetPushers();
    disposeSceneResources(scene);
  }

  private startTitleAudio(): void {
    this.audio.stopAllLoops(0.5);
    this.audio.startLoop('title_drone', 'music_basement', {
      volume: 0.5,
      category: 'music',
      lowpassHz: 420,
      fadeInSec: 1.8,
    });
  }

  private enterTitle(): void {
    this.hubScene.setStage(this.soloCanonStageIndex, this.photos.photos);
    this.leaveLevel();
    this.photos.hide(this.camera, settingsManager.get().fov);
    this.director.reset('title');
    this.voice.clear();
    this.inTitle = true;
    this.activeArea = 'hub';
    this.hasDisc = false;
    this.shaftSeq = null;
    this.mirrorPlaceSeq = null;
    this.giantKillTimer = -1;
    this.dreadLevel = 0.06;
    this.glitchLevel = 0;
    this.dropoutBlackTimer = 0;
    this.ui.showTitle();
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
    this.hubScene.setTitleMode(true);
    this.hubScene.resetMirrorPlacement();
    this.hubScene.setDiscColor(null);
    this.fpRig.setEquipped(false);
    this.attachCamera(this.hubScene.scene);
    if (this.audio.isUnlocked()) {
      this.startTitleAudio();
    }
  }

  private equipHubDisc(): void {
    this.hasDisc = true;
    this.hubScene.discTaken();
    const color = this.store.data.discColor;
    this.hubScene.setDiscColor(color);
    // In multiplayer, leave the pedestal disc visible so other squad members can take theirs
    if (!this.net.isOnline()) {
      this.hubScene.setPedestalDiscVisible(false);
    }
    this.fpRig.setDiscColor(color);
    this.fpRig.setEquipped(true);
    this.fpRig.setLanternOn(false);
    this.fpRig.setShowDiscInHand(true);
    this.glitchLevel = Math.max(this.glitchLevel, 0.28);
    this.audio.playOneShot('sfx_clasp', { volume: 0.38, maxDuration: 0.7 });
    this.audio.playOneShot('sfx_static_burst', { volume: 0.2, lowpassHz: 1800, maxDuration: 0.18 });
    this.net.notifyTakeDisc();
    this.updateHubHUD();

    const reqColor = this.getActiveRequiredCanonColor();
    if (color === reqColor) {
      this.voice.line('hub_harness_ready');
    } else {
      this.ui.showToast(`${DISC_COLORS[reqColor].shortLabel} GOES FIRST`, 3.2);
    }
  }

  private startMirrorPlacement(overrideColor?: DiscColor): void {
    if (this.mirrorPlaceSeq) return;
    const color = overrideColor ?? this.store.data.discColor;
    // Step cleanly beside the pedestal so arm reaches directly to the mirror glass without clipping
    const standX = this.playerPos.x >= -0.22 ? 0.30 : -0.74;
    const standPos = new THREE.Vector3(standX, 0, -1.52);
    const enterPos = new THREE.Vector3(-0.22, 0, -1.96);

    const mirrorTarget = new THREE.Vector3(-0.22, 1.48, -2.11);
    const dx = mirrorTarget.x - standPos.x;
    const dy = mirrorTarget.y - 1.56;
    const dz = mirrorTarget.z - standPos.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const targetPitch = Math.atan2(dy, Math.hypot(dx, dz));

    let startYaw = this.yaw;
    while (startYaw - targetYaw > Math.PI) startYaw -= Math.PI * 2;
    while (startYaw - targetYaw < -Math.PI) startYaw += Math.PI * 2;

    this.fpRig.setEquipped(true);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.fpRig.setShowDiscInHand(true);
    this.fpRig.setHandDiscMeshVisible(true);
    this.fpRig.setDiscColor(color);

    this.mirrorPlaceSeq = {
      elapsed: 0,
      duration: 1.95,
      startPos: this.playerPos.clone(),
      standPos,
      enterPos,
      startYaw,
      targetYaw,
      startPitch: this.pitch,
      targetPitch,
      discPlacedOnGlass: false,
      fadeStarted: false,
      color,
    };
    this.ui.setPrompt(null);
  }

  private updateMirrorPlacement(dt: number, worldElapsed: number): void {
    const seq = this.mirrorPlaceSeq;
    if (!seq) return;
    seq.elapsed += dt;
    const t = seq.elapsed;

    // 1. Step smoothly into framing position facing the mirror center (0.0 -> 0.40s)
    const moveT = THREE.MathUtils.clamp(t / 0.40, 0, 1);
    const moveEase = moveT * moveT * (3 - 2 * moveT);

    if (t < 1.30) {
      this.playerPos.lerpVectors(seq.startPos, seq.standPos, moveEase);
    } else {
      // 4. Step forward into the mirror portal (1.30 -> 1.95s)
      const stepT = THREE.MathUtils.clamp((t - 1.30) / 0.62, 0, 1);
      const stepEase = stepT * stepT;
      this.playerPos.lerpVectors(seq.standPos, seq.enterPos, stepEase);
    }

    this.yaw = THREE.MathUtils.lerp(seq.startYaw, seq.targetYaw, moveEase);
    this.pitch = THREE.MathUtils.lerp(seq.startPitch, seq.targetPitch, moveEase);
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, dt * 10);

    // 2. Reach left arm forward pressing the disc flat against the mirror glass (0.28 -> 0.85s)
    const reachT = THREE.MathUtils.clamp((t - 0.28) / 0.57, 0, 1);
    const retractT = seq.discPlacedOnGlass ? THREE.MathUtils.clamp((t - 0.85) / 0.40, 0, 1) : 0;
    this.fpRig.setDiscPlaceAnimation(reachT, retractT);

    // 3. Contact moment (0.85s): disc adheres to the mirror glass & triggers liquid-portal ripple
    if (!seq.discPlacedOnGlass && t >= 0.85) {
      seq.discPlacedOnGlass = true;
      this.fpRig.setHandDiscMeshVisible(false);
      this.hubScene.setMirrorPlacedDisc(seq.color, true);
      this.audio.playOneShot('sfx_clasp', { volume: 0.48, rate: 0.92, lowpassHz: 1400, maxDuration: 0.45 });
      this.audio.playSubDrop(0.62, 1.35);
      this.audio.setLoopVolume('hub_mirror', 0.34, 0.8);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.015);
      this.glitchLevel = Math.max(this.glitchLevel, 0.32);
    }

    if (seq.discPlacedOnGlass) {
      const rippleT = THREE.MathUtils.clamp((t - 0.85) / 0.85, 0, 1);
      this.hubScene.setMirrorPortalActivation(rippleT, seq.color, worldElapsed);
      if (t >= 1.30) {
        this.glitchLevel = Math.max(this.glitchLevel, 0.35 + ((t - 1.30) / 0.65) * 0.45);
      }
    }

    // 5. Cross seamlessly into the destination test world
    if (!seq.fadeStarted && t >= 1.60) {
      seq.fadeStarted = true;
      this.flashLevel = Math.max(this.flashLevel, 0.35);
      this.audio.playOneShot('sfx_static_burst', { volume: 0.42, lowpassHz: 2000, maxDuration: 0.35 });
      if (this.net.isOnline()) {
        if (this.net.isHost()) {
          if (seq.color === 'green') {
            this.net.hostCommitEnterGreen(seq.color);
          } else if (seq.color === 'violet') {
            this.net.hostCommitEnterViolet(seq.color);
          } else if (seq.color === 'yellow' || seq.color === 'red') {
            this.net.hostCommitEnterLevel(seq.color, seq.color);
          } else {
            this.net.hostCommitEnterBlue(seq.color);
          }
        }
        // Clients wait for host's synchronized `enter_blue` / `enter_green` / `enter_violet` broadcast
      } else {
        this.fadeTo(() => {
          this.mirrorPlaceSeq = null;
          this.hubScene.resetMirrorPlacement();
          if (seq.color === 'green') {
            this.enterGreenTest(seq.color);
          } else if (seq.color === 'violet') {
            this.enterVioletTest(seq.color);
          } else if (seq.color === 'yellow' || seq.color === 'red') {
            this.enterLevel(seq.color);
          } else {
            this.enterBlueTest(seq.color);
          }
        });
      }
    }
  }

  private updateRemoteMirrorPlacement(dt: number, worldElapsed: number): void {
    const seq = this.remoteMirrorSeq;
    if (!seq) return;
    seq.elapsed += dt;
    const t = seq.elapsed;

    if (!seq.discPlacedOnGlass && t >= 1.20) {
      seq.discPlacedOnGlass = true;
      this.hubScene.setMirrorPlacedDisc(seq.color, true);
      this.audio.playOneShot('sfx_clasp', { volume: 0.44, rate: 0.92, lowpassHz: 1400, maxDuration: 0.45 });
      this.audio.playSubDrop(0.56, 1.3);
      this.audio.setLoopVolume('hub_mirror', 0.34, 0.8);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.012);
      this.glitchLevel = Math.max(this.glitchLevel, 0.28);
    }

    if (seq.discPlacedOnGlass) {
      const rippleT = THREE.MathUtils.clamp((t - 1.20) / 1.15, 0, 1);
      this.hubScene.setMirrorPortalActivation(rippleT, seq.color, worldElapsed);
      if (t >= 1.85) {
        this.glitchLevel = Math.max(this.glitchLevel, 0.32 + ((t - 1.85) / 0.9) * 0.4);
      }
    }

    // Host commits transition when a client placed the disc so everyone crosses together at 2.25s
    if (!seq.committed && t >= 2.25) {
      seq.committed = true;
      this.flashLevel = Math.max(this.flashLevel, 0.35);
      this.audio.playOneShot('sfx_static_burst', { volume: 0.42, lowpassHz: 2000, maxDuration: 0.35 });
      if (this.net.isHost()) {
        if (seq.color === 'green') {
          this.net.hostCommitEnterGreen(seq.color);
        } else if (seq.color === 'violet') {
          this.net.hostCommitEnterViolet(seq.color);
        } else if (seq.color === 'yellow' || seq.color === 'red') {
          this.net.hostCommitEnterLevel(seq.color, seq.color);
        } else {
          this.net.hostCommitEnterBlue(seq.color);
        }
      }
    }
  }

  private getActiveRequiredCanonColor(): DiscColor {
    const stageIdx = this.net.lobby ? this.net.lobby.canonStageIndex : this.soloCanonStageIndex;
    return getRequiredCanonColor(stageIdx);
  }

  private updateHubHUD(): void {
    if (this.activeArea !== 'hub' || this.inTitle) return;
    const myColor = this.store.data.discColor;
    const meta = DISC_COLORS[myColor];
    const reqColor = this.getActiveRequiredCanonColor();
    const reqMeta = DISC_COLORS[reqColor];
    const stageNum = (this.net.lobby ? this.net.lobby.canonStageIndex : this.soloCanonStageIndex) + 1;

    this.hubScene.setRequiredCanonColor(reqColor, stageNum);
    this.ui.setTapeLabel('ANNEX 093 // SITE-19 · 1974');
    this.ui.setCameraStamp('04:00');
    this.ui.setCableReadout(
      this.hasDisc ? `SCP-093 · ${meta.label}` : 'SCP-093 · ON PEDESTAL',
      false,
      this.hasDisc ? meta.css : undefined
    );

    let hint = 'THE DISC';
    if (this.hasDisc) hint = myColor === reqColor ? 'THE MIRROR' : `${reqMeta.shortLabel} OPENS THE MIRROR`;
    this.ui.setObjectiveHint(hint);
    this.ui.setAmmoDisplay(false, 0);
  }

  private enterHub(): void {
    this.clearMpAutoRetry();
    this.audio.unlock();
    this.leaveLevel();
    this.voice.clear();
    this.inTitle = false;
    this.activeArea = 'hub';
    this.underground = false;
    this.shaftSeq = null;
    this.mirrorPlaceSeq = null;
    this.remoteMirrorSeq = null;
    this.giantKillTimer = -1;
    this.localDead = false;
    this.localExtracted = false;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.mpRoundEnded = false;
    this.hasDisc = false;
    this.dreadLevel = 0.08;
    this.glitchLevel = 0;
    this.dropoutBlackTimer = 0;
    this.ui.setSpectatorBanner(null);

    // Determine assigned SCP-093 color (host-assigned unique random in multiplayer; canon order in solo)
    const myInfo = this.net.getMyPlayerInfo();
    const assignedColor = myInfo ? myInfo.color : pickRandomDiscColor(this.soloCanonStageIndex);
    const reqColor = this.getActiveRequiredCanonColor();
    const stageNum = (this.net.lobby ? this.net.lobby.canonStageIndex : this.soloCanonStageIndex) + 1;

    this.store.data.discColor = assignedColor;
    this.store.save();

    this.hubScene.setTitleMode(false);
    this.hubScene.resetMirrorPlacement();
    this.hubScene.setRequiredCanonColor(reqColor, stageNum);
    this.hubScene.setDiscColor(null);
    this.hubScene.setPedestalDiscVisible(true);
    this.fpRig.setDiscColor(assignedColor);
    this.fpRig.setEquipped(false);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.fpRig.setShowDiscInHand(false);
    this.attachCamera(this.hubScene.scene);
    this.syncRemoteAvatarsToScene(this.hubScene.scene);

    this.playerPos.copy(this.hubScene.getSpawnPosition(myInfo?.slot ?? 1));
    this.yaw = this.hubScene.spawnYaw;
    this.pitch = -0.02;
    this.playerVelY = 0;
    this.input.clearMouseDelta();

    this.audio.stopAllLoops(0.4);
    this.audio.startLoop('hub_tone', 'music_basement', {
      volume: 0.14,
      category: 'ambience',
      lowpassHz: 260,
      fadeInSec: 1.2,
    });
    this.audio.startLoop('hub_mirror', 'amb_mirror', {
      volume: 0.09,
      category: 'ambience',
      lowpassHz: 750,
      position: new THREE.Vector3(-0.22, 1.45, -2.05),
      fadeInSec: 1.4,
    });

    this.ui.showPlaying();
    this.updateHubHUD();
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);

    this.ui.setAmmoDisplay(false, 0);
    this.photos.loadFilm();
    if (!this.net.isOnline()) {
      this.store.data.started = true;
      this.store.save();
    }
    this.hubScene.setStage(stageNum - 1, this.photos.photos);
    window.setTimeout(() => {
      if (this.activeArea !== 'hub' || this.inTitle) return;
      this.voice.line(['hub_intro', 'hub_intro_2', 'hub_intro_3', 'hub_intro_4', 'hub_intro_5'][stageNum - 1] ?? 'hub_intro');
      if (stageNum === 1 && !this.store.data.toldAboutTone) {
        this.queueToneRule();
      }
    }, 2200);
  }

  private enterBlueTest(crossingColor?: DiscColor, keepTakenCount = false): void {
    this.audio.unlock();
    this.leaveLevel(!keepTakenCount);
    this.voice.clear();
    this.inTitle = false;
    this.activeArea = 'blue';
    this.hasDisc = true;
    this.underground = false;
    this.shaftSeq = null;
    this.mirrorPlaceSeq = null;
    this.remoteMirrorSeq = null;
    this.giantKillTimer = -1;
    this.localDead = false;
    this.localExtracted = false;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.mpRoundEnded = false;
    this.tapeTimeSec = 0;
    this.extractionTriggered = false;
    this.dropoutBlackTimer = 0;
    this.ui.setSpectatorBanner(null);

    this.releaseScene(this.blueWorld.scene);
    this.blueHall.reset();
    this.blueWorld = this.createBlueWorld();
    this.blueWorld.isNetworkClient = this.net.isOnline() && !this.net.isHost();
    const activeColor = crossingColor ?? this.net.lobby?.crossingColor ?? this.store.data.discColor;
    this.blueWorld.setCrossingTintColor(activeColor);

    this.blueCues.clear();
    this.sawHoleCue = false;
    this.enteredConcreteCue = false;
    this.allDoorsDoneCue = false;
    this.earlyReturnWarnCooldown = 0;
    this.autoPullTriggered = false;
    this.sawBendCue = false;
    this.bendCueTimer = 0;
    this.bendTwangPlayed = false;
    this.sawWatchersCue = false;
    this.giantSpawned = false;
    this.dreadLevel = 0.08;
    this.glitchLevel = 0.55;
    this.flashLevel = 0.18;

    this.fpRig.setEquipped(true);
    this.fpRig.setDiscColor(this.store.data.discColor);
    this.fpRig.setShowDiscInHand(false);
    this.fpRig.resetAmmo();
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.photos.loadFilm();
    this.attachCamera(this.blueWorld.scene);
    this.syncRemoteAvatarsToScene(this.blueWorld.scene);

    // Spread multiplayer squad cleanly at the entry rift so explorers never overlap on spawn
    const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
    const xOff = this.net.isOnline() ? (slot - 1 - ((this.net.lobby?.players.length ?? 1) - 1) * 0.5) * 1.25 : 0;
    this.playerPos.set(xOff, blueCanonTerrainHeight(xOff, 0), 0);
    this.yaw = this.blueWorld.spawnYaw;
    this.pitch = 0.0;
    this.playerVelY = 0;
    this.input.clearMouseDelta();

    if (this.pendingBlueSnapshot) {
      const snap = this.pendingBlueSnapshot;
      this.pendingBlueSnapshot = null;
      this.tapeTimeSec = snap.tapeTimeSec;
      this.blueWorld.applySnapshot(snap);
      if (snap.watchersRevealed) {
        this.sawBendCue = true;
        this.sawWatchersCue = true;
        this.giantSpawned = snap.giantActive;
        this.fpRig.setPistolDrawn(true);
      }
    }

    this.audio.stopAllLoops(0.4);
    this.audio.startLoop('plains_wind', 'amb_wind', {
      volume: 0.4,
      category: 'ambience',
      lowpassHz: 960,
      fadeInSec: 1.4,
    });
    this.audio.startLoop('bunker_pressure', 'music_dyne', {
      volume: 0.0001,
      category: 'ambience',
      lowpassHz: 210,
      fadeInSec: 0.4,
    });
    this.audio.startLoop('bunker_fluorescent', 'amb_fluorescent', {
      volume: 0.0001,
      category: 'ambience',
      lowpassHz: 1100,
      fadeInSec: 0.4,
    });
    this.audio.startLoop('sludge_l3', 'amb_sludge', {
      volume: 0.24,
      category: 'ambience',
      lowpassHz: 1200,
      position: new THREE.Vector3(-3.8, BLUE_SHAFT_BOTTOM_Y + 1.4, -120),
      refDistance: 2.0,
      maxDistance: 12,
      fadeInSec: 1.0,
    });
    this.audio.startLoop('rift_hum', 'amb_mirror', {
      volume: 0.18,
      category: 'ambience',
      lowpassHz: 850,
      position: new THREE.Vector3(0, blueCanonTerrainHeight(0, 2.6) + 1.38, 2.6),
      refDistance: 2.5,
      maxDistance: 16,
      fadeInSec: 1.0,
    });

    this.ui.showPlaying();
    this.ui.setTapeLabel('SCP-093 // BLUE TEST · 1974');
    this.ui.setAmmoDisplay(false, 5);
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);

    this.audio.playOneShot('sfx_static_burst', { volume: 0.38, lowpassHz: 2200, maxDuration: 0.28 });
    setTimeout(() => {
      if (this.activeArea !== 'blue' || this.inTitle || this.blueWorld.returnPhaseActive) return;
      this.voice.line('blue_intro');
      this.queueToneRule();
    }, 1050);
  }

  private startGreenLoops(): void {
    this.audio.stopAllLoops(0.4);
    this.audio.startLoop('green_wind', 'amb_wind', {
      volume: 0.36,
      category: 'ambience',
      lowpassHz: 880,
      fadeInSec: 1.4,
    });
    this.audio.startLoop('green_interior', 'music_basement', {
      volume: 0.0001,
      category: 'ambience',
      lowpassHz: 220,
      fadeInSec: 0.5,
    });
    this.audio.startLoop('green_rift', 'amb_mirror', {
      volume: 0.16,
      category: 'ambience',
      lowpassHz: 800,
      position: new THREE.Vector3(0, greenTerrainHeight(0, 28.4) + 1.45, 28.4),
      refDistance: 2.5,
      maxDistance: 16,
      fadeInSec: 1.0,
    });
  }

  private enterGreenTest(_crossingColor?: DiscColor): void {
    this.audio.unlock();
    this.leaveLevel();
    this.voice.clear();
    this.inTitle = false;
    this.activeArea = 'green';
    this.greenZone = 'exterior';
    this.hasDisc = true;
    this.underground = false;
    this.shaftSeq = null;
    this.greenLadderSeq = null;
    this.greenShaftScareSeq = null;
    this.climbRollOffset = 0;
    this.mirrorPlaceSeq = null;
    this.remoteMirrorSeq = null;
    this.giantKillTimer = -1;
    this.localDead = false;
    this.localExtracted = false;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.mpRoundEnded = false;
    this.tapeTimeSec = 0;
    this.extractionTriggered = false;
    this.dropoutBlackTimer = 0;
    this.ui.setSpectatorBanner(null);

    this.greenWorld.reset();
    void this.greenWorld.load();

    this.blueCues.clear();
    this.greenSawClothesCue = false;
    this.greenEnteredCellarCue = false;
    this.greenSilentStairsCue = false;
    this.greenUpstairsHallCue = false;
    this.greenOnSilentStairs = false;
    this.greenStealthDragAccum = 0;
    this.dreadLevel = 0.08;
    this.glitchLevel = 0.52;
    this.flashLevel = 0.16;

    this.fpRig.setEquipped(true);
    this.fpRig.setDiscColor(this.store.data.discColor);
    this.fpRig.setShowDiscInHand(false);
    this.fpRig.resetAmmo();
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.photos.loadFilm();
    this.attachCamera(this.greenWorld.scene);
    this.syncRemoteAvatarsToScene(this.greenWorld.scene);

    const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
    const xOff = this.net.isOnline() ? (slot - 1 - ((this.net.lobby?.players.length ?? 1) - 1) * 0.5) * 1.25 : 0;
    this.playerPos.set(
      GREEN_SPAWN_POS.x + xOff,
      greenTerrainHeight(GREEN_SPAWN_POS.x + xOff, GREEN_SPAWN_POS.z),
      GREEN_SPAWN_POS.z
    );
    this.yaw = this.greenWorld.spawnYaw;
    this.pitch = 0.0;
    this.playerVelY = 0;
    this.input.clearMouseDelta();

    if (this.pendingGreenSnapshot) {
      const snap = this.pendingGreenSnapshot;
      this.pendingGreenSnapshot = null;
      this.tapeTimeSec = snap.tapeTimeSec;
      this.greenWorld.applySnapshot(snap);
    }

    this.startGreenLoops();

    this.ui.showPlaying();
    this.ui.setTapeLabel('SCP-093 // GREEN TEST · 1974');
    this.ui.setAmmoDisplay(false, 0);
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);

    this.audio.playOneShot('sfx_static_burst', { volume: 0.38, lowpassHz: 2200, maxDuration: 0.28 });
    setTimeout(() => {
      if (this.activeArea !== 'green' || this.inTitle) return;
      this.voice.line('green_intro');
    }, 1050);
  }

  private startGreenLadder(targetZone: GreenZone): void {
    if (this.greenLadderSeq || this.greenShaftScareSeq) return;
    this.audio.playOneShot('sfx_clasp', { volume: 0.45, lowpassHz: 1100, maxDuration: 0.55 });

    let ladderStartPos: THREE.Vector3;
    let ladderEndPos: THREE.Vector3;
    let endPos: THREE.Vector3;
    let ladderYaw = 0; // facing -Z (North iron rungs at Z = -15.02!)
    let climbPitch = -0.25;
    let rungs = 16;
    let duration = 3.8;
    let lightOnMidway = false;
    let onDone: (() => void) | undefined;

    if (targetZone === 'bunker') {
      // Climbing DOWN the 11m white concrete shaft centered cleanly inside the hatch opening (20.5, -14.55)
      ladderStartPos = new THREE.Vector3(20.5, GREEN_CELLAR_Y, -14.55);
      ladderEndPos = new THREE.Vector3(20.5, GREEN_BUNKER_Y, -14.55);
      endPos = new THREE.Vector3(20.5, GREEN_BUNKER_Y, -13.65);
      ladderYaw = 0;
      climbPitch = -0.34;
      rungs = 16;
      duration = 4.6;
      lightOnMidway = true;
      onDone = () => {
        this.greenWorld.bunkerEntered = true;
        this.underground = true;
        this.voice.line('green_bunker_bottom');
      };
    } else if (targetZone === 'cellar' && this.greenZone === 'bunker') {
      // Climbing UP the 11m white concrete shaft centered cleanly inside the hatch opening (NEVER through the floor!)
      ladderStartPos = new THREE.Vector3(20.5, GREEN_BUNKER_Y, -14.55);
      ladderEndPos = new THREE.Vector3(20.5, GREEN_CELLAR_Y, -14.55);
      endPos = new THREE.Vector3(20.5, GREEN_CELLAR_Y, -12.85);
      ladderYaw = 0;
      climbPitch = 0.28;
      rungs = 16;
      duration = 4.6;
      onDone = () => {
        this.underground = false;
        if (this.net.isOnline()) {
          this.net.sendGreenAction({ action: 'close_hatch_after_bunker' });
        } else {
          this.greenWorld.applyAction('close_hatch_after_bunker');
        }
        this.audio.playOneShot('sfx_slam', { volume: 0.85, rate: 0.82 });
        this.audio.playOneShot('sfx_cough', { volume: 0.72, rate: 0.92 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.024);
        setTimeout(() => {
          if (this.activeArea !== 'green') return;
          this.audio.playSubDrop(0.75, 1.8);
          this.audio.playWetDrag(0.42, 1.4);
          this.voice.line(['green_hear_that_subj', 'green_hear_that_ctrl'], true);
        }, 1250);
      };
    } else if (targetZone === 'house1') {
      // Climbing UP the wooden cellar ladder into the 1F Kitchen floor hatch (25.0, -10.0)
      ladderStartPos = new THREE.Vector3(25.0, GREEN_CELLAR_Y, -10.22);
      ladderEndPos = new THREE.Vector3(25.0, GREEN_HOUSE1_Y, -10.05);
      endPos = new THREE.Vector3(24.0, GREEN_HOUSE1_Y, -10.0);
      ladderYaw = 0;
      climbPitch = 0.24;
      rungs = 7;
      duration = 1.6;
      onDone = () => {
        this.underground = false;
        this.voice.line('green_kitchen_enter');
      };
    } else {
      // Climbing DOWN from 1F Kitchen floor hatch back into the Cellar
      ladderStartPos = new THREE.Vector3(25.0, GREEN_HOUSE1_Y, -10.05);
      ladderEndPos = new THREE.Vector3(25.0, GREEN_CELLAR_Y, -10.22);
      endPos = new THREE.Vector3(24.2, GREEN_CELLAR_Y, -10.65);
      ladderYaw = 0;
      climbPitch = -0.30;
      rungs = 7;
      duration = 1.5;
      onDone = () => {
        this.underground = false;
      };
    }

    // Wrap startYaw nearest to ladderYaw for shortest smooth alignment turn
    let startYaw = this.yaw;
    while (startYaw - ladderYaw > Math.PI) startYaw -= Math.PI * 2;
    while (startYaw - ladderYaw < -Math.PI) startYaw += Math.PI * 2;

    this.greenLadderSeq = {
      startPos: this.playerPos.clone(),
      ladderStartPos,
      ladderEndPos,
      endPos,
      startYaw,
      ladderYaw,
      startPitch: this.pitch,
      climbPitch,
      rungs,
      lastRungIdx: -1,
      progress: 0,
      duration,
      targetZone,
      lightOnMidway,
      lightSwitched: false,
      onDone,
    };
  }

  private updateGreenLadder(dt: number): void {
    const seq = this.greenLadderSeq;
    if (!seq) return;
    seq.progress = Math.min(1, seq.progress + dt / seq.duration);
    const p = seq.progress;
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, dt * 8);

    if (p < 0.16) {
      // Phase 1: Step squarely onto the ladder center & orient facing the rungs!
      const t = p / 0.16;
      const ease = t * t * (3 - 2 * t);
      this.playerPos.lerpVectors(seq.startPos, seq.ladderStartPos, ease);
      this.yaw = THREE.MathUtils.lerp(seq.startYaw, seq.ladderYaw, ease);
      this.pitch = THREE.MathUtils.lerp(seq.startPitch, seq.climbPitch, ease);
      this.climbRollOffset = 0;
    } else if (p < 0.86) {
      // Phase 2: Rhythmic hand-over-hand rung-by-rung climb STRAIGHT along the shaft center!
      const t = (p - 0.16) / 0.70;
      const rungFloat = t * seq.rungs;
      const rungIdx = Math.floor(rungFloat);
      const frac = rungFloat - rungIdx;
      // Subtle stepped climb cadence (slight pull-surge on each rung grab!)
      const steppedT = (rungIdx + (frac * frac * (3 - 2 * frac)) * 0.72 + frac * 0.28) / seq.rungs;
      this.playerPos.lerpVectors(seq.ladderStartPos, seq.ladderEndPos, Math.min(1, steppedT));
      // Alternating left/right shoulder sway & micro-roll as hands grab alternating rungs
      const handSide = rungIdx % 2 === 0 ? 1 : -1;
      const swayEnv = Math.sin(frac * Math.PI);
      this.playerPos.x += handSide * swayEnv * 0.038;
      this.climbRollOffset = handSide * swayEnv * 0.032;
      this.yaw = THREE.MathUtils.lerp(this.yaw, seq.ladderYaw + handSide * swayEnv * 0.03, dt * 8);
      this.pitch = THREE.MathUtils.lerp(this.pitch, seq.climbPitch + swayEnv * 0.04, dt * 8);

      if (rungIdx !== seq.lastRungIdx && rungIdx < seq.rungs) {
        seq.lastRungIdx = rungIdx;
        this.audio.playOneShot('sfx_clasp', {
          volume: 0.24,
          rate: 0.92 + (rungIdx % 2) * 0.12 + Math.random() * 0.06,
          lowpassHz: 1150,
          maxDuration: 0.18,
        });
      }
    } else {
      // Phase 3: Step cleanly off the ladder rungs onto the destination floor!
      const t = (p - 0.86) / 0.14;
      const ease = t * t * (3 - 2 * t);
      this.playerPos.lerpVectors(seq.ladderEndPos, seq.endPos, ease);
      this.pitch = THREE.MathUtils.lerp(seq.climbPitch, 0.0, ease);
      this.climbRollOffset = THREE.MathUtils.lerp(this.climbRollOffset, 0, dt * 10);
    }

    if (seq.lightOnMidway && !seq.lightSwitched && p > 0.42) {
      seq.lightSwitched = true;
      this.fpRig.setLanternOn(true);
      this.audio.playOneShot('sfx_switch', { volume: 0.45 });
    }

    if (p >= 1) {
      this.playerPos.copy(seq.endPos);
      this.greenZone = seq.targetZone;
      this.climbRollOffset = 0;
      const done = seq.onDone;
      this.greenLadderSeq = null;
    this.greenShaftScareSeq = null;
    this.climbRollOffset = 0;
      this.audio.playOneShot('sfx_step_thud', { volume: 0.48, rate: 0.85 });
      if (done) done();
    }
  }

  private updateGreenShaftScare(dt: number): void {
    const sc = this.greenShaftScareSeq;
    if (!sc) return;
    sc.elapsed += dt;
    const tMove = THREE.MathUtils.clamp(sc.elapsed / 0.55, 0, 1);
    const ease = tMove * tMove * (3 - 2 * tMove);
    this.playerPos.lerpVectors(sc.startPos, sc.footPos, ease);
    // Angle each player smoothly from their distinct spot straight up at the horror gripping the shaft rim!
    let sy = sc.startYaw;
    while (sy - sc.targetYaw > Math.PI) sy -= Math.PI * 2;
    while (sy - sc.targetYaw < -Math.PI) sy += Math.PI * 2;
    this.yaw = THREE.MathUtils.lerp(sy, sc.targetYaw, ease);
    this.pitch = THREE.MathUtils.lerp(sc.startPitch, sc.targetPitch, ease);
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, dt * 8);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.008);
    if (sc.elapsed >= sc.duration) {
      this.greenShaftScareSeq = null;
    }
  }

  private finishLocalGreenSignalLost(reason: 'watchers' | 'rift_closed', threatPos?: THREE.Vector3): void {
    if (this.localDead || this.localExtracted || this.extractionTriggered || this.spectating) return;
    if (reason === 'watchers' && this.graced()) {
      this.greenWorld.signalLostReason = null;
      return;
    }
    this.localDead = true;
    this.blobWhisperText = null;
    this.blobWhisperTimer = 0;

    // If surrounded by Watchers, whip camera straight at the nearest pale figure so the player SEES what caught them!
    if (reason === 'watchers' && threatPos) {
      const dx = threatPos.x - this.playerPos.x;
      const dy = threatPos.y - (this.playerPos.y + 1.56);
      const dz = threatPos.z - this.playerPos.z;
      this.yaw = Math.atan2(-dx, -dz);
      this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(0.25, Math.hypot(dx, dz))), -0.35, 0.45);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.042);
      this.glitchLevel = Math.max(this.glitchLevel, 0.92);
      this.audio.playOneShot('sfx_whisper', { volume: 0.85, rate: 0.58, maxDuration: 1.6 });
    }

    this.audio.playOneShot('sfx_static_burst', { volume: 0.95, lowpassHz: 2600, maxDuration: 0.55 });
    this.audio.playSubDrop(1.0, 1.8);
    this.horror.vacuumDrop(0.85);
    this.dropoutBlackTimer = reason === 'watchers' ? 0.14 : 0.28;
    this.voice.clear();

    const showEnd = () => {
      if (this.net.isOnline()) {
        this.markLocalLobbyStatusOptimistic('dead');
        this.net.sendGreenAction({ action: 'player_killed' });
        const remaining = this.getAliveUnextractedPeerIds();
        if (remaining.length > 0) {
          this.greenWorld.signalLostReason = null;
          this.greenWorld.uncleanKilledPlayer = false;
          this.enterSpectatorMode('dead');
          return;
        }
        this.checkMultiplayerRoundEnd();
        return;
      }

      this.soloSignalLost(reason);
    };

    if (reason === 'watchers' && threatPos) {
      window.setTimeout(showEnd, 480);
    } else {
      showEnd();
    }
  }

  private finishLocalGreenKill(): void {
    if (this.localDead || this.spectating) return;
    if (this.graced()) {
      this.greenWorld.uncleanKilledPlayer = false;
      return;
    }
    this.localDead = true;
    this.audio.playUncleanBellow(2.2);
    this.audio.playSubDrop(1.0, 2.2);
    this.audio.playOneShot('sfx_static_burst', { volume: 0.9, lowpassHz: 2400, maxDuration: 0.5 });
    this.dropoutBlackTimer = 0.35;
    this.voice.clear();

    if (this.net.isOnline()) {
      this.markLocalLobbyStatusOptimistic('dead');
      this.net.sendGreenAction({ action: 'player_killed' });
      const remaining = this.getAliveUnextractedPeerIds();
      if (remaining.length > 0) {
        this.greenWorld.uncleanKilledPlayer = false;
        this.enterSpectatorMode('dead');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    this.soloTaken();
  }

  private updateGreenStoryTriggers(dt: number): void {
    if (this.activeArea !== 'green' || this.greenLadderSeq) return;

    if (this.greenZone === 'exterior' && !this.greenWorld.hatchClosedAfterBunker) {
      this.greenHush = this.voice.busy ? 0 : this.greenHush + dt;
      if (this.playerPos.z < 14 && this.greenHush > 4) this.sayOnce('green_walk_1');
      if (this.greenWorld.scarecrowTurned && this.greenHush > 1.2) this.sayOnce('green_scarecrow');
    }

    // 1. Seeing torn shelter door, children's bikes & boy's clothes descending cellar steps
    if (
      !this.greenSawClothesCue &&
      this.playerPos.x > 14.5 &&
      this.playerPos.x < 22.0 &&
      this.playerPos.z > -6.0 &&
      this.playerPos.z < 1.2
    ) {
      this.greenSawClothesCue = true;
      this.voice.line('green_shelter_clothes', true);
    }

    // 2. Reaching bottom of cellar stairs
    if (!this.greenEnteredCellarCue && this.greenZone === 'cellar' && this.playerPos.z < -7.5) {
      this.greenEnteredCellarCue = true;
      this.voice.line('green_cellar_enter');
    }

    // 3. Rhythmic distant dragging rumbles during the Crawling Torso Unclean stealth sequence
    if (this.greenWorld.uncleanStealthActive) {
      this.greenStealthDragAccum += dt;
      if (this.greenStealthDragAccum > 4.6) {
        this.greenStealthDragAccum = 0;
        this.audio.playWetDrag(0.32, 1.5);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.008);
      }
    }

    // 4. Silent wooden staircase remark
    if (!this.greenSilentStairsCue && this.greenOnSilentStairs && this.playerPos.y > 1.2) {
      this.greenSilentStairsCue = true;
      this.voice.line('green_silent_stairs');
    }

    // 5. Reaching top of 2nd floor hallway
    if (!this.greenUpstairsHallCue && this.greenZone === 'house2' && this.playerPos.z > -15.5) {
      this.greenUpstairsHallCue = true;
      this.voice.line('green_hallway_top');
    }
  }

  private updateGreenAudioCrossfade(dt: number): void {
    const outdoor = this.greenZone === 'exterior';
    const windVol = outdoor ? 0.36 : this.greenZone === 'house2' ? 0.14 : 0.03;
    const droneVol = outdoor ? 0.04 : this.greenZone === 'bunker' ? 0.24 : 0.16;
    this.audio.setLoopVolume('green_wind', windVol, 0.45);
    this.audio.setLoopVolume('green_interior', droneVol + this.dreadLevel * 0.18, 0.45);

    if (this.dreadLevel > 0.35 && !this.spectating) {
      this.heartbeatAccum += dt;
      const interval = THREE.MathUtils.lerp(1.25, 0.48, THREE.MathUtils.clamp((this.dreadLevel - 0.35) / 0.65, 0, 1));
      if (this.heartbeatAccum >= interval) {
        this.heartbeatAccum = 0;
        this.audio.playOneShot('sfx_heartbeat', {
          volume: 0.14 + this.dreadLevel * 0.28,
          rate: 0.95 + this.dreadLevel * 0.16,
          lowpassHz: 320,
        });
      }
    }
  }

  private updateGreenHUD(): void {
    const t = Math.floor(this.tapeTimeSec);
    const hrs = String(Math.floor(t / 3600)).padStart(2, '0');
    const mins = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
    const secs = String(t % 60).padStart(2, '0');
    this.ui.setCameraStamp(`REC ${hrs}:${mins}:${secs}`);

    // Canon tether meter: reaches ~53m at the bottom of the white concrete bunker!
    let tetherMeters = Math.round(Math.hypot(this.playerPos.x, this.playerPos.z - 28.4));
    if (this.greenZone === 'bunker') {
      tetherMeters = 53;
    } else if (this.greenZone === 'cellar') {
      tetherMeters = Math.max(38, Math.min(44, tetherMeters));
    } else if (this.greenZone === 'house1') {
      tetherMeters = 46;
    } else if (this.greenZone === 'house2') {
      tetherMeters = 51;
    }

    const warn = this.greenWorld.uncleanStealthActive || this.greenWorld.groanTriggered;
    const cableText = this.greenWorld.groanTriggered
      ? `TETHER ${String(tetherMeters).padStart(3, '0')}m · VIBRATION`
      : `TETHER ${String(tetherMeters).padStart(3, '0')}m`;
    this.ui.setCableReadout(cableText, warn, warn ? undefined : '#78d993');
    this.ui.setObjectiveHint(this.greenWorld.getCurrentObjectiveHint(this.greenZone));
    this.ui.setAmmoDisplay(!this.spectating && this.fpRig.pistolDrawn, this.fpRig.ammo, this.fpRig.maxAmmo);
  }

  /**
   * Distinct cabin seats inside Violet's immaculate 4th car so multiplayer teammates sit side-by-side
   * (driver, front passenger, rear-left, rear-right, rear-center) instead of overlapping in one spot!
   */
  private getVioletCleanCarSeat(slot: number): { pos: THREE.Vector3; yaw: number } {
    const seats: Array<{ pos: [number, number, number]; yaw: number }> = [
      { pos: [3.76, -0.14, -4.68], yaw: -0.38 }, // Slot 1: front-left driver seat
      { pos: [4.62, -0.14, -4.68], yaw: 0.38 },  // Slot 2: front-right passenger seat
      { pos: [3.78, -0.14, -3.96], yaw: -0.22 }, // Slot 3: rear-left seat
      { pos: [4.60, -0.14, -3.96], yaw: 0.22 },  // Slot 4: rear-right seat
      { pos: [4.19, -0.14, -3.88], yaw: 0.0 },   // Slot 5: rear-center seat
    ];
    const s = seats[Math.max(0, (slot - 1) % seats.length)];
    return { pos: new THREE.Vector3(...s.pos), yaw: s.yaw };
  }

  private broadcastVioletSnapshotNow(): void {
    if (this.activeArea !== 'violet' || !this.net.isOnline() || !this.net.isHost()) return;
    this.violetSnapshotAccum = 0;
    this.net.hostBroadcastVioletSnapshot(this.violetWorld.getSnapshot(this.tapeTimeSec));
  }

  private broadcastRedSnapshotNow(): void {
    if (this.activeArea !== 'red' || !this.net.isOnline() || !this.net.isHost()) return;
    if (!(this.level instanceof RedTestWorld)) return;
    this.redSnapshotAccum = 0;
    this.net.hostBroadcastRedSnapshot(this.level.getSnapshot(this.tapeTimeSec));
  }

  private createVioletWorld(): VioletTestWorld {
    let lampsSaid = 0;
    const citySeen = new Set<string>();
    const repeatableCityIds = new Set([
      'hotel_bell',
      'f114_bar',
      'f114_model',
    ]);
    let bellCount = 0;
    // Nobody narrates the city. Control only answers the few things you stop and touch.
    const say = (id: string): void => {
      if (!this.voice.busy) this.voice.line(id, false);
    };
    const onCityEvent = (id: string, pos?: THREE.Vector3): void => {
      if (this.activeArea !== 'violet' || this.spectating) return;
      if (id === 'peeker') {
        // Recurring (already throttled by the city): only a quiet swell so it never spams.
        this.audio.playSubDrop(0.2, 0.9, pos);
        this.glitchLevel = Math.max(this.glitchLevel, 0.12);
        return;
      }
      const isRepeatable = repeatableCityIds.has(id);
      if (!isRepeatable) {
        if (citySeen.has(id)) return;
        citySeen.add(id);
      }
      switch (id) {
        case 'peeker_first':
          // Pure visual & low sub-bass dread — never narrate a corner peeker or ruin the doubt!
          this.audio.playSubDrop(0.38, 1.3);
          this.audio.playOneShot('sfx_static_burst', { volume: 0.24, lowpassHz: 1500, maxDuration: 0.22 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.22);
          break;
        case 'midtown_enter':
          this.audio.playSubDrop(0.42, 1.3);
          this.glitchLevel = Math.max(this.glitchLevel, 0.18);
          if (!this.voice.busy) this.voice.line('violet_city_midtown', false);
          break;
        case 'core_enter':
          this.audio.playSubDrop(0.48, 1.4);
          this.glitchLevel = Math.max(this.glitchLevel, 0.22);
          break;
        case 'home_interior':
          this.audio.playSubDrop(0.36, 1.2);
          this.horror.holdBreath(3.1);
          this.glitchLevel = Math.max(this.glitchLevel, 0.18);
          break;
        case 'home_tv':
          this.audio.playOneShot('sfx_switch', { volume: 0.4, rate: 0.8 });
          this.audio.playOneShot('sfx_static_burst', { volume: 0.2, lowpassHz: 1100, maxDuration: 2.6 });
          window.setTimeout(() => {
            if (this.activeArea !== 'violet') return;
            this.audio.playOneShot('sfx_switch', { volume: 0.6, rate: 0.7, position: pos, refDistance: 3 });
            this.horror.holdBreath(2.6);
          }, 9000);
          break;
        case 'diner_jukebox':
          this.audio.playOneShot('sfx_switch', { volume: 0.42, rate: 0.75 });
          this.horror.hymn({ power: 0.7, slow: 1.6, detune: -420 });
          break;
        case 'icecream_truck':
          this.audio.playOneShot('sfx_creak', { volume: 0.36, rate: 0.8, maxDuration: 0.8 });
          this.audio.playSubDrop(0.28, 1.1);
          say('violet_city_icecream');
          break;
        case 'park_swing':
          this.audio.playOneShot('sfx_creak', { volume: 0.42, rate: 1.35, maxDuration: 0.8 });
          this.audio.playSubDrop(0.32, 1.1);
          this.glitchLevel = Math.max(this.glitchLevel, 0.16);
          break;
        case 'cemetery':
          this.audio.playOneShot('sfx_static_burst', { volume: 0.24, lowpassHz: 1500, maxDuration: 0.25 });
          this.audio.playSubDrop(0.34, 1.2);
          break;
        case 'diner':
          this.audio.playOneShot('sfx_switch', { volume: 0.32 });
          this.audio.playSubDrop(0.28, 1.0);
          break;
        case 'diner_menu':
          this.audio.playOneShot('sfx_switch', { volume: 0.24, rate: 1.4 });
          say('violet_city_menu');
          break;
        case 'marquee':
          this.audio.playOneShot('sfx_static_burst', { volume: 0.22, lowpassHz: 1700, maxDuration: 0.24 });
          this.audio.playSubDrop(0.3, 1.0);
          break;
        case 'cinema_lobby':
          this.audio.playOneShot('sfx_creak', { volume: 0.34, rate: 0.9, maxDuration: 0.8 });
          this.audio.playSubDrop(0.26, 1.0);
          break;
        case 'tv_wall':
          this.audio.playOneShot('sfx_switch', { volume: 0.5, rate: 0.6 });
          this.audio.playSubDrop(0.5, 1.8);
          this.horror.holdBreath(3.2);
          window.setTimeout(() => this.activeArea === 'violet' && say('violet_city_tvwall'), 3600);
          break;
        case 'laundromat':
          this.audio.playOneShot('sfx_clasp', { volume: 0.38, rate: 1.2, maxDuration: 0.4 });
          this.audio.playSubDrop(0.28, 1.0);
          break;
        case 'laundromat_change':
          this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 1.75, maxDuration: 0.42 });
          say('violet_city_change');
          break;
        case 'statue':
          this.audio.playSubDrop(0.48, 1.4);
          this.audio.playOneShot('sfx_wire_twang', { volume: 0.2, rate: 0.6 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.24);
          say('violet_city_statue');
          break;
        case 'plaza_subway':
          this.audio.playOneShot('sfx_static_burst', { volume: 0.26, lowpassHz: 1500, maxDuration: 0.28 });
          this.audio.playSubDrop(0.34, 1.2);
          say('violet_city_subway2');
          break;
        case 'mannequins':
          this.audio.playSubDrop(0.52, 1.5);
          this.glitchLevel = Math.max(this.glitchLevel, 0.2);
          say('violet_city_mannequins');
          break;
        case 'ticker':
          this.audio.playOneShot('sfx_static_burst', { volume: 0.24, lowpassHz: 1600, maxDuration: 0.25 });
          say('violet_city_ticker');
          break;
        case 'mercer':
          this.audio.playOneShot('sfx_creak', { volume: 0.42, rate: 0.74, maxDuration: 0.85 });
          this.audio.playOneShot('sfx_clasp', { volume: 0.34, rate: 0.82 });
          say('violet_city_mercer');
          break;
        case 'hotel_lobby':
          this.audio.playSubDrop(0.38, 1.2);
          this.audio.playOneShot('sfx_switch', { volume: 0.28, rate: 0.82 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.18);
          break;
        case 'hotel_bell': {
          bellCount++;
          this.audio.playOneShot('sfx_clasp', { volume: 0.5, rate: 1.65, maxDuration: 0.45 });
          this.audio.playOneShot('sfx_clasp', { volume: 0.32, rate: 1.9, maxDuration: 0.45 });
          this.audio.playSubDrop(0.24, 0.9);
          if (bellCount === 1) say('violet_city_hotelbell');
          // From the second ring on, somebody rings back. Each time from a little nearer.
          if (bellCount >= 2 && bellCount <= 4 && pos) {
            const from = pos.clone().add(new THREE.Vector3(0, [9, 4.5, 0.4][bellCount - 2], [2, 4, 6][bellCount - 2]));
            window.setTimeout(() => {
              if (this.activeArea !== 'violet') return;
              this.audio.playOneShot('sfx_clasp', { volume: 0.75, rate: 1.6, maxDuration: 0.45, position: from, refDistance: 5, maxDistance: 40 });
              if (bellCount >= 4) this.horror.holdBreath(4);
            }, 2300);
          }
          break;
        }
        case 'f114_bar':
          this.audio.playOneShot('sfx_clasp', { volume: 0.42, rate: 1.5 });
          this.note('Two glasses, poured. One of them has been drunk from.');
          break;
        case 'f114_model':
          this.audio.playSubDrop(0.45, 1.3);
          this.glitchLevel = Math.max(this.glitchLevel, 0.22);
          this.note('The whole city, in brass. Something is lying across the expressway.');
          break;
      }
    };
    return new VioletTestWorld({
      onCityEvent,
      toys: {
        tone: (freq, o) => this.horror.tone(freq, o),
        shot: (id, o) => this.audio.playOneShot(id, o),
        toast: (text) => this.ui.showToast(text),
        note: (text) => this.note(text),
        shake: (n) => (this.shakeIntensity = Math.max(this.shakeIntensity, n)),
        glitch: (n) => (this.glitchLevel = Math.max(this.glitchLevel, n)),
        film: (n) => this.photos.addFilm(n),
        rounds: () => this.fpRig.resetAmmo(),
        openStore: () => {},
      },
      onWipeDirtyCar: () => {
        this.audio.playOneShot('sfx_cough', { volume: 0.72, rate: 0.96 });
        this.audio.playWetDrag(0.32, 0.75);
        this.glitchLevel = Math.max(this.glitchLevel, 0.22);
        this.voice.line('violet_dirty_car_wipe', true);
      },
      onInspectDirtyCar: (num) => {
        this.audio.playOneShot('sfx_cough', { volume: 0.58, rate: 1.04 });
      },
      onEnterCleanCar: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.52, rate: 0.9 });
        this.audio.playOneShot('sfx_slam', { volume: 0.65, rate: 1.05, lowpassHz: 950, maxDuration: 0.45 });
        const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
        const seat = this.getVioletCleanCarSeat(slot);
        this.playerPos.copy(seat.pos);
        this.yaw = seat.yaw;
        this.pitch = -0.06;
        this.voice.line('violet_car_enter', true);
      },
      onInspectDashboard: () => {
        this.audio.playTouchKeyBeep(false);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.34, lowpassHz: 1900, maxDuration: 0.3 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.22);
        this.voice.line('violet_car_dash', true);
      },
      onEscortArrived: () => {
        this.audio.playOneShot('sfx_static_burst', { volume: 0.46, lowpassHz: 2200, maxDuration: 0.35 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.32);
        this.voice.line('violet_escort_here', true);
        this.broadcastVioletSnapshotNow();
      },
      onEscortCutTether: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.5, rate: 0.82, maxDuration: 0.9 });
        this.audio.playOneShot('sfx_clasp', { volume: 0.6, rate: 1.08 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.5, lowpassHz: 2300, maxDuration: 0.4 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.55);
        this.ui.setTapeLabel('SCP-093 // WIRELESS RX · ESCORT-1');
        this.voice.line('violet_tether_cut', true);
        this.broadcastVioletSnapshotNow();
      },
      onExitCleanCarWireless: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.56, rate: 1.0 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2400, maxDuration: 0.42 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.58);
        const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
        this.playerPos.set(2.45 - (slot - 1) * 0.55, 0.0, -4.4 + (slot % 2) * 0.65);
        this.yaw = 0.0;
        this.pitch = 0.0;
        this.ui.setTapeLabel('SCP-093 // WIRELESS RX · ESCORT-1');
        this.voice.line('violet_enter_xea', true);
        const violetEnterGen = this.tapeTimeSec;
        window.setTimeout(() => {
          if (
            this.activeArea === 'violet' &&
            this.violetWorld.currentFloor === 1 &&
            !this.violetWorld.climaxActive &&
            this.tapeTimeSec >= violetEnterGen
          ) {
            this.voice.line('violet_count');
          }
        }, 17000);
      },
      onOpenLobbyPC: () => {
        if (this.spectating || this.activeArea !== 'violet') return;
        this.audio.playFaithfulOSChime();
        this.ui.showLobbyTerminal(
          () => {
            this.audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.6 });
            this.glitchLevel = Math.max(this.glitchLevel, 0.3);
            if (this.net.isOnline()) {
              this.net.sendVioletAction({ action: 'lobby_pc_lockout' });
            } else {
              this.violetWorld.applyAction('lobby_pc_lockout');
            }
            this.voice.line('violet_lobby_pc_dead');
          },
          (err) => this.audio.playTouchKeyBeep(err)
        );
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
      },
      onInspectBrokenElevator: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.45, rate: 0.72, maxDuration: 0.9 });
        this.note('The cables have been cut from above. Warm air is coming up.');
      },
      onOpenElevatorKeypad: () => {
        if (this.spectating || this.violetElevSeq || this.activeArea !== 'violet') return;
        this.audio.playTouchKeyBeep(false);
        const canReturnGround = this.violetWorld.watchersPanicDone && this.violetWorld.binderTaken;
        if (this.violetWorld.watchersPanicDone && !this.violetWorld.binderTaken) {
          this.note('The binder is still on the reception desk.');
        }
        this.ui.showElevatorKeypadModal({
          currentFloor: this.violetWorld.currentFloor,
          floor74Lit: this.violetWorld.f114Btn74Lit,
          canReturnGround,
          onSelectFloor: (floor) => {
            const act: VioletActionType =
              floor === 114
                ? 'elevator_board_114'
                : floor === 74
                  ? 'elevator_board_74'
                  : 'elevator_board_ground';
            if (this.net.isOnline()) {
              this.net.sendVioletAction({ action: act });
            } else {
              this.violetWorld.applyAction(act);
            }
          },
          onTouchBeep: (err) => this.audio.playTouchKeyBeep(err),
        });
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
      },
      onStartElevatorBoarding: (destFloor) => {
        this.startVioletElevator(destFloor);
      },
      onInspectF114TV: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.35, rate: 0.75 });
        this.note('The screen is dead. The glass is warm.');
      },
      onViewF114South: () => {
        this.audio.playSubDrop(0.55, 1.3);
        this.voice.line('violet_f114_south', true);
      },
      onViewF114North: () => {
        this.note('The expressway is empty. There are handprints on the outside of the glass.');
      },
      onWardEvent: (id, pos) => this.onWardEvent(id, pos),
      onTakeTicket: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.4, rate: 1.7, maxDuration: 0.2 });
        this.ui.showToast('TICKET 093');
        this.note(this.violetWorld.ward.called ? 'A paper ticket. 093. That is the number on the board.' : 'A paper ticket. 093. The board has not got that far.');
      },
      topFloor: {
        onEvent: (id, pos, n = 0) => this.onTopFloorEvent(id, pos, n),
        onNoise: (pos) => {
          this.glitchLevel = Math.max(this.glitchLevel, 0.25);
          this.makeFinaleNoise([pos.x, pos.y, pos.z]);
        },
        onCaught: (strikes, from) => {
          this.horror.stinger(strikes > 1 ? 1.2 : 0.95, 1.6);
          this.glitchLevel = Math.max(this.glitchLevel, 0.75);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.09);
          this.horror.fleshCrunch(this.playerPos, strikes > 1 ? 1.2 : 0.5);
          if (strikes > 1) {
            this.finishLocalVioletKill();
            return;
          }
          // Swatted across the room
          this.horror.earRing(0.6, 2.8);
          this.flashLevel = Math.max(this.flashLevel, 0.3);
          const dx = this.playerPos.x - from.x;
          const dz = this.playerPos.z - from.z;
          const d = Math.hypot(dx, dz) || 1;
          for (let i = 0; i < 12; i++) {
            this.playerPos.x += (dx / d) * 0.24;
            this.playerPos.z += (dz / d) * 0.24;
            resolveHorizontalCollisions(this.playerPos, 0.34, 1.75, this.violetWorld.getCollidersForZone('floor114'));
          }
          if (!this.voice.busy) this.voice.line('violet_fin_heard', true);
        },
      },
      onF114Button74Lit: () => {
        this.voice.line('violet_f114_btn74', true);
      },
      onInspectSignInSheet: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.25 });
        this.note('The last entry says: all patients cleared. Every name above it is the same name.');
      },
      onOpenF74PC: () => {
        if (this.spectating || this.activeArea !== 'violet') return;
        this.audio.playFaithfulOSChime();
        if (this.net.isOnline()) {
          this.net.sendVioletAction({ action: 'inspect_f74_pc' });
        } else {
          this.violetWorld.applyAction('inspect_f74_pc');
        }
        this.ui.showTerminal('DR. BORISIZKI', F74_LEDGER);
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
      },
      onInspectNotepad: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.28 });
        this.note('Handwritten: do not open the capsules after dusk.');
      },
      onOpenBorisizkiDoor: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.55, rate: 0.92, maxDuration: 0.95 });
        this.voice.line('violet_white_hall');
      },
      onInspectEmptyMedCab: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.35, rate: 1.05 });
        this.note('Empty. It smells of formalin.');
      },
      onInspectF74Xrays: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.36, rate: 0.82 });
        this.audio.playSubDrop(0.58, 1.3);
        this.glitchLevel = Math.max(this.glitchLevel, 0.24);
        this.note('Six skulls, one patient. Each week there is less of the face.');
      },
      onPlayF74Tape: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.44, rate: 0.72 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.38, lowpassHz: 1850, maxDuration: 0.4 });
        this.horror.breath(0.35, 0.85);
        this.audio.playSubDrop(0.65, 1.5);
        this.glitchLevel = Math.max(this.glitchLevel, 0.32);
      },
      onInspectF74Specimens: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.32, rate: 1.25 });
        this.note('Amber jars. Tears, batch 093. They are all full.');
      },
      onDetonateC4: () => {
        this.audio.playC4Detonation();
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.055);
        this.flashLevel = 0.85;
        this.glitchLevel = Math.max(this.glitchLevel, 0.65);
        this.voice.line('violet_chamber_open', true);
      },
      onForceSecurityDoor: () => {
        // No explosive: the warped security door is forced off its hinge with metal strain and a dry crack.
        this.audio.playOneShot('sfx_creak', { volume: 0.78, rate: 0.62, maxDuration: 1.3 });
        this.audio.playOneShot('sfx_slam', { volume: 0.62, rate: 0.82, lowpassHz: 900, maxDuration: 0.5 });
        this.audio.playOneShot('sfx_clasp', { volume: 0.58, rate: 0.72 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.03);
        this.glitchLevel = Math.max(this.glitchLevel, 0.42);
        this.flashLevel = Math.max(this.flashLevel, 0.12);
        this.voice.line('violet_door_forced', true);
        this.broadcastVioletSnapshotNow();
      },
      onInspectChartMcZirka: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.32 });
        this.readDocument(DOCUMENTS.violet_chart_mczirka);
      },
      onInspectChartFarafan: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.32 });
        this.readDocument(DOCUMENTS.violet_chart_farafan);
      },
      onWatchersPanicStart: () => {
        this.audio.playSubDrop(0.95, 2.2);
        this.audio.playOneShot('sfx_whisper', { volume: 0.65, rate: 0.86, maxDuration: 2.8 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.55, lowpassHz: 2100, maxDuration: 0.4 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.68);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        this.voice.line('violet_watchers_panic', true);
        this.broadcastVioletSnapshotNow();
      },
      onWatchersEscortRescue: () => {
        this.audio.playOneShot('sfx_whisper', { volume: 0.45, rate: 0.92, maxDuration: 2.0 });
        this.voice.line('violet_watchers_escort', true);
        this.broadcastVioletSnapshotNow();
      },
      onWatchersPanicEnd: () => {
        this.audio.playSubDrop(0.55, 1.1);
        this.voice.line('violet_return_order', true);
        this.broadcastVioletSnapshotNow();
      },
      onTakeLordsTearsBinder: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.48, rate: 1.0 });
        this.readDocument(DOCUMENTS.violet_lords_tears_binder);
      },
      onExpresswayBellow: () => {
        this.audio.playSubDrop(1.0, 3.2);
        this.horror.vacuumDrop(0.7);
        this.glitchLevel = Math.max(this.glitchLevel, 0.4);
        this.fpRig.setPistolDrawn(false);
        this.audio.startLoop('violet_rift', 'amb_mirror', {
          volume: 0.3,
          category: 'ambience',
          position: this.violetWorld.getExtractionRiftPos(),
          fadeInSec: 0.6,
        });
        this.voice.line(['violet_fin_intro', 'violet_fin_rule'], true);
        this.broadcastVioletSnapshotNow();
      },
      onUncleanCaughtPlayer: () => {
        this.horror.fleshCrunch(this.playerPos, 1.25);
        this.horror.stinger(1.2, 2.0);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.09);
        this.finishLocalVioletKill();
      },
      finale: {
        onBreath: (sec, pos, taken, cycle) => {
          this.horror.colossusBreath(sec, pos);
          if (cycle === 0) lampsSaid = 0;
          if (taken > lampsSaid) {
            lampsSaid = taken;
            if (taken < 4) window.setTimeout(() => this.violetWorld.climaxActive && !this.localDead && this.voice.line(`violet_fin_lost_${taken}`), 700);
          }
        },
        onInhale: (pos) => {
          this.voice.clear();
          this.horror.colossusInhale(pos);
          this.audio.playSubDrop(0.7, 1.6);
        },
        onHush: (sec) => this.horror.holdBreath(sec),
        onLampOut: (pos) => {
          this.audio.playOneShot('sfx_switch', { volume: 0.9, rate: 0.8, position: pos, refDistance: 7, maxDistance: 60 });
          window.setTimeout(() => this.horror.fleshCrunch(pos, 0.35), 380);
        },
        onDrop: (pos) => {
          this.audio.playOneShot('sfx_clasp', { volume: 0.8, rate: 0.6, position: pos, refDistance: 7, maxDistance: 60 });
        },
        onSpared: () => {
          const toys = this.violetWorld.toys;
          if (!toys.gnomeLoyal) return false;
          const at = new THREE.Vector3(this.playerPos.x > 0 ? -5 : 5, 0, Math.max(-15, this.playerPos.z - 7));
          toys.gnomeSteps(at);
          this.makeFinaleNoise([at.x, 0, at.z]);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.03);
          window.setTimeout(() => this.activeArea === 'violet' && this.note('Something squeaked. It was not you.'), 1200);
          return true;
        },
        onHeard: (strikes) => {
          this.horror.stinger(strikes > 1 ? 1.2 : 0.8, 1.6);
          this.horror.earRing(0.4, 2.2);
          this.glitchLevel = Math.max(this.glitchLevel, 0.6);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.05);
          this.makeFinaleNoise([this.playerPos.x, this.playerPos.y, this.playerPos.z]);
          if (strikes < 2) window.setTimeout(() => !this.localDead && this.voice.line('violet_fin_heard', true), 900);
        },
        onSlam: (pos) => {
          this.audio.playOneShot('sfx_slam', { volume: 0.95, rate: 0.5, lowpassHz: 640, position: pos, refDistance: 7, maxDistance: 70 });
          this.audio.playSubDrop(0.8, 1.6);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.06);
        },
        onHandfall: (pos) => {
          const near = THREE.MathUtils.clamp(1 - pos.distanceTo(this.playerPos) / 45, 0, 1);
          this.audio.playOneShot('sfx_step_thud', { volume: 0.95, rate: 0.42, lowpassHz: 520, position: pos, refDistance: 9, maxDistance: 90 });
          this.audio.playOneShot('sfx_slam', { volume: 0.4, rate: 0.42, lowpassHz: 420, maxDuration: 0.7, position: pos, refDistance: 8, maxDistance: 70 });
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.006 + near * near * 0.034);
        },
        onLanded: (pos) => {
          this.audio.playOneShot('sfx_slam', { volume: 1, rate: 0.36, lowpassHz: 700, position: pos, refDistance: 14, maxDistance: 120 });
          this.audio.playOneShot('sfx_screech', { volume: 0.4, rate: 0.6, lowpassHz: 1200, maxDuration: 1.4, position: pos, refDistance: 10, maxDistance: 90 });
          this.audio.playSubDrop(1.0, 2.6);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.1);
          this.glitchLevel = Math.max(this.glitchLevel, 0.5);
        },
        onAllLampsGone: () => this.voice.line('violet_fin_lost_all'),
        onAfterYou: () => this.voice.line('violet_fin_after', true),
      },
      onDiscoverBlankHouse: () => {
        this.horror.holdBreath(4.5);
        this.audio.playSubDrop(0.55, 1.4);
        this.glitchLevel = Math.max(this.glitchLevel, 0.24);
        this.voice.line('violet_city_blank_house', true);
      },
      onDiscoverBlankShop: () => {
        this.audio.playSubDrop(0.52, 1.3);
      },
      onReadCivicNotice: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.34 });
        this.readDocument(DOCUMENTS.violet_civic_notice);
      },
      onExamineHollowWall: () => {
        this.horror.holdBreath(4.2);
        this.audio.playSubDrop(0.72, 1.8);
        this.glitchLevel = Math.max(this.glitchLevel, 0.34);
        this.note('It is only plaster. There is nothing behind it at all.');
      },
      onExamineSubwayDeadEnd: () => {
        this.audio.playSubDrop(0.68, 1.7);
        this.horror.occludedKnock(new THREE.Vector3(53.4, -0.4, 54.0), 3, false);
        this.note('Eleven steps down, then concrete. There are scratches on it, on this side.');
      },
      onUsePhoneBooth: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.45, rate: 1.15 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.26, lowpassHz: 1500, maxDuration: 0.35 });
        this.horror.breath(0.55, 0.95);
        this.note('No dial tone. Someone is breathing, very evenly.');
      },
      onInspectRouteMap: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.28 });
        this.note('The names have been worn off the map. By a finger, going over and over them.');
      },
      onEnterXeaPlaza: () => {
        this.audio.playSubDrop(0.42, 1.2);
      },
      onEnterDowntown: () => {
        this.audio.playSubDrop(0.46, 1.3);
        this.glitchLevel = Math.max(this.glitchLevel, 0.24);
        if (!this.voice.busy) this.voice.line('violet_downtown', false);
      },
      onBlankWallKnock: (pos) => {
        this.horror.knock(pos, 3, 0.46);
      },
      onSeepWhisper: (pos) => {
        this.horror.seepWhisper(pos, 0.92);
      },
      onSeepGrab: (pos) => {
        this.horror.seepGrab(pos, 1.1);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.045);
        this.glitchLevel = Math.max(this.glitchLevel, 0.45);
        this.pitch = Math.max(-1.2, this.pitch - 0.14);
      },
      onSeepShotHit: (pos) => {
        this.audio.playWetDrag(0.6, 0.7);
        this.horror.seepGrab(pos, 0.65);
      },
      onReturnTooEarly: () => {
        this.audio.playTouchKeyBeep(true);
      },
      onReturnThroughRift: () => {
        this.triggerVioletExtractionSequence();
      },
      onNetworkAction: (action, hitUnclean) => {
        if (this.net.isOnline()) {
          this.net.sendVioletAction({ action, hitUnclean });
        } else {
          this.violetWorld.applyAction(action, hitUnclean);
        }
      },
    });
  }

  /** Floor 114, by ear. See violetTopFloor.ts. */
  private onWardEvent(id: WardEvent, pos: THREE.Vector3 | undefined): void {
    if (this.activeArea !== 'violet' || Math.abs(this.camera.position.y - VIOLET_F74_Y) > 6) return;
    const steps = (n: number, volume: number): void => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const at = this.playerPos.clone().add(new THREE.Vector3(Math.cos(a) * 3, 0, Math.sin(a) * 3));
        window.setTimeout(() => this.audio.playOneShot('sfx_step_thud', { volume, rate: 1.1 + Math.random() * 0.5, lowpassHz: 1500, maxDuration: 0.2, position: at, refDistance: 3 }), i * 85 + Math.random() * 60);
      }
    };
    switch (id) {
      case 'tick':
        this.audio.playOneShot('sfx_dipswitch', { volume: 0.45, rate: 0.8, position: pos, refDistance: 5, maxDistance: 30 });
        break;
      case 'cut':
        this.voice.clear();
        this.audio.playOneShot('sfx_slam', { volume: 0.95, rate: 0.75, position: pos, refDistance: 8 });
        this.audio.playSubDrop(0.8, 2.0);
        this.horror.holdBreath(2.0);
        this.glitchLevel = Math.max(this.glitchLevel, 0.4);
        break;
      case 'called':
        this.audio.playElevatorCue('ding');
        this.horror.stinger(0.8, 1.6);
        this.ui.showToast('NOW SERVING 093');
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.02);
        break;
      case 'dark':
        this.audio.playOneShot('sfx_switch', { volume: 0.5, rate: 0.6 });
        steps(9, 0.34);
        break;
      case 'lit':
        this.audio.playOneShot('sfx_static_burst', { volume: 0.3, rate: 1.6, lowpassHz: 3200, maxDuration: 0.18 });
        break;
      case 'near':
        this.horror.breath(Math.random() > 0.5 ? 0.8 : -0.8, 0.9, true);
        this.glitchLevel = Math.max(this.glitchLevel, 0.35);
        this.audio.playOneShot('sfx_whisper', { volume: 0.5, rate: 0.8, maxDuration: 1.2 });
        break;
      case 'seized':
        // They put you back in a chair, to wait
        this.horror.stinger(1.1, 2.0);
        this.horror.earRing(0.5, 2.4);
        this.flashLevel = Math.max(this.flashLevel, 0.4);
        this.glitchLevel = Math.max(this.glitchLevel, 0.9);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.07);
        if (pos) this.playerPos.copy(pos);
        this.yaw = -Math.PI / 2;
        this.pitch = 0;
        this.note('You are by the chairs again. They would like you to wait your turn.');
        break;
      case 'served':
        this.audio.playOneShot('sfx_clasp', { volume: 0.8, rate: 0.8, maxDuration: 0.3 });
        this.horror.vacuumDrop(0.8);
        this.ui.showToast('NOW SERVING 094');
        break;
      case 'open':
        this.audio.playElevatorCue('ding');
        this.audio.playOneShot('sfx_creak', { volume: 0.45, rate: 1.1, maxDuration: 0.8, position: pos, refDistance: 6 });
        break;
      case 'blink':
        this.audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.5, lowpassHz: 1500 });
        this.audio.playSubDrop(0.35, 0.8);
        break;
      case 'child':
        if (pos) this.horror.childHum(pos);
        this.glitchLevel = Math.max(this.glitchLevel, 0.2);
        break;
    }
  }

  private onTopFloorEvent(id: TopEvent, pos: THREE.Vector3 | undefined, n: number): void {
    if (this.activeArea !== 'violet' || Math.abs(this.camera.position.y - VIOLET_F114_Y) > 6) return;
    const hit = (volume: number, rate: number, lowpassHz: number, shake: number): void => {
      this.audio.playOneShot('sfx_slam', { volume, rate, lowpassHz, position: pos, refDistance: 14, maxDistance: 120 });
      this.shakeIntensity = Math.max(this.shakeIntensity, shake);
    };
    switch (id) {
      case 'lamp':
        // Too far off to hear, until it isn't
        this.audio.playOneShot('sfx_switch', { volume: 0.08 + (1 - n / 26) * 0.3, rate: 0.55, lowpassHz: 700 });
        if (n === 0) this.audio.playSubDrop(0.6, 1.6);
        break;
      case 'liftgone':
        this.audio.playOneShot('sfx_slam', { volume: 0.5, rate: 0.8, lowpassHz: 800, maxDuration: 0.5, position: pos, refDistance: 6 });
        this.audio.playElevatorCue('missing_floor_drag');
        break;
      case 'climb':
        hit(0.35 + n * 0.6, 0.36, 160 + n * 420, 0.004 + n * n * 0.03);
        this.audio.playOneShot('sfx_creak', { volume: 0.1 + n * 0.3, rate: 0.5, lowpassHz: 900, maxDuration: 1.2 });
        break;
      case 'hush':
        this.horror.holdBreath(2.4);
        break;
      case 'grip':
        this.horror.glassStress(pos, 1);
        hit(0.7, 0.5, 900, 0.035);
        break;
      case 'face':
        this.voice.clear();
        this.horror.colossusInhale(pos!);
        this.audio.playSubDrop(1.0, 3.0);
        this.glitchLevel = Math.max(this.glitchLevel, 0.45);
        break;
      case 'leave':
        this.horror.colossusBreath(3.2, pos!);
        break;
      case 'roof':
        hit(0.95, 0.4, 520, 0.03);
        if (n > 0.1 && n < 0.3) this.voice.line('violet_f114_north');
        break;
      case 'smash':
        this.audio.playOneShot('sfx_slam', { volume: 1, rate: 0.7, position: pos, refDistance: 14, maxDistance: 90 });
        this.horror.eyeShatter(pos, 1.3);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.08);
        this.flashLevel = Math.max(this.flashLevel, 0.2);
        this.glitchLevel = Math.max(this.glitchLevel, 0.6);
        break;
      case 'tap':
        this.audio.playOneShot('sfx_clasp', { volume: 0.5, rate: 0.55 + Math.random() * 0.12, lowpassHz: 1400, maxDuration: 0.3, position: pos, refDistance: 4, maxDistance: 34 });
        break;
      case 'swipe':
        this.audio.playOneShot('sfx_slam', { volume: 0.7, rate: 0.6, lowpassHz: 900, maxDuration: 0.6, position: pos, refDistance: 5, maxDistance: 40 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.02);
        break;
      case 'ding':
        this.audio.playElevatorCue('ding');
        this.audio.playOneShot('sfx_creak', { volume: 0.5, rate: 1.1, maxDuration: 0.8, position: pos, refDistance: 5 });
        break;
      case 'phone':
        this.audio.playOneShot('sfx_phone', { volume: 1, position: pos, refDistance: 4, maxDistance: 40, maxDuration: 1.6 });
        break;
      case 'coffee':
        this.audio.playOneShot('sfx_static_burst', { volume: 0.7, rate: 0.55, lowpassHz: 3400, maxDuration: 1.0, position: pos, refDistance: 4, maxDistance: 40 });
        this.audio.playOneShot('sfx_creak', { volume: 0.3, rate: 1.9, maxDuration: 0.4, position: pos, refDistance: 4, maxDistance: 40 });
        break;
      case 'box':
        this.horror.hymn({ pos, power: 1.1, slow: 0.8, detune: 1200 });
        break;
      case 'broken':
        this.horror.hymnStop(0.05);
        this.audio.playOneShot('sfx_slam', { volume: 0.95, rate: 0.9, position: pos, refDistance: 6, maxDistance: 50 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.03);
        break;
      case 'doors':
        // Fingers, in the gap
        this.audio.playOneShot('sfx_slam', { volume: 1, rate: 0.62, position: pos, refDistance: 8 });
        this.audio.playOneShot('sfx_screech', { volume: 0.5, rate: 0.8, maxDuration: 1.4, position: pos, refDistance: 6 });
        this.horror.stinger(0.9, 1.4);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.07);
        break;
    }
  }

  private startVioletLoops(): void {
    this.audio.stopAllLoops(0.4);
    this.audio.startLoop('violet_wind', 'amb_wind', {
      volume: 0.34,
      category: 'ambience',
      lowpassHz: 780,
      fadeInSec: 1.4,
    });
    this.audio.startLoop('violet_drone', 'music_dyne', {
      volume: 0.08,
      category: 'music',
      lowpassHz: 240,
      fadeInSec: 2.0,
    });
    this.audio.startLoop('violet_fluor', 'amb_fluorescent', {
      volume: 0.0,
      category: 'ambience',
      lowpassHz: 1100,
      fadeInSec: 0.6,
    });
    this.audio.startLoop('violet_static', 'amb_static', {
      volume: 0.0,
      category: 'ambience',
      lowpassHz: 1950,
      fadeInSec: 0.6,
    });
    this.audio.startLoop('violet_rift', 'amb_mirror', {
      volume: 0.26,
      category: 'ambience',
      position: this.violetWorld.getExtractionRiftPos(),
      fadeInSec: 1.0,
    });
  }

  private enterVioletTest(_crossingColor?: DiscColor): void {
    this.audio.unlock();
    this.leaveLevel();
    this.voice.clear();
    this.inTitle = false;
    this.activeArea = 'violet';
    this.violetZone = 'street';
    this.underground = false;
    this.shaftSeq = null;
    this.greenLadderSeq = null;
    this.greenShaftScareSeq = null;
    this.climbRollOffset = 0;
    this.violetElevSeq = null;
    this.violetWorld.setElevatorBoarding(null);
    this.violetEpilogueSeq = null;
    this.mirrorPlaceSeq = null;
    this.remoteMirrorSeq = null;
    this.giantKillTimer = -1;
    this.localDead = false;
    this.localExtracted = false;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.mpRoundEnded = false;
    this.tapeTimeSec = 0;
    this.extractionTriggered = false;
    this.dropoutBlackTimer = 0;
    this.violetStinkCoughCooldown = 0;
    this.ui.setSpectatorBanner(null);

    if (this._violetWorld) {
      this.releaseScene(this._violetWorld.scene);
    }
    this.wetFeet.reset();
    this.thirteenth.reset();
    this._violetWorld = this.createVioletWorld();
    this.violetWorld.isNetworkClient = this.net.isOnline() && !this.net.isHost();
    const otherHumans = Math.max(0, (this.net.lobby?.players.length ?? 1) - 1);
    this.violetWorld.setCoopTeammateCount(otherHumans);

    this.dreadLevel = 0.10;
    this.glitchLevel = 0.52;
    this.flashLevel = 0.18;

    this.fpRig.setEquipped(true);
    this.fpRig.setDiscColor(this.store.data.discColor);
    this.fpRig.setShowDiscInHand(false);
    this.fpRig.resetAmmo();
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.photos.loadFilm();
    this.attachCamera(this.violetWorld.scene);
    this.syncRemoteAvatarsToScene(this.violetWorld.scene);

    const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
    const xOff = this.net.isOnline() ? (slot - 1 - ((this.net.lobby?.players.length ?? 1) - 1) * 0.5) * 1.25 : 0;
    this.playerPos.set(VIOLET_SPAWN_POS.x + xOff, VIOLET_SPAWN_POS.y, VIOLET_SPAWN_POS.z);
    this.yaw = this.violetWorld.spawnYaw;
    this.pitch = 0.0;
    this.playerVelY = 0;
    this.input.clearMouseDelta();

    if (this.pendingVioletSnapshot) {
      const snap = this.pendingVioletSnapshot;
      this.pendingVioletSnapshot = null;
      this.tapeTimeSec = snap.tapeTimeSec;
      this.violetWorld.applySnapshot(snap);
      // Joiner placement: put late arrivals on the host's current floor (never copy currentFloor into state;
      // every peer derives its own floor from Y each frame).
      if (this.net.isOnline()) {
        const f = snap.currentFloor;
        if (f === 114 || f === 74) {
          const cab = this.violetWorld.getElevatorCabInfo(f);
          this.playerPos.set(cab.centerX, cab.floorY, cab.outsideZ);
          this.yaw = cab.faceYaw;
          this.violetZone = f === 114 ? 'floor114' : 'floor74';
        } else {
          this.playerPos.set(2.45 - (slot - 1) * 0.55, 0.0, 8.4);
          this.yaw = 0.0;
          this.violetZone = 'street';
        }
        this.pitch = 0.0;
      }
    }
    this.violetSnapshotAccum = 0;

    this.startVioletLoops();

    this.ui.showPlaying();
    this.ui.setTapeLabel('SCP-093 // VIOLET TEST · TETHER CH-03');
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);

    this.voice.line('violet_intro');
  }

  private collectVioletPlayers(): VioletPlayerRef[] {
    const list: VioletPlayerRef[] = [];
    if (!this.localDead && !this.localExtracted && !this.spectating) {
      list.push({
        id: this.net.myId || 'local',
        slot: this.net.getMyPlayerInfo()?.slot ?? 1,
        pos: this.playerPos.clone(),
        running: this.lastSpeedRatio > 0.8,
      });
    }
    if (this.net.isOnline()) {
      for (const av of this.remoteAvatars.values()) {
        if (!av.alive || av.extracted || av.currentArea !== 'violet') continue;
        list.push({
          id: av.peerId,
          slot: av.slot,
          pos: av.currentPos.clone(),
          running: av.moveSpeed > 0.8,
        });
      }
    }
    list.sort((a, b) => a.slot - b.slot);
    return list;
  }

  private startVioletElevator(targetFloor: 1 | 114 | 74): void {
    const fromFloor = this.violetWorld.currentFloor;
    if (fromFloor === targetFloor || this.violetElevSeq) return;
    this.audio.playElevatorCue('ding');
    this.audio.playOneShot('sfx_creak', { volume: 0.42, rate: 1.05, maxDuration: 0.65 });
    const duration = targetFloor === 114 ? 8.4 : targetFloor === 74 ? 5.6 : fromFloor === 74 ? THIRTEEN_RIDE : 6.0;
    this.violetWorld.setElevatorDoorsTarget(fromFloor, 1);
    this.violetWorld.setElevatorBoarding(fromFloor);
    this.violetWorld.setElevatorDisplay(fromFloor, String(fromFloor), false);
    this.violetWorld.setElevatorDisplay(targetFloor, String(targetFloor), false);
    this.violetElevSeq = {
      phase: 'boarding',
      fromFloor,
      toFloor: targetFloor,
      elapsed: 0,
      phaseElapsed: 0,
      allPlayersInElapsed: 0,
      duration,
      currentDisplayFloor: fromFloor,
      passed13: false,
      passed113: false,
      cabOffsetX: 0,
      cabOffsetZ: 0,
    };
  }

  private closeVioletElevator(seq: VioletElevatorSequence): void {
    const cab = this.violetWorld.getElevatorCabInfo(seq.fromFloor);
    // Everyone keeps the spot they stood in, so five people never stack
    seq.cabOffsetX = THREE.MathUtils.clamp(this.playerPos.x - cab.centerX, -1.52, 1.52);
    seq.cabOffsetZ = THREE.MathUtils.clamp(this.playerPos.z - cab.centerZ, -1.35, 1.35);
    seq.phase = 'closing';
    seq.phaseElapsed = 0;
    this.violetWorld.setElevatorDoorsTarget(seq.fromFloor, 0);
    if (seq.fromFloor === 114) this.violetWorld.topFloor.departed();
    this.audio.playOneShot('sfx_clasp', { volume: 0.52, rate: 0.85 });
  }

  private updateVioletElevator(dt: number): void {
    const seq = this.violetElevSeq;
    if (!seq) return;
    seq.phaseElapsed += dt;

    if (seq.phase === 'boarding') {
      const cab = this.violetWorld.getElevatorCabInfo(seq.fromFloor);
      const players = this.collectVioletPlayers().filter(
        (p) =>
          Math.abs(p.pos.y - cab.floorY) < 4.5 &&
          (seq.fromFloor !== 1 || (Math.abs(p.pos.x) < 12 && p.pos.z < -22))
      );
      const playersInside = players.filter((p) => this.violetWorld.isInsideElevatorCab(p.pos, seq.fromFloor, 0.12));
      const esc = this.violetWorld.getEscortsInsideElevatorCount(seq.fromFloor);

      const allPlayersIn = players.length > 0 && playersInside.length >= players.length;
      const allEscortsIn = esc.inside >= esc.total;

      if (allPlayersIn) {
        seq.allPlayersInElapsed += dt;
      } else {
        seq.allPlayersInElapsed = 0;
        // Cancel boarding if all players walked >12m away for >5s (prevents elevator softlock!)
        const allFar =
          players.length > 0 &&
          players.every((p) => Math.hypot(p.pos.x - cab.centerX, p.pos.z - cab.centerZ) > 12.0);
        if (allFar && seq.phaseElapsed >= 5.0) {
          this.violetElevSeq = null;
          this.violetWorld.setElevatorBoarding(null);
          return;
        }
      }

      if (allPlayersIn && (allEscortsIn || seq.allPlayersInElapsed >= 3.6)) {
        if (!allEscortsIn) {
          this.violetWorld.snapActiveEscortsIntoCab(seq.fromFloor);
        }
        this.closeVioletElevator(seq);
        // Whoever counts everyone in first closes the doors for the whole cab
        if (this.net.isOnline()) this.net.sendVioletAction({ action: 'elevator_depart' });
      }
      return;
    }

    if (seq.phase === 'closing') {
      const cab = this.violetWorld.getElevatorCabInfo(seq.fromFloor);
      // Softly keep player inside the closed cab while doors slide shut
      this.playerPos.x = THREE.MathUtils.lerp(this.playerPos.x, cab.centerX + seq.cabOffsetX, dt * 6);
      this.playerPos.z = THREE.MathUtils.lerp(this.playerPos.z, cab.centerZ + seq.cabOffsetZ, dt * 6);
      this.playerPos.y = cab.floorY;
      if (seq.phaseElapsed >= 1.05) {
        seq.phase = 'transit';
        seq.phaseElapsed = 0;
        seq.elapsed = 0;
        this.audio.playOneShot('sfx_slam', { volume: 0.42, rate: 0.78, lowpassHz: 700, maxDuration: 0.35 });
        this.audio.playElevatorCue('missing_floor_drag');
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.008);
      }
      return;
    }

    if (seq.phase === 'transit') {
      seq.elapsed += dt;
      const t = THREE.MathUtils.clamp(seq.elapsed / seq.duration, 0, 1);

      // Keep player centered in the sealed cab during ascent/descent with realistic rumble
      const fromCab = this.violetWorld.getElevatorCabInfo(seq.fromFloor);
      this.playerPos.set(fromCab.centerX + seq.cabOffsetX, fromCab.floorY, fromCab.centerZ + seq.cabOffsetZ);

      // Non-linear ride curve: lingers noticeably while passing missing floors 13 and 113!
      let rawFloor = Math.round(THREE.MathUtils.lerp(seq.fromFloor, seq.toFloor, t));
      if (rawFloor === 13) rawFloor = seq.toFloor > seq.fromFloor ? 12 : 14;
      if (rawFloor === 113) rawFloor = seq.toFloor > seq.fromFloor ? 112 : 114;
      seq.currentDisplayFloor = rawFloor;
      if (seq.fromFloor === 74 && seq.toFloor === 1) {
        seq.currentDisplayFloor = this.thirteenth.update(seq.elapsed, dt, this.clock.elapsedTime, this.violetWorld, this.camera);
      }

      if (seq.toFloor === 114 && !seq.passed13 && t > 0.13) {
        seq.passed13 = true;
        this.voice.line('violet_elevator_13');
        this.horror.holdBreath(5.5);
        this.audio.playElevatorCue('missing_floor_drag');
        this.audio.playOneShot('sfx_slam', { volume: 0.58, rate: 0.65, lowpassHz: 750, maxDuration: 0.45 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.36);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        this.violetWorld.setElevatorCabLight(1, 'emergency');
        window.setTimeout(() => this.violetWorld.setElevatorCabLight(1, 'normal'), 1350);
      }
      if (seq.toFloor === 114 && t > 0.13 && t < 0.28) {
        seq.currentDisplayFloor = 13;
      }
      // Red in-cab LED floor display follows the ride (including the impossible bold 013).
      this.violetWorld.setElevatorDisplay(
        seq.fromFloor,
        String(seq.currentDisplayFloor),
        seq.currentDisplayFloor === 13
      );
      if (seq.toFloor === 114 && !seq.passed113 && t > 0.82) {
        seq.passed113 = true;
        this.audio.playElevatorCue('missing_floor_drag');
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.01);
      }

      this.shakeIntensity = Math.max(this.shakeIntensity, 0.0032);

      if (t >= 1) {
        const dest = seq.toFloor;
        this.audio.playElevatorCue('ding');
        this.audio.playOneShot('sfx_creak', { volume: 0.44, rate: 1.12, maxDuration: 0.7 });
        this.violetWorld.setElevatorDisplay(seq.fromFloor, String(dest), false);
        this.violetWorld.setElevatorDisplay(dest, String(dest), false);

        const act: VioletActionType =
          dest === 114 ? 'elevator_go_114' : dest === 74 ? 'elevator_go_74' : 'elevator_go_ground';
        if (!this.net.isOnline() || this.net.isHost()) {
          if (this.net.isOnline()) {
            this.net.sendVioletAction({ action: act });
          } else {
            this.violetWorld.applyAction(act);
          }
        } else {
          this.violetWorld.applyAction(act);
        }

        // Move player seamlessly into the identical cab spot on the destination floor & open the doors!
        const destCab = this.violetWorld.getElevatorCabInfo(dest);
        const flipZ = (seq.fromFloor === 74) !== (dest === 74) ? -1 : 1;
        this.playerPos.set(
          destCab.centerX + seq.cabOffsetX,
          destCab.floorY,
          destCab.centerZ + seq.cabOffsetZ * flipZ
        );
        // Flip camera yaw 180deg when entering/leaving Floor 74 so player faces the opening doors, not the rear wall!
        if (flipZ === -1) this.yaw += Math.PI;
        this.violetZone = dest === 114 ? 'floor114' : dest === 74 ? 'floor74' : 'lobby';
        this.violetWorld.setElevatorDoorsTarget(dest, 1);
        // Held in their places until the doors open
        this.violetWorld.setElevatorBoarding(null);
        seq.phase = 'opening';
        seq.phaseElapsed = 0;

        if (dest === 114) {
          this.voice.line('violet_f114_arrive');
        } else if (dest === 74) {
          this.voice.line('violet_f74_arrive');
        } else {
          this.voice.line('violet_ground_return');
        }
      }
      return;
    }

    // phase === 'opening': doors slide open while players & guards step straight out!
    if (seq.phaseElapsed >= 1.25) {
      this.violetElevSeq = null;
    }
  }

  private updateVioletAudioCrossfade(dt: number): void {
    const inStreet = this.violetZone === 'street';
    const inF114 = this.violetZone === 'floor114';
    const inLobby = this.violetZone === 'lobby';
    const inF74 = this.violetZone === 'floor74';

    this.audio.setLoopVolume('violet_wind', inStreet ? 0.36 : inF114 ? 0.44 : 0.04, 0.5);
    this.audio.setLoopVolume('violet_fluor', inLobby ? 0.14 : inF74 ? 0.20 : 0.0, 0.4);
    this.audio.setLoopVolume('violet_drone', 0.08 + this.dreadLevel * 0.28, 0.5);
    this.audio.setLoopVolume(
      'violet_static',
      this.violetWorld.wirelessActive ? 0.055 + this.dreadLevel * 0.09 : 0.0,
      0.4
    );

    // Canon rank stench cough if lingering right beside dirty brown-filled cars!
    if (this.violetStinkCoughCooldown > 0) this.violetStinkCoughCooldown -= dt;
    if (inStreet && !this.violetWorld.insideCleanCar && !this.violetWorld.climaxActive && this.violetStinkCoughCooldown <= 0) {
      const nearDirty =
        Math.hypot(this.playerPos.x + 4.6, this.playerPos.z - 5.2) < 3.4 ||
        Math.hypot(this.playerPos.x + 5.0, this.playerPos.z + 6.2) < 3.4 ||
        Math.hypot(this.playerPos.x - 5.2, this.playerPos.z - 7.8) < 3.4;
      if (nearDirty) {
        this.violetStinkCoughCooldown = 8.5;
        this.audio.playOneShot('sfx_cough', { volume: 0.48, rate: 0.94 + Math.random() * 0.12 });
      }
    }

    if (!this.spectating && this.dreadLevel > 0.38) {
      this.heartbeatAccum += dt;
      const interval = THREE.MathUtils.lerp(1.2, 0.46, THREE.MathUtils.clamp((this.dreadLevel - 0.38) / 0.62, 0, 1));
      if (this.heartbeatAccum >= interval) {
        this.heartbeatAccum = 0;
        this.audio.playOneShot('sfx_heartbeat', {
          volume: 0.15 + this.dreadLevel * 0.28,
          rate: 0.96 + this.dreadLevel * 0.18,
          lowpassHz: 320,
        });
      }
    } else {
      this.heartbeatAccum = 0;
    }
  }

  private updateVioletHUD(): void {
    if (this.violetEpilogueSeq) {
      const late = this.violetEpilogueSeq.elapsed >= 7.8;
      this.ui.setTapeLabel(late ? 'ESCORT 4 // CAMERA RECOVERED' : 'ESCORT 4 // BODYCAM');
      this.ui.setCameraStamp(late ? 'PLAYBACK · +01:05' : 'REC · LIVE');
      this.ui.setCableReadout(late ? 'WIRELESS RX · NO CARRIER' : 'WIRELESS RX · SIGNAL DEGRADED', true);
      this.ui.setObjectiveHint(null);
      this.ui.setAmmoDisplay(false, 0);
      return;
    }

    const t = Math.floor(this.tapeTimeSec);
    const hrs = String(Math.floor(t / 3600)).padStart(2, '0');
    const mins = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
    const secs = String(t % 60).padStart(2, '0');
    this.ui.setCameraStamp(`REC ${hrs}:${mins}:${secs}`);

    if (this.violetElevSeq) {
      const seq = this.violetElevSeq;
      if (seq.phase === 'boarding') {
        const cab = this.violetWorld.getElevatorCabInfo(seq.fromFloor);
        const players = this.collectVioletPlayers().filter((p) => Math.abs(p.pos.y - cab.floorY) < 4.5);
        const pIn = players.filter((p) => this.violetWorld.isInsideElevatorCab(p.pos, seq.fromFloor, 0.12)).length;
        const esc = this.violetWorld.getEscortsInsideElevatorCount(seq.fromFloor);
        this.ui.setCableReadout(
          `BOARDING ELEVATOR · FL ${String(seq.fromFloor).padStart(3, '0')} → ${String(seq.toFloor).padStart(3, '0')}`,
          false,
          '#c7a6f7'
        );
        this.ui.setObjectiveHint(
          players.length > 1 ? `GET IN · ${pIn}/${players.length}` : pIn ? 'WAIT FOR THEM' : 'GET IN'
        );
      } else if (seq.phase === 'opening') {
        this.ui.setCableReadout(
          `ARRIVED · FL ${String(seq.toFloor).padStart(3, '0')}`,
          false,
          '#c7a6f7'
        );
        this.ui.setObjectiveHint(null);
      } else {
        const is13 = seq.currentDisplayFloor === 13;
        this.ui.setCableReadout(
          is13
            ? 'X.E.A. ELEVATOR · FL 013 [UNLISTED]'
            : `X.E.A. ELEVATOR · FL ${String(seq.currentDisplayFloor).padStart(3, '0')}`,
          is13,
          is13 ? '#ff4b4b' : '#c7a6f7'
        );
        this.ui.setObjectiveHint(is13 ? 'FLOOR 13 DOES NOT EXIST' : null);
      }
      this.ui.setAmmoDisplay(false, 0);
      return;
    }

    if (this.violetWorld.wirelessActive) {
      const floorStr = `FL ${String(this.violetWorld.currentFloor).padStart(3, '0')}`;
      const sigStrength = this.violetWorld.climaxActive ? 'WEAK' : this.violetWorld.currentFloor === 1 ? 'LOCK' : 'INTERF.';
      this.ui.setCableReadout(`WIRELESS ${sigStrength} · ${floorStr}`, this.violetWorld.climaxActive, '#c7a6f7');
    } else {
      const riftPos = this.violetWorld.getExtractionRiftPos();
      const m = Math.round(Math.hypot(this.playerPos.x - riftPos.x, this.playerPos.z - riftPos.z));
      this.ui.setCableReadout(`TETHER ${String(m).padStart(3, '0')}m`, false, '#c7a6f7');
    }
    this.ui.setObjectiveHint(this.violetWorld.getCurrentObjectiveHint());
    this.ui.setAmmoDisplay(!this.spectating && this.fpRig.pistolDrawn, this.fpRig.ammo, this.fpRig.maxAmmo, this.fpRig.strange);
  }

  private triggerVioletExtractionSequence(): void {
    if (this.extractionTriggered || this.localDead) return;
    this.extractionTriggered = true;
    this.localExtracted = true;
    this.voice.clear();
    this.audio.playOneShot('sfx_static_burst', { volume: 0.72, lowpassHz: 2400, maxDuration: 0.55 });
    this.audio.playSubDrop(0.92, 1.8);
    this.glitchLevel = 0.95;
    this.flashLevel = 0.45;

    if (this.net.isOnline()) {
      this.markLocalLobbyStatusOptimistic('extracted');
      this.net.sendVioletAction({ action: 'player_extracted' });
      const remaining = this.getAliveUnextractedPeerIds();
      if (remaining.length > 0) {
        this.ui.showToast('YOU ARE OUT. THEY ARE NOT.', 4.0);
        this.enterSpectatorMode('extracted');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    this.startVioletEpilogue();
  }

  private startVioletEpilogue(): void {
    this.violetZone = 'street';
    this.fpRig.setEquipped(false);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.ui.setPrompt(null);
    this.violetEpilogueSeq = { elapsed: 0 };
    this.audio.stopAllLoops(0.6);
    this.ui.showCard('VESPER AVENUE', 'ESCORT-4 CAMERA · RECOVERED · +01:05', '#c7a6f7', 3.2);
  }

  /** A minute after you left: a camera lying in the road, and he is still at the glass. */
  private updateVioletEpilogue(dt: number): void {
    const seq = this.violetEpilogueSeq;
    if (!seq) return;
    const before = seq.elapsed;
    seq.elapsed += dt;
    const e = seq.elapsed;
    this.violetWorld.setEpiloguePose(e, dt);
    const at = (t: number): boolean => before < t && e >= t;
    if (e < 3.4) this.dropoutBlackTimer = 0.2;
    if (at(3.4)) {
      this.dropoutBlackTimer = 0;
      this.audio.startLoop('violet_wind', 'amb_wind', { volume: 0.2, category: 'ambience', lowpassHz: 480, fadeInSec: 0.4 });
    }
    this.camera.position.set(0.72, 0.42, 68.4);
    this.camera.lookAt(-0.25, 1.35, 75.0);
    this.camera.rotateZ(0.13);
    this.glitchLevel = e > 7.0 && e < 7.5 ? 0.6 : 0.18;
    this.dreadLevel = 0.35;
    if (at(5.6)) this.horror.holdBreath(3.2);
    if (at(6.9)) this.horror.stinger(0.55, 1.6);
    if (at(8.6)) {
      this.voice.line('violet_fin_logged', true);
      this.audio.playOneShot('sfx_step_thud', { volume: 0.5, rate: 0.7, position: new THREE.Vector3(-0.5, 0.2, 74), refDistance: 5 });
    }
    if (at(9.4)) this.audio.playOneShot('sfx_step_thud', { volume: 0.5, rate: 0.68, position: new THREE.Vector3(-0.2, 0.2, 76), refDistance: 5 });
    if (at(10.9)) {
      this.audio.playSubDrop(0.8, 1.8);
      this.glitchLevel = 0.8;
    }
    if (e > 12.2) this.dropoutBlackTimer = 0.3;
    if (e >= 16.4) {
      this.violetEpilogueSeq = null;
      this.comeHome('violet');
    }
  }

  private finishLocalVioletKill(): void {
    if (this.localDead || this.spectating || this.graced()) return;
    this.localDead = true;
    this.audio.playSubDrop(1.0, 2.2);
    this.audio.playOneShot('sfx_static_burst', { volume: 0.88, lowpassHz: 2400, maxDuration: 0.45 });
    this.dropoutBlackTimer = 0.35;
    this.voice.clear();

    if (this.net.isOnline()) {
      this.markLocalLobbyStatusOptimistic('dead');
      this.net.sendVioletAction({ action: 'player_killed' });
      const remaining = this.getAliveUnextractedPeerIds();
      if (remaining.length > 0) {
        this.violetWorld.climaxKilledPlayer = false;
        this.enterSpectatorMode('dead');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    this.soloTaken();
  }

  private triggerGreenExtractionSequence(): void {
    if (this.extractionTriggered || this.localDead || this.spectating) return;
    this.extractionTriggered = true;
    this.localExtracted = true;
    this.voice.clear();
    this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2400, maxDuration: 0.5 });
    this.audio.playSubDrop(0.88, 1.6);
    this.glitchLevel = 0.95;
    this.flashLevel = 0.4;

    if (this.net.isOnline()) {
      this.markLocalLobbyStatusOptimistic('extracted');
      this.net.sendGreenAction({ action: 'player_extracted' });
      const remainingRunners = this.getAliveUnextractedPeerIds();
      if (remainingRunners.length > 0) {
        this.enterSpectatorMode('extracted');
        this.ui.showToast('YOU ARE OUT. THEY ARE NOT.');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    this.comeHome('green');
  }

  private startShaft(direction: 'down' | 'up'): void {
    if (this.shaftSeq) return;
    this.shakeIntensity = direction === 'down' ? 0.016 : 0.032;
    this.glitchLevel = Math.max(this.glitchLevel, direction === 'down' ? 0.35 : 0.72);
    this.audio.playOneShot('sfx_clasp', { volume: 0.48, lowpassHz: 1100, maxDuration: 0.7 });

    const topEdge = new THREE.Vector3(0, blueCanonTerrainHeight(0, BLUE_HOLE_Z + 2.4), BLUE_HOLE_Z + 2.4);
    const botTunnel = new THREE.Vector3(0, BLUE_SHAFT_BOTTOM_Y, BLUE_HOLE_Z - 2.6);

    this.shaftSeq = {
      direction,
      progress: 0,
      duration: direction === 'down' ? 7.2 : 5.4,
      startPos: this.playerPos.clone(),
      endPos: direction === 'down' ? botTunnel : topEdge,
      lightSwitchedOn: false,
      creakAccum: 0,
    };

    if (direction === 'up') {
      // Only speak during the involuntary cable surge — let the downward drop stay eerily quiet!
      this.audio.playSubDrop(0.85, 1.5);
      this.voice.line(['blue_pullup_control', 'blue_pullup_subject'], true);
    }
  }

  private updateShaft(dt: number): void {
    const s = this.shaftSeq;
    if (!s) return;

    s.progress = Math.min(1, s.progress + dt / s.duration);
    const p = s.progress;
    const topCenter = new THREE.Vector3(0, 0.0, BLUE_HOLE_Z);
    const botCenter = new THREE.Vector3(0, BLUE_SHAFT_BOTTOM_Y, BLUE_HOLE_Z);

    if (s.direction === 'down') {
      if (p < 0.12) {
        this.playerPos.lerpVectors(s.startPos, topCenter, p / 0.12);
      } else if (p < 0.88) {
        this.playerPos.lerpVectors(topCenter, botCenter, (p - 0.12) / 0.76);
      } else {
        this.playerPos.lerpVectors(botCenter, s.endPos, (p - 0.88) / 0.12);
      }
      if (!s.lightSwitchedOn && p > 0.46) {
        s.lightSwitchedOn = true;
        this.fpRig.setLanternOn(true);
        this.audio.playOneShot('sfx_switch', { volume: 0.48 });
      }
    } else {
      if (p < 0.12) {
        this.playerPos.lerpVectors(s.startPos, botCenter, p / 0.12);
      } else if (p < 0.88) {
        this.playerPos.lerpVectors(botCenter, topCenter, (p - 0.12) / 0.76);
        // Frame-rate independent cable surge rattle!
        if (Math.random() < 1 - Math.exp(-4.8 * dt)) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.016);
          this.glitchLevel = Math.max(this.glitchLevel, 0.32);
        }
      } else {
        this.playerPos.lerpVectors(topCenter, s.endPos, (p - 0.88) / 0.12);
      }
    }

    s.creakAccum += dt;
    if (s.creakAccum > 2.0) {
      s.creakAccum = 0;
      this.audio.playOneShot('sfx_creak', { volume: 0.26, rate: s.direction === 'up' ? 0.85 : 0.65, lowpassHz: 740, maxDuration: 0.8 });
    }

    if (p >= 1) {
      this.playerPos.copy(s.endPos);
      this.underground = s.direction === 'down';
      this.shaftSeq = null;
      this.audio.playOneShot('sfx_step_thud', { volume: 0.54, rate: 0.82 });

      if (this.underground) {
        this.voice.line('blue_bottom');
      } else {
        // Pure eerie wind silence as you emerge back onto the plains — follow the cable back!
        if (this.net.isOnline()) {
          this.net.sendBlueAction({ action: 'return_surface' });
        } else {
          this.blueWorld.activateReturnSurfaceState();
        }
        this.fpRig.setLanternOn(false);
        this.horror.holdBreath(7);
        window.setTimeout(() => {
          if (this.activeArea === 'blue' && !this.sawBendCue) this.voice.line('blue_surface');
        }, 2600);
      }
    }
  }

  private sayOnce(id: string): void {
    if (this.blueCues.has(id)) return;
    this.blueCues.add(id);
    this.voice.line(id);
  }

  /** The one rule of the game. Nobody should be able to skip it by walking quickly. */
  private queueToneRule(): void {
    if (this.store.data.toldAboutTone) return;
    // Not said in co-op, so it must still be said the first time they play alone
    if (!this.voice.line('hub_intro_tone')) return;
    this.store.data.toldAboutTone = true;
    this.store.save();
  }

  private updateCanonStoryTriggers(dt: number): void {
    if (this.activeArea !== 'blue' || this.shaftSeq) return;

    // 0. The walk out. Long enough for the quiet to become a thing in itself.
    if (!this.underground && !this.blueWorld.returnPhaseActive) {
      if (this.playerPos.z < -24) this.sayOnce('blue_walk_1');
      if (this.playerPos.z < -50) this.sayOnce('blue_walk_2');
    }

    // 1. Reaching the crude hole
    if (!this.underground && !this.sawHoleCue && this.playerPos.z < BLUE_HOLE_Z + 8.0) {
      this.sawHoleCue = true;
      this.voice.line('blue_hole');
    }

    // 2. Entering concrete corridor
    if (this.underground && !this.enteredConcreteCue && this.playerPos.z < BLUE_CORRIDOR_START_Z + 1.5) {
      this.enteredConcreteCue = true;
      this.audio.playOneShot('sfx_clasp', { volume: 0.32, rate: 1.25, maxDuration: 0.35 });
      this.voice.line('blue_corridor_all_doors');
    }

    // 2b. Once every core bunker room has been explored, Control orders immediate return (queue cleanly so L-3 lines never chop!)
    if (this.underground && !this.allDoorsDoneCue && this.blueWorld.areAllBunkerDoorsExplored()) {
      this.allDoorsDoneCue = true;
      this.voice.line('blue_all_doors_done', false);
    }

    // 3. Returning down dirt tunnel -> ONLY pull up once EVERY bunker door has been explored!
    if (this.underground && !this.autoPullTriggered && this.playerPos.z > BLUE_HOLE_Z - 2.6) {
      if (this.blueWorld.areAllBunkerDoorsExplored()) {
        this.autoPullTriggered = true;
        this.startShaft('up');
      } else if (this.enteredConcreteCue && this.earlyReturnWarnCooldown <= 0) {
        this.earlyReturnWarnCooldown = 10.0;
        this.voice.line('blue_doors_incomplete', true);
      }
    }

    // 4. Return walk on surface: 90-degree cable bend!
    if (!this.underground && this.blueWorld.returnPhaseActive && !this.sawBendCue && this.playerPos.z > -44) {
      this.sawBendCue = true;
      this.bendCueTimer = 0;
      this.bendTwangPlayed = false;
      this.glitchLevel = Math.max(this.glitchLevel, 0.34);
      this.voice.line('blue_bend');
    }

    // 4b. Silently stage BOTH the 37 Watchers & Giant behind the player's back (NEVER pop in plain view!)
    //     and time a sharp metallic wire TWANG behind them to make them turn around!
    if (!this.underground && this.sawBendCue && !this.sawWatchersCue) {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);

      if (!this.blueWorld.ambushStaged) {
        if (dir.z > 0.12) {
          // Player is facing south/sideways away from -Z -> materialize silently out of view!
          this.blueWorld.stageReturnAmbushBehindPlayer(this.playerPos);
        } else if (this.playerPos.z > -34) {
          // Edge case: player walked backwards staring north the whole way -> hide staging behind a brief tape dropout!
          this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, 0.30);
          this.glitchLevel = Math.max(this.glitchLevel, 0.9);
          this.audio.playOneShot('sfx_static_burst', { volume: 0.65, lowpassHz: 2200, maxDuration: 0.30 });
          this.blueWorld.stageReturnAmbushBehindPlayer(this.playerPos);
        }
      }

      this.bendCueTimer += dt;
      if (this.blueWorld.ambushStaged && !this.bendTwangPlayed && this.bendCueTimer >= 2.2) {
        this.bendTwangPlayed = true;
        this.blueWorld.triggerCableTwang();
        this.audio.playOneShot('sfx_wire_twang', { volume: 0.78, rate: 0.82 });
        this.audio.playSubDrop(0.54, 1.35);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.014);
      }

      // 5. The moment you turn around (-Z), all 37 Watchers AND the Giant are ALREADY standing right there!
      //    Fallback: if you ignore them and sprint past z > -24, arm the climax anyway!
      if (this.blueWorld.ambushStaged && (dir.z < -0.30 || this.playerPos.z > -24)) {
        if (this.net.isOnline()) {
          this.net.sendBlueAction({ action: 'watchers_reveal' });
        } else {
          this.triggerWatchersAndGiantLocal();
        }
      }
    }

    // 6. Auto-extract when sprinting directly into the floating mirror point during return climax!
    if (
      !this.underground &&
      this.blueWorld.returnPhaseActive &&
      !this.extractionTriggered &&
      Math.hypot(this.playerPos.x, this.playerPos.z - 2.6) < 2.1
    ) {
      this.triggerExtractionSequence();
    }
  }

  private updateBlueAudioCrossfade(dt: number): void {
    if (this.activeArea !== 'blue') return;
    const refPos = this.spectating ? this.camera.position : this.playerPos;
    const depthT = THREE.MathUtils.clamp((-1.5 - refPos.y) / 14.0, 0, 1);
    const inCorridor = refPos.y < -40 && refPos.z < BLUE_CORRIDOR_START_Z + 6;
    const humAllowed = inCorridor && !this.blueWorld.isCorridorLightsDeadOrSilenced();

    this.audio.setLoopVolume('plains_wind', THREE.MathUtils.lerp(this.blueWorld.returnPhaseActive ? 0.52 : 0.4, 0.0001, depthT), 0.5);
    this.audio.setLoopVolume('bunker_pressure', THREE.MathUtils.lerp(0.0001, 0.14 + this.dreadLevel * 0.14, depthT), 0.7);
    this.audio.setLoopVolume('bunker_fluorescent', humAllowed ? 0.065 : 0.0001, humAllowed ? 0.8 : 0.12);

    if (this.dreadLevel > 0.48) {
      const rateSec = THREE.MathUtils.lerp(1.05, 0.46, (this.dreadLevel - 0.48) / 0.52);
      this.heartbeatAccum += dt;
      if (this.heartbeatAccum >= rateSec) {
        this.heartbeatAccum = 0;
        const vol = THREE.MathUtils.clamp((this.dreadLevel - 0.45) * 0.68, 0.08, 0.42);
        this.audio.playOneShot('sfx_heartbeat', { volume: vol, lowpassHz: 320, maxDuration: 0.45 });
      }
    } else {
      this.heartbeatAccum = 0;
    }
  }

  private updateCamcorderHUD(): void {
    if (this.activeArea !== 'blue') return;
    const mm = String(Math.floor(this.tapeTimeSec / 60)).padStart(2, '0');
    const ss = String(Math.floor(this.tapeTimeSec % 60)).padStart(2, '0');
    const ff = String(Math.floor((this.tapeTimeSec * 24) % 24)).padStart(2, '0');
    this.ui.setCameraStamp(`REC ${mm}:${ss}:${ff}`);

    let cableText = '';
    let warn = false;
    if (this.shaftSeq?.direction === 'up') {
      cableText = 'TETHER ERR // +100m SURGE';
      warn = true;
    } else if (this.blueWorld.watchersRevealed) {
      cableText = 'TETHER TENSION: MAX';
      warn = true;
    } else if (this.blueWorld.returnPhaseActive) {
      const distFromRift = Math.round(Math.max(0, Math.abs(this.playerPos.z - 2.6)));
      cableText = `TETHER ${String(distFromRift).padStart(3, '0')}m · 90° ANOMALY`;
      warn = this.sawBendCue;
    } else if (this.underground) {
      const horiz = Math.max(0, BLUE_HOLE_Z - this.playerPos.z);
      const total = Math.round(100 + horiz * 1.4);
      cableText = `TETHER ${String(total).padStart(3, '0')}m`;
    } else {
      const dist = Math.round(Math.max(0, -this.playerPos.z));
      const drop = this.shaftSeq ? Math.round(this.shaftSeq.progress * 100) : 0;
      cableText = `TETHER ${String(dist + drop).padStart(3, '0')}m`;
    }
    this.ui.setCableReadout(cableText, warn);
    this.ui.setObjectiveHint(
      this.blueWorld.getCurrentObjectiveHint(this.spectating ? this.camera.position.y < -15 : this.underground)
    );
    this.ui.setAmmoDisplay(!this.spectating && this.fpRig.pistolDrawn, this.fpRig.ammo, this.fpRig.maxAmmo);
  }

  private canOpenPause(): boolean {
    if (this.inTitle) return false;
    if (this.mirrorPlaceSeq || this.violetEpilogueSeq || this.giantKillTimer >= 0) return false;
    if (this.activeArea === 'ending' || this.fadeTarget === 1) return false;
    return true;
  }

  private openPause(): void {
    if (!this.canOpenPause()) return;
    this.pauseOpenedAt = performance.now();
    const canHub = this.activeArea !== 'hub' && this.activeArea !== 'inside' && this.activeArea !== 'ending';
    this.ui.showPause(canHub, this.net.lobby, this.net.myId, this.net.isHost());
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
  }

  private resumeGame(): void {
    this.ui.showPlaying();
    this.ui.runModalClose();
    this.input.clearMouseDelta();
    this.input.requestPointerLock();
  }

  private attachCamera(scene: THREE.Scene): void {
    if (this.camera.parent) this.camera.parent.remove(this.camera);
    scene.add(this.camera);
  }

  private fadeTo(fn: () => void): void {
    if (this.fadeAlpha >= 0.999) {
      fn();
      this.fadeTarget = 0;
      this.fadeDone = null;
      return;
    }
    this.fadeTarget = 1;
    this.fadeDone = () => {
      fn();
      this.fadeTarget = 0;
    };
  }

  private updatePlayer(dt: number): void {
    const s = settingsManager.get();
    const { dx, dy } = this.input.consumeMouseDelta();
    if (this.input.isPointerLocked || this.input.touchMode) {
      const sens = 0.002 * s.mouseSensitivity;
      this.yaw -= dx * sens;
      this.pitch -= dy * sens * (s.invertY ? -1 : 1);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.38, 1.38);
    }

    if (this.shaftSeq) {
      this.updateShaft(dt);
      this.applyCamera(0, dx, dy, dt);
      return;
    }
    if (this.greenShaftScareSeq) {
      this.updateGreenShaftScare(dt);
      this.applyCamera(0, 0, 0, dt);
      return;
    }
    if (this.greenLadderSeq) {
      this.updateGreenLadder(dt);
      this.applyCamera(0, 0, 0, dt);
      return;
    }
    if (this.violetElevSeq) {
      this.updateVioletElevator(dt);
      // During 'boarding' and 'opening', let players walk freely into/out of the elevator cab!
      if (this.violetElevSeq && (this.violetElevSeq.phase === 'closing' || this.violetElevSeq.phase === 'transit')) {
        this.applyCamera(0, dx, dy, dt);
        return;
      }
    }
    if (this.activeArea === 'violet' && this.violetWorld.insideCleanCar) {
      // Each multiplayer unit sits in their own distinct seat inside the immaculate 4th car!
      const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
      const seat = this.getVioletCleanCarSeat(slot);
      this.playerPos.copy(seat.pos);
      this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0.65, dt * 8);
      this.applyCamera(0, dx, dy, dt);
      return;
    }

    if (this.level?.locked) {
      this.lastSpeedRatio = 0;
      this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, dt * 8);
      this.input.consumePress('Space');
      this.applyCamera(0, dx, dy, dt);
      return;
    }

    // Toggle crouch on C (desktop) so fingers never cramp during stealth; Ctrl also holds crouch in fullscreen
    if (this.activeArea === 'inside') {
      this.crouchToggled = false;
    } else if (this.input.consumePress('KeyC')) {
      this.crouchToggled = !this.crouchToggled;
    }
    const allowCtrlCrouch = Boolean(document.fullscreenElement);
    const wantCrouch =
      this.activeArea !== 'inside' &&
      (this.crouchToggled || (allowCtrlCrouch && this.input.isDown('ControlLeft')));

    const rad = 0.34;
    const activeColliders: BoxCollider[] = this.currentColliders();

    // Prevent uncrouching straight into a low ceiling/desk collider!
    const curH = 1.65 - this.crouchBlend * 0.5;
    const canStand = wantCrouch || hasOverheadClearance(this.playerPos, rad, curH, 1.65, activeColliders);
    const crouch = wantCrouch || !canStand;
    const wantSprint = this.input.isDown('ShiftLeft') && !crouch;
    if (wantSprint && this.crouchToggled && canStand) {
      this.crouchToggled = false;
    }
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, crouch ? 1 : 0, 1 - Math.exp(-10 * dt));

    let fwd = 0;
    let right = 0;
    if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) fwd += 1;
    if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) fwd -= 1;
    if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) right += 1;
    if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) right -= 1;
    // Analog thumbstick (touch layer); magnitude scales walk speed for fine control.
    fwd += this.input.touchMoveY;
    right += this.input.touchMoveX;
    const moveMag = Math.hypot(fwd, right);
    const analogScale = Math.min(1, moveMag);

    // Sprint costs breath (~9.5s max sprint, 0.7s recovery pause; never during the Blue return).
    const inBlueClimax = this.activeArea === 'blue' && !this.underground && this.blueWorld.watchersRevealed;
    const climaxAdrenaline = inBlueClimax;
    if (this.staminaExhausted && this.stamina >= 0.18) this.staminaExhausted = false;
    const movingInput = moveMag > 0.001;
    let sprint =
      wantSprint &&
      movingInput &&
      !crouch &&
      this.activeArea !== 'inside' &&
      (!this.staminaExhausted || climaxAdrenaline) &&
      (this.stamina > 0.01 || climaxAdrenaline);
    if (sprint && !climaxAdrenaline) {
      this.stamina = Math.max(0, this.stamina - dt * 0.105);
      this.staminaRegenDelay = 0.7;
      if (this.stamina <= 0.001) {
        this.stamina = 0;
        this.staminaExhausted = true;
        sprint = false;
      }
    } else {
      this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
      if (this.staminaRegenDelay <= 0) {
        this.stamina = Math.min(1, this.stamina + dt * 0.14);
      }
    }
    if (this.activeArea === 'hub' || this.activeArea === 'inside' || this.activeArea === 'ending' || climaxAdrenaline) {
      this.stamina = 1;
      this.staminaExhausted = false;
    }
    this.ui.setStamina(
      this.activeArea === 'hub' || this.activeArea === 'inside' || this.activeArea === 'ending' ? null : this.stamina,
      this.staminaExhausted
    );

    const moveDir = new THREE.Vector3();
    if (moveMag > 0.001) {
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      moveDir.set(-sy * fwd + cy * right, 0, -cy * fwd - sy * right).normalize();
    }

    const worldSlow =
      this.activeArea === 'violet'
        ? this.violetWorld.playerSlowFactor
        : this.activeArea === 'blue'
          ? this.blueWorld.playerSlowFactor
          : this.activeArea === 'green'
            ? this.greenWorld.playerSlowFactor
            : 1;
    const isOutdoors =
      (this.activeArea === 'blue' && !this.underground) ||
      (this.activeArea === 'green' && this.greenZone === 'exterior') ||
      (this.activeArea === 'violet' && this.violetZone === 'street') ||
      Boolean(this.level?.outdoors);
    const WALK_SPEED = isOutdoors ? 2.95 : 2.45;
    const SPRINT_SPEED = 4.65;
    const targetSpeed = (crouch ? 1.38 : sprint ? SPRINT_SPEED : WALK_SPEED) * analogScale * (this.level?.speedScale ?? 1) * worldSlow;
    const targetVX = moveDir.x * targetSpeed;
    const targetVZ = moveDir.z * targetSpeed;
    const accelRate = movingInput ? 14.0 : 12.0;
    const velAlpha = 1 - Math.exp(-accelRate * dt);
    this.moveVelX += (targetVX - this.moveVelX) * velAlpha;
    this.moveVelZ += (targetVZ - this.moveVelZ) * velAlpha;
    if (!movingInput && Math.hypot(this.moveVelX, this.moveVelZ) < 0.02) {
      this.moveVelX = 0;
      this.moveVelZ = 0;
    }

    const before = this.playerPos.clone();
    const px = this.playerPos.x;
    const pz = this.playerPos.z;
    const stepDX = this.moveVelX * dt;
    const stepDZ = this.moveVelZ * dt;

    if (this.isGrounded && this.activeArea !== 'inside' && this.input.consumePress('Space')) {
      this.playerVelY = 2.75;
      this.isGrounded = false;
    }
    this.playerVelY -= 14.0 * dt;
    this.playerPos.y += this.playerVelY * dt;

    const h = 1.65 - this.crouchBlend * 0.5;
    // Prevent jumping through low ceilings!
    this.playerVelY = clampCeilingHit(this.playerPos, rad, h, this.playerVelY, activeColliders);

    if (this.level) {
      moveWithHorizontalCollisions(this.playerPos, stepDX, stepDZ, rad, h, activeColliders);
      this.level.constrain(before, this.playerPos);
      const floorY = this.level.floorAt(this.playerPos.x, this.playerPos.z, this.playerPos.y);
      const onSlope = this.isGrounded && this.playerPos.y - floorY < 0.4;
      if (this.playerPos.y <= floorY || onSlope) {
        this.playerPos.y = floorY;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else if (this.activeArea === 'hub') {
      moveWithHorizontalCollisions(this.playerPos, stepDX, stepDZ, rad, h, activeColliders, this.hubScene.walkBounds);
      if (this.playerPos.y <= 0) {
        this.playerPos.y = 0;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else if (this.activeArea === 'green') {
      const bounds =
        this.greenZone === 'exterior'
          ? { minX: -120, maxX: 90, minZ: -90, maxZ: 60 }
          : undefined;
      moveWithHorizontalCollisions(this.playerPos, stepDX, stepDZ, rad, h, activeColliders, bounds);
      const resolved = this.greenWorld.resolveZoneAndFloor(this.playerPos.x, this.playerPos.z, this.greenZone);
      this.greenZone = resolved.zone;
      this.greenOnSilentStairs = resolved.onSilentStairs;
      this.underground = this.greenZone === 'bunker';
      const onSlope = this.isGrounded && this.playerPos.y - resolved.floorY < 0.42;
      if (this.playerPos.y <= resolved.floorY || onSlope) {
        this.playerPos.y = resolved.floorY;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else if (this.activeArea === 'violet') {
      // Every peer derives their own floor from their own body height so a co-op squad can split across floors
      // (or ride different elevator trips) without host snapshots teleporting anyone.
      const localVioletFloor: 1 | 114 | 74 =
        this.playerPos.y > 60 ? 114 : this.playerPos.y > 20 ? 74 : 1;
      if (this.violetWorld.currentFloor !== localVioletFloor) {
        this.violetWorld.currentFloor = localVioletFloor;
      }
      if (this.violetWorld.currentFloor === 1) {
        this.violetZone = this.playerPos.z < -22.2 && Math.abs(this.playerPos.x) < 10.6 ? 'lobby' : 'street';
      } else if (this.violetWorld.currentFloor === 114) {
        this.violetZone = 'floor114';
      } else {
        this.violetZone = 'floor74';
      }
      const colliders = this.violetWorld.getCollidersForZone(this.violetZone);
      moveWithHorizontalCollisions(this.playerPos, stepDX, stepDZ, rad, h, colliders);
      const targetFloorY =
        this.violetZone === 'floor114'
          ? VIOLET_F114_Y
          : this.violetZone === 'floor74'
            ? VIOLET_F74_Y
            : this.violetZone === 'lobby'
              ? VIOLET_LOBBY_Y
              : this.violetWorld.getStreetGroundHeight(this.playerPos.x, this.playerPos.z);
      const onSlope = this.isGrounded && this.playerPos.y - targetFloorY < 0.35;
      if (this.playerPos.y <= targetFloorY || onSlope) {
        this.playerPos.y = targetFloorY;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else if (!this.underground) {
      moveWithHorizontalCollisions(this.playerPos, stepDX, stepDZ, rad, h, activeColliders, {
        minX: -240,
        maxX: 240,
        minZ: -240,
        maxZ: 80,
      });
      const gy = blueCanonTerrainHeight(this.playerPos.x, this.playerPos.z);
      const onSlope = this.isGrounded && this.playerPos.y - gy < 0.45;
      if (this.playerPos.y <= gy || onSlope) {
        this.playerPos.y = gy;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else {
      moveWithHorizontalCollisions(this.playerPos, stepDX, stepDZ, rad, h, activeColliders);
      if (this.playerPos.y <= BLUE_SHAFT_BOTTOM_Y) {
        this.playerPos.y = BLUE_SHAFT_BOTTOM_Y;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    }

    const dist = Math.hypot(this.playerPos.x - px, this.playerPos.z - pz);
    const speedRatio = dist / Math.max(dt, 0.001) / 4.65;
    // Hauling on the cable is as loud as walking, whatever your feet are doing
    this.lastSpeedRatio = this.coop.hauling ? Math.max(0.45, speedRatio) : speedRatio;

    // Grounded heavy boot landing thud when touching down from a jump/drop
    if (this.isGrounded && !this.wasGrounded && this.activeArea !== 'inside') {
      this.audio.playOneShot('sfx_step_thud', { volume: 0.44, rate: 0.74, lowpassHz: 700 });
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.014);
    }
    this.wasGrounded = this.isGrounded;

    // Unified stride phase driving BOTH footsteps and head-bob in exact sync!
    if (this.isGrounded && dist > 0.0005) {
      const stride = crouch ? 1.28 : sprint ? 2.02 : 1.56;
      const prevPhase = this.stepDistAccum / stride;
      this.stepDistAccum += dist;
      this.bobTime += (dist / stride) * Math.PI;
      if (this.stepDistAccum >= stride && prevPhase < 1) {
        this.stepDistAccum -= stride;
        // Canon Green Test detail: the farmhouse wooden stairs remain completely silent!
        if (this.activeArea === 'green' && this.greenOnSilentStairs) {
          // intentional uncanny silence on the stairs
        } else if (this.activeArea === 'inside') {
          this.audio.playWetDrag(0.16, 0.4);
        } else {
          const onGrass =
            (this.activeArea === 'blue' && !this.underground) ||
            (this.activeArea === 'green' && this.greenZone === 'exterior');
          const snd = onGrass ? 'sfx_step_gravel' : 'sfx_step_thud';
          const vol = onGrass ? (sprint ? 0.30 : 0.19) : sprint ? 0.38 : 0.25;
          this.audio.playOneShot(snd, {
            volume: vol,
            rate: 0.82 + Math.random() * 0.22,
            lowpassHz: onGrass ? 1350 : 820,
          });
          if (onGrass) this.horror.reedBrush(sprint ? 1.15 : 0.72);
        }
      }
    }

    if (!this.level?.cinematic) {
      this.applyCamera(speedRatio, dx, dy, dt);
    }
  }

  private applyCamera(speedRatio: number, mouseDX: number, mouseDY: number, dt: number): void {
    const s = settingsManager.get();
    const eyeH = (this.level?.eyeHeight ?? 1.56) - this.crouchBlend * 0.5;
    const bobAmp = s.headBob && this.isGrounded && !this.shaftSeq ? Math.min(1, speedRatio) * 0.028 : 0;

    // Smooth low-frequency trauma-squared damped camera shake (never harsh Math.random buzzer!)
    let sx = 0;
    let sy = 0;
    let sRoll = 0;
    if (this.shakeIntensity > 0.0005) {
      this.shakeSeed += dt * 26.0;
      const trauma = Math.min(1, this.shakeIntensity / 0.09);
      const amp = trauma * trauma * 0.055;
      sx = (Math.sin(this.shakeSeed * 1.13) * 0.65 + Math.cos(this.shakeSeed * 2.41) * 0.35) * amp;
      sy = (Math.cos(this.shakeSeed * 1.37) * 0.65 + Math.sin(this.shakeSeed * 2.17) * 0.35) * amp;
      sRoll = Math.sin(this.shakeSeed * 0.91) * amp * 1.4;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 0.14);
    }
    if (this.recoilPitch > 0.0002) {
      this.recoilPitch *= Math.exp(-12.0 * dt);
    } else {
      this.recoilPitch = 0;
    }

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const latOffset = Math.cos(this.bobTime) * bobAmp * 0.42 + sx;
    this.camera.position.set(
      this.playerPos.x + rightX * latOffset,
      this.playerPos.y + eyeH + Math.sin(this.bobTime * 2) * bobAmp + sy,
      this.playerPos.z + rightZ * latOffset
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = THREE.MathUtils.clamp(this.pitch + this.recoilPitch, -1.42, 1.42);
    this.camera.rotation.z = sRoll + this.climbRollOffset;

    if (this.glitchLevel > 0.25 && this.fpRig.lanternOn) {
      const t = this.clock.elapsedTime;
      this.fpRig.setAnomalyFlicker(Math.sin(t * 43.0) * Math.sin(t * 19.3) > -0.25 ? 1.0 : 0.22);
    } else {
      this.fpRig.setAnomalyFlicker(1.0);
    }

    this.fpRig.update(dt, speedRatio, mouseDX, mouseDY, s.headBob, this.dreadLevel);
    this.camera.updateMatrixWorld();
    updateWorldFx(this.camera, this.fpRig.lampStrength);
  }

  private tick = (): void => {
    if (!this.running) return;
    requestAnimationFrame(this.tick);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;
    if (this.pending) {
      const run = this.pending;
      this.pending = null;
      run();
    }

    const mode = this.ui.getMode();
    const isOnline = this.net.isOnline();
    // Control stays off the line in co-op unless it is something the players need (COOP_ESSENTIAL).
    this.voice.setMultiplayerMode(isOnline && (this.net.lobby?.players.length ?? 0) > 1);
    const simLive = mode === 'playing' || isOnline;

    if (simLive) {
      if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      if (this.earlyReturnWarnCooldown > 0) this.earlyReturnWarnCooldown = Math.max(0, this.earlyReturnWarnCooldown - dt);
      if (this.glitchLevel > 0) this.glitchLevel = Math.max(0, this.glitchLevel - dt * 1.15);
      if (this.flashLevel > 0) this.flashLevel = Math.max(0, this.flashLevel - dt * 4.2);
      if (this.dropoutBlackTimer > 0) this.dropoutBlackTimer = Math.max(0, this.dropoutBlackTimer - dt);
      const cap = this.voice.update(dt);
      if (this.blobWhisperTimer > 0) {
        this.blobWhisperTimer = Math.max(0, this.blobWhisperTimer - dt);
        if (this.blobWhisperTimer <= 0) this.blobWhisperText = null;
      }
      if (cap) {
        this.ui.setCaption(cap.speaker, cap.text, settingsManager.get().subtitles, cap.ghost);
      } else if (this.blobWhisperText) {
        this.ui.setCaption('', this.blobWhisperText, settingsManager.get().subtitles, true);
      } else {
        this.ui.setCaption(null, null, settingsManager.get().subtitles, false);
      }
    }
    this.ui.updateToast(dt);

    // Fade transition + true pitch-black VHS dropout splice (1.0 hides teleport swaps completely!)
    if (this.fadeAlpha !== this.fadeTarget) {
      const dir = this.fadeTarget > this.fadeAlpha ? 1 : -1;
      this.fadeAlpha = THREE.MathUtils.clamp(this.fadeAlpha + dir * dt * 2.0, 0, 1);
      if (this.fadeAlpha === 1 && this.fadeDone) {
        const fn = this.fadeDone;
        this.fadeDone = null;
        fn();
      }
    }
    const effectiveFade = this.dropoutBlackTimer > 0 ? Math.max(this.fadeAlpha, 1.0) : this.fadeAlpha;
    this.pipeline.setFade(effectiveFade);

    this.input.guardUnload = mode !== 'title' && mode !== 'lobby';
    if (mode !== 'playing') {
      this.input.clearMouseDelta();
      this.ui.setPointerLockVisible(false);
    } else if (!this.inTitle && this.activeArea !== 'ending') {
      this.ui.setPointerLockVisible(!this.input.isPointerLocked && !this.input.touchMode && this.dropoutBlackTimer <= 0.1);
    }

    // On-screen mobile controls: only while actively playing, never over menus/cinematics.
    const touchPlaying =
      this.input.touchMode &&
      mode === 'playing' &&
      !this.inTitle &&
      this.activeArea !== 'ending' &&
      this.dropoutBlackTimer <= 0.1;
    this.touch.setActive(touchPlaying);
    if (this.input.touchMode) {
      this.touch.setSpectating(this.spectating);
      this.touch.setOnline(isOnline);
      this.touch.setPromptActive(touchPlaying && this.ui.isPromptActive());
    }

    // Voice Push-to-Talk (V) & Mute toggle (M) whenever online and not typing a lobby code
    if (isOnline && mode !== 'lobby') {
      this.voiceAudio.setPttHeld(this.input.isDown('KeyV'));
      if (this.input.consumePress('KeyM')) {
        const cur = settingsManager.get();
        const nextMuted = !cur.micMuted;
        settingsManager.update({ micMuted: nextMuted });
        this.ui.showToast(nextMuted ? 'MICROPHONE MUTED' : 'MICROPHONE ACTIVE', 2.0);
      }
    } else {
      this.voiceAudio.setPttHeld(false);
    }

    const inputBlockedBySeq =
      this.localDead ||
      this.localExtracted ||
      this.fadeTarget === 1 ||
      this.dropoutBlackTimer > 0.5 ||
      Boolean(this.mirrorPlaceSeq || this.shaftSeq || this.greenLadderSeq || this.greenShaftScareSeq || this.violetEpilogueSeq) ||
      this.giantKillTimer >= 0 ||
      Boolean(this.level?.locked);

    if (mode === 'playing') {
      if (this.input.consumePress('Escape')) {
        this.openPause();
      } else if (this.spectating) {
        if (this.input.consumePress('KeyA') || this.input.consumePress('ArrowLeft')) {
          this.cycleSpectateTarget(-1);
        } else if (
          this.input.consumePress('KeyD') ||
          this.input.consumePress('ArrowRight') ||
          this.input.consumeLeftClick()
        ) {
          this.cycleSpectateTarget(1);
        } else if (this.spectateReason === 'dead') {
          const who = { myId: this.net.myId, spectateId: this.spectateTargetId };
          if (this.input.consumePress('KeyQ')) this.haunts.whisper(who);
          else if (this.haunts.knockOffered && this.input.consumePress('KeyE')) this.haunts.takeKnock(who);
          else if (this.input.consumePress('KeyE')) this.coop.knock(who, 'knock');
          else if (this.input.consumePress('KeyF')) this.coop.knock(who, 'lamp');
        }
      } else if (!inputBlockedBySeq) {
        if (isOnline && this.activeArea !== 'hub' && !this.level?.noCable && this.input.consumePress('KeyT')) {
          this.coop.tug({ pos: this.playerPos, myId: this.net.myId, wireless: this.onWireless });
        }
        if (this.input.consumePress('KeyF') && this.fpRig.equipped && this.activeArea !== 'inside') {
          this.fpRig.toggleLantern();
          this.audio.playOneShot('sfx_switch', { volume: 0.38 });
        }
        const inCleanCar = this.activeArea === 'violet' && this.violetWorld.insideCleanCar;
        if (
          (this.input.consumePress('KeyR') || this.input.consumePress('Digit1')) &&
          ['blue', 'green', 'violet', 'yellow', 'red'].includes(this.activeArea) &&
          this.fpRig.equipped &&
          !inCleanCar
        ) {
          this.fpRig.setPistolDrawn(!this.fpRig.pistolDrawn);
          this.audio.playOneShot('sfx_clasp', { volume: 0.34, rate: 1.2, maxDuration: 0.32 });
        }
        if (this.input.consumeLeftClick()) {
          if (this.photos.raised >= 0.55) this.takePhoto();
          else if (this.fpRig.pistolDrawn) this.tryFirePistol();
        }
      }
    } else if (mode === 'paused' || mode === 'clipping') {
      if (this.input.consumePress('Escape')) {
        if (mode !== 'paused' || performance.now() - this.pauseOpenedAt > 200) {
          this.resumeGame();
        }
      } else if (mode === 'clipping' && this.input.consumePress('KeyE')) {
        this.resumeGame();
      }
    } else if (mode === 'settings') {
      if (this.input.consumePress('Escape')) {
        if (this.ui.getSettingsReturnTo() === 'paused') {
          this.openPause();
        } else {
          this.ui.showTitle();
        }
      }
    } else if (mode === 'lobby' || mode === 'credits') {
      if (this.input.consumePress('Escape')) {
        this.ui.showTitle();
      }
    }

    // Drive vignette pulse directly from real WebAudio heartbeat timestamps (replaces fake sine wave)
    const hbAge = this.audio.lastHeartbeatTime >= 0 ? performance.now() * 0.001 - this.audio.lastHeartbeatTime : 99;
    this.pipeline.setHeartbeatPulse(hbAge >= 0 && hbAge < 1.2 ? Math.exp(-hbAge * 7.5) : 0);

    if (!this.inTitle) this.updateHorrorLayer(dt, elapsed, mode === 'playing');
    if (this.level && !this.inTitle) {
      this.tickLevel(dt, elapsed, mode === 'playing');
    } else if (this.inTitle) {
      this.pipeline.setHorrorState(0.14, 0.0, 0, 0.15);
      this.hubScene.update(elapsed, true, this.camera);
      this.pipeline.render(this.hubScene.scene, this.camera, elapsed);
    } else if (this.activeArea === 'hub') {
      if (this.remoteMirrorSeq) {
        this.updateRemoteMirrorPlacement(dt, elapsed);
      }
      if (mode === 'playing') {
        if (this.mirrorPlaceSeq) {
          this.input.consumeMouseDelta();
          this.updateMirrorPlacement(dt, elapsed);
          this.applyCamera(0, 0, 0, dt);
        } else if (this.dropoutBlackTimer <= 0.5) {
          this.updatePlayer(dt);
          const focused = this.remoteMirrorSeq
            ? null
            : findFocusedInteractable(this.camera, this.hubScene.interactables);
          this.ui.setPrompt(focused?.label ?? null);
          if (focused && this.input.consumePress('KeyE')) {
            focused.onInteract();
          }
        }
        this.ui.setSignalStrength(null);
        this.ui.setKitState({
          equipped: this.fpRig.equipped,
          lanternOn: this.fpRig.lanternOn,
          pistolDrawn: false,
          ammo: 0,
          maxAmmo: 0,
          strange: false,
          film: this.photos.film,
          discColor: this.hasDisc ? this.store.data.discColor : undefined,
          inHub: true,
        });
      } else if (this.mirrorPlaceSeq) {
        this.updateMirrorPlacement(dt, elapsed);
      }
      this.updateMultiplayerFrame(dt, elapsed);
      this.hubScene.update(elapsed, false, this.camera);
      this.pipeline.setHorrorState(Math.min(1, 0.1 + this.hubScene.wrongness + this.director.dread), this.glitchLevel, this.flashLevel, 0.1);
      this.audio.updateListener(this.camera);
      this.pipeline.render(this.hubScene.scene, this.camera, elapsed);
    } else if (this.activeArea === 'green') {
      const simActive = mode === 'playing' || isOnline;
      if (simActive) {
        this.tapeTimeSec += dt;
      }

      if (this.spectating) {
        this.input.consumeMouseDelta();
        this.ui.setPrompt(null);
        this.ui.setAmmoDisplay(false, 0);
        this.updateSpectatorCamera();
        this.updateGreenAudioCrossfade(dt);
        this.updateGreenHUD();
      } else if (mode === 'playing') {
        this.updatePlayer(dt);
        this.updateGreenAudioCrossfade(dt);
        this.updateGreenStoryTriggers(dt);
        this.updateGreenHUD();

        const focused =
          this.greenLadderSeq || this.greenShaftScareSeq
            ? null
            : findFocusedInteractable(
                this.camera,
                this.greenWorld.interactables,
                this.greenWorld.getCollidersForZone(this.greenZone)
              );
        this.ui.setPrompt(this.coop.prompt ?? focused?.label ?? null);
        if (focused && !this.coop.prompt && this.input.consumePress('KeyE')) {
          focused.onInteract();
        }
      }

      this.updateMultiplayerFrame(dt, elapsed);

      const isHostOrSolo = !this.net.isOnline() || this.net.isHost();
      const specAv = this.spectating ? this.getSpectatedAvatar() : null;
      const viewPos = specAv ? specAv.currentPos : this.spectating ? this.camera.position : this.playerPos;
      const effCrouch = specAv ? specAv.currentCrouch : this.crouchBlend;
      const effLantern = specAv ? specAv.lanternOn : this.fpRig.lanternOn;
      const effSpeed = specAv ? Math.min(1, specAv.moveSpeed) : this.lastSpeedRatio;
      const extraGreenPlayers: GreenExtraPlayerState[] = [];
      if (isHostOrSolo && this.net.isOnline()) {
        for (const av of this.remoteAvatars.values()) {
          if (!av.alive || av.extracted || av.currentArea !== 'green' || this.graced(av.peerId)) continue;
          extraGreenPlayers.push({
            pos: av.currentPos,
            zone: this.deriveGreenZoneFromPos(av.currentPos),
            lanternOn: av.lanternOn,
            crouch: av.currentCrouch,
            speedRatio: Math.min(1, av.moveSpeed),
            voice: av.loud,
          });
        }
      }
      this.greenWorld.hearsVoices = this.net.isOnline() && this.voiceAudio.getMicState() === 'ready';
      this.greenWorld.localVoice = this.net.isOnline() && !this.spectating && !this.localDead && !this.graced() ? this.voiceAudio.localLoudness() : 0;
      if (simActive) {
        const { dreadBoost } = this.greenWorld.update(
          dt,
          elapsed,
          viewPos,
          this.camera,
          this.greenZone,
          effCrouch,
          effLantern,
          effSpeed,
          isHostOrSolo,
          this.spectating,
          extraGreenPlayers
        );
        this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, dreadBoost, 1 - Math.exp(-2.4 * dt));
      }
      this.ui.setSignalStrength(Math.max(1, Math.round(4 - this.seenDread * 3.2)));
      this.ui.setKitState(
        this.spectating
          ? null
          : {
              equipped: this.fpRig.equipped,
              lanternOn: this.fpRig.lanternOn,
              pistolDrawn: this.fpRig.pistolDrawn,
              ammo: this.fpRig.ammo,
              maxAmmo: this.fpRig.maxAmmo,
              strange: this.fpRig.strange,
              film: this.photos.film,
              discColor: this.store.data.discColor,
            }
      );

      const greenGrade = this.greenZone === 'bunker' ? 0.24 : this.greenZone === 'exterior' ? 0.96 : 0.62;
      this.pipeline.setHorrorState(this.seenDread, this.glitchLevel, this.flashLevel, 0.0, greenGrade);

      this.audio.updateListener(this.camera);
      this.pipeline.render(this.greenWorld.scene, this.camera, elapsed);
    } else if (this.activeArea === 'violet') {
      const simActive = mode === 'playing' || isOnline;
      if (simActive) {
        this.tapeTimeSec += dt;
      }

      if (this.violetEpilogueSeq) {
        this.input.consumeMouseDelta();
        this.updateVioletEpilogue(dt);
        this.updateVioletHUD();
      } else if (this.spectating) {
        this.input.consumeMouseDelta();
        this.ui.setPrompt(null);
        this.ui.setAmmoDisplay(false, 0);
        this.updateSpectatorCamera();
        this.updateVioletAudioCrossfade(dt);
        this.updateVioletHUD();
      } else if (mode === 'playing') {
        this.updatePlayer(dt);
        this.updateVioletAudioCrossfade(dt);
        this.updateVioletHUD();

        const focused =
          this.violetElevSeq && (this.violetElevSeq.phase === 'closing' || this.violetElevSeq.phase === 'transit')
            ? null
            : findFocusedInteractable(
                this.camera,
                this.violetWorld.interactables,
                this.violetWorld.getCollidersForZone(this.violetZone)
              );
        this.ui.setPrompt(this.coop.prompt ?? focused?.label ?? null);
        if (focused && !this.coop.prompt && this.input.consumePress('KeyE')) {
          focused.onInteract();
        }

        // You have to walk past him to reach the glass.
        const extRift = this.violetWorld.getExtractionRiftPos();
        if (
          this.violetZone === 'street' &&
          this.violetWorld.climaxActive &&
          !this.extractionTriggered &&
          !this.localDead &&
          Math.hypot(this.playerPos.x - extRift.x, this.playerPos.z - extRift.z) < 2.0
        ) {
          this.triggerVioletExtractionSequence();
        }
      } else if (this.violetElevSeq && isOnline) {
        // Keep elevator sequence advancing only in multiplayer (in solo, Pause actually pauses Floor 13!)
        this.updateVioletElevator(dt);
      }

      this.updateMultiplayerFrame(dt, elapsed);

      const viewPos = this.spectating || this.violetEpilogueSeq ? this.camera.position : this.playerPos;
      if (simActive) {
        const violetPlayers = this.collectVioletPlayers();
        const face = this.violetWorld.finale.grabbing;
        if (face && !this.localDead && !this.spectating) {
          // The second time, you are made to look at it
          const dx = face.x - this.playerPos.x;
          const dz = face.z - this.playerPos.z;
          const turn = Math.atan2(-dx, -dz) - this.yaw;
          const k = Math.min(1, dt * 9);
          this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
          this.pitch += (THREE.MathUtils.clamp(Math.atan2(face.y - this.playerPos.y - 1.56, Math.hypot(dx, dz)), -0.4, 0.7) - this.pitch) * k;
          this.input.clearMouseDelta();
        }
        this.violetWorld.finale.feet = mode === 'playing' ? this.lastSpeedRatio : 0;
        this.violetWorld.finale.speaking = isOnline && this.voiceAudio.isLocalSpeaking();
        this.violetWorld.topFloor.feet = this.violetWorld.finale.feet;
        this.violetWorld.topFloor.speaking = this.violetWorld.finale.speaking;
        this.violetWorld.update(dt, elapsed, viewPos, this.camera, this.violetZone, mode === 'playing', violetPlayers, this.spectating);
        this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, this.violetWorld.ambientDread, 1 - Math.exp(-2.6 * dt));
      }
      this.ui.setSignalStrength(
        this.violetWorld.wirelessActive
          ? Math.max(1, Math.round(3.4 - this.seenDread * 2.8))
          : Math.max(1, Math.round(4 - this.seenDread * 2.5))
      );
      this.ui.setKitState(
        this.spectating || Boolean(this.violetEpilogueSeq)
          ? null
          : {
              equipped: this.fpRig.equipped,
              lanternOn: this.fpRig.lanternOn,
              pistolDrawn: this.fpRig.pistolDrawn,
              ammo: this.fpRig.ammo,
              maxAmmo: this.fpRig.maxAmmo,
              strange: this.fpRig.strange,
              film: this.photos.film,
              discColor: this.store.data.discColor,
            }
      );

      // Canon wireless interference: subtle steady analog shimmer + occasional brief RF burst (keeps 240p crisp & readable!)
      const rfPulse = Math.sin(elapsed * 0.72) * Math.sin(elapsed * 2.13) > 0.94 ? 0.042 : 0.0;
      const wirelessNoise = this.violetWorld.wirelessActive
        ? (this.violetWorld.currentFloor === 1 ? 0.012 : 0.018) + rfPulse
        : 0.0;
      const inWhiteHall =
        this.violetZone === 'floor74' && viewPos.z > -44.0 && viewPos.z < -30.0;
      const violetGrade =
        this.violetZone === 'street'
          ? 0.96
          : this.violetZone === 'floor114'
            ? 0.78
            : inWhiteHall
              ? 0.08
              : 0.36;
      this.pipeline.setHorrorState(
        this.seenDread,
        Math.max(this.glitchLevel, wirelessNoise),
        this.flashLevel,
        0.0,
        0.0,
        violetGrade
      );

      this.audio.updateListener(this.camera);
      this.pipeline.render(this.violetWorld.scene, this.camera, elapsed);
    } else {
      const simActive = mode === 'playing' || isOnline;
      if (simActive) {
        this.tapeTimeSec += dt;
      }

      if (this.giantKillTimer >= 0) {
        this.giantKillTimer += dt;
        this.input.consumeMouseDelta();
        this.ui.setPrompt(null);
        this.glitchLevel = Math.max(this.glitchLevel, 0.88);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.042);
        this.applyCamera(0, 0, 0, dt);
        if (this.giantKillTimer >= 1.32) {
          this.giantKillTimer = -1;
          this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, 0.25);
          this.audio.playOneShot('sfx_static_burst', { volume: 0.9, lowpassHz: 2600, maxDuration: 0.45 });
          this.finishLocalGiantKill();
        }
      } else if (this.spectating) {
        this.input.consumeMouseDelta();
        this.ui.setPrompt(null);
        this.ui.setAmmoDisplay(false, 0);
        this.updateSpectatorCamera();
        this.updateBlueAudioCrossfade(dt);
        this.updateCamcorderHUD();
      } else if (mode === 'playing') {
        this.updatePlayer(dt);
        this.updateBlueAudioCrossfade(dt);
        this.updateCanonStoryTriggers(dt);
        this.updateCamcorderHUD();

        const focused = this.shaftSeq
          ? null
          : findFocusedInteractable(
              this.camera,
              this.blueWorld.interactables,
              this.underground ? this.blueWorld.bunkerColliders : this.blueWorld.surfaceColliders
            );
        let promptLabel: string | null = focused?.label ?? null;

        // Option A2 Gaze-Lock paralysis feedback + unmistakable .38 revolver prompts
        if (!this.underground && this.blueWorld.isGiantActive() && !this.blueWorld.giantKilledPlayer) {
          const gazeLock = this.blueWorld.giantGazeLock;
          this.gazePulseCooldown = Math.max(0, this.gazePulseCooldown - dt);
          if (gazeLock > 0.14) {
            this.glitchLevel = Math.max(this.glitchLevel, gazeLock * 0.84);
            this.shakeIntensity = Math.max(this.shakeIntensity, gazeLock * 0.015);
            if (gazeLock > 0.42) {
              // Subtle hypnotic camera tug toward the Giant's featureless head (easily broken by turning away or shooting!)
              const headPos = this.blueWorld.getGiantHeadWorldPosition();
              const eyeY = this.playerPos.y + 1.56;
              const dx = headPos.x - this.playerPos.x;
              const dz = headPos.z - this.playerPos.z;
              const dy = headPos.y - eyeY;
              const horiz = Math.max(1.0, Math.hypot(dx, dz));
              const targetYaw = Math.atan2(-dx, -dz);
              const targetPitch = THREE.MathUtils.clamp(Math.atan2(dy, horiz), -1.1, 1.1);
              let yDiff = targetYaw - this.yaw;
              while (yDiff > Math.PI) yDiff -= Math.PI * 2;
              while (yDiff < -Math.PI) yDiff += Math.PI * 2;
              const pull = (gazeLock - 0.42) * 0.95 * dt;
              this.yaw += yDiff * Math.min(0.25, pull);
              this.pitch = THREE.MathUtils.clamp(this.pitch + (targetPitch - this.pitch) * Math.min(0.25, pull), -1.38, 1.38);
            }
            if (gazeLock > 0.52 && this.gazePulseCooldown <= 0) {
              this.gazePulseCooldown = 0.85;
              this.audio.playOneShot('sfx_static_burst', {
                volume: 0.18 + gazeLock * 0.24,
                lowpassHz: 1500,
                maxDuration: 0.22,
              });
            }
          }

          if (!promptLabel && gazeLock > 0.28) {
            promptLabel = 'LOOK AWAY';
          }
        }

        this.ui.setPrompt(this.coop.prompt ?? promptLabel);
        if (focused && !this.coop.prompt && this.input.consumePress('KeyE')) {
          focused.onInteract();
        }
      }

      this.updateMultiplayerFrame(dt, elapsed);

      const viewPos = this.spectating ? this.camera.position : this.playerPos;
      if (simActive) {
        const surfaceTargets = this.collectSurfaceTargets();
        const allBlueUndergroundPositions: THREE.Vector3[] = [];
        for (const av of this.remoteAvatars.values()) {
          if (av.alive && !av.extracted && av.currentArea === 'blue' && av.currentPos.y < -40) {
            allBlueUndergroundPositions.push(av.currentPos);
          }
        }
        this.blueWorld.update(
          dt,
          elapsed,
          viewPos,
          this.camera,
          surfaceTargets,
          this.net.myId || 'local',
          allBlueUndergroundPositions
        );

        if (this.net.isHost() && this.blueWorld.isGiantActive()) {
          this.giantPoseSyncAccum += dt;
          if (this.giantPoseSyncAccum >= 0.1) {
            this.giantPoseSyncAccum = 0;
            const g = this.blueWorld.getGiantSyncState();
            this.net.hostBroadcastGiantPose(g.pos, g.yaw, g.headYaw, g.shotsHit);
          }
        }
        this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, this.blueWorld.ambientDread, 1 - Math.exp(-3.0 * dt));
      }
      this.ui.setSignalStrength(Math.max(1, Math.round(4 - this.seenDread * 3.1)));
      this.ui.setKitState(
        this.spectating
          ? null
          : {
              equipped: this.fpRig.equipped,
              lanternOn: this.fpRig.lanternOn,
              pistolDrawn: this.fpRig.pistolDrawn,
              ammo: this.fpRig.ammo,
              maxAmmo: this.fpRig.maxAmmo,
              strange: this.fpRig.strange,
              film: this.photos.film,
              discColor: this.store.data.discColor,
            }
      );
      const isUnderView = viewPos.y < -15;
      const blueGrade = isUnderView ? 0.08 : 0.95;
      this.pipeline.setHorrorState(this.seenDread, this.glitchLevel, this.flashLevel, blueGrade);

      this.audio.updateListener(this.camera);
      this.pipeline.render(this.blueWorld.scene, this.camera, elapsed);
    }

    this.input.endFrame();
  };

  // ===========================================================================
  // WHEREVER YOU ARE: the land camera, the director, and the levels that run themselves
  // ===========================================================================

  private createLevelHost(): LevelHost {
    const app = this;
    return {
      audio: this.audio,
      horror: this.horror,
      voice: this.voice,
      ui: this.ui,
      rig: this.fpRig,
      camera: this.camera,
      player: {
        pos: this.playerPos,
        get yaw() {
          return app.yaw;
        },
        set yaw(v: number) {
          app.yaw = v;
        },
        get pitch() {
          return app.pitch;
        },
        set pitch(v: number) {
          app.pitch = v;
        },
        get speed() {
          return app.lastSpeedRatio * 4.1;
        },
        get crouch() {
          return app.crouchBlend;
        },
      },
      get evidence() {
        return app.photos.evidence;
      },
      get leads() {
        return !app.net.isOnline() || app.net.isHost();
      },
      get online() {
        return app.net.isOnline();
      },
      get myId() {
        return app.net.myId;
      },
      get playerCount() {
        return app.net.isOnline() ? Math.max(1, app.net.lobby?.players.filter((p) => p.alive !== false && !p.extracted).length ?? 1) : 1;
      },
      get alive() {
        return !app.localDead && !app.localExtracted && !app.spectating;
      },
      roster: () =>
        (app.net.lobby?.players ?? [])
          .filter((p) => p.alive !== false && !p.extracted)
          .sort((a, b) => a.slot - b.slot)
          .map((p) => p.id),
      clip: (ids) => app.voiceAudio.echo.clip(ids.map((id) => (id === app.net.myId ? SELF_EAR : id))),
      said: (id, sec) => app.voiceAudio.echo.latest(id === app.net.myId ? SELF_EAR : id, sec),
      get talking() {
        return app.net.isOnline() ? app.voiceAudio.localLoudness() : 0;
      },
      photos: () =>
        app.photos.photos
          .filter((p) => p.prints.length > 0)
          .map((p) => ({ url: p.prints[p.prints.length - 1], figure: p.figure })),
      extraPlayers: () => {
        if (!app.net.isOnline()) return [];
        const out: Array<{ id: string; pos: THREE.Vector3; speed: number; crouch: number; lanternOn: boolean }> = [];
        for (const [id, av] of app.remoteAvatars) {
          if (av.alive && !av.extracted && av.currentArea === app.activeArea && !app.graced(id)) {
            out.push({
              id,
              pos: av.currentPos,
              speed: av.moveSpeed * 4.1,
              crouch: av.currentCrouch,
              lanternOn: av.lanternOn,
            });
          }
        }
        return out;
      },
      raiseDead: (pos) => app.net.hostRaiseDead([pos.x, pos.y, pos.z]),
      axis: () => {
        const i = this.input;
        const on = (a: string, b: string): number => (i.isDown(a) || i.isDown(b) ? 1 : 0);
        return {
          x: THREE.MathUtils.clamp(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + i.touchMoveX, -1, 1),
          y: THREE.MathUtils.clamp(on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + i.touchMoveY, -1, 1),
        };
      },
      press: (code) => this.input.consumePress(code),
      stream: (data) => this.net.sendLevelStream(data),
      isDown: (code) => this.input.isDown(code),
      glitch: (n) => (this.glitchLevel = Math.max(this.glitchLevel, n)),
      flash: (n) => (this.flashLevel = Math.max(this.flashLevel, n)),
      shake: (n) => (this.shakeIntensity = Math.max(this.shakeIntensity, n)),
      blackout: (sec) => (this.dropoutBlackTimer = Math.max(this.dropoutBlackTimer, sec)),
      act: (action) => {
        if (this.net.isOnline()) this.net.sendLevelAction(action);
        else this.level?.apply(action);
      },
      taken: () => this.levelTaken(),
      leave: (result) => (this.pending = () => this.levelLeft(result)),
      openModal: (show) => {
        if (this.spectating || this.localDead) return;
        show();
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
      },
    };
  }

  private get netArea(): 'hub' | 'blue' | 'green' | 'violet' | 'yellow' | 'red' {
    return this.activeArea === 'inside' || this.activeArea === 'ending' ? 'red' : this.activeArea;
  }

  private currentScene(): THREE.Scene {
    if (this.level) return this.level.scene;
    if (this.activeArea === 'hub') return this.hubScene.scene;
    if (this.activeArea === 'green') return this.greenWorld.scene;
    if (this.activeArea === 'violet') return this.violetWorld.scene;
    return this.blueWorld.scene;
  }

  private leaveLevel(resetTaken = true): void {
    this.stamina = 1;
    this.staminaExhausted = false;
    this.staminaRegenDelay = 0;
    if (this.level) {
      if (this.camera.parent === this.level.scene) this.level.scene.remove(this.camera);
      for (const av of this.remoteAvatars.values()) {
        if (av.root.parent === this.level.scene) this.level.scene.remove(av.root);
      }
      this.level.dispose();
    }
    this.level = null;
    if (this.outside?.level) {
      if (this.camera.parent === this.outside.level.scene) this.outside.level.scene.remove(this.camera);
      this.outside.level.dispose();
    }
    this.outside = null;
    this.pending = null;
    resetPushers();
    if (resetTaken) this.timesTaken = 0;
    this.fpRig.setStrangeGun(false);
    this.fpRig.setHandsHidden(false);
    this.camera.near = 0.15;
  }

  private placeInLevel(area: Area, level: LevelWorld): void {
    this.level = level;
    this.activeArea = area;
    this.inTitle = false;
    this.underground = false;
    this.localDead = false;
    this.localExtracted = false;
    this.extractionTriggered = false;
    this.spectating = false;
    this.mpRoundEnded = false;
    this.giantKillTimer = -1;
    this.climbRollOffset = 0;
    this.crouchBlend = 0;
    this.playerVelY = 0;
    this.isGrounded = true;
    this.playerPos.copy(level.spawnPos);
    this.yaw = level.spawnYaw;
    this.pitch = 0;
    this.dreadLevel = level.dread;
    this.attachCamera(level.scene);
    // Solitary Inside / Ending worlds never render teammates clipping into the camera!
    if (area !== 'inside' && area !== 'ending') {
      this.syncRemoteAvatarsToScene(level.scene);
    } else {
      for (const av of this.remoteAvatars.values()) av.detach();
    }
    this.ui.setSpectatorBanner(null);
    this.ui.setPrompt(null);
    this.ui.showPlaying();
    this.input.clearMouseDelta();
  }

  private enterLevel(area: SharedLevelArea): void {
    this.audio.unlock();
    this.voice.clear();
    this.leaveLevel();
    this.mirrorPlaceSeq = null;
    this.remoteMirrorSeq = null;
    if (area !== 'red') this.pendingRedSnapshot = null;
    this.hasDisc = true;
    this.tapeTimeSec = 0;
    this.placeInLevel(area, area === 'yellow' ? new YellowTestWorld(this.levelHost) : new RedTestWorld(this.levelHost));
    if (area === 'yellow' && this.pendingYellowSnapshot && this.level instanceof YellowTestWorld) {
      const snap = this.pendingYellowSnapshot;
      this.pendingYellowSnapshot = null;
      this.tapeTimeSec = snap.tapeTimeSec;
      this.level.applySnapshot(snap);
    }
    this.yellowSnapshotAccum = 0;
    if (area === 'red' && this.pendingRedSnapshot && this.level instanceof RedTestWorld) {
      const snap = this.pendingRedSnapshot;
      this.pendingRedSnapshot = null;
      this.tapeTimeSec = snap.tapeTimeSec;
      this.level.applySnapshot(snap);
    }
    this.redSnapshotAccum = 0;
    if (this.net.isOnline()) this.playerPos.x += ((this.net.getMyPlayerInfo()?.slot ?? 1) - 2) * 0.7;
    this.glitchLevel = 0.55;
    this.flashLevel = 0.2;
    this.fpRig.setEquipped(true);
    this.fpRig.setDiscColor(area);
    this.fpRig.setShowDiscInHand(false);
    this.fpRig.resetAmmo();
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.photos.loadFilm();
    this.ui.setAmmoDisplay(false, 0);
    this.startLevelLoops(area);
    this.input.requestPointerLock();
    this.audio.playOneShot('sfx_static_burst', { volume: 0.38, lowpassHz: 2200, maxDuration: 0.28 });
    const level = this.level;
    window.setTimeout(() => {
      if (this.level === level && !this.inTitle) level?.enter();
    }, 1100);
  }

  private startLevelLoops(area: Area): void {
    this.audio.stopAllLoops(0.4);
    if (area === 'yellow') {
      this.audio.startLoop('lv_hum', 'amb_fluorescent', { volume: 0.12, category: 'ambience', lowpassHz: 1500, fadeInSec: 1 });
      this.audio.startLoop('lv_low', 'amb_mains', { volume: 0.1, category: 'ambience', lowpassHz: 300, fadeInSec: 1.5 });
    } else if (area === 'red') {
      this.audio.startLoop('lv_hum', 'amb_mirror', { volume: 0.2, category: 'ambience', lowpassHz: 520, fadeInSec: 1.5 });
      this.audio.startLoop('lv_low', 'music_dyne', { volume: 0.16, category: 'ambience', lowpassHz: 220, fadeInSec: 2 });
    } else if (area === 'inside') {
      this.audio.startLoop('lv_hum', 'amb_sludge', { volume: 0.4, category: 'ambience', lowpassHz: 700, fadeInSec: 0.3 });
      this.audio.startLoop('lv_low', 'music_basement', { volume: 0.2, category: 'ambience', lowpassHz: 180, fadeInSec: 0.6 });
    } else if (area === 'ending' && this.level?.outdoors) {
      this.audio.startLoop('lv_hum', 'amb_wind', { volume: 0.4, category: 'ambience', lowpassHz: 900, fadeInSec: 1.5 });
    } else if (area === 'ending') {
      this.audio.startLoop('lv_hum', 'amb_mains', { volume: 0.08, category: 'ambience', lowpassHz: 400, fadeInSec: 1.5 });
    }
  }

  /** You were not killed. You were put somewhere. */
  private enterInside(): void {
    this.outside = { area: this.activeArea, level: this.level };
    this.voice.clear();
    this.director.reset('inside');
    this.dropoutBlackTimer = 0.9;
    this.placeInLevel('inside', new InsideWorld(this.levelHost, this.timesTaken));
    this.fpRig.setEquipped(false);
    this.timesTaken++;
    this.startLevelLoops('inside');
    this.ui.setAmmoDisplay(false, 0);
    this.level?.enter();
  }

  private climbOut(): void {
    const back = this.outside;
    if (!back) return;
    this.outside = null;
    this.level?.dispose();
    this.level = back.level;
    this.activeArea = back.area;
    this.localDead = false;
    this.localExtracted = false;
    this.extractionTriggered = false;
    this.crouchBlend = 0;
    this.isGrounded = true;
    this.playerVelY = 0;
    this.flashLevel = 1;
    this.fpRig.setEquipped(true);
    this.attachCamera(this.currentScene());
    if (back.level) this.startLevelLoops(back.area);
    else if (back.area === 'green') this.startGreenLoops();
    else if (back.area === 'violet') this.startVioletLoops();
    this.retryReturnSprint();
  }

  private enterEnding(id: EndingId): void {
    this.voice.clear();
    this.leaveLevel();
    this.dropoutBlackTimer = 1.4;
    this.placeInLevel('ending', new EndingWorld(this.levelHost, id));
    this.fpRig.setEquipped(false);
    this.ui.setAmmoDisplay(false, 0);
    this.startLevelLoops('ending');
    this.level?.enter();
  }

  /** Whoever picked it up reads it. Everyone else only sees them stop. */
  private readDocument(doc: Parameters<UIManager['showDocument']>[0]): void {
    if (this.actingRemote) {
      const p = this.net.getPlayerInfo(this.actingRemote);
      if (p && !this.spectating) this.note(`UNIT-${String(p.slot).padStart(2, '0')} has stopped to read something.`, 3.5);
      return;
    }
    if (this.spectating || this.localDead) return;
    this.ui.showDocument(doc);
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
  }

  /** What you notice, in your own words: no speaker, no capitals, no box. */
  private note(text: string, sec = 4.2): void {
    this.blobWhisperText = text;
    this.blobWhisperTimer = sec;
  }

  /** One line on black, then the tape skips back. No menu between you and the next attempt. */
  private soloSignalLost(reason: 'watchers' | 'rift_closed' | 'giant_stare' | 'giant_close'): void {
    const why = {
      giant_stare: 'You looked at it for too long. It only needed the once.',
      giant_close: 'The cable came back. It had been untied.',
      watchers: 'There are thirty-eight people in the last frame.',
      rift_closed: 'The glass closed on the cable.',
    }[reason];
    const area = this.activeArea;
    this.audio.stopAllLoops(0.18);
    this.input.clearMouseDelta();
    this.ui.setPrompt(null);
    this.ui.setAmmoDisplay(false, 0);
    this.ui.showCard('SIGNAL LOST', why, '#b9b2a2', 3.0);
    this.dropoutBlackTimer = 3.6;
    window.setTimeout(() => {
      if (this.activeArea === area && this.localDead && !this.net.isOnline()) this.pending = () => this.retryReturnSprint();
    }, 3200);
  }

  /** Swallowed once per campaign; after that the tape simply skips back. */
  private soloTaken(): void {
    // Red is where you already were: there is nowhere further in to be put
    if (this.timesTaken === 0 && this.activeArea !== 'red') {
      this.pending = () => this.enterInside();
      return;
    }
    this.pending = () => {
      this.localDead = false;
      this.dropoutBlackTimer = 0.55;
      this.retryReturnSprint();
    };
  }

  private levelTaken(): void {
    if (this.localDead || this.spectating) return;
    if (this.graced()) {
      this.level?.revived();
      return;
    }
    this.localDead = true;
    this.voice.clear();
    this.glitchLevel = 1;
    this.dropoutBlackTimer = 0.4;
    this.audio.playSubDrop(1, 2.2);
    this.audio.playOneShot('sfx_static_burst', { volume: 0.85, lowpassHz: 2400, maxDuration: 0.45 });
    if (!this.net.isOnline()) {
      this.soloTaken();
      return;
    }
    this.markLocalLobbyStatusOptimistic('dead');
    this.net.sendLevelAction('player_killed');
    if (this.getAliveUnextractedPeerIds().length > 0) {
      this.enterSpectatorMode('dead');
    } else {
      this.checkMultiplayerRoundEnd();
    }
  }

  private levelLeft(result?: string): void {
    if (this.activeArea === 'inside') {
      this.climbOut();
    } else if (this.activeArea === 'ending') {
      this.finishEnding(result as EndingId);
    } else if (this.activeArea === 'red') {
      if (this.localDead || this.spectating) return;
      if (!this.net.isOnline()) {
        this.fadeTo(() => this.enterEnding(result as EndingId));
        return;
      }
      // Everybody gets the ending they walked into, and nobody gets it until everybody has one
      this.net.sendLevelAction(`end:${this.net.myId}:${result}`);
      this.localExtracted = true;
      this.markLocalLobbyStatusOptimistic('extracted');
      this.net.sendLevelAction('player_extracted');
      if (this.getAliveUnextractedPeerIds().length > 0) this.enterSpectatorMode('extracted');
    } else if (this.net.isOnline()) {
      if (this.extractionTriggered || this.localDead || this.spectating) return;
      this.extractionTriggered = true;
      this.localExtracted = true;
      this.markLocalLobbyStatusOptimistic('extracted');
      this.net.sendLevelAction('player_extracted');
      if (this.getAliveUnextractedPeerIds().length > 0) {
        this.enterSpectatorMode('extracted');
        this.ui.showToast('YOU ARE OUT. THEY ARE NOT.');
      } else {
        this.checkMultiplayerRoundEnd();
      }
    } else {
      this.voice.clear();
      this.flashLevel = 0.5;
      this.glitchLevel = 1;
      this.comeHome('yellow');
    }
  }

  /** Back through the glass: black, one line, and then the room again. No menus. */
  private comeHome(color: DiscColor): void {
    const next = Math.min(MAX_LOBBY_PLAYERS - 1, DISC_COLORS[color].stageNumber);
    this.store.data.stage = Math.max(this.store.data.stage, next);
    this.store.save();
    const s = Math.floor(this.tapeTimeSec);
    const time = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    this.fadeTo(() => {
      this.ui.showCard(DISC_COLORS[color].shortLabel, `${time} · ${HOMECOMING[color]}`, DISC_COLORS[color].css, 5.2);
      this.enterHub();
      this.dropoutBlackTimer = 5.0;
    });
  }

  private finishEnding(id: EndingId): void {
    const d = this.store.data;
    if (!d.endings.includes(id)) d.endings.push(id);
    const text: Record<EndingId, [string, string]> = {
      unclean: ['CLEAN', 'It knew every word. It did not know about the tone.'],
      lost: ['SEA OF REEDS', 'Thirty-eight beds. Thirty-eight people.'],
      clean: ['BROKEN GLASS', 'The glass was broken from the Annex side at 04:00. Nobody has come home since.'],
    };
    if (this.net.isOnline()) {
      this.store.save();
      this.ui.showCard(text[id][0], text[id][1], '#e8e2d2', 8);
      this.dropoutBlackTimer = 9 + this.endingSlack;
      window.setTimeout(() => {
        if (this.activeArea !== 'ending' || !this.net.isHost()) return;
        this.net.hostReturnToHub(true);
        this.store.data.coopStage = 0;
        this.store.save();
      }, 7500 + this.endingSlack * 1000);
      return;
    }
    this.store.beginAgain();
    // Preserve Polaroids across loops (only wiped on NEW SUBJECT) so players can unlock the Clean ending!
    this.ui.showCard(text[id][0], text[id][1], '#e8e2d2', 9);
    this.audio.stopAllLoops(1.5);
    this.dropoutBlackTimer = 12;
    const ended = this.level;
    window.setTimeout(() => {
      if (this.level === ended) this.enterTitle();
    }, 9000);
  }

  private handleNetEnterLevel(area: SharedLevelArea): void {
    this.fadeTo(() => {
      this.hubScene.resetMirrorPlacement();
      this.enterLevel(area);
    });
  }

  private handleNetLevelAction({ action, actorId }: LevelActionPayload): void {
    if (!this.level) return;
    if (action.startsWith('ending:')) {
      if (this.activeArea !== 'red') return;
      const all = JSON.parse(action.slice(7)) as Record<string, EndingId>;
      const mine = all[this.net.myId] ?? 'lost';
      const longest = Math.max(ENDING_SEC.lost, ...Object.values(all).map((e) => ENDING_SEC[e]));
      this.endingSlack = longest - ENDING_SEC[mine];
      this.fadeTo(() => this.enterEnding(mine));
    } else if (action === 'player_extracted' || action === 'player_killed') {
      if (action === 'player_extracted') {
        const p = this.net.getPlayerInfo(actorId);
        if (p && actorId !== this.net.myId) {
          this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} · THROUGH THE GLASS`, 3);
        }
      }
      this.checkMultiplayerRoundEnd();
    } else {
      this.level.apply(action);
      if (this.activeArea === 'red') this.broadcastRedSnapshotNow();
    }
  }

  private tickLevel(dt: number, elapsed: number, playing: boolean): void {
    const level = this.level!;
    const live = playing || this.net.isOnline();
    if (live) this.tapeTimeSec += dt;
    if (this.spectating) {
      this.input.consumeMouseDelta();
      this.ui.setPrompt(null);
      this.updateSpectatorCamera();
    } else if (playing) {
      this.updatePlayer(dt);
      const focused = level.locked
        ? null
        : findFocusedInteractable(this.camera, level.interactables, level.colliders());
      this.ui.setPrompt(this.coop.prompt ?? focused?.label ?? null);
      if (focused && !this.coop.prompt && this.input.consumePress('KeyE')) focused.onInteract();
    }
    if (live) level.update(dt, elapsed);
    if (this.net.isOnline() && this.activeArea !== 'inside') this.updateMultiplayerFrame(dt, elapsed);

    const t = Math.floor(this.tapeTimeSec);
    this.ui.setTapeLabel(level.label);
    this.ui.setCameraStamp(level.stamp ?? `REC ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
    this.ui.setCableReadout(level.readout || null, level.readoutWarn);
    this.ui.setObjectiveHint(level.objective || null);
    this.ui.setAmmoDisplay(
      !this.spectating && this.fpRig.equipped && this.fpRig.pistolDrawn,
      this.fpRig.ammo,
      this.fpRig.maxAmmo,
      this.fpRig.strange
    );
    this.ui.setSignalStrength(
      this.activeArea === 'inside' || this.activeArea === 'ending'
        ? null
        : Math.max(0, Math.round(4 - Math.max(this.seenDread, level.proximity) * 3.6))
    );
    this.ui.setKitState(
      this.spectating || this.activeArea === 'inside' || this.activeArea === 'ending'
        ? null
        : {
            equipped: this.fpRig.equipped,
            lanternOn: this.fpRig.lanternOn,
            pistolDrawn: this.fpRig.pistolDrawn,
            ammo: this.fpRig.ammo,
            maxAmmo: this.fpRig.maxAmmo,
            strange: this.fpRig.strange,
            film: this.photos.film,
            discColor: this.activeArea === 'yellow' || this.activeArea === 'red' ? this.activeArea : this.store.data.discColor,
          }
    );

    this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, level.dread, 1 - Math.exp(-3 * dt));
    if (this.seenDread > 0.5 && live) {
      this.heartbeatAccum += dt;
      if (this.heartbeatAccum >= THREE.MathUtils.lerp(1.1, 0.46, (this.seenDread - 0.5) * 2)) {
        this.heartbeatAccum = 0;
        this.audio.playOneShot('sfx_heartbeat', { volume: 0.12 + this.seenDread * 0.26, lowpassHz: 320 });
      }
    } else {
      this.heartbeatAccum = 0;
    }
    this.pipeline.setHorrorState(
      this.seenDread,
      this.glitchLevel,
      this.flashLevel,
      level.grade[0] ?? 0,
      level.grade[1] ?? 0,
      level.grade[2] ?? 0,
      level.grade[3] ?? 0,
      level.grade[4] ?? 0,
      level.ichor
    );
    this.audio.updateListener(this.camera);
    this.pipeline.render(level.scene, this.camera, elapsed);
  }

  private updateHorrorLayer(dt: number, elapsed: number, playing: boolean): void {
    const place = this.describePlace();
    const alive = playing && !this.spectating && !this.localDead && !this.localExtracted && this.dropoutBlackTimer <= 0.5;
    const seqBlocked = Boolean(
      this.mirrorPlaceSeq || this.shaftSeq || this.greenLadderSeq || this.greenShaftScareSeq || this.violetEpilogueSeq || this.level?.locked
    );
    const raise = alive && !seqBlocked && place.camera && this.fpRig.equipped && this.input.rightMouseDown;
    this.fpRig.setHandsHidden(
      this.photos.update(playing ? dt : 0, raise, this.camera, settingsManager.get().fov, this.net.isOnline())
    );
    if (alive && this.activeArea === 'blue' && !this.shaftSeq) {
      this.blueHall.update(dt, elapsed, this.blueWorld, this.playerPos, this.camera, this.lastSpeedRatio > 0.08, this.allDoorsDoneCue);
    }
    if (this.activeArea === 'violet') {
      const showWetFeet = !this.violetElevSeq && !this.thirteenth.isActive() && this.violetWorld.currentFloor === 74 && this.violetWorld.watchersPanicDone;
      this.wetFeet.setVisible(showWetFeet);
      if (alive && showWetFeet) {
        this.wetFeet.update(this.violetWorld.scene, WET_FEET_FROM, this.playerPos, this.camera);
      }
    }
    if (alive && this.activeArea !== 'inside' && this.activeArea !== 'ending') {
      this.director.update(dt, elapsed, {
        scene: this.currentScene(),
        camera: this.camera,
        pos: this.playerPos,
        moving: this.lastSpeedRatio > 0.08,
        sprinting: this.lastSpeedRatio > 0.8,
        lanternOn: this.fpRig.lanternOn && !this.fpRig.pistolDrawn,
        pistolDrawn: this.fpRig.pistolDrawn,
        outdoors: place.outdoors,
        reeds: place.reeds,
        area: place.area,
        hush: place.hush || (this.activeArea === 'blue' && this.blueHall.busy) || Boolean(this.mirrorPlaceSeq) || this.extractionTriggered,
        online: this.net.isOnline(),
        ground: place.ground,
        hasLOS: this.sees,
      });
    }
    this.horror.setSpace(place.space);
    // Feed diegetic proximity static from level threats + director dread into Silent Hill tether-radio static!
    const threatProx =
      this.activeArea === 'hub' || this.activeArea === 'ending'
        ? 0
        : this.level
          ? Math.max(this.level.proximity, this.director.dread * 0.7)
          : Math.max(Math.max(0, this.seenDread - 0.32) * 1.35, this.director.dread * 0.85);
    this.horror.update(playing ? this.seenDread : this.seenDread * 0.25, playing ? this.director.breathing : 0, playing ? threatProx : 0);
  }

  private handleDirectorHaunt(targetId: string, kind: DirectorHauntKind): void {
    if (targetId !== this.net.myId) return;
    if (
      this.ui.getMode() !== 'playing' ||
      this.inTitle ||
      this.spectating ||
      this.localDead ||
      this.localExtracted ||
      this.activeArea === 'hub' ||
      this.activeArea === 'inside' ||
      this.activeArea === 'ending'
    ) {
      return;
    }
    const place = this.describePlace();
    const hush =
      place.hush ||
      (this.activeArea === 'blue' && this.blueHall.busy) ||
      Boolean(this.mirrorPlaceSeq) ||
      this.extractionTriggered;
    this.director.triggerHauntFromHost(kind, {
      scene: this.currentScene(),
      camera: this.camera,
      pos: this.playerPos,
      moving: this.lastSpeedRatio > 0.08,
      sprinting: this.lastSpeedRatio > 0.8,
      lanternOn: this.fpRig.lanternOn && !this.fpRig.pistolDrawn,
      outdoors: place.outdoors,
      reeds: place.reeds,
      area: place.area,
      hush,
      online: true,
      ground: place.ground,
      pistolDrawn: this.fpRig.pistolDrawn,
      hasLOS: this.sees,
    });
  }

  private currentColliders(): BoxCollider[] {
    return this.level
      ? this.level.colliders()
      : this.activeArea === 'hub'
        ? this.hubScene.colliders
        : this.activeArea === 'green'
          ? this.greenWorld.getCollidersForZone(this.greenZone)
          : this.activeArea === 'violet'
            ? this.violetWorld.getCollidersForZone(this.violetZone)
            : this.underground
              ? this.blueWorld.bunkerColliders
              : this.blueWorld.surfaceColliders;
  }

  private sees = (from: THREE.Vector3, to: THREE.Vector3): boolean => {
    const boxes = this.currentColliders();
    return boxes.length === 0 || hasLineOfSight(from.x, from.z, to.x, to.z, (from.y + to.y) * 0.5, boxes, 0.08);
  };

  // ------------------------------------------------------------ on the same cable

  private get onWireless(): boolean {
    return this.activeArea === 'violet' && this.violetWorld.wirelessActive;
  }

  private graced(id = this.net.myId): boolean {
    return performance.now() < (this.graceUntil.get(id) ?? 0);
  }

  private remoteAnyoneTalking(): boolean {
    for (const id of this.remoteAvatars.keys()) if (this.voiceAudio.isRemoteSpeaking(id)) return true;
    return false;
  }

  private makeFinaleNoise(pos: [number, number, number]): void {
    if (this.net.isOnline()) this.net.sendVioletAction({ action: 'finale_heard', pos });
    else this.violetWorld.finaleNoise(new THREE.Vector3(...pos));
  }

  private localPose(): PlayerPose {
    return {
      id: this.net.myId,
      area: this.netArea,
      x: this.playerPos.x,
      y: this.playerPos.y,
      z: this.playerPos.z,
      yaw: this.yaw,
      pitch: this.pitch,
      crouch: this.crouchBlend,
      speed: this.lastSpeedRatio,
      underground: this.underground,
      lanternOn: this.fpRig.lanternOn && !this.spectating,
      pistolDrawn: this.fpRig.pistolDrawn && !this.spectating,
      hasDisc: this.hasDisc,
      shaftActive: Boolean(this.shaftSeq),
      speaking: this.voiceAudio.isLocalSpeaking(),
      loud: this.voiceAudio.localLoudness(),
      grounded: this.isGrounded,
      climbing: Boolean(this.shaftSeq || this.greenLadderSeq),
      seated: this.activeArea === 'violet' && this.violetWorld.insideCleanCar,
    };
  }

  private coopFrame(pose: PlayerPose): CoopFrame {
    const playing = this.ui.getMode() === 'playing' && !this.inTitle;
    const busy = Boolean(
      this.shaftSeq || this.greenLadderSeq || this.greenShaftScareSeq || this.violetElevSeq || this.violetEpilogueSeq || this.level?.locked || this.giantKillTimer >= 0
    );
    return {
      scene: this.currentScene(),
      camera: this.camera,
      area: this.activeArea,
      active: playing && !busy && !this.localDead && !this.localExtracted && !this.spectating,
      haunting: this.spectating && this.spectateReason === 'dead',
      spectateId: this.spectateTargetId,
      pos: this.playerPos,
      yaw: this.yaw,
      lanternOn: this.fpRig.lanternOn,
      hush: busy || this.level?.noCable || this.mpRoundEnded || this.describePlace().hush,
      wireless: this.onWireless,
      holdE: playing && this.input.isDown('KeyE'),
      lobby: this.net.lobby!,
      myId: this.net.myId,
      isHost: this.net.isHost(),
      avatars: this.remoteAvatars,
      myPose: pose,
      los: this.sees,
    };
  }

  private handleCoop(ev: CoopEvent): void {
    if (!this.net.lobby || !['blue', 'green', 'violet', 'yellow', 'red'].includes(this.activeArea)) return;
    const f = this.coopFrame(this.localPose());
    this.coop.handle(ev, f);
    this.haunts.handle(ev, this.voiceFrame(f));
  }

  private voiceFrame(f: CoopFrame): VoiceFrame {
    const b = this.blueWorld;
    const doorShut = this.activeArea === 'blue' && b.r2BashCount === 0 && !b.r2ScareCompleted;
    return {
      ...f,
      talking: this.voiceAudio.localLoudness(),
      stage: ['blue', 'green', 'violet', 'yellow', 'red'].indexOf(this.activeArea),
      reeds: this.describePlace().reeds,
      door: doorShut ? this.r2Door : null,
    };
  }

  /** Somebody pulled the cable until you came up on the other end of it. */
  private hauledOut(pos: THREE.Vector3): void {
    if (this.mpRoundEnded) return;
    this.localDead = false;
    this.localExtracted = false;
    this.extractionTriggered = false;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.giantKillTimer = -1;
    this.shaftSeq = null;
    this.greenLadderSeq = null;
    this.greenShaftScareSeq = null;
    this.climbRollOffset = 0;
    this.moveVelX = this.moveVelZ = 0;
    this.playerVelY = 0;
    this.isGrounded = true;
    this.playerPos.copy(pos);
    // The floor you died on may not be there any more
    if (this.level && this.level.floorAt(pos.x, pos.z, pos.y) < pos.y - 1) {
      for (const av of this.remoteAvatars.values()) {
        if (!av.alive || av.extracted) continue;
        this.playerPos.copy(av.currentPos);
        break;
      }
    }
    if (this.activeArea === 'blue') this.underground = pos.y < -40;
    if (this.activeArea === 'green') {
      this.greenZone = this.deriveGreenZoneFromPos(pos);
      this.underground = this.greenZone === 'bunker';
      this.greenWorld.uncleanKilledPlayer = false;
      this.greenWorld.signalLostReason = null;
    }
    if (this.activeArea === 'violet') {
      this.violetZone = this.deriveVioletZoneFromPos(pos);
      this.violetWorld.climaxKilledPlayer = false;
      this.violetWorld.finale.forgive();
      this.violetWorld.topFloor.forgive();
    }
    this.level?.revived();
    let near = Infinity;
    for (const av of this.remoteAvatars.values()) {
      const d = av.currentPos.distanceTo(this.playerPos);
      if (!av.alive || d >= near) continue;
      near = d;
      this.yaw = Math.atan2(this.playerPos.x - av.currentPos.x, this.playerPos.z - av.currentPos.z);
    }
    this.pitch = -0.5;
    this.fpRig.setEquipped(true);
    this.fpRig.setLanternOn(!(this.activeArea === 'green' && this.greenWorld.uncleanStealthActive));
    this.fpRig.setPistolDrawn(false);
    this.dropoutBlackTimer = 1.1;
    this.glitchLevel = 0.9;
    this.shakeIntensity = 0.07;
    this.stamina = 0.35;
    this.horror.breath(0, 1.2);
    this.audio.playSubDrop(0.8, 1.6);
    this.ui.setSpectatorBanner(null);
    this.input.clearMouseDelta();
  }

  private takePhoto(): void {
    const place = this.describePlace();
    const fired = this.photos.shoot(this.currentScene(), this.camera, this.activeArea, {
      standAt: (cam, distance) => this.standInShot(cam, distance, place.ground),
      comment: place.photo,
    });
    if (fired && this.net.isOnline()) {
      this.net.sendCameraFlash([this.playerPos.x, this.playerPos.y + 1.48, this.playerPos.z]);
    }
  }

  /** A spot in frame where somebody could be standing with nothing in front of them. */
  private standInShot(cam: THREE.PerspectiveCamera, distance: number, ground: Place['ground']): THREE.Vector3 | null {
    const from = cam.getWorldPosition(new THREE.Vector3());
    const look = cam.getWorldDirection(new THREE.Vector3());
    const heading = Math.atan2(look.x, look.z);
    const solid: THREE.Object3D[] = [];
    this.currentScene().traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.SkinnedMesh).isSkinnedMesh) return;
      if (!Array.isArray(m.material) && m.material.transparent) return;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === this.camera) return;
      solid.push(o);
    });
    const ray = new THREE.Raycaster();
    for (const k of [1, 0.72, 0.5, 0.34]) {
      for (const a of [0.16, -0.2, 0.02, 0.3, -0.34]) {
        const d = distance * k;
        if (d < 1.6) continue;
        const x = from.x + Math.sin(heading + a) * d;
        const z = from.z + Math.cos(heading + a) * d;
        const y = ground(x, z);
        if (y === null) continue;
        const spot = new THREE.Vector3(x, y, z);
        const to = new THREE.Vector3(x, y + 1.45, z).sub(from);
        const far = to.length();
        ray.set(from, to.normalize());
        ray.far = far - 0.25;
        if (ray.intersectObjects(solid, false).length === 0) return spot;
      }
    }
    return null;
  }

  private describePlace(): Place {
    const p = this.playerPos;
    const look = this.camera.getWorldDirection(new THREE.Vector3());
    const clear = (x: number, z: number, y: number, boxes: BoxCollider[]): number | null =>
      boxes.some((b) => x > b.minX - 0.25 && x < b.maxX + 0.25 && z > b.minZ - 0.25 && z < b.maxZ + 0.25 && b.maxY > y + 0.4 && b.minY < y + 1.6) ? null : y;
    const toward = (at: THREE.Vector3): number => at.clone().sub(this.camera.position).normalize().dot(look);

    if (this.level) {
      const level = this.level;
      return {
        area: this.activeArea,
        space: level.space,
        outdoors: level.outdoors,
        reeds: false,
        hush: level.hush,
        camera: this.activeArea === 'yellow' || this.activeArea === 'red',
        ground: (x, z) => level.stand(x, z),
        photo: () => level.photo(this.camera),
      };
    }
    if (this.activeArea === 'hub') {
      return {
        area: 'hub', space: 'annex', outdoors: false, reeds: false, camera: true,
        hush: true,
        ground: (x, z) => (Math.abs(x) < 2.3 && Math.abs(z) < 2.2 ? clear(x, z, 0, this.hubScene.colliders) : null),
        photo: () => (look.z < -0.7 ? 'photo_mirror' : null),
      };
    }
    if (this.activeArea === 'green') {
      const zone = this.greenZone;
      const out = zone === 'exterior';
      return {
        area: `green-${zone}`,
        space: out ? 'plains' : zone === 'house1' || zone === 'house2' ? 'house' : 'concrete',
        outdoors: out, reeds: out, camera: true,
        hush: this.greenWorld.uncleanStealthActive || this.greenWorld.groanTriggered || Boolean(this.greenLadderSeq || this.greenShaftScareSeq),
        ground: (x, z) => {
          if (out) return x > 7 && x < 27 && z < 3 && z > -27 ? null : greenTerrainHeight(x, z);
          if (Math.hypot(x - p.x, z - p.z) > 7) return null;
          return clear(x, z, p.y, this.greenWorld.getCollidersForZone(zone));
        },
        photo: () => (this.greenWorld.uncleanStealthActive ? 'photo_giant' : this.greenWorld.windowWiped && zone === 'house2' ? 'photo_crowd' : null),
      };
    }
    if (this.activeArea === 'violet') {
      const w = this.violetWorld;
      const street = this.violetZone === 'street';
      const floorY = this.violetZone === 'floor114' ? VIOLET_F114_Y : this.violetZone === 'floor74' ? VIOLET_F74_Y : 0;
      return {
        area: `violet-${this.violetZone}`,
        space: street ? 'plains' : this.violetZone === 'floor74' ? (p.z < -44 ? 'chamber' : 'concrete') : 'tower',
        outdoors: street, reeds: false, camera: !w.insideCleanCar,
        hush: w.climaxActive || w.insideCleanCar || Boolean(this.violetElevSeq || this.violetEpilogueSeq) || w.ambientDread > 0.5,
        ground: (x, z) => {
          if (street && (Math.abs(x) > 52 || z > 74 || z < -20)) return null;
          if (!street && Math.hypot(x - p.x, z - p.z) > 8) return null;
          const fy = street ? w.getStreetGroundHeight(x, z) : floorY;
          return clear(x, z, fy, w.getCollidersForZone(this.violetZone));
        },
        photo: () => (w.climaxActive || (this.violetZone === 'floor114' && look.z < -0.4) ? 'photo_giant' : null),
      };
    }
    const deep = p.y < -40;
    const b = this.blueWorld;
    return {
      area: deep ? 'blue-below' : 'blue',
      space: this.shaftSeq ? 'shaft' : deep ? 'concrete' : 'plains',
      outdoors: !deep, reeds: !deep, camera: !this.shaftSeq,
      hush: Boolean(this.shaftSeq) || this.giantKillTimer >= 0 || (b.returnPhaseActive && (this.sawBendCue || !deep)) || (deep && b.ambientDread > 0.45),
      ground: (x, z) => {
        if (!deep) return Math.hypot(x, z - BLUE_HOLE_Z) < 5 ? null : blueCanonTerrainHeight(x, z);
        return Math.abs(x) < 1.2 ? clear(x, z, BLUE_SHAFT_BOTTOM_Y, b.bunkerColliders) : null;
      },
      photo: () => {
        if (b.isGiantActive() && toward(b.getGiantWorldPosition().add(new THREE.Vector3(0, 14, 0))) > 0.8) return 'photo_giant';
        return b.watchersRevealed && look.z < -0.3 ? 'photo_crowd' : null;
      },
    };
  }

  // ===========================================================================
  // MULTIPLAYER LOBBY, SYNC, VOICE & SPECTATOR MODE
  // ===========================================================================

  /** No room, so no reason to keep listening. */
  private lobbyFailed(err: unknown): never {
    this.voiceAudio.stopLocalMic();
    throw err;
  }

  private async hostMultiplayerLobby(stage = 0): Promise<void> {
    this.audio.unlock();
    const lobby = await this.net.hostLobby(undefined, stage).catch((err) => this.lobbyFailed(err));
    this.knownLobbyPeers = new Set(lobby.players.map((p) => p.id));
    this.copyInviteLink(true);
    this.enterHub();
    this.ui.showToast(`LOBBY ${lobby.roomCode} · LINK COPIED`, 4.5);
  }

  private async joinMultiplayerLobby(code: string): Promise<void> {
    this.audio.unlock();
    const lobby = await this.net.joinLobby(code).catch((err) => this.lobbyFailed(err));
    this.knownLobbyPeers = new Set(lobby.players.map((p) => p.id));
    const myInfo = this.net.getMyPlayerInfo();
    if (myInfo) {
      this.store.data.discColor = myInfo.color;
      this.store.save();
    }
    if (lobby.activeArea === 'blue') {
      this.enterBlueTest(lobby.crossingColor);
      this.ui.showToast('THEY ARE ALREADY INSIDE', 4.0);
    } else if (lobby.activeArea === 'green') {
      this.enterGreenTest(lobby.crossingColor);
      this.ui.showToast('THEY ARE ALREADY INSIDE', 4.0);
    } else if (lobby.activeArea === 'violet') {
      this.enterVioletTest(lobby.crossingColor);
      this.ui.showToast('THEY ARE ALREADY INSIDE', 4.0);
    } else if (lobby.activeArea === 'yellow') {
      const hadYellowSnap = Boolean(this.pendingYellowSnapshot);
      this.enterLevel('yellow');
      if (!hadYellowSnap) {
        for (const a of this.net.levelLog) this.level?.apply(a);
      }
    } else if (lobby.activeArea === 'red') {
      const hadRedSnapshot = Boolean(this.pendingRedSnapshot);
      this.enterLevel('red');
      if (!hadRedSnapshot) {
        // No live Red snapshot means the lobby is already past the level, and there was no bed for this one
        if (this.net.levelLog.some((a) => a.startsWith('ending:'))) this.fadeTo(() => this.enterEnding('lost'));
      }
    } else {
      this.enterHub();
      this.ui.showToast(`LINE OPEN · ${lobby.roomCode}`, 3.5);
    }
  }

  private copyInviteLink(silent = false): void {
    if (!this.net.roomCode) return;
    const url = buildInviteLink(this.net.roomCode);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    if (!silent) {
      this.ui.showToast(`LINK COPIED · ${this.net.roomCode}`, 3.0);
    }
  }

  private leaveLobbySilent(): void {
    this.clearMpAutoRetry();
    this.net.disconnect();
    this.haunts?.leave();
    this.voiceAudio.stopLocalMic();
    this.clearAllRemoteAvatars();
    this.knownLobbyPeers.clear();
    this.pendingBlueSnapshot = null;
    this.pendingGreenSnapshot = null;
    this.pendingVioletSnapshot = null;
    this.pendingRedSnapshot = null;
    this.remoteMirrorSeq = null;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.ui.setMultiplayerHUD(null);
    this.ui.setSpectatorBanner(null);
  }

  private leaveLobbyToTitle(): void {
    this.leaveLobbySilent();
    // Clean ?join= query parameter so reload doesn't re-prompt old room
    if (window.location.search.includes('join=')) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('join');
      window.history.replaceState({}, '', cleanUrl.toString());
    }
    this.enterTitle();
  }

  private clearAllRemoteAvatars(): void {
    for (const av of this.remoteAvatars.values()) {
      av.detach();
    }
    this.remoteAvatars.clear();
  }

  private syncRemoteAvatarsToScene(scene: THREE.Scene): void {
    for (const av of this.remoteAvatars.values()) {
      av.attachTo(scene);
    }
  }

  private handleLobbyUpdated(lobby: LobbySnapshot): void {
    const myInfo = lobby.players.find((p) => p.id === this.net.myId);
    if (myInfo && myInfo.color !== this.store.data.discColor) {
      this.store.data.discColor = myInfo.color;
      this.store.save();
      this.fpRig.setDiscColor(myInfo.color);
      if (this.activeArea === 'hub' && this.hasDisc) {
        this.hubScene.setDiscColor(myInfo.color);
      }
    }

    // Reconcile remote avatars & announce newcomers
    const activeScene = this.currentScene();
    const activePeerIds = new Set<string>();
    for (const p of lobby.players) {
      activePeerIds.add(p.id);
      if (p.id === this.net.myId) continue;

      let av = this.remoteAvatars.get(p.id);
      if (!av) {
        av = new RemotePlayerAvatar(p.id, p.slot, p.color);
        av.setAudioCallbacks(
          (pos, running) => {
            if (this.activeArea === 'hub' || this.activeArea === 'ending' || this.activeArea === 'inside') return;
            const onGrass =
              (this.activeArea === 'blue' && pos.y > -10) ||
              (this.activeArea === 'green' && this.deriveGreenZoneFromPos(pos) === 'exterior');
            this.audio.playOneShot(onGrass ? 'sfx_step_gravel' : 'sfx_step_thud', {
              volume: running ? 0.42 : 0.26,
              rate: 0.78 + Math.random() * 0.24,
              lowpassHz: onGrass ? 1300 : 760,
              position: pos,
              refDistance: 2.5,
              maxDistance: 24,
            });
          },
          (pos) => {
            this.audio.playOneShot('sfx_switch', {
              volume: 0.36,
              position: pos,
              refDistance: 2.0,
              maxDistance: 18,
            });
          }
        );
        av.attachTo(activeScene);
        this.remoteAvatars.set(p.id, av);
      }
      const prevAlive = this.lastPeerAliveMap.get(p.id);
      if (prevAlive === true && !p.alive && !this.spectating && this.activeArea !== 'hub') {
        // Living survivors hear their teammate's radio channel violently cut off into static!
        this.voiceAudio.playTeammateRadioCutoff();
        if (!this.localDead) this.coop.teammateDied(() => !this.localDead && !this.mpRoundEnded);
      }
      this.lastPeerAliveMap.set(p.id, p.alive);
      av.setIdentity(p.slot, p.color, p.hasDisc, p.alive, p.extracted);

      if (!this.knownLobbyPeers.has(p.id)) {
        this.ui.showToast(
          `UNIT-${String(p.slot).padStart(2, '0')} CONNECTED · ${DISC_COLORS[p.color].shortLabel}`,
          3.2
        );
      }
    }

    for (const [peerId, av] of this.remoteAvatars) {
      if (!activePeerIds.has(peerId)) {
        av.detach();
        this.remoteAvatars.delete(peerId);
      }
    }
    this.knownLobbyPeers = activePeerIds;

    if (this.activeArea === 'hub' && !this.inTitle) {
      this.updateHubHUD();
    }
    if (this.activeArea !== 'hub' && !this.inTitle) {
      if (this.activeArea === 'violet') {
        this.violetWorld.setCoopTeammateCount(Math.max(0, lobby.players.length - 1));
      }
      this.checkMultiplayerRoundEnd();
    }
    if (this.ui.getMode() === 'paused') {
      this.ui.updatePauseRoster(lobby, this.net.myId);
    }
  }

  private handleRemotePose(pose: PlayerPose): void {
    const av = this.remoteAvatars.get(pose.id);
    if (av) {
      av.applyPose(pose);
    }
  }

  private handleHubMirrorSequence(placerId: string, color: DiscColor): void {
    if (this.activeArea !== 'hub') return;
    if (placerId === this.net.myId) {
      this.startMirrorPlacement(color);
    } else {
      const placer = this.net.getPlayerInfo(placerId);
      const unitLbl = placer ? `UNIT-${String(placer.slot).padStart(2, '0')}` : 'TEAMMATE';
      this.ui.showToast(`${unitLbl} · THE GLASS IS OPEN`, 3.0);
      this.remoteMirrorSeq = {
        elapsed: 0,
        color,
        discPlacedOnGlass: false,
        committed: false,
      };
    }
  }

  private handleHubMirrorRejected(requiredColor: DiscColor, stageNumber: number): void {
    const reqMeta = DISC_COLORS[requiredColor];
    this.audio.playOneShot('sfx_clasp', { volume: 0.44, rate: 0.78, maxDuration: 0.4 });
    this.audio.playOneShot('sfx_static_burst', { volume: 0.28, lowpassHz: 1800, maxDuration: 0.22 });
    this.glitchLevel = Math.max(this.glitchLevel, 0.25);
    this.ui.showToast(`${reqMeta.shortLabel} FIRST · ${stageNumber}/5`, 3.0);
    this.voice.line('hub_mirror_order_reject', true);
  }

  private handleNetEnterBlue(crossingColor: DiscColor): void {
    this.fadeTo(() => {
      this.mirrorPlaceSeq = null;
      this.remoteMirrorSeq = null;
      this.hubScene.resetMirrorPlacement();
      this.enterBlueTest(crossingColor);
    });
  }

  private handleNetEnterGreen(crossingColor: DiscColor): void {
    this.fadeTo(() => {
      this.mirrorPlaceSeq = null;
      this.remoteMirrorSeq = null;
      this.hubScene.resetMirrorPlacement();
      this.enterGreenTest(crossingColor);
    });
  }

  private handleNetGreenSnapshot(snap: GreenWorldSnapshot): void {
    if (this.activeArea === 'green') {
      this.tapeTimeSec = snap.tapeTimeSec;
      this.greenWorld.applySnapshot(snap);
    } else {
      this.pendingGreenSnapshot = snap;
    }
  }

  private handleNetGreenAction(payload: GreenActionPayload): void {
    if (this.activeArea !== 'green') return;
    const isSelf = payload.actorId === this.net.myId;
    if (payload.action === 'player_extracted' || payload.action === 'player_killed') {
      if (!isSelf && payload.action === 'player_extracted') {
        const p = this.net.getPlayerInfo(payload.actorId);
        if (p) {
          this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} · THROUGH THE GLASS`, 3.0);
        }
      }
      this.checkMultiplayerRoundEnd();
      return;
    }
    this.actingRemote = isSelf ? null : payload.actorId;
    this.greenWorld.applyAction(payload.action);
    this.actingRemote = null;
  }

  private handleNetEnterViolet(crossingColor: DiscColor): void {
    this.fadeTo(() => {
      this.mirrorPlaceSeq = null;
      this.remoteMirrorSeq = null;
      this.hubScene.resetMirrorPlacement();
      this.enterVioletTest(crossingColor);
    });
  }

  private handleNetVioletSnapshot(snap: VioletWorldSnapshot): void {
    if (this.activeArea === 'violet') {
      this.tapeTimeSec = snap.tapeTimeSec;
      this.violetWorld.applySnapshot(snap);
    } else {
      this.pendingVioletSnapshot = snap;
    }
  }

  private handleNetYellowSnapshot(snap: YellowWorldSnapshot): void {
    if (this.activeArea === 'yellow' && this.level instanceof YellowTestWorld) {
      this.tapeTimeSec = snap.tapeTimeSec;
      this.level.applySnapshot(snap);
    } else if (this.activeArea !== 'ending' && this.activeArea !== 'inside') {
      this.pendingYellowSnapshot = snap;
    }
  }

  private handleNetRedSnapshot(snap: RedWorldSnapshot): void {
    if (this.activeArea === 'red' && this.level instanceof RedTestWorld) {
      this.tapeTimeSec = snap.tapeTimeSec;
      this.level.applySnapshot(snap);
    } else if (this.activeArea !== 'ending' && this.activeArea !== 'inside') {
      this.pendingRedSnapshot = snap;
    }
  }

  private handleNetVioletAction(payload: VioletActionPayload): void {
    if (this.activeArea !== 'violet') return;
    const isSelf = payload.actorId === this.net.myId;
    if (payload.action === 'player_extracted' || payload.action === 'player_killed') {
      if (!isSelf && payload.action === 'player_extracted') {
        const p = this.net.getPlayerInfo(payload.actorId);
        if (p) {
          this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} · THROUGH THE GLASS`, 3.0);
        }
      }
      this.checkMultiplayerRoundEnd();
      return;
    }
    if (payload.action === 'finale_heard') {
      if (payload.pos) this.violetWorld.finaleNoise(new THREE.Vector3(...payload.pos));
      return;
    }
    if (payload.action === 'elevator_depart') {
      const seq = this.violetElevSeq;
      const actor = this.remoteAvatars.get(payload.actorId);
      if (isSelf || this.localDead || this.spectating || seq?.phase !== 'boarding' || !actor) return;
      const cab = this.violetWorld.getElevatorCabInfo(seq.fromFloor);
      // The margin covers a step taken while the message was on its way
      if (Math.abs(actor.currentPos.y - cab.floorY) < 4.5 && this.violetWorld.isInsideElevatorCab(this.playerPos, seq.fromFloor, 1.2)) {
        this.violetWorld.snapActiveEscortsIntoCab(seq.fromFloor);
        this.closeVioletElevator(seq);
      }
      return;
    }
    // Only the actor's own client fires local UI/voice/movement callbacks (e.g. elevator ride start);
    // other peers just apply the shared world-state transition.
    this.actingRemote = isSelf ? null : payload.actorId;
    this.violetWorld.applyAction(payload.action, payload.hitUnclean, { remote: !isSelf });
    this.actingRemote = null;
    // The lift takes everyone on that floor, whoever pressed the button
    const ride = ({ elevator_board_114: 114, elevator_board_74: 74, elevator_board_ground: 1 } as const)[payload.action as 'elevator_board_74'] as 1 | 74 | 114 | undefined;
    if (ride && !isSelf && !this.localDead && !this.spectating) {
      const actor = this.remoteAvatars.get(payload.actorId);
      if (actor && Math.abs(actor.currentPos.y - this.playerPos.y) < 4.5 && !this.violetWorld.insideCleanCar && this.violetZone !== 'street') {
        this.startVioletElevator(ride);
      }
    }
  }

  private handleNetEnterHub(lobby: LobbySnapshot): void {
    this.handleLobbyUpdated(lobby);
    this.fadeTo(() => {
      this.enterHub();
    });
  }

  private handleNetRetryReturnSprint(lobby: LobbySnapshot): void {
    this.handleLobbyUpdated(lobby);
    this.retryReturnSprint();
  }

  private handleNetBlueSnapshot(snap: BlueWorldSnapshot): void {
    if (this.activeArea === 'blue') {
      this.tapeTimeSec = snap.tapeTimeSec;
      this.blueWorld.applySnapshot(snap);
    } else {
      this.pendingBlueSnapshot = snap;
    }
  }

  private handleNetBlueAction(payload: BlueActionPayload): void {
    if (this.activeArea !== 'blue') return;
    const isSelf = payload.actorId === this.net.myId;

    switch (payload.action) {
      case 'door_r1':
        this.blueWorld.execDoorR1();
        break;
      case 'door_r2_push':
        this.blueWorld.execDoorR2Push();
        break;
      case 'door_r3':
        this.blueWorld.execDoorR3();
        break;
      case 'door_l3_open':
        this.blueWorld.execDoorL3Open();
        break;
      case 'door_l2':
        this.blueWorld.execDoorL2();
        break;
      case 'door_l1_unlock':
        this.blueWorld.execDoorL1Unlock();
        break;
      case 'door_l1_force':
        this.blueWorld.execDoorL1Force();
        break;
      case 'door_l1_slam_behind':
        this.blueWorld.execDoorL1SlamBehind();
        break;
      case 'l1_clipping':
        this.blueWorld.execClippingTaken(isSelf);
        break;
      case 'l1_book_screech':
        this.blueWorld.triggerScreechEvent();
        break;
      case 'door7_spotted':
        this.blueWorld.execDoor7Spotted();
        break;
      case 'door7_scare':
        this.blueWorld.execDoor7Scare();
        break;
      case 'return_surface':
        this.blueWorld.activateReturnSurfaceState();
        break;
      case 'watchers_reveal':
        this.triggerWatchersAndGiantLocal();
        break;
      case 'pistol_shot': {
        if (!isSelf) {
          const av = this.remoteAvatars.get(payload.actorId);
          av?.triggerMuzzleFlash();
          if (payload.shotPos) {
            this.audio.playGunshot(new THREE.Vector3(...payload.shotPos));
          }
        }
        if (payload.hitGiant && this.net.isHost()) {
          if (!isSelf) {
            this.blueWorld.recordGiantShotHit();
          }
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantEvent({
            kind: 'shot_hit',
            pos: g.pos,
            yaw: g.yaw,
            headYaw: g.headYaw,
            shotsHit: g.shotsHit,
          });
        }
        break;
      }
      case 'player_extracted': {
        if (!isSelf) {
          const p = this.net.getPlayerInfo(payload.actorId);
          if (p) {
            this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} THROUGH THE GLASS`, 3.0);
          }
        }
        this.checkMultiplayerRoundEnd();
        break;
      }
    }
  }

  private triggerWatchersAndGiantLocal(): void {
    if (this.sawWatchersCue) return;
    this.sawBendCue = true;
    this.sawWatchersCue = true;
    this.blueWorld.stageReturnAmbushBehindPlayer(this.playerPos);
    this.blueWorld.watchersRevealed = true;
    if (!this.bendTwangPlayed) {
      this.bendTwangPlayed = true;
      this.blueWorld.triggerCableTwang();
      this.audio.playOneShot('sfx_wire_twang', { volume: 0.78, rate: 0.82 });
    }
    if (!this.spectating && !this.localDead) {
      this.stamina = 1;
      this.staminaExhausted = false;
      this.fpRig.resetAmmo();
      this.fpRig.setPistolDrawn(true);
      this.audio.playOneShot('sfx_clasp', { volume: 0.44, rate: 1.48, maxDuration: 0.25 });
    }

    this.giantSpawned = true;
    if (!this.net.isOnline() || this.net.isHost()) {
      this.blueWorld.spawnWatchingColossus(this.playerPos);
      if (this.net.isHost()) {
        const g = this.blueWorld.getGiantSyncState();
        this.net.hostBroadcastGiantEvent({
          kind: 'spawn',
          pos: g.pos,
          yaw: g.yaw,
          headYaw: g.headYaw,
          shotsHit: g.shotsHit,
        });
      }
    }

    this.audio.playOneShot('sfx_whisper', { volume: 0.34, rate: 0.65, lowpassHz: 1100 });
    this.audio.playSubDrop(0.95, 1.9);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.026);
    this.glitchLevel = Math.max(this.glitchLevel, 0.82);

    this.voice.line('blue_watchers', true);
  }

  private handleNetGiantEvent(ev: GiantSyncEvent): void {
    if (this.activeArea !== 'blue') return;
    const isLocalTarget = ev.targetId === this.net.myId;
    this.blueWorld.applyRemoteGiantEvent(ev, isLocalTarget, this.playerPos, this.camera);
    if (ev.kind === 'snap_kill' && ev.targetId && !isLocalTarget) {
      this.checkMultiplayerRoundEnd();
    }
  }

  private handlePeerDisconnected(peerId: string): void {
    const av = this.remoteAvatars.get(peerId);
    if (av) {
      this.ui.showToast(`UNIT-${String(av.slot).padStart(2, '0')} · CABLE SLACK`, 3.0);
      av.detach();
      this.remoteAvatars.delete(peerId);
    }
    if (this.remoteMirrorSeq && !this.net.lobby?.mirrorPlacerId) {
      this.remoteMirrorSeq = null;
      this.hubScene.resetMirrorPlacement();
    }
    if (this.spectateTargetId === peerId) {
      this.spectateTargetId = null;
      this.cycleSpectateTarget(1);
    }
    if (['blue', 'green', 'violet', 'yellow', 'red'].includes(this.activeArea)) {
      this.checkMultiplayerRoundEnd();
    }
  }

  private handleHostDisconnected(reason: string): void {
    this.haunts.leave();
    this.voiceAudio.stopLocalMic();
    this.clearAllRemoteAvatars();
    this.knownLobbyPeers.clear();
    this.spectating = false;
    this.ui.setMultiplayerHUD(null);
    this.ui.setSpectatorBanner(null);
    this.enterTitle();
    this.ui.showLobbyModal('', reason);
  }

  private clearMpAutoRetry(): void {
    if (this.mpAutoRetryTimer) {
      window.clearTimeout(this.mpAutoRetryTimer);
      this.mpAutoRetryTimer = 0;
    }
  }

  private markLocalLobbyStatusOptimistic(status: 'dead' | 'extracted'): void {
    const me = this.net.lobby?.players.find((p) => p.id === this.net.myId);
    if (!me) return;
    if (status === 'dead') me.alive = false;
    else me.extracted = true;
  }

  private getSpectatedAvatar(): RemotePlayerAvatar | null {
    return this.spectateTargetId ? (this.remoteAvatars.get(this.spectateTargetId) ?? null) : null;
  }

  private deriveGreenZoneFromPos(pos: THREE.Vector3): GreenZone {
    if (pos.y < -9.5) return 'bunker';
    if (pos.y < -1.2) return 'cellar';
    if (pos.x > 13.8 && pos.x < 28.2 && pos.z > -20.2 && pos.z < -5.8) {
      return pos.y >= 2.2 ? 'house2' : 'house1';
    }
    return 'exterior';
  }

  private deriveVioletZoneFromPos(pos: THREE.Vector3): VioletZone {
    if (pos.y > 60) return 'floor114';
    if (pos.y > 20) return 'floor74';
    if (pos.z < -21.8 && Math.abs(pos.x) < 16.0) return 'lobby';
    return 'street';
  }

  private finishLocalGiantKill(): void {
    if (!this.net.isOnline()) {
      this.soloSignalLost(this.blueKillReason);
      return;
    }

    // In multiplayer: restore Giant back to plains and spectate surviving teammates if any remain!
    this.markLocalLobbyStatusOptimistic('dead');
    this.blueWorld.resetCloseKillVisual();
    const runners = this.getAliveUnextractedPeerIds();
    if (runners.length > 0) {
      this.enterSpectatorMode('dead');
    } else {
      this.checkMultiplayerRoundEnd();
    }
  }

  private getAliveUnextractedPeerIds(): string[] {
    if (!this.net.lobby) return [];
    return this.net.lobby.players
      .filter((p) => p.id !== this.net.myId && p.alive && !p.extracted)
      .map((p) => p.id);
  }

  private hasAnySurvivorExtracted(): boolean {
    if (!this.net.lobby) return false;
    return this.net.lobby.players.some((p) => p.alive && p.extracted);
  }

  private checkMultiplayerRoundEnd(): void {
    if (!this.net.isOnline() || !this.net.lobby || this.activeArea === 'hub' || this.mpRoundEnded) return;
    if (this.giantKillTimer >= 0) return; // Wait for local VHS snap-kill beat to finish
    const stillRunning = this.net.lobby.players.filter((p) => p.alive && !p.extracted);
    if (stillRunning.length > 0) return;
    if (this.level instanceof RedTestWorld && this.level.resolving) return;

    this.ui.clearToast();
    this.mpRoundEnded = true;
    this.spectating = true;
    this.ui.showPlaying();
    this.ui.setSpectatorBanner(null);
    this.ui.setPrompt(null);
    this.ui.setAmmoDisplay(false, 0);
    this.voice.clear();
    this.audio.stopAllLoops(0.5);

    // One line on black, for everyone at once. Nobody has to click anything.
    const survivors = this.net.lobby.players.filter((p) => p.alive && p.extracted).length;
    const total = this.net.lobby.players.length;
    const color = this.activeArea as DiscColor;
    const sec = survivors === 0 ? 3.4 : 6.2;
    if (survivors === 0) {
      this.ui.showCard('SIGNAL LOST', `${total} cables. No weight on any of them.`, '#b9b2a2', sec);
    } else {
      const s = Math.floor(this.tapeTimeSec);
      const time = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      const count = survivors === total ? `${total} went in. ${total} came out. We counted ${total + 1}.` : `${total} went in. ${survivors} came out.`;
      this.ui.showCard(DISC_COLORS[color].shortLabel, `${time} · ${count}`, DISC_COLORS[color].css, sec);
      if (color === 'violet') window.setTimeout(() => this.mpRoundEnded && this.voice.line('violet_fin_logged', true), 900);
    }
    this.dropoutBlackTimer = sec + 1.2;
    if (!this.net.isHost()) return;
    this.clearMpAutoRetry();
    this.mpAutoRetryTimer = window.setTimeout(() => {
      this.mpAutoRetryTimer = 0;
      if (!this.net.isOnline() || !this.net.isHost() || !this.mpRoundEnded || this.activeArea === 'hub') return;
      if (survivors === 0) {
        this.net.hostRetryReturnSprint();
      } else {
        this.net.hostReturnToHub(true);
        this.store.data.coopStage = this.net.lobby?.canonStageIndex ?? 0;
        this.store.save();
      }
    }, sec * 1000);
  }

  private enterSpectatorMode(reason: 'dead' | 'extracted'): void {
    this.spectating = true;
    this.spectateReason = reason;
    this.blobWhisperText = null;
    this.blobWhisperTimer = 0;
    this.fpRig.setEquipped(false);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.photos.hide(this.camera, settingsManager.get().fov);
    this.ui.setAmmoDisplay(false, 0);
    this.ui.setPrompt(null);
    this.cycleSpectateTarget(1);
  }

  private cycleSpectateTarget(step: number): void {
    const runners = this.getAliveUnextractedPeerIds();
    if (runners.length === 0) {
      this.spectateTargetId = null;
      this.checkMultiplayerRoundEnd();
      return;
    }
    const curIdx = this.spectateTargetId ? runners.indexOf(this.spectateTargetId) : -1;
    const nextIdx = (curIdx + step + runners.length) % runners.length;
    this.spectateTargetId = runners[nextIdx];
  }

  private updateSpectatorCamera(): void {
    const runners = this.getAliveUnextractedPeerIds();
    if (runners.length === 0) {
      this.checkMultiplayerRoundEnd();
      return;
    }
    if (!this.spectateTargetId || !runners.includes(this.spectateTargetId)) {
      this.spectateTargetId = runners[0];
    }

    const av = this.remoteAvatars.get(this.spectateTargetId);
    if (!av) return;

    this.camera.position.set(av.currentPos.x, av.currentPos.y + 1.56, av.currentPos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = av.currentYaw;
    this.camera.rotation.x = av.currentPitch;
    this.camera.rotation.z = 0;

    // Mirror the spectated teammate's live zone/floor so lighting, fog, audio crossfade & interiors match their feed!
    if (this.activeArea === 'blue') {
      this.underground = av.underground;
    } else if (this.activeArea === 'green') {
      this.greenZone = this.deriveGreenZoneFromPos(av.currentPos);
    } else if (this.activeArea === 'violet') {
      this.violetZone = this.deriveVioletZoneFromPos(av.currentPos);
    } else if (this.activeArea === 'yellow' || this.activeArea === 'red') {
      this.playerPos.copy(av.currentPos);
    }

    const unitLbl = `UNIT-${String(av.slot).padStart(2, '0')}`;
    const dead = this.spectateReason === 'dead';
    let banner = dead ? `NO CARRIER · ${unitLbl}` : `OUT · ${unitLbl}`;
    if (this.coop.myRescue !== null) banner = `SOMEBODY IS PULLING · ${String(this.coop.myRescue).padStart(2, '0')} m`;
    else if (dead && this.haunts.whispering) banner = `WHISPERING TO ${unitLbl} · ${this.haunts.whispering}`;
    else if (dead && this.haunts.knockOffered) banner = this.input.touchMode ? 'THEY HAVE GONE QUIET · KNOCK' : 'THEY HAVE GONE QUIET · [E] KNOCK';
    else if (dead && !this.input.touchMode) {
      if (this.coop.knockReady) banner += ' · [E] KNOCK · [F] THEIR LAMP';
      if (this.haunts.whisperReady) banner += ' · [Q] WHISPER';
    }
    if (this.coop.myRescue === null && runners.length > 1 && !this.input.touchMode) banner += ' · [A/D]';
    this.ui.setSpectatorBanner(banner, dead);
  }

  private collectSurfaceTargets(): SurfacePlayerTarget[] {
    const targets: SurfacePlayerTarget[] = [];
    if (!this.localDead && !this.localExtracted && !this.spectating && this.playerPos.y > -10 && !this.graced()) {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      targets.push({
        id: this.net.myId || 'local',
        pos: this.playerPos.clone(),
        camDir: dir,
      });
    }
    if (this.net.isOnline()) {
      for (const av of this.remoteAvatars.values()) {
        if (!av.alive || av.extracted || av.currentArea !== 'blue' || av.currentPos.y <= -10 || this.graced(av.peerId)) continue;
        const cp = Math.cos(av.currentPitch);
        const dir = new THREE.Vector3(
          -Math.sin(av.currentYaw) * cp,
          Math.sin(av.currentPitch),
          -Math.cos(av.currentYaw) * cp
        ).normalize();
        targets.push({
          id: av.peerId,
          pos: av.currentPos.clone(),
          camDir: dir,
        });
      }
    }
    return targets;
  }

  private updateMultiplayerFrame(dt: number, elapsed: number): void {
    if (!this.net.isOnline() || !this.net.lobby) {
      setSecondLamp(null, null, 0);
      return;
    }

    // 1. Send local player pose at 20Hz (including grounded/climbing/seated flags for Blender skeletal clips!)
    const localPose = this.localPose();
    this.net.updatePoseTick(dt, localPose);

    // 2. Ensure every remote avatar stays attached to the live active scene, update skeletal clips,
    //    and forward nearest active teammate lantern beam into `worldFx.uLamp2*` so their beam illuminates monsters!
    const activeScene = this.currentScene();
    let bestLampDistSq = Infinity;
    let foundSecondLamp = false;

    for (const av of this.remoteAvatars.values()) {
      if (av.root.parent !== activeScene) {
        av.attachTo(activeScene);
      }
      const talking = this.voiceAudio.isRemoteSpeaking(av.peerId);
      const spectatingThis = this.spectating && this.spectateTargetId === av.peerId;
      // During Green's bunker shaft look-up cinematic, hide teammates standing in the shaft cone so they never block the entity above!
      const blockingGreenShaft =
        this.activeArea === 'green' &&
        Boolean(this.greenShaftScareSeq) &&
        Math.hypot(av.currentPos.x - 20.5, av.currentPos.z - -14.5) < 2.6;
      av.update(dt, elapsed, this.netArea, this.camera, talking, spectatingThis || blockingGreenShaft);

      if (!spectatingThis && av.lanternOn && av.alive && !av.extracted && av.currentArea === this.netArea) {
        const dSq = av.currentPos.distanceToSquared(this.camera.position);
        if (dSq < bestLampDistSq && dSq < 900) {
          if (av.getLanternWorldBeam(this.secondLampPos, this.secondLampDir)) {
            bestLampDistSq = dSq;
            foundSecondLamp = true;
          }
        }
      }
    }
    setSecondLamp(foundSecondLamp ? this.secondLampPos : null, foundSecondLamp ? this.secondLampDir : null, foundSecondLamp ? 0.92 : 0);

    // 3. Update WebRTC 3D proximity, wall-occlusion & 1974 tether-radio voice mixing
    this.audio.updateListener(this.camera);
    const listenerHeadPos = this.camera.position;
    const listenerUnder = this.spectating ? this.camera.position.y < -15 : this.underground;
    const voiceColliders: BoxCollider[] = this.currentColliders();
    // The voice of whoever is being watched comes from just ahead: at exactly the listener's own head it would spin around
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()).add(listenerHeadPos);
    ahead.y -= 1.56;
    this.voiceAudio.update(
      listenerHeadPos,
      this.netArea,
      listenerUnder,
      this.spectating,
      (peerId) => {
        const av = this.remoteAvatars.get(peerId);
        if (!av) return null;
        const watched = this.spectating && av.alive && this.spectateTargetId === peerId;
        const midY = (listenerHeadPos.y + av.currentPos.y + 1.56) * 0.5;
        const occluded =
          av.alive &&
          !watched &&
          av.currentArea === this.netArea &&
          voiceColliders.length > 0 &&
          !hasLineOfSight(
            listenerHeadPos.x,
            listenerHeadPos.z,
            av.currentPos.x,
            av.currentPos.z,
            midY,
            voiceColliders
          );
        return {
          pos: watched ? ahead : av.currentPos,
          area: av.currentArea,
          underground: av.underground,
          alive: av.alive,
          occluded,
          watched,
        };
      }
    );

    if (this.activeArea !== 'hub' && this.activeArea !== 'inside' && this.activeArea !== 'ending') {
      const f = this.coopFrame(localPose);
      this.coop.update(dt, elapsed, f);
      this.haunts.update(dt, this.voiceFrame(f));
    } else {
      this.haunts.leave();
      this.coop.reset(this.activeArea);
    }

    // 3b. Host periodically syncs shared world snapshots (~2Hz) and live monster poses (~8Hz)
    if (this.net.isHost()) {
      if (this.activeArea === 'violet') {
        this.violetSnapshotAccum += dt;
        if (this.violetSnapshotAccum >= 0.45) {
          this.violetSnapshotAccum = 0;
          this.net.hostBroadcastVioletSnapshot(this.violetWorld.getSnapshot(this.tapeTimeSec));
        }
      } else if (this.activeArea === 'yellow' && this.level instanceof YellowTestWorld) {
        this.yellowSnapshotAccum += dt;
        if (this.yellowSnapshotAccum >= 0.25) {
          this.yellowSnapshotAccum = 0;
          this.net.hostBroadcastYellowSnapshot(this.level.getSnapshot(this.tapeTimeSec));
        }
      } else if (this.activeArea === 'red' && this.level instanceof RedTestWorld) {
        this.redSnapshotAccum += dt;
        if (this.redSnapshotAccum >= 0.45) {
          this.redSnapshotAccum = 0;
          this.net.hostBroadcastRedSnapshot(this.level.getSnapshot(this.tapeTimeSec));
        }
      }

      // 8Hz host-authoritative monster sync across Green, and Violet Climax
      this.monsterSyncAccum += dt;
      if (this.monsterSyncAccum >= 0.125) {
        this.monsterSyncAccum = 0;
        if (this.activeArea === 'green' && (this.greenWorld.uncleanStealthActive || this.greenWorld.uncleanStealthCompleted)) {
          this.net.hostBroadcastGreenMonsterSync(this.greenWorld.getSyncState());
        } else if (this.activeArea === 'violet' && this.violetWorld.climaxActive) {
          this.net.hostBroadcastVioletClimaxSync(this.violetWorld.getClimaxSyncState());
        }
      }
    }

    // 4. Refresh compact multiplayer HUD & voice badge at ~10Hz
    this.mpHudAccum += dt;
    if (this.mpHudAccum >= 0.1) {
      this.mpHudAccum = 0;
      const s = settingsManager.get();
      const speakingPeers: Array<{ slot: number; onRadio: boolean }> = [];
      for (const p of this.net.lobby.players) {
        if (p.id === this.net.myId) continue;
        if (this.voiceAudio.isRemoteSpeaking(p.id)) {
          speakingPeers.push({
            slot: p.slot,
            onRadio: this.voiceAudio.isRemoteOnRadio(p.id),
          });
        }
      }
      if (performance.now() < this.phantom.until) speakingPeers.push({ slot: this.phantom.slot, onRadio: true });
      this.ui.setMultiplayerHUD({
        lobby: this.net.lobby,
        myId: this.net.myId,
        micState: this.voiceAudio.getMicState(),
        micTransmitting: this.voiceAudio.isTransmitting(),
        micMuted: s.micMuted,
        voiceMode: s.voiceMode,
        speakingPeers,
        inHub: this.activeArea === 'hub',
      });
    }
  }
}
