import * as THREE from 'three';
import { UncleanGiantRig } from './horrorModels';

/**
 * Weight for the giant.
 *
 * Its hands go where they are told (the road, a window sill, a man) and the arm works out the rest, so when it
 * comes down to you it is because its elbows bent, and when it moves it is because one hand let go.
 */
export interface ArmGoal {
  wrist: THREE.Vector3;
  /** Which way the elbow is pushed out. */
  pole: THREE.Vector3;
  fingers: THREE.Vector3;
  palm: THREE.Vector3;
  /** < 0 digs in, > 0 lies flat. */
  curl: number;
}

const X = new THREE.Vector3(1, 0, 0);
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const qA = new THREE.Quaternion();
const qB = new THREE.Quaternion();
const vS = new THREE.Vector3();
const vN = new THREE.Vector3();
const vP = new THREE.Vector3();
const vE = new THREE.Vector3();
const vH = new THREE.Vector3();
const vD = new THREE.Vector3();
const bx = new THREE.Vector3();
const by = new THREE.Vector3();
const bz = new THREE.Vector3();

/** Rotation that carries `rest` onto `dir`, keeping the rest hinge (+X) on `hinge`. */
function aim(rest: THREE.Vector3, dir: THREE.Vector3, hinge: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const basis = (m: THREE.Matrix4, d: THREE.Vector3, h: THREE.Vector3): void => {
    bz.copy(d).normalize().negate();
    bx.copy(h).addScaledVector(bz, -h.dot(bz)).normalize();
    by.crossVectors(bz, bx);
    m.makeBasis(bx, by, bz);
  };
  basis(m1, rest, X);
  basis(m2, dir, hinge);
  return out.setFromRotationMatrix(m2.multiply(m1.transpose()));
}

function setWorldQuat(part: THREE.Object3D, world: THREE.Quaternion): void {
  part.parent!.getWorldQuaternion(qB);
  part.quaternion.copy(qB.invert().multiply(world));
  part.updateWorldMatrix(false, false);
}

/** Two bones and a hand. Returns how far short of the goal the arm fell, in metres. */
export function solveArm(rig: UncleanGiantRig, side: 'L' | 'R', goal: ArmGoal): number {
  const upper = side === 'L' ? rig.armLU : rig.armRU;
  const fore = side === 'L' ? rig.armLF : rig.armRF;
  const hand = side === 'L' ? rig.armLH : rig.armRH;
  const fingers = side === 'L' ? rig.armLFingers : rig.armRFingers;
  const thumb = side === 'L' ? rig.armLThumb : rig.armRThumb;
  if (!upper || !fore || !hand) return 0;
  upper.scale.setScalar(1);
  fore.scale.setScalar(1);
  const elbowRest = rig.restPos.get(fore)!;
  const wristRest = rig.restPos.get(hand)!;
  const s = rig.root.scale.x;
  const a = elbowRest.length() * s;
  const b = wristRest.length() * s;
  upper.updateWorldMatrix(true, false);
  vS.setFromMatrixPosition(upper.matrixWorld);
  vN.copy(goal.wrist).sub(vS);
  const want = vN.length();
  const d = THREE.MathUtils.clamp(want, Math.abs(a - b) + 0.05, (a + b) * 0.998);
  vN.normalize();
  vP.copy(goal.pole).addScaledVector(vN, -goal.pole.dot(vN));
  if (vP.lengthSq() < 1e-5) vP.set(0, 1, 0).addScaledVector(vN, -vN.y);
  vP.normalize();
  const cos = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  vE.copy(vN).multiplyScalar(a * cos).addScaledVector(vP, a * Math.sqrt(1 - cos * cos));
  vH.crossVectors(vN, vP).normalize();
  setWorldQuat(upper, aim(elbowRest, vE, vH, qA));
  vD.copy(vN).multiplyScalar(d).sub(vE);
  setWorldQuat(fore, aim(wristRest, vD, vH, qA));
  // Hand: fingers rest along -Z with the palm down
  bz.copy(goal.fingers).normalize().negate();
  by.copy(goal.palm).negate();
  by.addScaledVector(bz, -by.dot(bz)).normalize();
  bx.crossVectors(by, bz);
  setWorldQuat(hand, qA.setFromRotationMatrix(m1.makeBasis(bx, by, bz)));
  if (fingers) fingers.rotation.set(goal.curl, 0, 0);
  if (thumb) thumb.rotation.set(goal.curl * 0.7, 0, 0);
  return Math.max(0, want - d);
}

