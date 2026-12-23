import { InputManager } from './input';
import { TouchControlsMode } from './settings';

export interface TouchControlsOptions {
  onPause: () => void;
}

/** Decide whether the on-screen touch layer should drive the game. */
export function shouldUseTouchControls(mode: TouchControlsMode): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  const mm = (q: string): boolean => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
  if (mm('(pointer: coarse)')) return true;
  const maxTouch = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  return maxTouch > 0 && mm('(hover: none)');
}

const TOUCH_LOOK_GAIN = 2.2;

/**
 * On-screen mobile control layer: dynamic left-thumb joystick, right-side look drag,
 * and tactile action buttons that synthesize input into InputManager.
 */
export class TouchControls {
  private input: InputManager;
  private opts: TouchControlsOptions;
  private root: HTMLElement;
  private stick: HTMLElement;
  private knob: HTMLElement;
  private cluster: HTMLElement;
  private spectate: HTMLElement;
  private useBtn: HTMLElement;
  private aimBtn: HTMLElement;
  private fireBtn: HTMLElement;
  private gunBtn: HTMLElement;
  private runBtn: HTMLElement;
  private crouchBtn: HTMLElement;
  private micBtn: HTMLElement;

  private active = false;
  private online = false;
  private spectating = false;
  private promptActive = false;
  private aimHeld = false;
  private overrideCanAim: boolean | null = null;
  private overrideCanFire: boolean | null = null;

  private joyPointer: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private lookPointer: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private stickR = 60;
  private moveRadius = 40;

  private micPointer: number | null = null;
  private toggles = { sprint: false, crouch: false };
  private pointerReleases = new Map<number, () => void>();

