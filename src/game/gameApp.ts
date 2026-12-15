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
import { InputManager } from '../engine/input';
import { PS1Pipeline } from '../engine/ps1Pipeline';
import { RadioVoiceEngine } from '../engine/radioVoice';
import { GameSettings, settingsManager } from '../engine/settings';
import { NetworkManager, buildInviteLink, sanitizeRoomCode } from '../net/networkManager';
import {
  BlueActionPayload,
  BlueWorldSnapshot,
  GiantSyncEvent,
  GreenActionPayload,
  GreenWorldSnapshot,
  LobbySnapshot,
  PlayerPose,
  VioletActionPayload,
  VioletActionType,
  VioletWorldSnapshot,
} from '../net/protocol';
import { VoiceAudioManager } from '../net/voiceAudio';
import { UIManager } from '../ui/uiManager';
import {
  BLUE_CORRIDOR_START_Z,
  BLUE_HOLE_Z,
  BLUE_SHAFT_BOTTOM_Y,
  BlueTestWorld,
  SurfacePlayerTarget,
  blueCanonTerrainHeight,
} from './blueTestWorld';
import { resolveHorizontalCollisions } from './collision';
import { FirstPersonRig } from './firstPersonRig';
import {
  GREEN_BUNKER_Y,
  GREEN_CELLAR_Y,
  GREEN_HOUSE1_Y,
  GREEN_HOUSE2_Y,
  GREEN_SPAWN_POS,
  GreenTestWorld,
  GreenZone,
  greenTerrainHeight,
} from './greenTestWorld';
import { HubScene } from './hubScene';
import { findFocusedInteractable } from './interactable';
import { RemotePlayerAvatar } from './remotePlayerAvatar';
import { GameStateStore } from './state';
import {
  VIOLET_F114_Y,
  VIOLET_F74_Y,
  VIOLET_LOBBY_Y,
  VIOLET_SPAWN_POS,
  VioletTestWorld,
  VioletZone,
} from './violetTestWorld';

type Area = 'hub' | 'blue' | 'green' | 'violet';

interface VioletElevatorSequence {
  fromFloor: 1 | 114 | 74;
  toFloor: 1 | 114 | 74;
  elapsed: number;
  duration: number;
  currentDisplayFloor: number;
  passed13: boolean;
  passed113: boolean;
}

interface VioletEpilogueSequence {
  elapsed: number;
  duration: number;
  shotsFired: number;
  darkCutPlayed: boolean;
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
  startPitch: number;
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

export class GameApp {
  private pipeline: PS1Pipeline;
  private audio: AudioEngine;
  private voice: RadioVoiceEngine;
  private voiceAudio: VoiceAudioManager;
  private net: NetworkManager;
  private input: InputManager;
  private ui: UIManager;
  private store = new GameStateStore();

  private camera: THREE.PerspectiveCamera;
  private fpRig: FirstPersonRig;
  private hubScene: HubScene;
  private blueWorld: BlueTestWorld;
  private greenWorld: GreenTestWorld;
  private violetWorld: VioletTestWorld;

  private activeArea: Area = 'hub';
  private greenZone: GreenZone = 'exterior';
  private violetZone: VioletZone = 'street';
  private violetElevSeq: VioletElevatorSequence | null = null;
  private violetEpilogueSeq: VioletEpilogueSequence | null = null;
  private pendingVioletSnapshot: VioletWorldSnapshot | null = null;
  private violetStinkCoughCooldown = 0;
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
  private soloCanonStageIndex = 0;

  // Multiplayer avatars, spectator mode & sync timers
  private remoteAvatars: Map<string, RemotePlayerAvatar> = new Map();
  private remoteMirrorSeq: RemoteMirrorSequence | null = null;
  private pendingBlueSnapshot: BlueWorldSnapshot | null = null;
  private localDead = false;
  private localExtracted = false;
  private spectating = false;
  private spectateReason: 'dead' | 'extracted' | null = null;
  private spectateTargetId: string | null = null;
  private mpRoundEnded = false;
  private lastSpeedRatio = 0;
  private mpHudAccum = 0;
  private giantPoseSyncAccum = 0;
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
  private earlyReturnWarnCooldown = 0;
  private autoPullTriggered = false;
  private sawBendCue = false;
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
  private fadeAlpha = 0;
  private fadeTarget = 0;
  private fadeDone: (() => void) | null = null;
  private shakeIntensity = 0;

  private clock = new THREE.Clock();
  private running = false;