const headAt = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

/** Turn the neck and head so the face points at `target`. `cant` tips it like something trying to hear. */
export function aimHead(rig: UncleanGiantRig, target: THREE.Vector3, cant: number, neckShare = 0.5, dip = 0): void {
  if (!rig.neck || !rig.head || !rig.torso) return;
  rig.torso.updateWorldMatrix(true, false);
  rig.neck.updateWorldMatrix(false, false);
  headAt.setFromMatrixPosition(rig.neck.matrixWorld);
  m1.lookAt(headAt, target, up);
  const want = new THREE.Quaternion().setFromRotationMatrix(m1).multiply(qA.setFromAxisAngle(vD.set(0, 0, 1), cant));
  rig.torso.getWorldQuaternion(qA);
  const neck = qA.clone().slerp(want, neckShare * (1 - dip));
  // Reaching down with it, rather than holding it up
  setWorldQuat(rig.neck, neck.multiply(qB.setFromAxisAngle(X, -0.85 * dip)));
  setWorldQuat(rig.head, want);
}

/** A point just in front of the teeth. */
export function giantFace(rig: UncleanGiantRig): THREE.Object3D {
  let face = rig.head!.getObjectByName('__face');
  if (!face) {
    face = new THREE.Object3D();
    face.name = '__face';
    face.position.set(0.05, 2.0, -2.78);
    rig.head!.add(face);
  }
  return face;
}

export interface CrawlGoal {
  /** Where the face should be. */
  face: THREE.Vector3;
  /** What it is facing. */
  look: THREE.Vector3;
  yaw: number;
  groundY: number;
  /** Never sit up straighter than this (something is overhead). */
  minLean: number;
  speed: number;
  leanRate: number;
  cant: number;
  /** 0..1: neck stretched down toward the road. */
  dip: number;
  /** Hands never land on these. */
  avoid: THREE.Vector3[];
}

interface Hand {
  pos: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
}

/** Drags itself along the ground on two hands. Everything that touches the road stays where it touched it. */
export class GiantCrawler {
  public readonly base = new THREE.Vector3();
  public lean = 0.5;
  /** Taken over by a script: a hand that is holding something, or somebody. */
  public held: { L: ArmGoal | null; R: ArmGoal | null } = { L: null, R: null };
  private yaw = 0;
  private dip = 0;
  private cant = 0;
  private hands: Record<'L' | 'R', Hand>;
  private last: 'L' | 'R' = 'R';
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private side = new THREE.Vector3();
  private goal: ArmGoal = { wrist: new THREE.Vector3(), pole: new THREE.Vector3(), fingers: new THREE.Vector3(), palm: new THREE.Vector3(0, -1, 0), curl: 0 };

  constructor(private onHandfall: (pos: THREE.Vector3) => void) {
    const hand = (): Hand => ({ pos: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, dur: 0.7 });
    this.hands = { L: hand(), R: hand() };
  }

  public place(x: number, z: number, yaw: number, lean: number): void {
    this.base.set(x, 0, z);
    this.yaw = yaw;
    this.lean = lean;
    this.held.L = this.held.R = null;
    this.axes();
    for (const k of ['L', 'R'] as const) {
      const h = this.hands[k];
      h.pos.copy(this.base).addScaledVector(this.fwd, 17).addScaledVector(this.side, k === 'L' ? -9 : 9);
      h.t = 1;
    }
  }

  public handAt(k: 'L' | 'R'): THREE.Vector3 {
    return this.hands[k].pos;
  }

  /** Bring one hand down here, now. */
  public slam(pos: THREE.Vector3): void {
    this.axes();
    const k = this.tmp.copy(pos).sub(this.base).dot(this.side) < 0 ? 'L' : 'R';
    this.step(k, pos, 0.32);
  }

