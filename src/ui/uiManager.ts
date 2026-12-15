import { GameDocument } from '../content/documents';
import { DISC_COLORS, MAX_LOBBY_PLAYERS, getRequiredCanonColor } from '../content/intake';
import { GameSettings, ResolutionPreset, VoiceMode, settingsManager } from '../engine/settings';
import { LobbySnapshot } from '../net/protocol';
import { MicState } from '../net/voiceAudio';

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

export interface UIActions {
  onStartHub: () => void;
  onStartBlueDirect: () => void;
  onStartGreenDirect: () => void;
  onStartVioletDirect: () => void;
  onHostLobby: () => Promise<void>;
  onJoinLobby: (code: string) => Promise<void>;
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
}

/**
 * Stark, diegetic 1974 Foundation Field-Test Camcorder HUD:
 * - Subtle viewfinder corner ticks, blinking REC timecode, tether cable meter
 * - Quiet 1-line field-log whisper so player never feels lost in the bunker
 * - Crisp center dot + 1-line interaction prompt + cinema bottom captions
 * - Minimal cylinder ammo pips only when service firearm is drawn
 * - Compact diegetic multiplayer lobby / voice / spectator overlays only when online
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
  private cableEl: HTMLDivElement;
  private objectiveEl: HTMLDivElement;
  private mpLobbyEl: HTMLDivElement;
  private mpVoiceEl: HTMLDivElement;
  private spectatorEl: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private ammoEl: HTMLDivElement;
  private captionEl: HTMLDivElement;
  private lockEl: HTMLDivElement;
  private modalEl: HTMLDivElement;
  private toastTimer = 0;

  constructor(root: HTMLElement, actions: UIActions) {
    this.root = root;
    this.actions = actions;

    this.hudEl = document.createElement('div');
    this.hudEl.className = 'hud-layer hidden';
    this.hudEl.innerHTML = `
      <div class="vf-corner tl"></div>
      <div class="vf-corner tr"></div>
      <div class="vf-corner bl"></div>
      <div class="vf-corner br"></div>
      <div class="cam-meta-left">
        <div class="cam-tape-id" id="u-tape-id">SCP-093 // BLUE TEST · 1974</div>
        <div class="field-cue" id="u-objective"></div>
        <div class="mp-lobby-bar hidden" id="u-mp-lobby"></div>
      </div>
      <div class="cam-meta-right">
        <div class="cam-stamp" id="u-stamp"><span class="dot"></span>REC 00:00:00</div>
        <div class="cam-cable" id="u-cable">TETHER 000m</div>
      </div>
      <div class="spectator-banner hidden" id="u-spectator"></div>
      <div class="mp-toast hidden" id="u-toast"></div>
      <div class="reticle" id="u-reticle"></div>
      <div class="prompt-whisper hidden" id="u-prompt"></div>
      <div class="mp-voice-strip hidden" id="u-mp-voice"></div>
      <div class="ammo-strip hidden" id="u-ammo"></div>
      <div class="caption-line hidden" id="u-caption"></div>
      <div class="lock-overlay hidden interactive" id="u-lock">
        <span>CLICK TO RESUME FEED</span>
        <button class="btn" id="u-lock-menu">MENU / SETTINGS</button>
      </div>
    `;
    this.root.appendChild(this.hudEl);

    this.modalEl = document.createElement('div');
    this.root.appendChild(this.modalEl);

    this.reticleEl = this.hudEl.querySelector('#u-reticle')!;
    this.promptEl = this.hudEl.querySelector('#u-prompt')!;
    this.tapeIdEl = this.hudEl.querySelector('#u-tape-id')!;
    this.stampEl = this.hudEl.querySelector('#u-stamp')!;
    this.cableEl = this.hudEl.querySelector('#u-cable')!;
    this.objectiveEl = this.hudEl.querySelector('#u-objective')!;
    this.mpLobbyEl = this.hudEl.querySelector('#u-mp-lobby')!;
    this.mpVoiceEl = this.hudEl.querySelector('#u-mp-voice')!;
    this.spectatorEl = this.hudEl.querySelector('#u-spectator')!;
    this.toastEl = this.hudEl.querySelector('#u-toast')!;
    this.ammoEl = this.hudEl.querySelector('#u-ammo')!;
    this.captionEl = this.hudEl.querySelector('#u-caption')!;
    this.lockEl = this.hudEl.querySelector('#u-lock')!;

    this.lockEl.addEventListener('click', () => {
      this.actions.onRequestLock();
    });
    this.lockEl.querySelector('#u-lock-menu')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.onClickSound();
      this.actions.onOpenPause();
    });
  }

  public getMode(): ScreenMode {
    return this.mode;
  }

  public setPointerLockVisible(visible: boolean): void {
    this.lockEl.classList.toggle('hidden', !visible || this.mode !== 'playing');
  }

  public setPrompt(label: string | null): void {
    if (!label) {
      this.reticleEl.classList.remove('focused');
      this.promptEl.classList.add('hidden');
      return;
    }
    this.reticleEl.classList.add('focused');
    this.promptEl.textContent = label;
    this.promptEl.classList.remove('hidden');
  }

  public setTapeLabel(label: string): void {
    this.tapeIdEl.textContent = label;
  }

  public setCameraStamp(text: string | null): void {
    if (!text) {
      this.stampEl.classList.add('hidden');
      return;
    }
    this.stampEl.innerHTML = `<span class="dot"></span>${this.esc(text)}`;
    this.stampEl.classList.remove('hidden');
  }

  public setCableReadout(text: string | null, warning = false, customColorCss?: string): void {
    if (!text) {
      this.cableEl.classList.add('hidden');
      return;
    }
    this.cableEl.textContent = text;
    this.cableEl.classList.toggle('warn', warning);
    this.cableEl.style.color = customColorCss ?? '';
    this.cableEl.classList.remove('hidden');
  }

  public setObjectiveHint(text: string | null): void {
    if (!text) {
      this.objectiveEl.classList.add('hidden');
      return;
    }
    this.objectiveEl.textContent = `▸ ${text}`;
    this.objectiveEl.classList.remove('hidden');
  }

  public showToast(text: string, durationSec = 3.2): void {
    this.toastEl.textContent = text;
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
  }

  public setSpectatorBanner(text: string | null, dead = false): void {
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
      this.mpLobbyEl.classList.add('hidden');
      this.mpVoiceEl.classList.add('hidden');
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
        const statusSuffix = !p.alive ? ' · LOST' : p.extracted ? ' · SAFE' : '';
        return `<span class="mp-pip ${isTalk ? 'speaking' : ''} ${!p.alive ? 'down' : ''}">
          <span class="mp-pip-dot" style="background:${meta.css}; box-shadow:0 0 6px ${meta.glowCss};"></span>
          U-${String(p.slot).padStart(2, '0')}${isMe ? '*' : ''}${statusSuffix}
        </span>`;
      })
      .join('');

    this.mpLobbyEl.innerHTML = `
      <div class="mp-code-line">
        LOBBY <strong>${this.esc(lobby.roomCode)}</strong> · ${lobby.players.length}/${MAX_LOBBY_PLAYERS}
        ${inHub ? ` · ORDER ${lobby.canonStageIndex + 1}/5: <span style="color:${reqMeta.css};">${reqMeta.shortLabel}</span>` : ''}
      </div>
      <div class="mp-squad-pips">${pipsHtml}</div>
    `;
    this.mpLobbyEl.classList.remove('hidden');

    let micLabel = '[V] PUSH-TO-TALK';
    let micCls = '';
    if (micState === 'denied' || micState === 'unavailable') {
      micLabel = 'MIC UNAVAILABLE (LISTEN ONLY)';
      micCls = 'muted';
    } else if (micMuted) {
      micLabel = 'MIC MUTED [M]';
      micCls = 'muted';
    } else if (micTransmitting) {
      micLabel = voiceMode === 'ptt' ? 'TX LIVE [V]' : 'MIC OPEN [M MUTE]';
      micCls = 'live';
    } else {
      micLabel = voiceMode === 'ptt' ? 'HOLD [V] TALK · [M] MUTE' : 'MIC READY [M]';
    }

    const speakersText =
      speakingPeers.length > 0
        ? speakingPeers
            .map((s) => `U-${String(s.slot).padStart(2, '0')}${s.onRadio ? ' [RADIO]' : ''}`)
            .join(' · ')
        : '';

    this.mpVoiceEl.innerHTML = `
      ${speakersText ? `<div class="mp-speakers-line">RX ▸ ${this.esc(speakersText)}</div>` : ''}
      <div class="mp-mic-pill ${micCls}">
        <span class="mp-mic-dot"></span>
        <span>${micLabel}</span>
      </div>
    `;
    this.mpVoiceEl.classList.remove('hidden');
  }

  public setAmmoDisplay(visible: boolean, rounds: number, maxRounds = 5): void {
    if (!visible) {
      this.ammoEl.classList.add('hidden');
      return;
    }
    let pips = '';
    for (let i = 0; i < maxRounds; i++) {
      pips += `<span class="ammo-pip ${i < rounds ? 'loaded' : 'spent'}"></span>`;
    }
    this.ammoEl.innerHTML = `<span class="ammo-lbl">.38 SERVICE · LMB FIRE</span><div class="ammo-pips">${pips}</div>`;
    this.ammoEl.classList.remove('hidden');
  }

  public setCaption(speaker: string | null, text: string | null, enabled: boolean): void {
    if (!enabled || !text) {
      this.captionEl.classList.add('hidden');
      return;
    }
    this.captionEl.innerHTML = `${speaker ? `<span class="spk">${this.esc(speaker)}</span>` : ''}${this.esc(text)}`;
    this.captionEl.classList.remove('hidden');
  }

  public showTitle(): void {
    this.mode = 'title';
    this.hudEl.classList.add('hidden');
    this.setMultiplayerHUD(null);
    this.setSpectatorBanner(null);
    this.modalEl.innerHTML = `
      <div class="title-screen interactive">
        <div>
          <h1 class="title-wordmark">SEA OF REEDS</h1>
          <div class="title-sub">SCP-093 · RECOVERED TEST TAPES (BLUE · GREEN · VIOLET · 1974)</div>
          <nav class="title-nav">
            <button class="nav-link primary" id="t-blue">ENTER BLUE TEST</button>
            <button class="nav-link" id="t-green" style="color:#78d993;">ENTER GREEN TEST</button>
            <button class="nav-link" id="t-violet" style="color:#b788f5;">ENTER VIOLET TEST</button>
            <button class="nav-link" id="t-hub">ANNEX 093 HUB</button>
            <button class="nav-link" id="t-mp">MULTIPLAYER LOBBY (1–5)</button>
            <button class="nav-link" id="t-settings">SETTINGS</button>
            <button class="nav-link" id="t-credits">CREDITS</button>
          </nav>
        </div>
        <div class="title-foot">WASD MOVE · SHIFT SPRINT · C CROUCH · E INTERACT · F LANTERN · R FIREARM · V VOICE · ESC MENU</div>
      </div>
    `;
    this.modalEl.querySelector('#t-blue')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onStartBlueDirect();
    });
    this.modalEl.querySelector('#t-green')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onStartGreenDirect();
    });
    this.modalEl.querySelector('#t-violet')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onStartVioletDirect();
    });
    this.modalEl.querySelector('#t-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onStartHub();
    });
    this.modalEl.querySelector('#t-mp')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showLobbyModal();
    });
    this.modalEl.querySelector('#t-settings')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showSettings('title');
    });
    this.modalEl.querySelector('#t-credits')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showCredits();
    });
  }

  public showLobbyModal(prefillCode = '', initialError = ''): void {
    this.mode = 'lobby';
    this.hudEl.classList.add('hidden');
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 480px;">
          <div class="modal-title">ANNEX 093 · MULTIPLAYER LOBBY</div>

          <div class="lobby-section">
            <div class="lobby-label">CREATE EXPEDITION (HOST IN ANNEX 093 HUB)</div>
            <button class="btn primary" id="mp-host">HOST NEW LOBBY</button>
          </div>

          <div class="lobby-section">
            <div class="lobby-label">JOIN EXISTING LOBBY CODE</div>
            <div class="lobby-join-row">
              <input class="lobby-input" id="mp-code" maxlength="8" placeholder="6-CHAR CODE" value="${this.esc(prefillCode)}" />
              <button class="btn primary" id="mp-join">JOIN</button>
            </div>
            <div class="lobby-status ${initialError ? 'err' : ''}" id="mp-status">${this.esc(initialError)}</div>
          </div>

          <div class="lobby-note">
            Up to 5 field units (one per canon SCP-093 color: Blue → Green → Violet → Yellow → Red).
            Uses direct WebRTC peer connections + 3D proximity &amp; 1974 tether-radio voice chat (hold <strong>V</strong> to talk, <strong>M</strong> to mute).
          </div>

          <div class="modal-actions">
            <button class="btn" id="mp-back">BACK</button>
          </div>
        </div>
      </div>
    `;

    const statusEl = this.modalEl.querySelector('#mp-status') as HTMLElement;
    const codeInp = this.modalEl.querySelector('#mp-code') as HTMLInputElement;
    const hostBtn = this.modalEl.querySelector('#mp-host') as HTMLButtonElement;
    const joinBtn = this.modalEl.querySelector('#mp-join') as HTMLButtonElement;

    const setBusy = (busy: boolean, msg: string, isErr = false) => {
      hostBtn.disabled = busy;
      joinBtn.disabled = busy;
      codeInp.disabled = busy;
      statusEl.textContent = msg;
      statusEl.classList.toggle('err', isErr);
    };

    hostBtn.addEventListener('click', async () => {
      this.actions.onClickSound();
      setBusy(true, 'OPENING ANNEX 093 TETHER RELAY...');
      try {
        await this.actions.onHostLobby();
      } catch (err) {
        setBusy(false, (err as Error).message || 'Could not host lobby.', true);
      }
    });

    const triggerJoin = async () => {
      const code = codeInp.value.trim();
      if (!code) {
        setBusy(false, 'Enter a lobby code first.', true);
        return;
      }
      this.actions.onClickSound();
      setBusy(true, `CONNECTING TO LOBBY ${code.toUpperCase()}...`);
      try {
        await this.actions.onJoinLobby(code);
      } catch (err) {
        setBusy(false, (err as Error).message || 'Could not join lobby.', true);
      }
    };

    joinBtn.addEventListener('click', () => {
      void triggerJoin();
    });
    codeInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        void triggerJoin();
      }
    });

    this.modalEl.querySelector('#mp-back')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.showTitle();
    });
  }

  public showPlaying(): void {
    this.mode = 'playing';
    this.modalEl.innerHTML = '';
    this.hudEl.classList.remove('hidden');
  }

  public showPause(inBlue: boolean, lobby?: LobbySnapshot | null, myId?: string, isHost = true): void {
    this.mode = 'paused';
    let rosterHtml = '';
    if (lobby) {
      const req = DISC_COLORS[getRequiredCanonColor(lobby.canonStageIndex)];
      const rows = lobby.players
        .map((p) => {
          const meta = DISC_COLORS[p.color];
          const status = !p.alive ? 'SIGNAL LOST' : p.extracted ? 'EXTRACTED' : p.hasDisc ? 'DISC HELD' : 'READY';
          return `<div class="lobby-roster-row">
            <span>
              <span class="mp-pip-dot" style="display:inline-block; margin-right:7px; background:${meta.css};"></span>
              UNIT-${String(p.slot).padStart(2, '0')}${p.isHost ? ' (HOST)' : ''}${p.id === myId ? ' · YOU' : ''}
            </span>
            <span style="color:${meta.css};">${meta.shortLabel} · ${status}</span>
          </div>`;
        })
        .join('');
      rosterHtml = `
        <div class="lobby-roster-box">
          <div class="lobby-roster-head">
            <span>LOBBY: <strong>${this.esc(lobby.roomCode)}</strong> (${lobby.players.length}/${MAX_LOBBY_PLAYERS})</span>
            <button class="btn" id="p-copy-link" style="padding:4px 9px; font-size:10px;">COPY INVITE LINK</button>
          </div>
          <div style="font-size:10px; letter-spacing:0.16em; color:var(--dim); margin-bottom:6px;">
            NEXT MIRROR COLOR (${lobby.canonStageIndex + 1}/5): <span style="color:${req.css};">${req.label}</span>
          </div>
          ${rows}
        </div>
      `;
    }

    const canReturnHub = inBlue && (!lobby || isHost);
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: ${lobby ? '440px' : '360px'};">
          <div class="modal-title">${lobby ? 'EXPEDITION MENU (LIVE FEED)' : 'TAPE PAUSED'}</div>
          ${rosterHtml}
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button class="btn primary" id="p-resume">RESUME</button>
            <button class="btn" id="p-settings">SETTINGS / VOICE</button>
            ${canReturnHub ? `<button class="btn" id="p-hub">${lobby ? 'RETURN SQUAD TO ANNEX HUB' : 'RETURN TO ANNEX HUB'}</button>` : ''}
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
    this.mode = 'settings';
    const s = settingsManager.get();
    const pct = (v: number) => `${Math.round(v * 100)}%`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box">
          <div class="modal-title">SETTINGS</div>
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
            <div class="setting-row">
              <label>Voice Chat <span id="v-vo">${pct(s.voiceVolume)}</span></label>
              <input type="range" id="s-vo" min="0" max="1" step="0.02" value="${s.voiceVolume}">
            </div>
            <div class="setting-row">
              <label>Voice Mode</label>
              <select id="s-vmode">
                <option value="ptt" ${s.voiceMode === 'ptt' ? 'selected' : ''}>Push-to-Talk [V]</option>
                <option value="open" ${s.voiceMode === 'open' ? 'selected' : ''}>Open Mic</option>
              </select>
            </div>
            <div class="setting-row">
              <label>FOV <span id="v-fov">${s.fov}°</span></label>
              <input type="range" id="s-fov" min="54" max="84" step="1" value="${s.fov}">
            </div>
            <div class="setting-row">
              <label>Sensitivity <span id="v-sens">${s.mouseSensitivity.toFixed(2)}</span></label>
              <input type="range" id="s-sens" min="0.3" max="2.4" step="0.05" value="${s.mouseSensitivity}">
            </div>
            <div class="setting-row">
              <label>Resolution</label>
              <select id="s-res">
                <option value="240" ${s.resolutionHeight === 240 ? 'selected' : ''}>240p (PS1)</option>
                <option value="270" ${s.resolutionHeight === 270 ? 'selected' : ''}>270p</option>
                <option value="360" ${s.resolutionHeight === 360 ? 'selected' : ''}>360p</option>
                <option value="0" ${s.resolutionHeight === 0 ? 'selected' : ''}>Native</option>
              </select>
            </div>
            <label class="toggle-row"><span>Mute Mic [M]</span><input type="checkbox" id="s-mute" ${s.micMuted ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Control Radio Voice</span><input type="checkbox" id="s-voice" ${s.radioVoice ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Captions</span><input type="checkbox" id="s-sub" ${s.subtitles ? 'checked' : ''}></label>
            <label class="toggle-row"><span>PS1 Dither</span><input type="checkbox" id="s-ps1" ${s.ps1Enabled ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Analog VHS FX</span><input type="checkbox" id="s-analog" ${s.analogEffects ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Scanlines</span><input type="checkbox" id="s-scan" ${s.scanlines ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Head Bob</span><input type="checkbox" id="s-bob" ${s.headBob ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Invert Y</span><input type="checkbox" id="s-inv" ${s.invertY ? 'checked' : ''}></label>
          </div>
          <div class="modal-actions">
            <button class="btn" id="set-reset">RESET</button>
            <button class="btn primary" id="set-back">BACK</button>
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

    const bindCheck = (id: string, key: keyof GameSettings) => {
      const inp = this.modalEl.querySelector(`#${id}`) as HTMLInputElement;
      inp?.addEventListener('change', () => {
        settingsManager.update({ [key]: inp.checked } as Partial<GameSettings>);
      });
    };
    bindCheck('s-mute', 'micMuted');
    bindCheck('s-voice', 'radioVoice');
    bindCheck('s-sub', 'subtitles');
    bindCheck('s-ps1', 'ps1Enabled');
    bindCheck('s-analog', 'analogEffects');
    bindCheck('s-scan', 'scanlines');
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

    this.modalEl.querySelector('#set-reset')?.addEventListener('click', () => {
      settingsManager.reset();
      this.showSettings(this.returnTo);
    });
    this.modalEl.querySelector('#set-back')?.addEventListener('click', () => {
      this.actions.onClickSound();
      if (this.returnTo === 'title') this.showTitle();
      else this.actions.onCloseModal();
    });
  }

  public showDocument(doc: GameDocument): void {
    this.mode = 'clipping';
    const bodyHtml = doc.body.map((p) => `<p>${this.esc(p)}</p>`).join('');
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 560px;">
          <div class="clipping-paper">
            <div style="font-size:10px; letter-spacing:0.16em; opacity:0.68; margin-bottom:6px;">${this.esc(doc.code)} · ${this.esc(doc.date)}</div>
            <h3>${this.esc(doc.title)}</h3>
            ${bodyHtml}
            <p style="margin-top:10px; padding-top:8px; border-top:1px dashed rgba(40,40,35,0.35); font-style:italic; font-size:11.5px;">
              <strong>${this.esc(doc.discLayerTitle)}:</strong> ${this.esc(doc.discLayerText)}
            </p>
          </div>
          <div class="modal-actions">
            <button class="btn primary" id="clip-close">STOW IN FIELD KIT [E]</button>
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#clip-close')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  public showGreenTestComplete(
    diaryTaken: boolean,
    clippingsTaken: boolean,
    mpOpts?: { online: boolean; isHost: boolean; survivors: number; total: number }
  ): void {
    this.mode = 'complete';
    const recoveredList = [
      diaryTaken ? 'Bound Diary of Herverf Jakulsiv (DOC-E093-G1)' : null,
      clippingsTaken ? 'Silver Feathers / Glorious Song Clippings (DOC-E093-G2)' : null,
    ].filter(Boolean);
    const recoveredText =
      recoveredList.length > 0
        ? `Field Kit containers recovered: ${recoveredList.join('; ')}.`
        : 'Field Kit returned empty; video telemetry archived for analysis.';

    const squadLine =
      mpOpts?.online
        ? `<p style="color: var(--text); font-size: 12px; margin-bottom: 12px;">Expedition extraction logged: ${mpOpts.survivors}/${mpOpts.total} field units returned through the glass.</p>`
        : '';

    const actionsHtml = mpOpts?.online
      ? mpOpts.isHost
        ? `<button class="btn primary" id="end-hub">RETURN SQUAD TO ANNEX HUB</button>
           <button class="btn" id="end-leave">LEAVE LOBBY</button>`
        : `<span style="font-size:11px; color:var(--dim); letter-spacing:0.12em;">WAITING FOR HOST TO RETURN TO HUB...</span>
           <button class="btn" id="end-leave">LEAVE LOBBY</button>`
      : `<button class="btn primary" id="end-hub">ANNEX 093 HUB</button>
         <button class="btn" id="end-title">TITLE SCREEN</button>`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 540px; border-color: rgba(94, 201, 126, 0.45);">
          <div class="modal-title" style="color: #78d993;">GREEN TEST · FEED TERMINATED</div>
          <p style="color: var(--text); margin-bottom: 12px;">
            Egress from the farmhouse was uneventful; the pulley return system showed no erratic behavior. Near the tether point of origin, a loud groaning vibration reverberated through the camera feed and was physically felt by technicians in the Control Room.
          </p>
          ${squadLine}
          <p style="color: var(--text); font-size: 12px; margin-bottom: 12px; opacity: 0.9;">
            ${this.esc(recoveredText)}
          </p>
          <p style="color: var(--dim); font-size: 11.5px; margin-bottom: 18px;">
            Post-review confirms ~300 achromatic figures standing around the farmhouse staring upward while the subject reported seeing nothing. Mirror returned to a reflective surface; SCP-093 relinquished. Returned newspaper fragments filed as █████.
          </p>
          <div class="modal-actions">${actionsHtml}</div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#end-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#end-leave')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onLeaveLobby();
    });
    this.modalEl.querySelector('#end-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showRecoveredClipping(): void {
    this.mode = 'clipping';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 520px;">
          <div class="clipping-paper">
            <h3>MOST HOLY FATHER ANNOUNCES PROGRESS, UNCLEAN BEING CLEANSED!</h3>
            <p>NEW ROME — The Blessed Militia reports new holy implements deployed across the plains against the roaming Unclean.</p>
            <p>A permanent barrier around the Unfertile Lands is underway. Citizens are instructed to keep shelters stocked, tithe faithfully, and report any blasphemy against the Militia.</p>
          </div>
          <div class="modal-actions">
            <button class="btn primary" id="clip-close">STOW SAMPLE [E]</button>
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#clip-close')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  public showBlueTestComplete(giantShotsHit = 0, mpOpts?: { online: boolean; isHost: boolean; survivors: number; total: number }): void {
    this.mode = 'complete';
    const shotNote =
      giantShotsHit > 0
        ? `Control observers monitoring the mirror noted ${giantShotsHit} bullet mark${giantShotsHit === 1 ? '' : 's'} in the otherwise smooth featureless face of the massive crawling being before the glass returned to a reflection.`
        : `Control observers monitoring the mirror state having seen a massive humanoid being, fifty times the size of a normal person with no facial features and very short arms, pulling itself toward the glass before it returned to a reflection.`;

    const squadLine =
      mpOpts?.online
        ? `<p style="color: var(--text); font-size: 12px; margin-bottom: 12px;">Expedition extraction logged: ${mpOpts.survivors}/${mpOpts.total} field units returned through the glass.</p>`
        : '';

    const actionsHtml = mpOpts?.online
      ? mpOpts.isHost
        ? `<button class="btn primary" id="end-hub">RETURN SQUAD TO ANNEX HUB</button>
           <button class="btn" id="end-leave">LEAVE LOBBY</button>`
        : `<span style="font-size:11px; color:var(--dim); letter-spacing:0.12em;">WAITING FOR HOST TO RETURN TO HUB...</span>
           <button class="btn" id="end-leave">LEAVE LOBBY</button>`
      : `<button class="btn" id="end-hub">ANNEX 093 HUB</button>
         <button class="btn primary" id="end-title">TITLE SCREEN</button>`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 520px;">
          <div class="modal-title">BLUE TEST · FEED TERMINATED</div>
          <p style="color: var(--text); margin-bottom: 12px;">
            The mirror took approximately five seconds to return to a reflection. SCP-093 remained colored until one hour after recovery.
          </p>
          ${squadLine}
          <p style="color: var(--text); font-size: 12px; margin-bottom: 12px; opacity: 0.88;">
            ${this.esc(shotNote)}
          </p>
          <p style="color: var(--dim); font-size: 11.5px; margin-bottom: 18px;">
            A vile-smelling brown fluid was present on the subject's hands and dried rapidly. Field Test Kit recovered one intact newspaper clipping: [DATA EXPUNGED].
          </p>
          <div class="modal-actions">${actionsHtml}</div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#end-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#end-leave')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onLeaveLobby();
    });
    this.modalEl.querySelector('#end-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showBlueTestKilled(giantShotsHit = 0, mpOpts?: { online: boolean; isHost: boolean }): void {
    this.mode = 'complete';
    const shotNote =
      giantShotsHit > 0
        ? `Audio telemetry logged ${giantShotsHit} .38 round${giantShotsHit === 1 ? '' : 's'} discharged into the entity's featureless face moments before magnetic overload severed the camera feed.`
        : `Expedition remained within visual range of the colossal entity until magnetic interference overwhelmed the tether recorder.`;

    const actionsHtml = mpOpts?.online
      ? mpOpts.isHost
        ? `<button class="btn primary" id="kill-retry">RETRY RETURN SPRINT (SQUAD)</button>
           <button class="btn" id="kill-hub">RETURN SQUAD TO HUB</button>
           <button class="btn" id="kill-leave">LEAVE LOBBY</button>`
        : `<span style="font-size:11px; color:var(--dim); letter-spacing:0.12em;">ALL FEEDS LOST · WAITING FOR HOST...</span>
           <button class="btn" id="kill-leave">LEAVE LOBBY</button>`
      : `<button class="btn primary" id="kill-retry">RETRY RETURN SPRINT</button>
         <button class="btn" id="kill-hub">ANNEX 093 HUB</button>
         <button class="btn" id="kill-title">TITLE SCREEN</button>`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 520px; border-color: rgba(184, 41, 29, 0.55);">
          <div class="modal-title" style="color: #e05246;">BLUE TEST · SIGNAL LOST</div>
          <p style="color: var(--text); margin-bottom: 12px;">
            Video feed terminated abruptly during extreme VHS tape dropout. The final recovered frame shows a massive featureless form directly obstructing the camera lens.
          </p>
          <p style="color: var(--text); font-size: 12px; margin-bottom: 12px; opacity: 0.88;">
            ${this.esc(shotNote)}
          </p>
          <p style="color: var(--dim); font-size: 11.5px; margin-bottom: 18px;">
            Tether winch retrieved 42 meters of clean-sheared steel cable. Mirror returned to an ordinary reflection four seconds later.
          </p>
          <div class="modal-actions">${actionsHtml}</div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#kill-retry')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onRetryReturnSprint();
    });
    this.modalEl.querySelector('#kill-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#kill-leave')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onLeaveLobby();
    });
    this.modalEl.querySelector('#kill-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showFaithfulOSLoginModal(onLockout: () => void, onTouchBeep: (error?: boolean) => void): void {
    this.mode = 'clipping';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 460px; border-color: rgba(169, 116, 235, 0.5); background: #141220;">
          <div class="modal-title" style="color: #c7a6f7; display:flex; justify-content:space-between; align-items:center;">
            <span>FAITHFUL OS · X.E.A. LOBBY TERMINAL</span>
            <span style="font-size:10px; opacity:0.7;">TOUCH-KEY SLAB</span>
          </div>
          <div style="background:#1c192b; border:1px solid rgba(169,116,235,0.28); padding:14px; margin-bottom:14px; font-family:monospace;">
            <div style="font-size:11px; color:#b8b0cc; margin-bottom:10px; letter-spacing:0.08em;">
              X.E.A. RESEARCH PARTNERS INC. — AUTHORIZED FAITHFUL ONLY.<br/>
              <span style="opacity:0.72;">(NO TOWER OR POWER SWITCH DETECTED · TOUCH-SENSITIVE INPUT)</span>
            </div>
            <label style="display:block; font-size:10.5px; color:#c7a6f7; margin-bottom:4px;">CITIZEN LOGIN</label>
            <input id="fos-login" class="lobby-input" style="width:100%; margin-bottom:10px; box-sizing:border-box;" placeholder="RECEPTION_01" autocomplete="off" />
            <label style="display:block; font-size:10.5px; color:#c7a6f7; margin-bottom:4px;">BLESSED PASSKEY</label>
            <input id="fos-pass" type="password" class="lobby-input" style="width:100%; box-sizing:border-box;" placeholder="••••••••" autocomplete="off" />
            <div id="fos-status" style="margin-top:10px; min-height:18px; font-size:11.5px; color:#a974eb;"></div>
          </div>
          <div class="modal-actions">
            <button class="btn primary" id="fos-submit">SUBMIT LOGIN</button>
            <button class="btn" id="fos-cancel">STEP BACK</button>
          </div>
        </div>
      </div>
    `;

    const loginInp = this.modalEl.querySelector('#fos-login') as HTMLInputElement;
    const passInp = this.modalEl.querySelector('#fos-pass') as HTMLInputElement;
    const statusEl = this.modalEl.querySelector('#fos-status') as HTMLElement;
    const submitBtn = this.modalEl.querySelector('#fos-submit') as HTMLButtonElement;
    let locked = false;

    const beepInput = () => {
      if (!locked) onTouchBeep(false);
    };
    loginInp.addEventListener('input', beepInput);
    passInp.addEventListener('input', beepInput);

    const triggerFail = () => {
      if (locked) return;
      locked = true;
      submitBtn.disabled = true;
      loginInp.disabled = true;
      passInp.disabled = true;
      onTouchBeep(true);
      statusEl.style.color = '#f05c54';
      statusEl.textContent = 'MAXIMUM LOGIN ATTEMPTS EXCEEDED — TERMINAL POWERING DOWN...';
      window.setTimeout(() => {
        onLockout();
        this.actions.onCloseModal();
      }, 1350);
    };

    submitBtn.addEventListener('click', triggerFail);
    passInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') triggerFail();
    });
    loginInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') triggerFail();
    });
    this.modalEl.querySelector('#fos-cancel')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
    window.setTimeout(() => loginInp.focus(), 40);
  }

  public showFaithfulOSDesktopModal(onTouchBeep: (error?: boolean) => void): void {
    this.mode = 'clipping';
    const yearFiles: Record<string, { title: string; lines: string[] }> = {
      '1950': {
        title: '1950 APPOINTMENTS · BLESSED PURIFICATIONIST ARCHIVE',
        lines: [
          '1950-03-14 · CITIZEN M. HARRILL — DOUBT DURING SERMON · 12-HOUR TEARS MIST (CLEARED)',
          '1950-07-02 · CITIZEN E. TALVON — UNCLEAN DREAM REPORTS · PRAYER & DIET ADJUSTMENT',
          '1950-11-19 · DR. BORISIZKI NOTE: CAPSULES 01-06 INSTALLED BEHIND FLOOR 74 LOCK.',
        ],
      },
      '1951': {
        title: '1951 APPOINTMENTS · BLESSED PURIFICATIONIST ARCHIVE',
        lines: [
          '1951-02-08 · CITIZEN R. OLVEN — SPEAKING AGAINST TITHE · 48-HOUR IMMERSION (CLEARED)',
          '1951-08-21 · BLESSED MILITIA DETACHMENT (3) — FIELD WOUNDS · 75% NUTRIENT / 25% BLESSING',
          '1951-12-04 · FLOOR 13 & 113 SEALED PER HIGH FATHER DIRECTIVE. DO NOT STOP.',
        ],
      },
      '1952': {
        title: '1952 APPOINTMENTS · BLESSED PURIFICATIONIST ARCHIVE',
        lines: [
          '1952-04-17 · CITIZEN D. PERKIS — UNCLEAN SIGHTING NEAR EXPRESSWAY · DETAINED',
          '1952-09-29 · HIGH FATHER UWALAKIN AUDIT — PURE TEARS STOCK DIVERTED TO FLOOR 74',
          '1952-11-11 · CAPSULE 01 SEAL LEAK REPORTED — RESIDUE HARDENING ON DRAIN GRATE.',
        ],
      },
      '1953': {
        title: '1953 APPOINTMENTS · ACTIVE LEDGER (SIGN-IN MATCH)',
        lines: [
          '1953-04-06 · CITIZEN JENNIFER MCZIRKA — "LAPSE OF THE HEART" · 3-DAY TEARS BATH (CAPSULE 04)',
          '1953-05-12 · CITIZEN ALBERIOUS FARAFAN — STRUCK HIGH FATHER · 7-DAY 80% TEARS (CAPSULE 05)',
          '1953-06-03 · ALL FURTHER APPOINTMENTS SUSPENDED — EVACUATION SIGNAL FROM CITY EDGE.',
        ],
      },
    };

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 580px; border-color: rgba(235, 185, 77, 0.45); background: #191624;">
          <div class="modal-title" style="color: #f0d79a; display:flex; justify-content:space-between;">
            <span>FAITHFUL OS · FLOOR 74 RECEPTION DESKTOP</span>
            <span style="font-size:10px; opacity:0.75;">CENTER-CLICK OR CLICK FOLDERS</span>
          </div>
          <div style="display:grid; grid-template-columns: 112px 1fr; gap:12px; margin-bottom:14px;">
            <div style="display:flex; flex-direction:column; gap:8px;">
              ${['1950', '1951', '1952', '1953']
                .map(
                  (yr) => `<button class="btn fos-folder" data-yr="${yr}" style="text-align:left; font-size:11px; padding:8px 10px; border-color:rgba(235,185,77,0.4); display:flex; align-items:center; gap:7px;"><svg width="13" height="11" viewBox="0 0 14 12" fill="none" stroke="#f0d79a" stroke-width="1.3"><path d="M1 2.5h4.2l1.3 1.5H13v6.5H1z"/></svg><span>${yr}</span></button>`
                )
                .join('')}
            </div>
            <div style="background: radial-gradient(circle at 50% 35%, rgba(235,195,120,0.18), rgba(20,18,32,0.95)); border:1px solid rgba(235,185,77,0.25); padding:14px; min-height:190px; display:flex; flex-direction:column; justify-content:space-between;">
              <div id="fos-viewer" style="font-family:monospace; font-size:11.5px; line-height:1.65; color:#ebe6dc;">
                <div style="text-align:center; padding:12px 0;">
                  <svg width="46" height="46" viewBox="0 0 48 48" fill="none" stroke="#f0d79a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="display:block; margin:0 auto;">
                    <path d="M24 8 L18 24 L16 36 L22 39 L24 30" />
                    <path d="M24 8 L30 24 L32 36 L26 39 L24 30" />
                    <path d="M24 6 L24 30" />
                    <path d="M13 38 L21 41 M35 38 L27 41" />
                    <circle cx="24" cy="24" r="20" stroke-opacity="0.28" stroke-dasharray="2 3" />
                  </svg>
                  <div style="font-size:13px; letter-spacing:0.22em; color:#f0d79a; margin-top:8px;">FAITHFUL OS</div>
                  <div style="font-size:10.5px; opacity:0.7; margin-top:6px;">SELECT A YEAR FOLDER (LEFT OR MIDDLE MOUSE BUTTON) TO OPEN APPOINTMENT RECORDS</div>
                </div>
              </div>
              <div style="font-size:10px; opacity:0.55; border-top:1px solid rgba(255,255,255,0.1); padding-top:6px;">
                DR. BORISIZKI, BLESSED PURIFICATIONIST · WORD VIEWER v2.4
              </div>
            </div>
          </div>
          <div class="modal-actions">
            <button class="btn primary" id="fos-desk-close">STEP BACK FROM TERMINAL [E]</button>
          </div>
        </div>
      </div>
    `;

    const viewerEl = this.modalEl.querySelector('#fos-viewer') as HTMLElement;
    const openYear = (yr: string) => {
      onTouchBeep(false);
      const entry = yearFiles[yr];
      if (!entry) return;
      viewerEl.innerHTML = `
        <div style="color:#f0d79a; font-size:11px; letter-spacing:0.12em; margin-bottom:8px; border-bottom:1px solid rgba(235,185,77,0.28); padding-bottom:4px;">
          ${this.esc(entry.title)}
        </div>
        ${entry.lines.map((l) => `<p style="margin:0 0 8px 0; font-size:11px;">${this.esc(l)}</p>`).join('')}
      `;
    };

    this.modalEl.querySelectorAll('.fos-folder').forEach((btn) => {
      const yr = (btn as HTMLElement).dataset.yr ?? '1953';
      btn.addEventListener('click', () => openYear(yr));
      btn.addEventListener('auxclick', (e) => {
        e.preventDefault();
        openYear(yr);
      });
    });

    this.modalEl.querySelector('#fos-desk-close')?.addEventListener('click', () => {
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
    this.mode = 'clipping';
    const sampleButtons: Array<{ num: number | null; label?: string; active?: boolean; lit?: boolean; target?: 1 | 114 | 74 }> = [
      { num: 114, label: '114 · TOP', active: opts.currentFloor !== 114, target: 114 },
      { num: null, label: '--- (113 OMITTED)' },
      { num: 112 },
      { num: 98 },
      { num: 74, label: opts.floor74Lit ? '74 · ACTIVATED' : '74', active: opts.floor74Lit && opts.currentFloor !== 74, lit: opts.floor74Lit, target: 74 },
      { num: 54 },
      { num: 34 },
      { num: 14 },
      { num: null, label: '--- (13 OMITTED)' },
      { num: 12 },
      { num: 2 },
      { num: 1, label: '1 · LOBBY', active: opts.canReturnGround && opts.currentFloor !== 1, target: 1 },
    ];

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 440px; border-color: rgba(169, 116, 235, 0.5); background: #14121d;">
          <div class="modal-title" style="color: #c7a6f7; display:flex; justify-content:space-between;">
            <span>X.E.A. ELEVATOR · TOUCH KEYPAD</span>
            <span>FL ${String(opts.currentFloor).padStart(3, '0')}</span>
          </div>
          <div style="font-size:11px; color:var(--dim); margin-bottom:10px;">
            112 physical stops (Floors <strong>13</strong> and <strong>113</strong> are missing from the panel).
            ${opts.floor74Lit && opts.currentFloor === 114 ? '<br/><span style="color:#f0b84c;">▸ NOTICE: Floor 74 is already illuminated. Nobody pressed it.</span>' : ''}
          </div>
          <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:8px; margin-bottom:12px;">
            ${sampleButtons
              .map((b, i) => {
                if (b.num === null) {
                  return `<div style="border:1px dashed rgba(255,255,255,0.12); padding:9px 6px; text-align:center; font-size:9.5px; color:rgba(255,255,255,0.28); font-family:monospace;">${this.esc(b.label ?? '---')}</div>`;
                }
                const isHere = b.num === opts.currentFloor;
                const border = b.lit
                  ? 'border-color:#f0b84c; color:#ffd782; box-shadow:0 0 12px rgba(240,184,76,0.35);'
                  : b.active
                    ? 'border-color:rgba(169,116,235,0.75); color:#e4d2ff;'
                    : 'opacity:0.55;';
                return `<button class="btn elev-key" data-idx="${i}" data-num="${b.num}" style="padding:9px 6px; font-size:11px; ${border}">
                  ${this.esc(b.label ?? String(b.num))}${isHere ? ' ●' : ''}
                </button>`;
              })
              .join('')}
          </div>
          <div id="elev-status" style="min-height:18px; font-size:11px; color:#c7a6f7; margin-bottom:10px; font-family:monospace;"></div>
          <div class="modal-actions">
            <button class="btn" id="elev-cancel">STEP OUT OF CAB</button>
          </div>
        </div>
      </div>
    `;

    const statusEl = this.modalEl.querySelector('#elev-status') as HTMLElement;
    this.modalEl.querySelectorAll('.elev-key').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        const spec = sampleButtons[idx];
        if (!spec || spec.num === null) return;
        if (spec.num === opts.currentFloor) {
          opts.onTouchBeep(false);
          statusEl.textContent = `CAB ALREADY AT FLOOR ${spec.num}.`;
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
        statusEl.textContent =
          spec.num === 1
            ? 'CONTROL: COMPLETE FLOOR 74 RECONNAISSANCE BEFORE RETURNING TO GROUND.'
            : `FLOOR ${spec.num} · NO DESTINATION AUTHORIZED BY CONTROL.`;
      });
    });

    this.modalEl.querySelector('#elev-cancel')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  public showVioletTestComplete(
    binderTaken: boolean,
    chartsRead: number,
    uncleanShotsHit: number,
    mpOpts?: { online: boolean; isHost: boolean; survivors: number; total: number }
  ): void {
    this.mode = 'complete';
    const squadLine = mpOpts?.online
      ? `<p style="color: var(--text); font-size: 12px; margin-bottom: 12px;">Expedition extraction logged: ${mpOpts.survivors}/${mpOpts.total} field units returned through the glass.</p>`
      : '';

    const actionsHtml = mpOpts?.online
      ? mpOpts.isHost
        ? `<button class="btn primary" id="end-hub">RETURN SQUAD TO ANNEX HUB</button>
           <button class="btn" id="end-leave">LEAVE LOBBY</button>`
        : `<span style="font-size:11px; color:var(--dim); letter-spacing:0.12em;">WAITING FOR HOST TO RETURN TO HUB...</span>
           <button class="btn" id="end-leave">LEAVE LOBBY</button>`
      : `<button class="btn primary" id="end-hub">ANNEX 093 HUB</button>
         <button class="btn" id="end-title">TITLE SCREEN</button>`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 560px; border-color: rgba(169, 116, 235, 0.52);">
          <div class="modal-title" style="color: #c7a6f7;">VIOLET TEST · FEED TERMINATED</div>
          <p style="color: var(--text); margin-bottom: 10px;">
            Mirror returned to a reflective surface immediately after extraction. Upon reopening with a matching violet hue, a horrific stench filled the chamber. Escort Member ██████'s uniform, wireless camera, and receiver were recovered on the asphalt—the agent himself was nowhere to be seen and is presumed K.I.A.
          </p>
          ${squadLine}
          <p style="color: var(--text); font-size: 12px; margin-bottom: 10px; opacity: 0.92;">
            Recovered telemetry: ${chartsRead}/2 Floor 74 purification charts logged; ${uncleanShotsHit} rifle/sidearm impact${uncleanShotsHit === 1 ? '' : 's'} registered on the expressway entity's face (spraying less-viscous brown fluid). ${binderTaken ? 'Binder "The Lord\'s Tears" (DOC-E093-V3) stowed and filed as ██████.' : 'Binder "The Lord\'s Tears" left behind on Floor 74.'}
          </p>
          <p style="color: var(--dim); font-size: 11.5px; margin-bottom: 18px;">
            Post-test camera review confirms 65 seconds of darkness as the creature descended over Escort Member ██████, believed absorbed by direct contact, before crawling back onto the raised expressway. Further study of absorption is strongly discouraged.
          </p>
          <div class="modal-actions">${actionsHtml}</div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#end-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#end-leave')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onLeaveLobby();
    });
    this.modalEl.querySelector('#end-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showGreenTestKilled(uncleanShotsHit = 0): void {
    this.mode = 'complete';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 530px; border-color: rgba(184, 41, 29, 0.58);">
          <div class="modal-title" style="color: #e05246;">GREEN TEST · SIGNAL LOST</div>
          <p style="color: var(--text); margin-bottom: 12px;">
            You broke cover during the Unclean crossing. The colossal torso whipped toward the farmhouse, lunged across the dead field, and slammed its massive grasping hand down over the camera harness.
          </p>
          <p style="color: var(--text); font-size: 12px; margin-bottom: 14px; opacity: 0.88;">
            ${uncleanShotsHit > 0 ? `Telemetry logged ${uncleanShotsHit} .38 round${uncleanShotsHit === 1 ? '' : 's'} into its featureless face—staggering it briefly before it overwhelmed you.` : 'Stay crouched in the cellar shadows with your lantern OFF—or retreat deep into the dark cellar if you draw its attention.'}
          </p>
          <div class="modal-actions">
            <button class="btn primary" id="gkill-retry">RETRY FROM CELLAR STEPS</button>
            <button class="btn" id="gkill-hub">ANNEX 093 HUB</button>
            <button class="btn" id="gkill-title">TITLE SCREEN</button>
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#gkill-retry')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onRetryReturnSprint();
    });
    this.modalEl.querySelector('#gkill-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#gkill-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showVioletTestKilled(uncleanShotsHit = 0, mpOpts?: { online: boolean; isHost: boolean }): void {
    this.mode = 'complete';
    const actionsHtml = mpOpts?.online
      ? mpOpts.isHost
        ? `<button class="btn primary" id="kill-retry">RETRY EXPRESSWAY SPRINT (SQUAD)</button>
           <button class="btn" id="kill-hub">RETURN SQUAD TO HUB</button>
           <button class="btn" id="kill-leave">LEAVE LOBBY</button>`
        : `<span style="font-size:11px; color:var(--dim); letter-spacing:0.12em;">ALL FEEDS LOST · WAITING FOR HOST...</span>
           <button class="btn" id="kill-leave">LEAVE LOBBY</button>`
      : `<button class="btn primary" id="kill-retry">RETRY EXPRESSWAY SPRINT</button>
         <button class="btn" id="kill-hub">ANNEX 093 HUB</button>
         <button class="btn" id="kill-title">TITLE SCREEN</button>`;

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 530px; border-color: rgba(184, 41, 29, 0.58);">
          <div class="modal-title" style="color: #e05246;">VIOLET TEST · WIRELESS SIGNAL LOST</div>
          <p style="color: var(--text); margin-bottom: 12px;">
            The expressway torso's elastic reach closed across the avenue as brown gel rained onto the camera housing. Feed went dark for 65 seconds before the wireless unit recorded only empty concrete beneath the overpass.
          </p>
          <p style="color: var(--text); font-size: 12px; margin-bottom: 12px; opacity: 0.88;">
            ${uncleanShotsHit > 0 ? `Telemetry logged ${uncleanShotsHit} round${uncleanShotsHit === 1 ? '' : 's'} into the entity's featureless face before contact.` : 'Fire at its featureless face during the sprint to stagger its reach and clear the avenue.'}
          </p>
          <div class="modal-actions">${actionsHtml}</div>
        </div>
      </div>
    `;
    this.modalEl.querySelector('#kill-retry')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onRetryReturnSprint();
    });
    this.modalEl.querySelector('#kill-hub')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToHub();
    });
    this.modalEl.querySelector('#kill-leave')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onLeaveLobby();
    });
    this.modalEl.querySelector('#kill-title')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onReturnToTitle();
    });
  }

  public showCredits(): void {
    this.mode = 'credits';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box">
          <div class="modal-title">CREDITS</div>
          <p style="color:var(--dim); font-size:12px; line-height:1.7;">
            Adapted from <strong style="color:var(--text);">SCP-093</strong> by NekoChris (SCP Wiki, CC BY-SA 3.0).<br/><br/>
            All sound effects and ambient recordings are non-AI CC0 / Public Domain / CC BY / CC BY-SA recordings from Wikimedia Commons (see <strong style="color:var(--text);">AUDIO_CREDITS.md</strong>).
          </p>
          <div class="modal-actions">
            <button class="btn primary" id="cr-back">BACK</button>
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
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
