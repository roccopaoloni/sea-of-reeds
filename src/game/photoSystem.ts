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
const SIZE = 160;
const FILM_PER_TEST = 8;

/**
 * The 1974 Land Camera. Hold RMB to raise, LMB to expose.
 * The film sees things the player does not: a figure in a harness, creeping closer frame by frame.
 */
export class PhotoSystem {
  public film = FILM_PER_TEST;
  public raised = 0;
  public photos: Photograph[] = [];
  private cooldown = 0;
  private rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.UnsignedByteType });
  // Match FOV 34 to the 62vmin square viewfinder framing at camera zoom FOV 44!
  private shotCam = new THREE.PerspectiveCamera(34, 1, 0.1, 500);
  private figure = new SoloWatcher('man', 0.5);
  private bulb = new THREE.PointLight(0xdfe9ff, 0, 34, 1.4);
  private sinceFigure = 1;
  private finderEl: HTMLDivElement;
  private finderFilmEl: HTMLDivElement;
  private printEl: HTMLDivElement;
  private printTimer = 0;
  private remarkTimer = 0;
  private spoke = new Set<string>();
  private pixelBuf = new Uint8Array(SIZE * SIZE * 4);
  private devCanvas = document.createElement('canvas');
  private devCtx: CanvasRenderingContext2D;
  private devImg: ImageData;
  private lastFinderUp = false;
  private lastFinderReady = false;
  private lastFinderText = '';

  constructor(
    private renderer: THREE.WebGLRenderer,
    private horror: HorrorAudio,
    private voice: RadioVoiceEngine,
    uiRoot: HTMLElement
  ) {
    this.devCanvas.width = this.devCanvas.height = SIZE;
    this.devCtx = this.devCanvas.getContext('2d')!;
    this.devImg = this.devCtx.createImageData(SIZE, SIZE);
    this.finderEl = document.createElement('div');
    this.finderEl.className = 'finder hidden';
    this.finderEl.innerHTML =
      '<div class="finder-frame"><i></i><i></i><i></i><i></i><b></b></div><div class="finder-film"></div>';
    this.finderFilmEl = this.finderEl.querySelector('.finder-film')!;
    this.printEl = document.createElement('div');
    this.printEl.className = 'polaroid hidden';
    this.printEl.innerHTML = '<div class="polaroid-img"><img alt="" /></div><span></span>';
    uiRoot.append(this.finderEl, this.printEl);
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.photos = parsed.filter(
            (p): p is Photograph =>
              p && typeof p.area === 'string' && Array.isArray(p.prints) && p.prints.length > 0 && typeof p.figure === 'boolean'
          );
        }
      }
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
  public update(dt: number, want: boolean, camera: THREE.PerspectiveCamera, baseFov: number, online = false): boolean {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.raised = THREE.MathUtils.clamp(this.raised + (want ? dt * 5.2 : -dt * 6.4), 0, 1);
    const e = this.raised * this.raised * (3 - 2 * this.raised);
    const fov = THREE.MathUtils.lerp(baseFov, 44, e);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const up = this.raised >= 0.55;
    const ready = up && this.cooldown <= 0 && this.film > 0;
    if (up !== this.lastFinderUp) {
      this.lastFinderUp = up;
      this.finderEl.classList.toggle('hidden', !up);
    }
    if (ready !== this.lastFinderReady) {
      this.lastFinderReady = ready;
      this.finderEl.classList.toggle('ready', ready);
    }
    if (up) {
      const txt =
        this.film > 0
          ? ready
            ? `FILM ${String(this.film).padStart(2, '0')} · [LMB] EXPOSE`
            : `FILM ${String(this.film).padStart(2, '0')} · CHARGING`
          : 'FILM EMPTY';
      if (txt !== this.lastFinderText) {
        this.lastFinderText = txt;
        this.finderFilmEl.textContent = txt;
      }
    }
    this.printEl.classList.toggle('mp-shift', online);
    if (this.printTimer > 0) {
      this.printTimer -= dt;
      if (this.printTimer <= 0) this.printEl.classList.add('hidden');
    }
    return this.raised > 0.32;
  }

  public hide(camera?: THREE.PerspectiveCamera, baseFov?: number): void {
    this.raised = 0;
    this.lastFinderUp = false;
    this.lastFinderReady = false;
    this.finderEl.classList.add('hidden');
    this.finderEl.classList.remove('ready');
    this.printEl.classList.add('hidden');
    this.printTimer = 0;
    if (this.remarkTimer) {
      window.clearTimeout(this.remarkTimer);
      this.remarkTimer = 0;
    }
    if (camera && baseFov !== undefined && Math.abs(camera.fov - baseFov) > 0.01) {
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }
  }

  /** Take the picture. Returns false when the shutter is not cocked. */
  public shoot(scene: THREE.Scene, camera: THREE.PerspectiveCamera, area: string, subject: PhotoSubject): boolean {
    if (this.raised < 0.55 || this.cooldown > 0) return false;
    if (this.film <= 0) return false;
    this.film--;
    this.cooldown = 2.2;
    this.horror.cameraShot();

    const n = this.evidence;
    const dist = [15.5, 10.0, 6.2, 3.6, 2.2][Math.min(4, n)];
    const due = this.sinceFigure >= 1 || Math.random() < 0.48;
    const spot = due ? subject.standAt(camera, dist) : null;
    this.sinceFigure = spot ? 0 : this.sinceFigure + 1;

    camera.getWorldPosition(this.shotCam.position);
    camera.getWorldQuaternion(this.shotCam.quaternion);
    const rig = camera.children.filter((c) => c.visible);
    rig.forEach((c) => (c.visible = false));
    this.bulb.position.copy(this.shotCam.position);
    this.bulb.intensity = 52;
    scene.add(this.bulb);

    const prints: string[] = [];
    const steps = spot ? [1, 0.36] : [1];
    if (spot) scene.add(this.figure.group);
    for (const s of steps) {
      if (spot) {
        const f = this.figure.group.position.copy(spot);
        f.x = THREE.MathUtils.lerp(this.shotCam.position.x, spot.x, s);
        f.z = THREE.MathUtils.lerp(this.shotCam.position.z, spot.z, s);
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
    this.printEl.querySelector('span')!.textContent = `${area.toUpperCase()} · #${String(FILM_PER_TEST - this.film).padStart(2, '0')}`;
    this.printEl.classList.remove('hidden');
    // Re-trigger BOTH eject and develop animations cleanly on consecutive shots
    this.printEl.style.animation = 'none';
    img.style.animation = 'none';
    void this.printEl.offsetWidth;
    this.printEl.style.animation = '';
    img.style.animation = '';
    this.printTimer = 6.5;

    this.remark(photo, subject.comment?.(camera) ?? null);
    return true;
  }

  private remark(photo: Photograph, special: string | null): void {
    let id: string | null = null;
    if (photo.figure) id = ['photo_figure', 'photo_figure_2', 'photo_figure_3', 'photo_figure_4'][Math.min(3, this.evidence - 1)];
    else if (special) id = special;
    else if (this.photos.length === 1) id = 'photo_first';
    else if (this.film === 0) id = 'photo_film_out';
    else if (this.photos.length >= 2) id = 'photo_nothing';
    if (!id || this.spoke.has(id)) return;
    this.spoke.add(id);
    const say = id;
    if (this.remarkTimer) window.clearTimeout(this.remarkTimer);
    this.remarkTimer = window.setTimeout(() => {
      this.remarkTimer = 0;
      if (!this.voice.busy) this.voice.line(say);
    }, 3100);
  }

  private expose(scene: THREE.Scene): string {
    const r = this.renderer;
    budgetLights(scene, this.shotCam);
    r.setRenderTarget(this.rt);
    r.render(scene, this.shotCam);
    const px = this.pixelBuf;
    r.readRenderTargetPixels(this.rt, 0, 0, SIZE, SIZE, px);
    r.setRenderTarget(null);

    const img = this.devImg;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const s = ((SIZE - 1 - y) * SIZE + x) * 4;
        const d = (y * SIZE + x) * 4;
        const cx = x / SIZE - 0.5;
        const cy = y / SIZE - 0.5;
        const vig = 1 - (cx * cx + cy * cy) * 1.15;
        const grain = (Math.random() - 0.5) * 18;
        const r0 = Math.sqrt(Math.min(1, (px[s] / 255) * 2.1)) * vig;
        const g0 = Math.sqrt(Math.min(1, (px[s + 1] / 255) * 2.1)) * vig;
        const b0 = Math.sqrt(Math.min(1, (px[s + 2] / 255) * 2.1)) * vig;
        const l = r0 * 0.3 + g0 * 0.59 + b0 * 0.11;
        img.data[d] = 22 + (r0 * 0.55 + l * 0.5) * 214 + grain;
        img.data[d + 1] = 26 + (g0 * 0.55 + l * 0.46) * 204 + grain;
        img.data[d + 2] = 32 + (b0 * 0.5 + l * 0.38) * 186 + grain;
        img.data[d + 3] = 255;
      }
    }
    this.devCtx.putImageData(img, 0, 0);
    return this.devCanvas.toDataURL('image/jpeg', 0.72);
  }
}
