import { DOCUMENTS, GameDocument } from '../content/documents';
import { DISC_COLORS, DiscColor, MAX_LOBBY_PLAYERS, getRequiredCanonColor } from '../content/intake';
import { GameSettings, ResolutionPreset, TouchControlsMode, VoiceMode, settingsManager } from '../engine/settings';
import { LobbySnapshot } from '../net/protocol';
import { MicState } from '../net/voiceAudio';

const TOUCH_KEY_LABELS: Record<string, string> = {
  E: 'USE',
  R: 'GUN',
  F: 'LAMP',
  SPACE: 'JUMP',
  SHIFT: 'RUN',
  C: 'CROUCH',
  LMB: 'FIRE',
  RMB: 'AIM',
};

export type ScreenMode =
  | 'title'
  | 'lobby'
  | 'playing'
  | 'paused'
  | 'settings'
  | 'clipping'
  | 'credits'
  | 'complete';

export interface MultiplayerHUDState {
  lobby: LobbySnapshot;
  myId: string;
  micState: MicState;
  micTransmitting: boolean;
  micMuted: boolean;
  voiceMode: VoiceMode;
  speakingPeers: Array<{ slot: number; onRadio: boolean }>;
  inHub: boolean;
}

export interface KitHUDState {
  equipped: boolean;
  lanternOn: boolean;
  pistolDrawn: boolean;
  ammo: number;
  maxAmmo: number;
  strange: boolean;
  film: number;
  discColor?: DiscColor;
  inHub?: boolean;
}

export interface UIActions {
  onStartHub: () => void;
  onStartBlueDirect: () => void;
  onStartGreenDirect: () => void;
  onStartVioletDirect: () => void;
  onStartYellowDirect: () => void;
  onStartRedDirect: () => void;
  onNewSubject: () => void;
  getProgress: () => { stage: number; endings: string[]; started: boolean; coopStage: number };
  onHostLobby: (stage?: number) => Promise<void>;
  onJoinLobby: (code: string) => Promise<void>;
  onMicChoice: (allowed: boolean) => void;
  onCopyInviteLink: () => void;
  onLeaveLobby: () => void;
  onRetryReturnSprint: () => void;
  onResume: () => void;
  onRequestLock: () => void;
  onOpenPause: () => void;
  onReturnToHub: () => void;
  onReturnToTitle: () => void;
  onCloseModal: () => void;
  onClickSound: () => void;
  onDiscoverDoc?: (docId: string) => void;
}

/**
 * Cohesive 1974 Foundation Tele-Tape & PS1 Survival-Horror UI/HUD:
 * - Zero per-frame DOM thrashing (every HUD setter is dirty-checked; REC dot actually blinks!)
 * - Strict z-index layering (HUD < Viewfinder < Polaroid < Captions < Lock Banner < Modals < Cards < Toasts)
 * - Clean, minimal Field Kit strip (Lantern, Film, Revolver cylinder, Disc resonance)
 * - Authentic archival documents (no Comic Sans!), styled Corkboard Dossier with Polaroid lightbox,
 *   organized Settings sections, high-contrast 1953 Elevator Panel, and Pointer-Lock recovery banner.
 */
export class UIManager {
  private root: HTMLElement;
  private actions: UIActions;
  private mode: ScreenMode = 'title';
  private returnTo: ScreenMode = 'title';

  private hudEl: HTMLDivElement;
  private reticleEl: HTMLDivElement;
  private promptEl: HTMLDivElement;
  private tapeIdEl: HTMLDivElement;
  private stampEl: HTMLDivElement;
  private stampTextEl: HTMLSpanElement;
  private stampDotEl: HTMLSpanElement;
  private cableEl: HTMLDivElement;
  private signalEl: HTMLDivElement;
  private objectiveEl: HTMLDivElement;
  private mpLobbyEl: HTMLDivElement;
  private mpVoiceEl: HTMLDivElement;
  private spectatorEl: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private ammoEl: HTMLDivElement;
  private kitEl: HTMLDivElement;
  private staminaEl: HTMLDivElement;
  private staminaFillEl: HTMLDivElement;
  private captionEl: HTMLDivElement;
  private lockBannerEl: HTMLDivElement;
  private modalEl: HTMLDivElement;
  private cardEl: HTMLDivElement;
  private toastTimer = 0;

  // Dirty-check caches (eliminates 60fps layout thrash!)
  private lastPrompt: string | null = '__init__';
  private lastTape = '';
  private lastStamp: string | null = '__init__';
  private lastCableKey = '';
  private lastSignalLevel = -1;
  private lastObj: string | null = '__init__';
  private lastSpectatorKey = '';
  private lastAmmoKey = '';
  private lastKitKey = '';
  private lastStaminaKey = '';
  private lastMpLobbyHtml = '';
  private lastMpVoiceHtml = '';
  private lastInHub = false;
  private cableHasNoCarrier = false;
  private kitFlashTimer = 0;
  private kitVisible = false;

  private touchMode = false;
  private promptLabel: string | null = null;

  private modalClose: (() => void) | null = null;
  /** Agreed to the microphone notice since the game was opened. */
  private micAgreed = false;
  private modalTimers: number[] = [];
  private cardTimer = 0;

  constructor(root: HTMLElement, actions: UIActions) {
    this.root = root;
    this.actions = actions;

    this.hudEl = document.createElement('div');
    this.hudEl.className = 'hud-layer hidden';
    this.hudEl.innerHTML = `
      <div class="hud-top-left">
        <div class="hud-tape-bar">
          <span class="cam-tape-id" id="u-tape-id">SITE-19 // ANNEX 093</span>
        </div>
        <div class="field-cue hidden" id="u-objective"></div>
        <div class="mp-lobby-bar hidden" id="u-mp-lobby"></div>
      </div>
      <div class="hud-top-right">
        <div class="cam-stamp hidden" id="u-stamp"><span class="dot" id="u-stamp-dot"></span><span id="u-stamp-txt"></span></div>
        <div class="cam-tele-row">
          <div class="cam-cable hidden" id="u-cable"></div>
          <div class="sig-tele hidden" id="u-signal"></div>
        </div>
      </div>
      <div class="spectator-banner hidden" id="u-spectator"></div>
      <div class="reticle" id="u-reticle"><i></i><i></i><i></i><i></i></div>
      <div class="prompt-whisper hidden" id="u-prompt"></div>
      <div class="mp-voice-strip hidden" id="u-mp-voice"></div>
      <div class="stamina-wrap hidden" id="u-stamina">
        <div class="stamina-lbl">BREATH</div>
        <div class="stamina-track"><div class="stamina-fill" id="u-stamina-fill"></div></div>
      </div>
      <div class="hud-bottom-right">
        <div class="ammo-strip hidden" id="u-ammo"></div>
        <div class="kit-strip hidden" id="u-kit"></div>
      </div>
    `;
    this.root.appendChild(this.hudEl);

    // Captions live in their own top-priority layer above the Land Camera viewfinder!
    this.captionEl = document.createElement('div');
    this.captionEl.className = 'caption-line hidden';
    this.root.appendChild(this.captionEl);

    // Pointer-lock recovery banner (interactive so clicking immediately re-acquires lock)
    this.lockBannerEl = document.createElement('div');
    this.lockBannerEl.className = 'lock-banner interactive hidden';
    this.lockBannerEl.innerHTML = '<span>CLICK TO RESUME FEED · [ESC] PAUSE</span>';
    this.lockBannerEl.addEventListener('click', () => {
      this.actions.onRequestLock();
    });
    this.root.appendChild(this.lockBannerEl);

    this.modalEl = document.createElement('div');
    this.modalEl.className = 'modal-host';
    this.root.appendChild(this.modalEl);

    this.cardEl = document.createElement('div');
    this.cardEl.className = 'card hidden';
    this.root.appendChild(this.cardEl);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'mp-toast hidden';
    this.root.appendChild(this.toastEl);

    this.reticleEl = this.hudEl.querySelector('#u-reticle')!;
    this.promptEl = this.hudEl.querySelector('#u-prompt')!;
    this.tapeIdEl = this.hudEl.querySelector('#u-tape-id')!;
    this.stampEl = this.hudEl.querySelector('#u-stamp')!;
    this.stampDotEl = this.hudEl.querySelector('#u-stamp-dot')!;
    this.stampTextEl = this.hudEl.querySelector('#u-stamp-txt')!;
    this.cableEl = this.hudEl.querySelector('#u-cable')!;
    this.signalEl = this.hudEl.querySelector('#u-signal')!;
    this.objectiveEl = this.hudEl.querySelector('#u-objective')!;
    this.mpLobbyEl = this.hudEl.querySelector('#u-mp-lobby')!;
    this.mpVoiceEl = this.hudEl.querySelector('#u-mp-voice')!;
    this.spectatorEl = this.hudEl.querySelector('#u-spectator')!;
    this.ammoEl = this.hudEl.querySelector('#u-ammo')!;
    this.kitEl = this.hudEl.querySelector('#u-kit')!;
    this.staminaEl = this.hudEl.querySelector('#u-stamina')!;
    this.staminaFillEl = this.hudEl.querySelector('#u-stamina-fill')!;

    // Live-sync Settings mute checkbox if user presses [M] while Settings is open
    settingsManager.subscribe((s) => {
      if (this.mode === 'settings') {
        const muteEl = this.modalEl.querySelector('#s-mute') as HTMLInputElement | null;
        if (muteEl && muteEl.checked !== s.micMuted) muteEl.checked = s.micMuted;
      }
    });
  }

