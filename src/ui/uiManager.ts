import { DOCUMENTS, GameDocument } from '../content/documents';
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
  onStartYellowDirect: () => void;
  onStartRedDirect: () => void;
  onNewSubject: () => void;
  getProgress: () => { stage: number; endings: string[]; started: boolean };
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
  onDiscoverDoc?: (docId: string) => void;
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
  private modalEl: HTMLDivElement;
  private cardEl: HTMLDivElement;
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
    `;
    this.root.appendChild(this.hudEl);

    this.modalEl = document.createElement('div');
    this.root.appendChild(this.modalEl);

    this.cardEl = document.createElement('div');
    this.cardEl.className = 'card hidden';
    this.root.appendChild(this.cardEl);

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
  }

  public getMode(): ScreenMode {
    return this.mode;
  }

  public getSettingsReturnTo(): ScreenMode {
    return this.returnTo;
  }

  public setPointerLockVisible(_visible: boolean): void {
    // Unified single-Escape pause: no secondary pointer-lock pause overlay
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

    // Only show lobby code & squad roster pips in the Annex Hub — keep top-left clean during active levels!
    if (inHub) {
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
          <strong>${this.esc(lobby.roomCode)}</strong> · <span style="color:${reqMeta.css};">${reqMeta.shortLabel}</span>
        </div>
        <div class="mp-squad-pips">${pipsHtml}</div>
      `;
      this.mpLobbyEl.classList.remove('hidden');
    } else {
      this.mpLobbyEl.innerHTML = '';
      this.mpLobbyEl.classList.add('hidden');
    }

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

  public setAmmoDisplay(visible: boolean, rounds: number, maxRounds = 5, strange = false): void {
    if (!visible) {
      this.ammoEl.classList.add('hidden');
      return;
    }
    let pips = '';
    for (let i = 0; i < maxRounds; i++) {
      pips += `<span class="ammo-pip ${i < rounds ? 'loaded' : 'spent'}"></span>`;
    }
    const label = strange ? 'RECOVERED REVOLVER · LMB FIRE' : '.38 SERVICE · LMB FIRE';
    this.ammoEl.innerHTML = `<span class="ammo-lbl">${label}</span><div class="ammo-pips">${pips}</div>`;
    this.ammoEl.classList.remove('hidden');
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
    this.mode = 'title';
    this.hudEl.classList.add('hidden');
    this.setMultiplayerHUD(null);
    this.setSpectatorBanner(null);
    const p = this.actions.getProgress();
    const going = p.started || p.stage > 0;
    const next = DISC_COLORS[getRequiredCanonColor(p.stage)];
    const tapes = (['blue', 'green', 'violet', 'yellow', 'red'] as const)
      .map((c) => `<button class="tape" id="t-${c}" style="--tape:${DISC_COLORS[c].css}">${DISC_COLORS[c].shortLabel}</button>`)
      .join('');
    const ends = [['unclean', 'CLEAN'], ['lost', 'SEA OF REEDS'], ['clean', 'LOST']]
      .map(([id, label]) => `<span class="${p.endings.includes(id) ? 'seen' : ''}">${p.endings.includes(id) ? label : '— — —'}</span>`)
      .join('');
    this.modalEl.innerHTML = `
      <div class="title-screen interactive">
        <div>
          <h1 class="title-wordmark">SEA OF REEDS</h1>
          <div class="title-sub">SITE-19 · ANNEX 093 · 1974</div>
          <nav class="title-nav">
            <button class="nav-link primary" id="t-hub">${going ? `CONTINUE <em style="color:${next.css}">${next.shortLabel}</em>` : 'BEGIN'}</button>
            ${going ? '<button class="nav-link" id="t-new">NEW SUBJECT</button>' : ''}
            <button class="nav-link" id="t-mp">GO IN TOGETHER · 2–5</button>
            <button class="nav-link" id="t-settings">SETTINGS</button>
            <button class="nav-link" id="t-credits">CREDITS</button>
          </nav>
          <div class="tapes"><label>TAPES</label>${tapes}</div>
          ${p.endings.length ? `<div class="ends">${ends}</div>` : ''}
        </div>
        <div class="title-foot">WASD MOVE · SHIFT RUN · C CROUCH · E USE · F LANTERN · R REVOLVER · HOLD RIGHT MOUSE FOR CAMERA<br>HEADPHONES. LIGHTS OFF.</div>
      </div>
    `;
    const on = (id: string, fn: () => void): void => {
      this.modalEl.querySelector(`#${id}`)?.addEventListener('click', () => {
        this.actions.onClickSound();
        fn();
      });
    };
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

  private modalClose: (() => void) | null = null;

  /** Whatever was waiting for the document or terminal to be put down. */
  public runModalClose(): void {
    const fn = this.modalClose;
    this.modalClose = null;
    fn?.();
  }

  /** A green-screen machine with a handful of files on it. */
  public showTerminal(title: string, files: Array<{ name: string; body: string }>, onClose?: () => void): void {
    this.mode = 'clipping';
    this.modalClose = onClose ?? null;
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="crt">
          <div class="crt-head"><span>${this.esc(title)}</span><span class="crt-cursor">READY</span></div>
          <div class="crt-body">
            <ul>${files.map((f, i) => `<li><button data-i="${i}">${this.esc(f.name)}</button></li>`).join('')}</ul>
            <pre></pre>
          </div>
          <button class="crt-exit" id="crt-exit">STEP AWAY [E]</button>
        </div>
      </div>
    `;
    const pre = this.modalEl.querySelector('pre')!;
    const buttons = [...this.modalEl.querySelectorAll<HTMLButtonElement>('li button')];
    let timer = 0;
    const open = (i: number): void => {
      window.clearInterval(timer);
      buttons.forEach((b, k) => b.classList.toggle('on', k === i));
      const body = files[i].body;
      let n = 0;
      pre.textContent = '';
      timer = window.setInterval(() => {
        n += 3;
        pre.textContent = body.slice(0, n);
        if (n >= body.length || !pre.isConnected) window.clearInterval(timer);
      }, 16);
    };
    buttons.forEach((b, i) =>
      b.addEventListener('click', () => {
        this.actions.onClickSound();
        open(i);
      })
    );
    open(0);
    this.modalEl.querySelector('#crt-exit')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  private cardTimer = 0;

  /** One word and one line on black, while the game carries on underneath. */
  public showCard(title: string, line: string, color: string, sec: number): void {
    this.cardEl.innerHTML = `<b style="color:${color}">${this.esc(title)}</b><span>${this.esc(line)}</span>`;
    this.cardEl.classList.remove('hidden');
    this.cardEl.style.animation = 'none';
    void this.cardEl.offsetWidth;
    this.cardEl.style.animation = `card ${sec}s linear both`;
    window.clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.cardEl.classList.add('hidden'), sec * 1000);
  }

  public showLevelReport(title: string, o: { isHost: boolean; survivors: number; total: number }): void {
    this.mode = 'complete';
    const buttons = o.isHost
      ? `${o.survivors === 0 ? '<button class="btn primary" id="r-retry">AGAIN</button>' : ''}<button class="btn ${o.survivors ? 'primary' : ''}" id="r-hub">BACK TO THE ANNEX</button><button class="btn" id="r-leave">LEAVE LOBBY</button>`
      : '<span class="dim">WAITING FOR HOST</span><button class="btn" id="r-leave">LEAVE LOBBY</button>';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive"><div class="modal-box" style="max-width:420px;">
        <div class="modal-title">${this.esc(title)}</div>
        <p style="margin-bottom:18px;">${o.survivors ? `${o.total} went in. ${o.survivors} came out.` : 'No feed.'}</p>
        <div class="modal-actions">${buttons}</div>
      </div></div>`;
    for (const [id, fn] of [['r-retry', this.actions.onRetryReturnSprint], ['r-hub', this.actions.onReturnToHub], ['r-leave', this.actions.onLeaveLobby]] as const) {
      this.modalEl.querySelector(`#${id}`)?.addEventListener('click', () => {
        this.actions.onClickSound();
        fn();
      });
    }
  }

  public showLobbyModal(prefillCode = '', initialError = ''): void {
    this.mode = 'lobby';
    this.hudEl.classList.add('hidden');
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: 480px;">
          <div class="modal-title">GO IN TOGETHER</div>

          <div class="lobby-section">
            <div class="lobby-label">OPEN THE ROOM</div>
            <button class="btn primary" id="mp-host">HOST</button>
          </div>

          <div class="lobby-section">
            <div class="lobby-label">OR JOIN ONE</div>
            <div class="lobby-join-row">
              <input class="lobby-input" id="mp-code" maxlength="8" placeholder="6-CHAR CODE" value="${this.esc(prefillCode)}" />
              <button class="btn primary" id="mp-join">JOIN</button>
            </div>
            <div class="lobby-status ${initialError ? 'err' : ''}" id="mp-status">${this.esc(initialError)}</div>
          </div>

          <div class="lobby-note">
            Two to five of you. Hold <strong>V</strong> to talk: close by it is your voice, far off it is only the cable. <strong>M</strong> mutes.
            Count heads now and then.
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
      setBusy(true, 'OPENING THE ROOM...');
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
            <span><strong>${this.esc(lobby.roomCode)}</strong> (${lobby.players.length}/${MAX_LOBBY_PLAYERS})</span>
            <button class="btn" id="p-copy-link" style="padding:4px 9px; font-size:10px;">COPY LINK</button>
          </div>
          ${rows}
        </div>
      `;
    }

    const canReturnHub = inBlue && (!lobby || isHost);
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box" style="max-width: ${lobby ? '440px' : '360px'};">
          <div class="modal-title">${lobby ? 'STILL RUNNING' : 'PAUSED'}</div>
          ${rosterHtml}
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button class="btn primary" id="p-resume">RESUME</button>
            <button class="btn" id="p-settings">SETTINGS</button>
            ${canReturnHub ? `<button class="btn" id="p-hub">BACK TO THE ANNEX</button>` : ''}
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
            <label class="toggle-row"><span>Vignette</span><input type="checkbox" id="s-vig" ${s.vignette ? 'checked' : ''}></label>
            <label class="toggle-row"><span>PS1 Flashlight Shadows</span><input type="checkbox" id="s-shad" ${s.flashlightShadows ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Potato Mode (Low-Spec PC)</span><input type="checkbox" id="s-potato" ${s.potatoMode ? 'checked' : ''}></label>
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
    bindCheck('s-vig', 'vignette');
    bindCheck('s-shad', 'flashlightShadows');
    bindCheck('s-potato', 'potatoMode');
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
      else this.actions.onOpenPause();
    });
  }

  public showDocument(doc: GameDocument): void {
    const docKey = Object.entries(DOCUMENTS).find(([, v]) => v === doc || v.title === doc.title)?.[0];
    if (docKey) this.actions.onDiscoverDoc?.(docKey);
    this.mode = 'clipping';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="paper-wrap">
          <div class="paper ${doc.style}">
            <div class="paper-front">
              <small>${this.esc(doc.date)}</small>
              <h3>${this.esc(doc.title)}</h3>
              ${doc.front.map((p) => `<p>${this.esc(p)}</p>`).join('')}
            </div>
            <div class="paper-back" hidden>${this.esc(doc.back)}</div>
          </div>
          <div class="modal-actions">
            <button class="btn" id="doc-turn">TURN IT OVER</button>
            <button class="btn primary" id="doc-close">KEEP IT [E]</button>
          </div>
        </div>
      </div>
    `;
    const paper = this.modalEl.querySelector('.paper') as HTMLElement;
    const front = this.modalEl.querySelector('.paper-front') as HTMLElement;
    const back = this.modalEl.querySelector('.paper-back') as HTMLElement;
    this.modalEl.querySelector('#doc-turn')?.addEventListener('click', () => {
      this.actions.onClickSound();
      paper.classList.add('turning');
      window.setTimeout(() => {
        front.hidden = !front.hidden;
        back.hidden = !back.hidden;
        paper.classList.remove('turning');
      }, 170);
    });
    this.modalEl.querySelector('#doc-close')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  /** The lobby slab. It has no plug, and it already knows who is asking. */
  public showLobbyTerminal(onLockout: () => void, onTouchBeep: (error?: boolean) => void): void {
    this.mode = 'clipping';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="crt crt-login">
          <div class="crt-head"><span>FAITHFUL OS</span><span class="crt-cursor">READY</span></div>
          <label>WHO ARE YOU<input id="fos-login" autocomplete="off" spellcheck="false" maxlength="24" /></label>
          <div id="fos-status"></div>
          <button class="crt-exit" id="crt-exit">STEP AWAY</button>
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
    input.addEventListener('input', () => onTouchBeep(false));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || answered || !input.value.trim()) return;
      answered = true;
      input.disabled = true;
      status.textContent = '...';
      window.setTimeout(() => {
        if (!status.isConnected) return;
        onTouchBeep(true);
        status.textContent = 'NO.';
      }, 900);
      window.setTimeout(() => {
        if (!status.isConnected) return;
        status.textContent = 'WE KNOW HIM. WHO ARE YOU';
      }, 2100);
      window.setTimeout(() => {
        finishLockout();
        if (status.isConnected) this.actions.onCloseModal();
      }, 4200);
    });
    this.modalEl.querySelector('#crt-exit')?.addEventListener('click', () => {
      this.actions.onClickSound();
      if (answered) finishLockout();
      this.actions.onCloseModal();
    });
    window.setTimeout(() => input.focus(), 40);
  }

  /** Annex 093 Corkboard Archive: inspect recovered front/back documents and Polaroid evidence count! */
  public showArchive(
    docs: Array<{ id: string; doc: GameDocument }>,
    photos: Array<{ area: string; url: string; figure: boolean }>,
    evidenceCount: number,
    evidenceNeeded: number
  ): void {
    this.mode = 'clipping';
    const docList =
      docs.length > 0
        ? docs
            .map(
              ({ id, doc }) =>
                `<button class="btn" data-doc="${this.esc(id)}" style="text-align:left;width:100%;margin-bottom:6px">${this.esc(doc.title)} <small style="opacity:.6">· ${this.esc(doc.date)}</small></button>`
            )
            .join('')
        : '<div style="opacity:.55;font-size:12px;padding:8px 0">No recovered documents pinned yet.</div>';
    const photoGrid =
      photos.length > 0
        ? photos
            .map(
              (p) =>
                `<div style="display:inline-block;width:96px;margin:4px;padding:5px 5px 14px;background:#cfc8b4;color:#1b1a16;font-size:10px;text-align:center"><img src="${p.url}" alt="" style="width:86px;height:86px;object-fit:cover;display:block;margin-bottom:4px;image-rendering:pixelated"/>${this.esc(p.area.toUpperCase())}${p.figure ? ' ★' : ''}</div>`
            )
            .join('')
        : '<div style="opacity:.55;font-size:12px;padding:8px 0">Hold RIGHT MOUSE during tests to raise the Land Camera and shoot photographs.</div>';

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-card" style="max-width:680px;max-height:84vh;overflow:auto">
          <div class="modal-title">ANNEX 093 // EVIDENCE CORKBOARD</div>
          <div style="font-size:12px;opacity:.85;margin-bottom:12px;letter-spacing:.08em">
            ANOMALOUS PHOTOGRAPHS CAPTURED: <strong style="color:${evidenceCount >= evidenceNeeded ? '#8cf0a0' : '#f0c060'}">${evidenceCount} / ${evidenceNeeded}</strong>
            <span style="opacity:.65"> (HOLD RMB IN TESTS TO USE LAND CAMERA)</span>
          </div>
          <div style="margin-bottom:14px">${photoGrid}</div>
          <div class="modal-title" style="font-size:12px;margin-top:8px">RECOVERED DOCUMENTS (${docs.length})</div>
          <div id="arch-docs" style="margin-bottom:14px">${docList}</div>
          <div class="modal-actions">
            <button class="btn primary" id="arch-close">STEP BACK [E]</button>
          </div>
        </div>
      </div>
    `;
    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = docs.find((d) => d.id === btn.dataset.doc);
        if (found) {
          this.actions.onClickSound();
          this.showDocument(found.doc);
        }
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
    this.mode = 'clipping';
    const sampleButtons: Array<{ num: number; active?: boolean; lit?: boolean; target?: 1 | 114 | 74 }> = [
      { num: 114, active: opts.currentFloor !== 114, target: 114 },
      { num: 112 }, { num: 98 }, { num: 87 },
      { num: 74, active: opts.floor74Lit && opts.currentFloor !== 74, lit: opts.floor74Lit, target: 74 },
      { num: 54 }, { num: 34 }, { num: 14 }, { num: 12 }, { num: 7 }, { num: 2 },
      { num: 1, active: opts.canReturnGround && opts.currentFloor !== 1, target: 1 },
    ];

    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="lift">
          <div class="lift-floor">${opts.currentFloor}</div>
          <div class="lift-keys">
            ${sampleButtons
              .map((b, i) => `<button class="elev-key ${b.lit ? 'lit' : ''} ${b.num === opts.currentFloor ? 'here' : ''}" data-idx="${i}" data-num="${b.num}">${b.num}</button>`)
              .join('')}
          </div>
          <div id="elev-status" class="lift-status"></div>
          <button id="elev-cancel" class="lift-out">STEP OUT</button>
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
        statusEl.textContent = spec.num === 1 ? 'NOT YET' : '';
      });
    });

    this.modalEl.querySelector('#elev-cancel')?.addEventListener('click', () => {
      this.actions.onClickSound();
      this.actions.onCloseModal();
    });
  }

  public showCredits(): void {
    this.mode = 'credits';
    this.modalEl.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-box">
          <div class="modal-title">CREDITS</div>
          <p style="color:var(--dim); font-size:12px; line-height:1.7;">
            Based on <strong style="color:var(--text);">SCP-093</strong> by NekoChris, SCP Wiki. CC BY-SA 3.0.<br/><br/>
            Recorded sounds: Wikimedia Commons. Authors and licences are in AUDIO_CREDITS.md.<br/>
            Voices: synthesised with Kokoro-82M (Apache 2.0). No actor was recorded.<br/>
            Hymn and drones: generated by the game.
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
