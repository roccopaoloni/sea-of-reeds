import * as THREE from 'three';
import { DOCUMENTS } from '../content/documents';
import { ps1ifyStatic } from '../engine/ps1Materials';
import { BoxCollider, hasLineOfSight } from './collision';
import { LevelHost, LevelWorld, Rift, boxCollider } from './level';
import { HotelVoices } from './redVoices';
import { Auditor, Copy, CopyState, Eye } from './yellowCast';
import { Desk, Maze, N, Nav, PANEL_H, X0, Z0, cellAt, cellX, cellZ } from './yellowMaze';
import {
  ARCH, A_X, B_X, CAB, CRATE, DOCK, DOOR_Z, EXIT, FLOORS, Floor, GLASS, GONE, LANE, LOBBY, PLAT, POST, ROW, RUN, SAFE, SIDE, STATION,
  WALL_PHONE, YellowSet, laneX,
} from './yellowSet';

type Hymn = 'sing' | 'slow' | 'silent';
type Stage = 'wait' | 'race' | 'glass' | 'out';
type Going = { x: number; z: number; yaw: number; path: Array<[number, number]> | null; repath: number };

/** Seconds of singing, by how many telephones have been answered. */
const TAPE = [38, 26, 22, 18];
/** How many seconds of tape one second of running costs. */
const RUN_COST = 2.2;
const SLOW = 3.8;
const quietFor = (calls: number): number => 10 + calls * 1.4;

const BLINK_EVERY = 4.6;
const BLINK = 0.2;
const AUDITOR_BIT = 1 << 20;
const COPIES = 5;
const WAIT_LIFT = 14;
const WAIT_GLASS = 20;

/** Twelve times a second: everything that moves. */
interface Tick {
  f: Floor;
  h: Hymn;
  /** Seconds of tape, and of quiet. */
  t: number;
  q: number;
  c: CopyState[];
  /** x, y, z, yaw, pitch. */
  e: [number, number, number, number, number];
  /** x, z, yaw, moving + seen*2, reel. */
  a: [number, number, number, number, number];
  /** Seconds until the lift stops waiting, or -1. */
  b: number;
  /** Where the light is on the deck: x, z, and 0 passing, 1 about to, 2 holding. */
  w: [number, number, number];
}

/** What everybody else tells the host. */
interface Report {
  /** One bit for each thing this player can see right now. */
  m: number;
  e?: Tick['e'];
}

export interface YellowWorldSnapshot extends Tick {
  ride: { to: Floor; t: number } | null;
  calls: number;
  walls: string;
  phone: number;
  combo: number[];
  pilot: string;
  dialed: number;
  gunBy: string;
  stage: Stage;
  stageT: number;
  owners: string[];
  tapeTimeSec: number;
}

const MIN = (n: number): string => (n < 0 ? `−${Math.abs(n)}` : String(n));

/**
 * It also listens. A telephone is not hung up just because you have the number, and the more you have said, the more
 * whoever is wearing your suit has to say.
 *
 * YELLOW is about looking, and every floor has a different opinion about it.
 *
 * +115  Whoever is wearing your suit only moves when nobody is looking. While the hymn plays it works here.
 *       Running wears the tape out. You blink. One of you can fly the camera, and the camera does not blink.
 * −54   The tall one only moves when somebody is.
 * −110  The camera has its own mind. What it looks at cannot move, and that includes you.
 *       Shoot it, and everything it was looking at can.
 */
