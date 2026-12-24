import * as THREE from 'three';
import { budgetLights, invalidateLightCache } from '../engine/lightBudget';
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
  private figures: Record<'man' | 'woman' | 'child', SoloWatcher> = {
    man: new SoloWatcher('man', 0.5),
    woman: new SoloWatcher('woman', 0.46),
    child: new SoloWatcher('child', 0.48),
  };
  private bulb = new THREE.PointLight(0xdfe9ff, 0, 34, 1.4);
  private sinceFigure = 0;
  private levelAnomalies = 0;
  private lastStyle = -1;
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
    this.bulb.userData.__cachedAsset = true;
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
    this.sinceFigure = 0;
    this.levelAnomalies = 0;
    this.lastStyle = -1;
    this.spoke.clear();
    this.save();
  }

  public addFilm(n: number): void {
    this.film += n;
  }

  public loadFilm(): void {
    this.film = FILM_PER_TEST;
    this.sinceFigure = 0;
    this.levelAnomalies = 0;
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
    const specialComment = subject.comment?.(camera) ?? null;
    const maxThisLevel = area === 'red' && n < 3 ? 3 : 1;
    const redNeedsNow = area === 'red' && n < 3 && this.film < 3 - n;

    // Make anomalous photos feel genuinely unexpected instead of firing on almost every shot:
    // - Never hijack the very first photo of a fresh run (lets photo_first breathe naturally)
    // - Require at least 2 clean shots between anomalies (unless Red is running low on film for ending evidence)
    // - Cap at 1 anomaly per level (up to 3 in Red if short on evidence)
    // - Usually let special lore subjects (Giant, Crowd, Auditor, Mirror, etc.) stand on their own
    let due = false;
    if (redNeedsNow) {
      due = true;
    } else if (this.photos.length > 0 && this.levelAnomalies < maxThisLevel && this.sinceFigure >= 2) {
      const chance =
        this.sinceFigure === 2 ? 0.18 : this.sinceFigure === 3 ? 0.34 : this.sinceFigure === 4 ? 0.56 : 0.80;
      const suppressForSpecial = specialComment !== null && Math.random() < 0.78;
      due = !suppressForSpecial && Math.random() < chance;
    }

    // Vary distance with jitter so anomalies don't follow a robotic fixed ladder every time
    const baseDist = [15.5, 11.2, 7.0, 4.2, 2.5][Math.min(4, n)];
    const dist = baseDist * (0.84 + Math.random() * 0.36);
    const spot = due ? subject.standAt(camera, dist) : null;
    if (spot) {
      this.sinceFigure = 0;
      this.levelAnomalies++;
    } else {
      this.sinceFigure++;
    }

    camera.getWorldPosition(this.shotCam.position);
    camera.getWorldQuaternion(this.shotCam.quaternion);
    const rig = camera.children.filter((c) => c.visible);
    rig.forEach((c) => (c.visible = false));
    if (this.bulb.parent !== scene) {
      scene.add(this.bulb);
      invalidateLightCache(scene);
    }
    this.bulb.position.copy(this.shotCam.position);
    this.bulb.intensity = 52;

    // Choose a varied staging style so photographic anomalies stay eerie and unpredictable:
    // 0: turned_away -> snaps toward lens on closer print
    // 1: edge_peek -> leans in from the left/right side of frame with harsh head tilt
    // 2: stooped_close -> hunched low staring upward at the flash
    // 3: distant_stalk -> tall still silhouette in the deep flash
    // 4: pair (when evidence >= 2) -> two figures (second lurking half a step behind)
    const stylePool = n >= 2 ? [0, 1, 2, 3, 4] : [0, 1, 2, 3];
    const filteredStyles = stylePool.filter((st) => st !== this.lastStyle);
    const style = filteredStyles[Math.floor(Math.random() * filteredStyles.length)];
    if (spot) this.lastStyle = style;

    // Keep 'man' for the first two evidence beats ("He's wearing one of our harnesses"), then vary cast
    const primaryKind: 'man' | 'woman' | 'child' =
      n < 2 ? 'man' : (['man', 'woman', 'child'] as const)[Math.floor(Math.random() * 3)];
    const primaryFig = this.figures[primaryKind];
    const secondaryKind: 'woman' | 'child' = primaryKind === 'child' ? 'woman' : 'child';
    const secondaryFig = this.figures[secondaryKind];
    const usePair = Boolean(spot) && style === 4;
    const peekSide = Math.random() < 0.5 ? -1 : 1;
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.shotCam.quaternion);
    camRight.y = 0;
    if (camRight.lengthSq() > 1e-4) camRight.normalize();

    const prints: string[] = [];
    const steps = spot ? [1, 0.38] : [1];
    if (spot) {
      scene.add(primaryFig.group);
      if (usePair) scene.add(secondaryFig.group);
    }
    const subtleLeak = !spot && Math.random() < 0.22;
    for (let si = 0; si < steps.length; si++) {
      const s = steps[si];
      if (spot) {
        const f = primaryFig.group.position.copy(spot);
        f.x = THREE.MathUtils.lerp(this.shotCam.position.x, spot.x, s);
        f.z = THREE.MathUtils.lerp(this.shotCam.position.z, spot.z, s);
        if (style === 1 && si === 0) {
          // Off-center peripheral framing on the first print
          const lat = Math.min(1.6, Math.hypot(f.x - this.shotCam.position.x, f.z - this.shotCam.position.z) * 0.2);
          f.x += camRight.x * peekSide * lat;
          f.z += camRight.z * peekSide * lat;
        }
        const flat = Math.hypot(f.x - this.shotCam.position.x, f.z - this.shotCam.position.z);
        if (flat < 0.95) {
          const k = 0.95 / Math.max(0.01, flat);
          f.x = this.shotCam.position.x + (f.x - this.shotCam.position.x) * k;
          f.z = this.shotCam.position.z + (f.z - this.shotCam.position.z) * k;
        }
        primaryFig.group.scale.set(1, style === 2 ? 0.86 : 1, 1);
        const tilt =
          style === 1
            ? peekSide * 0.42
            : style === 2
              ? -0.34
              : (Math.random() < 0.5 ? -1 : 1) * (0.12 + (1 - s) * 0.35);
        primaryFig.face(this.shotCam.position, tilt);
        if (style === 0 && si === 0) {
          // Facing away on the first print, snapped around staring at the lens on the second print
          primaryFig.group.rotation.y += Math.PI;
        }
        if (usePair) {
          const p2 = secondaryFig.group.position.copy(f);
          p2.x += camRight.x * -peekSide * 0.85;
          p2.z += camRight.z * -peekSide * 0.85;
          secondaryFig.group.scale.setScalar(secondaryKind === 'child' ? 0.92 : 1.0);
          secondaryFig.face(this.shotCam.position, -tilt * 0.85);
        }
      }
      const fxMode: 'normal' | 'leak' | 'anomaly' | 'anomaly_close' = spot
        ? si === 0
          ? 'anomaly'
          : 'anomaly_close'
        : subtleLeak
          ? 'leak'
          : 'normal';
      prints.push(this.expose(scene, fxMode));
    }
    primaryFig.group.scale.set(1, 1, 1);
    secondaryFig.group.scale.set(1, 1, 1);
    scene.remove(primaryFig.group);
    if (usePair) scene.remove(secondaryFig.group);
    this.bulb.intensity = 0;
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

    this.remark(photo, specialComment);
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

  private expose(scene: THREE.Scene, fxMode: 'normal' | 'leak' | 'anomaly' | 'anomaly_close' = 'normal'): string {
    const r = this.renderer;
    budgetLights(scene, this.shotCam);
    r.setRenderTarget(this.rt);
    r.render(scene, this.shotCam);
    const px = this.pixelBuf;
    r.readRenderTargetPixels(this.rt, 0, 0, SIZE, SIZE, px);
    r.setRenderTarget(null);

    const img = this.devImg;
    const isAnom = fxMode === 'anomaly' || fxMode === 'anomaly_close';
    const streakX = Math.floor((0.18 + Math.random() * 0.64) * SIZE);
    const tearY = Math.floor((0.25 + Math.random() * 0.5) * SIZE);
    const leakSide = Math.random() < 0.5 ? 0 : 1;

    for (let y = 0; y < SIZE; y++) {
      const tearShift = fxMode === 'anomaly_close' && Math.abs(y - tearY) < 4 ? (y % 2 === 0 ? 3 : -2) : 0;
      for (let x = 0; x < SIZE; x++) {
        const sx = THREE.MathUtils.clamp(x + tearShift, 0, SIZE - 1);
        const s = ((SIZE - 1 - y) * SIZE + sx) * 4;
        const d = (y * SIZE + x) * 4;
        const cx = x / SIZE - 0.5;
        const cy = y / SIZE - 0.5;
        const vig = 1 - (cx * cx + cy * cy) * (isAnom ? 1.48 : 1.15);
        const grain = (Math.random() - 0.5) * (isAnom ? 26 : 18);
        const r0 = Math.sqrt(Math.min(1, (px[s] / 255) * 2.1)) * vig;
        const g0 = Math.sqrt(Math.min(1, (px[s + 1] / 255) * 2.1)) * vig;
        const b0 = Math.sqrt(Math.min(1, (px[s + 2] / 255) * 2.1)) * vig;
        const l = r0 * 0.3 + g0 * 0.59 + b0 * 0.11;
        // Anomalous prints develop colder/desaturated with a faint darkroom chemical streak
        const streak = isAnom && Math.abs(x - streakX) <= 1 ? -14 : 0;
        const edgeDist = leakSide === 0 ? x / SIZE : 1 - x / SIZE;
        const leak = fxMode === 'leak' ? Math.max(0, 1 - edgeDist * 6.5) * 34 : 0;
        if (isAnom) {
          img.data[d] = 16 + (r0 * 0.32 + l * 0.72) * 212 + grain + streak;
          img.data[d + 1] = 20 + (g0 * 0.34 + l * 0.70) * 206 + grain + streak;
          img.data[d + 2] = 26 + (b0 * 0.38 + l * 0.68) * 202 + grain + streak;
        } else {
          img.data[d] = 22 + (r0 * 0.55 + l * 0.5) * 214 + grain + leak;
          img.data[d + 1] = 26 + (g0 * 0.55 + l * 0.46) * 204 + grain + leak * 0.65;
          img.data[d + 2] = 32 + (b0 * 0.5 + l * 0.38) * 186 + grain + leak * 0.25;
        }
        img.data[d + 3] = 255;
      }
    }
    this.devCtx.putImageData(img, 0, 0);
    return this.devCanvas.toDataURL('image/jpeg', 0.72);
  }
}
