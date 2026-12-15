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
  private targetEl: HTMLElement;
  private lockListeners: Set<(locked: boolean) => void> = new Set();

  constructor(targetEl: HTMLElement) {
    this.targetEl = targetEl;

    window.addEventListener('keydown', (e) => {
      // Typing into a field is typing, not playing.
      if (e.code !== 'Escape' && e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (!this.keys.has(e.code)) {
        this.justPressed.add(e.code);
      }
      this.keys.add(e.code);
      if (e.code === 'Tab') {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.rightMouseDown = false;
      this.clearMouseDelta();
    });

    document.addEventListener('pointerlockchange', () => {
      const nowLocked = document.pointerLockElement === this.targetEl;
      this.isPointerLocked = nowLocked;
      // Always discard buffered deltas & ignore initial OS cursor-warp spike on lock change
      this.clearMouseDelta();
      this.ignoreMouseUntil = performance.now() + 90;
      if (!nowLocked) {
        this.keys.clear();
        this.rightMouseDown = false;
      }
      for (const fn of this.lockListeners) fn(this.isPointerLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked) return;
      if (performance.now() < this.ignoreMouseUntil) return;

      const mx = e.movementX;
      const my = e.movementY;

      // Guard against Chromium/Windows PointerLock cursor-recenter warp spikes
      // (which fire single-frame movementX/Y of ±400..±1900px, snapping the camera 180°)
      const absX = Math.abs(mx);
      const absY = Math.abs(my);
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
      if (absX > 220 || absY > 220) return;

      // Reject isolated extreme jump spikes when prior movement was calm
      if ((absX > 135 && this.lastAbsDX < 18) || (absY > 135 && this.lastAbsDY < 18)) {
        return;
      }

      this.lastAbsDX = this.lastAbsDX * 0.5 + absX * 0.5;
      this.lastAbsDY = this.lastAbsDY * 0.5 + absY * 0.5;

      // Clamp per-event contribution so no OS batch glitch can snap the view
      this.mouseDX += Math.max(-110, Math.min(110, mx));
      this.mouseDY += Math.max(-110, Math.min(110, my));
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
    try {
      // Request raw OS mouse deltas (unadjustedMovement) on Windows/Chromium to prevent pointer-warp snaps
      const el = this.targetEl as HTMLElement & {
        requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
      };
      const maybePromise = el.requestPointerLock({ unadjustedMovement: true });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          try {
            this.targetEl.requestPointerLock();
          } catch {
            // ignore
          }
        });
      }
    } catch {
      try {
        this.targetEl.requestPointerLock();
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
    return this.keys.has(code);
  }

  public consumePress(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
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
    // Hard per-frame clamp: fast flicks remain responsive, single-frame 180° snaps are impossible
    const dx = Math.max(-145, Math.min(145, this.mouseDX));
    const dy = Math.max(-145, Math.min(145, this.mouseDY));
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  }

  public isListeningHeld(): boolean {
    return this.keys.has('KeyQ') || this.rightMouseDown;
  }

  public endFrame(): void {
    this.justPressed.clear();
    this.leftMouseJustClicked = false;
  }
}