  private clearModalTimers(): void {
    for (const t of this.modalTimers) window.clearTimeout(t);
    this.modalTimers = [];
  }

  private addModalTimer(fn: () => void, ms: number): void {
    const id = window.setTimeout(fn, ms);
    this.modalTimers.push(id);
  }

  private cancelCard(): void {
    if (this.cardTimer) {
      window.clearTimeout(this.cardTimer);
      this.cardTimer = 0;
    }
    this.cardEl.classList.add('hidden');
  }

  /** Enter any non-playing modal cleanly: hide HUD & lock banner, clear stale timers/callbacks. */
  private beginModal(mode: ScreenMode, preserveModalClose = false): void {
    this.clearModalTimers();
    if (!preserveModalClose) this.modalClose = null;
    this.mode = mode;
    this.hudEl.classList.add('hidden');
    this.lockBannerEl.classList.add('hidden');
  }

  public getMode(): ScreenMode {
    return this.mode;
  }

  public getSettingsReturnTo(): ScreenMode {
    return this.returnTo;
  }

  public setPointerLockVisible(visible: boolean): void {
    const show = visible && this.mode === 'playing' && !this.touchMode;
    this.lockBannerEl.classList.toggle('hidden', !show);
  }

  /** Switch HUD text hints between keyboard/mouse and on-screen touch controls. */
  public setTouchMode(on: boolean): void {
    if (this.touchMode === on) return;
    this.touchMode = on;
    this.lastPrompt = '__init__';
    this.setPrompt(this.promptLabel);
    this.lastObj = '__init__';
    this.lastKitKey = '';
    this.lastAmmoKey = '';
    this.lastMpVoiceHtml = '';
    if (on) this.lockBannerEl.classList.add('hidden');
  }

  /** Rewrite keyboard keycap hints (e.g. "[SPACE]") to on-screen button names on touch devices. */
  private touchify(text: string): string {
    if (!this.touchMode) return text;
    return text.replace(/\[(SPACE|SHIFT|LMB|RMB|ESC|E|F|R|C|V|M)\]/g, (whole, key: string) => TOUCH_KEY_LABELS[key] ?? whole);
  }

  public isPromptActive(): boolean {
    return this.promptLabel !== null;
  }

  /** Desktop-only and touch-only labels rendered side by side; CSS reveals the right one. */
  private hint(desktop: string, touch: string): string {
    return `<span class="touch-desktop">${desktop}</span><span class="touch-mobile">${touch}</span>`;
  }

  public setPrompt(label: string | null): void {
    this.promptLabel = label;
    if (label === this.lastPrompt) return;
    this.lastPrompt = label;
    if (!label) {
      this.reticleEl.classList.remove('focused');
      this.promptEl.classList.add('hidden');
      return;
    }
    // Style leading "[E]" / "E ·" as a crisp tactile keycap badge; only expand reticle brackets on real keycap prompts
    const m = label.match(/^(?:\[([A-Z0-9]+)\]|([A-Z0-9]+)\s*[·:-])\s*(.+)$/i);
    if (m) {
      this.reticleEl.classList.add('focused');
      const key = m[1] || m[2];
      const text = m[3];
      const upper = key.toUpperCase();
      const shown = this.touchMode ? (TOUCH_KEY_LABELS[upper] ?? upper) : upper;
      this.promptEl.innerHTML = `<kbd>${this.esc(shown)}</kbd><span>${this.esc(text)}</span>`;
    } else {
      this.reticleEl.classList.remove('focused');
      this.promptEl.innerHTML = `<span>${this.esc(label)}</span>`;
    }
    this.promptEl.classList.remove('hidden');
  }

  public setTapeLabel(label: string): void {
    if (label === this.lastTape) return;
    this.lastTape = label;
    this.tapeIdEl.textContent = label;
    const isHub = label.includes('ANNEX 093');
    if (isHub !== this.lastInHub) {
      this.lastInHub = isHub;
      this.hudEl.classList.toggle('hub-mode', isHub);
      this.stampDotEl.classList.toggle('hidden', isHub);
    }
  }

  public setCameraStamp(text: string | null): void {
    if (text === this.lastStamp) return;
    this.lastStamp = text;
    if (!text) {
      this.stampEl.classList.add('hidden');
      return;
    }
    // Mutate ONLY the text span so <span class="dot"> keeps its CSS blink animation intact!
    this.stampTextEl.textContent = text;
    this.stampEl.classList.remove('hidden');
  }

  public setCableReadout(text: string | null, warning = false, customColorCss?: string): void {
    const key = `${text ?? ''}|${warning ? 1 : 0}|${customColorCss ?? ''}`;
    if (key === this.lastCableKey) return;
    this.lastCableKey = key;
    this.cableHasNoCarrier = Boolean(text && text.toUpperCase().includes('NO CARRIER'));
    if (this.cableHasNoCarrier || this.lastSignalLevel >= 3) {
      this.signalEl.classList.add('hidden');
    } else if (this.lastSignalLevel >= 0) {
      this.signalEl.classList.remove('hidden');
    }
    if (!text) {
      this.cableEl.classList.add('hidden');
      return;
    }
    this.cableEl.textContent = text;
    this.cableEl.classList.toggle('warn', warning);
    // Warning state ALWAYS overrides custom tint so danger never stays calm violet!
    this.cableEl.style.color = warning ? '' : (customColorCss ?? '');
    this.cableEl.classList.remove('hidden');
  }

  /** Authentic 1974 CRT carrier telemetry (hidden in Annex Hub; degrades dynamically with dread/entity proximity). */
  public setSignalStrength(bars: number | null): void {
    const val = bars === null ? -1 : Math.max(0, Math.min(4, Math.round(bars)));
    if (val === this.lastSignalLevel) return;
    this.lastSignalLevel = val;
    if (val < 0) {
      this.signalEl.classList.add('hidden');
      return;
    }
    const state = val >= 3 ? 'ok' : val === 2 ? 'drift' : 'lost';
    const label = state === 'ok' ? 'CARRIER OK' : state === 'drift' ? 'DRIFT' : 'NO CARRIER';
    this.signalEl.textContent = label;
    this.signalEl.dataset.state = state;
    // Stay unobtrusive when carrier is nominal — surface DRIFT / NO CARRIER only when the link actually degrades!
    this.signalEl.classList.toggle('hidden', this.cableHasNoCarrier || state === 'ok');
  }

