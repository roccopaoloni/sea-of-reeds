import * as THREE from 'three';
import { BoxCollider } from './collision';
import { Interactable } from './interactable';
import { Photograph } from './photoSystem';
import { ReedField } from './reedField';
import { SoloWatcher, WatcherCrowd } from './watchers';

export interface HubVoices {
  say: (id: string, interrupt?: boolean) => void;
  ring: (at: THREE.Vector3) => void;
  pickUp: () => void;
  sting: (power: number) => void;
  blink: (sec: number) => void;
}

const PHONE = new THREE.Vector3(-1.46, 1.5, -2.4);
const CLOCK = new THREE.Vector3(-1.55, 2.28, -2.5);
const BOARD = { x: -2.585, y: 1.68, z: -0.58 };

/**
 * What happens to the Annex while the player is away. Nothing here is ever explained or announced: the room is
 * simply a little less like itself every time they come back to it.
 */
export class HubHaunt {
  public readonly group = new THREE.Group();
  public wrongness = 0;
  private stage = 0;
  private age = 0;
  private ringIn = Infinity;
  private rings = 0;
  private answered = false;
  private prints: Array<{ mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; maps: THREE.Texture[]; at: number; unseen: number; seen: boolean }> = [];
  private photoSaid = false;
  private clockSaid = false;
  private clockLook = 0;
  private behind = new SoloWatcher('man', 0.5);
  private behindState: 'idle' | 'waiting' | 'there' | 'done' = 'idle';
  private behindAge = 0;
  private line = new WatcherCrowd({ farFadeStart: 20, farFadeEnd: 40 });
  private reeds: ReedField | null = null;
  private dir = new THREE.Vector3();
  private eye = new THREE.Vector3();

  constructor(private voices: HubVoices, interactables: Interactable[], private colliders: BoxCollider[]) {
    this.behind.group.visible = false;
    this.group.add(this.behind.group, this.line.group);
    // Faces to the wall, the way children are made to stand (clear of left furniture collider!)
    const spots: Array<[number, number, number]> = [
      [2.2, 2.15, 0.7], [1.5, 2.3, 0], [0.75, 2.32, 0], [-0.1, 2.3, 0], [-0.9, 2.32, 0], [-1.55, 2.3, 0], [-2.05, 2.28, -0.5],
    ];
    for (const [x, z, yaw] of spots) this.line.add(x, 0, z, yaw, 0.97, 0);
    this.line.turnRate = 0;
    this.line.headLead = 0;
    this.line.build(false);
    this.line.group.visible = false;
    interactables.push({
      id: 'hub_phone', label: 'E · ANSWER', position: new THREE.Vector3(-1.46, 1.48, -2.48),
      size: [0.26, 0.32, 0.16], radius: 1.7,
      enabled: () => this.rings > 0 && !this.answered,
      onInteract: () => {
        this.answered = true;
        this.ringIn = Infinity;
        this.voices.pickUp();
        this.voices.say(['hub_phone', 'hub_phone', 'hub_phone_2', 'hub_phone_3', 'hub_phone_4'][Math.min(4, this.stage)], true);
        this.wrongness += 0.12;
      },
    });
  }

  public reset(stage: number, photos: Photograph[]): void {
    this.stage = stage;
    this.age = 0;
    this.rings = 0;
    this.answered = false;
    // Delay wall-phone ringing until after hub_intro finishes (t > 9.0s)
    this.ringIn = stage >= 1 ? 9.5 : Infinity;
    this.photoSaid = false;
    this.clockSaid = false;
    this.clockLook = 0;
    this.wrongness = stage * 0.045;
    this.behindState = 'idle';
    this.behind.group.visible = false;
    this.line.group.visible = stage >= 4;
    this.line.headLead = 0;
    this.pin(photos);
    this.grow(stage);
  }

