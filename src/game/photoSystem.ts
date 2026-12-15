import * as THREE from 'three';
import { budgetLights } from '../engine/lightBudget';
import { HorrorAudio } from '../engine/horrorAudio';
import { RadioVoiceEngine } from '../engine/radioVoice';
import { SoloWatcher } from './watchers';

export interface Photograph {
  area: string;
  /** Data URLs of the same shot. Each print has the figure one step nearer than the last. */
  prints: string[];
  /** The thirty-eighth is in this one. */
  figure: boolean;
}

export interface PhotoSubject {
  /** Whether a line of sight from the player to `pos` is clear enough for something to stand there. */
  standAt: (cam: THREE.PerspectiveCamera, distance: number) => THREE.Vector3 | null;
  /** Spoken about this picture instead of the figure, or null. */
  comment?: (cam: THREE.PerspectiveCamera) => string | null;
}

const SAVE_KEY = 'sea_of_reeds_photos_v1';
const SIZE = 192;
const FILM_PER_TEST = 6;

/**
 * The land camera. Hold it up, look through it, take a picture. The film sees things the player does not:
 * a figure in a harness, in every fourth frame or so, and never any further away than last time.
 */
export class PhotoSystem {
  public film = FILM_PER_TEST;
  public raised = 0;
  public photos: Photograph[] = [];
  private cooldown = 0;
  private rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.UnsignedByteType });
  private shotCam = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  private figure = new SoloWatcher('man', 0.5);
  private bulb = new THREE.PointLight(0xdfe9ff, 0, 34, 1.4);
  private sinceFigure = 1;
  private finderEl: HTMLDivElement;
  private printEl: HTMLDivElement;
  private printTimer = 0;
  private spoke = new Set<string>();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private horror: HorrorAudio,
    private voice: RadioVoiceEngine,
    uiRoot: HTMLElement
  ) {
    this.finderEl = document.createElement('div');
    this.finderEl.className = 'finder hidden';
    this.finderEl.innerHTML = '<div class="finder-frame"><i></i><i></i><i></i><i></i><b></b></div><div class="finder-film"></div>';
    this.printEl = document.createElement('div');
    this.printEl.className = 'polaroid hidden';
    this.printEl.innerHTML = '<div class="polaroid-img"><img alt="" /></div><span></span>';
    uiRoot.append(this.finderEl, this.printEl);
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) this.photos = JSON.parse(raw) as Photograph[];
    } catch {
      this.photos = [];
    }
  }

  /** How many photographs prove that somebody followed the subject in. */
  public get evidence(): number {
    return this.photos.filter((p) => p.figure).length;
  }

  public forget(): void {
    this.photos = [];
    this.save();
  }

  public loadFilm(): void {
    this.film = FILM_PER_TEST;
    this.sinceFigure = 1;
  }

  private save(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.photos.slice(-12)));
    } catch {
      // Storage is full or blocked: the pictures last for this session only
    }
  }

  /** Returns true while the camera is up, so the caller can keep the hands out of frame. */
  public update(dt: number, want: boolean, camera: THREE.PerspectiveCamera, baseFov: number): boolean {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.raised = THREE.MathUtils.clamp(this.raised + (want ? dt * 5 : -dt * 6), 0, 1);
    const e = this.raised * this.raised * (3 - 2 * this.raised);
    const fov = THREE.MathUtils.lerp(baseFov, 44, e);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const up = this.raised > 0.6;
    this.finderEl.classList.toggle('hidden', !up);
    this.finderEl.classList.toggle('ready', this.cooldown <= 0 && this.film > 0);
    if (up) this.finderEl.lastElementChild!.textContent = this.film > 0 ? `${this.film}` : 'EMPTY';
    if (this.printTimer > 0) {
      this.printTimer -= dt;
      if (this.printTimer <= 0) this.printEl.classList.add('hidden');
    }
    return this.raised > 0.35;
  }

  public hide(): void {
    this.raised = 0;
    this.finderEl.classList.add('hidden');
    this.printEl.classList.add('hidden');
    this.printTimer = 0;
  }

  /** Take the picture. Returns false when the shutter is not cocked. */
  public shoot(scene: THREE.Scene, camera: THREE.PerspectiveCamera, area: string, subject: PhotoSubject): boolean {
    if (this.raised < 0.8 || this.cooldown > 0) return false;
    if (this.film <= 0) return false;
    this.film--;
    this.cooldown = 2.6;
    this.horror.cameraShot();

    const n = this.evidence;
    const dist = [17, 11, 7, 4.2, 2.6][Math.min(4, n)];
    const due = this.sinceFigure >= 1 || Math.random() < 0.4;
    const spot = due ? subject.standAt(camera, dist) : null;
    this.sinceFigure = spot ? 0 : this.sinceFigure + 1;

    camera.getWorldPosition(this.shotCam.position);
    camera.getWorldQuaternion(this.shotCam.quaternion);
    const rig = camera.children.filter((c) => c.visible);
    rig.forEach((c) => (c.visible = false));
    this.bulb.position.copy(this.shotCam.position);
    this.bulb.intensity = 60;
    scene.add(this.bulb);

    const prints: string[] = [];
    const steps = spot ? [1, 0.72, 0.46, 0.2] : [1];
    if (spot) scene.add(this.figure.group);
    for (const s of steps) {
      if (spot) {
        const f = this.figure.group.position.copy(spot);
        f.x = THREE.MathUtils.lerp(this.shotCam.position.x, spot.x, s);
        f.z = THREE.MathUtils.lerp(this.shotCam.position.z, spot.z, s);
        // Stop short of the lens
        const flat = Math.hypot(f.x - this.shotCam.position.x, f.z - this.shotCam.position.z);
        if (flat < 0.95) {
          const k = 0.95 / Math.max(0.01, flat);
          f.x = this.shotCam.position.x + (f.x - this.shotCam.position.x) * k;
          f.z = this.shotCam.position.z + (f.z - this.shotCam.position.z) * k;
        }
        this.figure.face(this.shotCam.position, 0.1 + (1 - s) * 0.4);
      }
      prints.push(this.expose(scene));
    }
    scene.remove(this.figure.group);
    scene.remove(this.bulb);
    rig.forEach((c) => (c.visible = true));

    const photo: Photograph = { area, prints, figure: !!spot };
    this.photos.push(photo);
    if (this.photos.length > 12) {
      const drop = this.photos.findIndex((p) => !p.figure);
      this.photos.splice(drop >= 0 ? drop : 0, 1);
    }
    this.save();

    const img = this.printEl.querySelector('img')!;
    img.src = prints[0];
    this.printEl.querySelector('span')!.textContent = `${area.toUpperCase()} ${FILM_PER_TEST - this.film}`;
    this.printEl.classList.remove('hidden');
    // Restart the developing animation
    img.style.animation = 'none';
    void img.offsetWidth;
    img.style.animation = '';
    this.printTimer = 7;

    this.remark(photo, subject.comment?.(camera) ?? null);
    return true;
  }

  private remark(photo: Photograph, special: string | null): void {
    let id: string | null = null;
    if (photo.figure) id = ['photo_figure', 'photo_figure_2', 'photo_figure_3', 'photo_figure_4'][Math.min(3, this.evidence - 1)];
    else if (special) id = special;
    else if (this.photos.length === 1) id = 'photo_first';
    else if (this.film === 0) id = 'photo_film_out';
    if (!id || this.spoke.has(id)) return;
    this.spoke.add(id);
    const say = id;
    window.setTimeout(() => {
      if (!this.voice.busy) this.voice.line(say);
    }, 3200);
  }

  private expose(scene: THREE.Scene): string {
    const r = this.renderer;
    budgetLights(scene, this.shotCam);
    r.setRenderTarget(this.rt);
    r.render(scene, this.shotCam);
    const px = new Uint8Array(SIZE * SIZE * 4);
    r.readRenderTargetPixels(this.rt, 0, 0, SIZE, SIZE, px);
    r.setRenderTarget(null);

    const cv = document.createElement('canvas');
    cv.width = cv.height = SIZE;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const s = ((SIZE - 1 - y) * SIZE + x) * 4;
        const d = (y * SIZE + x) * 4;
        const cx = x / SIZE - 0.5;
        const cy = y / SIZE - 0.5;
        const vig = 1 - (cx * cx + cy * cy) * 1.15;
        const grain = (Math.random() - 0.5) * 18;
        // Linear light to a faded instant print: lifted blacks, warm highlights, cyan shadows
        const dev = (v: number): number => Math.pow(Math.min(1, (v / 255) * 2.1), 1 / 2.2);
        const r0 = dev(px[s]) * vig;
        const g0 = dev(px[s + 1]) * vig;
        const b0 = dev(px[s + 2]) * vig;
        const l = r0 * 0.3 + g0 * 0.59 + b0 * 0.11;
        img.data[d] = 22 + (r0 * 0.55 + l * 0.5) * 214 + grain;
        img.data[d + 1] = 26 + (g0 * 0.55 + l * 0.46) * 204 + grain;
        img.data[d + 2] = 32 + (b0 * 0.5 + l * 0.38) * 186 + grain;
        img.data[d + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/jpeg', 0.72);
  }
}
