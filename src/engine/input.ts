export class InputManager {
  private keys: Set<string> = new Set();
  private justPressed: Set<string> = new Set();
  private mouseDX = 0;
  private mouseDY = 0;
  private lastAbsDX = 0;
  private lastAbsDY = 0;
  private ignoreMouseUntil = 0;
  public rightMouseDown = false;
  public leftMouseJustClicked = false;
  public isPointerLocked = false;
  /** True while the on-screen mobile control layer drives the player (no pointer lock needed). */
  public touchMode = false;
  /** Analog thumbstick axes from the touch overlay: x = strafe right, y = forward. */
  public touchMoveX = 0;
  public touchMoveY = 0;
  /** When true (active game session), intercepts accidental tab-close / reload shortcuts like Ctrl+W / Ctrl+Shift+W. */
  public guardUnload = false;
  private vKeys: Set<string> = new Set();
  private vPresses: Set<string> = new Set();
  private targetEl: HTMLElement;
  private lockListeners: Set<(locked: boolean) => void> = new Set();

  constructor(targetEl: HTMLElement) {
    this.targetEl = targetEl;

    const BLOCKED_MOD_CODES = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'KeyR', 'KeyQ', 'KeyC', 'KeyT', 'KeyN',
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
    ]);

    window.addEventListener('keydown', (e) => {
      const isFormControl =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement;
      if (e.code !== 'Escape' && isFormControl) return;

      if (!this.keys.has(e.code)) {
        this.justPressed.add(e.code);
      }
      this.keys.add(e.code);

      // Only block Tab when pointer-locked so keyboard Tab navigation works in menus/modals!
      if (e.code === 'F5' || (e.code === 'Tab' && this.isPointerLocked)) {
        e.preventDefault();
      } else if (this.isPointerLocked || this.guardUnload) {
        if ((e.ctrlKey || e.metaKey || e.altKey) && BLOCKED_MOD_CODES.has(e.code)) {
          e.preventDefault();
        } else if (this.isPointerLocked && (e.code === 'Space' || e.code.startsWith('Arrow'))) {
          e.preventDefault();
        }
      }
    });

    window.addEventListener('beforeunload', (e) => {
      if (this.guardUnload || this.isPointerLocked) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    document.addEventListener('fullscreenchange', () => {
      const nav = navigator as Navigator & {
        keyboard?: { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };
      };
      if (!nav.keyboard) return;
      if (document.fullscreenElement) {
        nav.keyboard
          .lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyT', 'KeyN', 'ControlLeft', 'ShiftLeft'])
          .catch(() => {});
      } else {
        try {
          nav.keyboard.unlock?.();
        } catch {
          // ignore
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => this.resetAllInput());

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.resetAllInput();
    });

    document.addEventListener('pointerlockchange', () => {
      const nowLocked = document.pointerLockElement === this.targetEl;
      this.isPointerLocked = nowLocked;
      this.clearMouseDelta();
      this.ignoreMouseUntil = performance.now() + 90;
      if (!nowLocked) {
        this.keys.clear();
        this.justPressed.clear();
        this.rightMouseDown = false;
        this.leftMouseJustClicked = false;
      }
      for (const fn of this.lockListeners) fn(this.isPointerLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked) return;
      if (performance.now() < this.ignoreMouseUntil) return;

      const mx = e.movementX;
      const my = e.movementY;
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return;

      const absX = Math.abs(mx);
      const absY = Math.abs(my);
      if (absX > 520 || absY > 520) return;
      if ((absX > 380 && this.lastAbsDX < 14) || (absY > 380 && this.lastAbsDY < 14)) {
        return;
      }

      this.lastAbsDX = this.lastAbsDX * 0.5 + absX * 0.5;
      this.lastAbsDY = this.lastAbsDY * 0.5 + absY * 0.5;

      this.mouseDX += Math.max(-220, Math.min(220, mx));
      this.mouseDY += Math.max(-220, Math.min(220, my));
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isPointerLocked) return;
      if (e.button === 0) this.leftMouseJustClicked = true;
      if (e.button === 2) this.rightMouseDown = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.rightMouseDown = false;
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.isPointerLocked) e.preventDefault();
    });
  }

  public requestPointerLock(): void {
    // Touch play uses a virtual look area instead; pointer lock is unavailable/undesirable there.
    if (this.touchMode) return;
    try {
      const el = this.targetEl as HTMLElement & {
        requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
      };
      const maybePromise = el.requestPointerLock({ unadjustedMovement: true });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          try {
            Promise.resolve(el.requestPointerLock()).catch(() => {});
          } catch {
            // ignore
          }
        });
      }
    } catch {
      try {
        Promise.resolve(this.targetEl.requestPointerLock()).catch(() => {});
      } catch {
        // ignore if user gesture missing
      }
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  public onPointerLockChange(fn: (locked: boolean) => void): () => void {
    this.lockListeners.add(fn);
    return () => this.lockListeners.delete(fn);
  }

  public isDown(code: string): boolean {
    return this.keys.has(code) || this.vKeys.has(code);
  }

  public consumePress(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    if (this.vPresses.has(code)) {
      this.vPresses.delete(code);
      return true;
    }
    return false;
  }

  /** Enables/disables the virtual (touch) input layer. Turning it off releases every virtual control. */
  public setTouchMode(enabled: boolean): void {
    if (this.touchMode === enabled) return;
    this.touchMode = enabled;
    if (!enabled) this.releaseTouchInputs();
    this.clearMouseDelta();
  }

  /** Holds a virtual key (on-screen stick buttons, hold-to-brace). The press edge is queued once. */
  public setVirtualKey(code: string, down: boolean): void {
    if (down) {
      if (!this.vKeys.has(code)) {
        this.vKeys.add(code);
        this.vPresses.add(code);
      }
    } else {
      this.vKeys.delete(code);
    }
  }

  /** Queues a single virtual key press without holding the key down. */
  public tapVirtual(code: string): void {
    this.vPresses.add(code);
  }

  /** Queues a virtual left-click (fire / take photo / advance spectator target). */
  public clickVirtual(): void {
    this.leftMouseJustClicked = true;
  }

  /** Holds/releases the virtual right mouse button (aim / raise camera). */
  public setVirtualRightMouse(down: boolean): void {
    this.rightMouseDown = down;
  }

  /** Feeds accumulated look-drag pixels from the touch overlay into the normal mouse delta path. */
  public pushLookDelta(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.mouseDX += Math.max(-220, Math.min(220, dx));
    this.mouseDY += Math.max(-220, Math.min(220, dy));
  }

  /** Analog thumbstick vector, x = strafe right, y = forward, magnitude clamped to 1. */
  public setTouchMove(x: number, y: number): void {
    const mag = Math.hypot(x, y);
    const scale = mag > 1 ? 1 / mag : 1;
    this.touchMoveX = x * scale;
    this.touchMoveY = y * scale;
  }

  /** Releases every touch-driven key/button but keeps physical keyboard state untouched. */
  public releaseTouchInputs(): void {
    this.vKeys.clear();
    this.vPresses.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.rightMouseDown = false;
    this.leftMouseJustClicked = false;
  }

  private resetAllInput(): void {
    this.keys.clear();
    this.justPressed.clear();
    this.releaseTouchInputs();
    this.clearMouseDelta();
  }

  public consumeLeftClick(): boolean {
    if (this.leftMouseJustClicked) {
      this.leftMouseJustClicked = false;
      return true;
    }
    return false;
  }

  public clearMouseDelta(): void {
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.lastAbsDX = 0;
    this.lastAbsDY = 0;
  }

  public consumeMouseDelta(): { dx: number; dy: number } {
    // Radial clamp preserves diagonal flick direction without distorting angles
    const mag = Math.hypot(this.mouseDX, this.mouseDY);
    const maxMag = 180;
    const scale = mag > maxMag ? maxMag / mag : 1;
    const dx = this.mouseDX * scale;
    const dy = this.mouseDY * scale;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  }

  public endFrame(): void {
    this.justPressed.clear();
    this.vPresses.clear();
    this.leftMouseJustClicked = false;
  }
}