  constructor(container: HTMLElement, input: InputManager, opts: TouchControlsOptions) {
    this.input = input;
    this.opts = opts;

    const root = document.createElement('div');
    root.id = 'touch-controls';
    root.className = 'hidden';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="tc-joystick" id="tc-stick" aria-hidden="true">
        <div class="tc-stick-ring"></div>
        <div class="tc-stick-knob" id="tc-knob"></div>
        <span class="tc-stick-label">MOVE</span>
      </div>
      <button type="button" class="tc-btn tc-pause" id="tc-pause" aria-label="Pause">PAUSE</button>
      <div class="tc-cluster" id="tc-cluster">
        <div class="tc-row tc-row-minor">
          <button type="button" class="tc-btn tc-small" id="tc-mic" aria-label="Hold to talk">MIC</button>
          <button type="button" class="tc-btn tc-small" id="tc-tug" aria-label="Tug the cable">TUG</button>
          <button type="button" class="tc-btn tc-small" id="tc-run" aria-label="Toggle sprint">RUN</button>
          <button type="button" class="tc-btn tc-small" id="tc-crouch" aria-label="Toggle crouch">CROUCH</button>
          <button type="button" class="tc-btn tc-small" id="tc-lamp" aria-label="Toggle lantern">LAMP</button>
          <button type="button" class="tc-btn tc-small" id="tc-gun" aria-label="Draw or holster revolver">GUN</button>
        </div>
        <div class="tc-row tc-row-major">
          <button type="button" class="tc-btn tc-aim" id="tc-aim" aria-label="Hold to aim or raise camera">AIM</button>
          <button type="button" class="tc-btn tc-use" id="tc-use" aria-label="Use or interact">USE</button>
          <button type="button" class="tc-btn tc-jump" id="tc-jump" aria-label="Jump or brace">JUMP</button>
        </div>
        <div class="tc-row tc-row-fire">
          <button type="button" class="tc-btn tc-fire" id="tc-fire" aria-label="Fire or take photo">FIRE</button>
        </div>
      </div>
      <div class="tc-spectate hidden" id="tc-spectate">
        <button type="button" class="tc-btn tc-small" id="tc-prev" aria-label="Previous target">&#9664; PREV</button>
        <button type="button" class="tc-btn tc-small" id="tc-knock" aria-label="Knock">KNOCK</button>
        <button type="button" class="tc-btn tc-small" id="tc-whisper" aria-label="Whisper to them">WHISPER</button>
        <button type="button" class="tc-btn tc-small" id="tc-next" aria-label="Next target">NEXT &#9654;</button>
      </div>
    `;
    container.appendChild(root);
    this.root = root;
    this.stick = root.querySelector<HTMLElement>('#tc-stick')!;
    this.knob = root.querySelector<HTMLElement>('#tc-knob')!;
    this.cluster = root.querySelector<HTMLElement>('#tc-cluster')!;
    this.spectate = root.querySelector<HTMLElement>('#tc-spectate')!;
    this.useBtn = root.querySelector<HTMLElement>('#tc-use')!;
    this.aimBtn = root.querySelector<HTMLElement>('#tc-aim')!;
    this.fireBtn = root.querySelector<HTMLElement>('#tc-fire')!;
    this.gunBtn = root.querySelector<HTMLElement>('#tc-gun')!;
    this.runBtn = root.querySelector<HTMLElement>('#tc-run')!;
    this.crouchBtn = root.querySelector<HTMLElement>('#tc-crouch')!;
    this.micBtn = root.querySelector<HTMLElement>('#tc-mic')!;

    root.addEventListener('pointerdown', this.onRootPointerDown);
    root.addEventListener('pointermove', this.onRootPointerMove);
    root.addEventListener('pointerup', this.onRootPointerEnd);
    root.addEventListener('pointercancel', this.onRootPointerEnd);
    root.addEventListener('lostpointercapture', this.onRootPointerEnd);
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    const q = (sel: string): HTMLElement => root.querySelector<HTMLElement>(sel)!;

    this.bindButton(q('#tc-pause'), () => {
      this.opts.onPause();
    });
    this.bindButton(q('#tc-use'), () => {
      this.input.setVirtualKey('KeyE', true);
      return () => this.input.setVirtualKey('KeyE', false);
    });
    this.bindButton(q('#tc-tug'), () => {
      this.input.tapVirtual('KeyT');
    });
    this.bindButton(q('#tc-knock'), () => {
      this.input.tapVirtual('KeyE');
    });
    this.bindButton(q('#tc-whisper'), () => {
      this.input.tapVirtual('KeyQ');
    });
    this.bindButton(q('#tc-lamp'), () => {
      this.input.tapVirtual('KeyF');
    });
    this.bindButton(q('#tc-gun'), () => {
      this.input.tapVirtual('KeyR');
    });
    this.bindButton(q('#tc-fire'), () => {
      this.input.clickVirtual();
    });
    this.bindButton(q('#tc-jump'), () => {
      this.input.setVirtualKey('Space', true);
      return () => this.input.setVirtualKey('Space', false);
    });
    this.bindButton(q('#tc-aim'), () => {
      this.aimHeld = true;
      this.input.setVirtualRightMouse(true);
      this.syncContextualButtons();
      return () => {
        this.aimHeld = false;
        this.input.setVirtualRightMouse(false);
        this.syncContextualButtons();
      };
    });
    this.bindButton(q('#tc-mic'), () => {
      this.input.setVirtualKey('KeyV', true);
      return () => this.input.setVirtualKey('KeyV', false);
    });
    this.bindButton(q('#tc-run'), () => {
      this.setToggle('sprint', !this.toggles.sprint);
    });
    this.bindButton(q('#tc-crouch'), () => {
      this.setToggle('crouch', !this.toggles.crouch);
    });
    this.bindButton(q('#tc-prev'), () => {
      this.input.tapVirtual('KeyA');
    });
    this.bindButton(q('#tc-next'), () => {
      this.input.tapVirtual('KeyD');
    });

    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseAll();
    });
    window.addEventListener('resize', () => {
      if (this.active) this.measure();
    });
    this.refreshVisibility();
  }

  /** Show/hide the overlay. Deactivating releases every held touch control. */
  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (!active) {
      this.releaseAll();
      this.root.classList.remove('active', 'looking');
      this.root.classList.add('hidden');
    } else {
      this.root.classList.remove('hidden');
      this.root.classList.add('active');
      this.measure();
      this.refreshVisibility();
    }
  }

  public setSpectating(on: boolean): void {
    if (this.spectating === on) return;
    this.spectating = on;
    if (on) {
      if (this.joyPointer !== null) this.endJoystick();
      if (this.toggles.sprint) this.setToggle('sprint', false);
      if (this.toggles.crouch) this.setToggle('crouch', false);
    }
    this.refreshVisibility();
  }

  public setOnline(on: boolean): void {
    if (this.online === on) return;
    this.online = on;
    if (!on) {
      // Drop any held push-to-talk.
      for (const [id, rel] of Array.from(this.pointerReleases.entries())) {
        if (id === this.micPointer) {
          this.pointerReleases.delete(id);
          rel();
        }
      }
    }
    this.refreshVisibility();
  }

  public setPromptActive(on: boolean): void {
    if (this.promptActive !== on) {
      this.promptActive = on;
      this.useBtn.classList.toggle('hint', on);
    }
    this.syncContextualButtons();
  }

  /** Optional explicit override for contextual AIM / FIRE visibility. */
  public setActionContext(opts: { canAim?: boolean | null; canFire?: boolean | null }): void {
    if (opts.canAim !== undefined) this.overrideCanAim = opts.canAim;
    if (opts.canFire !== undefined) this.overrideCanFire = opts.canFire;
    this.syncContextualButtons();
  }

  private syncContextualButtons(): void {
    const inHub = !!document.querySelector('.hud-layer.hub-mode');
    const gunDrawn = !!document.querySelector('#u-ammo:not(.hidden)');
    const finderUp = !!document.querySelector('.finder:not(.hidden)');
    const showUse = this.promptActive;
    const showAim = this.overrideCanAim !== null ? this.overrideCanAim : !inHub;
    const showFire = this.overrideCanFire !== null ? this.overrideCanFire : gunDrawn || finderUp || this.aimHeld;
    this.useBtn.classList.toggle('hidden', !showUse);
    this.aimBtn.classList.toggle('hidden', !showAim);
    this.gunBtn.classList.toggle('hidden', inHub);
    this.fireBtn.classList.toggle('hidden', !showFire);
    if (showFire) {
      const nextLabel = finderUp || (this.aimHeld && !gunDrawn) ? 'EXPOSE' : 'FIRE';
      if (this.fireBtn.textContent !== nextLabel) this.fireBtn.textContent = nextLabel;
    }
  }

  private refreshVisibility(): void {
    this.cluster.classList.toggle('hidden', this.spectating);
    this.spectate.classList.toggle('hidden', !this.spectating);
    this.stick.classList.toggle('hidden', this.spectating);
    this.micBtn.classList.toggle('hidden', !this.online);
    this.root.querySelector('#tc-tug')?.classList.toggle('hidden', !this.online);
    this.syncContextualButtons();
  }

  /** Viewport & DPI-normalized touch look gain so phones and tablets turn consistently per thumb swipe. */
  private lookGain(): number {
    const shortEdge = Math.max(240, Math.min(window.innerWidth, window.innerHeight));
    const sizeScale = Math.min(1.65, Math.max(0.55, 420 / shortEdge));
    const zoomScale = window.visualViewport?.scale ? Math.min(1.25, Math.max(0.75, 1 / window.visualViewport.scale)) : 1;
    return TOUCH_LOOK_GAIN * sizeScale * zoomScale;
  }

  private measure(): void {
    const w = this.stick.offsetWidth;
    if (w > 0) this.stickR = w / 2;
    const kw = this.knob.offsetWidth;
    const knobR = kw > 0 ? kw / 2 : 20;
    this.moveRadius = Math.max(26, this.stickR - knobR - 3);
  }

  private leftZoneWidth(): number {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return w * (h > w ? 0.5 : 0.42);
  }

  private bindButton(el: HTMLElement, onDown: () => (() => void) | void): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const id = e.pointerId;
      const prev = this.pointerReleases.get(id);
      if (prev) {
        this.pointerReleases.delete(id);
        prev();
      }
      try {
        el.setPointerCapture(id);
      } catch {
        // ignore
      }
      el.classList.add('pressed');
      const cleanup = onDown() ?? (() => {});
      if (el.id === 'tc-mic') this.micPointer = id;
      this.pointerReleases.set(id, () => {
        try {
          el.releasePointerCapture(id);
        } catch {
          // ignore
        }
        el.classList.remove('pressed');
        if (el.id === 'tc-mic' && this.micPointer === id) this.micPointer = null;
        cleanup();
      });
    });
    const end = (e: PointerEvent): void => {
      const rel = this.pointerReleases.get(e.pointerId);
      if (rel) {
        this.pointerReleases.delete(e.pointerId);
        rel();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private setToggle(name: 'sprint' | 'crouch', on: boolean): void {
    this.toggles[name] = on;
    const code = name === 'sprint' ? 'ShiftLeft' : 'KeyC';
    const el = name === 'sprint' ? this.runBtn : this.crouchBtn;
    el.classList.toggle('on', on);
    this.input.setVirtualKey(code, on);
  }

  private onRootPointerDown = (e: PointerEvent): void => {
    if (!this.active) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as Element | null;
    if (target && target.closest('.tc-btn')) return;
    e.preventDefault();

    const x = e.clientX;
    const y = e.clientY;
    if (this.joyPointer === null && x <= this.leftZoneWidth()) {
      this.joyPointer = e.pointerId;
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this.joyOriginX = x;
      this.joyOriginY = y;
      this.anchorJoystick(x, y);
      this.stick.classList.add('active');
      this.setKnob(0, 0);
      this.pointerReleases.set(e.pointerId, () => this.endJoystick());
    } else if (this.lookPointer === null) {
      this.lookPointer = e.pointerId;
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this.lookLastX = x;
      this.lookLastY = y;
      this.root.classList.add('looking');
      this.pointerReleases.set(e.pointerId, () => this.endLook());
    }
  };

  private onRootPointerMove = (e: PointerEvent): void => {
    if (!this.active) return;
    if (e.pointerId === this.joyPointer) {
      e.preventDefault();
      const dx = e.clientX - this.joyOriginX;
      const dy = e.clientY - this.joyOriginY;
      const R = this.moveRadius;
      const dist = Math.hypot(dx, dy);
      const k = dist > R ? R / dist : 1;
      const kx = dx * k;
      const ky = dy * k;
      this.setKnob(kx, ky);
      const nx = kx / R;
      const ny = -ky / R;
      const dead = 0.16;
      const m = Math.hypot(nx, ny);
      if (m <= dead) {
        this.input.setTouchMove(0, 0);
      } else {
        const s = Math.min(1, (m - dead) / (1 - dead));
        this.input.setTouchMove((nx / m) * s, (ny / m) * s);
      }
    } else if (e.pointerId === this.lookPointer) {
      e.preventDefault();
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      if (dx === 0 && dy === 0) return;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      const gain = this.lookGain();
      this.input.pushLookDelta(dx * gain, dy * gain);
    }
  };

  private onRootPointerEnd = (e: PointerEvent): void => {
    const rel = this.pointerReleases.get(e.pointerId);
    if (rel) {
      this.pointerReleases.delete(e.pointerId);
      rel();
    }
  };

  private anchorJoystick(x: number, y: number): void {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const R = this.stickR;
    const margin = 6;
    const ax = Math.min(Math.max(x, R + margin), Math.max(R + margin, W - R - margin));
    const ay = Math.min(Math.max(y, R + margin), Math.max(R + margin, H - R - margin));
    this.stick.style.left = `${ax}px`;
    this.stick.style.top = `${ay}px`;
    this.stick.style.bottom = 'auto';
  }

  private setKnob(x: number, y: number): void {
    this.knob.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  private endJoystick(): void {
    if (this.joyPointer === null) return;
    const id = this.joyPointer;
    this.joyPointer = null;
    try {
      this.root.releasePointerCapture(id);
    } catch {
      // ignore
    }
    this.input.setTouchMove(0, 0);
    this.stick.classList.remove('active');
    this.stick.style.left = '';
    this.stick.style.top = '';
    this.stick.style.bottom = '';
    this.setKnob(0, 0);
  }

  private endLook(): void {
    if (this.lookPointer === null) return;
    const id = this.lookPointer;
    this.lookPointer = null;
    try {
      this.root.releasePointerCapture(id);
    } catch {
      // ignore
    }
    this.root.classList.remove('looking');
  }

  private releaseAll(): void {
    for (const [id, rel] of Array.from(this.pointerReleases.entries())) {
      this.pointerReleases.delete(id);
      try {
        rel();
      } catch {
        // ignore
      }
    }
    if (this.joyPointer !== null) this.endJoystick();
    if (this.lookPointer !== null) this.endLook();
    if (this.toggles.sprint) this.setToggle('sprint', false);
    if (this.toggles.crouch) this.setToggle('crouch', false);
    this.root.classList.remove('looking');
    this.input.releaseTouchInputs();
  }
}
