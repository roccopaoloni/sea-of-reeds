import { DiscColor } from '../content/intake';

export type GameArea = 'hub' | 'blue' | 'green';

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

export type NetMessage =
  | { type: 'join_req'; peerId: string }
  | { type: 'join_reject'; reason: string }
  | { type: 'welcome'; yourId: string; lobby: LobbySnapshot; blueState?: BlueWorldSnapshot; greenState?: GreenWorldSnapshot }
  | { type: 'lobby_state'; lobby: LobbySnapshot }
  | { type: 'pose'; pose: PlayerPose }
  | { type: 'poses'; poses: PlayerPose[] }
  | { type: 'hub_take_disc'; peerId: string }
  | { type: 'hub_request_mirror'; peerId: string }
  | { type: 'hub_mirror_sequence'; placerId: string; color: DiscColor }
  | { type: 'hub_mirror_rejected'; requiredColor: DiscColor; stageNumber: number }
  | { type: 'enter_blue'; crossingColor: DiscColor }
  | { type: 'enter_green'; crossingColor: DiscColor }
  | { type: 'enter_hub'; lobby: LobbySnapshot }
  | { type: 'retry_return_sprint'; lobby: LobbySnapshot }
  | { type: 'blue_action'; payload: BlueActionPayload }
  | { type: 'blue_snapshot'; state: BlueWorldSnapshot }
  | { type: 'green_action'; payload: GreenActionPayload }
  | { type: 'green_snapshot'; state: GreenWorldSnapshot }
  | { type: 'giant_event'; event: GiantSyncEvent }
  | { type: 'giant_pose'; pos: [number, number, number]; yaw: number; headYaw: number; shotsHit: number };