  /** It gets in. A few stalks at the foot of the mirror the first time; by the last test it is most of the room. */
  private grow(stage: number): void {
    if (this.reeds) {
      this.group.remove(this.reeds.mesh);
      this.reeds.mesh.geometry.dispose();
      this.reeds.material.dispose();
      this.reeds = null;
    }
    if (stage < 1) return;
    const reach = [0, 0.16, 0.28, 0.44, 0.68][Math.min(4, stage)];
    const keep = Math.max(0.28, 1 - stage * 0.16);
    // Keep Hub reeds muted & dimly lit so they creep out of baseboards in chiaroscuro instead of glowing bright yellow-tan!
    const darkMul = 0.24 * keep + 0.05;
    this.reeds = new ReedField({
      count: [0, 14, 30, 58, 92][Math.min(4, stage)],
      minX: -2.6, maxX: 2.6, minZ: -2.45, maxZ: 2.35,
      heightAt: () => 0,
      stalkHeight: 0.52 + stage * 0.14,
      density: (x, z) => {
        // Hug baseboards, corners, and mirror frame sides — never swallow pedestal, mirror center, spawn, or Stage 4 Watchers!
        if (Math.hypot(x + 1.46, z + 2.3) < 0.75 || (x < -1.5 && Math.abs(z + 0.58) < 1.0)) return 0;
        if (Math.hypot(x + 0.22, z + 1.39) < 0.88) return 0;
        if (Math.abs(x + 0.22) < 0.82 && z < -0.95) return 0;
        if (Math.hypot(x, z - 1.55) < 0.95) return 0;
        if (stage >= 4 && z > 1.82) return 0;
        const wall = Math.min(2.6 - Math.abs(x), 2.35 - z, (z + 2.45) * 0.85);
        const glassFlank = z < -1.4 && Math.abs(x + 0.22) >= 0.82 && Math.abs(x + 0.22) < 1.55 ? 0.35 : 0;
        return wall < reach * 0.78 + glassFlank * 0.45 ? 0.55 + 0.38 * Math.abs(Math.sin(x * 5 + z * 3)) : 0;
      },
      tint: new THREE.Color(0.42 * darkMul, 0.40 * darkMul, 0.28 * darkMul),
      fogColor: new THREE.Color(0x050606),
      fogDensity: 0.045,
    });
    this.reeds.material.uniforms.uWind.value = 0.35;
    this.group.add(this.reeds.mesh);
  }

