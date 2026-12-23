import * as THREE from 'three';
import { batchStatic } from '../engine/batchStatic';
import { ps1ifyStatic } from '../engine/ps1Materials';
import type { RedEnding, RedRound, RedStage, RedWorldSnapshot } from '../net/protocol';
import { BoxCollider } from './collision';
import { Figure } from './figure';
import { LevelHost, LevelWorld, Rift, boxCollider, loadProps, propClone, propField } from './level';
import {
  BEDS, Copies, GATE, HALL, Hotel, LAND, LOBBY, LOW, MIRROR, Men, RING, ROOMS, STAIR, STREET, STREET_DOOR,
  buildHotel, loadHotelProps, stairDist, stairFloor, stairPoint,
} from './redHotel';
import { HotelVoices } from './redVoices';

const ORDER: RedStage[] = ['discs', 'round', 'doors', 'stairs', 'door'];
const MEN = 37;
const DARK_AT = 23;
const ROUNDS = 2;
const TOP = RING * STAIR.revs;
/** The far side of the gate is this far short of the first stair. */
const LEAD_IN = 5.05;
const TURN_SEC = 1.3;
const BREAK_SEC = 1.5;
const COUNT_SEC = 6;
const SOLO = 'solo';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const facing = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
const shuffled = (n: number): number[] => {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * RED. Thirty-eight beds.
 *
 * discs  - the round room. The light goes out, and where one disc was missing there is a door.
 * round  - the watchman's round. Down the dormitory to the clock, back to the desk for the key, and down again.
 * doors  - the landing. One of you has the key. Everyone else is behind a door, and so is something that can
 *          only repeat what has already been said.
 * stairs - seven floors down in a building that had three, with the thirty-seven counting off behind you.
 * door   - the street door locks behind whoever goes out. That is what happened the first time.
 *
 * Nothing here can be fought. The host decides when each part begins; everything a player does goes through `act`.
 */
export class RedTestWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, 7.4);
  private h: Hotel;
  private voices: HotelVoices;
  private rift = new Rift(0xd23a26);
  private mirror = new Rift(0xd23a26);

  // ------------------------------------------------------------ shared by everyone in the lobby
  private stage: RedStage = 'discs';
  /** Seconds into this stage. */
  private t = 0;
  private clocked = false;
  private keyed = false;
  private farOpen = false;
  private keyId = '';
  private round: RedRound | null = null;
  private opened = new Set<number>();
  private wrongs = 0;
  /** Doors opened to the wrong thing, over the whole level. They start that much closer on the stairs. */
  private extras = 0;
  private roundOver = false;
  private streetFor = 0;
  /** Seconds since the last numbers started, or -1. */
  private tally = -1;
  private loosed = false;
  private broken = false;
  private endings = new Map<string, RedEnding>();
  private over = false;

  // ------------------------------------------------------------ this player only
  private breath = 1;
  private breathMax = 1;
  private hold = 0;
  private holding: 'room' | 'street' | '' = '';
  private holdDoor = -1;
  private knockCool = 0;
  private fakeT = 6;
  private soloTurn = 0;
  private spoken = 0;
  private mutter = 6;
  private noise = 0;
  private creak = 0;
  private coughT = 0;
  private lampCut = 0;
  private out = false;
  private left = false;
  private fired = 0;
  private smokeNow = 0;

  // ------------------------------------------------------------ host only
  private wait = 0;
  private firstThrough = -1;
  /** When this player's copy stopped agreeing with the host's, or 0. */
  private apart = 0;

  private crowd = new Men(MEN);
  private spots: THREE.Vector3[] = Array.from({ length: MEN }, () => new THREE.Vector3());
  private front = -30;
  private side = new Copies(44);
  private back = new Copies(44);
  private sitDown = new Copies(44);
  private sitUp = new Copies(44);
  private thrown = new Copies(38);
  private up = new Set<number>();
  /** Those who have got as far as standing in the opening. */
  private stood = new Set<number>();
  private closer = 0;
  private other = new Figure('./models/player.glb', { hide: ['HeldDisc'], glow: 0.35 });
  private otherT = 0;
  private deskKey = new THREE.Group();
  private phones: THREE.Object3D[] = [];

  private fog = new THREE.FogExp2(0x1b0705, 0.028);
  private hemi = new THREE.HemisphereLight(0x884c3d, 0x1a0806, 0.22);
  private pillarLight = new THREE.PointLight(0xd85832, 9.5, 24, 1.5);
  private sill = new THREE.PointLight(0xffb060, 0, 5.5, 1.6);
  private sliver: THREE.Mesh;
  private glow = new THREE.PointLight(0xff6a1a, 0, 26, 1.25);
  private landLight = new THREE.PointLight(0xff9a50, 0, 9, 1.5);
  private roomLight = new THREE.PointLight(0x8fa6c0, 0, 6, 1.5);
  private wells = [new THREE.PointLight(0xffc27a, 0, 9, 1.4), new THREE.PointLight(0xffc27a, 0, 9, 1.4)];
  private lobbyLight = new THREE.PointLight(0xffb878, 0, 9, 1.5);
  private lamp = new THREE.PointLight(0xffd9a0, 0, 17, 1.3);
  private facade = new THREE.PointLight(0xff5a18, 0, 26, 1.2);
  private ash: THREE.Points;

  private cues = new Set<string>();
  private timers: number[] = [];
  private live: BoxCollider[] = [];
  private gone = false;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private look = new THREE.Vector3();

  constructor(host: LevelHost) {
    super(host);
    this.label = 'SCP-093 // RED TEST · 1974';
    this.space = 'chamber';
    this.grade = [0, 0, 0, 0, 0.88];
    this.hush = true;
    this.voices = new HotelVoices(host.audio);
    this.scene.background = this.fog.color.clone();
    this.scene.fog = this.fog;
    this.h = buildHotel(this.scene);
    this.scene.add(
      this.hemi, this.pillarLight, this.sill, this.glow, this.landLight, this.roomLight, ...this.wells, this.lobbyLight, this.lamp, this.facade
    );
    this.pillarLight.position.set(0, 2.6, 1.4);
    this.sill.position.set(0, 0.22, -8.55);
    this.glow.position.set(0, 1.5, HALL.desk);
    this.landLight.position.set(0, LAND.high - 0.5, -58);
    this.lobbyLight.position.set(-1.6, LOW + 2.4, -67.4);
    this.lamp.position.set(-16, LOW + 4.4, MIRROR.z - 4.6);
    this.facade.position.set(-8.4, LOW + 7, STREET_DOOR.z);
    this.sliver = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.025), new THREE.MeshBasicMaterial({ color: 0xffb060 }));
    this.sliver.position.set(0, 0.015, this.h.door38.pivot.position.z + 0.04);
    this.sliver.visible = false;
    this.rift.group.position.set(0, 0, 8.65);
    this.mirror.group.position.copy(MIRROR);
    this.mirror.group.rotation.y = Math.PI / 2;
    this.mirror.group.visible = false;
    this.h.discs.add(this.rift.group, this.sliver);
    this.h.street.add(this.mirror.group);
    this.other.group.visible = false;
    this.scene.add(this.other.group, this.crowd.group, this.side.group, this.back.group, this.sitDown.group, this.sitUp.group, this.thrown.group, this.deskKey);
    this.deskKey.visible = false;

    this.crowd.group.visible = false;

    const n = 420;
    const ash = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) ash.set([Math.random() * 22, Math.random() * 9, Math.random() * 26], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(ash, 3));
    this.ash = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xa79a90, size: 0.028, transparent: true, opacity: 0.8 }));
    this.ash.frustumCulled = false;
    this.h.street.add(this.ash);

    this.placeInteractables();
    batchStatic(this.scene, this);
    ps1ifyStatic(this.scene);
    this.showStage();
    void this.furnish();
  }

  private later(sec: number, fn: () => void): void {
    this.timers.push(window.setTimeout(() => !this.gone && fn(), sec * 1000));
  }

  private say(id: string | string[], interrupt = false): void {
    const key = String(id);
    if (this.cues.has(key)) return;
    this.cues.add(key);
    this.host.voice.line(id, interrupt);
  }

  private get me(): string {
    return this.host.online ? this.host.myId ?? '' : SOLO;
  }

  private ids(): string[] {
    return this.host.online ? this.host.roster?.() ?? [] : [SOLO];
  }

  /** The door this player is locked behind, or -1. */
  private get myDoor(): number {
    const d = this.round?.doors.find(([id]) => id === this.me)?.[1] ?? -1;
    return d >= 0 && !this.opened.has(d) && !this.solo ? d : -1;
  }

  private get solo(): boolean {
    return this.round?.doors[0]?.[0] === SOLO;
  }

  private get hasKey(): boolean {
    return this.keyId === this.me;
  }

  // ------------------------------------------------------------------------------------------------ furniture

  private async furnish(): Promise<void> {
    const [src, props] = await Promise.all([loadHotelProps(), loadProps()]);
    if (this.gone) return;
    const lay = (s: number): number => (s > 0 ? 0 : Math.PI);
    const cots = BEDS.map((b) => ({ x: b.cot.x, y: 0, z: b.cot.z, yaw: lay(b.s) }));
    const spare = ROOMS.map((r) => ({ x: (r.box.x0 + r.box.x1) / 2, y: 0, z: r.box.z0 + 0.46, yaw: 0 }));
    this.h.hall.add(
      propField(src, 'Cot', cots),
      propField(src, 'Pillow', cots),
      propField(src, 'Shoes', BEDS.slice(0, MEN).map((b) => ({ x: b.s * (1.85 + (b.n % 3) * 0.12), y: 0, z: b.cot.z + b.s * 0.52, yaw: b.n * 1.3 }))),
      propField(src, 'Locker', BEDS.map((b) => ({ x: b.s * 3.55, y: 0, z: b.cot.z + b.s * 0.66, yaw: b.s > 0 ? Math.PI / 2 : -Math.PI / 2 }))),
      propField(src, 'HallLamp', [HALL.desk, -20.5, -29, -37.5, -46, -52].map((z) => ({ x: 0, y: HALL.high, z })))
    );
    this.h.landing.add(propField(src, 'Cot', spare), propField(src, 'Pillow', spare));
    const put = (name: string, x: number, y: number, z: number, yaw: number): THREE.Object3D => {
      const o = propClone(src, name);
      o.position.set(x, y, z);
      o.rotation.y = yaw;
      this.h.hall.add(o);
      return o;
    };
    put('NightDesk', 2.45, 0, HALL.desk, Math.PI / 2);
    put('KeyRack', 3.76, 1.12, HALL.desk, Math.PI / 2);
    put('KeyStation', -0.95, 1.38, HALL.end + 0.05, Math.PI);
    const clock = put('WatchClock', -0.62, 1.42, HALL.end + 0.06, 0);
    clock.scale.setScalar(1.1);
    const key = propClone(src, 'DeskKey');
    key.rotation.set(Math.PI / 2, 0, 0.5);
    key.scale.setScalar(1.35);
    this.deskKey.add(key);
    this.deskKey.position.set(2.12, 1.125, HALL.desk - 0.5);

    this.side.attach(src, ['SleepSide', 'SleepSide_Head']);
    this.back.attach(src, ['SleepBack', 'SleepBack_Head', 'SleepBack_Arm']);
    this.sitDown.attach(src, ['SitDown', 'SitDown_Head']);
    this.sitUp.attach(src, ['SitUp', 'SitUp_Head']);
    this.thrown.attach(src, ['Thrown']);
    this.crowd.attach(src);
    BEDS.forEach((b, i) => {
      const at = cots[i];
      this.side.place(i, at);
      this.back.place(i, at);
      this.thrown.place(i, at);
      this.sitDown.place(i, { x: b.s * 2.5, y: 0, z: b.cot.z + b.s * 0.18, yaw: b.s > 0 ? Math.PI : 0 });
    });
    spare.forEach((at, i) => {
      this.side.place(38 + i, at);
      this.sitUp.place(38 + i, { x: at.x, y: 0, z: at.z + 0.18, yaw: Math.PI });
    });
    // What is lying on the bed when the right door opens and you are alone: the other end of the line
    for (const at of spare) {
      const phone = propClone(props, 'P_Phone');
      phone.position.set(at.x - 0.2, 0.5, at.z);
      phone.visible = false;
      this.phones.push(phone);
      this.h.landing.add(phone);
    }
    this.showBeds();
  }

  private showBeds(): void {
    const asleep = !this.clocked && !this.keyed;
    BEDS.forEach((b, i) => {
      const mine = b.n === 38;
      const onBack = b.n % 3 === 0;
      this.side.show(i, asleep && !mine && !onBack);
      this.back.show(i, (asleep && !mine && onBack) || (mine && this.keyed));
      this.sitDown.show(i, this.clocked && !this.keyed && !mine && !this.up.has(i));
      this.sitUp.show(i, this.clocked && !this.keyed && !mine && this.up.has(i) && !this.stood.has(i));
      this.thrown.show(i, this.keyed && !mine);
    });
  }

  private placeInteractables(): void {
    const act = (id: string): (() => void) => () => this.host.act(id);
    const D = this.h.door38.pivot.position.z;
    this.interactables.push(
      { id: 'd38', label: 'E · OPEN', position: new THREE.Vector3(0, 1.1, D), radius: 2.1, size: [1.0, 2.1, 0.3], enabled: () => this.stage === 'round' && this.h.door38.target === 0, onInteract: act('d38') },
      { id: 'clock', label: 'E · TURN THE KEY IN THE CLOCK', position: new THREE.Vector3(-0.8, 1.35, HALL.end + 0.1), radius: 2.0, size: [0.7, 0.8, 0.3], enabled: () => this.stage === 'round' && !this.clocked, onInteract: act('clock') },
      { id: 'key', label: 'E · TAKE THE KEY', position: this.deskKey.position, radius: 2.2, size: [0.5, 0.3, 0.5], enabled: () => this.stage === 'round' && this.clocked && !this.keyed, onInteract: () => this.host.act(`key:${this.me}`) },
      { id: 'far', label: 'E · UNLOCK', position: new THREE.Vector3(0, 1.2, HALL.end), radius: 2.1, size: [1.1, 2.1, 0.3], enabled: () => this.stage === 'round' && this.keyed && !this.farOpen, onInteract: act('far') },
      {
        id: 'street',
        get label(): string {
          return world.streetLabel;
        },
        position: STREET_DOOR.clone().add(new THREE.Vector3(-0.1, 1.15, 0)), radius: 2.2, size: [0.4, 2.2, 1.24],
        enabled: () => this.stage === 'door' && !this.over && !this.broken && this.h.streetDoor.shut && this.holding !== 'street',
        onInteract: () => this.useStreetDoor(),
      }
    );
    ROOMS.forEach((r, i) => {
      this.interactables.push({
        id: `room${i}`,
        get label(): string {
          return world.myDoor === i ? 'E · KNOCK' : 'HOLD E · TURN THE KEY';
        },
        position: new THREE.Vector3(r.door.x, 1.2, r.door.z),
        radius: 2.1,
        size: r.out.x !== 0 ? [0.4, 2.1, 1.0] : [1.0, 2.1, 0.4],
        enabled: () => this.stage === 'doors' && !!this.round && !this.roundOver && !this.opened.has(i) && (this.myDoor === i || (this.myDoor < 0 && this.hasKey)) && this.holding !== 'room',
        onInteract: () => {
          if (this.myDoor === i) {
            if (this.knockCool > 0) return;
            this.knockCool = 0.5;
            this.host.act(`knock:${i}`);
          } else {
            this.holding = 'room';
            this.holdDoor = i;
            this.hold = 0;
          }
        },
      });
    });
    const world = this;
  }

  private get streetLabel(): string {
    if (!this.hasKey) return 'E · KNOCK';
    return this.out ? 'E · OPEN IT AGAIN' : 'E · GO OUT  /  HOLD · BREAK THE KEY OFF IN THE LOCK';
  }

  private useStreetDoor(): void {
    if (!this.hasKey) {
      if (this.knockCool > 0) return;
      this.knockCool = 0.6;
      this.host.act('bang');
    } else if (this.out) {
      this.host.act(`street:${this.me}:out`);
    } else {
      this.holding = 'street';
      this.hold = 0;
    }
  }

  // ------------------------------------------------------------------------------------------------ the place

  public override colliders(): BoxCollider[] {
    const h = this.h;
    this.live.length = 0;
    for (const b of h.boxes) this.live.push(b);
    for (const l of [h.door38, h.stairDoor, h.gate, h.streetDoor, ...h.rooms]) if (l.shut) this.live.push(l.collider);
    if (h.fill.visible) this.live.push(FILL);
    for (const c of COTS) this.live.push(c);
    return this.live;
  }

  public override floorAt(x: number, z: number, y: number): number {
    const s = z < LAND.z1 - 0.2 && x > STAIR.x - STAIR.half ? stairFloor(x, z, y) : null;
    return s ?? (y < LOW / 2 ? LOW : 0);
  }

  public override constrain(_prev: THREE.Vector3, pos: THREE.Vector3): void {
    if (pos.z > -8.4 && pos.y > -2) {
      const r = Math.hypot(pos.x, pos.z);
      const door = Math.abs(pos.x) < 0.5 && pos.z < 0;
      if (r > 8.45 && !door) {
        pos.x *= 8.45 / r;
        pos.z *= 8.45 / r;
      }
    }
  }

  public override stand(): number | null {
    return null;
  }

  public override photo(cam: THREE.PerspectiveCamera): string | null {
    cam.getWorldDirection(this.look);
    if (this.stage === 'discs') return this.look.z < 0.2 ? 'photo_pillar' : null;
    if (this.stage === 'round') return this.keyed || this.clocked ? 'photo_crowd' : null;
    if (this.stage === 'stairs') return 'photo_crowd';
    if (this.stage === 'door') return this.out ? 'photo_mirror' : 'photo_crowd';
    return null;
  }

  /** It makes a noise. That is all it does here. */
  public override fire(): boolean {
    this.noise = 9;
    if (this.fired++ === 0) this.host.glitch(0.4);
    this.lampCut = Math.max(this.lampCut, 0.7);
    return false;
  }

  /** 0 at the first stair, negative before it, and on into the lobby after the last. */
  private dist(p: THREE.Vector3): number {
    if (p.y < LOW + 0.6 && p.x < STAIR.x - STAIR.half) return TOP + 1 + (STAIR.x - STAIR.half - p.x);
    if (p.z > LAND.z1 - 0.2) return -LEAD_IN - Math.hypot(p.x - GATE.x, p.z - GATE.z);
    if (p.z > STAIR.z + STAIR.half) return p.z < LAND.z1 ? -(p.z - (STAIR.z + 1.95)) : -LEAD_IN;
    return stairDist(p.x, p.y, p.z);
  }

  private pathAt(d: number, lane: number, out: THREE.Vector3): THREE.Vector3 {
    if (d >= 0) return stairPoint(Math.min(d, TOP), lane, out);
    if (d > -LEAD_IN) return out.set(GATE.x + lane, 0, STAIR.z + 1.95 - d);
    const run = Math.hypot(GATE.x, GATE.z - HALL.end);
    const k = (-LEAD_IN - d) / run;
    if (k < 1) return out.set(GATE.x * (1 - k) + lane, 0, THREE.MathUtils.lerp(GATE.z, HALL.end, k));
    return out.set(lane, 0, HALL.end + (k - 1) * run);
  }

  // ------------------------------------------------------------------------------------------------ stages

  public override enter(): void {
    this.voices.preload([...Array.from({ length: 6 }, (_, i) => `sleep${i + 1}`), ...Array.from({ length: 38 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`)]);
    this.voices.preload([...Array.from({ length: 8 }, (_, i) => `door${i + 1}`), ...Array.from({ length: 4 }, (_, i) => `here${i + 1}`)]);
    if (this.stage === 'discs') this.say('red_intro', true);
  }

  private setStage(stage: RedStage): void {
    this.stage = stage;
    this.t = 0;
    this.wait = 0;
    this.holding = '';
    this.showStage();
  }

  private showStage(): void {
    const i = ORDER.indexOf(this.stage);
    const h = this.h;
    h.discs.visible = i <= 1;
    h.hall.visible = i >= 1 && i <= 3;
    h.landing.visible = i >= 1 && i <= 3;
    h.stairs.visible = i >= 2;
    h.street.visible = i >= 3;
    for (const c of [this.side, this.back, this.sitDown, this.sitUp, this.thrown]) c.group.visible = i >= 1 && i <= 2;
    this.space = i === 0 ? 'chamber' : i === 1 ? 'house' : 'concrete';
    this.grade = [0, 0, 0, 0, i === 0 ? 0.88 : i === 4 ? 0.42 : 0.2];
    this.objective = ['', '', '', 'GO DOWN', ''][i];
    this.noCable = this.stage === 'doors';
    h.fill.visible = i === 0;
    h.frame.visible = i > 0;
    this.sliver.visible = i === 1;
    this.rift.group.visible = i === 0;
    h.smokes.hall.visible = i === 1 && this.keyed;
    h.smokes.landing.visible = i === 2 || i === 3;
    h.smokes.lobby.visible = i === 4;
    this.outdoors = false;
  }

  /** Put this player where the current part begins. */
  private toStart(): void {
    const p = this.host.player;
    const n = this.ids().indexOf(this.me);
    const x = n > 0 ? (n % 2 ? 0.7 : -0.7) * Math.ceil(n / 2) * 0.7 : 0;
    p.pitch = 0;
    p.yaw = 0;
    if (this.stage === 'discs') p.pos.copy(this.spawnPos);
    else if (this.stage === 'round') p.pos.set(x, 0, HALL.door - 1);
    else if (this.stage === 'doors') p.pos.set(x, 0, -57.4);
    else if (this.stage === 'stairs') p.pos.set(GATE.x + x * 0.4, 0, -59.5);
    else {
      p.pos.set(-1.5, LOW, -67.4 + x);
      p.yaw = Math.PI / 2;
    }
  }

  /** Everybody was lost. The tape goes back to the start of this part. */
  public override retry(): void {
    for (const id of this.timers.splice(0)) window.clearTimeout(id);
    this.voices.hush();
    this.round = null;
    this.opened.clear();
    this.wrongs = 0;
    this.roundOver = false;
    this.extras = Math.max(0, this.extras - 1);
    this.front = -40;
    this.spoken = 0;
    this.otherT = 0;
    this.other.group.visible = false;
    this.h.gate.target = 0;
    for (const l of this.h.rooms) l.target = 0;
    for (const o of this.phones) o.visible = false;
    if (this.stage === 'stairs' || this.stage === 'doors') {
      this.crowd.group.visible = false;
      this.h.stairDoor.target = 0;
      const again = this.stage === 'stairs';
      this.setStage('doors');
      this.roundOver = again;
    }
    this.toStart();
  }

  // ------------------------------------------------------------------------------------------------ what happens

  public override apply(action: string): void {
    const [verb, ...rest] = action.split(':');
    const arg = rest[0] ?? '';
    const h = this.h;
    const { horror, audio, voice } = this.host;
    switch (verb) {
      case 'dark': {
        if (this.stage !== 'discs') return;
        this.setStage('round');
        this.host.blackout(1.6);
        this.host.glitch(0.7);
        horror.vacuumDrop(1.2);
        horror.holdBreath(5);
        audio.setLoopVolume('lv_hum', 0.02, 0.2);
        audio.playOneShot('sfx_slam', { volume: 0.7, rate: 0.6, lowpassHz: 700, position: new THREE.Vector3(0, 1, -9) });
        this.later(4.5, () => this.say('red_door', true));
        this.objective = '';
        return;
      }
      case 'd38':
        if (h.door38.target) return;
        h.door38.target = 1;
        audio.playOneShot('sfx_creak', { volume: 0.55, rate: 0.72, position: new THREE.Vector3(0, 1, -9) });
        this.voices.breathe(BEDS.filter((b) => b.n % 3 === 1 && b.n < 38).map((b) => new THREE.Vector3(b.cot.x, 0.7, b.cot.z)));
        this.objective = 'TURN THE CLOCK AT THE FAR END';
        return;
      case 'clock': {
        if (this.stage !== 'round' || this.clocked) return;
        this.clocked = true;
        h.door38.target = 0;
        audio.playOneShot('sfx_dipswitch', { volume: 0.7, rate: 0.6, position: new THREE.Vector3(-0.8, 1.4, HALL.end) });
        // One turn, one tick, and every breath in the building stops
        this.later(0.9, () => {
          this.voices.hold();
          horror.holdBreath(9);
          voice.clear();
        });
        this.later(2.7, () => {
          this.lampCut = 1.5;
          this.host.blackout(0.9);
          audio.playOneShot('sfx_creak', { volume: 0.5, rate: 0.5, position: new THREE.Vector3(1.8, 0.6, -44) });
          this.later(0.45, () => this.showBeds());
        });
        this.later(6.2, () => this.say(['red_clock', 'red_clock_2'], true));
        this.later(5, () => {
          this.deskKey.visible = true;
          this.objective = 'THE KEY IS AT THE DESK';
        });
        return;
      }
      case 'key': {
        if (!this.clocked || this.keyed) return;
        this.keyed = true;
        this.keyId = arg;
        this.deskKey.visible = false;
        audio.playOneShot('sfx_clasp', { volume: 0.5, rate: 1.4, position: this.deskKey.position });
        voice.clear();
        this.host.blackout(1.3);
        this.lampCut = 9999;
        horror.vacuumDrop(1);
        this.later(0.5, () => {
          this.showBeds();
          this.crowd.group.visible = true;
          this.crowd.headLead = 0;
          for (const m of this.crowd.members) m.z = -51;
          h.smokes.hall.visible = true;
        });
        // The night desk. There's smoke on three.
        this.later(1.7, () => audio.playOneShot('sfx_phone', { volume: 0.7, maxDuration: 3.4, position: new THREE.Vector3(2.4, 1.1, HALL.desk + 0.7), refDistance: 4 }));
        this.later(5.4, () => this.say(['red_key', 'red_smoke'], true));
        this.objective = 'THE STAIRS ARE AT THE FAR END';
        audio.startLoop('red_fire', 'amb_static', { volume: 0.1, category: 'ambience', lowpassHz: 420, rate: 0.55, fadeInSec: 6 });
        return;
      }
      case 'far':
        if (!this.keyed || this.farOpen) return;
        this.farOpen = true;
        audio.playOneShot('sfx_clasp', { volume: 0.6, rate: 0.6, position: new THREE.Vector3(0, 1.1, HALL.end) });
        // Every head at once
        this.crowd.headLead = 1.3;
        horror.vacuumDrop(0.7);
        horror.holdBreath(3);
        this.later(1.1, () => {
          h.stairDoor.target = 1;
          audio.playOneShot('sfx_creak', { volume: 0.7, rate: 0.62, position: new THREE.Vector3(0, 1.1, HALL.end) });
        });
        return;
      case 'landing':
        if (this.stage !== 'round') return;
        this.setStage('doors');
        h.stairDoor.target = 0;
        this.crowd.group.visible = false;
        this.host.blackout(1.2);
        this.host.shake(0.05);
        audio.playOneShot('sfx_slam', { volume: 0.95, rate: 0.7, position: new THREE.Vector3(0, 1, HALL.end) });
        if (this.host.alive !== false && this.host.player.pos.z > LAND.z0 - 0.4) this.toStart();
        return;
      case 'round':
        this.startRound(JSON.parse(action.slice(6)) as RedRound);
        return;
      case 'knock': {
        const i = Number(arg);
        if (this.stage !== 'doors' || !ROOMS[i]) return;
        this.knockAt(i, this.myDoor === i);
        // Whatever else is up here heard that too
        if (this.myDoor < 0) this.later(0.95 + Math.random() * 0.5, () => this.pickFake((d) => this.knockAt(d, false)));
        return;
      }
      case 'cough': {
        const r = ROOMS[Number(arg)];
        if (r && this.myDoor !== Number(arg)) audio.playOneShot('sfx_cough', { volume: 0.7, lowpassHz: 900, position: this.behind(Number(arg)) });
        return;
      }
      case 'open':
        this.openRoom(Number(arg));
        return;
      case 'freed':
        // Nobody left to turn the key
        for (const [, d] of this.round?.doors ?? []) {
          this.opened.add(d);
          h.rooms[d].target = 1;
        }
        return;
      case 'solved':
        this.roundOver = true;
        this.wait = 0;
        this.objective = '';
        return;
      case 'gate':
        if (this.stage !== 'doors') return;
        this.startStairs();
        return;
      case 'arrive':
        if (this.stage !== 'stairs') return;
        this.setStage('door');
        this.later(1.2, () => this.say('red_street', true));
        audio.startLoop('red_fire', 'amb_static', { volume: 0.16, category: 'ambience', lowpassHz: 520, rate: 0.55, fadeInSec: 2 });
        return;
      case 'keyto':
        this.keyId = arg;
        return;
      case 'bang':
        audio.playOneShot('sfx_slam', { volume: 0.5, rate: 0.9, lowpassHz: 900, maxDuration: 0.4, position: STREET_DOOR.clone().setY(LOW + 1.2) });
        return;
      case 'street': {
        if (this.stage !== 'door' || this.broken) return;
        const fromOut = rest[1] === 'out';
        this.streetFor = 3.8;
        h.streetDoor.target = 1;
        audio.playOneShot('sfx_creak', { volume: 0.8, rate: 0.6, position: STREET_DOOR.clone().setY(LOW + 1) });
        if (this.tally < 0) this.tally = 0;
        this.mirror.group.visible = true;
        if (fromOut && !this.friendInside()) {
          this.loosed = true;
          horror.vacuumDrop(1);
          audio.setLoopVolume('red_fire', 0.02, 0.3);
        }
        return;
      }
      case 'break':
        if (this.stage !== 'door' || this.broken) return;
        this.broken = true;
        if (this.tally < 0) this.tally = 0;
        audio.playOneShot('sfx_clasp', { volume: 0.9, rate: 0.5, position: STREET_DOOR.clone().setY(LOW + 1.1) });
        horror.holdBreath(8);
        if (!this.out) this.say('red_break', true);
        return;
      case 'end':
        this.endings.set(arg, rest[1] as RedEnding);
        return;
    }
  }

  private behind(i: number): THREE.Vector3 {
    const r = ROOMS[i];
    return new THREE.Vector3(r.door.x - r.out.x * 0.5, 1.45, r.door.z - r.out.z * 0.5);
  }

  private knockAt(i: number, inside: boolean): void {
    const at = this.behind(i);
    if (inside) this.host.horror.knock(at, 2, 0.24);
    else this.host.horror.occludedKnock(at, 2, true);
  }

  /** One of the rooms with nobody in it. */
  private pickFake(fn: (d: number) => void): void {
    const r = this.round;
    if (!r || this.roundOver) return;
    const pool = r.fakes.filter((d) => !this.opened.has(d));
    if (pool.length) fn(pool[(Math.random() * pool.length) | 0]);
  }

  private startRound(r: RedRound): void {
    if (this.stage !== 'doors') this.setStage('doors');
    this.round = r;
    this.keyId = r.key;
    this.opened.clear();
    this.wrongs = 0;
    this.roundOver = false;
    this.holding = '';
    this.breath = this.breathMax = r.air;
    this.fakeT = 7;
    this.soloTurn = 0;
    this.coughT = 8;
    const { audio, horror, player } = this.host;
    for (const l of this.h.rooms) {
      l.target = 0;
      l.open = 0;
    }
    for (const o of this.phones) o.visible = false;
    for (let i = 38; i < 43; i++) {
      this.side.show(i, true);
      this.sitUp.show(i, false);
    }
    this.host.blackout(1.7);
    this.host.glitch(0.6);
    horror.vacuumDrop(1);
    audio.playOneShot('sfx_slam', { volume: 0.9, rate: 0.82, lowpassHz: 1600 });
    if (this.host.alive === false) return;
    const d = this.myDoor;
    if (d >= 0) {
      const room = ROOMS[d];
      player.pos.copy(room.spawn);
      player.yaw = facing(room.out.x, room.out.z);
      player.pitch = 0;
      this.objective = 'KNOCK. TALK. STAY LOW.';
      if (r.n === 0) this.later(2.4, () => this.say('red_trapped', true));
      else this.later(2.4, () => this.say('red_again', true));
    } else {
      this.toStart();
      this.objective = this.hasKey ? (this.solo ? 'WAIT FOR THE TONE' : 'FIND THEM') : '';
      if (r.n > 0) this.later(2.4, () => this.say('red_again', true));
      else if (this.solo) this.later(2.4, () => this.say('red_solo', true));
      else this.later(2.4, () => this.say(['red_keyholder', 'red_rule'], true));
    }
  }

  private openRoom(i: number): void {
    const r = this.round;
    if (this.stage !== 'doors' || !r || this.opened.has(i) || this.roundOver) return;
    this.opened.add(i);
    const { audio, horror } = this.host;
    const at = this.behind(i);
    const room = ROOMS[i];
    this.h.rooms[i].target = 1;
    if (this.myDoor < 0) this.roomLight.position.set((room.box.x0 + room.box.x1) / 2, 1.9, (room.box.z0 + room.box.z1) / 2);
    audio.playOneShot('sfx_clasp', { volume: 0.6, rate: 0.7, position: at });
    audio.playOneShot('sfx_creak', { volume: 0.75, rate: 0.85, position: at });
    if (r.doors.some(([, d]) => d === i)) {
      if (this.solo) {
        this.phones[i] && (this.phones[i].visible = true);
        this.side.show(38 + i, false);
      }
      return;
    }
    // It has your suit on
    this.wrongs++;
    this.extras++;
    this.breath = Math.max(6, this.breath - 9);
    this.otherT = 1.15;
    this.other.frozen = true;
    this.other.group.visible = true;
    this.other.group.position.set(room.door.x - room.out.x * 0.55, 0, room.door.z - room.out.z * 0.55);
    this.other.group.rotation.y = Math.atan2(room.out.x, room.out.z);
    this.other.headTurn.set(0, 0, 0.5);
    horror.vacuumDrop(0.6);
    this.host.shake(0.05);
    this.later(1.1, () => {
      this.host.blackout(1);
      this.host.glitch(0.9);
      horror.stinger(0.9, 1.4);
      this.h.rooms[i].target = 0;
      if (this.wrongs >= 2) {
        if (this.hasKey) this.host.taken();
      } else if (this.myDoor < 0) this.later(1.6, () => this.say('red_wrong', true));
    });
  }

  private startStairs(): void {
    this.setStage('stairs');
    this.round = null;
    this.front = -27 + Math.min(3, this.extras) * 2.6;
    this.spoken = 0;
    this.crowd.group.visible = true;
    this.crowd.turnRate = 0;
    this.crowd.headLead = 0.9;
    this.h.gate.target = 1;
    this.h.stairDoor.target = 1;
    const { audio } = this.host;
    audio.playOneShot('sfx_slam', { volume: 1, rate: 0.6, position: new THREE.Vector3(0, 1, HALL.end) });
    audio.playOneShot('sfx_creak', { volume: 0.8, rate: 0.7, position: GATE });
    this.host.shake(0.04);
    this.later(1.6, () => this.say('red_stairs', true));
    this.later(24, () => this.stage === 'stairs' && this.say('red_stairs_2'));
  }

  private friendInside(): boolean {
    for (const p of this.host.extraPlayers?.() ?? []) if (p.pos.x > STREET_DOOR.x - 0.2) return true;
    return this.host.alive !== false && !this.out;
  }

  // ------------------------------------------------------------------------------------------------ host

  private direct(dt: number): void {
    const act = (a: string): void => this.host.act(a);
    const ids = this.ids();
    const others = this.host.extraPlayers?.() ?? [];
    const spots = others.map((o) => o.pos);
    if (this.host.alive !== false) spots.push(this.host.player.pos);
    if (this.stage === 'discs') {
      if (this.t > DARK_AT) act('dark');
      return;
    }
    if (this.stage === 'round') {
      if (!this.farOpen) return;
      const through = spots.filter((p) => p.z < LAND.z0 - 0.9).length;
      if (through && this.firstThrough < 0) this.firstThrough = this.t;
      if (through && (through === spots.length || this.t - this.firstThrough > 9)) act('landing');
      return;
    }
    if (this.stage === 'doors') {
      this.wait += dt;
      const r = this.round;
      if (!r) {
        if (this.roundOver ? this.wait > 3 : this.wait > 3.2) act(this.roundOver ? 'gate' : this.deal(0, ids));
        return;
      }
      if (!this.roundOver) {
        if (this.solo) {
          if (this.opened.has(r.doors[0][1])) act('solved');
          return;
        }
        if (!ids.includes(r.key) && r.doors.some(([, d]) => !this.opened.has(d))) {
          act('freed');
          return;
        }
        if (!r.doors.some(([id, d]) => ids.includes(id) && !this.opened.has(d))) act('solved');
        return;
      }
      // Time to pull somebody out, if there is somebody to pull
      const fallen = this.host.online && r.doors.length + 1 > ids.length;
      if (this.wait < (fallen ? 13 : 4.5)) return;
      this.wait = -999;
      if (r.n + 1 < ROUNDS) act(this.deal(r.n + 1, ids));
      else act('gate');
      return;
    }
    if (this.stage === 'stairs') {
      if (spots.some((p) => p.y < LOW + 0.5 && p.x < LOBBY.x1 - 0.2)) act('arrive');
      return;
    }
    if (this.over) return;
    // If the line drops, the key is still in the building. If they walked through the mirror with it, it is not.
    if (ids.length && !ids.includes(this.keyId) && !this.endings.has(this.keyId)) {
      const inside = others.find((o) => o.pos.x > STREET_DOOR.x)?.id;
      const next = this.host.alive !== false && !this.out ? this.me : inside ?? ids[0];
      if (next !== this.keyId) act(`keyto:${next}`);
    }
    // Nobody has gone out yet, and they are still coming down
    if (this.tally < 0 && this.t > 15) this.tally = 0;
    const done = this.tally > COUNT_SEC * 7 + (this.broken ? 11 : 3.4) || (this.loosed && this.streetFor <= 0) || ids.length === 0;
    if (done) this.finish(ids, others);
  }

  private anyOutside(): boolean {
    if (this.host.alive !== false && this.out && !this.left) return true;
    return (this.host.extraPlayers?.() ?? []).some((o) => o.pos.x < STREET_DOOR.x - 0.2 && !this.endings.has(o.id));
  }

  private finish(ids: string[], others: Array<{ id: string; pos: THREE.Vector3 }>): void {
    this.over = true;
    const map: Record<string, RedEnding> = Object.fromEntries(this.endings);
    for (const id of ids) {
      if (map[id]) continue;
      const inside = id === this.me ? !this.out : (others.find((o) => o.id === id)?.pos.x ?? -99) > STREET_DOOR.x - 0.2;
      map[id] = this.broken && inside ? 'clean' : 'lost';
    }
    if (this.host.online) this.host.act(`ending:${JSON.stringify(map)}`);
    else this.host.leave(map[SOLO] ?? 'lost');
  }

  private deal(n: number, ids: string[]): string {
    const doors = shuffled(ROOMS.length);
    let r: RedRound;
    if (ids.length < 2) {
      const live = n === 0 ? 3 : 5;
      r = { n, key: ids[0] ?? this.me, doors: [[SOLO, doors[0]]], fakes: doors.slice(1, live), air: n === 0 ? 56 : 64 };
    } else {
      const start = Math.max(0, ids.indexOf(this.keyId));
      const key = ids[(start + n) % ids.length];
      const locked = ids.filter((id) => id !== key);
      r = {
        n, key,
        doors: locked.map((id, i) => [id, doors[i]]),
        fakes: doors.slice(locked.length, locked.length + 2),
        air: 44 + locked.length * 9 - n * 5,
      };
    }
    return `round:${JSON.stringify(r)}`;
  }

  // ------------------------------------------------------------------------------------------------ every frame

  public update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    this.t += dt;
    const h = this.h;
    const p = this.host.player.pos;
    this.host.camera.getWorldDirection(this.look);
    this.knockCool = Math.max(0, this.knockCool - dt);
    this.lampCut = Math.max(0, this.lampCut - dt);
    this.noise = Math.max(0, this.noise - dt);
    this.streetFor = Math.max(0, this.streetFor - dt);
    // With the key broken and nobody left outside, there is nothing for them to wait for
    if (this.tally >= 0) this.tally += dt * (this.broken && !this.anyOutside() ? 3.1 : 1);
    this.proximity = 0;
    this.readout = '';
    this.readoutWarn = false;
    this.speedScale = 1;

    for (const l of [h.door38, h.stairDoor, h.gate, h.streetDoor, ...h.rooms]) l.update(dt);
    h.smokeMat.uniforms.uTime.value = elapsed;
    if (this.host.leads) this.direct(dt);
    if (this.stage === 'discs') this.runDiscs(elapsed);
    else if (this.stage === 'round') this.runRound(dt, elapsed, p);
    else if (this.stage === 'doors') this.runDoors(dt, elapsed, p);
    else if (this.stage === 'stairs') this.runStairs(dt, elapsed, p);
    else this.runDoor(dt, elapsed, p);
    if (this.otherT > 0) {
      this.otherT -= dt;
      this.other.update(dt);
      this.other.group.position.addScaledVector(this.a.subVectors(p, this.other.group.position).setY(0).normalize(), dt * 0.7);
      if (this.otherT <= 0) this.other.group.visible = false;
    }
    this.lights(dt, elapsed, p);
  }

  private mood(color: number, density: number, hemi: number, dt: number): void {
    const k = 1 - Math.exp(-2.2 * dt);
    this.fog.color.lerp(C.setHex(color), k);
    (this.scene.background as THREE.Color).copy(this.fog.color);
    this.fog.density += (density - this.fog.density) * k;
    this.hemi.intensity += (hemi - this.hemi.intensity) * k;
  }

  private lights(dt: number, elapsed: number, p: THREE.Vector3): void {
    const h = this.h;
    const flick = 0.86 + 0.14 * Math.sin(elapsed * 13) * Math.sin(elapsed * 5.3);
    const blaze = 0.72 + 0.28 * Math.sin(elapsed * 9.1) * Math.sin(elapsed * 3.7) + 0.1 * Math.sin(elapsed * 23);
    const s = this.stage;
    const lit = s === 'discs' ? 1 : 0;
    const pulse = s === 'discs' && this.t > DARK_AT - 5 ? Math.max(0, 0.55 + 0.45 * Math.sin(elapsed * (6 + this.t))) : 1;
    this.pillarLight.intensity = 9.5 * lit * pulse;
    h.pillar.emissiveIntensity = lit ? 0.72 * pulse : 0.015;
    if (this.rift.group.visible) this.rift.update(elapsed);
    if (this.mirror.group.visible) this.mirror.update(elapsed);
    this.sill.intensity = s === 'round' && !h.door38.target ? 5.5 * flick : 0;
    const cut = this.lampCut > 0 ? 0 : 1;
    h.hallLamps.forEach((l, i) => {
      let on = s === 'round' ? cut : 0;
      // The one over the stairs is on another circuit
      if (this.keyed && s === 'round') {
        l.color.setHex(0xff3a1c);
        l.intensity = i === 5 ? 9 * flick : 0;
        return;
      }
      // After the clock, the lamps go out behind you, a long way back
      if (this.clocked && l.position.z < p.z - 22) on = 0;
      const want = on * 17 * flick;
      l.intensity += (want - l.intensity) * Math.min(1, dt * (want < l.intensity ? 16 : 5));
    });
    h.lampGlow.color.setHex(cut && s === 'round' ? 0xffc878 : 0x1a1510);
    if (s === 'round' && this.keyed) {
      this.glow.position.set(Math.sin(elapsed * 2.1) * 0.5, 1.7, Math.min(HALL.desk + 1.5, p.z + 10));
      this.glow.intensity = (14 + 2.4 * (this.glow.position.z - p.z)) * blaze;
    } else if (s === 'stairs') {
      // It comes down with them
      this.pathAt(this.front - 2.5, 0, this.a);
      this.glow.position.set(this.a.x, this.a.y + 2.1, this.a.z);
      this.glow.intensity = 17 * blaze;
    } else if (s === 'door' && !this.out) {
      this.glow.position.set(2.2, LOW + 2.3, -66.9);
      this.glow.intensity = 15 * blaze;
    } else this.glow.intensity = 0;
    this.landLight.intensity = s === 'doors' || s === 'stairs' ? (this.otherT > 0 ? 26 : 19 * (blaze > 0.6 ? 1 : 0.6)) : 0;
    this.roomLight.intensity = this.myDoor >= 0 ? 8 : s === 'doors' && this.opened.size ? 9 : 0;
    const k = Math.round((1.2 - p.y) / STAIR.floor);
    this.wells.forEach((l, i) => {
      l.position.set(STAIR.x, -(k + i) * STAIR.floor + 1.5, STAIR.z);
      l.intensity = s === 'stairs' && !this.quiet ? 9.5 * flick : 0;
    });
    this.lobbyLight.intensity = s === 'door' ? 5.5 * flick : s === 'stairs' && p.y < LOW + 4 ? 5.5 : 0;
    const street = s === 'door' ? 1 : 0;
    this.lamp.intensity = street * 46;
    this.facade.intensity = street * 20 * blaze;
    h.windows.color.setScalar(0.75 + 0.35 * blaze);
    h.roomGlass.forEach((m, i) => m.color.setHex(0x6a3214).multiplyScalar(0.5 + 0.5 * Math.sin(elapsed * (3 + i * 0.7) + i * 2) ** 2));
  }

  private runDiscs(elapsed: number): void {
    this.dread = 0.3 + Math.min(0.35, this.t * 0.015);
    this.h.pillar.emissive.setHex(0xc83a1a);
    void elapsed;
  }

  private seen(x: number, y: number, z: number, cone = 0.42): boolean {
    this.a.set(x, y, z).sub(this.host.camera.position);
    const d = this.a.length();
    return d < 26 && this.a.dot(this.look) / Math.max(0.01, d) > cone;
  }

  private runRound(dt: number, elapsed: number, p: THREE.Vector3): void {
    const { horror, audio, player } = this.host;
    const inHall = p.z < HALL.door - 0.6;
    if (!inHall && !this.clocked) {
      this.mood(0x040202, 0.09, 0.02, dt);
      this.dread = 0.5;
      return;
    }
    this.h.discs.visible = !this.clocked && p.z > -17;
    if (inHall && !this.clocked) audio.setLoopVolume('lv_hum', 0.05, 1);
    if (this.keyed) {
      this.mood(0x2c130a, 0.048, 0.36, dt);
      this.smokeNow += (0.9 - this.smokeNow) * dt * 0.3;
      this.h.smokeMat.uniforms.uAmount.value = this.smokeNow;
      this.h.smokes.hall.position.y = -0.35 * Math.min(1, this.t / 60);
      this.runPack(dt, elapsed, p);
      return;
    }
    this.mood(0x0c0906, 0.042, 0.24, dt);
    if (!this.clocked) {
      this.dread = 0.26;
      if (p.z < -12) this.say('red_hall');
      if (p.z < -27) this.say('red_round');
      // They hear you
      if ((player.speed > 3.6 || this.noise > 8) && this.noise < 8.5 && this.creak <= 0) {
        this.noise = 3;
        this.creak = 7;
        this.voices.hold(3.4);
        horror.holdBreath(3);
        this.lampCut = 0.12;
      }
      this.creak = Math.max(0, this.creak - dt);
      this.mutter -= dt;
      if (this.mutter <= 0 && p.z < -14 && this.noise <= 0) {
        this.mutter = 6 + Math.random() * 6;
        const near = BEDS.filter((b) => b.n < 38 && Math.abs(b.z - p.z) < 7 && !this.seen(b.cot.x, 0.7, b.cot.z, 0.75));
        const b = near[(Math.random() * near.length) | 0];
        if (b) void this.voices.say(`sleep${1 + ((Math.random() * 6) | 0)}`, new THREE.Vector3(b.cot.x, 0.7, b.cot.z), { volume: 0.85, muffle: 2600, ref: 1.6 });
      }
      return;
    }
    // Between the clock and the desk: whoever you have walked past is looking at you
    this.dread = 0.55 + (this.up.size / MEN) * 0.3;
    this.creak = Math.max(0, this.creak - dt);
    this.crowd.group.visible = this.stood.size > 0;
    this.crowd.headLead = 0;
    if (p.z > -14.5 && this.look.z > -0.2) this.closer = Math.min(1, this.closer + dt * 0.16);
    if (this.lampCut <= 0) {
      BEDS.forEach((b, i) => {
        if (b.n === 38) return;
        const x = b.s * 1.95;
        const z = b.cot.z + b.s * 0.2;
        const passed = b.z < p.z - 1.1;
        if (this.seen(x, 1, z)) return;
        const isUp = this.up.has(i);
        if (!isUp && !passed) return;
        if (!isUp) {
          this.up.add(i);
          this.sitDown.show(i, false);
          if (this.creak <= 0) {
            this.creak = 2.6 + Math.random() * 2;
            audio.playOneShot('sfx_creak', { volume: 0.2, rate: 1.7 + Math.random() * 0.4, maxDuration: 0.5, lowpassHz: 1800, position: new THREE.Vector3(x, 0.6, z) });
          }
        }
        // A few beds further on, he is on his feet in the opening
        if (this.stood.has(i) || p.z - b.z > 6) {
          const m = this.crowd.members[i];
          if (!this.stood.has(i)) {
            this.stood.add(i);
            this.sitUp.show(i, false);
          }
          // And while you are busy at the desk, he is not in the opening any more
          const k = this.closer * (0.55 + ((i * 7) % 10) * 0.045);
          m.x = THREE.MathUtils.lerp(b.s * 1.32, ((i % 4) - 1.5) * 0.62, Math.min(1, k * 1.6));
          m.y = 0;
          m.z = THREE.MathUtils.lerp(b.z, -15.6 - Math.floor(i / 4) * 0.9, k);
          m.yaw = Math.atan2(p.x - m.x, p.z - m.z);
          return;
        }
        this.sitUp.place(i, { x, y: 0, z, yaw: facing(p.x - x, p.z - z) }, true);
      });
    }
    this.crowd.update(this.b.set(p.x, 1.56, p.z), elapsed, dt);
    if (p.z > -13.4) this.say('red_desk');
    this.proximity = 0.25;
  }

  /** The thirty-seven at the locked door, and you have to get to it. */
  private runPack(dt: number, elapsed: number, p: THREE.Vector3): void {
    const near = THREE.MathUtils.clamp((-34 - p.z) / 12, 0, 1);
    this.dread = 0.5 + near * 0.45;
    this.proximity = near * 0.6;
    if (p.z < -43) this.speedScale = 0.62;
    const bodies = [p, ...(this.host.extraPlayers?.() ?? []).map((o) => o.pos)];
    this.crowd.members.forEach((m, i) => {
      const row = Math.floor(i / 4);
      const tx = ((i % 4) - 1.5) * 0.66 + Math.sin(i * 5.1) * 0.09;
      const tz = -52.5 + row * 0.8 + Math.sin(i * 2.7) * 0.12;
      this.shuffle(m, tx, 0, tz, bodies, dt, 0.6);
      m.yaw = Math.PI + Math.sin(i * 3.3) * 0.12;
    });
    // By the time you are among them, the ones behind you have turned round
    this.crowd.turnRate = 0;
    if (!this.farOpen) this.crowd.headLead = THREE.MathUtils.clamp((-46.5 - p.z) / 4, 0, 0.75);
    this.crowd.update(this.b.set(p.x, p.y + 1.55, p.z), elapsed, dt);
    this.mutter -= dt;
    if (this.mutter <= 0 && p.z < -36) {
      this.mutter = 1.5 + Math.random() * 1.8;
      const m = this.crowd.members[(Math.random() * MEN) | 0];
      const at = new THREE.Vector3(m.x, 1.5, m.z);
      if (Math.random() < 0.5) this.host.horror.seepWhisper(at, 0.55);
      else void this.voices.say(`sleep${[2, 3, 5][(Math.random() * 3) | 0]}`, at, { volume: 0.7, ref: 1.2, rate: 0.94 });
    }
  }

  /** Move one of them toward (tx, tz) without ever letting them touch anybody. */
  private shuffle(m: { x: number; y: number; z: number }, tx: number, ty: number, tz: number, bodies: THREE.Vector3[], dt: number, room: number, rate = 3): void {
    const k = Math.min(1, dt * rate);
    m.y = ty;
    let x = m.x + (tx - m.x) * k;
    let z = m.z + (tz - m.z) * k;
    for (const q of bodies) {
      const dx = x - q.x;
      const dz = z - q.z;
      const d = Math.hypot(dx, dz);
      if (d < room && Math.abs(q.y - ty) < 1.5) {
        const w = d > 0.01 ? room / d : 1;
        x = q.x + (d > 0.01 ? dx : room) * w;
        z = q.z + dz * w;
      }
    }
    m.x = x;
    m.z = z;
  }

  private runDoors(dt: number, elapsed: number, p: THREE.Vector3): void {
    const { audio, horror, player, isDown } = this.host;
    this.mood(0x1c0e08, 0.055, 0.34, dt);
    const r = this.round;
    const mine = this.myDoor;
    const u = this.h.smokeMat.uniforms;
    this.smokeNow += ((r && !this.roundOver ? 1 : 0.55) - this.smokeNow) * dt * 0.8;
    u.uAmount.value = this.smokeNow;
    if (!r || this.roundOver || this.host.alive === false) {
      this.dread = 0.45;
      this.hold = 0;
      this.holding = '';
      this.h.smokes.landing.position.y += (0.4 - this.h.smokes.landing.position.y) * dt;
      return;
    }
    const at = this.breath / this.breathMax;
    const inSmoke = mine >= 0 || this.solo;
    if (inSmoke && this.t > 0) {
      const low = player.crouch > 0.6;
      // They can only find you if you talk, and talking is what the air is for
      const talk = mine >= 0 && (this.host.talking ?? 0) > 0;
      this.breath -= dt * ((low ? 0.6 : 1) + (talk ? 0.55 : 0));
      this.h.smokes.landing.position.y = THREE.MathUtils.lerp(-0.72, 0.42, at);
      this.readout = `AIR ${String(Math.max(0, Math.ceil(at * 100))).padStart(2, '0')}%`;
      if (talk) this.readout += ' · TALKING';
      this.readoutWarn = at < 0.35 || talk;
      this.dread = 0.55 + (1 - at) * 0.4;
      this.coughT -= dt;
      if (this.coughT <= 0) {
        this.coughT = 4 + at * 9;
        audio.playOneShot('sfx_cough', { volume: 0.34 + (1 - at) * 0.3, rate: 0.95 });
        if (mine >= 0) this.host.act(`cough:${mine}`);
      }
      if (this.breath <= 0) {
        this.host.taken();
        return;
      }
    } else {
      this.dread = 0.5;
      this.h.smokes.landing.position.y += (0.3 - this.h.smokes.landing.position.y) * dt;
    }

    if (mine >= 0) {
      // Somebody was already in this room
      const i = 38 + mine;
      const box = ROOMS[mine].box;
      this.roomLight.position.set((box.x0 + box.x1) / 2, 1.9, (box.z0 + box.z1) / 2);
      if (at < 0.62) {
        const x = (box.x0 + box.x1) / 2;
        const z = box.z0 + 0.64;
        if (!this.seen(x, 1, z, 0.3)) {
          if (!this.cues.has(`sat${r.n}`)) {
            this.cues.add(`sat${r.n}`);
            audio.playOneShot('sfx_creak', { volume: 0.3, rate: 1.6, maxDuration: 0.6, position: new THREE.Vector3(x, 0.6, z) });
          }
          this.side.show(i, false);
          this.sitUp.place(i, { x, y: 0, z, yaw: facing(p.x - x, p.z - z) }, true);
        }
      }
    } else if (this.solo) this.runSoloDoors(dt, r);
    else {
      this.fakeT -= dt;
      if (this.fakeT <= 0) {
        this.fakeT = 3.4 + Math.random() * 3.6;
        this.pickFake((d) => this.lie(d, r));
      }
    }

    if (this.holding === 'room') {
      const door = ROOMS[this.holdDoor].door;
      const near = Math.hypot(p.x - door.x, p.z - door.z) < 2.3 && this.seen(door.x, 1.2, door.z, 0.55);
      if (!isDown('KeyE') || !near || this.opened.has(this.holdDoor)) this.holding = '';
      else {
        const was = this.hold;
        this.hold += dt;
        if (Math.floor(was / 0.42) !== Math.floor(this.hold / 0.42)) audio.playOneShot('sfx_dipswitch', { volume: 0.4, rate: 0.7, position: this.behind(this.holdDoor) });
        horror.holdBreath(0.4);
        if (this.hold >= TURN_SEC) {
          this.holding = '';
          this.host.act(`open:${this.holdDoor}`);
        }
      }
    }
    void elapsed;
  }

  /** It can only say what somebody has already said. */
  private lie(d: number, r: RedRound): void {
    const at = this.behind(d);
    const clip = this.host.clip?.(r.doors.map(([id]) => id)) ?? null;
    if (clip && Math.random() < 0.72) this.voices.play(clip, at, { volume: 0.95, muffle: 760, ref: 2.4 });
    else if (Math.random() < 0.45) this.knockAt(d, false);
    else void this.voices.say(`door${1 + ((Math.random() * 8) | 0)}`, at, { volume: 0.95, muffle: 820, ref: 2.4 });
  }

  /** Alone, it is Control behind all of them, and only one of them is Control. */
  private runSoloDoors(dt: number, r: RedRound): void {
    this.fakeT -= dt;
    if (this.fakeT > 0 || this.host.voice.busy) return;
    const real = r.doors[0][1];
    const all = [real, ...r.fakes].filter((d) => !this.opened.has(d));
    // The real one comes round as often as the others, but never first
    const order = [...all].sort((x, y) => ((x * 7 + r.n * 3) % 5) - ((y * 7 + r.n * 3) % 5));
    if (order[0] === real && order.length > 1) order.push(order.shift()!);
    const d = order[this.soloTurn % order.length];
    const lap = Math.floor(this.soloTurn / order.length);
    this.soloTurn++;
    const at = this.behind(d);
    const line = `here${1 + ((d + lap) % 4)}`;
    const opts = { volume: 1.1, muffle: 1300, ref: 2.8 };
    const liar = r.n > 0 && d === r.fakes[0];
    if (d === real) {
      this.voices.tone(at, 0);
      void this.voices.say(line, at, { ...opts, delay: 0.42 });
    } else if (liar) {
      // It has noticed the tone. It has not understood it.
      void this.voices.say(line, at, opts).then((sec) => this.voices.tone(at, sec + 0.12));
    } else if (lap > 0 && Math.random() < 0.35) this.knockAt(d, false);
    else void this.voices.say(line, at, opts);
    this.fakeT = 2.9 + Math.random() * 0.9;
  }

  /** Halfway down the counting stops. */
  private get quiet(): boolean {
    return this.stage === 'stairs' && this.t > 21 && this.t < 25;
  }

  private runStairs(dt: number, elapsed: number, p: THREE.Vector3): void {
    this.mood(0x160b07, 0.045, 0.24, dt);
    this.h.smokeMat.uniforms.uAmount.value = 0.6;
    const { audio, horror, player } = this.host;
    if (player.speed > 2.75) this.speedScale = 0.68;
    this.front += dt * (this.t < 21 ? 2.42 : this.quiet ? 0 : 3.05);
    const d = this.dist(p);
    const gap = d - this.front;
    this.proximity = THREE.MathUtils.clamp(1 - gap / 14, 0, 1);
    this.dread = 0.55 + this.proximity * 0.45;
    if (this.t > 20.9 && !this.cues.has('hush')) {
      this.cues.add('hush');
      horror.holdBreath(4);
      this.host.glitch(0.3);
    }
    this.h.hall.visible = this.h.landing.visible = p.y > -5;

    this.march(this.front, dt, elapsed, p);
    const n = Math.min(30, 1 + Math.floor((this.t < 21 ? this.t : Math.max(21, this.t - 4)) / 1.72));
    if (n > this.spoken && !this.quiet) {
      this.spoken = n;
      this.count(n);
    }
    // Feet, a floor above
    this.coughT -= dt;
    if (this.coughT <= 0 && !this.quiet) {
      this.coughT = 0.27;
      this.pathAt(this.front - Math.random() * 5, 0, this.a);
      audio.playOneShot('sfx_step_thud', { volume: 0.4, rate: 0.62 + Math.random() * 0.25, lowpassHz: 650, position: this.a.clone(), refDistance: 3.5 });
    }
    if (this.host.alive === false || this.quiet) return;
    // On the landing they have to actually reach you, or get between you and the stairs
    const caught = p.z > LAND.z1 - 0.2
      ? this.front > 1 || this.crowd.members.some((m) => Math.abs(m.y - p.y) < 1 && Math.hypot(m.x - p.x, m.z - p.z) < 0.85)
      : gap < 0.7 && d < TOP + 0.5;
    if (caught) this.host.taken();
  }

  private count(n: number): void {
    const m = this.crowd.members[(n * 11) % MEN];
    const lead = this.crowd.members[n % 4];
    const w = n < 31 ? lead : m;
    void this.voices.say(`n${String(n).padStart(2, '0')}`, new THREE.Vector3(w.x, w.y + 1.6, w.z), { volume: 1.25, ref: 4.2, muffle: this.stage === 'door' && this.out ? 900 : undefined });
  }

  /** Two abreast, on the stairs, with their heads turned to you across the well. */
  private march(front: number, dt: number, elapsed: number, p: THREE.Vector3): void {
    this.crowd.members.forEach((m, i) => {
      const at = front - Math.floor(i / 2) * 0.82 - (i % 2) * 0.35;
      this.pathAt(at, i % 2 ? 0.34 : -0.34, this.a);
      const q = this.spots[i];
      const dx = this.a.x - q.x;
      const dz = this.a.z - q.z;
      if (dx * dx + dz * dz > 1e-6) m.yaw += wrap(Math.atan2(dx, dz) - m.yaw) * Math.min(1, dt * 7);
      q.copy(this.a);
      m.x = q.x;
      m.y = q.y + Math.abs(Math.sin(elapsed * 6 + i * 1.3)) * 0.03;
      m.z = q.z;
    });
    this.crowd.update(this.b.set(p.x, p.y + 1.55, p.z), elapsed, dt);
  }

  private runDoor(dt: number, elapsed: number, p: THREE.Vector3): void {
    const { audio, horror, player, isDown } = this.host;
    const alive = this.host.alive !== false && !this.left;
    if (player.speed > 2.75 && !this.out) this.speedScale = 0.68;
    if (alive) this.out = p.x < STREET_DOOR.x - 0.25;
    this.outdoors = this.out;
    this.mood(this.out ? 0x24130e : 0x170b07, this.out ? 0.026 : 0.05, this.out ? 0.5 : 0.24, dt);
    this.h.smokeMat.uniforms.uAmount.value = 0.85;
    this.h.stairs.visible = !this.out;
    if (this.streetFor <= 0 && this.h.streetDoor.target === 1) {
      this.h.streetDoor.target = 0;
      audio.playOneShot('sfx_slam', { volume: 0.95, rate: 0.78, position: STREET_DOOR.clone().setY(LOW + 1) });
      this.host.shake(0.03);
      if (this.out && !this.loosed) {
        horror.holdBreath(4);
        this.later(2.6, () => this.say('red_mirror', true));
        this.later(12, () => this.say('red_mirror_2'));
      }
    }

    // The last seven numbers
    this.front = Math.min(TOP + 16, this.front + dt * (this.front < TOP + 0.4 ? 3.05 : 0.9));
    const k = this.tally < 0 ? -1 : Math.floor(this.tally / COUNT_SEC);
    const n = this.loosed ? 38 : 31 + k;
    if (this.tally < 0) {
      const late = Math.min(30, this.spoken + 1);
      this.coughT -= dt;
      if (this.spoken < 30 && this.coughT <= 0) {
        this.coughT = 1.7;
        this.spoken = late;
        this.count(late);
      }
    } else if (k >= 0 && n <= 38 && n > this.spoken && !(this.loosed && this.tally < 2)) {
      this.spoken = n;
      // Whoever broke the key is the thirty-eighth, and nobody has to say it
      if (n === 38 && this.broken && !this.out) {
        horror.vacuumDrop(1);
        horror.holdBreath(4);
      } else this.count(n);
      // From the street all you hear of it is the door
      if (this.out && n < 38) horror.occludedKnock(STREET_DOOR.clone().setY(LOW + 1.3), Math.min(6, 2 + k), true);
    }
    this.gather(THREE.MathUtils.clamp((this.tally + 4) / (COUNT_SEC * 7), 0, 1), dt, elapsed, p);
    if (this.host.alive !== false && this.dist(p) < TOP && this.dist(p) - this.front < 0.7) this.host.taken();
    const threat = this.out ? 0.35 : 0.5;
    this.dread = threat + THREE.MathUtils.clamp(this.tally / (COUNT_SEC * 7), 0, 1) * 0.5;
    this.proximity = this.out ? 0.1 : THREE.MathUtils.clamp((this.tally + 8) / 50, 0, 1);

    if (this.holding === 'street') {
      const was = this.hold;
      this.hold += dt;
      if (!isDown('KeyE')) {
        this.holding = '';
        if (this.hold < 0.6) this.host.act(`street:${this.me}:in`);
      } else if (this.hold >= BREAK_SEC) {
        this.holding = '';
        this.host.act('break');
      } else if (Math.floor(was / 0.3) !== Math.floor(this.hold / 0.3)) {
        horror.cableStrain(STREET_DOOR.clone().setY(LOW + 1.1), 0.7);
        this.host.shake(0.012);
      }
    }

    if (this.out) {
      const pos = this.ash.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * (0.35 + (i % 7) * 0.05);
        if (y < 0) y += 9;
        pos.setY(i, y);
        pos.setX(i, (pos.getX(i) + dt * 0.25) % 22);
      }
      pos.needsUpdate = true;
      this.ash.position.set(STREET.x0, LOW, p.z - 13);
      this.objective = '';
      if (alive && !this.over && Math.abs(p.x - MIRROR.x) < 0.7 && Math.abs(p.z - MIRROR.z) < 0.95) {
        this.left = true;
        this.host.flash(1);
        this.host.glitch(1);
        horror.vacuumDrop(1.2);
        this.endings.set(this.me, 'unclean');
        this.over = !this.host.online;
        this.host.leave('unclean');
      }
    }
    this.ash.visible = this.out;
  }

  /** They fill the lobby a row at a time. If somebody lets them out, they come and stand round whoever did it. */
  private gather(a: number, dt: number, elapsed: number, p: THREE.Vector3): void {
    const bodies = [p, ...(this.host.extraPlayers?.() ?? []).map((o) => o.pos)];
    // Shut in with them, it is not you they are looking at. It is the door. Until the count is finished.
    const past = this.broken && !this.out && this.tally < COUNT_SEC * 7;
    this.crowd.turnRate = this.broken && !past ? 0 : 0.05;
    this.crowd.headLead = this.broken && !past ? 1.3 : 1;
    this.crowd.members.forEach((m, i) => {
      const at = this.front - Math.floor(i / 2) * 0.82;
      if (at < TOP - 0.5 && !this.loosed) {
        this.pathAt(at, i % 2 ? 0.34 : -0.34, this.a);
        m.x = this.a.x;
        m.y = this.a.y;
        m.z = this.a.z;
        return;
      }
      const row = Math.floor(i / 6);
      let tx = THREE.MathUtils.lerp(LOBBY.x1 - 0.2 + row * 0.5, STREET_DOOR.x + 0.75 + row * 0.62, a);
      let tz = -67.6 + ((i % 6) - 2.5) * 0.78 + Math.sin(i * 4.7) * 0.12;
      if (tx > LOBBY.x1 - 0.5) tz = -67.05 + ((i % 3) - 1) * 0.35;
      tx = Math.min(tx, STAIR.x - 1.6);
      if (this.loosed) {
        const w = (i / MEN) * Math.PI * 2;
        const rad = 1.5 + (i % 3) * 0.75;
        // Through the doorway first
        const inside = m.x > STREET_DOOR.x - 0.3;
        tx = inside ? STREET_DOOR.x - 1.2 : p.x + Math.cos(w) * rad;
        tz = inside ? STREET_DOOR.z : p.z + Math.sin(w) * rad;
      }
      this.shuffle(m, tx, LOW, tz, bodies, dt, 0.78, this.loosed ? 1.5 : 0.9);
    });
    // Nobody stands inside anybody else
    const men = this.crowd.members;
    for (let i = 0; i < men.length; i++) {
      for (let j = i + 1; j < men.length; j++) {
        const dx = men[i].x - men[j].x;
        const dz = men[i].z - men[j].z;
        const d = Math.hypot(dx, dz);
        if (d > 0.52 || d < 0.001 || Math.abs(men[i].y - men[j].y) > 0.1 || men[i].y > LOW + 0.1) continue;
        const push = ((0.52 - d) / d) * Math.min(0.5, dt * 5);
        men[i].x += dx * push;
        men[i].z += dz * push;
        men[j].x -= dx * push;
        men[j].z -= dz * push;
      }
    }
    if (past) this.b.set(STREET_DOOR.x - 3, LOW + 1.55, STREET_DOOR.z);
    else this.b.set(p.x, p.y + 1.55, p.z);
    this.crowd.update(this.b, elapsed, dt);
  }

  // ------------------------------------------------------------------------------------------------ late joiners

  public getSnapshot(tapeTimeSec: number): RedWorldSnapshot {
    return {
      stage: this.stage,
      t: this.t,
      door38: this.h.door38.target > 0,
      clocked: this.clocked,
      keyed: this.keyed,
      farOpen: this.farOpen,
      keyId: this.keyId,
      round: this.round,
      opened: [...this.opened],
      roundOver: this.roundOver,
      extras: this.extras,
      front: this.front,
      tally: this.tally,
      loosed: this.loosed,
      broken: this.broken,
      tapeTimeSec,
    };
  }

  /**
   * A snapshot can overtake the action that explains it, and then the action's own lines and sounds would never play.
   * So only somebody who has just arrived takes the difference at once; everyone else gives the action time to land.
   */
  public applySnapshot(s: RedWorldSnapshot): void {
    if (s.stage === this.stage && s.clocked === this.clocked && s.keyed === this.keyed) {
      if (Math.abs(s.t - this.t) > 0.6) this.t = s.t;
      if (this.stage === 'stairs' || this.stage === 'door') this.front = Math.abs(s.front - this.front) > 1 ? s.front : this.front;
      if (s.tally >= 0 && Math.abs(s.tally - this.tally) > 0.8) this.tally = s.tally;
      this.extras = s.extras;
      this.apart = 0;
      return;
    }
    const now = performance.now();
    if (this.elapsed && !(this.stage === 'discs' && this.t < 4)) {
      if (!this.apart) this.apart = now;
      if (now - this.apart < 3500) return;
    }
    this.apart = 0;
    const moved = s.stage !== this.stage;
    this.clocked = s.clocked;
    this.keyed = s.keyed;
    this.farOpen = s.farOpen;
    this.keyId = s.keyId;
    this.round = s.round;
    this.opened = new Set(s.opened);
    this.roundOver = s.roundOver;
    this.extras = s.extras;
    this.front = s.front;
    this.tally = s.tally;
    this.loosed = s.loosed;
    this.broken = s.broken;
    this.stage = s.stage;
    this.t = s.t;
    const h = this.h;
    h.door38.target = s.door38 ? 1 : 0;
    h.stairDoor.target = s.stage === 'stairs' || (s.stage === 'round' && s.farOpen) ? 1 : 0;
    h.gate.target = s.stage === 'stairs' ? 1 : 0;
    h.rooms.forEach((l, i) => (l.target = this.opened.has(i) ? 1 : 0));
    this.deskKey.visible = s.clocked && !s.keyed;
    if (s.keyed) this.lampCut = 9999;
    this.crowd.group.visible = (s.stage === 'round' && s.keyed) || s.stage === 'stairs' || s.stage === 'door';
    this.mirror.group.visible = s.tally >= 0;
    this.spoken = s.stage === 'door' ? 30 : 0;
    this.showStage();
    this.showBeds();
    if (s.stage === 'round') this.objective = s.keyed ? 'THE STAIRS ARE AT THE FAR END' : s.clocked ? 'THE KEY IS AT THE DESK' : s.door38 ? 'TURN THE CLOCK AT THE FAR END' : '';
    if (moved && this.host.alive !== false) this.toStart();
  }

  /** Somebody already has an ending: the level is finishing itself and nobody should be sent back to try again. */
  public get resolving(): boolean {
    return this.endings.size > 0 || this.over;
  }

  public override dispose(): void {
    this.gone = true;
    for (const id of this.timers) window.clearTimeout(id);
    this.voices.dispose();
    this.host.audio.stopLoop('red_fire', 0.4);
    super.dispose();
  }
}

const C = new THREE.Color();
const FILL = boxCollider(0, -8.95, 2.7, 0.4, 0, 3);
const COTS = ROOMS.map((r) => boxCollider((r.box.x0 + r.box.x1) / 2, r.box.z0 + 0.46, 2.0, 0.74, 0, 0.9));