export class YellowTestWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, 4.4);
  private set: YellowSet;
  private rift = new Rift(0xe0b040);
  private exitRift = new Rift(0xe0b040);
  private voices: HotelVoices;
  private fog = new THREE.FogExp2(0x281f08, 0.03);
  private hemi = new THREE.HemisphereLight(0xcaa84c, 0x261e0c, 0.3);

  private floor: Floor = 'office';
  private ride: { to: Floor; t: number; dur: number } | null = null;
  private cabOpen = 0;
  private boxes: BoxCollider[] = [];
  private cabWalls: Record<Floor, BoxCollider[]>;
  private cabDoor: Record<Floor, BoxCollider>;

  // the office
  private maze = Maze.make();
  private deskAt: Desk[] = [];
  private nav!: Nav;
  private navSafe: Nav;
  private calls = 0;
  private phone = -1;
  private phonePos = new THREE.Vector3();
  private ringT = -3;
  private combo: number[] = [];
  private hymn: Hymn = 'sing';
  private tape = TAPE[0];
  private quiet = 0;
  private phraseT = 1.2;
  /** Seconds left with the power off. */
  private dark = 0;
  private lit = 1;
  private pilot = '';
  private flying = false;
  private before = { yaw: 0, pitch: 0 };

  // the telephone, after the number
  private line: { pos: THREE.Vector3; n: number; t: number; from: number; talk: number } | null = null;
  private heard = new Set<number>();
  private kept: AudioBuffer | null = null;
  private callT: number[] = [];

  // the archive
  private dialed = 0;
  private dialing = false;
  private dial = 1;
  private safeOpen = 0;
  private gunBy = '';
  private alarm = 0;

  // the deck
  private stage: Stage = 'wait';
  private stageT = 0;
  private owners: string[] = [];
  private sweep = { x: A_X, z: DOOR_Z + 10, phase: 0, t: 1.5, turn: 0 };
  private arrived = 0;
  private falling = false;
  private pinned = false;

  // the people in it
  private copies = Array.from({ length: COPIES }, () => new Copy());
  private auditor = new Auditor();
  private eye = new Eye();
  private seen = new Map<string, { m: number; at: number }>();
  private myMask = 0;
  private blinkClock = 0;
  private blinking = false;

  private me: string;
  private boardT = -1;
  private sendT = 0;
  private grace = 2;
  private catches = 0;
  private over = false;
  private leaving = false;
  private runT = 0;
  private apart = 0;
  private age = 0;
  private stampT = 0;
  private cues = new Set<string>();
  private timers: number[] = [];
  private gone = false;
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private eyePos = new THREE.Vector3();

  constructor(host: LevelHost) {
    super(host);
    this.me = host.myId || 'me';
    this.label = 'SCP-093 // YELLOW TEST · 1974';
    this.space = 'house';
    this.grade = [0, 0, 0, 0.85, 0];
    this.scene.background = this.fog.color.clone();
    this.scene.fog = this.fog;
    this.set = new YellowSet(this.scene);
    this.voices = new HotelVoices(host.audio);
    this.rift.group.position.set(0, 0, 6.6);
    this.set.office.add(this.rift.group);
    this.exitRift.group.position.copy(EXIT);
    this.exitRift.group.rotation.y = Math.PI / 2;
    this.exitRift.group.visible = false;
    this.set.deck.add(this.exitRift.group);
    this.scene.add(this.hemi, this.auditor.group, this.eye.group, ...this.copies.map((c) => c.group));
    this.auditor.group.visible = false;

    const k = CAB.half;
    const cab = (y: number): BoxCollider[] => [
      boxCollider(CAB.x - k, CAB.z, 0.12, k * 2, y, y + 3),
      boxCollider(CAB.x + k, CAB.z, 0.12, k * 2, y, y + 3),
      boxCollider(CAB.x, CAB.z - k, k * 2, 0.12, y, y + 3),
    ];
    const door = (y: number): BoxCollider => boxCollider(CAB.x, CAB.z + k, k * 2, 0.16, y, y + 3);
    this.cabWalls = { office: cab(FLOORS.office), safe: cab(FLOORS.safe), deck: cab(FLOORS.deck) };
    this.cabDoor = { office: door(FLOORS.office), safe: door(FLOORS.safe), deck: door(FLOORS.deck) };
    this.navSafe = new Nav(ARCH.x0, CAB.z - k, ARCH.x1, ARCH.z1, [...this.set.walls.safe, ...this.cabWalls.safe], FLOORS.safe, 0.42);

    const all = Array.from({ length: 38 }, (_, i) => i + 1);
    while (this.combo.length < 3) this.combo.push(all.splice((Math.random() * all.length) | 0, 1)[0]);
    this.lay(this.maze);
    this.setPhone(this.pickPhone([this.spawnPos]));
    this.seatCopies(this.staff(0), [this.spawnPos]);
    this.dockEye();
    this.auditor.put(POST.x, POST.z, Math.PI);
    this.setupInteractables();
    this.setAir();
    ps1ifyStatic(this.scene);
    void this.set.furnish().then(() => {
      if (this.gone) return;
      ps1ifyStatic(this.scene);
      if (this.set.gun) this.set.gun.visible = !this.gunBy;
    });
  }

  // ----------------------------------------------------------------------------------------------------- small things

  private later(sec: number, fn: () => void): void {
    this.timers.push(window.setTimeout(() => !this.gone && fn(), sec * 1000));
  }

  private say(id: string | string[], interrupt = false): void {
    const key = String(id);
    if (this.cues.has(key)) return;
    this.cues.add(key);
    this.host.voice.line(id, interrupt);
  }

  private get alive(): boolean {
    return this.host.alive !== false;
  }

  private roster(): string[] {
    const r = this.host.roster?.() ?? [];
    return r.length ? r : [this.me];
  }

  /** Everybody standing on this floor. */
  private people(): Array<{ id: string; pos: THREE.Vector3; run: boolean }> {
    const out: Array<{ id: string; pos: THREE.Vector3; run: boolean }> = [];
    const p = this.host.player;
    if (this.alive && !this.leaving) out.push({ id: this.me, pos: p.pos, run: p.speed > 3.6 });
    for (const e of this.host.extraPlayers?.() ?? []) {
      if (Math.abs(e.pos.y - FLOORS[this.floor]) < 4) out.push({ id: e.id, pos: e.pos, run: e.speed > 3.6 });
    }
    return out;
  }

  /** How many of them there are, by how many telephones have been answered. */
  private staff(calls: number): number {
    const crew = this.roster().length;
    return Math.min(COPIES, Math.max(1, calls) + (crew >= 3 ? 1 : 0) + (crew >= 5 ? 1 : 0));
  }

  private inCab(p: THREE.Vector3, pad = 0): boolean {
    return Math.abs(p.x - CAB.x) < CAB.half + pad && Math.abs(p.z - CAB.z) < CAB.half + 0.05 + pad;
  }

  private walls(): BoxCollider[] {
    return this.set.walls[this.floor];
  }

  // ------------------------------------------------------------------------------------------------------- the office

  private officeWalls: BoxCollider[] | null = null;

  private lay(m: Maze): void {
    this.maze = m;
    this.set.lay(m);
    this.deskAt = m.desks();
    this.officeWalls ??= [...this.set.walls.office];
    this.set.walls.office = [...this.officeWalls, ...m.boxes()];
    this.nav = new Nav(X0, CAB.z - CAB.half, -X0, LOBBY.z, [...this.set.walls.office, ...this.cabWalls.office]);
  }

  private nearestSteps(from: THREE.Vector3[]): Int16Array {
    const out = new Int16Array(N * N).fill(999);
    for (const p of from) {
      const d = this.maze.steps(cellAt(p.x, p.z));
      for (let i = 0; i < d.length; i++) if (d[i] >= 0) out[i] = Math.min(out[i], d[i]);
    }
    return out;
  }

  /** The next telephone: a long way round, and the last one a long way from the lift. */
  private pickPhone(from: THREE.Vector3[]): number {
    const d = this.nearestSteps(from);
    const want = [11, 16, 19][Math.min(2, this.calls)];
    const score = (k: Desk): number => {
      const row = Math.floor(k.cell / N);
      return Math.abs(d[k.cell] - want) + (this.calls === 2 ? Math.max(0, 8 - row) * 3 : 0) + (this.calls === 0 ? Math.max(0, 6 - row) : 0) + Math.random() * 3;
    };
    return [...this.deskAt].sort((a, b) => score(a) - score(b))[0]?.cell ?? -1;
  }

  private seat(c: Copy, d: Desk): void {
    c.put(cellX(d.cell) + d.dx * 0.34, cellZ(d.cell) + d.dz * 0.34, Math.atan2(d.dx, d.dz), 'sit');
    c.seat = d;
    c.rest = 8 + Math.random() * 14;
  }

  /** Put this many of them at desks: near enough to be walked past, too far to be stood next to. */
  private seatCopies(n: number, from: THREE.Vector3[]): void {
    const d = this.nearestSteps(from);
    const free = this.deskAt.filter((k) => k.cell !== this.phone && d[k.cell] >= 5);
    free.sort((a, b) => Math.abs(d[a.cell] - 8) - Math.abs(d[b.cell] - 8) + (Math.random() - 0.5) * 5);
    this.copies.forEach((c, i) => {
      if (i < n && free[i]) this.seat(c, free[i]);
      else c.put(0, 0, 0, 'off');
    });
  }

  private dockEye(): void {
    this.eye.group.position.copy(DOCK);
    this.eye.yaw = 0;
    this.eye.pitch = -0.42;
  }

  /** The tape is a thing everybody hears, so it changes on everybody at once. */
  private setHymn(h: Hymn): void {
    if (h === this.hymn) return;
    const { horror, audio, voice } = this.host;
    const was = this.hymn;
    this.hymn = h;
    if (h === 'slow') {
      horror.hymnStop(0.12);
      horror.hymn({ power: 1.3, slow: 0.5, detune: -420 });
      this.say('yellow_hymn_warn', true);
    } else if (h === 'silent') {
      horror.hymnStop(0.08);
      this.blinkClock = 1.6 + (this.roster().indexOf(this.me) % 2) * (BLINK_EVERY / 2);
      this.grace = Math.max(this.grace, 0.8);
      audio.playOneShot('sfx_switch', { volume: 0.55, rate: 0.6 });
      horror.holdBreath(4);
    } else {
      this.phraseT = 0;
      this.eyesOff();
      if (was === 'silent') {
        audio.playOneShot('sfx_switch', { volume: 0.45, rate: 0.9 });
        if (!voice.busy) this.say('yellow_hymn_safe');
      }
    }
  }

  private eyesOff(): void {
    this.blinking = false;
    this.proximity = 0;
  }

  // --------------------------------------------------------------------------------------------- things you can touch

  private setupInteractables(): void {
    const { host: h } = this;
    const read = (id: keyof typeof DOCUMENTS): void => h.openModal(() => h.ui.showDocument(DOCUMENTS[id]));
    const on = (f: Floor): boolean => this.floor === f && !this.ride && !this.flying && !this.dialing;
    const self = this;
    this.interactables.push(
      {
        id: 'y_memo', label: 'E · READ', position: new THREE.Vector3(-5.6, 0.85, 3.4), size: [0.42, 0.16, 0.42], radius: 1.9,
        enabled: () => on('office'),
        onInteract: () => read('yellow_herval_memo'),
      },
      {
        id: 'y_donut', label: 'E · DONUT', position: new THREE.Vector3(-5.05, 0.84, 3.5), size: [0.22, 0.14, 0.22], radius: 1.7,
        enabled: () => on('office') && !this.cues.has('yellow_donut'),
        onInteract: () => this.say('yellow_donut'),
      },
      {
        id: 'y_phone', label: 'E · ANSWER', position: this.phonePos, size: [0.6, 0.5, 0.6], radius: 2.1,
        enabled: () => on('office') && this.phone >= 0 && this.ringT > 0 && this.hymn !== 'silent',
        onInteract: () => h.act(`answer:${this.calls}:${this.me}`),
      },
      {
        id: 'y_eye',
        get label() {
          return self.pilot ? 'SOMEBODY IS FLYING IT' : 'E · FLY THE CAMERA';
        },
        position: new THREE.Vector3(STATION.x, 1.1, STATION.z - 0.75), size: [2.4, 0.9, 0.5], radius: 2.1,
        enabled: () => on('office'),
        onInteract: () => {
          if (!this.pilot) h.act(`pilot:${this.me}`);
        },
      },
      {
        id: 'y_wall_phone', label: 'E · LISTEN', position: WALL_PHONE.clone(), size: [0.5, 0.7, 0.4], radius: 2,
        enabled: () => on('safe') && !this.gunBy && this.stampT <= 0,
        onInteract: () => {
          this.stampT = 4.4;
          this.stamp = this.combo.join('  ·  ');
          h.audio.playOneShot('sfx_clasp', { volume: 0.4, rate: 1.2 });
          this.combo.forEach((n, i) => this.number(n, WALL_PHONE, 0.6 + i * 1.25));
          if (this.kept) this.voices.play(this.kept, WALL_PHONE, { volume: 1.1, ref: 1.7, muffle: 1900, delay: 4.6 });
        },
      },
      {
        id: 'y_notebook', label: 'E · READ', position: new THREE.Vector3(CRATE.x, CRATE.y + 0.86, CRATE.z), size: [0.4, 0.2, 0.4], radius: 1.9,
        enabled: () => on('safe'),
        onInteract: () => read('yellow_milamitz_note'),
      },
      {
        id: 'y_dial', label: 'E · DIAL', position: new THREE.Vector3(SAFE.x, SAFE.y + 0.65, SAFE.z - 0.3), size: [0.85, 1.2, 0.6], radius: 2,
        enabled: () => on('safe') && this.dialed < 3,
        onInteract: () => this.startDial(),
      },
      {
        id: 'y_gun', label: 'E · TAKE IT', position: new THREE.Vector3(SAFE.x - 0.08, SAFE.y + 0.6, SAFE.z - 0.25), size: [0.5, 0.4, 0.5], radius: 2,
        enabled: () => on('safe') && this.safeOpen > 0.8 && !this.gunBy,
        onInteract: () => h.act(`gun:${this.me}`),
      }
    );
  }

  private number(n: number, at: THREE.Vector3, delay: number): void {
    void this.voices.say(`n${String(n).padStart(2, '0')}`, at, { volume: 1.5, ref: 1.7, muffle: 2400, delay });
  }

  private startDial(): void {
    this.dialing = true;
    this.locked = true;
    this.dial = 1;
    this.host.press('KeyE');
    this.host.player.pos.set(SAFE.x, SAFE.y, SAFE.z - 1.35);
    this.host.player.yaw = Math.PI;
    this.host.player.pitch = -0.2;
    this.eyeHeight = 0.98;
    this.say('yellow_dial');
  }

  private stopDial(): void {
    this.dialing = false;
    this.eyeHeight = 1.56;
    this.locked = this.flying;
    this.stamp = null;
  }

  private updateDial(dt: number): void {
    const h = this.host;
    const a = h.axis();
    const was = Math.round(this.dial);
    this.dial += a.x * dt * 11;
    if (this.dial < 0.5) this.dial += 38;
    if (this.dial >= 38.5) this.dial -= 38;
    const n = Math.max(1, Math.min(38, Math.round(this.dial)));
    if (n !== was) h.audio.playOneShot('sfx_dipswitch', { volume: 0.2, rate: 1.4 });
    this.set.dialFace.rotation.z = (this.dial / 38) * Math.PI * 2;
    const done = this.combo.map((c, i) => (i < this.dialed ? String(c) : '––')).join('  ');
    this.stamp = `◄ ${String(n).padStart(2, '0')} ►     ${done}`;
    if (h.press('KeyE')) h.act(`dial:${this.dialed}:${n}`);
    if (a.y < -0.5 || !this.alive || this.dialed >= 3) this.stopDial();
  }

  // -------------------------------------------------------------------------------------------------- flying the camera

  private startFlying(): void {
    const p = this.host.player;
    this.flying = true;
    this.locked = true;
    this.before = { yaw: p.yaw, pitch: p.pitch };
    p.yaw = this.eye.yaw;
    p.pitch = this.eye.pitch;
    this.host.rig.setEquipped(false);
    this.host.press('KeyE');
    this.host.glitch(0.6);
    this.host.audio.playOneShot('sfx_static_burst', { volume: 0.2, maxDuration: 0.3 });
    this.say('yellow_eye_fly', true);
  }

  private stopFlying(): void {
    if (!this.flying) return;
    const p = this.host.player;
    this.flying = false;
    this.locked = this.dialing;
    p.yaw = this.before.yaw;
    p.pitch = this.before.pitch;
    this.eye.setModelHidden(false);
    if (this.alive) this.host.rig.setEquipped(true);
    this.host.glitch(0.5);
    this.stamp = null;
  }

  private updateFlying(dt: number): void {
    const h = this.host;
    const p = h.player;
    const a = h.axis();
    const g = this.eye.group.position;
    p.pitch = THREE.MathUtils.clamp(p.pitch, -1.4, 0.15);
    const s = Math.sin(p.yaw);
    const c = Math.cos(p.yaw);
    const v = 5.6 * dt;
    g.x = THREE.MathUtils.clamp(g.x + (-s * a.y + c * a.x) * v, X0 + 0.5, -X0 - 0.5);
    const free = Math.abs(g.x) < LOBBY.x - 0.5;
    g.z = THREE.MathUtils.clamp(g.z + (-c * a.y - s * a.x) * v, Z0 + 0.6, free ? LOBBY.z - 0.5 : -0.5);
    g.y = 3.3;
    this.eye.yaw = p.yaw;
    this.eye.pitch = p.pitch;
    this.eye.setModelHidden(true);
    h.camera.position.copy(g);
    h.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    h.camera.updateMatrixWorld();
    const held = this.copies.filter((k) => k.mode !== 'off' && this.eye.sees(k.x, 1.2, k.z, this.walls())).length;
    // Nobody is minding the chair
    const behind = this.hymn === 'silent' && this.copies.some((k) => k.mode === 'hunt' && Math.hypot(k.x - p.pos.x, k.z - p.pos.z) < 8);
    this.stamp = behind ? 'SOMEBODY IS BEHIND YOUR CHAIR' : held ? `FEED 01 · HOLDING ${held}` : 'FEED 01';
    if (h.press('KeyE')) h.act(`unpilot:${this.me}`);
  }

  // ---------------------------------------------------------------------------------------------------- the level contract

  public override colliders(): BoxCollider[] {
    const list = this.boxes;
    list.length = 0;
    for (const b of this.walls()) list.push(b);
    for (const b of this.cabWalls[this.floor]) list.push(b);
    if (this.ride || this.cabOpen < 0.72 || (this.floor === 'office' && !this.liftOpen)) list.push(this.cabDoor[this.floor]);
    return list;
  }

  private get liftOpen(): boolean {
    return this.calls >= 3 && this.dark <= 0;
  }

  /** Is there a plate here? A little kinder than the picture. */
  private plate(x: number, z: number): boolean {
    if (z < DOOR_Z + 0.25 || z > PLAT.z0 - 0.2) return true;
    const r = Math.floor((z - DOOR_Z) / ROW);
    const gone = GONE[r];
    if (!gone) return true;
    const e = 0.16;
    const at = (px: number, pz: number): boolean => {
      const g = GONE[Math.floor((pz - DOOR_Z) / ROW)];
      return !g || ![0, 1, 2].some((l) => g.includes(l) && Math.abs(px - laneX(l)) < LANE / 2);
    };
    return at(x, z) || at(x - e, z) || at(x + e, z) || at(x, z - e) || at(x, z + e);
  }

  public override floorAt(x: number, z: number): number {
    const y = FLOORS[this.floor];
    if (this.floor !== 'deck' || Math.abs(x - B_X) < 1) return y;
    return this.plate(x, z) ? y : y - 60;
  }

  public override constrain(_prev: THREE.Vector3, pos: THREE.Vector3): void {
    if (this.floor !== 'deck' || this.falling) return;
    const m = 0.3;
    if (pos.z < PLAT.z0 - 0.05 && !(pos.x > PLAT.x1)) {
      const w = pos.z < DOOR_Z ? CAB.half - 0.35 : LANE * 1.5 - m;
      pos.x = THREE.MathUtils.clamp(pos.x, A_X - w, A_X + w);
      return;
    }
    const inSide = Math.abs(pos.z - SIDE.z) < SIDE.w / 2;
    if (pos.x > PLAT.x1 - m && inSide) {
      pos.x = Math.min(pos.x, SIDE.x1 - m);
      if (pos.x > PLAT.x1 + 0.05) pos.z = THREE.MathUtils.clamp(pos.z, SIDE.z - SIDE.w / 2 + m, SIDE.z + SIDE.w / 2 - m);
      return;
    }
    pos.x = THREE.MathUtils.clamp(pos.x, PLAT.x0 + m, PLAT.x1 - m);
    const home = Math.abs(pos.x - A_X) < LANE * 1.5 - m;
    pos.z = THREE.MathUtils.clamp(pos.z, home ? PLAT.z0 - 1 : PLAT.z0 + m, PLAT.z1 - m);
  }

  public override stand(x: number, z: number): number | null {
    const y = FLOORS[this.floor];
    if (this.floor === 'office') return this.nav.isFree(x, z) ? y : null;
    if (this.floor === 'safe') return this.navSafe.isFree(x, z) ? y : null;
    if (z > PLAT.z0 && z < PLAT.z1 && x > PLAT.x0 && x < PLAT.x1) return y;
    return Math.abs(x - A_X) < 1.2 && z > DOOR_Z && z < PLAT.z0 && this.plate(x, z) ? y : null;
  }

  private aim(cam: THREE.PerspectiveCamera, x: number, y: number, z: number): number {
    cam.getWorldPosition(this.v);
    cam.getWorldDirection(this.v2);
    return new THREE.Vector3(x, y, z).sub(this.v).normalize().dot(this.v2);
  }

  public override photo(cam: THREE.PerspectiveCamera): string | null {
    const y = FLOORS[this.floor];
    if (this.floor === 'deck' && this.stage === 'glass' && this.stageT > 2 && this.aim(cam, GLASS.x, y + 2.4, GLASS.z + 4) > 0.8) return 'photo_self';
    if (this.floor === 'safe' && this.aim(cam, this.auditor.x, y + 1.5, this.auditor.z) > 0.86 && this.clear(cam, this.auditor.x, this.auditor.z)) return 'photo_auditor';
    if (this.copies.some((c) => c.mode !== 'off' && this.aim(cam, c.x, y + 1.3, c.z) > 0.86 && this.clear(cam, c.x, c.z))) return 'photo_mimic';
    const e = this.eye.group.position;
    return this.floor !== 'safe' && !this.eye.dead && this.aim(cam, e.x, e.y, e.z) > 0.9 ? 'yellow_cam' : null;
  }

  private clear(cam: THREE.Camera, x: number, z: number): boolean {
    cam.getWorldPosition(this.v);
    return hasLineOfSight(this.v.x, this.v.z, x, z, FLOORS[this.floor] + 1.3, this.walls(), 0);
  }

  public override fire(cam: THREE.PerspectiveCamera): boolean {
    if (this.ride) return false;
    const y = FLOORS[this.floor];
    let hit = '-';
    let best = 0;
    const test = (id: string, x: number, h: number, z: number, size: number): void => {
      const a = Math.acos(Math.min(1, this.aim(cam, x, h, z)));
      // How far off the middle of it, as a share of how big it looks
      const off = 1 - a / (0.025 + Math.atan(size / Math.max(0.5, this.v.distanceTo(new THREE.Vector3(x, h, z)))));
      if (off > best && (id === 'e' || this.clear(cam, x, z))) {
        best = off;
        hit = id;
      }
    };
    this.copies.forEach((c, i) => c.mode !== 'off' && test(`c${i}`, c.x, y + 1.15, c.z, 0.75));
    if (this.floor === 'safe') test('a', this.auditor.x, y + 1.4, this.auditor.z, 1);
    const e = this.eye.group.position;
    if (this.floor === 'deck' && this.stage === 'glass') test('e', e.x, e.y, e.z, 0.8);
    this.host.act(`shot:${this.me}:${this.host.rig.strange ? 1 : 0}:${hit}`);
    return hit !== '-';
  }

  public override enter(): void {
    this.voices.preload(this.combo.map((n) => `n${String(n).padStart(2, '0')}`));
    if (this.floor === 'office') this.say('yellow_intro');
  }

  // ----------------------------------------------------------------------------------------------- things that happen once

  public override apply(action: string): void {
    const [what, a, b, c] = action.split(':');
    const h = this.host;
    const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    switch (what) {
      case 'answer': {
        if (Number(a) !== this.calls || this.phone < 0) return;
        const from = this.phonePos.clone();
        const n = this.calls;
        this.calls++;
        this.phone = -1;
        h.audio.playOneShot('sfx_clasp', { volume: 0.5, rate: 1.3, position: from, refDistance: 3 });
        this.number(this.combo[n], from, 0.8);
        // What the last one overheard, read back down the line
        const back = this.kept;
        if (back) this.voices.play(back, from, { volume: 1.2, ref: 2.2, muffle: 1900, delay: 2.3 });
        this.kept = null;
        this.line = { pos: from, n, t: 0, from: back ? 2.6 + back.duration : 1.2, talk: 0 };
        const close = h.player.pos.distanceTo(from) < 6;
        if (close) {
          this.later(0.9, () => {
            this.stamp = String(this.combo[n]);
            this.stampT = 5;
          });
        }
        this.later(2.5, () => h.voice.line(`yellow_call_${n + 1}`, true));
        this.later(3.1, () => {
          this.dark = 3.2;
          h.horror.vacuumDrop(0.7);
          h.audio.playOneShot('sfx_slam', { volume: 0.4, rate: 0.45 });
        });
        this.later(4.1, () => {
          h.blackout(0.7);
          h.audio.playOneShot('sfx_creak', { volume: 0.5, rate: 0.5, maxDuration: 1.6 });
          if (h.leads) this.shift();
        });
        break;
      }
      case 'heard': {
        const n = Number(a);
        if (this.heard.has(n)) return;
        this.heard.add(n);
        this.line = null;
        h.audio.playOneShot('sfx_static_burst', { volume: 0.3, lowpassHz: 1700, maxDuration: 0.25, position: this.phonePos.clone(), refDistance: 5 });
        // Long enough for them to have finished the sentence
        this.later(1.6, () => (this.kept = h.said?.(b, 9) ?? this.kept));
        if (h.leads) {
          const [x, z] = c.split(',').map(Number);
          // After the walls have moved
          this.later(5.5, () => this.lureTo(x, z));
        }
        break;
      }
      case 'shift': {
        const s = JSON.parse(action.slice(6)) as { n: number; w: string; p: number; c: CopyState[]; t: number };
        this.calls = s.n;
        this.lay(Maze.decode(s.w));
        this.setPhone(s.p);
        this.tape = s.t;
        this.setHymn('sing');
        this.copies.forEach((k, i) => {
          k.put(0, 0, 0, 'off');
          if (s.c[i]) k.state = s.c[i];
          k.seat = this.deskAt.find((d) => d.cell === cellAt(k.x, k.z)) ?? null;
          k.rest = 6 + i * 4;
        });
        // Whoever is not where the host thought they were
        if (this.alive && !this.nav.isFree(h.player.pos.x, h.player.pos.z) && !this.inCab(h.player.pos)) {
          const i = cellAt(h.player.pos.x, Math.min(h.player.pos.z, -0.1));
          if (h.player.pos.z < 0) h.player.pos.set(cellX(i), 0, cellZ(i));
        }
        h.shake(0.05);
        if (s.n >= 3) {
          this.later(2.4, () => {
            h.audio.playElevatorCue('ding');
            this.say('yellow_lift_open', true);
          });
        }
        break;
      }
      case 'pilot':
        if (this.pilot && this.pilot !== a) return;
        this.pilot = a;
        if (a === this.me && !this.flying) this.startFlying();
        break;
      case 'unpilot':
        if (this.pilot !== a) return;
        this.pilot = '';
        if (a === this.me) this.stopFlying();
        break;
      case 'ride': {
        const to = a as Floor;
        if (this.ride || this.floor === to) return;
        this.stopDial();
        this.stopFlying();
        this.pilot = '';
        this.setHymn('sing');
        h.horror.hymnStop(0.4);
        this.boardT = -1;
        this.copies.forEach((k) => k.put(0, 0, 0, 'off'));
        this.ride = { to, t: 0, dur: to === 'safe' ? 14 : 9 };
        const p = h.player.pos;
        if (!this.inCab(p)) {
          if (this.alive) {
            h.blackout(0.5);
            h.horror.breath(0.3, 1);
          }
          p.set(CAB.x + (Math.random() - 0.5) * 1.6, FLOORS[this.floor], CAB.z + (Math.random() - 0.5) * 1.6);
        }
        this.setAir();
        h.audio.playElevatorCue('ding');
        break;
      }
      case 'dial': {
        const k = Number(a);
        if (k !== this.dialed || this.floor !== 'safe') return;
        const pos = SAFE.clone().setY(SAFE.y + 0.7);
        if (Number(b) === this.combo[k]) {
          this.dialed++;
          h.audio.playOneShot('sfx_clasp', { volume: 0.7, rate: 0.7 + k * 0.1, position: pos, refDistance: 4 });
          if (this.dialed === 3) {
            this.later(0.5, () => h.audio.playOneShot('sfx_creak', { volume: 0.7, rate: 0.7, maxDuration: 1.6, position: pos, refDistance: 5 }));
          }
        } else {
          this.alarm = 5;
          h.audio.playOneShot('sfx_slam', { volume: 0.8, rate: 1.3, position: pos, refDistance: 9 });
          h.shake(0.03);
          this.say('yellow_f54_wrong', true);
        }
        break;
      }
      case 'gun': {
        const first = !this.gunBy;
        this.gunBy = a;
        this.dialed = 3;
        if (this.set.gun) this.set.gun.visible = false;
        if (a === this.me) {
          h.rig.setStrangeGun(true, 6);
          h.rig.setPistolDrawn(true);
        }
        if (!first) return;
        h.audio.playOneShot('sfx_clasp', { volume: 0.6 });
        h.horror.vacuumDrop(0.8);
        h.shake(0.035);
        this.dark = 1.6;
        this.blinkClock = 2;
        if (h.leads) this.ambush();
        h.voice.line('yellow_safe', true);
        this.later(5.5, () => this.floor === 'safe' && this.say('yellow_both', true));
        break;
      }
      case 'shot':
        this.shot(a, b === '1', c);
        break;
      case 'got': {
        // It has what it came for. It goes and sits at your desk.
        const k = this.copies[Number(a)];
        if (!k || !h.leads) return;
        if (this.floor === 'office') {
          const d = this.nearestSteps(this.people().map((p) => p.pos));
          const far = [...this.deskAt].sort((x, y) => d[y.cell] - d[x.cell])[0];
          if (far) this.seat(k, far);
        } else if (this.floor === 'safe') {
          k.mode = 'down';
          k.rest = 7;
        }
        break;
      }
      case 'race':
        this.owners = a ? a.split(',') : [];
        this.stage = 'race';
        this.stageT = 0;
        this.arrived = 0;
        this.blinkClock = 2;
        this.owners.forEach((id, i) => {
          const k = this.copies[i];
          if (!k) return;
          k.put(B_X + (i % 2 ? 0.35 : -0.35), DOOR_Z + 6 - i * 1.6, 0, 'stand');
          k.owner = id;
          k.rest = 1.6;
        });
        h.audio.playOneShot('sfx_creak', { volume: 0.6, rate: 0.6, position: at(B_X, FLOORS.deck, DOOR_Z + 6), refDistance: 8, maxDuration: 1.4 });
        this.later(0.8, () => this.say('yellow_race', true));
        break;
      case 'swap':
        h.horror.stinger(0.9, 1.6);
        if (a === this.me && this.alive && !this.over) this.caught('swap');
        break;
      case 'glass':
        this.stage = 'glass';
        this.stageT = 0;
        this.resetGlass();
        this.copies.forEach((k) => k.put(0, 0, 0, 'off'));
        if (h.player.pos.z < PLAT.z0 || h.player.pos.z > PLAT.z1) this.toPlatform();
        h.horror.eyeLockOn(this.eye.group.position, 1.2);
        break;
    }
  }

  private setPhone(cell: number): void {
    this.phone = cell;
    this.ringT = -2.6;
    const d = this.deskAt.find((k) => k.cell === cell);
    if (!d) return;
    this.phonePos.set(cellX(cell) + d.dx * 0.98 + Math.cos(d.yaw) * 0.48, 0.85, cellZ(cell) + d.dz * 0.98 - Math.sin(d.yaw) * 0.48);
  }

  /** Host: the lights are off, and nobody will ever be sure it was like this before. */
  private shift(): void {
    const ppl = this.people().map((p) => p.pos);
    if (!ppl.length) ppl.push(this.spawnPos);
    const keep = new Set<number>();
    for (const p of ppl) {
      if (p.z > 1.5) continue;
      const i = cellAt(p.x, p.z);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = (i % N) + dx;
          const r = Math.floor(i / N) + dz;
          if (c >= 0 && c < N && r >= 0 && r < N) keep.add(r * N + c);
        }
      }
    }
    this.maze = Maze.make(this.maze, keep);
    this.deskAt = this.maze.desks();
    const phone = this.calls < 3 ? this.pickPhone(ppl) : -1;
    this.phone = phone;
    this.seatCopies(this.staff(this.calls), ppl);
    const c = this.copies.filter((k) => k.mode !== 'off').map((k) => k.state);
    // The first time, they are shown what happens when it stops while they are still thinking about the number
    const t = this.calls === 1 ? 12 : TAPE[this.calls];
    this.host.act(`shift:${JSON.stringify({ n: this.calls, w: this.maze.encode(), p: phone, c, t })}`);
  }

  private shot(who: string, strange: boolean, hit: string): void {
    const h = this.host;
    if (this.floor === 'office' && this.hymn === 'sing' && h.leads) this.tape = Math.min(this.tape, SLOW);
    if (hit[0] === 'c') {
      const k = this.copies[Number(hit.slice(1))];
      if (!k || k.mode === 'off') return;
      h.horror.glassStress(new THREE.Vector3(k.x, FLOORS[this.floor] + 1.2, k.z), 0.4);
      // One of ours only makes it flinch. The other one makes it remember, and it has to sit down.
      if (h.leads) {
        if (strange) {
          k.mode = 'down';
          k.rest = 9;
        } else k.rest = 1.8;
      }
      if (strange && who === this.me) this.say('yellow_shot_copy');
    } else if (hit === 'a') {
      this.auditor.reel = strange ? 4 : 1.2;
      h.horror.auditorScrape(this.auditor.group.position, true);
    } else if (hit === 'e' && this.stage === 'glass' && !this.eye.dead) {
      if (!strange && this.stageT < 13) {
        h.horror.brassRicochet(this.eye.group.position, 1);
        return;
      }
      this.breakOut();
    } else if (this.floor === 'safe') this.alarm = Math.max(this.alarm, 2.5);
  }

  /** The camera goes out. Everything it was looking at can move again. */
  private breakOut(): void {
    const h = this.host;
    const y = FLOORS.deck;
    const g = new THREE.Vector3(GLASS.x, y + 2.4, GLASS.z);
    this.eye.shoot();
    this.stage = 'out';
    this.stageT = 0;
    this.pinned = false;
    this.grace = Math.max(this.grace, 1.6);
    h.horror.eyeShatter(this.eye.group.position, 1.3);
    h.flash(0.7);
    h.glitch(0.8);
    this.set.crack(0.9);
    h.horror.glassStress(g, 1.2);
    this.exitRift.group.visible = true;
    this.blinkClock = 1;
    this.set.lead(1);
    this.later(1.1, () => {
      if (this.stage !== 'out') return;
      this.set.shatter();
      h.horror.eyeShatter(g, 1.5);
      h.audio.playOneShot('sfx_slam', { volume: 1, rate: 0.5, position: g, refDistance: 14 });
      h.shake(0.08);
      h.horror.stinger(1.2, 2);
      this.say('yellow_shot', true);
      if (!h.leads) return;
      const n = Math.min(COPIES, 2 + this.people().length);
      for (let i = 0; i < n; i++) {
        this.copies[i].put(GLASS.x + (i - (n - 1) / 2) * 1.7, GLASS.z + 0.8 + (i % 2), Math.PI, 'stand');
        this.copies[i].rest = 0.35 + i * 0.22;
      }
    });
  }

  private resetGlass(): void {
    this.eye.dead = false;
    this.eye.group.rotation.z = 0;
    this.exitRift.group.visible = false;
    this.set.glassReset();
    const alive = this.roster().length;
    this.set.attendance(alive, Math.max(0, (this.host.playerCount ?? alive) - alive), 614);
  }

  // -------------------------------------------------------------------------------------------------- being caught, and after

  private caught(by: 'copy' | 'auditor' | 'swap' | 'fall' | 'late', i = -1): void {
    if (this.over || !this.alive) return;
    const h = this.host;
    this.over = true;
    if (i >= 0) h.act(`got:${i}`);
    h.horror.stinger(1.15, 1.6);
    h.glitch(0.9);
    h.shake(0.06);
    this.stopDial();
    if (this.flying) {
      this.stopFlying();
      h.act(`unpilot:${this.me}`);
    }
    // The first times it only takes a few minutes of you
    const spare = !h.online && ++this.catches % 3 !== 0;
    if (!spare) {
      h.taken();
      return;
    }
    h.blackout(1.1);
    h.flash(0.2);
    this.restart(true);
    const line = { copy: 'yellow_mimic_caught', auditor: 'yellow_vault_caught', swap: 'yellow_retry', fall: 'yellow_caught', late: 'yellow_retry' }[by];
    h.voice.line(line, true);
  }

  /** Put this floor back to where it can be tried again. `spared` leaves a solo player somewhere else on it. */
  private restart(spared = false): void {
    const h = this.host;
    const p = h.player;
    this.over = false;
    this.leaving = false;
    this.falling = false;
    this.pinned = false;
    this.grace = 3.5;
    this.proximity = 0;
    this.boardT = -1;
    this.alarm = 0;
    this.stopDial();
    this.stopFlying();
    this.pilot = '';
    p.pitch = 0;
    if (this.floor === 'office') {
      const last = cellAt(p.pos.x, Math.min(p.pos.z, -0.1));
      const d = this.maze.steps(last);
      const seats = spared ? this.deskAt.filter((k) => k.cell !== this.phone && d[k.cell] > 4 && d[k.cell] < 14) : [];
      const seat = seats[(Math.random() * seats.length) | 0];
      if (seat) {
        p.pos.set(cellX(seat.cell), 0, cellZ(seat.cell));
        p.yaw = seat.yaw;
      } else {
        p.pos.copy(this.spawnPos);
        p.yaw = 0;
      }
      this.dockEye();
      if (h.leads) {
        this.setHymn('sing');
        this.tape = Math.max(18, TAPE[Math.min(3, this.calls)]);
        this.seatCopies(this.staff(this.calls), [p.pos]);
      }
    } else if (this.floor === 'safe') {
      const armed = this.gunBy !== '';
      p.pos.set(CAB.x + (Math.random() - 0.5), FLOORS.safe, armed ? ARCH.z1 - 2.2 : ARCH.z0 + 1.4);
      p.yaw = armed ? 0 : Math.PI;
      if (this.gunBy === this.me) this.arm();
      if (h.leads) {
        if (armed) this.ambush();
        else this.auditor.put(POST.x, POST.z, Math.PI);
      }
    } else if (this.stage === 'glass' || this.stage === 'out') {
      this.toPlatform();
      if (this.gunBy === this.me) this.arm();
      if (h.leads) h.act('glass');
    } else {
      p.pos.set(A_X + (Math.random() - 0.5), FLOORS.deck, DOOR_Z + 0.5);
      p.yaw = Math.PI;
      this.stage = 'wait';
      this.stageT = 0;
      this.arrived = 0;
      if (this.gunBy === this.me) this.arm();
      if (h.leads) this.copies.forEach((k) => k.put(0, 0, 0, 'off'));
    }
  }

  private arm(): void {
    this.host.rig.setStrangeGun(true, 6);
    this.host.rig.setPistolDrawn(true);
  }

  private toPlatform(): void {
    const i = Math.max(0, this.roster().indexOf(this.me));
    this.host.player.pos.set(GLASS.x + (i - (this.roster().length - 1) / 2) * 1.1, FLOORS.deck, PLAT.z1 - 6.6);
    this.host.player.yaw = Math.PI;
  }

  public override revived(): void {
    this.over = false;
    this.falling = false;
    this.leaving = false;
    this.pinned = false;
    this.grace = 5;
  }

  public override retry(): void {
    this.restart();
  }

  /** Host: it has been waiting for you to have your hands full. */
  private ambush(): void {
    this.auditor.put(CAB.x, ARCH.z0 + 12.2, 0);
    const n = Math.min(4, 1 + this.roster().length);
    const spots: Array<[number, number]> = [[-10.7, 2.6], [10.7, 2.6], [-10.7, 12.2], [10.7, 12.2]];
    this.copies.forEach((k, i) => {
      if (i < n) {
        k.put(CAB.x + spots[i][0], ARCH.z0 + spots[i][1], 0, 'stand');
        k.rest = 3 + i * 1.5;
      } else k.put(0, 0, 0, 'off');
    });
  }

  // ------------------------------------------------------------------------------------------------------- the host's half

  /** Is anybody looking at it? */
  private watched(bit: number): boolean {
    const now = performance.now();
    if (this.myMask & bit) return true;
    for (const id of this.roster()) {
      const s = this.seen.get(id);
      if (id !== this.me && s && now - s.at < 900 && s.m & bit) return true;
    }
    return false;
  }

  private walk(b: Going, tx: number, tz: number, speed: number, dt: number, nav: Nav | null, still = false): boolean {
    b.repath -= dt;
    const d = Math.hypot(tx - b.x, tz - b.z);
    if (!nav || (d < 3 && !still && hasLineOfSight(b.x, b.z, tx, tz, FLOORS[this.floor] + 0.5, this.walls(), 0.34))) {
      b.path = [[tx, tz]];
      b.repath = 0;
    } else if (!b.path || (b.repath <= 0 && !still)) {
      b.path = nav.path(b.x, b.z, tx, tz) ?? [];
      b.repath = 0.4 + Math.random() * 0.25;
    }
    let left = speed * dt;
    while (left > 0 && b.path.length) {
      const [x, z] = b.path[0];
      const l = Math.hypot(x - b.x, z - b.z);
      if (l > 0.01) b.yaw = Math.atan2(x - b.x, z - b.z);
      if (l <= left) {
        b.x = x;
        b.z = z;
        left -= l;
        b.path.shift();
      } else {
        b.x += ((x - b.x) / l) * left;
        b.z += ((z - b.z) / l) * left;
        left = 0;
      }
    }
    return b.path.length === 0;
  }

  private think(dt: number): void {
    const ppl = this.people();
    const pilotLeft = this.pilot && !this.roster().includes(this.pilot);
    if (pilotLeft) this.host.act(`unpilot:${this.pilot}`);
    if (this.gunBy && this.floor !== 'office' && !this.roster().includes(this.gunBy) && ppl.length) this.host.act(`gun:${ppl[0].id}`);
    if (this.floor === 'office') this.runTape(dt, ppl.some((p) => p.run && !this.inCab(p.pos)));
    this.runCopies(dt, ppl);
    if (this.floor === 'safe') this.runAuditor(dt, ppl);
    if (this.floor === 'deck') this.runDeck(dt, ppl);
    else this.runLift(dt, ppl);
  }

  private runTape(dt: number, running: boolean): void {
    if (this.dark > 0 || this.ride) return;
    if (this.hymn === 'silent') {
      // It will not start again while somebody is making that much noise
      if (!running) this.quiet -= dt;
      if (this.quiet > 0) return;
      this.tape = TAPE[Math.min(3, this.calls)] * (0.9 + Math.random() * 0.25);
      this.setHymn('sing');
      return;
    }
    this.tape -= dt * (this.hymn === 'sing' && running ? RUN_COST : 1);
    if (this.hymn === 'sing' && this.tape <= SLOW) this.setHymn('slow');
    if (this.tape <= 0) {
      this.quiet = quietFor(this.calls);
      this.setHymn('silent');
    }
  }

  /** Whoever is nearest goes and stands where the voice was. */
  private lureTo(x: number, z: number): void {
    if (this.floor !== 'office' || this.hymn === 'silent') return;
    const cell = cellAt(x, Math.min(z, -0.1));
    const to = { x: cellX(cell), z: cellZ(cell), t: 9, there: false };
    let best: Copy | null = null;
    for (const c of this.copies) {
      if (c.mode === 'off' || c.mode === 'down') continue;
      if (!best || Math.hypot(c.x - to.x, c.z - to.z) < Math.hypot(best.x - to.x, best.z - to.z)) best = c;
    }
    if (!best) return;
    best.lure = to;
    best.path = null;
    best.repath = 0;
  }

  /** This player's own half: is the telephone still off the hook, and are they talking next to it? */
  private overhear(dt: number): void {
    const l = this.line;
    if (!l) return;
    l.t += dt;
    if (l.t > l.from + 9 || this.ride || !this.alive) {
      this.line = null;
      return;
    }
    const p = this.host.player.pos;
    if (l.t < l.from || !this.host.talking || Math.hypot(p.x - l.pos.x, p.z - l.pos.z) > 6.5) return;
    l.talk += dt;
    if (l.talk < 0.9) return;
    this.line = null;
    this.host.act(`heard:${l.n}:${this.me}:${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  }

  /** On the other walkway, whoever it is calls out in your voice. */
  private callOut(dt: number): void {
    this.copies.forEach((c, i) => {
      if (c.mode === 'off' || c.mode === 'down' || !c.owner) return;
      this.callT[i] = (this.callT[i] ?? 2 + Math.random() * 3) - dt;
      if (this.callT[i] > 0) return;
      this.callT[i] = 4.5 + Math.random() * 4;
      const clip = this.host.clip?.([c.owner]);
      if (clip) this.voices.play(clip, c.group.position.clone().setY(FLOORS.deck + 1.5), { volume: 1.3, ref: 5, muffle: 4200 });
    });
  }

  private runCopies(dt: number, ppl: ReturnType<YellowTestWorld['people']>): void {
    const office = this.floor === 'office';
    const calm = office && this.hymn !== 'silent';
    const nav = office ? this.nav : this.floor === 'safe' ? this.navSafe : null;
    this.copies.forEach((c, i) => {
      if (c.mode === 'off') return;
      if (c.mode === 'down') {
        c.held = false;
        c.rest -= dt;
        if (c.rest <= 0 && this.stage !== 'glass') {
          c.mode = 'stand';
          c.rest = 0.8;
        }
        return;
      }
      if (calm) {
        c.held = false;
        if (c.lure) {
          if (!c.lure.there) {
            c.mode = 'walk';
            c.seat = null;
            c.lure.there = this.walk(c, c.lure.x, c.lure.z, 1.9, dt, nav, true);
            if (c.lure.there) c.mode = 'stand';
            return;
          }
          c.lure.t -= dt;
          if (c.lure.t > 0) return;
          c.lure = null;
        }
        if (c.mode === 'hunt' || c.mode === 'stand') {
          c.mode = 'walk';
          c.seat = null;
        }
        if (c.mode === 'sit') {
          c.rest -= dt;
          if (c.rest > 0) return;
          c.mode = 'walk';
          c.seat = null;
        }
        if (!c.seat) {
          const taken = this.copies.map((k) => k.seat?.cell);
          const free = this.deskAt.filter((d) => d.cell !== this.phone && !taken.includes(d.cell));
          c.seat = free[(Math.random() * free.length) | 0] ?? this.deskAt[0];
          c.path = null;
          c.repath = 0;
        }
        const d = c.seat;
        if (this.walk(c, cellX(d.cell) + d.dx * 0.3, cellZ(d.cell) + d.dz * 0.3, 1.35, dt, nav, true)) this.seat(c, d);
        return;
      }
      c.lure = null;
      if (c.mode === 'sit' || c.mode === 'walk') {
        c.mode = 'stand';
        c.path = null;
        c.rest = 1.1;
      }
      c.rest -= dt;
      if (c.rest > 0) return;
      const h = 1.2 + FLOORS[this.floor];
      const byEye = this.floor !== 'safe' && !this.eye.dead && this.eyeHolds(c.x, h, c.z);
      if (byEye || this.watched(1 << i)) {
        c.held = true;
        c.mode = 'stand';
        c.burst = 0.24;
        return;
      }
      c.held = false;
      c.mode = 'hunt';
      c.burst = Math.max(0, c.burst - dt);
      const rush = c.burst > 0 ? 6 : 0;
      if (this.floor === 'deck' && this.stage === 'race') {
        c.yaw = 0;
        c.z = Math.min(c.z + Math.max(rush * 0.8, 3.75) * dt, PLAT.z0 - 0.4);
        return;
      }
      let best: (typeof ppl)[number] | null = null;
      let bd = 1e9;
      for (const p of ppl) {
        const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z) + (this.inCab(p.pos) ? 4 : 0);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      if (!best || bd < 0.45) return;
      let { x, z } = best.pos;
      let speed = 2.85 + this.calls * 0.22 + (best.run ? 0.8 : 0);
      // Nobody outruns the noise they are making
      if (office && best.run) speed = 5.1;
      if (this.floor === 'safe') speed = 2.6;
      if (this.floor === 'deck') {
        speed = 4.1;
        if (x > PLAT.x1 - 1 && c.x < PLAT.x1 - 0.6 && Math.abs(c.z - SIDE.z) > 0.8) [x, z] = [PLAT.x1 - 0.7, SIDE.z];
      }
      this.walk(c, x, z, Math.max(rush, speed), dt, nav);
    });
    // They do not like standing inside one another
    for (const a of this.copies) {
      for (const b of this.copies) {
        if (a === b || a.mode !== 'hunt' || b.mode === 'off') continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d > 0.001 && d < 0.65) {
          const nx = a.x + ((a.x - b.x) / d) * dt * 1.5;
          const nz = a.z + ((a.z - b.z) / d) * dt * 1.5;
          if (!nav || nav.isFree(nx, nz)) [a.x, a.z] = [nx, nz];
        }
      }
    }
  }

  private eyeHolds(x: number, y: number, z: number): boolean {
    if (this.floor === 'office') return this.eye.sees(x, y, z, this.walls(), PANEL_H);
    if (this.floor === 'deck' && this.stage === 'race') return this.sweep.phase === 2 && Math.hypot(x - this.sweep.x, z - this.sweep.z) < 2.6;
    return false;
  }

  private runAuditor(dt: number, ppl: ReturnType<YellowTestWorld['people']>): void {
    const a = this.auditor;
    this.alarm = Math.max(0, this.alarm - dt);
    if (a.reel > 0) {
      a.moving = a.seen = false;
      return;
    }
    const looking = this.watched(AUDITOR_BIT);
    a.seen = looking || this.alarm > 0;
    if (a.seen) {
      a.seenT += dt;
      a.unseenT = 0;
      let to: THREE.Vector3 | null = null;
      let bd = 1e9;
      const now = performance.now();
      for (const p of ppl) {
        const mask = p.id === this.me ? this.myMask : (this.seen.get(p.id)?.at ?? 0) > now - 900 ? this.seen.get(p.id)!.m : 0;
        const d = p.pos.distanceTo(a.group.position) - (mask & AUDITOR_BIT ? 100 : 0);
        if (d < bd) {
          bd = d;
          to = p.pos;
        }
      }
      a.moving = to !== null;
      if (to) this.walk(a, to.x, to.z, Math.min(3.7, 1.7 + a.seenT * 0.42), dt, this.navSafe);
      return;
    }
    a.seenT = Math.max(0, a.seenT - dt * 0.8);
    a.unseenT += dt;
    const post = this.gunBy ? { x: CAB.x, z: ARCH.z0 + 3 } : POST;
    const home = Math.hypot(a.x - post.x, a.z - post.z) < 0.4;
    a.moving = !home && a.unseenT > 8;
    if (a.moving) this.walk(a, post.x, post.z, 1.35, dt, this.navSafe);
    else if (home) a.yaw = this.gunBy ? 0 : Math.PI;
  }

  /** The lift goes when everybody is in it, or when it is tired of waiting, and then everybody is in it anyway. */
  private runLift(dt: number, ppl: ReturnType<YellowTestWorld['people']>): void {
    const ready = this.floor === 'office' ? this.liftOpen : this.gunBy !== '';
    const inside = ppl.filter((p) => this.inCab(p.pos)).length;
    if (!ready || inside === 0) {
      this.boardT = -1;
      return;
    }
    const all = inside === ppl.length;
    this.boardT = this.boardT < 0 ? WAIT_LIFT : this.boardT - dt;
    if (all) this.boardT = Math.min(this.boardT, 1);
    if (this.boardT <= 0 || (all && this.boardT <= 0.2)) this.host.act(this.floor === 'office' ? 'ride:safe' : 'ride:deck');
  }

  private runDeck(dt: number, ppl: ReturnType<YellowTestWorld['people']>): void {
    const h = this.host;
    if (this.stage === 'wait') {
      if (ppl.some((p) => p.pos.z > DOOR_Z + 2.4)) h.act(`race:${ppl.map((p) => p.id).slice(0, COPIES).join(',')}`);
      return;
    }
    if (this.stage !== 'race') return;
    const there = (p: THREE.Vector3): boolean => p.z > PLAT.z0 + 0.6;
    const done = ppl.filter((p) => there(p.pos)).length;
    this.copies.forEach((c) => {
      if (c.mode === 'off' || c.mode === 'down') return;
      const mine = ppl.find((p) => p.id === c.owner);
      if (!mine) {
        // Whoever it was waiting to be is not coming
        if (!this.roster().includes(c.owner)) c.put(0, 0, 0, 'off');
      } else if (there(mine.pos)) {
        c.mode = 'down';
        c.rest = 999;
      } else if (c.z >= PLAT.z0 - 0.5) {
        h.act(`swap:${c.owner}`);
        c.put(0, 0, 0, 'off');
      }
    });
    if (done > 0) this.arrived += dt;
    if (ppl.length && (done === ppl.length || this.arrived > 35)) h.act('glass');
    this.runSweep(dt, ppl.filter((p) => !there(p.pos)));
  }

  /** The camera takes turns: one of them, then one of you. It says where first. */
  private runSweep(dt: number, ppl: ReturnType<YellowTestWorld['people']>): void {
    const s = this.sweep;
    s.t -= dt;
    if (s.t > 0) return;
    if (s.phase === 0) {
      const runners = this.copies.filter((c) => c.mode === 'hunt' || c.mode === 'stand');
      const you = s.turn++ % 2 === 1;
      if (you && ppl.length) {
        const p = ppl[(Math.random() * ppl.length) | 0];
        [s.x, s.z] = [p.pos.x, Math.min(PLAT.z0 - 1, p.pos.z + (p.run ? 3.6 : 1.8))];
      } else if (runners.length) {
        const c = runners[(Math.random() * runners.length) | 0];
        [s.x, s.z] = [c.x, c.z + (c.held ? 0 : 3.4)];
      } else {
        s.t = 0.5;
        return;
      }
      s.phase = 1;
      s.t = 0.95;
    } else if (s.phase === 1) {
      s.phase = 2;
      s.t = s.x > (A_X + B_X) / 2 ? 2.1 : 2.8;
    } else {
      s.phase = 0;
      s.t = 0.7;
    }
  }

  private tick(): Tick {
    const g = this.eye.group.position;
    const r = (n: number): number => +n.toFixed(2);
    return {
      f: this.floor, h: this.hymn, t: r(this.tape), q: r(this.quiet),
      c: this.copies.map((c) => c.state),
      e: [r(g.x), r(g.y), r(g.z), r(this.eye.yaw), r(this.eye.pitch)],
      a: [r(this.auditor.x), r(this.auditor.z), r(this.auditor.yaw), (this.auditor.moving ? 1 : 0) + (this.auditor.seen ? 2 : 0), r(this.auditor.reel)],
      b: r(this.boardT),
      w: [r(this.sweep.x), r(this.sweep.z), this.sweep.phase],
    };
  }

  private take(t: Tick): void {
    if (t.f !== this.floor || this.ride) return;
    if (this.floor === 'office' && this.dark <= 0) this.setHymn(t.h);
    this.tape = t.t;
    this.quiet = t.q;
    this.copies.forEach((c, i) => {
      const s = t.c[i];
      if (!s) return;
      // What I am looking at does not move, whatever I am told about it
      if (this.myMask & (1 << i) && s[3] % 10 !== 0 && Math.hypot(s[0] - c.x, s[1] - c.z) < 1.6) {
        c.state = [c.x, c.z, c.yaw, s[3]];
        return;
      }
      c.state = s;
    });
    if (this.pilot !== this.me && this.floor !== 'safe') {
      this.eyePos.set(t.e[0], t.e[1], t.e[2]);
      this.eye.yaw = t.e[3];
      this.eye.pitch = t.e[4];
    }
    const a = this.auditor;
    [a.x, a.z, a.yaw] = t.a;
    a.moving = (t.a[3] & 1) > 0;
    a.seen = (t.a[3] & 2) > 0;
    if (t.a[4] > a.reel + 0.5) a.reel = t.a[4];
    this.boardT = t.b;
    [this.sweep.x, this.sweep.z, this.sweep.phase] = t.w;
  }

  public override onStream(from: string, data: unknown): void {
    if (this.host.leads) {
      const r = data as Report;
      this.seen.set(from, { m: r.m, at: performance.now() });
      if (r.e && from === this.pilot && this.floor === 'office') {
        this.eyePos.set(r.e[0], r.e[1], r.e[2]);
        this.eye.yaw = r.e[3];
        this.eye.pitch = r.e[4];
      }
    } else this.take(data as Tick);
  }

  // -------------------------------------------------------------------------------------------------- everybody's own half

  private canSee(x: number, h: number, z: number, wide: number): boolean {
    const cam = this.host.camera;
    this.v.set(x, FLOORS[this.floor] + h, z).project(cam);
    if (this.v.z > 1 || Math.abs(this.v.x) > wide || Math.abs(this.v.y) > 1.15) return false;
    const p = cam.position;
    const d = Math.hypot(x - p.x, z - p.z) || 1;
    const sx = ((z - p.z) / d) * 0.24;
    const sz = ((p.x - x) / d) * 0.24;
    const y = FLOORS[this.floor] + h;
    const w = this.walls();
    return [0, 1, -1].some((k) => hasLineOfSight(p.x, p.z, x + sx * k, z + sz * k, y, w, 0));
  }

  private look(dt: number): void {
    const h = this.host;
    const awake = !this.ride && this.alive && ((this.floor === 'office' && this.hymn === 'silent') || (this.floor === 'safe' && this.gunBy !== '') || (this.floor === 'deck' && this.stage !== 'glass' && this.stage !== 'wait'));
    if (awake) {
      this.blinkClock += dt;
      const on = this.blinkClock % BLINK_EVERY < BLINK && this.blinkClock > BLINK_EVERY;
      if (on && !this.blinking && !this.flying) {
        h.blackout(BLINK);
        this.say('yellow_blink');
      }
      this.blinking = on && !this.flying;
    } else this.blinking = false;

    let m = 0;
    if (this.alive && !this.flying && !this.blinking && !this.ride) {
      this.copies.forEach((c, i) => {
        if (c.mode === 'off') return;
        const g = c.group.position;
        if (this.canSee(g.x, 1.3, g.z, 0.96)) m |= 1 << i;
      });
      const a = this.auditor.group.position;
      // Out of the corner of the eye does not count
      if (this.floor === 'safe' && this.canSee(a.x, 1.6, a.z, 0.62)) m |= AUDITOR_BIT;
    }
    this.myMask = m;
  }

  private touch(): void {
    if (this.over || this.grace > 0 || !this.alive || this.leaving || this.ride) return;
    const p = this.host.player.pos;
    const y = FLOORS[this.floor];
    const near = (x: number, z: number, r: number): boolean =>
      Math.hypot(x - p.x, z - p.z) < r && hasLineOfSight(x, z, p.x, p.z, y + 0.95, this.walls(), 0);
    if (this.floor !== 'deck' || this.stage === 'out') {
      for (let i = 0; i < this.copies.length; i++) {
        const c = this.copies[i];
        if (c.mode !== 'hunt' || c.held || this.myMask & (1 << i)) continue;
        if (near(c.group.position.x, c.group.position.z, 0.95)) return this.caught('copy', i);
      }
    }
    const a = this.auditor.group.position;
    if (this.floor === 'safe' && this.auditor.reel <= 0 && near(a.x, a.z, 1.12)) this.caught('auditor');
  }

  public update(dt: number, elapsed: number): void {
    const h = this.host;
    this.elapsed = elapsed;
    this.age += dt;
    this.speedScale = 1;
    this.grace = Math.max(0, this.grace - dt);
    this.dark = Math.max(0, this.dark - dt);
    this.rift.update(elapsed);
    this.exitRift.update(elapsed);
    if (this.stampT > 0) {
      this.stampT -= dt;
      if (this.stampT <= 0) this.stamp = null;
    }
    if (this.dialing) this.updateDial(dt);
    if (this.flying) this.updateFlying(dt);
    this.look(dt);
    if (this.ride) this.updateRide(dt);
    else if (h.leads) this.think(dt);
    this.updateLift(dt);
    this.moveCast(dt, elapsed);

    this.overhear(dt);
    if (this.floor === 'office') this.updateOffice(dt, elapsed);
    else if (this.floor === 'safe') this.updateSafe(dt, elapsed);
    else this.updateDeck(dt);
    this.touch();
    this.report(dt);
  }

  private report(dt: number): void {
    this.sendT -= dt;
    if (this.sendT > 0 || !this.host.online) return;
    this.sendT = 0.08;
    if (this.host.leads) this.host.stream(this.tick());
    else {
      const r: Report = { m: this.myMask };
      if (this.flying) r.e = this.tick().e;
      this.host.stream(r);
    }
  }

  private moveCast(dt: number, elapsed: number): void {
    const h = this.host;
    const y = FLOORS[this.floor];
    const own = h.leads;
    const eyeP = h.camera.position;
    let nearest = 99;
    for (const c of this.copies) {
      const step = c.frame(dt, elapsed, y, eyeP, own);
      if (c.mode === 'off') continue;
      const d = Math.hypot(c.group.position.x - h.player.pos.x, c.group.position.z - h.player.pos.z);
      if (c.mode === 'hunt' || c.mode === 'stand') nearest = Math.min(nearest, d);
      if (step && d < 22) {
        const hunting = c.mode === 'hunt';
        h.audio.playOneShot('sfx_step_thud', {
          volume: hunting ? 0.55 : 0.16, rate: (hunting ? 0.85 : 0.7) + Math.random() * 0.1, lowpassHz: hunting ? 1500 : 700,
          position: c.group.position.clone(), refDistance: 4, maxDistance: 26,
        });
      }
    }
    const e = this.eye;
    e.hidden = this.floor === 'safe' || Boolean(this.ride);
    if (this.floor === 'office') {
      if (this.pilot && this.pilot !== this.me) e.group.position.lerp(this.eyePos, 1 - Math.exp(-12 * dt));
      e.power = this.dark > 0 ? 0 : 1;
    } else if (this.floor === 'deck' && !e.dead) this.aimEye(dt);
    e.frame(dt, elapsed, y);
    const a = this.auditor;
    a.group.visible = this.floor === 'safe' && !this.ride;
    if (a.group.visible) {
      if (a.frame(dt, elapsed, y, own)) h.horror.auditorScrape(a.group.position, a.seen);
      const d = Math.hypot(a.group.position.x - h.player.pos.x, a.group.position.z - h.player.pos.z);
      if (a.moving) nearest = Math.min(nearest, d);
    }
    this.proximity = THREE.MathUtils.lerp(this.proximity, THREE.MathUtils.clamp(1 - nearest / 15, 0, 1), 1 - Math.exp(-4 * dt));
  }

  private aimEye(dt: number): void {
    const e = this.eye;
    const y = FLOORS.deck;
    const g = e.group.position;
    if (this.stage === 'glass') {
      this.v.set(GLASS.x, y + 2.95, PLAT.z1 - 1.4);
      g.lerp(this.v, 1 - Math.exp(-2.6 * dt));
      const p = this.host.player.pos;
      e.lookAt(p.x, y + 1.2, p.z);
      e.power = 0.5;
      e.beam = 0.12;
      return;
    }
    const s = this.sweep;
    e.beam = 1;
    const z = this.stage === 'wait' ? DOOR_Z + 26 : s.z;
    this.v.set((A_X + B_X) / 2 + 0.6, y + 6.4, z + 4.5);
    g.lerp(this.v, 1 - Math.exp(-2.8 * dt));
    if (this.stage === 'wait') e.lookAt(B_X, y, DOOR_Z + 18 + Math.sin(this.elapsed * 0.5) * 8);
    else e.lookAt(s.x, y + 0.6, s.z);
    e.power = s.phase === 2 ? 1 : s.phase === 1 ? 0.55 + 0.35 * Math.sign(Math.sin(this.elapsed * 34)) : 0.35;
  }

  private updateLift(dt: number): void {
    const p = this.host.player.pos;
    const y = FLOORS[this.floor];
    const s = this.set;
    s.cab.position.y = y;
    if (!this.ride) {
      const near = this.people().some((q) => Math.abs(q.pos.x - CAB.x) < 2.2 && Math.abs(q.pos.z - DOOR_Z) < 3.2);
      const want = near || this.inCab(p) ? 1 : 0;
      const locked = this.floor === 'office' && !this.liftOpen;
      this.cabOpen = THREE.MathUtils.lerp(this.cabOpen, locked ? 0 : want, Math.min(1, dt * 4.5));
    }
    s.cabDoors.forEach((d, i) => (d.position.x = (i ? 1 : -1) * (CAB.half / 2 + this.cabOpen * CAB.half * 0.94)));
    s.shutter.position.y = THREE.MathUtils.clamp(s.shutter.position.y + (this.liftOpen ? dt * 1.4 : -dt), 1.28, 3.86);
    s.shutter.visible = s.shutter.position.y < 3.8;
    this.safeOpen = THREE.MathUtils.clamp(this.safeOpen + (this.dialed >= 3 ? dt * 0.6 : 0), 0, 1);
    if (s.safeDoor) s.safeDoor.rotation.y = Math.PI - this.safeOpen * 1.9;
    s.dialFace.visible = this.safeOpen < 0.05;
  }

  /** What the lift has to say while it is waiting for people. */
  private waiting(): string | null {
    if (this.boardT < 0 || this.boardT > WAIT_LIFT - 0.4 || !this.host.online) return null;
    const n = Math.ceil(this.boardT);
    return this.inCab(this.host.player.pos) ? `WAITING FOR THEM · ${n}` : `THEY ARE LEAVING · ${n}`;
  }

  private updateOffice(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    const quiet = this.hymn === 'silent';
    const want = this.dark > 0 || this.ride ? 0 : quiet ? 0.2 : this.hymn === 'slow' ? 0.4 + 0.4 * Math.abs(Math.sin(elapsed * 9)) : 1;
    this.lit = THREE.MathUtils.lerp(this.lit, want, 1 - Math.exp(-14 * dt));
    const k = this.lit;
    this.set.hallLights.forEach((l, i) => {
      const buzz = i % 9 === 2 && Math.sin(elapsed * 23) * Math.sin(elapsed * 3.1) > 0.5 ? 0.25 : 1;
      l.intensity = (l.userData.base as number) * k * buzz;
    });
    this.set.panelMat.color.setRGB(k, 0.91 * k, 0.66 * k);
    this.hemi.intensity = 0.05 + 0.3 * k;
    if (this.ride) return;

    // The telephone. The line is dead for as long as the tape is
    if (this.phone >= 0 && this.dark <= 0 && !quiet) {
      const t0 = this.ringT;
      this.ringT += dt;
      const beat = this.ringT % 3.4;
      if (this.ringT > 0 && (t0 <= 0 || Math.floor(t0 / 3.4) !== Math.floor(this.ringT / 3.4))) {
        h.audio.playOneShot('sfx_phone', { volume: 1, maxDuration: 2, position: this.phonePos, refDistance: 7, maxDistance: 90 });
      }
      this.set.ring(this.phonePos, this.ringT > 0 ? (beat < 2 ? 0.75 + 0.25 * Math.sin(elapsed * 40) : 0.12) : 0);
    } else this.set.ring(null, 0);

    // The hymn, from whichever speaker is nearest
    if (this.hymn === 'sing' && this.dark <= 0) {
      this.phraseT -= dt;
      if (this.phraseT <= 0) {
        const a = elapsed * 2.4;
        this.phraseT = h.horror.hymn({ pos: new THREE.Vector3(p.pos.x + Math.sin(a) * 4, 3.4, p.pos.z + Math.cos(a) * 4), power: 1.5 }) || 7.75;
      }
    }
    if (!h.leads && this.dark <= 0) {
      if (this.hymn === 'silent') this.quiet = Math.max(0, this.quiet - dt);
      else this.tape = Math.max(0, this.tape - dt);
    }
    this.runT = p.speed > 3.6 && this.hymn === 'sing' ? this.runT + dt : 0;
    if (this.runT > 2.2) this.say('yellow_run', true);
    if (this.calls === 0 && p.pos.distanceTo(STATION) < 3) this.say('yellow_eye');
    if (this.hymn === 'sing' && this.age > 8 && this.copies.some((c, i) => this.myMask & (1 << i) && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 11)) this.say('yellow_desk');

    const lift = this.liftOpen;
    const pulse = lift ? 0.5 + 0.5 * Math.sin(elapsed * 4.2) : 0;
    this.set.beacon.intensity = 34 * pulse;
    this.set.liftSign.color.setHex(0x3a2f1a).lerp(this.tint.setHex(0xffd890), lift ? 0.6 + 0.4 * pulse : 0);
    if (lift && Math.floor(elapsed / 5) !== Math.floor((elapsed - dt) / 5)) {
      h.audio.playOneShot('sfx_clasp', { volume: 0.9, rate: 2.2, position: this.set.beacon.position, refDistance: 9, maxDistance: 90 });
    }

    this.space = 'house';
    this.hush = this.hymn !== 'sing' || this.calls > 0;
    this.dread = THREE.MathUtils.lerp(this.dread, quiet ? 0.55 + this.proximity * 0.45 : this.hymn === 'slow' ? 0.6 : 0.16, 1 - Math.exp(-2 * dt));
    const eyes = this.copies.some((_, i) => this.myMask & (1 << i));
    this.objective = this.flying
      ? 'WASD MOVE IT · E LET GO'
      : this.waiting() ?? (quiet
        ? eyes ? 'HOLD IT STILL' : 'IT MOVES WHEN YOU ARE NOT LOOKING'
        : lift ? 'THE LIFT' : this.phone >= 0 && this.ringT > 0 ? 'ANSWER THE PHONE' : '');
    this.readout = this.dark > 0 ? '' : quiet ? 'TAPE: SILENCE' : `TAPE: HYMN ${Math.max(0, Math.ceil(this.tape))}`;
    this.readoutWarn = quiet || this.tape < 7 || p.speed > 3.6;
  }

  private tint = new THREE.Color();

  private updateSafe(dt: number, elapsed: number): void {
    const h = this.host;
    const p = h.player;
    if (this.ride) return;
    const k = this.dark > 0 ? 0.05 : this.gunBy ? 0.55 + 0.1 * Math.sin(elapsed * 17) * Math.sin(elapsed * 5.3) : 1;
    this.lit = THREE.MathUtils.lerp(this.lit, k, 1 - Math.exp(-9 * dt));
    this.set.archLights.forEach((l) => (l.intensity = (l.userData.base as number) * this.lit * 1.5));
    this.space = 'concrete';
    this.hush = true;
    if (p.pos.z > ARCH.z0 + 1) this.say('yellow_f54');
    if (this.myMask & AUDITOR_BIT) this.later(1.2, () => this.say('yellow_f54_rule', true));
    if (this.auditor.moving && !this.auditor.seen && !this.gunBy) this.say('yellow_f54_back');
    this.dread = THREE.MathUtils.lerp(this.dread, 0.35 + this.proximity * 0.6, 1 - Math.exp(-2 * dt));
    const seen = (this.myMask & AUDITOR_BIT) !== 0;
    this.objective = this.dialing
      ? 'A D TURN IT · E SET · S LEAVE'
      : this.waiting() ?? (this.gunBy ? 'BACK TO THE LIFT' : seen ? 'IT ONLY MOVES WHEN YOU LOOK' : this.dialed >= 3 ? 'THE SAFE' : 'THE SAFE IS BEHIND IT');
    this.readout = 'FL −54';
    this.readoutWarn = this.auditor.moving && this.auditor.seen;
  }

  private updateDeck(dt: number): void {
    const h = this.host;
    const p = h.player;
    if (this.ride) return;
    const y = FLOORS.deck;
    const t0 = this.stageT;
    this.stageT += dt;
    const past = (at: number): boolean => t0 < at && this.stageT >= at;
    this.space = 'chamber';
    this.hush = true;
    this.readout = 'FL −110';
    this.readoutWarn = this.stage !== 'wait';
    const here = p.pos.z > PLAT.z0 + 0.6;

    if (this.stage === 'wait') {
      this.objective = 'THE FAR END';
      this.dread = 0.4;
    } else if (this.stage === 'race') {
      this.callOut(dt);
      const mine = this.copies.find((c) => c.owner === this.me && c.mode !== 'off');
      const mark = (z: number): number => Math.round(THREE.MathUtils.clamp((z - DOOR_Z) / RUN, 0, 1) * 100);
      this.readout = mine && !here ? `YOU ${mark(p.pos.z)} · IT ${mark(mine.group.position.z)}` : 'FL −110';
      this.objective = here ? 'WAIT FOR THEM' : 'LOOK AT IT, OR OUTRUN IT';
      this.dread = 0.75;
      const s = this.sweep;
      const hold = this.alive && !here && s.phase === 2 && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < 2.1;
      if (hold && !this.pinned) {
        h.horror.eyeLockOn(this.eye.group.position, 1);
        h.shake(0.02);
        this.say('yellow_pin', true);
      }
      this.pinned = hold;
      if (hold) this.objective = 'IT IS LOOKING AT YOU';
    } else if (this.stage === 'glass') {
      this.updateGlass(dt, past);
    } else {
      this.objective = 'RUN';
      this.dread = 1;
      if (this.alive && !this.leaving && p.pos.distanceTo(EXIT) < 1.7) {
        this.leaving = true;
        h.leave();
      }
    }
    if (this.pinned) this.speedScale = 0;

    if (p.pos.y < y - 1.2 && !this.falling) {
      this.falling = true;
      h.horror.stinger(1, 1.4);
    }
    if (p.pos.y < y - 12 && this.alive && !this.over) this.caught('fall');
  }

  private updateGlass(dt: number, past: (at: number) => boolean): void {
    const h = this.host;
    const y = FLOORS.deck;
    const g = new THREE.Vector3(GLASS.x, y + 2, GLASS.z);
    const t = this.stageT;
    // It puts them in a row, the way it likes them
    this.pinned = this.alive && t > 1.4;
    if (this.pinned && t < 4.2) {
      const p = h.player;
      const crew = this.roster();
      const k = 1 - Math.exp(-2.4 * dt);
      p.pos.x += (GLASS.x + (Math.max(0, crew.indexOf(this.me)) - (crew.length - 1) / 2) * 1.1 - p.pos.x) * k;
      p.pos.z += (PLAT.z1 - 6.6 - p.pos.z) * k;
      const turn = Math.atan2(Math.sin(Math.PI - p.yaw), Math.cos(Math.PI - p.yaw));
      p.yaw += turn * k;
      p.pitch += (0.1 - p.pitch) * k;
    }
    this.dread = Math.min(1, 0.6 + t * 0.025);
    this.objective = t < 6 ? '' : this.gunBy === this.me || t > 13 ? 'SHOOT IT' : 'IT HAS ALL OF YOU';
    for (let r = 0; r < 4; r++) {
      if (past(1.2 + r * 0.5)) {
        this.set.glassLight(r + 1);
        h.audio.playOneShot('sfx_switch', { volume: 0.6, rate: 1 + r * 0.05, position: g, refDistance: 10 });
      }
      if (past(7.5 + r * 2.4)) {
        this.set.rise(r);
        h.audio.playOneShot('sfx_creak', { volume: 0.55, rate: 0.6 + r * 0.06, maxDuration: 0.8, position: g, refDistance: 10 });
        h.shake(0.012 + r * 0.006);
      }
    }
    if (past(1.6)) this.say('yellow_glass', true);
    if (past(7)) this.say('yellow_glass2', true);
    if (past(5)) {
      if (this.gunBy === this.me && this.alive) {
        if (!h.rig.strange) this.arm();
        h.rig.ammo = Math.max(1, h.rig.ammo);
        h.rig.setPistolDrawn(true);
      }
    }
    if (t > 13 && this.alive && h.rig.ammo < 1) h.rig.ammo = 1;
    for (let i = 0; i < 3; i++) {
      if (past(12 + i * 2.5)) {
        this.set.crack(0.25 + i * 0.25);
        h.horror.occludedKnock(g, 1, true);
        h.shake(0.04);
      }
    }
    if (past(WAIT_GLASS)) this.caught('late');
  }

  // --------------------------------------------------------------------------------------------------------- between floors

  private updateRide(dt: number): void {
    const r = this.ride!;
    const h = this.host;
    const p = h.player;
    const s = this.set;
    const t0 = r.t;
    r.t += dt;
    const past = (at: number): boolean => t0 < at && r.t >= at;
    this.cabOpen = THREE.MathUtils.lerp(this.cabOpen, 0, dt * 4);
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, CAB.x - 1.2, CAB.x + 1.2);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, CAB.z - 1.2, CAB.z + 1.2);
    this.hush = true;
    this.space = 'concrete';
    h.shake(0.0035);
    if (Math.floor(t0 / 1.9) !== Math.floor(r.t / 1.9)) h.audio.playOneShot('sfx_step_thud', { volume: 0.12, rate: 0.5, lowpassHz: 300 });
    const a = r.to === 'safe' ? 115 : -54;
    const b = r.to === 'safe' ? -54 : -110;
    this.readout = `FL ${MIN(Math.round(THREE.MathUtils.lerp(a, b, THREE.MathUtils.smoothstep(r.t, 1.2, r.dur - 1))))}`;
    this.readoutWarn = false;
    this.objective = '';
    // Whoever was lost upstairs is standing in here when the light comes back
    const raise = (): void => {
      if (h.leads && h.online) h.raiseDead?.(new THREE.Vector3(CAB.x, FLOORS[this.floor], CAB.z));
    };

    if (r.to === 'safe') {
      if (past(1.0)) this.say('yellow_ride_1', true);
      if (past(3.8)) {
        h.horror.vacuumDrop(0.75);
        h.horror.elevatorCrowdBreath(new THREE.Vector3(CAB.x, FLOORS.office + 1.5, CAB.z), 6.8);
      }
      if (r.t > 3.8 && r.t < 4.5) s.cabLight.intensity = Math.random() < 0.45 ? 0.18 : 1.6;
      if (r.t >= 4.5 && r.t < 10.4) {
        s.cabLight.color.setHex(0xd8882c);
        s.cabLight.intensity = 0.42 + (Math.sin(r.t * 19) > 0.84 ? 0.24 : -0.14 * (Math.sin(r.t * 31) > 0.7 ? 1 : 0));
        this.dread = 0.85;
        const crew = this.roster().length;
        this.stamp = `OCCUPANCY ${crew + (r.t < 5.8 ? 3 : r.t < 7.4 ? 8 : 14)} · OVERLOAD`;
        s.marks.visible = r.t > 7.2;
      }
      if (past(5.8)) this.say('yellow_ride_2', true);
      if (past(7.8)) h.horror.hymn({ power: 1.55, slow: 0.92, detune: -700 });
      if (past(10.2)) raise();
      if (past(10.4)) {
        h.flash(0.35);
        s.marks.visible = true;
        if (s.ownMark) s.ownMark.visible = true;
        this.stamp = null;
        s.cabLight.color.setHex(0xffe2a0);
        h.horror.stinger(0.55, 1.1);
      }
      if (past(11.1)) this.say('yellow_ride_3', true);
      if (r.t > 10.4) {
        s.cabLight.intensity = 6.5;
        this.dread = 0.45;
      }
    } else {
      if (past(1.0)) this.say('yellow_marks', true);
      if (past(4.8)) h.horror.holdBreath(3);
      if (r.t > 4.8 && r.t < 5.6) s.cabLight.intensity = Math.random() < 0.5 ? 0.22 : 4.5;
      if (past(5.6)) {
        h.blackout(0.45);
        s.marks.visible = false;
        h.horror.breath(-0.4, 1);
        raise();
      }
      if (r.t > 5.6) s.cabLight.intensity = 4;
    }
    if (r.t < r.dur) return;
    this.ride = null;
    this.stamp = null;
    this.arrive(r.to);
    h.audio.playElevatorCue('ding');
    h.audio.playOneShot('sfx_creak', { volume: 0.4, rate: 1.1, maxDuration: 0.7 });
  }

  private arrive(to: Floor): void {
    this.floor = to;
    this.host.player.pos.y = FLOORS[to];
    this.set.cabLight.intensity = 5;
    this.grace = 3;
    this.boardT = -1;
    this.dark = 0;
    this.setAir();
    if (to === 'safe') {
      this.auditor.put(POST.x, POST.z, Math.PI);
    } else if (to === 'deck') {
      this.stage = 'wait';
      this.stageT = 0;
      this.eye.group.position.set((A_X + B_X) / 2, FLOORS.deck + 6.4, DOOR_Z + 26);
      this.eye.dead = false;
      this.set.glassReset();
      this.say('yellow_f110');
      if (this.gunBy === this.me && this.host.rig.ammo < 2) this.host.rig.ammo = 2;
    }
  }

  private setAir(): void {
    const f = this.floor;
    const c = this.tint.setHex(f === 'deck' ? 0x261d09 : f === 'safe' ? 0x171205 : 0x281f08);
    (this.scene.background as THREE.Color).copy(c);
    this.fog.color.copy(c);
    this.fog.density = f === 'deck' ? 0.0135 : f === 'safe' ? 0.036 : 0.03;
    this.hemi.intensity = f === 'deck' ? 0.36 : 0.2;
    this.set.office.visible = f === 'office' && !this.ride;
    this.set.archive.visible = f === 'safe' && !this.ride;
    this.set.deck.visible = f === 'deck' && !this.ride;
  }

  // ------------------------------------------------------------------------------------------------------ somebody coming late

  public getSnapshot(tapeTimeSec: number): YellowWorldSnapshot {
    return {
      ...this.tick(),
      ride: this.ride && { to: this.ride.to, t: this.ride.t },
      calls: this.calls, walls: this.maze.encode(), phone: this.phone, combo: this.combo, pilot: this.pilot, dialed: this.dialed,
      gunBy: this.gunBy, stage: this.stage, stageT: this.stageT, owners: this.owners, tapeTimeSec,
    };
  }

  private same(s: YellowWorldSnapshot): boolean {
    return (
      s.f === this.floor && s.calls === this.calls && s.dialed === this.dialed && s.gunBy === this.gunBy && s.stage === this.stage &&
      s.pilot === this.pilot && s.phone === this.phone && (s.ride?.to ?? '') === (this.ride?.to ?? '') && s.combo.join() === this.combo.join() &&
      (s.f !== 'office' || s.walls === this.maze.encode())
    );
  }

  public applySnapshot(s: YellowWorldSnapshot): void {
    const fresh = this.age < 3;
    if (this.same(s)) {
      this.apart = 0;
      return;
    }
    const now = performance.now();
    if (!fresh) {
      if (!this.apart) this.apart = now;
      if (now - this.apart < 3500) return;
    }
    this.apart = 0;
    const moved = s.f !== this.floor;
    this.combo = s.combo;
    this.calls = s.calls;
    this.dialed = s.dialed;
    this.owners = s.owners;
    if (s.f === 'office' && s.walls !== this.maze.encode()) this.lay(Maze.decode(s.walls));
    if (s.phone !== this.phone || fresh) {
      this.setPhone(s.phone);
      if (!fresh || s.t < TAPE[0] - 4) this.ringT = 0.01;
    }
    if (this.set.gun) this.set.gun.visible = !s.gunBy;
    if (s.gunBy === this.me && this.gunBy !== this.me) this.arm();
    this.gunBy = s.gunBy;
    if (this.flying && s.pilot !== this.me) this.stopFlying();
    this.pilot = s.pilot;
    this.ride = s.ride && { to: s.ride.to, t: s.ride.t, dur: s.ride.to === 'safe' ? 14 : 9 };
    if (moved) this.arrive(s.f);
    else this.setAir();
    const staged = s.stage !== this.stage;
    this.stage = s.stage;
    this.stageT = s.stageT;
    if (staged && s.f === 'deck') {
      if (s.stage === 'glass') this.resetGlass();
      if (s.stage === 'out') {
        this.eye.shoot();
        this.set.shatter();
        this.set.lead(1);
        this.exitRift.group.visible = true;
      }
    }
    this.owners.forEach((id, i) => this.copies[i] && (this.copies[i].owner = id));
    const p = this.host.player.pos;
    if (this.ride) p.set(CAB.x, FLOORS[s.f], CAB.z);
    else if (moved && this.alive) {
      this.grace = 5;
      if (s.f === 'deck' && s.stage !== 'wait') this.toPlatform();
      else p.set(CAB.x, FLOORS[s.f], CAB.z);
      this.host.player.yaw = Math.PI;
    }
    this.take(s);
  }

  public override dispose(): void {
    this.gone = true;
    for (const t of this.timers) window.clearTimeout(t);
    this.voices.dispose();
    super.dispose();
  }
}