  private axes(): void {
    this.fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.side.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  private step(k: 'L' | 'R', to: THREE.Vector3, dur: number): void {
    const h = this.hands[k];
    h.from.copy(h.pos);
    h.to.copy(to);
    h.t = 0;
    h.dur = dur;
    this.last = k;
  }

  public update(dt: number, rig: UncleanGiantRig, g: CrawlGoal): void {
    const s = rig.root.scale.x;
    let dy = g.yaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 0.9);
    this.axes();
    this.dip += (g.dip - this.dip) * Math.min(1, dt * 1.6);
    this.cant += (g.cant - this.cant) * Math.min(1, dt * 1.6);

    // Pose the trunk, then see where that left the face
    const pose = (): void => {
      const c = Math.cos(this.lean);
      const sn = Math.sin(this.lean);
      this.base.y = g.groundY + s * (1.5 * c + 2.9 * sn);
      rig.root.rotation.set(0, this.yaw, 0);
      rig.root.position.copy(this.base);
      rig.bodyPivot.position.set(0, 0, 0);
      rig.bodyPivot.rotation.set(0, 0, 0);
      const roll = (this.hands.L.t < 1 ? 1 : 0) - (this.hands.R.t < 1 ? 1 : 0);
      if (rig.torso) {
        rig.torso.rotation.x = -this.lean;
        rig.torso.rotation.z += (roll * 0.07 - rig.torso.rotation.z) * Math.min(1, dt * 4);
        rig.torso.rotation.y += (-roll * 0.09 - rig.torso.rotation.y) * Math.min(1, dt * 4);
      }
      // What it drags behind it lies on the road
      if (rig.viscera) rig.viscera.rotation.set(this.lean - 0.04, Math.sin(this.base.z * 0.3) * 0.2, 0);
      rig.root.updateMatrixWorld(true);
      aimHead(rig, g.look, this.cant, 0.5, this.dip);
    };
    pose();
    const face = giantFace(rig);
    face.getWorldPosition(this.tmp);
    const errY = this.tmp.y - g.face.y;
    this.lean = THREE.MathUtils.clamp(this.lean + THREE.MathUtils.clamp(errY * 0.22, -1, 1) * g.leanRate * dt, Math.max(0.12, g.minLean), 1.42);
    this.tmp.sub(g.face).negate().setY(0);
    const far = this.tmp.length();
    if (far > 0.05) {
      // It moves in heaves: hard while a hand is planted and pulling, hardly at all while one is in the air
      const pull = this.hands.L.t < 1 || this.hands.R.t < 1 ? 0.45 : 1;
      this.base.addScaledVector(this.tmp.normalize(), Math.min(far, g.speed * pull * Math.min(1, far * 0.5) * dt));
    }
    // Its shoulders have to fit between the buildings
    this.base.x = THREE.MathUtils.clamp(this.base.x, -7, 7);
    pose();

    for (const k of ['L', 'R'] as const) {
      const h = this.hands[k];
      const sign = k === 'L' ? -1 : 1;
      const held = this.held[k];
      if (held) {
        h.pos.copy(held.wrist).setY(g.groundY);
        h.t = 1;
        solveArm(rig, k, held);
        continue;
      }
      const reach = s * (9.3 * Math.sin(this.lean) + 7.5);
      const ideal = this.goal.wrist.copy(this.base).setY(g.groundY).addScaledVector(this.fwd, reach).addScaledVector(this.side, sign * s * 8.2);
      if (h.t >= 1) {
        const other = this.hands[k === 'L' ? 'R' : 'L'];
        const off = ideal.distanceTo(h.pos);
        if (off > 4.6 && other.t >= 1 && (this.last !== k || off > 8)) {
          const to = this.tmp.copy(ideal).sub(h.pos).setLength(Math.min(off + 3.4, 15)).add(h.pos);
          for (const p of g.avoid) {
            const dx = to.x - p.x;
            if (Math.abs(to.z - p.z) < 5 && Math.abs(dx) < 4.2) to.x = p.x + (dx >= 0 ? 4.2 : -4.2);
          }
          to.x = THREE.MathUtils.clamp(to.x, -14, 14);
          this.step(k, to, 0.85);
        }
      } else {
        h.t = Math.min(1, h.t + dt / h.dur);
        const e = h.t * h.t * (3 - 2 * h.t);
        h.pos.lerpVectors(h.from, h.to, e);
        if (h.t >= 1) this.onHandfall(h.pos.clone());
      }
      const lift = h.t < 1 ? Math.sin(Math.pow(h.t, 0.75) * Math.PI) : 0;
      this.goal.wrist.copy(h.pos);
      this.goal.wrist.y = g.groundY + s * (2.5 + lift * 5.2);
      this.goal.pole.copy(this.side).multiplyScalar(sign * 0.75).setY(1);
      this.goal.fingers.copy(this.fwd).addScaledVector(this.side, sign * 0.25).setY(-0.12 - lift * 0.35);
      this.goal.palm.set(0, -1, 0);
      this.goal.curl = 0.2 + lift * 0.25;
      solveArm(rig, k, this.goal);
    }
  }
}