  constructor(viewportEl: HTMLElement, uiRoot: HTMLElement) {
    const settings = settingsManager.get();
    this.pipeline = new PS1Pipeline(viewportEl, settings);
    this.audio = new AudioEngine(settings);
    this.voice = new RadioVoiceEngine(this.audio);
    this.voiceAudio = new VoiceAudioManager(this.audio, settings);
    this.input = new InputManager(this.pipeline.renderer.domElement);

    this.net = new NetworkManager(this.voiceAudio, {
      onLobbyUpdated: (lobby) => this.handleLobbyUpdated(lobby),
      onPoseReceived: (pose) => this.handleRemotePose(pose),
      onHubMirrorSequence: (placerId, color) => this.handleHubMirrorSequence(placerId, color),
      onHubMirrorRejected: (reqColor, stageNum) => this.handleHubMirrorRejected(reqColor, stageNum),
      onEnterBlue: (crossingColor) => this.handleNetEnterBlue(crossingColor),
      onEnterGreen: (crossingColor) => this.handleNetEnterGreen(crossingColor),
      onEnterViolet: (crossingColor) => this.handleNetEnterViolet(crossingColor),
      onEnterHub: (lobby) => this.handleNetEnterHub(lobby),
      onRetryReturnSprint: (lobby) => this.handleNetRetryReturnSprint(lobby),
      onBlueAction: (payload) => this.handleNetBlueAction(payload),
      onBlueSnapshot: (snap) => this.handleNetBlueSnapshot(snap),
      onGreenAction: (payload) => this.handleNetGreenAction(payload),
      onGreenSnapshot: (snap) => this.handleNetGreenSnapshot(snap),
      onVioletAction: (payload) => this.handleNetVioletAction(payload),
      onVioletSnapshot: (snap) => this.handleNetVioletSnapshot(snap),
      onGiantEvent: (ev) => this.handleNetGiantEvent(ev),
      onGiantPose: (pos, yaw, headYaw, shotsHit) => {
        if (this.activeArea === 'blue' && !this.net.isHost()) {
          this.blueWorld.setRemoteGiantPose(pos, yaw, headYaw, shotsHit);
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
    });

    this.camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.06, 650);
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
      onHostLobby: () => this.hostMultiplayerLobby(),
      onJoinLobby: (code) => this.joinMultiplayerLobby(code),
      onCopyInviteLink: () => this.copyInviteLink(),
      onLeaveLobby: () => this.leaveLobbyToTitle(),
      onRetryReturnSprint: () => {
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
    });

    this.hubScene = new HubScene({
      onTakeDisc: () => {
        this.equipHubDisc();
      },
      onCrossMirror: () => {
        if (this.mirrorPlaceSeq || this.remoteMirrorSeq) return;
        if (!this.hasDisc) {
          this.voice.say({ id: 'hub_take_disc', speaker: 'CONTROL', text: 'Take the disc from the pedestal first.' }, true);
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
      hasDisc: () => this.hasDisc,
      getDiscColor: () => this.store.data.discColor,
    });

    this.blueWorld = this.createBlueWorld();
    this.greenWorld = this.createGreenWorld();
    this.violetWorld = this.createVioletWorld();

    settingsManager.subscribe((s) => this.applySettings(s));
    this.input.onPointerLockChange((locked) => {
      if (this.ui.getMode() === 'playing') {
        this.ui.setPointerLockVisible(!locked);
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
      enterBlue: () => this.enterBlueTest(),
      enterGreen: () => this.enterGreenTest(),
      enterViolet: () => this.enterVioletTest(),
      enterHub: () => this.enterHub(),
      gotoVioletLobby: () => {
        this.enterVioletTest();
        this.violetWorld.applyAction('wipe_dirty_car');
        this.violetWorld.enteredCleanCar = true;
        this.violetWorld.dashboardInspected = true;
        this.violetWorld.applyAction('escort_arrived');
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
        this.fpRig.setPistolDrawn(true);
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
        this.playerPos.set(0, BLUE_SHAFT_BOTTOM_Y, -135.5);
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
        this.playerPos.set(0, blueCanonTerrainHeight(0, -52), -52);
        this.blueWorld.spawnWatchingColossus(this.playerPos);
        this.fpRig.setPistolDrawn(true);
        // Facing -Z slightly east: frames BOTH the 37 Watchers in the foreground AND the distant mist-shrouded watching Giant!
        this.yaw = -0.26;
        this.pitch = 0.06;
      },
      triggerWatchersView: () => {
        this.underground = false;
        this.blueWorld.activateReturnSurfaceState();
        this.blueWorld.watchersRevealed = true;
        this.playerPos.set(0, blueCanonTerrainHeight(0, -52), -52);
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
        violetFloor: this.violetWorld.currentFloor,
        objective:
          this.activeArea === 'violet'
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
        this.voice.say(
          {
            id: 'green_hatch_open',
            speaker: 'CONTROL',
            text: 'White concrete tunnel below—clean condition. Descend the ladder, and leave the hatch open so we do not sever your tether.',
          },
          true
        );
      },
      onDescendBunker: () => this.startGreenLadder('bunker'),
      onTakeDiary: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.45, maxDuration: 0.5 });
        this.store.discoverDoc('green_jakulsiv_diary');
        if (!this.spectating && this.activeArea === 'green') {
          this.input.exitPointerLock();
          this.input.clearMouseDelta();
          this.ui.showDocument(DOCUMENTS.green_jakulsiv_diary);
        }
        this.voice.say(
          {
            id: 'green_diary_taken',
            speaker: 'CONTROL',
            text: 'Bound book logged into Field Kit. Leave the revolver on the floor—check the desk for anything else.',
          },
          true
        );
      },
      onTakeClippings: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.45, maxDuration: 0.5 });
        this.store.discoverDoc('green_silver_feathers_clippings');
        if (!this.spectating && this.activeArea === 'green') {
          this.input.exitPointerLock();
          this.input.clearMouseDelta();
          this.ui.showDocument(DOCUMENTS.green_silver_feathers_clippings);
        }
        this.voice.say(
          {
            id: 'green_clippings_taken',
            speaker: 'CONTROL',
            text: 'Clipped newspaper articles secured in Field Kit. Nothing else of value—head back to the hatch ladder.',
          },
          true
        );
      },
      onInspectRevolver: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 1.15, maxDuration: 0.35 });
        this.voice.say(
          {
            id: 'green_revolver_leave',
            speaker: 'CONTROL',
            text: 'Empty six-shooter, three spent casings. Leave the gun where it lies.',
          },
          true
        );
      },
      onNeedEthernetFirst: () => {
        this.voice.say(
          {
            id: 'green_wait_ethernet',
            speaker: 'CONTROL',
            text: 'Wait—stop! Pan right beside the exiting doorway. Something is pushing a wall jack off the concrete.',
            urgent: true,
          },
          true
        );
      },
      onInspectEthernet: () => {
        this.audio.playWetDrag(0.38, 0.7);
        this.audio.playOneShot('sfx_cough', { volume: 0.58, rate: 0.96 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.25);
        this.voice.saySequence(
          [
            {
              id: 'green_ethernet_control',
              speaker: 'CONTROL',
              text: 'Looks like an Ethernet jack forced out by an amber substance. Can you collect a sample?',
            },
            {
              id: 'green_ethernet_subject',
              speaker: 'SUBJECT',
              text: 'No way—it stinks so bad I can barely breathe. If you want it, come get it yourself.',
            },
            {
              id: 'green_ethernet_ok',
              speaker: 'CONTROL',
              text: 'Copy. Leave it alone and climb back up the ladder.',
            },
          ],
          true
        );
      },
      onTunnelFigureScare: () => {
        this.audio.playSubDrop(0.95, 2.0);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.58, lowpassHz: 2200, maxDuration: 0.4 });
        this.audio.playOneShot('sfx_whisper', { volume: 0.62, rate: 0.72, maxDuration: 2.8 });
        this.glitchLevel = 0.88;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.032);
        // Lock player into a forced 3.4s terrifying look-up animation straight up the illuminated concrete shaft!
        this.greenShaftScareSeq = {
          elapsed: 0,
          duration: 3.4,
          startPos: this.playerPos.clone(),
          footPos: new THREE.Vector3(20.5, GREEN_BUNKER_Y, -14.52),
          startYaw: this.yaw,
          startPitch: this.pitch,
        };
        this.ui.setPrompt(null);
        setTimeout(() => {
          if (this.activeArea !== 'green') return;
          this.dropoutBlackTimer = 0.14;
          this.glitchLevel = Math.max(this.glitchLevel, 0.78);
        }, 2150);
        this.voice.saySequence(
          [
            {
              id: 'green_tunnel_figure_ctrl',
              speaker: 'CONTROL',
              text: 'Hold it—there is something gripping the rim straight above you! Do NOT climb until it pulls back!',
              urgent: true,
            },
            {
              id: 'green_tunnel_figure_subj',
              speaker: 'SUBJECT',
              text: 'Wait—it is pulling back off the hatch... climbing out now!',
            },
          ],
          true
        );
      },
      onAscendBunker: () => {
        this.greenShaftScareSeq = null;
        this.startGreenLadder('cellar');
      },
      onUncleanStealthStart: () => {
        this.audio.playSubDrop(0.85, 2.2);
        this.audio.playWetDrag(0.55, 1.8);
        this.glitchLevel = Math.max(this.glitchLevel, 0.52);
        // Canon Green Test beat: subject draws .38 sidearm trembling while watching the two colossal torsos crawl past!
        if (!this.spectating) {
          this.fpRig.resetAmmo();
          this.fpRig.setPistolDrawn(true);
        }
        this.voice.say(
          {
            id: 'green_unclean_stealth',
            speaker: 'CONTROL',
            text: 'Two massive featureless forms crawling across the field! Stay crouched with your light off—if you step out, shine your light, or fire that revolver, they WILL come straight for you!',
            urgent: true,
          },
          true
        );
      },
      onUncleanStealthWarning: () => {
        this.audio.playSubDrop(0.72, 1.2);
        this.glitchLevel = Math.max(this.glitchLevel, 0.65);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        this.voice.say(
          {
            id: 'green_unclean_warn',
            speaker: 'CONTROL',
            text: 'It is turning its head toward you! Kill your lantern [F] and get low in the shadows!',
            urgent: true,
          },
          true
        );
      },
      onUncleanAggroBellow: () => {
        this.audio.playUncleanBellow(3.4);
        this.audio.playSubDrop(1.0, 2.4);
        this.audio.playWetDrag(0.75, 2.2);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.048);
        this.glitchLevel = Math.max(this.glitchLevel, 0.85);
        this.ui.showToast('IT HEARD YOU — GET BACK DEEP INTO THE DARK CELLAR & KILL YOUR LIGHT [F]!', 4.2);
        this.voice.say(
          {
            id: 'green_unclean_aggro',
            speaker: 'CONTROL',
            text: 'It saw you—it is coming straight for the house! Fall back deep into the dark cellar and kill your light RIGHT NOW!',
            urgent: true,
          },
          true
        );
      },
      onUncleanKilledPlayer: () => {
        this.finishLocalGreenKill();
      },
      onUncleanStealthComplete: () => {
        this.fpRig.setPistolDrawn(false);
        this.voice.say(
          {
            id: 'green_unclean_clear',
            speaker: 'CONTROL',
            text: 'They are past the ridge. Return request denied—enter the farmhouse through the cellar ceiling hatch. Do not go outside.',
            urgent: true,
          },
          true
        );
      },
      onKitchenHatchLocked: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 0.85, maxDuration: 0.35 });
        this.voice.say(
          {
            id: 'green_kitchen_wait',
            speaker: 'CONTROL',
            text: this.greenWorld.hatchClosedAfterBunker
              ? 'Check what is making that noise outside the cellar steps first.'
              : 'Explore the cellar floor hatch and bunker below before entering the house.',
          },
          true
        );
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
        this.voice.say(
          {
            id: 'green_fridge_spoiled',
            speaker: 'CONTROL',
            text: 'Refrigerator left wide open—everything inside is spoiled. Heavy dust over the whole kitchen. Check the living room ahead.',
          },
          true
        );
      },
      onLaptopOpen: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.42, rate: 1.1, maxDuration: 0.35 });
        this.audio.playFaithfulOSChime();
        this.glitchLevel = Math.max(this.glitchLevel, 0.32);
        this.voice.say(
          {
            id: 'green_faithful_os',
            speaker: 'CONTROL',
            text: 'Wait—it powered on?! "Faithful OS" leaving standby... with no external power source.',
          },
          true
        );
      },
      onLaptopPowerOff: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.85 });
        this.voice.say(
          {
            id: 'green_laptop_dead',
            speaker: 'CONTROL',
            text: 'Screen went dead. Try picking up the laptop for Field Kit recovery.',
          },
          true
        );
      },
      onLaptopStuckPull: () => {
        this.audio.playWetDrag(0.45, 0.8);
        this.voice.say(
          {
            id: 'green_laptop_stuck',
            speaker: 'CONTROL',
            text: 'The recliner cushion is fused straight to the casing. Leave it where it is and head up those stairs.',
          },
          true
        );
      },
      onInspectNailedDoor: () => {
        this.audio.playOneShot('sfx_step_thud', { volume: 0.5, rate: 0.72 });
        this.voice.say(
          {
            id: 'green_nailed_door',
            speaker: 'CONTROL',
            text: 'Front door is nailed shut from the inside with thick planks. Leave it alone.',
          },
          true
        );
      },
      onOpenMasterDoor: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.52, rate: 0.85, maxDuration: 1.2 });
        this.voice.say(
          {
            id: 'green_master_room',
            speaker: 'CONTROL',
            text: 'Master bedroom. Bed is neatly made, wardrobe thrown open, clothes everywhere. Inspect what is laid out on the bed.',
          },
          true
        );
      },
      onInspectJewelry: () => {
        this.audio.playOneShot('sfx_cough', { volume: 0.48, rate: 1.0 });
        this.voice.say(
          {
            id: 'green_jewelry_stink',
            speaker: 'CONTROL',
            text: 'Leave the jewelry—do not touch it. Step across the hall and open the second door.',
          },
          true
        );
      },
      onOpenChildrenDoor: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.52, rate: 0.9, maxDuration: 1.2 });
        this.voice.say(
          {
            id: 'green_kids_room',
            speaker: 'CONTROL',
            text: 'Shared children\'s bedroom—boy and girl. Approach that dusty window and wipe the glass clear so we can see the terrain.',
          },
          true
        );
      },
      onInspectDumbwaiter: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.42, rate: 0.72, maxDuration: 0.9 });
        this.voice.say(
          {
            id: 'green_dumbwaiter',
            speaker: 'CONTROL',
            text: 'Inlaid dumbwaiter shaft at the end of the hall—empty and rusted shut.',
          },
          true
        );
      },
      onWipeWindowReveal300: () => {
        this.audio.playSubDrop(1.0, 2.2);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2200, maxDuration: 0.42 });
        this.audio.playOneShot('sfx_whisper', { volume: 0.34, rate: 0.66, lowpassHz: 1100 });
        this.glitchLevel = 0.34;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.018);
        this.voice.saySequence(
          [
            {
              id: 'green_window_city',
              speaker: 'CONTROL',
              text: 'City skyline roughly four kilometers out—wait, pan down! There are three hundred figures surrounding the house staring straight up at you!',
              urgent: true,
            },
            {
              id: 'green_window_subj',
              speaker: 'SUBJECT',
              text: 'There is nothing down there... stop messing with me.',
            },
            {
              id: 'green_window_return',
              speaker: 'CONTROL',
              text: 'Negative—return to the mirror immediately! Back down the stairs, through the cellar, follow the wire home!',
              urgent: true,
            },
          ],
          true
        );
      },
      onGroaningVibration: () => {
        this.audio.playSubterraneanGroan(4.8);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.58, lowpassHz: 1900, maxDuration: 0.45 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.048);
        this.glitchLevel = Math.max(this.glitchLevel, 0.84);
        this.voice.say(
          {
            id: 'green_groan_vibe',
            speaker: 'CONTROL',
            text: 'Did you hear that?! The whole Control Room just vibrated—get through the mirror right now!',
            urgent: true,
          },
          true
        );
      },
      onReturnTooEarly: () => {
        this.voice.say(
          {
            id: 'green_return_early',
            speaker: 'CONTROL',
            text: 'Return denied—follow the tether to the farmhouse and complete your inspection first.',
          },
          true
        );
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
      onLockedDoor: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.42, lowpassHz: 1100, maxDuration: 0.42 });
      },
      onDoorL2Plugged: () => {
        this.audio.playOneShot('sfx_step_thud', { volume: 0.36, rate: 0.78 });
      },
      onDoorR2Push: (count) => {
        this.audio.playOneShot('sfx_step_thud', { volume: 0.72, rate: 0.68 });
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.015);
        if (this.blueWorld.screechTriggered && count === 1) {
          this.audio.playWetDrag(0.32, 0.5);
        } else if (this.blueWorld.screechTriggered && count >= 2) {
          this.audio.playOneShot('sfx_creak', { volume: 0.58, rate: 0.78, maxDuration: 1.2 });
          this.glitchLevel = Math.max(this.glitchLevel, 0.28);
        }
      },
      onR2HandTwitch: () => {
        this.audio.playWetDrag(0.45, 0.85);
        this.audio.playOneShot('sfx_whisper', { volume: 0.32, rate: 0.78, lowpassHz: 1400 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.55);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.014);
      },
      onR2HandYankedAndSlam: () => {
        this.audio.playWetDrag(0.85, 0.45);
        this.audio.playSubDrop(0.95, 1.45);
        this.glitchLevel = 0.95;
        this.flashLevel = 0.22;
        this.shakeIntensity = 0.044;
        const allDone = this.blueWorld.areAllBunkerDoorsExplored();
        if (allDone) {
          this.allDoorsDoneCue = true;
        }
        setTimeout(() => {
          if (this.activeArea !== 'blue') return;
          this.audio.playOneShot('sfx_slam', { volume: 0.92, rate: 0.88 });
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.052);
          this.glitchLevel = 0.92;
          this.voice.say(
            allDone
              ? {
                  id: 'blue_r2_hand',
                  speaker: 'CONTROL',
                  text: 'It moved—leave it. Get back down the dirt tunnel to the cable right now.',
                  urgent: true,
                }
              : {
                  id: 'blue_r2_hand_more_doors',
                  speaker: 'CONTROL',
                  text: 'It moved—stay clear of R-2. Check the remaining doors in that hall before we haul you up.',
                  urgent: true,
                },
            true
          );
        }, 320);
      },
      onDoorL3Open: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.54, maxDuration: 1.3 });
        if (this.underground) {
          this.fpRig.setLanternOn(false);
          this.glitchLevel = Math.max(this.glitchLevel, 0.25);
        }
        this.voice.say(
          {
            id: 'blue_l3_melted',
            speaker: 'CONTROL',
            text: 'Room is empty. What is all over those walls—looks like melted brown plastic.',
          },
          true
        );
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
            this.voice.say(
              {
                id: 'blue_door7_blackout_retreat',
                speaker: 'CONTROL',
                text: 'Every lamp in that hall just blew—something behind oh-seven is awake. Do not look back, run for the cable NOW!',
                urgent: true,
              },
              true
            );
          } else {
            const missing = this.blueWorld.getMissingBunkerDoorLabels();
            this.voice.say(
              {
                id: 'blue_door7_blackout_more',
                speaker: 'CONTROL',
                text: `Every corridor light just popped—keep your lantern up! Check the remaining doors (${missing.join(', ')}) fast and get back to the shaft!`,
                urgent: true,
              },
              true
            );
          }
        }
      },
      onTryReturnTooEarly: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.36, rate: 0.85, lowpassHz: 1000, maxDuration: 0.35 });
        if (this.earlyReturnWarnCooldown <= 0) {
          this.earlyReturnWarnCooldown = 10.0;
          const missing = this.blueWorld.getMissingBunkerDoorLabels();
          this.voice.say(
            {
              id: 'blue_doors_incomplete',
              speaker: 'CONTROL',
              text: `Hold on—we still have unchecked doors (${missing.join(', ')}). Explore every door in that corridor before we pull you up.`,
            },
            true
          );
        }
      },
      onTakeClipping: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.26, rate: 0.8 });
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
        this.ui.showRecoveredClipping();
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
          this.voice.saySequence(
            [
              { id: 'blue_screech_subject', speaker: 'SUBJECT', text: 'Control, repeat last? All I heard was metal screeching.' },
              {
                id: 'blue_screech_control',
                speaker: 'CONTROL',
                text: 'We did not speak—we had to rip our headsets off. Get out of that room. The door is closing on its own.',
                urgent: true,
              },
            ],
            true
          );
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
            position: new THREE.Vector3(1.5, BLUE_SHAFT_BOTTOM_Y + 1.2, -152),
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
        this.voice.say(
          {
            id: 'blue_giant_overhead',
            speaker: 'CONTROL',
            text: 'It is right on top of you—do not stare at it! Shoot it or sprint for the mirror!',
            urgent: true,
          },
          true
        );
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
      onGiantSnapKill: (targetId?: string) => {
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
          });
          if (!isLocalTarget) {
            const victim = this.net.getPlayerInfo(targetId);
            if (victim) {
              this.ui.showToast(`UNIT-${String(victim.slot).padStart(2, '0')} · SIGNAL LOST`);
            }
            this.checkMultiplayerRoundEnd();
            return;
          }
        }
        if (!isLocalTarget) return;
        this.beginLocalGiantSnapKill();
      },
      onReturnThroughRift: () => this.triggerExtractionSequence(),
      onNetworkAction: this.net.isOnline()
        ? (action) => this.net.sendBlueAction({ action })
        : undefined,
    });
  }

  private beginLocalGiantSnapKill(): void {
    if (this.giantKillTimer >= 0 || this.extractionTriggered || this.localDead) return;
    this.localDead = true;
    this.giantKillTimer = 0;
    this.voice.clear();
    this.dropoutBlackTimer = 0.30;
    this.glitchLevel = 1.0;
    this.flashLevel = 0.32;
    this.shakeIntensity = 0.055;
    this.pitch = 0.04;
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
      this.net.sendBlueAction({ action: 'player_extracted' });
      // If teammates are still alive and running, spectate their live feeds until the whole squad extracts or falls
      const remainingRunners = this.getAliveUnextractedPeerIds();
      if (remainingRunners.length > 0) {
        this.enterSpectatorMode('extracted');
        this.ui.showToast('EXTRACTED SAFELY · MONITORING REMAINING UNITS');
      }
      return;
    }

    this.soloCanonStageIndex = (this.soloCanonStageIndex + 1) % MAX_LOBBY_PLAYERS;
    this.fadeTo(() => {
      this.audio.stopAllLoops(0.6);
      this.input.exitPointerLock();
      this.input.clearMouseDelta();
      this.ui.setAmmoDisplay(false, 0);
      this.ui.showBlueTestComplete(this.blueWorld.giantShotsHit);
    });
  }

  private retryReturnSprint(): void {
    if (this.activeArea === 'green') {
      this.localDead = false;
      this.localExtracted = false;
      this.spectating = false;
      this.spectateReason = null;
      this.mpRoundEnded = false;
      this.greenLadderSeq = null;
    this.greenShaftScareSeq = null;
    this.climbRollOffset = 0;
      this.greenShaftScareSeq = null;
      this.greenZone = 'cellar';
      this.underground = false;
      this.greenWorld.resetUncleanStealthForRetry();
      this.playerPos.set(18.0, GREEN_CELLAR_Y, -6.2);
      this.yaw = Math.PI;
      this.pitch = 0.06;
      this.fpRig.resetAmmo();
      this.fpRig.setLanternOn(false);
      this.fpRig.setPistolDrawn(true);
      this.dreadLevel = 0.62;
      this.glitchLevel = 0.35;
      this.ui.showPlaying();
      this.audio.playWetDrag(0.5, 1.4);
      this.voice.say(
        {
          id: 'green_stealth_retry',
          speaker: 'CONTROL',
          text: 'Back in the cellar shadows—keep low and keep your lantern off until both crawlers pass. Do NOT provoke them.',
          urgent: true,
        },
        true
      );
      return;
    }
    if (this.activeArea === 'violet') {
      this.localDead = false;
      this.localExtracted = false;
      this.spectating = false;
      this.spectateReason = null;
      this.mpRoundEnded = false;
      this.violetEpilogueSeq = null;
      this.violetElevSeq = null;
      this.violetZone = 'street';
      this.violetWorld.resetForExpresswaySprintRetry();
      this.playerPos.set(0, 0, -18.5);
      this.yaw = Math.PI;
      this.pitch = 0.14;
      this.fpRig.resetAmmo();
      this.fpRig.setPistolDrawn(true);
      this.dreadLevel = 0.72;
      this.glitchLevel = 0.35;
      this.ui.showPlaying();
      this.audio.playUncleanBellow(2.6);
      this.voice.say(
        {
          id: 'violet_sprint_retry',
          speaker: 'CONTROL',
          text: 'Move! Head for the wireless receiver—shoot its face if that arm drops across the avenue!',
          urgent: true,
        },
        true
      );
      return;
    }

    const crossingColor = this.net.lobby?.crossingColor ?? this.store.data.discColor;
    this.enterBlueTest(crossingColor);
    this.underground = false;
    this.blueWorld.activateReturnSurfaceState();
    this.blueWorld.watchersRevealed = true;
    this.sawHoleCue = true;
    this.enteredConcreteCue = true;
    this.allDoorsDoneCue = true;
    this.autoPullTriggered = true;
    this.sawBendCue = true;
    this.sawWatchersCue = true;
    this.giantSpawned = true;

    const slot = this.net.getMyPlayerInfo()?.slot ?? 1;
    const xOff = (slot - 1 - ((this.net.lobby?.players.length ?? 1) - 1) * 0.5) * 1.4;
    this.playerPos.set(xOff, blueCanonTerrainHeight(xOff, -52), -52);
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
    this.yaw = Math.PI; // facing south (+Z) toward the mirror rift so you can run or glance back
    this.pitch = 0.02;
    this.voice.say(
      {
        id: 'blue_watchers',
        speaker: 'CONTROL',
        text: 'Thirty-seven figures behind you—run back along the wire! Use the revolver if that thing closes in!',
        urgent: true,
      },
      true
    );
  }

  private tryFirePistol(): void {
    if (this.activeArea === 'violet') {
      if (
        !this.violetWorld.climaxActive ||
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
        this.pitch = THREE.MathUtils.clamp(this.pitch + 0.05, -1.38, 1.38);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.032);
        this.flashLevel = 0.72;
        this.glitchLevel = Math.max(this.glitchLevel, 0.44);

        const isClient = this.net.isOnline() && !this.net.isHost();
        const hit = this.violetWorld.fireAtUnclean(this.camera, !isClient);
        if (hit) {
          this.audio.playWetDrag(0.55, 0.75);
          this.audio.playSubDrop(0.75, 1.1);
          this.glitchLevel = Math.max(this.glitchLevel, 0.72);
        }
        if (this.net.isOnline()) {
          this.net.sendVioletAction({ action: 'pistol_shot', hitUnclean: hit });
        }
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
        this.pitch = THREE.MathUtils.clamp(this.pitch + 0.055, -1.38, 1.38);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.036);
        this.flashLevel = 0.72;
        this.glitchLevel = Math.max(this.glitchLevel, 0.52);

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
      this.pitch = THREE.MathUtils.clamp(this.pitch + 0.055, -1.38, 1.38);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.032);
      this.flashLevel = 0.72;
      this.glitchLevel = Math.max(this.glitchLevel, 0.46);

      const isClient = this.net.isOnline() && !this.net.isHost();
      const hit = this.blueWorld.fireAtGiant(this.camera, !isClient);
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
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
  }

  public async init(): Promise<void> {
    await Promise.all([this.hubScene.load(), this.greenWorld.load()]);
    this.enterTitle();
    this.running = true;

    // Auto-open Lobby Join modal if opened via an invite link (?join=CODE)
    const joinParam = new URLSearchParams(window.location.search).get('join');
    if (joinParam) {
      this.ui.showLobbyModal(sanitizeRoomCode(joinParam));
    }

    this.tick();
  }

  private startTitleAudio(): void {
    this.audio.stopAllLoops(0.5);
    this.audio.startLoop('title_drone', 'music_basement', {
      volume: 0.22,
      category: 'music',
      lowpassHz: 420,
      fadeInSec: 1.8,
    });
  }

  private enterTitle(): void {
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
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
    this.hubScene.setTitleMode(true);
    this.hubScene.resetMirrorPlacement();
    this.hubScene.setDiscColor(null);
    this.hubScene.setPedestalDiscVisible(true);
    this.fpRig.setEquipped(false);
    this.attachCamera(this.hubScene.scene);
    this.ui.showTitle();
    if (this.audio.isUnlocked()) {
      this.startTitleAudio();
    }
  }

  private equipHubDisc(): void {
    this.hasDisc = true;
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
      this.voice.say(
        { id: 'hub_harness_ready', speaker: 'CONTROL', text: 'Harness locked. Step up to the mirror when you are ready.' },
        true
      );
    } else {
      this.ui.showToast(
        `${DISC_COLORS[color].label} ASSIGNED · WAITING FOR ${DISC_COLORS[reqColor].label} DISC ON MIRROR`,
        4.2
      );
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
      duration: 2.75,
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

    // 1. Step smoothly into framing position facing the mirror center (0.0 -> 0.55s)
    const moveT = THREE.MathUtils.clamp(t / 0.55, 0, 1);
    const moveEase = moveT * moveT * (3 - 2 * moveT);

    if (t < 1.85) {
      this.playerPos.lerpVectors(seq.startPos, seq.standPos, moveEase);
    } else {
      // 4. Step forward into the glowing mirror portal (1.85 -> 2.75s)
      const stepT = THREE.MathUtils.clamp((t - 1.85) / 0.85, 0, 1);
      const stepEase = stepT * stepT;
      this.playerPos.lerpVectors(seq.standPos, seq.enterPos, stepEase);
    }

    this.yaw = THREE.MathUtils.lerp(seq.startYaw, seq.targetYaw, moveEase);
    this.pitch = THREE.MathUtils.lerp(seq.startPitch, seq.targetPitch, moveEase);
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, dt * 10);

    // 2. Reach left arm forward pressing the glowing disc flat against the mirror glass (0.40 -> 1.20s)
    const reachT = THREE.MathUtils.clamp((t - 0.40) / 0.80, 0, 1);
    const retractT = seq.discPlacedOnGlass ? THREE.MathUtils.clamp((t - 1.20) / 0.52, 0, 1) : 0;
    this.fpRig.setDiscPlaceAnimation(reachT, retractT);

    // 3. Contact moment (1.20s): disc adheres to the mirror glass & triggers liquid-portal ripple
    if (!seq.discPlacedOnGlass && t >= 1.20) {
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
      const rippleT = THREE.MathUtils.clamp((t - 1.20) / 1.15, 0, 1);
      this.hubScene.setMirrorPortalActivation(rippleT, seq.color, worldElapsed);
      if (t >= 1.85) {
        this.glitchLevel = Math.max(this.glitchLevel, 0.35 + ((t - 1.85) / 0.9) * 0.45);
      }
    }

    // 5. Cross seamlessly into the destination test world (Blue Test or Green Test by disc color!)
    if (!seq.fadeStarted && t >= 2.25) {
      seq.fadeStarted = true;
      this.flashLevel = Math.max(this.flashLevel, 0.35);
      this.audio.playOneShot('sfx_static_burst', { volume: 0.42, lowpassHz: 2000, maxDuration: 0.35 });
      if (this.net.isOnline()) {
        if (this.net.isHost()) {
          if (seq.color === 'green') {
            this.net.hostCommitEnterGreen(seq.color);
          } else if (seq.color === 'violet') {
            this.net.hostCommitEnterViolet(seq.color);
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
    this.ui.setCameraStamp('ANNEX 093 · 04:00');
    this.ui.setCableReadout(
      this.hasDisc ? `SCP-093 · ${meta.label}` : 'SCP-093 · ON PEDESTAL',
      false,
      this.hasDisc ? meta.css : undefined
    );

    let hint = 'TAKE SCP-093 FROM PEDESTAL';
    if (this.hasDisc) {
      hint =
        myColor === reqColor
          ? `PLACE ${meta.label} DISC ON MIRROR TO ENTER (${stageNum}/5)`
          : `WAIT FOR ${reqMeta.label} HOLDER TO OPEN MIRROR (${stageNum}/5)`;
    }
    this.ui.setObjectiveHint(hint);
    this.ui.setAmmoDisplay(false, 0);
  }

  private enterHub(): void {
    this.audio.unlock();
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

    if (!this.hasDisc) {
      this.voice.say({
        id: 'hub_intro',
        speaker: 'CONTROL',
        text: 'Annex 093 is live. Take the disc from the pedestal and step into the glass.',
      });
    }
  }

  private enterBlueTest(crossingColor?: DiscColor): void {
    this.audio.unlock();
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

    this.blueWorld = this.createBlueWorld();
    this.greenWorld = this.createGreenWorld();
    this.violetWorld = this.createVioletWorld();
    this.blueWorld.isNetworkClient = this.net.isOnline() && !this.net.isHost();
    const activeColor = crossingColor ?? this.net.lobby?.crossingColor ?? this.store.data.discColor;
    this.blueWorld.setCrossingTintColor(activeColor);

    this.sawHoleCue = false;
    this.enteredConcreteCue = false;
    this.allDoorsDoneCue = false;
    this.earlyReturnWarnCooldown = 0;
    this.autoPullTriggered = false;
    this.sawBendCue = false;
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
      position: new THREE.Vector3(-3.8, BLUE_SHAFT_BOTTOM_Y + 1.4, -162),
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
      this.voice.say({
        id: 'blue_intro',
        speaker: 'CONTROL',
        text: 'Camera feed is live. Same blue plains—no landmarks. Follow the tether straight ahead.',
      });
    }, 1050);
  }

  private enterGreenTest(_crossingColor?: DiscColor): void {
    this.audio.unlock();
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
    this.fpRig.setDiscColor('green');
    this.fpRig.setShowDiscInHand(false);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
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

    this.ui.showPlaying();
    this.ui.setTapeLabel('SCP-093 // GREEN TEST · 1974');
    this.ui.setAmmoDisplay(false, 0);
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);

    this.audio.playOneShot('sfx_static_burst', { volume: 0.38, lowpassHz: 2200, maxDuration: 0.28 });
    setTimeout(() => {
      if (this.activeArea !== 'green' || this.inTitle) return;
      this.voice.say({
        id: 'green_intro',
        speaker: 'CONTROL',
        text: 'Camera feed is active. Same farmland—green tinge over everything. Relax your breathing and walk the perimeter of that two-story farmhouse to your right.',
      });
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
      endPos = new THREE.Vector3(20.5, GREEN_BUNKER_Y, -14.08);
      ladderYaw = 0;
      climbPitch = -0.34;
      rungs = 16;
      duration = 4.2;
      lightOnMidway = true;
      onDone = () => {
        this.greenWorld.bunkerEntered = true;
        this.underground = true;
        this.voice.say({
          id: 'green_bunker_bottom',
          speaker: 'CONTROL',
          text: 'Fifty-three meters of cable out. Looks like a family shelter—three bunks. Sweep the bunker and recover any documents into your Field Kit.',
        });
      };
    } else if (targetZone === 'cellar' && this.greenZone === 'bunker') {
      // Climbing UP the 11m white concrete shaft centered cleanly inside the hatch opening (NEVER through the floor!)
      ladderStartPos = new THREE.Vector3(20.5, GREEN_BUNKER_Y, -14.55);
      ladderEndPos = new THREE.Vector3(20.5, GREEN_CELLAR_Y, -14.55);
      endPos = new THREE.Vector3(20.5, GREEN_CELLAR_Y, -12.85);
      ladderYaw = 0;
      climbPitch = 0.28;
      rungs = 16;
      duration = 3.8;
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
          this.voice.saySequence(
            [
              {
                id: 'green_hear_that_subj',
                speaker: 'SUBJECT',
                text: 'Wait—freeze. Control, are you hearing that outside?!',
              },
              {
                id: 'green_hear_that_ctrl',
                speaker: 'CONTROL',
                text: 'Negative, no audio on our end. Approach the cellar shelter steps slowly and peek outside.',
              },
            ],
            true
          );
        }, 1250);
      };
    } else if (targetZone === 'house1') {
      // Climbing UP the wooden cellar ladder into the 1F Kitchen floor hatch (25.0, -10.0)
      ladderStartPos = new THREE.Vector3(25.0, GREEN_CELLAR_Y, -10.22);
      ladderEndPos = new THREE.Vector3(25.0, GREEN_HOUSE1_Y, -10.05);
      endPos = new THREE.Vector3(24.0, GREEN_HOUSE1_Y, -10.0);
      ladderYaw = 0;
      climbPitch = 0.24;
      rungs = 9;
      duration = 2.6;
      onDone = () => {
        this.underground = false;
        this.voice.say({
          id: 'green_kitchen_enter',
          speaker: 'CONTROL',
          text: 'First floor kitchen. Heavy layer of dust on everything. Do not leave the house—check the living area adjacent to the kitchen.',
        });
      };
    } else {
      // Climbing DOWN from 1F Kitchen floor hatch back into the Cellar
      ladderStartPos = new THREE.Vector3(25.0, GREEN_HOUSE1_Y, -10.05);
      ladderEndPos = new THREE.Vector3(25.0, GREEN_CELLAR_Y, -10.22);
      endPos = new THREE.Vector3(24.2, GREEN_CELLAR_Y, -10.65);
      ladderYaw = 0;
      climbPitch = -0.30;
      rungs = 9;
      duration = 2.5;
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
    // Force player to stare STRAIGHT UP the bright white concrete shaft at the clawed horror gripping the rim!
    let sy = sc.startYaw;
    while (sy > Math.PI) sy -= Math.PI * 2;
    while (sy < -Math.PI) sy += Math.PI * 2;
    this.yaw = THREE.MathUtils.lerp(sy, 0, ease);
    this.pitch = THREE.MathUtils.lerp(sc.startPitch, 1.34, ease);
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0, dt * 8);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.008);
    if (sc.elapsed >= sc.duration) {
      this.greenShaftScareSeq = null;
    }
  }

  private finishLocalGreenKill(): void {
    if (this.localDead) return;
    this.localDead = true;
    this.audio.playUncleanBellow(2.2);
    this.audio.playSubDrop(1.0, 2.2);
    this.audio.playOneShot('sfx_static_burst', { volume: 0.9, lowpassHz: 2400, maxDuration: 0.5 });
    this.dropoutBlackTimer = 0.35;
    this.voice.clear();
    this.audio.stopAllLoops(0.45);
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
    this.ui.setAmmoDisplay(false, 0);
    this.ui.showGreenTestKilled(this.greenWorld.uncleanShotsHit);
  }

  private updateGreenStoryTriggers(dt: number): void {
    if (this.activeArea !== 'green' || this.greenLadderSeq) return;

    // 1. Seeing torn shelter door, children's bikes & boy's clothes descending cellar steps
    if (
      !this.greenSawClothesCue &&
      this.playerPos.x > 14.5 &&
      this.playerPos.x < 22.0 &&
      this.playerPos.z > -6.0 &&
      this.playerPos.z < 1.2
    ) {
      this.greenSawClothesCue = true;
      this.voice.say(
        {
          id: 'green_shelter_clothes',
          speaker: 'CONTROL',
          text: 'Easy—calm down. We have never seen this place either. Take a breath, then head down those shelter stairs into the cellar.',
        },
        true
      );
    }

    // 2. Reaching bottom of cellar stairs
    if (!this.greenEnteredCellarCue && this.greenZone === 'cellar' && this.playerPos.z < -7.5) {
      this.greenEnteredCellarCue = true;
      this.voice.say({
        id: 'green_cellar_enter',
        speaker: 'CONTROL',
        text: 'Cellar looks abandoned for years—no footprints in the dust. Check that metal bulkhead hatch set into the clay dirt on the floor.',
      });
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
      this.voice.say({
        id: 'green_silent_stairs',
        speaker: 'CONTROL',
        text: 'Wait—not a single creak on those old wooden stairs. Proceed carefully up to the hallway.',
      });
    }

    // 5. Reaching top of 2nd floor hallway
    if (!this.greenUpstairsHallCue && this.greenZone === 'house2' && this.playerPos.z > -15.5) {
      this.greenUpstairsHallCue = true;
      this.voice.say({
        id: 'green_hallway_top',
        speaker: 'CONTROL',
        text: 'Two doors off the hall, dumbwaiter inlaid at the far end. Check the door on your left first.',
      });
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
    this.ui.setAmmoDisplay(!this.spectating && this.fpRig.pistolDrawn, this.fpRig.ammo, 5);
  }

  private createVioletWorld(): VioletTestWorld {
    return new VioletTestWorld({
      onWipeDirtyCar: () => {
        this.audio.playOneShot('sfx_cough', { volume: 0.72, rate: 0.96 });
        this.audio.playWetDrag(0.32, 0.75);
        this.glitchLevel = Math.max(this.glitchLevel, 0.22);
        this.ui.showToast('INTERIOR PACKED SOLID WITH STRANGE BROWN MATTER', 3.4);
        this.voice.say(
          {
            id: 'violet_dirty_car_wipe',
            speaker: 'CONTROL',
            text: 'Copy—nothing visible inside except that brown matter. Check the remaining vehicles, especially the newer one across the street.',
          },
          true
        );
      },
      onInspectDirtyCar: (num) => {
        this.audio.playOneShot('sfx_cough', { volume: 0.58, rate: 1.04 });
        this.ui.showToast(`VEHICLE #${num} · SAME FOUL BROWN MATTER INSIDE`, 2.8);
      },
      onEnterCleanCar: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.52, rate: 0.9 });
        this.audio.playOneShot('sfx_slam', { volume: 0.65, rate: 1.05, lowpassHz: 950, maxDuration: 0.45 });
        this.playerPos.set(3.92, -0.14, -4.55);
        this.yaw = -0.45;
        this.pitch = -0.06;
        this.voice.say(
          {
            id: 'violet_car_chastise',
            speaker: 'CONTROL',
            text: 'Get out of there—your lifeline is only a steel cable. The door will not sever it, but we cannot recover a subject in motion.',
            urgent: true,
          },
          true
        );
      },
      onInspectDashboard: () => {
        this.audio.playTouchKeyBeep(false);
        this.ui.showToast('NO STEERING WHEEL · NO IGNITION · 4 BLANK GPS SCREENS', 3.8);
        this.voice.say(
          {
            id: 'violet_car_dash',
            speaker: 'CONTROL',
            text: 'Zero recognizable controls... stay inside the vehicle. This city is too large for a tethered solo test—dispatching a four-man armed escort team through the mirror now.',
          },
          true
        );
      },
      onEscortArrived: () => {
        this.audio.playOneShot('sfx_static_burst', { volume: 0.46, lowpassHz: 2200, maxDuration: 0.35 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.32);
        this.ui.showToast('4-PERSON ARMED ESCORT ARRIVED · WIRELESS RECEIVER SET AT MIRROR', 4.2);
        this.voice.say(
          {
            id: 'violet_escort_arrived',
            speaker: 'CONTROL',
            text: 'Escort team is on street level and receiver beacon is active. Step out of the car, remove your harness, and transfer to the wireless feed.',
          },
          true
        );
      },
      onExitCleanCarWireless: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.56, rate: 1.0 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2400, maxDuration: 0.42 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.58);
        this.playerPos.set(2.45, 0.0, -4.4);
        this.yaw = 0.0;
        this.pitch = 0.0;
        this.ui.setTapeLabel('SCP-093 // WIRELESS RX · ESCORT-1');
        this.ui.showToast('HARNESS RECOVERED · SWITCHED TO WIRELESS VIDEO FEED', 3.6);
        this.voice.say(
          {
            id: 'violet_enter_xea',
            speaker: 'CONTROL',
            text: 'Wireless video online—expect heavier interference. Proceed with the escort team into the nearest building: X.E.A. Research Partners Inc.',
          },
          true
        );
      },
      onOpenLobbyPC: () => {
        if (this.spectating || this.activeArea !== 'violet') return;
        this.audio.playFaithfulOSChime();
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
        this.ui.showFaithfulOSLoginModal(
          () => {
            this.audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.6 });
            this.glitchLevel = Math.max(this.glitchLevel, 0.3);
            if (this.net.isOnline()) {
              this.net.sendVioletAction({ action: 'lobby_pc_lockout' });
            } else {
              this.violetWorld.applyAction('lobby_pc_lockout');
            }
            this.ui.showToast('FAITHFUL OS LOCKED OUT & POWERED DOWN (NO TOWER FOUND)', 3.6);
            this.voice.say({
              id: 'violet_lobby_pc_dead',
              speaker: 'CONTROL',
              text: 'Terminal powered down with no tower or power button. Move past the desk to the elevators—take the functional shaft to the highest floor for a lay of the city.',
            });
          },
          (err) => this.audio.playTouchKeyBeep(err)
        );
      },
      onInspectBrokenElevator: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.4, rate: 0.72, maxDuration: 0.9 });
        this.ui.showToast('LEFT ELEVATOR BROKEN · EMPTY PLUNGING SHAFT', 3.0);
      },
      onOpenElevatorKeypad: () => {
        if (this.spectating || this.violetElevSeq || this.activeArea !== 'violet') return;
        this.audio.playTouchKeyBeep(false);
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
        const canReturnGround = this.violetWorld.watchersPanicDone;
        this.ui.showElevatorKeypadModal({
          currentFloor: this.violetWorld.currentFloor,
          floor74Lit: this.violetWorld.f114Btn74Lit,
          canReturnGround,
          onSelectFloor: (floor) => {
            this.startVioletElevator(floor);
          },
          onTouchBeep: (err) => this.audio.playTouchKeyBeep(err),
        });
      },
      onInspectF114TV: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.35, rate: 0.75 });
        this.ui.showToast('60"+ WIDE-SCREEN LCD TV · NO POWER', 3.0);
      },
      onViewF114South: () => {
        this.audio.playSubDrop(0.55, 1.3);
        this.ui.showToast('DOWNTOWN SKYLINE: BROWN GEL SPLASHED ON TOWERS & SHATTERED FLOORS', 4.4);
        this.voice.say(
          {
            id: 'violet_f114_south',
            speaker: 'CONTROL',
            text: 'Look at that brown growth splashed across the opposite buildings—seeping out of shattered floors. Escort-3 is calling you to the windows on the other side of the lounge.',
          },
          true
        );
      },
      onViewF114North: () => {
        this.audio.playWetDrag(0.45, 1.4);
        this.audio.playSubDrop(0.75, 1.8);
        this.glitchLevel = Math.max(this.glitchLevel, 0.34);
        this.ui.showToast('NORTH EXPRESSWAY: MASSIVE HALF-BODY HUMANOID DRAGGING ITSELF ALONG HIGHWAY', 4.8);
      },
      onF114Button74Lit: () => {
        this.voice.say(
          {
            id: 'violet_f114_btn74',
            speaker: 'CONTROL',
            text: 'Another giant torso on the encircling expressway... Wait—return to the elevator. Floor 74 is already activated. Nobody pressed it. Proceed to 74.',
            urgent: true,
          },
          true
        );
      },
      onInspectSignInSheet: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.25 });
        this.ui.showToast('CLINIC SIGN-IN SHEET · ALL DATES CARRY THE YEAR 1953', 3.6);
      },
      onOpenF74PC: () => {
        if (this.spectating || this.activeArea !== 'violet') return;
        this.audio.playFaithfulOSChime();
        if (this.net.isOnline()) {
          this.net.sendVioletAction({ action: 'inspect_f74_pc' });
        } else {
          this.violetWorld.applyAction('inspect_f74_pc');
        }
        this.input.exitPointerLock();
        this.input.clearMouseDelta();
        this.ui.showFaithfulOSDesktopModal((err) => this.audio.playTouchKeyBeep(err));
      },
      onInspectNotepad: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.28 });
        this.ui.showToast('NOTEPAD: "FROM THE DESK OF DR. BORISIZKI, BLESSED PURIFICATIONIST"', 3.8);
      },
      onOpenBorisizkiDoor: () => {
        this.audio.playOneShot('sfx_creak', { volume: 0.55, rate: 0.92, maxDuration: 0.95 });
        this.voice.say({
          id: 'violet_white_hall',
          speaker: 'CONTROL',
          text: 'Spotless white hallway—zero dust. Check the examination rooms, then have the escort team breach that key-coded door at the far end with C4.',
        });
      },
      onInspectEmptyMedCab: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.35, rate: 1.05 });
        this.ui.showToast('ALL MEDICINE CABINETS ARE COMPLETELY EMPTY', 3.0);
      },
      onDetonateC4: () => {
        this.audio.playC4Detonation();
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.055);
        this.flashLevel = 0.85;
        this.glitchLevel = Math.max(this.glitchLevel, 0.65);
        this.ui.showToast('C4 DETONATED · KEY-CODED DOOR BREACHED', 3.4);
        this.voice.say(
          {
            id: 'violet_chamber_open',
            speaker: 'CONTROL',
            text: 'Door is blown. Six large containment capsules inside—two broken, three still occupied. Move closer and zoom in on the patient charts mounted to the front.',
          },
          true
        );
      },
      onInspectChartMcZirka: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.32 });
        if (!this.spectating && this.activeArea === 'violet') {
          this.input.exitPointerLock();
          this.input.clearMouseDelta();
          this.ui.showDocument(DOCUMENTS.violet_chart_mczirka);
        }
      },
      onInspectChartFarafan: () => {
        this.audio.playOneShot('sfx_switch', { volume: 0.32 });
        if (!this.spectating && this.activeArea === 'violet') {
          this.input.exitPointerLock();
          this.input.clearMouseDelta();
          this.ui.showDocument(DOCUMENTS.violet_chart_farafan);
        }
      },
      onWatchersPanicStart: () => {
        this.audio.playSubDrop(0.95, 2.2);
        this.audio.playOneShot('sfx_whisper', { volume: 0.65, rate: 0.86, maxDuration: 2.8 });
        this.audio.playOneShot('sfx_static_burst', { volume: 0.55, lowpassHz: 2100, maxDuration: 0.4 });
        this.glitchLevel = Math.max(this.glitchLevel, 0.68);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.022);
        this.ui.showToast('WATCHERS SURROUNDING YOU — ESCORT COMMANDER DENIES ANYTHING IS THERE', 4.4);
        this.voice.say(
          {
            id: 'violet_watchers_panic',
            speaker: 'CONTROL',
            text: 'Hold your positions—wait! Escort reports the subject is alone in the corner, but our feed shows figures surrounding him. Escort-1, step forward and recover the subject.',
            urgent: true,
          },
          true
        );
      },
      onWatchersEscortRescue: () => {
        this.audio.playOneShot('sfx_whisper', { volume: 0.45, rate: 0.92, maxDuration: 2.0 });
        this.ui.showToast('THE FIGURES PART TO OPEN A PATHWAY FOR THE ESCORT AGENT', 3.6);
      },
      onWatchersPanicEnd: () => {
        this.audio.playSubDrop(0.55, 1.1);
        this.ui.showToast('FIGURES CLOSE RANKS BEHIND YOU · STEADFASTLY STARING', 3.6);
        this.voice.say(
          {
            id: 'violet_return_order',
            speaker: 'CONTROL',
            text: 'They closed ranks right behind you. We are terminating this test—grab that binder labeled "The Lord\'s Tears" from the reception desk and return to the ground floor immediately.',
            urgent: true,
          },
          true
        );
      },
      onTakeLordsTearsBinder: () => {
        this.audio.playOneShot('sfx_clasp', { volume: 0.48, rate: 1.0 });
        if (!this.spectating && this.activeArea === 'violet') {
          this.input.exitPointerLock();
          this.input.clearMouseDelta();
          this.ui.showDocument(DOCUMENTS.violet_lords_tears_binder);
        }
      },
      onExpresswayBellow: () => {
        this.audio.playUncleanBellow(3.8);
        this.audio.playSubDrop(1.0, 2.5);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.048);
        this.glitchLevel = Math.max(this.glitchLevel, 0.72);
        this.fpRig.resetAmmo();
        this.fpRig.setPistolDrawn(true);
        this.ui.showToast('TORSO ON RAISED EXPRESSWAY — SPRINT TO THE WIRELESS RECEIVER!', 4.6);
        this.voice.say(
          {
            id: 'violet_expressway_bellow',
            speaker: 'CONTROL',
            text: 'Raised expressway—it sees the team! Move, head for the wireless receiver! Fire at its face if that arm drops onto the street!',
            urgent: true,
          },
          true
        );
      },
      onUncleanCaughtPlayer: () => {
        this.finishLocalVioletKill();
      },
      onReturnTooEarly: () => {
        this.ui.showToast('CONTROL: COMPLETE X.E.A. RECONNAISSANCE BEFORE RETURNING', 3.2);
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

  private enterVioletTest(_crossingColor?: DiscColor): void {
    this.audio.unlock();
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

    this.violetWorld = this.createVioletWorld();
    this.violetWorld.isNetworkClient = this.net.isOnline() && !this.net.isHost();
    const otherHumans = Math.max(0, (this.net.lobby?.players.length ?? 1) - 1);
    this.violetWorld.setCoopTeammateCount(otherHumans);

    this.dreadLevel = 0.10;
    this.glitchLevel = 0.52;
    this.flashLevel = 0.18;

    this.fpRig.setEquipped(true);
    this.fpRig.setDiscColor('violet');
    this.fpRig.setShowDiscInHand(false);
    this.fpRig.resetAmmo();
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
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
    }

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
      volume: 0.24,
      category: 'ambience',
      position: new THREE.Vector3(0, 1.4, 15.2),
      fadeInSec: 1.0,
    });

    this.ui.showPlaying();
    this.ui.setTapeLabel('SCP-093 // VIOLET TEST · TETHER CH-03');
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);

    this.voice.say({
      id: 'violet_intro',
      speaker: 'CONTROL',
      text: 'Camera feed is live—modern downtown district, mostly bare streets. Examine those streamlined vehicles ahead along the avenue.',
    });
  }

  private startVioletElevator(targetFloor: 1 | 114 | 74): void {
    const fromFloor = this.violetWorld.currentFloor;
    if (fromFloor === targetFloor) return;
    this.audio.playOneShot('sfx_clasp', { volume: 0.55, rate: 0.85 });
    this.audio.playElevatorCue('missing_floor_drag');
    const duration = targetFloor === 114 ? 8.8 : targetFloor === 74 ? 5.6 : 6.2;
    this.violetElevSeq = {
      fromFloor,
      toFloor: targetFloor,
      elapsed: 0,
      duration,
      currentDisplayFloor: fromFloor,
      passed13: false,
      passed113: false,
    };
    this.ui.showToast(`ELEVATOR IN TRANSIT → FLOOR ${targetFloor}`, 2.6);
  }

  private updateVioletElevator(dt: number): void {
    const seq = this.violetElevSeq;
    if (!seq) return;
    seq.elapsed += dt;
    const t = THREE.MathUtils.clamp(seq.elapsed / seq.duration, 0, 1);

    // Non-linear ride curve: lingers noticeably while passing missing floors 13 and 113!
    let rawFloor = Math.round(THREE.MathUtils.lerp(seq.fromFloor, seq.toFloor, t));
    if (rawFloor === 13) rawFloor = seq.toFloor > seq.fromFloor ? 12 : 14;
    if (rawFloor === 113) rawFloor = seq.toFloor > seq.fromFloor ? 112 : 114;
    seq.currentDisplayFloor = rawFloor;

    if (seq.toFloor === 114 && !seq.passed13 && t > 0.14) {
      seq.passed13 = true;
      this.audio.playElevatorCue('missing_floor_drag');
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.008);
      this.ui.showToast('ELEVATOR SLOWS PASSING MISSING FLOOR 13...', 2.4);
    }
    if (seq.toFloor === 114 && !seq.passed113 && t > 0.82) {
      seq.passed113 = true;
      this.audio.playElevatorCue('missing_floor_drag');
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.009);
      this.ui.showToast('ELEVATOR SLOWS PASSING MISSING FLOOR 113...', 2.4);
    }

    this.shakeIntensity = Math.max(this.shakeIntensity, 0.003);

    if (t >= 1) {
      const dest = seq.toFloor;
      this.violetElevSeq = null;
      this.audio.playElevatorCue('ding');
      this.audio.playOneShot('sfx_creak', { volume: 0.42, rate: 1.15, maxDuration: 0.65 });

      const act: VioletActionType =
        dest === 114 ? 'elevator_go_114' : dest === 74 ? 'elevator_go_74' : 'elevator_go_ground';
      if (this.net.isOnline()) {
        this.net.sendVioletAction({ action: act });
      } else {
        this.violetWorld.applyAction(act);
      }

      if (dest === 114) {
        this.violetZone = 'floor114';
        this.playerPos.set(3.0, VIOLET_F114_Y, -31.8);
        this.yaw = Math.PI; // facing the dead 60" LCD TV & South skyline windows!
        this.pitch = -0.02;
        this.voice.say({
          id: 'violet_f114_arrive',
          speaker: 'CONTROL',
          text: 'Floor 114—dusty lounge, dead sixty-inch screen straight ahead. Move to those open windows at the far end and angle the camera over the city.',
        });
      } else if (dest === 74) {
        this.violetZone = 'floor74';
        this.playerPos.set(3.0, VIOLET_F74_Y, -21.2);
        this.yaw = 0.25;
        this.pitch = -0.02;
        this.voice.say({
          id: 'violet_f74_arrive',
          speaker: 'CONTROL',
          text: 'Floor 74 looks like a doctor\'s waiting area. Check the reception desk, sign-in sheet, and that active Faithful OS desktop.',
        });
      } else {
        this.violetZone = 'lobby';
        this.playerPos.set(3.0, VIOLET_LOBBY_Y, -38.8);
        this.yaw = Math.PI; // facing South toward the X.E.A. glass exit doors!
        this.pitch = 0.0;
        this.voice.say({
          id: 'violet_ground_return',
          speaker: 'CONTROL',
          text: 'Back on the ground floor. Head straight out through the glass doors toward the wireless receiver.',
        });
      }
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

    if (this.dreadLevel > 0.38) {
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
    }
  }

  private updateVioletHUD(): void {
    if (this.violetEpilogueSeq) {
      this.ui.setTapeLabel('RECOVERED CAMERA // ESCORT-4 [K.I.A.]');
      this.ui.setCameraStamp('PLAYBACK · +00:65');
      this.ui.setCableReadout('WIRELESS RX · SIGNAL DEGRADED', true);
      this.ui.setObjectiveHint(
        this.violetEpilogueSeq.elapsed < 5.2
          ? 'ESCORT MEMBER ██████ FIRING AT DESCENDING ENTITY'
          : this.violetEpilogueSeq.elapsed < 8.4
            ? '[CAMERA FACE DOWN — 65 SECONDS OF DARKNESS]'
            : 'ENTITY CRAWLING BACK ONTO RAISED EXPRESSWAY'
      );
      this.ui.setAmmoDisplay(false, 0);
      return;
    }

    const t = Math.floor(this.tapeTimeSec);
    const hrs = String(Math.floor(t / 3600)).padStart(2, '0');
    const mins = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
    const secs = String(t % 60).padStart(2, '0');
    this.ui.setCameraStamp(`REC ${hrs}:${mins}:${secs}`);

    if (this.violetElevSeq) {
      this.ui.setCableReadout(
        `X.E.A. ELEVATOR · FL ${String(this.violetElevSeq.currentDisplayFloor).padStart(3, '0')}`,
        false,
        '#c7a6f7'
      );
      this.ui.setObjectiveHint(`IN TRANSIT → FLOOR ${this.violetElevSeq.toFloor}`);
      this.ui.setAmmoDisplay(false, 0);
      return;
    }

    if (this.violetWorld.wirelessActive) {
      const floorStr = `FL ${String(this.violetWorld.currentFloor).padStart(3, '0')}`;
      const sigStrength = this.violetWorld.climaxActive ? 'WEAK' : this.violetWorld.currentFloor === 1 ? 'LOCK' : 'INTERF.';
      this.ui.setCableReadout(`WIRELESS ${sigStrength} · ${floorStr}`, this.violetWorld.climaxActive, '#c7a6f7');
    } else {
      const m = Math.round(Math.hypot(this.playerPos.x, this.playerPos.z - 15.2));
      this.ui.setCableReadout(`TETHER ${String(m).padStart(3, '0')}m`, false, '#c7a6f7');
    }
    this.ui.setObjectiveHint(this.violetWorld.getCurrentObjectiveHint());
    this.ui.setAmmoDisplay(this.fpRig.pistolDrawn, this.fpRig.ammo);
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
      this.net.sendVioletAction({ action: 'player_extracted' });
      const remaining = this.getAliveUnextractedPeerIds();
      if (remaining.length > 0) {
        this.ui.showToast('YOU CROSSED BACK THROUGH THE MIRROR · MONITORING SQUAD', 4.0);
        this.enterSpectatorMode('extracted');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    // Advance solo canon progression cleanly from Violet (stage 2) -> Yellow (stage 3)
    if (this.soloCanonStageIndex < 3) {
      this.soloCanonStageIndex = 3;
    }
    // Play the canon 11.5-second recovered-camera found-footage epilogue of left-behind Escort-4!
    this.startVioletEpilogue();
  }

  private startVioletEpilogue(): void {
    this.violetZone = 'street';
    this.fpRig.setEquipped(false);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
    this.ui.setPrompt(null);
    this.violetEpilogueSeq = {
      elapsed: 0,
      duration: 11.2,
      shotsFired: 0,
      darkCutPlayed: false,
    };
    this.ui.showToast('RECOVERED CAMERA FOOTAGE · ESCORT MEMBER ██████ [K.I.A.]', 4.2);
  }

  private updateVioletEpilogue(dt: number): void {
    const seq = this.violetEpilogueSeq;
    if (!seq) return;
    seq.elapsed += dt;
    const progress = THREE.MathUtils.clamp(seq.elapsed / seq.duration, 0, 1);

    this.violetWorld.setEpiloguePose(progress);

    // Camera sits at Escort-4's fallen street perspective near the mirror exit looking up at the expressway!
    if (seq.elapsed < 5.0) {
      this.camera.position.set(-1.1, 1.45, 10.5);
      this.camera.lookAt(0, 12.0 - progress * 14.0, 26.0 - progress * 12.0);
      this.glitchLevel = Math.max(this.glitchLevel, 0.42 + progress * 0.5);
      this.dreadLevel = 0.96;
      // Automatic bursts fired into the descending creature's featureless face!
      if (seq.shotsFired < 5 && seq.elapsed > 0.6 + seq.shotsFired * 0.65) {
        seq.shotsFired++;
        this.audio.playGunshot();
        this.audio.playWetDrag(0.45, 0.5);
        this.flashLevel = 0.65;
        this.shakeIntensity = 0.035;
        this.violetWorld.recordUncleanShotHit();
      }
    } else if (seq.elapsed < 8.2) {
      // Camera knocked to the asphalt — 65 seconds of black darkness compressed into 3.2 eerie seconds!
      if (!seq.darkCutPlayed) {
        seq.darkCutPlayed = true;
        this.audio.playOneShot('sfx_slam', { volume: 0.85, rate: 0.72, lowpassHz: 600 });
        this.audio.playSubDrop(1.0, 2.6);
        this.audio.playOneShot('sfx_static_burst', { volume: 0.75, lowpassHz: 1800, maxDuration: 0.4 });
      }
      this.dropoutBlackTimer = 0.25;
      this.glitchLevel = 0.92;
      this.camera.position.set(-1.1, 0.22, 10.5);
      this.camera.lookAt(0, 0.4, 14.0);
    } else {
      // Light returns on the asphalt camera — creature crawls back onto the elevated expressway and departs!
      this.dropoutBlackTimer = 0;
      this.camera.position.set(-1.1, 0.28, 10.5);
      this.camera.lookAt(8.0, 16.5, 36.0);
      this.glitchLevel = Math.max(this.glitchLevel, 0.36);
    }

    if (seq.elapsed >= seq.duration) {
      this.violetEpilogueSeq = null;
      this.dropoutBlackTimer = 0;
      this.audio.stopAllLoops(0.5);
      this.input.exitPointerLock();
      this.input.clearMouseDelta();
      const chartsRead =
        (this.violetWorld.chartMcZirkaRead ? 1 : 0) + (this.violetWorld.chartFarafanRead ? 1 : 0);
      this.ui.showVioletTestComplete(this.violetWorld.binderTaken, chartsRead, this.violetWorld.uncleanShotsHit);
    }
  }

  private finishLocalVioletKill(): void {
    if (this.localDead) return;
    this.localDead = true;
    this.audio.playSubDrop(1.0, 2.2);
    this.audio.playOneShot('sfx_static_burst', { volume: 0.88, lowpassHz: 2400, maxDuration: 0.45 });
    this.dropoutBlackTimer = 0.35;
    this.voice.clear();

    if (this.net.isOnline()) {
      if (this.net.isHost()) {
        this.net.hostMarkPlayerKilled(this.net.myId);
      }
      const remaining = this.getAliveUnextractedPeerIds();
      if (remaining.length > 0) {
        this.ui.showToast('ABSORBED BY EXPRESSWAY ENTITY · SPECTATING SURVIVORS', 4.0);
        this.enterSpectatorMode('dead');
        return;
      }
      this.checkMultiplayerRoundEnd();
      return;
    }

    this.audio.stopAllLoops(0.45);
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
    this.ui.setAmmoDisplay(false, 0);
    this.ui.showVioletTestKilled(this.violetWorld.uncleanShotsHit);
  }

  private triggerGreenExtractionSequence(): void {
    if (this.extractionTriggered || this.localDead) return;
    this.extractionTriggered = true;
    this.localExtracted = true;
    this.voice.clear();
    this.audio.playOneShot('sfx_static_burst', { volume: 0.62, lowpassHz: 2400, maxDuration: 0.5 });
    this.audio.playSubDrop(0.88, 1.6);
    this.glitchLevel = 0.95;
    this.flashLevel = 0.4;

    if (this.net.isOnline()) {
      this.net.sendGreenAction({ action: 'player_extracted' });
      const remainingRunners = this.getAliveUnextractedPeerIds();
      if (remainingRunners.length > 0) {
        this.enterSpectatorMode('extracted');
        this.ui.showToast('EXTRACTED SAFELY · MONITORING REMAINING UNITS');
      }
      return;
    }

    this.soloCanonStageIndex = (this.soloCanonStageIndex + 1) % MAX_LOBBY_PLAYERS;
    this.fadeTo(() => {
      this.audio.stopAllLoops(0.6);
      this.input.exitPointerLock();
      this.input.clearMouseDelta();
      this.ui.setAmmoDisplay(false, 0);
      this.ui.showGreenTestComplete(this.greenWorld.diaryTaken, this.greenWorld.clippingsTaken);
    });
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
      duration: direction === 'down' ? 9.5 : 7.8,
      startPos: this.playerPos.clone(),
      endPos: direction === 'down' ? botTunnel : topEdge,
      lightSwitchedOn: false,
      creakAccum: 0,
    };

    if (direction === 'up') {
      // Only speak during the involuntary cable surge — let the downward drop stay eerily quiet!
      this.audio.playSubDrop(0.85, 1.5);
      this.voice.saySequence(
        [
          { id: 'blue_pullup_control', speaker: 'CONTROL', text: 'Wait—hundred-meter cable surge! Stop climbing. Why are you ascending?', urgent: true },
          { id: 'blue_pullup_subject', speaker: 'SUBJECT', text: 'I am not climbing! The rope is pulling me up!', urgent: true },
        ],
        true
      );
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
        if (Math.random() < 0.08) {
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
        this.voice.say({
          id: 'blue_bottom',
          speaker: 'CONTROL',
          text: 'Hundred meters of cable out. Move down the dirt passage toward that light.',
        });
      } else {
        // Pure eerie wind silence as you emerge back onto the plains — follow the cable back!
        if (this.net.isOnline()) {
          this.net.sendBlueAction({ action: 'return_surface' });
        } else {
          this.blueWorld.activateReturnSurfaceState();
        }
        this.fpRig.setLanternOn(false);
      }
    }
  }

  private updateCanonStoryTriggers(): void {
    if (this.activeArea !== 'blue' || this.shaftSeq) return;

    // 1. Reaching the crude hole
    if (!this.underground && !this.sawHoleCue && this.playerPos.z < BLUE_HOLE_Z + 8.0) {
      this.sawHoleCue = true;
      this.voice.say({
        id: 'blue_hole',
        speaker: 'CONTROL',
        text: 'There is a hole in the earth ahead. Step up to the edge and drop in on the pulley.',
      });
    }

    // 2. Entering concrete corridor
    if (this.underground && !this.enteredConcreteCue && this.playerPos.z < BLUE_CORRIDOR_START_Z + 1.5) {
      this.enteredConcreteCue = true;
      this.audio.playOneShot('sfx_clasp', { volume: 0.32, rate: 1.25, maxDuration: 0.35 });
      this.voice.say({
        id: 'blue_corridor_all_doors',
        speaker: 'CONTROL',
        text: 'Concrete hall. Six side doors, and a seventh barricaded at the end. Check every single one before we pull you up.',
      });
    }

    // 2b. Once every single bunker door has been explored, Control orders immediate return!
    if (this.underground && !this.allDoorsDoneCue && this.blueWorld.areAllBunkerDoorsExplored()) {
      this.allDoorsDoneCue = true;
      this.voice.say(
        {
          id: 'blue_all_doors_done',
          speaker: 'CONTROL',
          text: 'Every door is logged. Get back down the dirt tunnel to the cable right now.',
          urgent: true,
        },
        true
      );
    }

    // 3. Returning down dirt tunnel -> ONLY pull up once EVERY bunker door has been explored!
    if (this.underground && !this.autoPullTriggered && this.playerPos.z > BLUE_HOLE_Z - 6.2) {
      if (this.blueWorld.areAllBunkerDoorsExplored()) {
        this.autoPullTriggered = true;
        this.startShaft('up');
      } else if (this.enteredConcreteCue && this.earlyReturnWarnCooldown <= 0) {
        this.earlyReturnWarnCooldown = 10.0;
        const missing = this.blueWorld.getMissingBunkerDoorLabels();
        this.voice.say(
          {
            id: 'blue_doors_incomplete',
            speaker: 'CONTROL',
            text: `Hold on—we still have unchecked doors (${missing.join(', ')}). Explore every door in that corridor before we pull you up.`,
          },
          true
        );
      }
    }

    // 4. Return walk on surface: 90-degree cable bend!
    if (!this.underground && this.blueWorld.returnPhaseActive && !this.sawBendCue && this.playerPos.z > -60) {
      this.sawBendCue = true;
      this.glitchLevel = Math.max(this.glitchLevel, 0.42);
      this.voice.say({
        id: 'blue_bend',
        speaker: 'CONTROL',
        text: 'Hold on—the cable is bending ninety degrees into the grass. Turn around. Slowly.',
        urgent: true,
      });
    }

    // 5. Player turns back (-Z) -> 37 smooth achromatic Watchers + distant mist-shrouded watching Giant + wire TWANG!
    if (!this.underground && this.sawBendCue && !this.sawWatchersCue) {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      if (dir.z < -0.5 || this.playerPos.z > -38) {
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
    this.ui.setAmmoDisplay(!this.spectating && this.fpRig.pistolDrawn, this.fpRig.ammo, 5);
  }

  private openPause(): void {
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
    this.ui.showPause(this.activeArea !== 'hub', this.net.lobby, this.net.myId, this.net.isHost());
  }

  private resumeGame(): void {
    this.ui.showPlaying();
    this.input.clearMouseDelta();
    this.input.requestPointerLock();
    this.ui.setPointerLockVisible(!this.input.isPointerLocked);
  }

  private attachCamera(scene: THREE.Scene): void {
    if (this.camera.parent) this.camera.parent.remove(this.camera);
    scene.add(this.camera);
  }

  private fadeTo(fn: () => void): void {
    this.fadeTarget = 1;
    this.fadeDone = () => {
      fn();
      this.fadeTarget = 0;
    };
  }

  private updatePlayer(dt: number): void {
    const s = settingsManager.get();
    const { dx, dy } = this.input.consumeMouseDelta();
    if (this.input.isPointerLocked) {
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
      this.applyCamera(0, dx, dy, dt);
      return;
    }
    if (this.activeArea === 'violet' && this.violetWorld.insideCleanCar) {
      // Seated inside the immaculate 4th car — eye level centered cleanly on windshield, blank GPS dash & passenger window!
      this.playerPos.set(3.92, -0.14, -4.55);
      this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, 0.65, dt * 8);
      this.applyCamera(0, dx, dy, dt);
      return;
    }

    const crouch = this.input.isDown('KeyC') || this.input.isDown('ControlLeft');
    const sprint = this.input.isDown('ShiftLeft') && !crouch;
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, crouch ? 1 : 0, dt * 10);

    let fwd = 0;
    let right = 0;
    if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) fwd += 1;
    if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) fwd -= 1;
    if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) right += 1;
    if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) right -= 1;

    const moveDir = new THREE.Vector3();
    if (fwd !== 0 || right !== 0) {
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      moveDir.set(-sy * fwd + cy * right, 0, -cy * fwd - sy * right).normalize();
    }

    const speed = crouch ? 1.45 : sprint ? 5.15 : 3.05;
    const px = this.playerPos.x;
    const pz = this.playerPos.z;
    this.playerPos.x += moveDir.x * speed * dt;
    this.playerPos.z += moveDir.z * speed * dt;

    if (this.isGrounded && this.input.consumePress('Space')) {
      this.playerVelY = 3.2;
      this.isGrounded = false;
    }
    this.playerVelY -= 11.5 * dt;
    this.playerPos.y += this.playerVelY * dt;

    const rad = 0.34;
    const h = 1.65 - this.crouchBlend * 0.5;

    if (this.activeArea === 'hub') {
      resolveHorizontalCollisions(this.playerPos, rad, h, this.hubScene.colliders, this.hubScene.walkBounds);
      if (this.playerPos.y <= 0) {
        this.playerPos.y = 0;
        this.playerVelY = 0;
        this.isGrounded = true;
      }
    } else if (this.activeArea === 'green') {
      const colliders = this.greenWorld.getCollidersForZone(this.greenZone);
      const bounds =
        this.greenZone === 'exterior'
          ? { minX: -120, maxX: 90, minZ: -90, maxZ: 60 }
          : undefined;
      resolveHorizontalCollisions(this.playerPos, rad, h, colliders, bounds);
      const resolved = this.greenWorld.resolveZoneAndFloor(this.playerPos.x, this.playerPos.z, this.greenZone);
      this.greenZone = resolved.zone;
      this.greenOnSilentStairs = resolved.onSilentStairs;
      this.underground = this.greenZone === 'bunker';
      if (this.playerPos.y <= resolved.floorY) {
        this.playerPos.y = resolved.floorY;
        this.playerVelY = 0;
        this.isGrounded = true;
      }
    } else if (this.activeArea === 'violet') {
      // Seamlessly transition between street and X.E.A. lobby through the ajar etched glass doors at Z = -22!
      if (this.violetWorld.currentFloor === 1) {
        this.violetZone = this.playerPos.z < -22.0 ? 'lobby' : 'street';
      } else if (this.violetWorld.currentFloor === 114) {
        this.violetZone = 'floor114';
      } else {
        this.violetZone = 'floor74';
      }
      const colliders = this.violetWorld.getCollidersForZone(this.violetZone);
      resolveHorizontalCollisions(this.playerPos, rad, h, colliders);
      const targetFloorY =
        this.violetZone === 'floor114'
          ? VIOLET_F114_Y
          : this.violetZone === 'floor74'
            ? VIOLET_F74_Y
            : this.violetZone === 'lobby'
              ? VIOLET_LOBBY_Y
              : 0.0;
      if (this.playerPos.y <= targetFloorY) {
        this.playerPos.y = targetFloorY;
        this.playerVelY = 0;
        this.isGrounded = true;
      }
    } else if (!this.underground) {
      resolveHorizontalCollisions(this.playerPos, rad, h, this.blueWorld.surfaceColliders, {
        minX: -240,
        maxX: 240,
        minZ: -240,
        maxZ: 80,
      });
      const gy = blueCanonTerrainHeight(this.playerPos.x, this.playerPos.z);
      if (this.playerPos.y <= gy) {
        this.playerPos.y = gy;
        this.playerVelY = 0;
        this.isGrounded = true;
      }
    } else {
      resolveHorizontalCollisions(this.playerPos, rad, h, this.blueWorld.bunkerColliders);
      if (this.playerPos.y <= BLUE_SHAFT_BOTTOM_Y) {
        this.playerPos.y = BLUE_SHAFT_BOTTOM_Y;
        this.playerVelY = 0;
        this.isGrounded = true;
      }
    }

    const dist = Math.hypot(this.playerPos.x - px, this.playerPos.z - pz);
    const speedRatio = dist / Math.max(dt, 0.001) / 5.15;
    this.lastSpeedRatio = speedRatio;
    if (this.isGrounded && dist > 0.0005) {
      this.stepDistAccum += dist;
      const stride = crouch ? 1.25 : sprint ? 2.05 : 1.55;
      if (this.stepDistAccum >= stride) {
        this.stepDistAccum = 0;
        // Canon Green Test detail: the farmhouse wooden stairs remain completely silent!
        if (this.activeArea === 'green' && this.greenOnSilentStairs) {
          // intentional uncanny silence on the stairs
        } else {
          const onGrass =
            (this.activeArea === 'blue' && !this.underground) ||
            (this.activeArea === 'green' && this.greenZone === 'exterior');
          const snd = onGrass ? 'sfx_step_gravel' : 'sfx_step_thud';
          const vol = onGrass ? (sprint ? 0.32 : 0.2) : sprint ? 0.42 : 0.28;
          this.audio.playOneShot(snd, {
            volume: vol,
            rate: 0.82 + Math.random() * 0.22,
            lowpassHz: onGrass ? 1400 : 850,
          });
        }
      }
    }

    this.applyCamera(speedRatio, dx, dy, dt);
  }

  private applyCamera(speedRatio: number, mouseDX: number, mouseDY: number, dt: number): void {
    const s = settingsManager.get();
    const eyeH = 1.56 - this.crouchBlend * 0.5;
    if (speedRatio > 0.05 && this.isGrounded && !this.shaftSeq) {
      this.bobTime += dt * (6.0 + speedRatio * 4.0);
    }
    const bobAmp = s.headBob && this.isGrounded && !this.shaftSeq ? Math.min(1, speedRatio) * 0.032 : 0;
    let sx = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.0004) {
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 0.028);
    }

    this.camera.position.set(
      this.playerPos.x + Math.cos(this.bobTime) * bobAmp * 0.45 + sx,
      this.playerPos.y + eyeH + Math.sin(this.bobTime * 2) * bobAmp + sy,
      this.playerPos.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = sx * 0.8 + this.climbRollOffset;

    if (this.glitchLevel > 0.25 && this.fpRig.lanternOn) {
      this.fpRig.setAnomalyFlicker(Math.random() > 0.35 ? 1.0 : 0.25);
    } else {
      this.fpRig.setAnomalyFlicker(1.0);
    }

    this.fpRig.update(dt, speedRatio, mouseDX, mouseDY, s.headBob, this.dreadLevel);
  }

  private tick = (): void => {
    if (!this.running) return;
    requestAnimationFrame(this.tick);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.earlyReturnWarnCooldown > 0) this.earlyReturnWarnCooldown = Math.max(0, this.earlyReturnWarnCooldown - dt);
    if (this.glitchLevel > 0) this.glitchLevel = Math.max(0, this.glitchLevel - dt * 1.15);
    if (this.flashLevel > 0) this.flashLevel = Math.max(0, this.flashLevel - dt * 4.2);
    if (this.dropoutBlackTimer > 0) this.dropoutBlackTimer = Math.max(0, this.dropoutBlackTimer - dt);

    // Fade transition + brief VHS black dropout splice
    if (this.fadeAlpha !== this.fadeTarget) {
      const dir = this.fadeTarget > this.fadeAlpha ? 1 : -1;
      this.fadeAlpha = THREE.MathUtils.clamp(this.fadeAlpha + dir * dt * 2.0, 0, 1);
      if (this.fadeAlpha === 1 && this.fadeDone) {
        const fn = this.fadeDone;
        this.fadeDone = null;
        fn();
      }
    }
    const effectiveFade = this.dropoutBlackTimer > 0 ? Math.max(this.fadeAlpha, 0.94) : this.fadeAlpha;
    this.pipeline.setFade(effectiveFade);

    const cap = this.voice.update(dt);
    this.ui.setCaption(cap?.speaker ?? null, cap?.text ?? null, settingsManager.get().subtitles);
    this.ui.updateToast(dt);

    const mode = this.ui.getMode();
    if (mode !== 'playing') {
      this.input.clearMouseDelta();
    }

    // Voice Push-to-Talk (V) & Mute toggle (M) whenever online and not typing a lobby code
    const isOnline = this.net.isOnline();
    if (isOnline && mode !== 'lobby') {
      this.voiceAudio.setPttHeld(this.input.isDown('KeyV'));
      if (this.input.consumePress('KeyM')) {
        const cur = settingsManager.get();
        const nextMuted = !cur.micMuted;
        settingsManager.update({ micMuted: nextMuted });
        this.ui.showToast(nextMuted ? 'MICROPHONE MUTED [M]' : 'MICROPHONE ACTIVE [M]', 2.0);
      }
    } else {
      this.voiceAudio.setPttHeld(false);
    }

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
        }
      } else if (this.input.consumePress('KeyF') && this.fpRig.equipped && !this.mirrorPlaceSeq) {
        const wasOn = this.fpRig.lanternOn;
        this.fpRig.toggleLantern();
        // Turning flashlight OFF during Green's Unclean encounter cleanly brings the .38 back up!
        if (wasOn && this.activeArea === 'green' && this.greenWorld.uncleanStealthActive) {
          this.fpRig.setPistolDrawn(true);
        }
        this.audio.playOneShot('sfx_switch', { volume: 0.38 });
      } else if (
        (this.input.consumePress('KeyR') || this.input.consumePress('Digit1')) &&
        (this.activeArea === 'blue' || this.activeArea === 'green' || this.activeArea === 'violet') &&
        this.fpRig.equipped
      ) {
        this.fpRig.setPistolDrawn(!this.fpRig.pistolDrawn);
        this.audio.playOneShot('sfx_clasp', { volume: 0.34, rate: 1.2, maxDuration: 0.32 });
      }
      if (!this.spectating && this.input.consumeLeftClick() && this.fpRig.pistolDrawn) {
        this.tryFirePistol();
      }
    } else if (mode === 'paused' || mode === 'clipping') {
      if (this.input.consumePress('Escape')) {
        this.resumeGame();
      } else if (mode === 'clipping' && this.input.consumePress('KeyE')) {
        this.resumeGame();
      }
    }

    if (this.inTitle) {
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
        } else {
          this.updatePlayer(dt);
          const focused = this.remoteMirrorSeq
            ? null
            : findFocusedInteractable(this.camera, this.hubScene.interactables);
          this.ui.setPrompt(focused?.label ?? null);
          if (focused && this.input.consumePress('KeyE')) {
            focused.onInteract();
          }
        }
      } else if (this.mirrorPlaceSeq) {
        this.updateMirrorPlacement(dt, elapsed);
      }
      this.updateMultiplayerFrame(dt, elapsed);
      this.pipeline.setHorrorState(0.1, this.glitchLevel, this.flashLevel, 0.1);
      this.hubScene.update(elapsed, false);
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
            : findFocusedInteractable(this.camera, this.greenWorld.interactables);
        this.ui.setPrompt(focused?.label ?? null);
        if (focused && this.input.consumePress('KeyE')) {
          focused.onInteract();
        }
      }

      this.updateMultiplayerFrame(dt, elapsed);

      const isHostOrSolo = !this.net.isOnline() || this.net.isHost();
      const viewPos = this.spectating ? this.camera.position : this.playerPos;
      const { dreadBoost } = this.greenWorld.update(
        dt,
        elapsed,
        viewPos,
        this.camera,
        this.greenZone,
        this.crouchBlend,
        this.fpRig.lanternOn,
        this.lastSpeedRatio,
        isHostOrSolo
      );
      this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, dreadBoost, dt * 2.4);

      const greenGrade = this.greenZone === 'bunker' ? 0.24 : this.greenZone === 'exterior' ? 0.96 : 0.62;
      this.pipeline.setHorrorState(this.dreadLevel, this.glitchLevel, this.flashLevel, 0.0, greenGrade);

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

        const focused = this.violetElevSeq
          ? null
          : findFocusedInteractable(this.camera, this.violetWorld.interactables);
        this.ui.setPrompt(focused?.label ?? null);
        if (focused && this.input.consumePress('KeyE')) {
          focused.onInteract();
        }

        // Auto-extract cleanly when sprinting directly into the floating violet mirror rift during climax!
        if (
          this.violetZone === 'street' &&
          this.violetWorld.climaxActive &&
          !this.extractionTriggered &&
          !this.localDead &&
          Math.hypot(this.playerPos.x, this.playerPos.z - 15.0) < 2.2
        ) {
          this.triggerVioletExtractionSequence();
        }
      }

      this.updateMultiplayerFrame(dt, elapsed);

      const viewPos = this.spectating || this.violetEpilogueSeq ? this.camera.position : this.playerPos;
      this.violetWorld.update(dt, elapsed, viewPos, this.camera, this.violetZone, mode === 'playing');
      this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, this.violetWorld.ambientDread, dt * 2.6);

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
        this.dreadLevel,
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
          this.dropoutBlackTimer = 0.25;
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
        this.updateCanonStoryTriggers();
        this.updateCamcorderHUD();

        const focused = this.shaftSeq
          ? null
          : findFocusedInteractable(this.camera, this.blueWorld.interactables);
        this.ui.setPrompt(focused?.label ?? null);
        if (focused && this.input.consumePress('KeyE')) {
          focused.onInteract();
        }
      }

      this.updateMultiplayerFrame(dt, elapsed);

      const surfaceTargets = this.collectSurfaceTargets();
      const viewPos = this.spectating ? this.camera.position : this.playerPos;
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

      // Host broadcasts Giant pose at 10Hz while active so clients interpolate smoothly
      if (this.net.isHost() && this.blueWorld.isGiantActive()) {
        this.giantPoseSyncAccum += dt;
        if (this.giantPoseSyncAccum >= 0.1) {
          this.giantPoseSyncAccum = 0;
          const g = this.blueWorld.getGiantSyncState();
          this.net.hostBroadcastGiantPose(g.pos, g.yaw, g.headYaw, g.shotsHit);
        }
      }

      this.dreadLevel = THREE.MathUtils.lerp(this.dreadLevel, this.blueWorld.ambientDread, dt * 3.0);
      const isUnderView = viewPos.y < -15;
      const blueGrade = isUnderView ? 0.08 : 0.95;
      this.pipeline.setHorrorState(this.dreadLevel, this.glitchLevel, this.flashLevel, blueGrade);

      this.audio.updateListener(this.camera);
      this.pipeline.render(this.blueWorld.scene, this.camera, elapsed);
    }

    this.input.endFrame();
  };

  // ===========================================================================
  // MULTIPLAYER LOBBY, SYNC, VOICE & SPECTATOR MODE
  // ===========================================================================

  private async hostMultiplayerLobby(): Promise<void> {
    this.audio.unlock();
    const lobby = await this.net.hostLobby();
    this.knownLobbyPeers = new Set(lobby.players.map((p) => p.id));
    this.copyInviteLink(true);
    this.enterHub();
    this.ui.showToast(`LOBBY ${lobby.roomCode} LIVE · INVITE LINK COPIED (ESC FOR ROSTER)`, 4.5);
  }

  private async joinMultiplayerLobby(code: string): Promise<void> {
    this.audio.unlock();
    const lobby = await this.net.joinLobby(code);
    this.knownLobbyPeers = new Set(lobby.players.map((p) => p.id));
    const myInfo = this.net.getMyPlayerInfo();
    if (myInfo) {
      this.store.data.discColor = myInfo.color;
      this.store.save();
    }
    if (lobby.activeArea === 'blue') {
      this.enterBlueTest(lobby.crossingColor);
      this.ui.showToast(`JOINED EXPEDITION ${lobby.roomCode} IN PROGRESS`, 4.0);
    } else if (lobby.activeArea === 'green') {
      this.enterGreenTest(lobby.crossingColor);
      this.ui.showToast(`JOINED GREEN TEST ${lobby.roomCode} IN PROGRESS`, 4.0);
    } else if (lobby.activeArea === 'violet') {
      this.enterVioletTest(lobby.crossingColor);
      this.ui.showToast(`JOINED VIOLET TEST ${lobby.roomCode} IN PROGRESS`, 4.0);
    } else {
      this.enterHub();
      this.ui.showToast(`CONNECTED TO LOBBY ${lobby.roomCode}`, 3.5);
    }
  }

  private copyInviteLink(silent = false): void {
    if (!this.net.roomCode) return;
    const url = buildInviteLink(this.net.roomCode);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    if (!silent) {
      this.ui.showToast(`INVITE LINK COPIED · CODE ${this.net.roomCode}`, 3.0);
    }
  }

  private leaveLobbySilent(): void {
    this.net.disconnect();
    this.clearAllRemoteAvatars();
    this.knownLobbyPeers.clear();
    this.pendingBlueSnapshot = null;
    this.remoteMirrorSeq = null;
    this.spectating = false;
    this.spectateReason = null;
    this.spectateTargetId = null;
    this.ui.setMultiplayerHUD(null);
    this.ui.setSpectatorBanner(null);
  }

  private leaveLobbyToTitle(): void {
    this.leaveLobbySilent();
    this.voiceAudio.stopLocalMic();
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
    const activeScene =
      this.activeArea === 'hub'
        ? this.hubScene.scene
        : this.activeArea === 'green'
          ? this.greenWorld.scene
          : this.activeArea === 'violet'
            ? this.violetWorld.scene
            : this.blueWorld.scene;
    const activePeerIds = new Set<string>();
    for (const p of lobby.players) {
      activePeerIds.add(p.id);
      if (p.id === this.net.myId) continue;

      let av = this.remoteAvatars.get(p.id);
      if (!av) {
        av = new RemotePlayerAvatar(p.id, p.slot, p.color);
        av.attachTo(activeScene);
        this.remoteAvatars.set(p.id, av);
      }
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
    if ((this.activeArea === 'blue' || this.activeArea === 'green' || this.activeArea === 'violet') && !this.inTitle) {
      if (this.activeArea === 'violet') {
        this.violetWorld.setCoopTeammateCount(Math.max(0, lobby.players.length - 1));
      }
      this.checkMultiplayerRoundEnd();
    }
    if (this.ui.getMode() === 'paused') {
      this.ui.showPause(this.activeArea !== 'hub', lobby, this.net.myId, this.net.isHost());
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
      this.ui.showToast(`${unitLbl} PLACED ${DISC_COLORS[color].label} DISC ON MIRROR`, 3.0);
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
    this.ui.showToast(`MIRROR REQUIRES ${reqMeta.label} DISC FIRST (ORDER ${stageNumber}/5)`, 3.6);
    this.voice.say(
      {
        id: 'hub_mirror_order_reject',
        speaker: 'CONTROL',
        text: `Wrong resonance—stage ${stageNumber} of five requires the ${reqMeta.shortLabel.toLowerCase()} disc on the glass.`,
      },
      true
    );
  }

  private handleNetEnterBlue(crossingColor: DiscColor): void {
    this.fadeTo(() => {
      this.mirrorPlaceSeq = null;
      this.remoteMirrorSeq = null;
      this.hubScene.resetMirrorPlacement();
      this.enterBlueTest(crossingColor);
      if (crossingColor !== 'blue') {
        const meta = DISC_COLORS[crossingColor];
        this.ui.showToast(`${meta.label} CROSSING · ROUTED TO BLUE TEST SECTOR`, 4.0);
      }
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
    if (payload.action === 'player_extracted') {
      if (!isSelf) {
        const p = this.net.getPlayerInfo(payload.actorId);
        if (p) {
          this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} EXTRACTED THROUGH RIFT`, 3.0);
        }
      }
      this.checkMultiplayerRoundEnd();
      return;
    }
    this.greenWorld.applyAction(payload.action);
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

  private handleNetVioletAction(payload: VioletActionPayload): void {
    if (this.activeArea !== 'violet') return;
    const isSelf = payload.actorId === this.net.myId;
    if (payload.action === 'player_extracted') {
      if (!isSelf) {
        const p = this.net.getPlayerInfo(payload.actorId);
        if (p) {
          this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} EXTRACTED THROUGH RIFT`, 3.0);
        }
      }
      this.checkMultiplayerRoundEnd();
      return;
    }
    this.violetWorld.applyAction(payload.action, payload.hitUnclean);
  }

  private handleNetEnterHub(lobby: LobbySnapshot): void {
    this.handleLobbyUpdated(lobby);
    this.fadeTo(() => {
      this.enterHub();
      const req = DISC_COLORS[getRequiredCanonColor(lobby.canonStageIndex)];
      this.ui.showToast(`NEXT CANON STAGE (${lobby.canonStageIndex + 1}/5): ${req.label}`, 4.0);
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
            this.ui.showToast(`UNIT-${String(p.slot).padStart(2, '0')} EXTRACTED THROUGH RIFT`, 3.0);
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
    this.blueWorld.watchersRevealed = true;
    this.blueWorld.triggerCableTwang();
    if (!this.spectating && !this.localDead) {
      this.fpRig.setPistolDrawn(true);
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

    this.audio.playOneShot('sfx_wire_twang', { volume: 0.78, rate: 0.82 });
    this.audio.playOneShot('sfx_whisper', { volume: 0.3, rate: 0.68, lowpassHz: 1100 });
    this.audio.playSubDrop(0.92, 1.8);
    this.shakeIntensity = 0.026;
    this.glitchLevel = 0.82;

    this.voice.say(
      {
        id: 'blue_watchers',
        speaker: 'CONTROL',
        text: 'Thirty-seven figures behind you—why is the blue not touching them? Run back along the wire!',
        urgent: true,
      },
      true
    );
  }

  private handleNetGiantEvent(ev: GiantSyncEvent): void {
    if (this.activeArea !== 'blue') return;
    const isLocalTarget = ev.targetId === this.net.myId;
    this.blueWorld.applyRemoteGiantEvent(ev, isLocalTarget, this.playerPos, this.camera);
    if (ev.kind === 'snap_kill' && ev.targetId && !isLocalTarget) {
      const victim = this.net.getPlayerInfo(ev.targetId);
      if (victim) {
        this.ui.showToast(`UNIT-${String(victim.slot).padStart(2, '0')} · SIGNAL LOST`);
      }
      this.checkMultiplayerRoundEnd();
    }
  }

  private handlePeerDisconnected(peerId: string): void {
    const av = this.remoteAvatars.get(peerId);
    if (av) {
      this.ui.showToast(`UNIT-${String(av.slot).padStart(2, '0')} DISCONNECTED`, 3.0);
      av.detach();
      this.remoteAvatars.delete(peerId);
    }
    if (this.spectateTargetId === peerId) {
      this.spectateTargetId = null;
      this.cycleSpectateTarget(1);
    }
    if (this.activeArea === 'blue') {
      this.checkMultiplayerRoundEnd();
    }
  }

  private handleHostDisconnected(reason: string): void {
    this.clearAllRemoteAvatars();
    this.knownLobbyPeers.clear();
    this.spectating = false;
    this.ui.setMultiplayerHUD(null);
    this.ui.setSpectatorBanner(null);
    this.enterTitle();
    this.ui.showLobbyModal('', reason);
  }

  private finishLocalGiantKill(): void {
    if (!this.net.isOnline()) {
      this.audio.stopAllLoops(0.35);
      this.input.exitPointerLock();
      this.input.clearMouseDelta();
      this.ui.setAmmoDisplay(false, 0);
      this.ui.showBlueTestKilled(this.blueWorld.giantShotsHit);
      return;
    }

    // In multiplayer: restore Giant back to plains and spectate surviving teammates if any remain!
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

    this.mpRoundEnded = true;
    this.spectating = false;
    this.ui.setSpectatorBanner(null);
    this.audio.stopAllLoops(0.5);
    this.input.exitPointerLock();
    this.input.clearMouseDelta();
    this.ui.setAmmoDisplay(false, 0);

    const survivors = this.net.lobby.players.filter((p) => p.alive && p.extracted).length;
    const total = this.net.lobby.players.length;
    if (this.activeArea === 'green') {
      this.ui.showGreenTestComplete(this.greenWorld.diaryTaken, this.greenWorld.clippingsTaken, {
        online: true,
        isHost: this.net.isHost(),
        survivors,
        total,
      });
    } else if (this.activeArea === 'violet') {
      const chartsRead =
        (this.violetWorld.chartMcZirkaRead ? 1 : 0) + (this.violetWorld.chartFarafanRead ? 1 : 0);
      if (survivors > 0) {
        this.ui.showVioletTestComplete(
          this.violetWorld.binderTaken,
          chartsRead,
          this.violetWorld.uncleanShotsHit,
          {
            online: true,
            isHost: this.net.isHost(),
            survivors,
            total,
          }
        );
      } else {
        this.ui.showVioletTestKilled(this.violetWorld.uncleanShotsHit, {
          online: true,
          isHost: this.net.isHost(),
        });
      }
    } else if (survivors > 0) {
      this.ui.showBlueTestComplete(this.blueWorld.giantShotsHit, {
        online: true,
        isHost: this.net.isHost(),
        survivors,
        total,
      });
    } else {
      this.ui.showBlueTestKilled(this.blueWorld.giantShotsHit, {
        online: true,
        isHost: this.net.isHost(),
      });
    }
  }

  private enterSpectatorMode(reason: 'dead' | 'extracted'): void {
    this.spectating = true;
    this.spectateReason = reason;
    this.fpRig.setEquipped(false);
    this.fpRig.setLanternOn(false);
    this.fpRig.setPistolDrawn(false);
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

    const unitLbl = `UNIT-${String(av.slot).padStart(2, '0')}`;
    const prefix = this.spectateReason === 'dead' ? 'SIGNAL LOST · SPECTATING' : 'EXTRACTED · MONITORING';
    const switchHint = runners.length > 1 ? ' · [A/D] SWITCH FEED' : '';
    this.ui.setSpectatorBanner(`${prefix} ${unitLbl}${switchHint}`, this.spectateReason === 'dead');
  }

  private collectSurfaceTargets(): SurfacePlayerTarget[] {
    const targets: SurfacePlayerTarget[] = [];
    if (!this.localDead && !this.localExtracted && !this.spectating && this.playerPos.y > -10) {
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
        if (!av.alive || av.extracted || av.currentArea !== 'blue' || av.currentPos.y <= -10) continue;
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
    if (!this.net.isOnline() || !this.net.lobby) return;

    // 1. Send local player pose at 20Hz
    const localPose: PlayerPose = {
      id: this.net.myId,
      area: this.activeArea,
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
    };
    this.net.updatePoseTick(dt, localPose);

    // 2. Update 3D remote explorer avatars (hiding the avatar we are currently spectating inside)
    for (const av of this.remoteAvatars.values()) {
      const talking = this.voiceAudio.isRemoteSpeaking(av.peerId);
      av.update(dt, elapsed, this.activeArea, this.camera, talking);
      if (this.spectating && this.spectateTargetId === av.peerId) {
        av.root.visible = false;
      }
    }

    // 3. Update WebRTC 3D proximity & 1974 tether-radio voice mixing
    // Always sync Web Audio listener to the live camera first so HRTF panning & distances are zero-lag and exact.
    this.audio.updateListener(this.camera);
    const listenerHeadPos = this.camera.position;
    const listenerUnder = this.spectating ? this.camera.position.y < -15 : this.underground;
    this.voiceAudio.update(
      listenerHeadPos,
      this.activeArea,
      listenerUnder,
      this.spectating,
      (peerId) => {
        const av = this.remoteAvatars.get(peerId);
        if (!av) return null;
        return { pos: av.currentPos, area: av.currentArea, underground: av.underground };
      }
    );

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