  public setObjectiveHint(text: string | null): void {
    const shown = text ? this.touchify(text) : null;
    if (shown === this.lastObj) return;
    this.lastObj = shown;
    if (!shown) {
      this.objectiveEl.classList.add('hidden');
      return;
    }
    this.objectiveEl.textContent = shown;
    this.objectiveEl.classList.remove('hidden');
  }

  public clearToast(): void {
    this.toastTimer = 0;
    this.toastEl.classList.add('hidden');
  }

  public showToast(text: string, durationSec = 3.2): void {
    this.toastEl.textContent = this.touchify(text);
    this.toastEl.classList.remove('hidden');
    this.toastTimer = durationSec;
  }

  public updateToast(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.add('hidden');
      }
    }
    if (this.kitVisible) {
      const finderUp = !!this.root.querySelector('.finder:not(.hidden)');
      if (finderUp) {
        this.kitEl.classList.remove('kit-faded');
      } else if (this.kitFlashTimer > 0) {
        this.kitFlashTimer -= dt;
        if (this.kitFlashTimer <= 0) {
          this.kitEl.classList.add('kit-faded');
        }
      }
    }
  }

  public setSpectatorBanner(text: string | null, dead = false): void {
    const key = `${text ?? ''}|${dead ? 1 : 0}`;
    if (key === this.lastSpectatorKey) return;
    this.lastSpectatorKey = key;
    if (!text) {
      this.spectatorEl.classList.add('hidden');
      return;
    }
    this.spectatorEl.textContent = text;
    this.spectatorEl.classList.toggle('dead', dead);
    this.spectatorEl.classList.remove('hidden');
  }

  public setMultiplayerHUD(state: MultiplayerHUDState | null): void {
    if (!state) {
      if (this.lastMpLobbyHtml !== '') {
        this.lastMpLobbyHtml = '';
        this.mpLobbyEl.classList.add('hidden');
      }
      if (this.lastMpVoiceHtml !== '') {
        this.lastMpVoiceHtml = '';
        this.mpVoiceEl.classList.add('hidden');
      }
      return;
    }

    const { lobby, myId, micState, micTransmitting, micMuted, voiceMode, speakingPeers, inHub } = state;
    const reqColor = getRequiredCanonColor(lobby.canonStageIndex);
    const reqMeta = DISC_COLORS[reqColor];
    const speakingSlots = new Set(speakingPeers.map((s) => s.slot));

    const pipsHtml = lobby.players
      .map((p) => {
        const meta = DISC_COLORS[p.color];
        const isMe = p.id === myId;
        const isTalk = speakingSlots.has(p.slot) || (isMe && micTransmitting);
        // Co-op paranoia: hide explicit live LOST/SAFE status during active test runs (full status stays in Hub & Pause)
        const statusSuffix = inHub
          ? !p.alive
            ? ' · LOST'
            : p.extracted
              ? ' · SAFE'
              : ''
          : !p.alive
            ? ' · NO CARRIER'
            : '';
        const dotColor = !inHub && !p.alive ? '#5b5d58' : meta.css;
        const downCls = inHub && !p.alive ? 'down' : !inHub && !p.alive ? 'carrier-lost' : '';
        return `<span class="mp-pip ${isTalk ? 'speaking' : ''} ${downCls}">
          <span class="mp-pip-dot" style="background:${dotColor};"></span>
          UNIT-${String(p.slot).padStart(2, '0')}${isMe ? '*' : ''}${statusSuffix}
        </span>`;
      })
      .join('');

    // Show full room code in Hub and compact squad health/status strip during active tests!
    const lobbyHtml = inHub
      ? `<div class="mp-code-line"><strong>${this.esc(lobby.roomCode)}</strong> · <span style="color:${reqMeta.css};">${reqMeta.shortLabel}</span></div><div class="mp-squad-pips">${pipsHtml}</div>`
      : `<div class="mp-squad-pips compact">${pipsHtml}</div>`;

    if (lobbyHtml !== this.lastMpLobbyHtml) {
      this.lastMpLobbyHtml = lobbyHtml;
      this.mpLobbyEl.innerHTML = lobbyHtml;
      this.mpLobbyEl.classList.remove('hidden');
    }

    let micLabel = '[V] TALK';
    let micCls = '';
    if (micState === 'denied' || micState === 'unavailable') {
      micLabel = 'NO MIC';
      micCls = 'muted';
    } else if (micMuted) {
      micLabel = 'MUTED [M]';
      micCls = 'muted';
    } else if (micTransmitting) {
      micLabel = voiceMode === 'ptt' ? 'TX LIVE [V]' : 'OPEN [M]';
      micCls = 'live';
    } else {
      micLabel = voiceMode === 'ptt' ? 'HOLD [V] · [M] MUTE' : 'MIC READY [M]';
    }
    if (this.touchMode) {
      micLabel = micLabel.replace(/\s*\[[VM]\]/g, '').replace('HOLD · MUTE', 'HOLD MIC');
    }

    const speakersText =
      speakingPeers.length > 0
        ? speakingPeers.map((s) => `UNIT-${String(s.slot).padStart(2, '0')}${s.onRadio ? ' [R]' : ''}`).join(' · ')
        : '';

    const voiceHtml = `${speakersText ? `<div class="mp-speakers-line">RX ▸ ${this.esc(speakersText)}</div>` : ''}<div class="mp-mic-pill ${micCls}"><span class="mp-mic-dot"></span><span>${micLabel}</span></div>`;
    if (voiceHtml !== this.lastMpVoiceHtml) {
      this.lastMpVoiceHtml = voiceHtml;
      this.mpVoiceEl.innerHTML = voiceHtml;
      this.mpVoiceEl.classList.remove('hidden');
    }
  }

  /** Contextual 1974 Field Kit flash (appears briefly for 2.4s on toggle/equip/fire or while aiming camera). */
  public setKitState(kit: KitHUDState | null): void {
    if (!kit || !kit.equipped) {
      if (this.lastKitKey !== '' || this.kitVisible) {
        this.lastKitKey = '';
        this.kitVisible = false;
        this.kitFlashTimer = 0;
        this.kitEl.classList.add('hidden', 'kit-faded');
      }
      return;
    }
    const tk = this.touchMode ? 1 : 0;
    const key = `${kit.lanternOn ? 1 : 0}|${kit.pistolDrawn ? 1 : 0}|${kit.ammo}|${kit.maxAmmo}|${kit.strange ? 1 : 0}|${kit.film}|${kit.discColor ?? ''}|${kit.inHub ? 1 : 0}|${tk}`;
    if (key === this.lastKitKey) return;
    this.lastKitKey = key;

    const discHtml = kit.discColor
      ? `<span class="kit-chip disc"><i class="kit-disc-dot" style="background:${DISC_COLORS[kit.discColor].css}"></i>093</span>`
      : '';
    const lampHtml = this.touchMode
      ? `<span class="kit-chip ${kit.lanternOn ? 'on' : ''}">LAMP</span>`
      : `<span class="kit-chip ${kit.lanternOn ? 'on' : ''}"><kbd>F</kbd>LAMP</span>`;
    const filmHtml = kit.inHub
      ? ''
      : this.touchMode
        ? `<span class="kit-chip ${kit.film > 0 ? '' : 'empty'}">FILM ${kit.film}</span>`
        : `<span class="kit-chip ${kit.film > 0 ? '' : 'empty'}"><kbd>RMB</kbd>FILM ${kit.film}</span>`;
    // Hide redundant R .38 chip when pistol is drawn (since #u-ammo is already displayed right above it!)
    const gunHtml =
      kit.inHub || kit.pistolDrawn
        ? ''
        : this.touchMode
          ? `<span class="kit-chip ${kit.ammo === 0 ? 'empty' : ''}">${kit.strange ? 'RAIL' : '.38'} ${kit.ammo}/${kit.maxAmmo}</span>`
          : `<span class="kit-chip ${kit.ammo === 0 ? 'empty' : ''}"><kbd>R</kbd>${kit.strange ? 'RAIL' : '.38'} ${kit.ammo}/${kit.maxAmmo}</span>`;

    this.kitEl.innerHTML = `${discHtml}${lampHtml}${filmHtml}${gunHtml}`;
    this.kitVisible = true;
    this.kitFlashTimer = 2.4;
    this.kitEl.classList.remove('hidden', 'kit-faded');
  }

  public setAmmoDisplay(visible: boolean, rounds: number, maxRounds = 5, strange = false): void {
    const key = visible ? `1|${rounds}|${maxRounds}|${strange ? 1 : 0}|${this.touchMode ? 1 : 0}` : '0';
    if (key === this.lastAmmoKey) return;
    this.lastAmmoKey = key;
    if (!visible) {
      this.ammoEl.classList.add('hidden');
      return;
    }
    let pips = '';
    for (let i = 0; i < maxRounds; i++) {
      pips += `<span class="ammo-pip ${strange ? 'rail' : ''} ${i < rounds ? 'loaded' : 'spent'}"></span>`;
    }
    const label = strange
      ? this.touchMode
        ? 'RECOVERED RAIL'
        : 'RECOVERED RAIL'
      : this.touchMode
        ? '.38 SERVICE'
        : '.38 SERVICE';
    this.ammoEl.innerHTML = `<span class="ammo-lbl">${label}</span><div class="ammo-pips">${pips}</div>`;
    this.ammoEl.classList.remove('hidden');
  }

  /** Sprint stamina meter. Auto-hides smoothly when full (>= 0.98) so exploration stays uncluttered. */
  public setStamina(ratio: number | null, exhausted = false): void {
    if (ratio === null) {
      if (this.lastStaminaKey !== '') {
        this.lastStaminaKey = '';
        this.staminaEl.classList.add('hidden');
        this.staminaEl.classList.remove('stamina-full');
      }
      return;
    }
    const isFull = ratio >= 0.98 && !exhausted;
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    const key = `${pct}|${exhausted ? 1 : 0}|${isFull ? 1 : 0}`;
    if (key === this.lastStaminaKey) return;
    this.lastStaminaKey = key;
    this.staminaEl.classList.remove('hidden');
    this.staminaEl.classList.toggle('stamina-full', isFull);
    this.staminaEl.classList.toggle('exhausted', exhausted || pct <= 2);
    this.staminaFillEl.style.width = `${pct}%`;
  }

  /** Control's transmissions carry a tone, and the caption carries a mark for it. Anything else has neither. */
  public setCaption(speaker: string | null, text: string | null, enabled: boolean, ghost = false): void {
    if (!enabled || !text) {
      this.captionEl.classList.add('hidden');
      return;
    }
    const tone = speaker === 'CONTROL' && !ghost ? '<i class="tone" title="carrier tone"></i>' : '';
    const html = `${tone}${speaker ? `<span class="spk">${this.esc(speaker)}</span>` : ''}${this.esc(text)}`;
    if (this.captionEl.innerHTML !== html) this.captionEl.innerHTML = html;
    this.captionEl.classList.remove('hidden');
  }

  public showTitle(): void {
    this.cancelCard();
    this.beginModal('title');
    this.setMultiplayerHUD(null);
    this.setSpectatorBanner(null);
    this.setKitState(null);
    const p = this.actions.getProgress();
    const going = p.started || p.stage > 0;
    const next = DISC_COLORS[getRequiredCanonColor(p.stage)];
    const tapes = (['blue', 'green', 'violet', 'yellow', 'red'] as const)
      .map((c) => `<button class="tape" id="t-${c}" style="--tape:${DISC_COLORS[c].css}">${DISC_COLORS[c].shortLabel}</button>`)
      .join('');
    const ends = [
      ['unclean', 'CLEAN'],
      ['lost', 'SEA OF REEDS'],
      ['clean', 'BROKEN GLASS'],
    ]
      .map(([id, label]) => `<span class="${p.endings.includes(id) ? 'seen' : ''}">${p.endings.includes(id) ? label : '— — —'}</span>`)
      .join('');
    this.modalEl.innerHTML = `
      <div class="title-screen interactive">
        <div class="title-col">
          <div class="title-tag">SCP-093 · FIELD TEST ARCHIVE</div>
          <h1 class="title-wordmark">SEA OF REEDS</h1>
          <div class="title-sub">SITE-19 · ANNEX 093 · NOVEMBER 1974</div>
          <nav class="title-nav">
            <button class="nav-link primary" id="t-hub">${going ? `CONTINUE <em style="color:${next.css}">${next.shortLabel}</em>` : 'BEGIN TEST'}</button>
            ${going ? '<button class="nav-link" id="t-new">NEW SUBJECT</button>' : ''}
            <button class="nav-link" id="t-mp">CO-OP EXPEDITION · 2–5</button>
            <button class="nav-link" id="t-settings">SETTINGS</button>
            <button class="nav-link" id="t-credits">CREDITS</button>
          </nav>
          <div class="tapes-wrap">
            <button class="tapes-toggle" id="t-tapes-toggle" aria-expanded="false">ARCHIVE TAPES ▸</button>
            <div class="tapes hidden" id="t-tapes-drawer">${tapes}</div>
          </div>
          ${p.endings.length ? `<div class="ends">${ends}</div>` : ''}
        </div>
        <div class="title-foot">
          HEADPHONES RECOMMENDED. CO-OP USES YOUR MICROPHONE.
        </div>
      </div>
    `;
    const on = (id: string, fn: () => void): void => {
      this.modalEl.querySelector(`#${id}`)?.addEventListener('click', () => {
        this.actions.onClickSound();
        fn();
      });
    };
    const tapesToggle = this.modalEl.querySelector<HTMLButtonElement>('#t-tapes-toggle');
    const tapesDrawer = this.modalEl.querySelector<HTMLElement>('#t-tapes-drawer');
    tapesToggle?.addEventListener('click', () => {
      this.actions.onClickSound();
      if (!tapesDrawer) return;
      const open = tapesDrawer.classList.toggle('hidden') === false;
      tapesToggle.textContent = open ? 'ARCHIVE TAPES ▾' : 'ARCHIVE TAPES ▸';
      tapesToggle.setAttribute('aria-expanded', String(open));
    });
    on('t-hub', this.actions.onStartHub);
    on('t-new', this.actions.onNewSubject);
    on('t-blue', this.actions.onStartBlueDirect);
    on('t-green', this.actions.onStartGreenDirect);
    on('t-violet', this.actions.onStartVioletDirect);
    on('t-yellow', this.actions.onStartYellowDirect);
    on('t-red', this.actions.onStartRedDirect);
    on('t-mp', () => this.showLobbyModal());
    on('t-settings', () => this.showSettings('title'));
    on('t-credits', () => this.showCredits());
  }

  /** Whatever was waiting for the document or terminal to be put down. */
  public runModalClose(): void {
    this.clearModalTimers();
    const fn = this.modalClose;
    this.modalClose = null;
    fn?.();
  }

  /** A green-screen machine with a handful of files on it. */
  public showTerminal(title: string, files: Array<{ name: string; body: string }>, onClose?: () => void): void {
    this.beginModal('clipping', false);
    this.modalClose = onClose ?? null;
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="crt">
          <div class="crt-head"><span>${this.esc(title)}</span><span class="crt-cursor">READY</span></div>
          <div class="crt-body">
            <ul>${files.map((f, i) => `<li><button data-i="${i}">${this.esc(f.name)}</button></li>`).join('')}</ul>
            <pre></pre>
          </div>
          <button class="crt-exit" id="crt-exit">${this.hint('STEP AWAY [E]', 'STEP AWAY')}</button>
        </div>
      </div>
    `;
    const pre = this.modalEl.querySelector('pre')!;
    const buttons = [...this.modalEl.querySelectorAll<HTMLButtonElement>('li button')];
    let timer = 0;
    let currentBody = '';
    let typing = false;
    const finishTyping = (): void => {
      if (!typing) return;
      window.clearInterval(timer);
      timer = 0;
      typing = false;
      pre.textContent = currentBody;
      pre.classList.remove('typing');
    };
    const open = (i: number): void => {
      window.clearInterval(timer);
      buttons.forEach((b, k) => b.classList.toggle('on', k === i));
      currentBody = files[i].body;
      let n = 0;
      typing = true;
      pre.classList.add('typing');
      pre.textContent = '';
      pre.scrollTop = 0;
      timer = window.setInterval(() => {
        n += 5;
        pre.textContent = currentBody.slice(0, n);
        if (n >= currentBody.length || !pre.isConnected) {
          window.clearInterval(timer);
          timer = 0;
          typing = false;
          pre.classList.remove('typing');
        }
      }, 14);
    };
    pre.addEventListener('click', finishTyping);
    buttons.forEach((b, i) =>
      b.addEventListener('click', () => {
        this.actions.onClickSound();
        open(i);
      })
    );
    open(0);
    const prevClose = this.modalClose;
    this.modalClose = () => {
      window.clearInterval(timer);
      timer = 0;
      prevClose?.();
    };
    this.modalEl.querySelector('#crt-exit')?.addEventListener('click', () => {
      window.clearInterval(timer);
      timer = 0;
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  /** One word and one line on black, while the game carries on underneath. */
  public showCard(title: string, line: string, color: string, sec: number): void {
    const safeColor = /^#[0-9a-fA-F]{3,8}$|^[a-zA-Z]+$|^rgba?\([0-9.,\s]+\)$/.test(color) ? color : '#ddd8cc';
    this.cardEl.innerHTML = `<b style="color:${safeColor}">${this.esc(title)}</b><span>${this.esc(line)}</span>`;
    this.cardEl.classList.remove('hidden');
    this.cardEl.style.animation = 'none';
    void this.cardEl.offsetWidth;
    this.cardEl.style.animation = `card ${sec}s linear both`;
    window.clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => {
      this.cardTimer = 0;
      this.cardEl.classList.add('hidden');
    }, sec * 1000);
  }


  public showLobbyModal(prefillCode = '', initialError = ''): void {
    this.cancelCard();
    this.beginModal('lobby');
    const resume = this.actions.getProgress().coopStage;
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 480px;">
          <div class="modal-title">CO-OP EXPEDITION · 2–5</div>

          <div class="lobby-section">
            <div class="lobby-label">OPEN AN ANNEX ROOM</div>
            <div class="lobby-join-row">
              ${resume > 0 ? `<button class="btn primary" id="mp-resume">CONTINUE · ${DISC_COLORS[getRequiredCanonColor(resume)].shortLabel}</button>` : ''}
              <button class="btn ${resume > 0 ? '' : 'primary'}" id="mp-host">${resume > 0 ? 'FROM THE START' : 'HOST SESSION'}</button>
            </div>
          </div>

          <div class="lobby-section">
            <div class="lobby-label">OR JOIN WITH ROOM CODE</div>
            <div class="lobby-join-row">
              <input class="lobby-input" id="mp-code" maxlength="8" placeholder="ROOM CODE" value="${this.esc(prefillCode)}" />
              <button class="btn primary" id="mp-join">JOIN</button>
            </div>
            <div class="lobby-status ${initialError ? 'err' : ''}" id="mp-status">${this.esc(initialError)}</div>
          </div>

          <div class="lobby-note">
            <strong>Co-op uses your microphone.</strong> You will be asked first. ${this.hint('Hold <strong>V</strong> to talk', 'Hold <strong>MIC</strong> to talk')}: nearby it is your voice, far off it bleeds through the tether radio. ${this.hint('<strong>M</strong> mutes.', 'Mute from Settings.')} ${this.hint('<strong>T</strong> tugs the cable.', '<strong>TUG</strong> pulls the cable.')} If one of you goes down, their lantern stays lit: go back and pull.
          </div>

          <div class="modal-actions">
            <button class="btn" id="mp-back">${this.hint('BACK [ESC]', 'BACK')}</button>
          </div>
        </div>
      </div>
    `;

    const statusEl = this.modalEl.querySelector('#mp-status') as HTMLElement;
    const codeInp = this.modalEl.querySelector('#mp-code') as HTMLInputElement;
    const hostBtn = this.modalEl.querySelector('#mp-host') as HTMLButtonElement;
    const joinBtn = this.modalEl.querySelector('#mp-join') as HTMLButtonElement;
    const resumeBtn = this.modalEl.querySelector<HTMLButtonElement>('#mp-resume');

    const setBusy = (busy: boolean, msg: string, isErr = false) => {
      hostBtn.disabled = busy;
      if (resumeBtn) resumeBtn.disabled = busy;
      joinBtn.disabled = busy;
      codeInp.disabled = busy;
      statusEl.textContent = msg;
      statusEl.classList.toggle('err', isErr);
    };

    const host = async (stage: number) => {
      this.actions.onClickSound();
      if (!(await this.askMicrophone())) return;
      setBusy(true, 'OPENING THE ROOM...');
      try {
        await this.actions.onHostLobby(stage);
      } catch (err) {
        setBusy(false, (err as Error).message || 'Could not host lobby.', true);
      }
    };
    hostBtn.addEventListener('click', () => void host(0));
    resumeBtn?.addEventListener('click', () => void host(resume));

    const triggerJoin = async () => {
      const code = codeInp.value.trim();
      if (!code) {
        setBusy(false, 'Enter a room code first.', true);
        return;
      }
      this.actions.onClickSound();
      if (!(await this.askMicrophone())) return;
      setBusy(true, `CONNECTING TO ${code.toUpperCase()}...`);
      try {
        await this.actions.onJoinLobby(code);
      } catch (err) {
        setBusy(false, (err as Error).message || 'Could not join lobby.', true);
      }
    };

    joinBtn.addEventListener('click', () => void triggerJoin());
    codeInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void triggerJoin();
    });

    this.modalEl.querySelector('#mp-back')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showTitle();
    });
  }

  /**
   * What the microphone is for, before the browser asks for it. Resolves false if they go back.
   * Agreeing is remembered until the page closes; declining is asked again next time.
   */
  private askMicrophone(): Promise<boolean> {
    if (this.micAgreed) return Promise.resolve(true);
    const lobby = this.modalEl.querySelector<HTMLElement>('.modal-backdrop');
    if (!lobby || this.modalEl.querySelector('.mic-notice')) return Promise.resolve(false);
    const from = document.activeElement as HTMLElement | null;
    const el = document.createElement('div');
    el.className = 'modal-backdrop interactive mic-notice';
    el.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="mic-title" tabindex="-1">
        <div class="modal-title" id="mic-title">CO-OP USES YOUR MICROPHONE</div>
        <ul class="mic-points">
          <li><strong>Your friends hear you.</strong> Your live voice is sent to the other players in your room.</li>
          <li><strong>The game hears you.</strong> Some things in there react when you speak.</li>
          <li><strong>The game records short clips of voices.</strong> Each player's game keeps a few short clips of what you and the others say, and may play them back during the game. Clips stay in that computer's memory. They are never saved to disk or uploaded, and they are deleted when the session ends.</li>
        </ul>
        <p class="lobby-note">Your browser will ask for permission next. ${this.hint('Press <strong>M</strong> to mute at any time.', 'You can mute at any time in Settings.')} Playing alone never uses the microphone.</p>
        <div class="modal-actions mic-actions">
          <button class="btn" data-mic="back">BACK</button>
          <button class="btn" data-mic="none">PLAY WITHOUT MIC</button>
          <button class="btn" data-mic="ptt">${this.hint('ALLOW · HOLD V TO TALK', 'ALLOW · HOLD TO TALK')}</button>
          <button class="btn primary" data-mic="open">ALLOW · OPEN MIC</button>
        </div>
      </div>
    `;
    lobby.inert = true;
    this.modalEl.appendChild(el);
    // Not a button: the Enter that submitted the room code must not also answer this
    el.querySelector<HTMLElement>('.modal-box')?.focus();
    return new Promise((resolve) => {
      el.querySelectorAll<HTMLButtonElement>('[data-mic]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const pick = btn.dataset.mic;
          this.actions.onClickSound();
          el.remove();
          lobby.inert = false;
          if (pick === 'back') {
            from?.focus();
            resolve(false);
            return;
          }
          this.micAgreed = pick !== 'none';
          if (pick === 'open' || pick === 'ptt') settingsManager.update({ voiceMode: pick, micMuted: false });
          this.actions.onMicChoice(this.micAgreed);
          resolve(true);
        })
      );
    });
  }

  public showPlaying(): void {
    this.clearModalTimers();
    this.mode = 'playing';
    this.modalEl.innerHTML = '';
    this.hudEl.classList.remove('hidden');
  }

  private renderPauseRosterRows(lobby: LobbySnapshot, myId?: string): string {
    const viewerDead = lobby.players.find((q) => q.id === myId)?.alive === false;
    const maskDead = lobby.activeArea !== 'hub' && !viewerDead;
    return lobby.players
      .map((p) => {
        const meta = DISC_COLORS[p.color];
        const status = !p.alive
          ? maskDead
            ? 'NO CARRIER'
            : 'SIGNAL LOST'
          : p.extracted
            ? 'EXTRACTED'
            : p.hasDisc
              ? 'DISC HELD'
              : 'READY';
        return `<div class="lobby-roster-row">
          <span>
            <span class="mp-pip-dot" style="display:inline-block; margin-right:7px; background:${meta.css};"></span>
            UNIT-${String(p.slot).padStart(2, '0')}${p.isHost ? ' (HOST)' : ''}${p.id === myId ? ' · YOU' : ''}
          </span>
          <span style="color:${meta.css};">${meta.shortLabel} · ${status}</span>
        </div>`;
      })
      .join('');
  }

  /** Refresh multiplayer roster inside an already-open Pause menu without destroying buttons mid-click! */
  public updatePauseRoster(lobby: LobbySnapshot, myId?: string): void {
    if (this.mode !== 'paused') return;
    const rowsEl = this.modalEl.querySelector('#p-roster-rows');
    const countEl = this.modalEl.querySelector('#p-roster-count');
    if (rowsEl) rowsEl.innerHTML = this.renderPauseRosterRows(lobby, myId);
    if (countEl) countEl.textContent = `(${lobby.players.length}/${MAX_LOBBY_PLAYERS})`;
  }

  public showPause(canReturnToHub: boolean, lobby?: LobbySnapshot | null, myId?: string, isHost = true): void {
    this.cancelCard();
    this.beginModal('paused');
    let rosterHtml = '';
    if (lobby) {
      rosterHtml = `
        <div class="lobby-roster-box">
          <div class="lobby-roster-head">
            <span><strong>${this.esc(lobby.roomCode)}</strong> <span id="p-roster-count">(${lobby.players.length}/${MAX_LOBBY_PLAYERS})</span></span>
            <button class="btn" id="p-copy-link" style="padding:4px 9px; font-size:10px;">COPY LINK</button>
          </div>
          <div id="p-roster-rows">${this.renderPauseRosterRows(lobby, myId)}</div>
        </div>
      `;
    }

    const showHubBtn = canReturnToHub && (!lobby || isHost);
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: ${lobby ? '440px' : '360px'};">
          <div class="modal-title">${lobby ? 'FEED LIVE · MENU' : 'TAPE PAUSED'}</div>
          ${rosterHtml}
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button class="btn primary" id="p-resume">${this.hint('RESUME [ESC]', 'RESUME')}</button>
            <button class="btn" id="p-settings">SETTINGS</button>
            ${showHubBtn ? `<button class="btn" id="p-hub">BACK TO THE ANNEX</button>` : ''}
            ${lobby ? `<button class="btn" id="p-leave">LEAVE LOBBY</button>` : `<button class="btn" id="p-title">TITLE SCREEN</button>`}
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#p-copy-link')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCopyInviteLink();
    });
    this.modalEl.querySelector('#p-resume')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onResume();
    });
    this.modalEl.querySelector('#p-settings')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showSettings('paused');
    });
    this.modalEl.querySelector('#p-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#p-leave')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onLeaveLobby();
    });
    this.modalEl.querySelector('#p-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showSettings(returnTo: ScreenMode): void {
    this.returnTo = returnTo;
    this.beginModal('settings');
    const s = settingsManager.get();
    const pct = (v: number) => `${Math.round(v * 100)}%`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box settings-box">
          <div class="modal-title">SETTINGS</div>

          <div class="set-sec-title">DISPLAY &amp; PS1 PIPELINE</div>
          <div class="settings-grid">
            <label class="toggle-row highlight"><span>Low-Spec Mode</span><input type="checkbox" id="s-potato" ${s.potatoMode ? 'checked' : ''}></label>
            <div class="setting-row">
              <label>Resolution <span id="v-res-note">${s.potatoMode ? '(CAPPED 240p)' : ''}</span></label>
              <select id="s-res">
                <option value="240" ${s.resolutionHeight === 240 ? 'selected' : ''}>240p (Classic PS1)</option>
                <option value="270" ${s.resolutionHeight === 270 ? 'selected' : ''}>270p (Crisp 16:9)</option>
                <option value="360" ${s.resolutionHeight === 360 ? 'selected' : ''}>360p (Sharp)</option>
                <option value="0" ${s.resolutionHeight === 0 ? 'selected' : ''}>Native</option>
              </select>
            </div>
            <label class="toggle-row"><span>PS1 Dither &amp; GTE Snap</span><input type="checkbox" id="s-ps1" ${s.ps1Enabled ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Analog 1974 Tape FX</span><input type="checkbox" id="s-analog" ${s.analogEffects ? 'checked' : ''}></label>
            <label class="toggle-row"><span>CRT Scanlines</span><input type="checkbox" id="s-scan" ${s.scanlines ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Vignette</span><input type="checkbox" id="s-vig" ${s.vignette ? 'checked' : ''}></label>
            <label class="toggle-row ${s.potatoMode ? 'dimmed' : ''}" id="row-shad"><span>Flashlight Shadows ${s.potatoMode ? '(DISABLED)' : ''}</span><input type="checkbox" id="s-shad" ${s.flashlightShadows ? 'checked' : ''} ${s.potatoMode ? 'disabled' : ''}></label>
          </div>

          <div class="set-sec-title">AUDIO &amp; RADIO</div>
          <div class="settings-grid">
            <div class="setting-row">
              <label>Master <span id="v-m">${pct(s.masterVolume)}</span></label>
              <input type="range" id="s-m" min="0" max="1" step="0.02" value="${s.masterVolume}">
            </div>
            <div class="setting-row">
              <label>SFX <span id="v-s">${pct(s.sfxVolume)}</span></label>
              <input type="range" id="s-s" min="0" max="1" step="0.02" value="${s.sfxVolume}">
            </div>
            <div class="setting-row">
              <label>Ambience <span id="v-a">${pct(s.ambienceVolume)}</span></label>
              <input type="range" id="s-a" min="0" max="1" step="0.02" value="${s.ambienceVolume}">
            </div>
            <div class="setting-row">
              <label>Drone / Music <span id="v-mu">${pct(s.musicVolume)}</span></label>
              <input type="range" id="s-mu" min="0" max="1" step="0.02" value="${s.musicVolume}">
            </div>
            <label class="toggle-row"><span>Control Radio Voice</span><input type="checkbox" id="s-voice" ${s.radioVoice ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Captions</span><input type="checkbox" id="s-sub" ${s.subtitles ? 'checked' : ''}></label>
          </div>

          <div class="set-sec-title">CONTROLS &amp; CAMERA</div>
          <div class="settings-grid">
            <div class="setting-row">
              <label>Field of View <span id="v-fov">${s.fov}°</span></label>
              <input type="range" id="s-fov" min="50" max="95" step="1" value="${s.fov}">
            </div>
            <div class="setting-row">
              <label>Look Sensitivity <span id="v-sens">${s.mouseSensitivity.toFixed(2)}</span></label>
              <input type="range" id="s-sens" min="0.2" max="3.0" step="0.05" value="${s.mouseSensitivity}">
            </div>
            <label class="toggle-row"><span>Head Bob</span><input type="checkbox" id="s-bob" ${s.headBob ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Invert Y Axis</span><input type="checkbox" id="s-inv" ${s.invertY ? 'checked' : ''}></label>
            <div class="setting-row">
              <label>Touch Controls</label>
              <select id="s-touch">
                <option value="auto" ${s.touchControls === 'auto' ? 'selected' : ''}>Auto (Touch Devices)</option>
                <option value="on" ${s.touchControls === 'on' ? 'selected' : ''}>On (On-Screen Controls)</option>
                <option value="off" ${s.touchControls === 'off' ? 'selected' : ''}>Off (Keyboard &amp; Mouse)</option>
              </select>
            </div>
          </div>

          <div class="set-sec-title">CO-OP VOICE CHAT</div>
          <div class="settings-grid">
            <div class="setting-row">
              <label>Voice Volume <span id="v-vo">${pct(s.voiceVolume)}</span></label>
              <input type="range" id="s-vo" min="0" max="1" step="0.02" value="${s.voiceVolume}">
            </div>
            <div class="setting-row">
              <label>Voice Mode</label>
              <select id="s-vmode">
                <option value="ptt" ${s.voiceMode === 'ptt' ? 'selected' : ''}>${this.touchMode ? 'Push-to-Talk' : 'Push-to-Talk [V]'}</option>
                <option value="open" ${s.voiceMode === 'open' ? 'selected' : ''}>Open Mic</option>
              </select>
            </div>
            <label class="toggle-row"><span>${this.hint('Mute Microphone [M]', 'Mute Microphone')}</span><input type="checkbox" id="s-mute" ${s.micMuted ? 'checked' : ''}></label>
            <label class="toggle-row" title="Short clips of you and your teammates, kept in memory while you play. Never saved or uploaded."><span>Record and repeat voices</span><input type="checkbox" id="s-echo" ${s.voiceEcho ? 'checked' : ''}></label>
          </div>

          <div class="modal-actions">
            <button class="btn" id="set-reset">RESET DEFAULTS</button>
            <button class="btn primary" id="set-back">${this.hint('BACK [ESC]', 'BACK')}</button>
          </div>
        </div>
      </div>
    `;

    const bindRange = (id: string, vid: string, key: keyof GameSettings, fmt: (n: number) => string) => {
      const inp = this.modalEl.querySelector(`#${id}`) as HTMLInputElement;
      const out = this.modalEl.querySelector(`#${vid}`) as HTMLElement;
      inp?.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        out.textContent = fmt(v);
        settingsManager.update({ [key]: v } as Partial<GameSettings>);
      });
    };
    bindRange('s-m', 'v-m', 'masterVolume', pct);
    bindRange('s-s', 'v-s', 'sfxVolume', pct);
    bindRange('s-a', 'v-a', 'ambienceVolume', pct);
    bindRange('s-mu', 'v-mu', 'musicVolume', pct);
    bindRange('s-vo', 'v-vo', 'voiceVolume', pct);
    bindRange('s-fov', 'v-fov', 'fov', (n) => `${Math.round(n)}°`);
    bindRange('s-sens', 'v-sens', 'mouseSensitivity', (n) => n.toFixed(2));

    const bindCheck = (id: string, key: keyof GameSettings, onChange?: (v: boolean) => void) => {
      const inp = this.modalEl.querySelector(`#${id}`) as HTMLInputElement;
      inp?.addEventListener('change', () => {
        settingsManager.update({ [key]: inp.checked } as Partial<GameSettings>);
        onChange?.(inp.checked);
      });
    };
    bindCheck('s-mute', 'micMuted');
    bindCheck('s-echo', 'voiceEcho');
    bindCheck('s-voice', 'radioVoice');
    bindCheck('s-sub', 'subtitles');
    bindCheck('s-ps1', 'ps1Enabled');
    bindCheck('s-analog', 'analogEffects');
    bindCheck('s-scan', 'scanlines');
    bindCheck('s-vig', 'vignette');
    bindCheck('s-shad', 'flashlightShadows');
    bindCheck('s-potato', 'potatoMode', (isPotato) => {
      const shad = this.modalEl.querySelector('#s-shad') as HTMLInputElement | null;
      const rowShad = this.modalEl.querySelector('#row-shad');
      const resNote = this.modalEl.querySelector('#v-res-note');
      if (shad) shad.disabled = isPotato;
      if (rowShad) {
        rowShad.classList.toggle('dimmed', isPotato);
        const span = rowShad.querySelector('span');
        if (span) span.textContent = isPotato ? 'Flashlight Shadows (DISABLED)' : 'Flashlight Shadows';
      }
      if (resNote) resNote.textContent = isPotato ? '(CAPPED 240p)' : '';
    });
    bindCheck('s-bob', 'headBob');
    bindCheck('s-inv', 'invertY');

    const vmodeSel = this.modalEl.querySelector('#s-vmode') as HTMLSelectElement;
    vmodeSel?.addEventListener('change', () => {
      settingsManager.update({ voiceMode: vmodeSel.value as VoiceMode });
    });

    const resSel = this.modalEl.querySelector('#s-res') as HTMLSelectElement;
    resSel?.addEventListener('change', () => {
      settingsManager.update({ resolutionHeight: Number(resSel.value) as ResolutionPreset });
    });

    const touchSel = this.modalEl.querySelector('#s-touch') as HTMLSelectElement;
    touchSel?.addEventListener('change', () => {
      settingsManager.update({ touchControls: touchSel.value as TouchControlsMode });
    });

    this.modalEl.querySelector('#set-reset')?.addEventListener('click', () => {
      this.actions.onClickSound();
      settingsManager.reset();
      this.showSettings(this.returnTo);
    });
    this.modalEl.querySelector('#set-back')?.addEventListener('click', () => {
      this.actions.onClickSound();
      if (this.returnTo === 'title') this.showTitle();
      else this.actions.onOpenPause();
    });
  }

  public showDocument(doc: GameDocument, onBackToArchive?: () => void): void {
    const docKey = Object.entries(DOCUMENTS).find(([, v]) => v === doc || v.title === doc.title)?.[0];
    if (docKey) this.actions.onDiscoverDoc?.(docKey);
    this.beginModal('clipping', false);
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="paper-wrap">
          <div class="paper-shadow">
            <div class="paper ${doc.style}">
              <div class="paper-front">
                <small>${this.esc(doc.date)}</small>
                <h3>${this.esc(doc.title)}</h3>
                ${doc.front.map((p) => `<p>${this.esc(p)}</p>`).join('')}
              </div>
              <div class="paper-back" hidden>${this.esc(doc.back)}</div>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn" id="doc-turn">TURN OVER</button>
            <button class="btn primary" id="doc-close">${onBackToArchive ? 'BACK TO BOARD' : this.hint('KEEP IT [E]', 'KEEP IT')}</button>
          </div>
        </div>
      </div>
    `;
    const paper = this.modalEl.querySelector('.paper') as HTMLElement;
    const front = this.modalEl.querySelector('.paper-front') as HTMLElement;
    const back = this.modalEl.querySelector('.paper-back') as HTMLElement;
    const turnBtn = this.modalEl.querySelector('#doc-turn') as HTMLButtonElement;
    let flipping = false;
    turnBtn?.addEventListener('click', () => {
      if (flipping) return;
      flipping = true;
      this.actions.onClickSound();
      paper.classList.add('turning');
      this.addModalTimer(() => {
        front.hidden = !front.hidden;
        back.hidden = !back.hidden;
        turnBtn.textContent = back.hidden ? 'TURN OVER' : 'FRONT SIDE';
        paper.classList.remove('turning');
        flipping = false;
      }, 160);
    });
    this.modalEl.querySelector('#doc-close')?.addEventListener('click', () => {
      this.actions.onClickSound();
      if (onBackToArchive) onBackToArchive();
      else this.actions.onCloseModal();
    });
  }

  /** The lobby slab. It has no plug, and it already knows who is asking. */
  public showLobbyTerminal(onLockout: () => void, onTouchBeep: (error?: boolean) => void): void {
    this.beginModal('clipping', false);
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="crt crt-login">
          <div class="crt-head"><span>FAITHFUL OS · ACCESS</span><span class="crt-cursor">READY</span></div>
          <label>WHO ARE YOU<input id="fos-login" autocomplete="off" spellcheck="false" maxlength="24" /></label>
          <div id="fos-status"></div>
          <button class="crt-exit" id="crt-exit">${this.hint('STEP AWAY [ESC]', 'STEP AWAY')}</button>
        </div>
      </div>
    `;
    const input = this.modalEl.querySelector('#fos-login') as HTMLInputElement;
    const status = this.modalEl.querySelector('#fos-status') as HTMLElement;
    let answered = false;
    let lockedOut = false;
    const finishLockout = () => {
      if (lockedOut) return;
      lockedOut = true;
      onLockout();
    };
    this.modalClose = () => {
      if (answered) finishLockout();
    };
    input.addEventListener('input', () => onTouchBeep(false));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || answered || !input.value.trim()) return;
      answered = true;
      input.disabled = true;
      status.textContent = '...';
      this.addModalTimer(() => {
        if (!status.isConnected) return;
        onTouchBeep(true);
        status.textContent = 'NO.';
      }, 850);
      this.addModalTimer(() => {
        if (!status.isConnected) return;
        status.textContent = 'WE KNOW HIM. WHO ARE YOU';
      }, 2000);
      this.addModalTimer(() => {
        if (!status.isConnected) return;
        finishLockout();
        this.actions.onCloseModal();
      }, 3900);
    });
    this.modalEl.querySelector('#crt-exit')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
    this.addModalTimer(() => input.focus(), 40);
  }

  /** Annex 093 Corkboard Archive: styled dossier with clickable Polaroid lightbox & document return! */
  public showArchive(
    docs: Array<{ id: string; doc: GameDocument }>,
    photos: Array<{ area: string; url: string; figure: boolean }>,
    evidenceCount: number,
    evidenceNeeded: number
  ): void {
    this.beginModal('clipping', false);
    const reopen = () => this.showArchive(docs, photos, evidenceCount, evidenceNeeded);

    const docList =
      docs.length > 0
        ? docs
            .map(
              ({ id, doc }) =>
                `<button class="archive-doc-btn" data-doc="${this.esc(id)}"><span>${this.esc(doc.title)}</span><small>${this.esc(doc.date)}</small></button>`
            )
            .join('')
        : '<div class="archive-empty">No recovered documents pinned yet.</div>';

    const photoGrid =
      photos.length > 0
        ? photos
            .map(
              (p, idx) =>
                `<button class="archive-polaroid ${p.figure ? 'anomalous' : ''}" data-photo="${idx}" title="Inspect photograph">
                  <img src="${p.url}" alt="" />
                  <span>${this.esc(p.area.toUpperCase())}${p.figure ? ' · FLAGGED' : ''}</span>
                </button>`
            )
            .join('')
        : '<div class="archive-empty">Hold RIGHT MOUSE during tests to raise the Land Camera and expose film.</div>';

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box archive-board">
          <div class="modal-title">ANNEX 093 // EVIDENCE CORKBOARD</div>
          <div class="archive-stat">
            RECOVERED PRINTS · <strong class="${evidenceCount >= evidenceNeeded ? 'ok' : 'warn'}">${evidenceCount} FLAGGED</strong>
          </div>
          <div class="archive-photos">${photoGrid}</div>
          <div class="set-sec-title">RECOVERED DOCUMENTS (${docs.length})</div>
          <div class="archive-docs">${docList}</div>
          <div class="modal-actions">
            <button class="btn primary" id="arch-close">${this.hint('STEP BACK [E]', 'STEP BACK')}</button>
          </div>
        </div>
      </div>
    `;

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = docs.find((d) => d.id === btn.dataset.doc);
        if (found) {
          this.actions.onClickSound();
          this.showDocument(found.doc, reopen);
        }
      });
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = photos[Number(btn.dataset.photo)];
        if (!p) return;
        this.actions.onClickSound();
        this.modalEl.innerHTML = `
          <div class="modal-backdrop interactive">
            <div class="photo-lightbox">
              <div class="lightbox-card">
                <img src="${p.url}" alt="" />
                <div class="lightbox-cap">${this.esc(p.area.toUpperCase())}${p.figure ? ' — SUBJECT NOT ALONE' : ' — CLEAR'}</div>
              </div>
              <div class="modal-actions" style="justify-content:center;">
                <button class="btn primary" id="lb-back">BACK TO BOARD</button>
              </div>
            </div>
          </div>
        `;
        this.modalEl.querySelector('#lb-back')?.addEventListener('click', () => {
          this.actions.onClickSound();
          reopen();
        });
      });
    });

    this.modalEl.querySelector('#arch-close')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  public showElevatorKeypadModal(opts: {
    currentFloor: 1 | 114 | 74;
    floor74Lit: boolean;
    canReturnGround: boolean;
    onSelectFloor: (floor: 1 | 114 | 74) => void;
    onTouchBeep: (error?: boolean) => void;
  }): void {
    this.beginModal('clipping', false);
    const sampleButtons: Array<{ num: number; active?: boolean; lit?: boolean; target?: 1 | 114 | 74 }> = [
      { num: 114, active: opts.currentFloor !== 114, target: 114 },
      { num: 112 },
      { num: 98 },
      { num: 87 },
      { num: 74, active: opts.floor74Lit && opts.currentFloor !== 74, lit: opts.floor74Lit, target: 74 },
      { num: 54 },
      { num: 34 },
      { num: 14 },
      { num: 12 },
      { num: 7 },
      { num: 2 },
      { num: 1, active: opts.canReturnGround && opts.currentFloor !== 1, target: 1 },
    ];

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="lift">
          <div class="lift-head">X.E.A. CAR #2</div>
          <div class="lift-floor">${String(opts.currentFloor).padStart(3, '0')}</div>
          <div class="lift-keys">
            ${sampleButtons
              .map(
                (b, i) =>
                  `<button class="elev-key ${b.lit ? 'lit' : ''} ${b.active ? 'avail' : ''} ${b.num === opts.currentFloor ? 'here' : ''}" data-idx="${i}" data-num="${b.num}">${b.num}</button>`
              )
              .join('')}
          </div>
          <div id="elev-status" class="lift-status"></div>
          <button id="elev-cancel" class="lift-out">${this.hint('STEP BACK [ESC]', 'STEP BACK')}</button>
        </div>
      </div>
    `;

    const statusEl = this.modalEl.querySelector('#elev-status') as HTMLElement;
    this.modalEl.querySelectorAll('.elev-key').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        const spec = sampleButtons[idx];
        if (!spec) return;
        if (spec.num === opts.currentFloor) {
          opts.onTouchBeep(false);
          return;
        }
        if (spec.active && spec.target) {
          opts.onTouchBeep(false);
          const target = spec.target;
          this.actions.onCloseModal();
          opts.onSelectFloor(target);
          return;
        }
        opts.onTouchBeep(true);
        statusEl.textContent = spec.num === 1 ? 'KEYED OUT' : 'NO RESPONSE';
      });
    });

    this.modalEl.querySelector('#elev-cancel')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  public showCredits(): void {
    this.beginModal('credits');
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box">
          <div class="modal-title">CREDITS</div>
          <p style="color:var(--dim); font-size:12px; line-height:1.75;">
            Based on <strong style="color:var(--text);">SCP-093 ("Red Sea Object")</strong> by NekoChris, SCP Wiki. Licensed CC BY-SA 3.0.<br/><br/>
            Recorded sounds: Wikimedia Commons. Full attribution in AUDIO_CREDITS.md.<br/>
            Procedural hymns, proximity static, drones, and spatial horrors: Web Audio API synthesis.<br/>
            3D Low-Poly PS1 Models: Custom Blender + SDF sculpt pipeline.
          </p>
          <div class="modal-actions">
            <button class="btn primary" id="cr-back">${this.hint('BACK [ESC]', 'BACK')}</button>
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#cr-back')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showTitle();
    });
  }

  private esc(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