  /** The player's own pictures, on the evidence board, in a grid with bad tape. */
  private pin(photos: Photograph[]): void {
    for (const p of this.prints) {
      this.group.remove(p.mesh);
      p.maps.forEach((t) => t.dispose());
      p.mat.dispose();
      p.mesh.geometry.dispose();
      p.mesh.children.forEach((ch) => {
        const cm = ch as THREE.Mesh;
        if (cm.isMesh) {
          cm.geometry.dispose();
          if (cm.material instanceof THREE.Material) cm.material.dispose();
        }
      });
    }
    this.prints = [];
    const loader = new THREE.TextureLoader();
    photos.slice(-6).forEach((photo, i) => {
      const maps = photo.prints.map((url) => {
        const t = loader.load(url);
        t.colorSpace = THREE.SRGBColorSpace;
        t.magFilter = t.minFilter = THREE.NearestFilter;
        t.generateMipmaps = false;
        return t;
      });
      const mat = new THREE.MeshLambertMaterial({ map: maps[0], color: 0xb8b2a2 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), mat);
      const card = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.4), new THREE.MeshStandardMaterial({ color: 0xbdb7a4, roughness: 1 }));
      card.position.set(0, -0.03, -0.004);
      mesh.add(card);
      mesh.position.set(BOARD.x + 0.02, BOARD.y + 0.22 - Math.floor(i / 3) * 0.46, BOARD.z + 0.42 - (i % 3) * 0.42);
      mesh.rotation.set(0, Math.PI / 2, ((i * 37) % 7 - 3) * 0.025, 'YXZ');
      this.group.add(mesh);
      this.prints.push({ mesh, mat, maps, at: 0, unseen: 0, seen: false });
    });
  }

  /** The disc has been lifted off its plinth. */
  public discTaken(): void {
    if (this.stage >= 2 && this.behindState === 'idle') {
      this.behindState = 'waiting';
      this.behindAge = 0;
    }
  }

  private facing(at: THREE.Vector3): number {
    return at.clone().sub(this.eye).normalize().dot(this.dir);
  }

  public update(dt: number, elapsed: number, camera: THREE.PerspectiveCamera): void {
    this.age += dt;
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.dir);

    this.ringIn -= dt;
    if (this.age > 9.0 && this.ringIn <= 0 && !this.answered) {
      this.rings++;
      this.voices.ring(PHONE);
      this.ringIn = this.rings >= 7 ? Infinity : 4.2;
    }

    if (this.stage >= 2 && !this.clockSaid && this.age > 3.0) {
      this.clockLook = this.facing(CLOCK) > 0.90 ? this.clockLook + dt : 0;
      if (this.clockLook > 0.85) {
        this.clockSaid = true;
        this.voices.say('hub_clock');
      }
    }

    // A print only ever changes when nobody is looking at it
    for (const p of this.prints) {
      const look = this.facing(p.mesh.position) > 0.72;
      if (look) {
        if (p.at > 0 && p.unseen === 0 && !this.photoSaid && this.eye.distanceTo(p.mesh.position) < 2.2) {
          this.photoSaid = true;
          this.voices.say('hub_photos');
        }
        p.seen = true;
        p.unseen = 0;
      } else if (p.seen) {
        p.unseen += dt;
        if (p.unseen > 2.4 && p.at < p.maps.length - 1) {
          p.at++;
          p.mat.map = p.maps[p.at];
          p.mat.needsUpdate = true;
          p.seen = false;
          this.wrongness = Math.min(0.5, this.wrongness + 0.03);
        }
      }
    }

    if (this.reeds) this.reeds.material.uniforms.uTime.value = elapsed;
    if (this.line.group.visible) {
      // They look round together, once, when you pick up the last disc
      this.line.headLead = THREE.MathUtils.lerp(this.line.headLead, this.behindState === 'idle' ? 0 : 1.25, Math.min(1, dt * 0.8));
      this.line.update(this.eye, elapsed);
    }
    this.updateBehind(dt, elapsed);
  }

  private updateBehind(dt: number, elapsed: number): void {
    const b = this.behind;
    this.behindAge += dt;
    if (this.behindState === 'waiting' && this.behindAge > 1.65) {
      const len = Math.hypot(this.dir.x, this.dir.z) || 1;
      const x = THREE.MathUtils.clamp(this.eye.x - (this.dir.x / len) * 1.7, -2.2, 2.2);
      const z = THREE.MathUtils.clamp(this.eye.z - (this.dir.z / len) * 1.7, -1.9, 2.1);
      const blocked = this.colliders.some((c) => x > c.minX - 0.2 && x < c.maxX + 0.2 && z > c.minZ - 0.2 && z < c.maxZ + 0.2);
      if (blocked || Math.hypot(x - this.eye.x, z - this.eye.z) < 1) return;
      b.group.position.set(x, 0, z);
      b.group.visible = true;
      this.behindState = 'there';
      this.behindAge = 0;
      this.voices.say('hub_behind_you', true);
    } else if (this.behindState === 'there') {
      b.face(this.eye, 0.3);
      b.update(elapsed);
      // Test facing toward eye/head height (y = 1.48), NOT boots (y = 0) — looking into its face reliably triggers the scare!
      const seen = this.facing(new THREE.Vector3(b.group.position.x, 1.48, b.group.position.z)) > 0.72;
      if (seen && this.behindAge < 90) {
        this.behindAge = 90;
        this.voices.sting(0.9);
        this.wrongness = Math.min(0.6, this.wrongness + 0.2);
      }
      if (this.behindAge > 90.5 || (this.behindAge > 14 && this.behindAge < 90)) {
        this.voices.blink(0.14);
        b.group.visible = false;
        this.behindState = 'done';
      }
    }
  }
}
