import { DiscColor } from '../content/intake';
import type { YellowWorldSnapshot } from '../game/yellowTestWorld';
import type { GreenUncleanSyncState } from '../game/greenTestWorld';
import type { TopFloorSync } from '../game/violetTopFloor';
import type { WardSync } from '../game/violetWard';
import type { VioletClimaxSyncState } from '../game/violetTestWorld';

export type { YellowWorldSnapshot, GreenUncleanSyncState, VioletClimaxSyncState };

export type GameArea = 'hub' | 'blue' | 'green' | 'violet' | 'yellow' | 'red';

/** Levels that share one small protocol: everyone enters together, and actions are relayed by name. */
export type SharedLevelArea = 'yellow' | 'red';

export interface LevelActionPayload {
  action: string;
  actorId: string;
}

export interface LobbyPlayerInfo {
  id: string;
  slot: number; // 1..5 -> UNIT-01..UNIT-05
  color: DiscColor;
  hasDisc: boolean;
  alive: boolean;
  extracted: boolean;
  isHost: boolean;
}

export interface LobbySnapshot {
  roomCode: string;
  hostId: string;
  canonStageIndex: number; // 0=Blue, 1=Green, 2=Violet, 3=Yellow, 4=Red
  activeArea: GameArea;
  crossingColor: DiscColor;
  players: LobbyPlayerInfo[];
  mirrorPlacerId: string | null;
  mirrorPlaceColor: DiscColor | null;
}

export interface PlayerPose {
  id: string;
  area: GameArea;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: number;
  speed: number;
  underground: boolean;
  lanternOn: boolean;
  pistolDrawn: boolean;
  hasDisc: boolean;
  shaftActive: boolean;
  speaking: boolean;
  /** How loudly, 0 to 1. Green listens for it. */
  loud?: number;
  grounded?: boolean;
  climbing?: boolean;
  seated?: boolean;
}

export type BlueActionType =
  | 'door_r1'
  | 'door_r2_push'
  | 'door_r3'
  | 'door_l3_open'
  | 'door_l2'
  | 'door_l1_unlock'
  | 'door_l1_force'
  | 'door_l1_slam_behind'
  | 'l1_clipping'
  | 'l1_book_screech'
  | 'door7_spotted'
  | 'door7_scare'
  | 'return_surface'
  | 'watchers_reveal'
  | 'pistol_shot'
  | 'player_killed'
  | 'player_extracted';

export interface BlueActionPayload {
  action: BlueActionType;
  actorId: string;
  shotPos?: [number, number, number];
  hitGiant?: boolean;
}

export interface BlueWorldSnapshot {
  checkedDoors: string[];
  l3Opened: boolean;
  l1Unlocked: boolean;
  clippingTaken: boolean;
  screechTriggered: boolean;
  l1SlammedBehind: boolean;
  door7Seen: boolean;
  door7ScareStarted: boolean;
  corridorBlackout: boolean;
  r2BashCount: number;
  r2ScareTriggered: boolean;
  r2ScareCompleted: boolean;
  returnPhaseActive: boolean;
  watchersRevealed: boolean;
  giantActive: boolean;
  giantPos: [number, number, number];
  giantYaw: number;
  giantHeadYaw: number;
  giantShotsHit: number;
  tapeTimeSec: number;
}

export interface GiantSyncEvent {
  kind: 'spawn' | 'unseen_advance' | 'stare_dropout' | 'loom_close' | 'shot_hit' | 'snap_kill';
  pos: [number, number, number];
  yaw: number;
  headYaw: number;
  dist?: number;
  shotsHit: number;
  targetId?: string;
  killReason?: 'giant_stare' | 'giant_close' | 'watchers';
  watcherPos?: [number, number, number];
}

export type GreenActionType =
  | 'hatch_open'
  | 'take_diary'
  | 'take_clippings'
  | 'inspect_ethernet'
  | 'tunnel_figure_scare'
  | 'close_hatch_after_bunker'
  | 'start_unclean_stealth'
  | 'complete_unclean_stealth'
  | 'kitchen_hatch_open'
  | 'laptop_open'
  | 'laptop_pull'
  | 'open_master_door'
  | 'inspect_jewelry'
  | 'open_children_door'
  | 'wipe_window'
  | 'groaning_vibration'
  | 'pistol_shot_unclean'
  | 'player_killed'
  | 'player_extracted';

export interface GreenActionPayload {
  action: GreenActionType;
  actorId: string;
}

export interface GreenWorldSnapshot {
  hatchOpened: boolean;
  diaryTaken: boolean;
  clippingsTaken: boolean;
  ethernetInspected: boolean;
  tunnelFigureSeen: boolean;
  hatchClosedAfterBunker: boolean;
  uncleanStealthActive: boolean;
  uncleanStealthCompleted: boolean;
  uncleanStealthProgress: number;
  kitchenHatchOpened: boolean;
  laptopState: 'closed' | 'booting' | 'dead' | 'stuck';
  masterDoorOpened: boolean;
  jewelryInspected: boolean;
  kidsDoorOpened: boolean;
  windowWiped: boolean;
  groanTriggered: boolean;
  tapeTimeSec: number;
}

export type VioletActionType =
  | 'wipe_dirty_car'
  | 'inspect_dirty_car'
  | 'inspect_blank_house'
  | 'inspect_blank_shop'
  | 'inspect_civic_notice'
  | 'breach_blank_flat'
  | 'enter_clean_car'
  | 'inspect_dashboard'
  | 'escort_arrived'
  | 'escort_cut_tether'
  | 'exit_clean_car_wireless'
  | 'lobby_pc_lockout'
  | 'elevator_board_114'
  | 'elevator_board_74'
  | 'elevator_board_ground'
  | 'elevator_depart'
  | 'elevator_go_114'
  | 'inspect_f114_tv'
  | 'view_f114_south'
  | 'view_f114_north'
  | 'elevator_go_74'
  | 'inspect_signin'
  | 'inspect_f74_pc'
  | 'inspect_notepad'
  | 'open_borisizki_door'
  | 'inspect_med_cab'
  | 'detonate_c4'
  | 'inspect_chart_mczirka'
  | 'inspect_chart_farafan'
  | 'watchers_panic_start'
  | 'watchers_rescue_start'
  | 'watchers_parted'
  | 'watchers_rescued'
  | 'take_lords_tears_binder'
  | 'elevator_go_ground'
  | 'expressway_bellow'
  | 'finale_heard'
  | 'f114_lure_phone'
  | 'f114_lure_coffee'
  | 'f114_lure_box'
  | 'f74_ticket'
  | 'city_store_open'
  | 'f74_handin'
  | 'pistol_shot'
  | 'player_killed'
  | 'player_extracted';

export interface VioletActionPayload {
  action: VioletActionType;
  actorId: string;
  hitUnclean?: boolean;
  /** Where a noise was made while something was listening for one. */
  pos?: [number, number, number];
  /** Floor the actor stood on when pressing an elevator keypad (for rider-only elevator start). */
  fromFloor?: 1 | 114 | 74;
}

export type VioletWatcherPanicPhase = 'idle' | 'pending' | 'surrounded' | 'rescuing' | 'parted' | 'done';

export interface VioletWorldSnapshot {
  dirtyCarWiped: boolean;
  dirtyCarsChecked: number;
  enteredCleanCar: boolean;
  dashboardInspected: boolean;
  escortDeployed: boolean;
  wirelessActive: boolean;
  lobbyPcLockedOut: boolean;
  currentFloor: 1 | 114 | 74;
  f114TvInspected: boolean;
  f114SouthViewed: boolean;
  f114NorthViewed: boolean;
  f114Btn74Lit: boolean;
  signInInspected: boolean;
  f74PcInspected: boolean;
  notepadInspected: boolean;
  borisizkiDoorOpened: boolean;
  medCabInspected: boolean;
  c4Blown: boolean;
  chartMcZirkaRead: boolean;
  chartFarafanRead: boolean;
  watchersPanicPhase: VioletWatcherPanicPhase;
  watchersPanicTimer: number;
  watchersPanicDone: boolean;
  binderTaken: boolean;
  climaxActive: boolean;
  climaxStage: number;
  climaxElapsed: number;
  uncleanShotsHit: number;
  topFloor?: TopFloorSync;
  ward?: WardSync;
  storeOpen?: boolean;
  tapeTimeSec: number;
}

export type RedEnding = 'unclean' | 'lost' | 'clean';
export type RedStage = 'discs' | 'round' | 'doors' | 'stairs' | 'door';

/** One turn of the locked doors: who has the key, who is behind which door, and which others answer. */
export interface RedRound {
  n: number;
  key: string;
  doors: Array<[string, number]>;
  fakes: number[];
  air: number;
}

/** Shared Red level state, for late joiners. */
export interface RedWorldSnapshot {
  stage: RedStage;
  t: number;
  door38: boolean;
  clocked: boolean;
  keyed: boolean;
  farOpen: boolean;
  keyId: string;
  round: RedRound | null;
  opened: number[];
  roundOver: boolean;
  extras: number;
  front: number;
  tally: number;
  loosed: boolean;
  broken: boolean;
  tapeTimeSec: number;
}

export type NetMessage =
  | { type: 'join_req'; peerId: string }
  | { type: 'host_dialback' }
  | { type: 'join_reject'; reason: string }
  | {
      type: 'welcome';
      yourId: string;
      lobby: LobbySnapshot;
      blueState?: BlueWorldSnapshot;
      greenState?: GreenWorldSnapshot;
      violetState?: VioletWorldSnapshot;
      yellowState?: YellowWorldSnapshot;
      redState?: RedWorldSnapshot;
      /** Everything that has happened in Yellow so far, in order. Red/Yellow also use snapshots. */
      levelActions?: string[];
    }
  | { type: 'lobby_state'; lobby: LobbySnapshot }
  | { type: 'pose'; pose: PlayerPose }
  | { type: 'poses'; poses: PlayerPose[] }
  | { type: 'hub_take_disc'; peerId: string }
  | { type: 'hub_request_mirror'; peerId: string }
  | { type: 'hub_mirror_sequence'; placerId: string; color: DiscColor }
  | { type: 'hub_mirror_rejected'; requiredColor: DiscColor; stageNumber: number }
  | { type: 'enter_blue'; crossingColor: DiscColor }
  | { type: 'enter_green'; crossingColor: DiscColor }
  | { type: 'enter_violet'; crossingColor: DiscColor }
  | { type: 'enter_level'; area: SharedLevelArea; crossingColor: DiscColor }
  | { type: 'level_action'; payload: LevelActionPayload }
  | { type: 'level_stream'; data: unknown }
  | { type: 'enter_hub'; lobby: LobbySnapshot }
  | { type: 'retry_return_sprint'; lobby: LobbySnapshot }
  | { type: 'blue_action'; payload: BlueActionPayload }
  | { type: 'blue_snapshot'; state: BlueWorldSnapshot }
  | { type: 'green_action'; payload: GreenActionPayload }
  | { type: 'green_snapshot'; state: GreenWorldSnapshot }
  | { type: 'violet_action'; payload: VioletActionPayload }
  | { type: 'violet_snapshot'; state: VioletWorldSnapshot }
  | { type: 'yellow_snapshot'; state: YellowWorldSnapshot }
  | { type: 'red_snapshot'; state: RedWorldSnapshot }
  | { type: 'green_monster_sync'; state: GreenUncleanSyncState }
  | { type: 'violet_climax_sync'; state: VioletClimaxSyncState }
  | { type: 'giant_event'; event: GiantSyncEvent }
  | { type: 'giant_pose'; pos: [number, number, number]; yaw: number; headYaw: number; shotsHit: number }
  | { type: 'director_haunt_req'; peerId: string; kind?: DirectorHauntKind }
  | { type: 'director_haunt'; targetId: string; kind?: DirectorHauntKind }
  | { type: 'camera_flash'; peerId: string; pos: [number, number, number] }
  | { type: 'remote_shot'; peerId: string; pos: [number, number, number] }
  | { type: 'coop'; ev: CoopEvent }
  /** Guest to host: players whose voice does not arrive directly. */
  | { type: 'voice_relay_ask'; peerIds: string[] }
  | { type: 'ping' };

/** Everything that only happens because somebody else is on the cable. See game/coop.ts. */
export type CoopEvent =
  | { kind: 'tug'; peerId: string; pos: [number, number, number] }
  | { kind: 'haul'; peerId: string; targetId: string; on: boolean }
  | { kind: 'knock'; peerId: string; targetId: string; trick: 'knock' | 'lamp' }
  | { kind: 'revive_req'; peerId: string; targetId: string; pos: [number, number, number] }
  | { kind: 'revived'; targetId: string; pos: [number, number, number] }
  | { kind: 'rider'; targetId: string; state: 'on' | 'seen' | 'caught' | 'gone' }
  | { kind: 'double'; targetId: string }
  // Things that listen, and things that talk back. See game/voiceHaunts.ts.
  | { kind: 'whisper'; peerId: string; targetId: string }
  | { kind: 'spook'; peerId: string }
  | { kind: 'lull'; state: 'on' | 'offer' | 'off' }
  | { kind: 'lull_knock'; peerId: string; targetId: string }
  | { kind: 'door'; voiceOf: string };

export type DirectorHauntKind = 'behind' | 'order' | 'silence';
