import { wireSafe } from './wire';
import Peer, { DataConnection, MediaConnection } from 'peerjs';
import {
  DiscColor,
  MAX_LOBBY_PLAYERS,
  assignRandomLobbyColors,
  getRequiredCanonColor,
  pickUniqueLobbyColor,
} from '../content/intake';
import {
  BlueActionPayload,
  BlueWorldSnapshot,
  CoopEvent,
  DirectorHauntKind,
  GameArea,
  GiantSyncEvent,
  GreenActionPayload,
  GreenUncleanSyncState,
  GreenWorldSnapshot,
  LobbyPlayerInfo,
  LobbySnapshot,
  NetMessage,
  PlayerPose,
  LevelActionPayload,
  RedWorldSnapshot,
  SharedLevelArea,
  VioletActionPayload,
  VioletClimaxSyncState,
  VioletWorldSnapshot,
  YellowWorldSnapshot,
} from './protocol';
import { VoiceAudioManager } from './voiceAudio';

const PEER_PREFIX = 'seaofreeds-093-';
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * STUN-only by default. Every URL below is reachable and answers in a few ms, so PeerJS's
 * non-trickle ICE gathering completes quickly.
 *
 * IMPORTANT: the old "free" public relay `turn:openrelay.metered.ca` has been shut down and
 * its hostname now resolves to 192.0.2.1 (a blackhole). Listing dead TURN servers makes ICE
 * gathering stall for 20s+ (PeerJS only sends the offer once gathering finishes), which broke
 * *every* join with a fake "NAT/firewall blocked" error. TURN is therefore only added when
 * real credentials are supplied.
 */
const STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:stun.nextcloud.com:443',
];

/** Lets a player drop relay credentials into the browser console without a rebuild. */
export const RUNTIME_ICE_KEY = 'seaofreeds.iceServers';

function readRuntimeIceServers(): RTCIceServer[] {
  try {
    const raw = window.localStorage.getItem(RUNTIME_ICE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RTCIceServer | RTCIceServer[];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.filter((s) => {
      if (!s || typeof s !== 'object') return false;
      const urls = (s as RTCIceServer).urls;
      return typeof urls === 'string' ? urls.length > 0 : Array.isArray(urls) && urls.length > 0;
    });
  } catch {
    return [];
  }
}

export function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = STUN_URLS.map((urls) => ({ urls }));
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const envUrls = (env?.VITE_TURN_URL ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (env && envUrls.length > 0) {
    servers.push({
      urls: envUrls.length === 1 ? envUrls[0] : envUrls,
      username: env.VITE_TURN_USER,
      credential: env.VITE_TURN_PASS,
    });
  }
  servers.push(...readRuntimeIceServers());
  return servers;
}

export function hasTurnServer(servers: RTCIceServer[] = buildIceServers()): boolean {
  return servers.some((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    return urls.some((u) => typeof u === 'string' && (u.startsWith('turn:') || u.startsWith('turns:')));
  });
}

function buildPeerOptions(forceRelay = false): { debug: number; config: RTCConfiguration } {
  const iceServers = buildIceServers();
  // Never force relay-only ICE unless a relay actually exists — otherwise the connection can
  // never succeed and the failure looks like a firewall problem.
  const relayOnly = forceRelay && hasTurnServer(iceServers);
  return {
    debug: 1,
    config: {
      iceServers,
      iceCandidatePoolSize: 0,
      ...(relayOnly ? { iceTransportPolicy: 'relay' as RTCIceTransportPolicy } : {}),
    },
  };
}

export type NetRole = 'offline' | 'host' | 'client';

export interface NetworkCallbacks {
  onLobbyUpdated: (lobby: LobbySnapshot) => void;
  onPoseReceived: (pose: PlayerPose) => void;
  onHubMirrorSequence: (placerId: string, color: DiscColor) => void;
  onHubMirrorRejected: (requiredColor: DiscColor, stageNumber: number) => void;
  onEnterBlue: (crossingColor: DiscColor) => void;
  onEnterGreen: (crossingColor: DiscColor) => void;
  onEnterViolet: (crossingColor: DiscColor) => void;
  onEnterLevel: (area: SharedLevelArea, crossingColor: DiscColor) => void;
  onLevelAction: (payload: LevelActionPayload) => void;
  onEnterHub: (lobby: LobbySnapshot) => void;
  onRetryReturnSprint: (lobby: LobbySnapshot) => void;
  onBlueAction: (payload: BlueActionPayload) => void;
  onBlueSnapshot: (state: BlueWorldSnapshot) => void;
  onGreenAction: (payload: GreenActionPayload) => void;
  onGreenSnapshot: (state: GreenWorldSnapshot) => void;
  onVioletAction: (payload: VioletActionPayload) => void;
  onVioletSnapshot: (state: VioletWorldSnapshot) => void;
  /** Something small and frequent about the level: where a thing is, where somebody is looking. */
  onLevelStream?: (from: string, data: unknown) => void;
  onYellowSnapshot?: (state: YellowWorldSnapshot) => void;
  onRedSnapshot: (state: RedWorldSnapshot) => void;
  onGreenMonsterSync?: (state: GreenUncleanSyncState) => void;
  onVioletClimaxSync?: (state: VioletClimaxSyncState) => void;
  onGiantEvent: (event: GiantSyncEvent) => void;
  onGiantPose: (pos: [number, number, number], yaw: number, headYaw: number, shotsHit: number) => void;
  onDirectorHaunt: (targetId: string, kind: DirectorHauntKind) => void;
  onCameraFlash?: (peerId: string, pos: [number, number, number]) => void;
  onRemoteShot?: (peerId: string, pos: [number, number, number]) => void;
  onCoop?: (ev: CoopEvent) => void;
  onPeerDisconnected: (peerId: string) => void;
  onHostDisconnected: (reason: string) => void;
  getBlueSnapshotForJoiner: () => BlueWorldSnapshot | undefined;
  getGreenSnapshotForJoiner: () => GreenWorldSnapshot | undefined;
  getVioletSnapshotForJoiner: () => VioletWorldSnapshot | undefined;
  getYellowSnapshotForJoiner?: () => YellowWorldSnapshot | undefined;
  getRedSnapshotForJoiner: () => RedWorldSnapshot | undefined;
}

export function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function buildInviteLink(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('join', roomCode);
  return url.toString();
}

const PING_MS = 2000;
const SILENT_MS = 15000;
const HOST_LINE = 'host';

export class NetworkManager {
  public role: NetRole = 'offline';
  public myId = '';
  public roomCode = '';
  public lobby: LobbySnapshot | null = null;

  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientConns: Map<string, DataConnection> = new Map();
  /** While joining: accepts the host's dial-back connection when our own offer cannot punch through. */
  private pendingHostConnHandler: ((conn: DataConnection) => void) | null = null;
  /** Host-side reverse connections opened for guests whose outbound offer failed. */
  private dialbacks: Map<string, DataConnection> = new Map();
  private dialbackTimers: Map<string, number> = new Map();
  private voiceCalls: Map<string, MediaConnection> = new Map();
  private voiceCallMeta: Map<string, { startedAt: number; hasStream: boolean }> = new Map();
  private acquiringMic = false;
  private localStream: MediaStream | null = null;

  private latestPoses: Map<string, PlayerPose> = new Map();
  private poseBroadcastAccum = 0;
  /** When each line was last heard from. */
  private heard: Map<string, number> = new Map();
  private lastCheck = performance.now();
  private readonly sendErrorsSeen = new Set<string>();
  private nextDirectorHauntAt = 0;
  private lastDirectorHauntTarget = '';

  private voice: VoiceAudioManager;
  private cb: NetworkCallbacks;

  constructor(voice: VoiceAudioManager, cb: NetworkCallbacks) {
    this.voice = voice;
    this.cb = cb;
    window.setInterval(() => this.checkLines(), PING_MS);
    window.addEventListener('pagehide', (e) => {
      if (!e.persisted && this.role !== 'offline') this.disconnect();
    });
  }

  /**
   * A browser that crashes or loses its network never says goodbye, and the data channel can take minutes to notice.
   * Until it does, everybody else is waiting for a player who is not there. A timer, not a frame: a hidden tab still pings.
   */
  private checkLines(): void {
    const now = performance.now();
    // This machine was the one that stopped
    if (now - this.lastCheck > PING_MS * 3) for (const id of this.heard.keys()) this.heard.set(id, now);
    this.lastCheck = now;
    if (this.role === 'client') {
      this.sendToHost({ type: 'ping' });
      if (now - (this.heard.get(HOST_LINE) ?? now) > SILENT_MS) {
        this.disconnect();
        this.cb.onHostDisconnected('Lost connection to the host.');
      }
    } else if (this.role === 'host') {
      this.broadcast({ type: 'ping' });
      for (const [id, conn] of [...this.clientConns]) {
        if (now - (this.heard.get(id) ?? now) <= SILENT_MS) continue;
        this.handleClientDisconnect(id);
        try {
          conn.close();
        } catch {
          // already gone
        }
      }
    }
  }

  public isOnline(): boolean {
    return this.role !== 'offline' && this.lobby !== null;
  }

  public isHost(): boolean {
    return this.role === 'host';
  }

  public getMyPlayerInfo(): LobbyPlayerInfo | null {
    if (!this.lobby) return null;
    return this.lobby.players.find((p) => p.id === this.myId) ?? null;
  }

  public getPlayerInfo(peerId: string): LobbyPlayerInfo | null {
    if (!this.lobby) return null;
    return this.lobby.players.find((p) => p.id === peerId) ?? null;
  }

  private async acquireStreamSafely(): Promise<MediaStream | null> {
    // Never let a stalled mic permission prompt or audio device hang block hosting/joining!
    return Promise.race([
      this.voice.ensureLocalStream().catch(() => null),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3500)),
    ]);
  }

  public async hostLobby(preferredCode?: string, stage = 0): Promise<LobbySnapshot> {
    this.disconnect();
    const code = sanitizeRoomCode(preferredCode || generateRoomCode()) || generateRoomCode();
    const peerId = `${PEER_PREFIX}${code}`;

    this.localStream = await this.acquireStreamSafely();

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer(peerId, buildPeerOptions(false));
      this.peer = peer;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error('Signaling server timed out. Check your connection and try again.'));
        }
      }, 15000);

      peer.on('open', (id) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);

        this.role = 'host';
        this.myId = id;
        this.roomCode = code;

        const required = getRequiredCanonColor(stage);
        this.lobby = {
          roomCode: code,
          hostId: id,
          canonStageIndex: stage,
          activeArea: 'hub',
          crossingColor: required,
          players: [
            {
              id,
              slot: 1,
              color: required, // Guarantees Stage 1 (Blue) is held by someone right away
              hasDisc: false,
              alive: true,
              extracted: false,
              isHost: true,
            },
          ],
          mirrorPlacerId: null,
          mirrorPlaceColor: null,
        };

        this.setupPeerListeners(peer);
        this.cb.onLobbyUpdated(this.lobby);
        resolve(this.lobby);
      });

      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          this.disconnect();
          reject(new Error(err.message || 'Failed to host lobby.'));
        }
      });
    });
  }

  public async joinLobby(rawCode: string): Promise<LobbySnapshot> {
    const code = sanitizeRoomCode(rawCode);
    if (code.length < 4) {
      throw new Error('Enter a valid lobby code.');
    }

    this.disconnect();
    this.localStream = await this.acquireStreamSafely();

    // PeerJS does not trickle ICE: the offer is only sent once candidate gathering finishes,
    // which can legitimately take 15s+ on a strict/slow network. The old 12s timeout made a
    // slow-but-working join look exactly like "NAT blocked".
    const attempts: Array<{ forceRelay: boolean; timeoutMs: number }> = [
      { forceRelay: false, timeoutMs: 22000 },
    ];
    if (hasTurnServer()) {
      // A real relay exists: retry forcing it so Symmetric NAT / CGNAT always gets through.
      attempts.push({ forceRelay: true, timeoutMs: 20000 });
    } else {
      attempts.push({ forceRelay: false, timeoutMs: 18000 });
    }

    let lastError: Error | null = null;
    for (const attempt of attempts) {
      try {
        return await this.attemptJoinLobby(code, attempt.forceRelay, attempt.timeoutMs);
      } catch (err) {
        lastError = err as Error;
        const msg = lastError?.message ?? '';
        const isHardReject =
          msg.includes('not found') ||
          msg.includes('full') ||
          msg.includes('valid lobby code') ||
          msg.includes('rejected');
        if (isHardReject) throw lastError;
        this.disconnect();
      }
    }
    throw lastError ?? new Error('Could not join lobby.');
  }

  private attemptJoinLobby(code: string, forceRelay: boolean, timeoutMs: number): Promise<LobbySnapshot> {
    const hostPeerId = `${PEER_PREFIX}${code}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      let joinReqInterval: number | null = null;
      let activeConn: DataConnection | null = null;
      const diag = {
        path: forceRelay ? 'relay' : 'direct',
        ice: 'new',
        gather: 'new',
        signaling: 'new',
        answered: false,
        host: 0,
        srflx: 0,
        relay: 0,
        open: false,
      };
      const peer = new Peer(buildPeerOptions(forceRelay));
      this.peer = peer;

      const clearTimers = () => {
        window.clearTimeout(timeout);
        if (joinReqInterval !== null) {
          window.clearInterval(joinReqInterval);
          joinReqInterval = null;
        }
        this.pendingHostConnHandler = null;
      };

      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimers();
        this.disconnect();
        reject(error);
      };

      const describeFailure = (): string => {
        if (!diag.answered) {
          return `No answer from the host (${diag.path}). Press JOIN again.`;
        }
        if (diag.ice !== 'connected' && diag.ice !== 'completed') {
          return `NAT/firewall blocked the ${diag.path} connection (ice ${diag.ice}, ${diag.srflx} public candidates). Have this player HOST, or disable VPN/WebRTC blockers.`;
        }
        return `Reached the host but the lobby handshake stalled (${diag.path}). Press JOIN again.`;
      };

      const timeout = window.setTimeout(() => {
        console.warn('[net] join diagnostics', { code, ...diag });
        fail(new Error(describeFailure()));
      }, timeoutMs);

      const watchPeerConnection = (pc: RTCPeerConnection | null | undefined) => {
        if (!pc) return;
        diag.ice = pc.iceConnectionState;
        diag.gather = pc.iceGatheringState;
        diag.signaling = pc.signalingState;
        diag.answered = !!pc.remoteDescription;
        pc.addEventListener('iceconnectionstatechange', () => {
          diag.ice = pc.iceConnectionState;
          if (pc.iceConnectionState === 'failed' && !settled) {
            // Don't give up instantly: the host may still dial us back (that fires ~6s after
            // our offer). If nothing lands, fail with a precise reason instead of waiting out
            // the whole timeout.
            window.setTimeout(() => {
              if (settled || activeConn) return;
              console.warn('[net] join diagnostics', { code, ...diag });
              fail(new Error(describeFailure()));
            }, 9000);
          }
        });
        pc.addEventListener('icegatheringstatechange', () => {
          diag.gather = pc.iceGatheringState;
        });
        pc.addEventListener('signalingstatechange', () => {
          diag.signaling = pc.signalingState;
          diag.answered = !!pc.remoteDescription;
        });
        pc.addEventListener('icecandidate', (evt) => {
          const type = evt.candidate?.type;
          if (type === 'host') diag.host += 1;
          else if (type === 'srflx' || type === 'prflx') diag.srflx += 1;
          else if (type === 'relay') diag.relay += 1;
        });
      };

      /** Wire a connection (our own outbound one, or the host's dial-back) as the host link. */
      const adoptHostConn = (conn: DataConnection) => {
        if (settled) {
          try {
            conn.close();
          } catch {
            // ignore
          }
          return;
        }
        if (activeConn && activeConn !== conn && activeConn.open) {
          try {
            conn.close();
          } catch {
            // ignore
          }
          return;
        }

        watchPeerConnection((conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection);

        conn.on('open', () => {
          if (settled) return;
          if (activeConn && activeConn !== conn && activeConn.open) {
            try {
              conn.close();
            } catch {
              // ignore
            }
            return;
          }
          activeConn = conn;
          diag.open = true;
          this.hostConn = conn;
          this.sendToHost({ type: 'join_req', peerId: this.myId });
          // Retry join_req every 1.4s until welcome arrives (guards against PeerJS data-channel open race)
          if (joinReqInterval !== null) window.clearInterval(joinReqInterval);
          joinReqInterval = window.setInterval(() => {
            if (!settled && conn.open) {
              this.sendToHost({ type: 'join_req', peerId: this.myId });
            }
          }, 1400);
        });

        conn.on('data', (raw) => {
          const msg = raw as NetMessage;
          if (!msg || typeof msg !== 'object') return;
          this.heard.set(HOST_LINE, performance.now());

          if (!settled && msg.type === 'join_reject') {
            settled = true;
            clearTimers();
            this.disconnect();
            reject(new Error(msg.reason));
            return;
          }

          if (!settled && msg.type === 'welcome') {
            settled = true;
            clearTimers();
            this.role = 'client';
            this.myId = msg.yourId;
            this.lobby = msg.lobby;
            this.syncVoiceMesh();
            this.cb.onLobbyUpdated(msg.lobby);
            if (msg.blueState) {
              this.cb.onBlueSnapshot(msg.blueState);
            }
            if (msg.greenState) {
              this.cb.onGreenSnapshot(msg.greenState);
            }
            if (msg.violetState) {
              this.cb.onVioletSnapshot(msg.violetState);
            }
            if (msg.yellowState) {
              this.cb.onYellowSnapshot?.(msg.yellowState);
            }
            if (msg.redState) {
              this.cb.onRedSnapshot(msg.redState);
            }
            this.levelLog = msg.levelActions ?? [];
            resolve(msg.lobby);
            return;
          }

          this.handleClientMessage(msg);
        });

        conn.on('close', () => {
          if (settled) {
            if (this.role === 'client' && activeConn === conn) {
              this.disconnect();
              this.cb.onHostDisconnected('Host closed the lobby or lost connection.');
            }
            return;
          }
          // Ignore a dead parallel attempt (e.g. our outbound offer) while another link is
          // still being established; the timeout owns the failure in that case.
          if (activeConn !== conn) return;
          settled = true;
          clearTimers();
          this.disconnect();
          reject(new Error(`Connection to lobby ${code} closed before joining.`));
        });

        conn.on('error', () => {
          if (!settled && activeConn === conn) {
            settled = true;
            clearTimers();
            this.disconnect();
            reject(new Error(`Failed to connect to lobby ${code}.`));
          }
        });
      };

      // Strict-NAT rescue: the host may dial us back when our own offer cannot punch through.
      this.pendingHostConnHandler = (conn) => {
        if (conn.peer !== hostPeerId) {
          try {
            conn.close();
          } catch {
            // ignore
          }
          return;
        }
        adoptHostConn(conn);
      };

      peer.on('open', (id) => {
        this.myId = id;
        this.roomCode = code;
        this.setupPeerListeners(peer);

        const conn = peer.connect(hostPeerId, { reliable: true });
        this.hostConn = conn;
        adoptHostConn(conn);
      });

      peer.on('error', (err) => {
        const kind = (err as { type?: string }).type;
        if (kind === 'peer-unavailable') {
          fail(new Error(`Lobby "${code}" not found.`));
          return;
        }
        fail(new Error(err.message || 'Network error joining lobby.'));
      });
    });
  }

  private setupPeerListeners(peer: Peer): void {
    // Incoming WebRTC data connection (host: a joining player / client: the host dialling back)
    peer.on('connection', (conn) => {
      if (this.role !== 'host') {
        const handler = this.pendingHostConnHandler;
        if (handler) {
          handler(conn);
        } else {
          try {
            conn.close();
          } catch {
            // ignore
          }
        }
        return;
      }

      conn.on('data', (raw) => {
        const msg = raw as NetMessage;
        if (!msg || typeof msg !== 'object') return;
        this.handleHostMessage(conn, msg);
      });

      conn.on('close', () => {
        this.handleClientDisconnect(conn.peer);
      });

      conn.on('error', () => {
        this.handleClientDisconnect(conn.peer);
      });

      // If this guest's own outbound offer cannot punch through their NAT, we call them back.
      this.scheduleDialBack(conn);
    });

    // Incoming WebRTC voice media call (Host & Clients)
    peer.on('call', (call) => {
      const existing = this.voiceCalls.get(call.peer);
      if (existing) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }
      this.voiceCalls.set(call.peer, call);
      call.answer(this.localStream ?? undefined);
      call.on('stream', (remoteStream) => {
        this.voice.attachRemoteStream(call.peer, remoteStream);
      });
      call.on('close', () => {
        if (this.voiceCalls.get(call.peer) === call) {
          this.voiceCalls.delete(call.peer);
        }
        this.voice.removeRemoteStream(call.peer);
      });
      call.on('error', () => {
        if (this.voiceCalls.get(call.peer) === call) {
          this.voiceCalls.delete(call.peer);
        }
        this.voice.removeRemoteStream(call.peer);
      });
    });
  }

  /**
   * Strict-NAT rescue: when a guest's inbound connection never opens (their outbound
   * hole-punch failed), the host dials *them* instead. This mirrors the direction that
   * already works for players who can only host, and costs nothing when the normal
   * connection opens on its own.
   */
  private scheduleDialBack(conn: DataConnection): void {
    const peerId = conn.peer;
    if (this.dialbacks.has(peerId) || this.dialbackTimers.has(peerId)) return;

    const timer = window.setTimeout(() => {
      this.dialbackTimers.delete(peerId);
      if (conn.open || !this.peer || this.role !== 'host' || this.dialbacks.has(peerId)) return;

      let back: DataConnection;
      try {
        back = this.peer.connect(peerId, { reliable: true });
      } catch {
        return;
      }
      this.dialbacks.set(peerId, back);

      back.on('open', () => {
        try {
          back.send({ type: 'host_dialback' } satisfies NetMessage);
        } catch {
          // ignore
        }
        this.clientConns.set(peerId, back);
      });

      back.on('data', (raw) => {
        const msg = raw as NetMessage;
        if (!msg || typeof msg !== 'object') return;
        this.handleHostMessage(back, msg);
      });

      back.on('close', () => {
        if (this.dialbacks.get(peerId) === back) this.dialbacks.delete(peerId);
        if (this.clientConns.get(peerId) === back) this.handleClientDisconnect(peerId);
      });

      back.on('error', () => {
        if (this.dialbacks.get(peerId) === back) this.dialbacks.delete(peerId);
      });
    }, 6000);

    this.dialbackTimers.set(peerId, timer);
  }

  /** Periodic retry hook: recovers late mic streams and rebuilds failed/stalled voice calls. */
  public maintainVoiceMesh(): void {
    if (!this.peer || !this.lobby || !this.isOnline()) return;
    if (!this.localStream && !this.acquiringMic) {
      this.acquiringMic = true;
      void this.acquireStreamSafely()
        .then((stream) => {
          if (stream) {
            this.localStream = stream;
            this.syncVoiceMesh();
          }
        })
        .finally(() => {
          this.acquiringMic = false;
        });
    }
    const now = Date.now();
    for (const [peerId, call] of [...this.voiceCalls.entries()]) {
      const meta = this.voiceCallMeta.get(peerId);
      const pc = (call as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      const iceState = pc?.iceConnectionState;
      const failed = iceState === 'failed' || iceState === 'closed';
      const stalled = meta && !meta.hasStream && now - meta.startedAt > 11_000;
      if (failed || stalled) {
        try {
          call.close();
        } catch {
          // ignore
        }
        this.voiceCalls.delete(peerId);
        this.voiceCallMeta.delete(peerId);
        this.voice.removeRemoteStream(peerId);
      }
    }
    this.syncVoiceMesh();
  }

  private syncVoiceMesh(): void {
    if (!this.peer || !this.lobby) return;
    const activeIds = new Set(this.lobby.players.map((p) => p.id));

    // Clean up calls to departed peers
    for (const [peerId, call] of this.voiceCalls) {
      if (!activeIds.has(peerId)) {
        try {
          call.close();
        } catch {
          // ignore
        }
        this.voiceCalls.delete(peerId);
        this.voiceCallMeta.delete(peerId);
        this.voice.removeRemoteStream(peerId);
      }
    }

    // Deterministic tie-breaker: smaller peerId initiates the WebRTC voice call
    for (const p of this.lobby.players) {
      if (p.id === this.myId) continue;
      if (this.voiceCalls.has(p.id)) continue;
      if (this.myId < p.id && this.localStream) {
        try {
          const call = this.peer.call(p.id, this.localStream);
          if (!call) continue;
          this.voiceCalls.set(p.id, call);
          this.voiceCallMeta.set(p.id, { startedAt: Date.now(), hasStream: false });
          call.on('stream', (remoteStream) => {
            const m = this.voiceCallMeta.get(p.id);
            if (m) m.hasStream = true;
            this.voice.attachRemoteStream(p.id, remoteStream);
          });
          call.on('close', () => {
            if (this.voiceCalls.get(p.id) === call) {
              this.voiceCalls.delete(p.id);
              this.voiceCallMeta.delete(p.id);
            }
            this.voice.removeRemoteStream(p.id);
          });
          call.on('error', () => {
            if (this.voiceCalls.get(p.id) === call) {
              this.voiceCalls.delete(p.id);
              this.voiceCallMeta.delete(p.id);
            }
            this.voice.removeRemoteStream(p.id);
          });
        } catch {
          // ignore call startup errors
        }
      }
    }
  }

  private allocateSlot(players: LobbyPlayerInfo[]): number {
    const used = new Set(players.map((p) => p.slot));
    for (let s = 1; s <= MAX_LOBBY_PLAYERS; s++) {
      if (!used.has(s)) return s;
    }
    return players.length + 1;
  }

  private ensureRequiredColorHeld(): void {
    if (!this.lobby || this.lobby.players.length === 0) return;
    const req = getRequiredCanonColor(this.lobby.canonStageIndex);
    if (this.lobby.players.some((p) => p.color === req)) return;
    // Assign the required canon color to a random active player so the lobby is never softlocked
    const idx = Math.floor(Math.random() * this.lobby.players.length);
    this.lobby.players[idx].color = req;
  }

  private handleHostMessage(conn: DataConnection, msg: NetMessage): void {
    if (!this.lobby) return;
    this.heard.set(conn.peer, performance.now());

    switch (msg.type) {
      case 'join_req': {
        const peerId = conn.peer;
        const alreadyInLobby = this.lobby.players.some((p) => p.id === peerId);
        if (!alreadyInLobby && this.lobby.players.length >= MAX_LOBBY_PLAYERS) {
          conn.send({
            type: 'join_reject',
            reason: `Lobby is full (${MAX_LOBBY_PLAYERS}/${MAX_LOBBY_PLAYERS} SCP-093 colors in use).`,
          } satisfies NetMessage);
          setTimeout(() => conn.close(), 120);
          return;
        }

        this.clientConns.set(peerId, conn);

        if (!alreadyInLobby) {
          const reqColor = getRequiredCanonColor(this.lobby.canonStageIndex);
          const taken = this.lobby.players.map((p) => p.color);
          const assignedColor = pickUniqueLobbyColor(taken, reqColor);

          const newPlayer: LobbyPlayerInfo = {
            id: peerId,
            slot: this.allocateSlot(this.lobby.players),
            color: assignedColor,
            hasDisc: this.lobby.activeArea !== 'hub',
            alive: true,
            extracted: false,
            isHost: false,
          };
          this.lobby.players.push(newPlayer);
        }

        const blueState = this.lobby.activeArea === 'blue' ? this.cb.getBlueSnapshotForJoiner() : undefined;
        const greenState = this.lobby.activeArea === 'green' ? this.cb.getGreenSnapshotForJoiner() : undefined;
        const violetState = this.lobby.activeArea === 'violet' ? this.cb.getVioletSnapshotForJoiner() : undefined;
        const yellowState = this.lobby.activeArea === 'yellow' ? this.cb.getYellowSnapshotForJoiner?.() : undefined;
        const redState = this.lobby.activeArea === 'red' ? this.cb.getRedSnapshotForJoiner() : undefined;
        conn.send(wireSafe({
          type: 'welcome',
          yourId: peerId,
          lobby: this.lobby,
          blueState,
          greenState,
          violetState,
          yellowState,
          redState,
          levelActions: this.levelLog,
        } satisfies NetMessage));

        this.broadcastLobbyState();
        break;
      }

      case 'pose': {
        const pose = { ...msg.pose, id: conn.peer };
        this.latestPoses.set(conn.peer, pose);
        this.cb.onPoseReceived(pose);
        break;
      }

      case 'hub_take_disc': {
        const p = this.lobby.players.find((pl) => pl.id === conn.peer);
        if (p && !p.hasDisc) {
          p.hasDisc = true;
          this.broadcastLobbyState();
        }
        break;
      }

      case 'hub_request_mirror': {
        this.hostTryActivateMirror(conn.peer, conn);
        break;
      }

      case 'blue_action': {
        const payload: BlueActionPayload = { ...msg.payload, actorId: conn.peer };
        this.handleHostBlueAction(payload);
        break;
      }

      case 'green_action': {
        const payload: GreenActionPayload = { ...msg.payload, actorId: conn.peer };
        this.handleHostGreenAction(payload);
        break;
      }

      case 'level_stream':
        this.cb.onLevelStream?.(conn.peer, msg.data);
        break;

      case 'level_action':
        this.handleHostLevelAction({ ...msg.payload, actorId: conn.peer });
        break;

      case 'violet_action': {
        const payload: VioletActionPayload = { ...msg.payload, actorId: conn.peer };
        this.handleHostVioletAction(payload);
        break;
      }

      case 'director_haunt_req': {
        this.hostTryGrantDirectorHaunt(conn.peer, msg.kind ?? 'behind');
        break;
      }

      case 'camera_flash': {
        const fwd: NetMessage = { type: 'camera_flash', peerId: conn.peer, pos: msg.pos };
        this.broadcast(fwd);
        this.cb.onCameraFlash?.(conn.peer, msg.pos);
        break;
      }

      case 'remote_shot': {
        const fwd: NetMessage = { type: 'remote_shot', peerId: conn.peer, pos: msg.pos };
        this.broadcast(fwd);
        this.cb.onRemoteShot?.(conn.peer, msg.pos);
        break;
      }

      case 'coop': {
        const ev = msg.ev;
        this.handleHostCoop('peerId' in ev ? { ...ev, peerId: conn.peer } : ev);
        break;
      }

      default:
        break;
    }
  }

  private handleClientMessage(msg: NetMessage): void {
    switch (msg.type) {
      case 'lobby_state':
        this.lobby = msg.lobby;
        this.syncVoiceMesh();
        this.cb.onLobbyUpdated(msg.lobby);
        break;

      case 'poses':
        for (const p of msg.poses) {
          if (p.id !== this.myId) {
            this.latestPoses.set(p.id, p);
            this.cb.onPoseReceived(p);
          }
        }
        break;

      case 'hub_mirror_sequence':
        if (this.lobby) {
          this.lobby.mirrorPlacerId = msg.placerId;
          this.lobby.mirrorPlaceColor = msg.color;
        }
        this.cb.onHubMirrorSequence(msg.placerId, msg.color);
        break;

      case 'hub_mirror_rejected':
        this.cb.onHubMirrorRejected(msg.requiredColor, msg.stageNumber);
        break;

      case 'enter_blue':
        if (this.lobby) {
          this.lobby.activeArea = 'blue';
          this.lobby.crossingColor = msg.crossingColor;
          this.lobby.mirrorPlacerId = null;
          this.lobby.mirrorPlaceColor = null;
        }
        this.cb.onEnterBlue(msg.crossingColor);
        break;

      case 'enter_green':
        if (this.lobby) {
          this.lobby.activeArea = 'green';
          this.lobby.crossingColor = msg.crossingColor;
          this.lobby.mirrorPlacerId = null;
          this.lobby.mirrorPlaceColor = null;
        }
        this.cb.onEnterGreen(msg.crossingColor);
        break;

      case 'enter_violet':
        if (this.lobby) {
          this.lobby.activeArea = 'violet';
          this.lobby.crossingColor = msg.crossingColor;
          this.lobby.mirrorPlacerId = null;
          this.lobby.mirrorPlaceColor = null;
        }
        this.cb.onEnterViolet(msg.crossingColor);
        break;

      case 'enter_hub':
        this.lobby = msg.lobby;
        this.syncVoiceMesh();
        this.cb.onEnterHub(msg.lobby);
        break;

      case 'retry_return_sprint':
        this.lobby = msg.lobby;
        this.cb.onRetryReturnSprint(msg.lobby);
        break;

      case 'blue_action':
        this.cb.onBlueAction(msg.payload);
        break;

      case 'blue_snapshot':
        this.cb.onBlueSnapshot(msg.state);
        break;

      case 'green_action':
        this.cb.onGreenAction(msg.payload);
        break;

      case 'green_snapshot':
        this.cb.onGreenSnapshot(msg.state);
        break;

      case 'violet_action':
        this.cb.onVioletAction(msg.payload);
        break;

      case 'violet_snapshot':
        this.cb.onVioletSnapshot(msg.state);
        break;

      case 'yellow_snapshot':
        this.cb.onYellowSnapshot?.(msg.state);
        break;

      case 'red_snapshot':
        this.cb.onRedSnapshot(msg.state);
        break;

      case 'green_monster_sync':
        this.cb.onGreenMonsterSync?.(msg.state);
        break;

      case 'violet_climax_sync':
        this.cb.onVioletClimaxSync?.(msg.state);
        break;


      case 'enter_level':
        if (this.lobby) {
          this.lobby.activeArea = msg.area;
          this.lobby.crossingColor = msg.crossingColor;
          this.lobby.mirrorPlacerId = null;
          this.lobby.mirrorPlaceColor = null;
        }
        this.levelLog = [];
        this.cb.onEnterLevel(msg.area, msg.crossingColor);
        break;

      case 'level_stream':
        this.cb.onLevelStream?.('host', msg.data);
        break;

      case 'level_action':
        this.cb.onLevelAction(msg.payload);
        break;

      case 'giant_event':
        this.cb.onGiantEvent(msg.event);
        break;

      case 'giant_pose':
        this.cb.onGiantPose(msg.pos, msg.yaw, msg.headYaw, msg.shotsHit);
        break;

      case 'director_haunt':
        this.cb.onDirectorHaunt(msg.targetId, msg.kind ?? 'behind');
        break;

      case 'camera_flash':
        if (msg.peerId !== this.myId) this.cb.onCameraFlash?.(msg.peerId, msg.pos);
        break;

      case 'remote_shot':
        if (msg.peerId !== this.myId) this.cb.onRemoteShot?.(msg.peerId, msg.pos);
        break;

      case 'coop':
        this.cb.onCoop?.(msg.ev);
        break;

      default:
        break;
    }
  }

  private handleClientDisconnect(peerId: string): void {
    if (!this.clientConns.has(peerId)) return;
    this.clientConns.delete(peerId);
    this.heard.delete(peerId);
    this.latestPoses.delete(peerId);

    const call = this.voiceCalls.get(peerId);
    if (call) {
      try {
        call.close();
      } catch {
        // ignore
      }
      this.voiceCalls.delete(peerId);
    }
    this.voice.removeRemoteStream(peerId);

    if (this.lobby) {
      this.lobby.players = this.lobby.players.filter((p) => p.id !== peerId);
      if (this.lobby.mirrorPlacerId === peerId) {
        this.lobby.mirrorPlacerId = null;
        this.lobby.mirrorPlaceColor = null;
      }
      this.ensureRequiredColorHeld();
      this.broadcastLobbyState();
    }
    this.cb.onPeerDisconnected(peerId);
  }

  // ---- High-level gameplay triggers (called by GameApp) ----

  public notifyTakeDisc(): void {
    if (!this.isOnline() || !this.lobby) return;
    if (this.isHost()) {
      const me = this.lobby.players.find((p) => p.id === this.myId);
      if (me && !me.hasDisc) {
        me.hasDisc = true;
        this.broadcastLobbyState();
      }
    } else {
      this.sendToHost({ type: 'hub_take_disc', peerId: this.myId });
    }
  }

  public requestMirrorActivation(): void {
    if (!this.isOnline() || !this.lobby) return;
    if (this.isHost()) {
      this.hostTryActivateMirror(this.myId);
    } else {
      this.sendToHost({ type: 'hub_request_mirror', peerId: this.myId });
    }
  }

  private hostTryActivateMirror(requesterId: string, replyConn?: DataConnection): void {
    if (!this.lobby || this.lobby.activeArea !== 'hub' || this.lobby.mirrorPlacerId) return;
    const player = this.lobby.players.find((p) => p.id === requesterId);
    if (!player || !player.hasDisc) return;

    const requiredColor = getRequiredCanonColor(this.lobby.canonStageIndex);
    if (player.color !== requiredColor) {
      const rejectMsg: NetMessage = {
        type: 'hub_mirror_rejected',
        requiredColor,
        stageNumber: this.lobby.canonStageIndex + 1,
      };
      if (replyConn) {
        replyConn.send(rejectMsg);
      } else {
        this.cb.onHubMirrorRejected(requiredColor, this.lobby.canonStageIndex + 1);
      }
      return;
    }

    this.lobby.mirrorPlacerId = requesterId;
    this.lobby.mirrorPlaceColor = player.color;
    this.broadcast({ type: 'hub_mirror_sequence', placerId: requesterId, color: player.color });
    this.cb.onHubMirrorSequence(requesterId, player.color);
    this.broadcastLobbyState();
  }

  public hostCommitEnterBlue(crossingColor: DiscColor): void {
    if (!this.isHost() || !this.lobby) return;
    this.lobby.activeArea = 'blue';
    this.lobby.crossingColor = crossingColor;
    this.lobby.mirrorPlacerId = null;
    this.lobby.mirrorPlaceColor = null;
    for (const p of this.lobby.players) {
      p.hasDisc = true;
      p.alive = true;
      p.extracted = false;
    }
    this.nextDirectorHauntAt = Math.max(this.nextDirectorHauntAt, Date.now() + 125_000);
    this.broadcastLobbyState();
    this.broadcast({ type: 'enter_blue', crossingColor });
    this.cb.onEnterBlue(crossingColor);
  }

  public hostCommitEnterGreen(crossingColor: DiscColor): void {
    if (!this.isHost() || !this.lobby) return;
    this.lobby.activeArea = 'green';
    this.lobby.crossingColor = crossingColor;
    this.lobby.mirrorPlacerId = null;
    this.lobby.mirrorPlaceColor = null;
    for (const p of this.lobby.players) {
      p.hasDisc = true;
      p.alive = true;
      p.extracted = false;
    }
    this.nextDirectorHauntAt = Math.max(this.nextDirectorHauntAt, Date.now() + 125_000);
    this.broadcastLobbyState();
    this.broadcast({ type: 'enter_green', crossingColor });
    this.cb.onEnterGreen(crossingColor);
  }

  public hostCommitEnterViolet(crossingColor: DiscColor): void {
    if (!this.isHost() || !this.lobby) return;
    this.lobby.activeArea = 'violet';
    this.lobby.crossingColor = crossingColor;
    this.lobby.mirrorPlacerId = null;
    this.lobby.mirrorPlaceColor = null;
    for (const p of this.lobby.players) {
      p.hasDisc = true;
      p.alive = true;
      p.extracted = false;
    }
    this.nextDirectorHauntAt = Math.max(this.nextDirectorHauntAt, Date.now() + 125_000);
    this.broadcastLobbyState();
    this.broadcast({ type: 'enter_violet', crossingColor });
    this.cb.onEnterViolet(crossingColor);
  }

  /** Actions already taken in the current Yellow or Red, so a late joiner can catch up. */
  public levelLog: string[] = [];

  public hostCommitEnterLevel(area: SharedLevelArea, crossingColor: DiscColor): void {
    if (!this.isHost() || !this.lobby) return;
    this.lobby.activeArea = area;
    this.lobby.crossingColor = crossingColor;
    this.lobby.mirrorPlacerId = null;
    this.lobby.mirrorPlaceColor = null;
    for (const p of this.lobby.players) {
      p.hasDisc = true;
      p.alive = true;
      p.extracted = false;
    }
    this.nextDirectorHauntAt = Math.max(this.nextDirectorHauntAt, Date.now() + 125_000);
    this.levelLog = [];
    this.broadcastLobbyState();
    this.broadcast({ type: 'enter_level', area, crossingColor });
    this.cb.onEnterLevel(area, crossingColor);
  }

  public sendLevelAction(action: string): void {
    if (!this.isOnline()) return;
    const payload: LevelActionPayload = { action, actorId: this.myId };
    if (this.isHost()) this.handleHostLevelAction(payload);
    else this.sendToHost({ type: 'level_action', payload });
  }

  /** From the host to everybody, or from anybody else to the host. Never logged. */
  public sendLevelStream(data: unknown): void {
    if (!this.isOnline()) return;
    if (this.isHost()) this.broadcast({ type: 'level_stream', data });
    else this.sendToHost({ type: 'level_stream', data });
  }

  /** Everybody who is dead stands up here. */
  public hostRaiseDead(pos: [number, number, number]): void {
    if (!this.isHost() || !this.lobby) return;
    const puller = this.lobby.players.find((p) => p.alive && !p.extracted);
    if (!puller) return;
    for (const p of this.lobby.players) {
      if (!p.alive) this.handleHostCoop({ kind: 'revive_req', peerId: puller.id, targetId: p.id, pos });
    }
  }

  private handleHostLevelAction(payload: LevelActionPayload): void {
    if (!this.lobby) return;
    const p = this.lobby.players.find((pl) => pl.id === payload.actorId);
    if (payload.action === 'player_extracted' || payload.action === 'player_killed') {
      if (p && p.alive && !p.extracted) {
        if (payload.action === 'player_extracted') p.extracted = true;
        else p.alive = false;
        this.broadcastLobbyState();
      }
    } else {
      this.levelLog.push(payload.action);
    }
    this.broadcast({ type: 'level_action', payload });
    this.cb.onLevelAction(payload);
  }

  public hostReturnToHub(advanceCanonStage: boolean): void {
    if (!this.isHost() || !this.lobby) return;
    if (advanceCanonStage) {
      this.lobby.canonStageIndex = (this.lobby.canonStageIndex + 1) % MAX_LOBBY_PLAYERS;
    }
    const reqColor = getRequiredCanonColor(this.lobby.canonStageIndex);
    const assigned = assignRandomLobbyColors(
      this.lobby.players.map((p) => p.id),
      reqColor
    );

    this.lobby.activeArea = 'hub';
    this.lobby.crossingColor = reqColor;
    this.lobby.mirrorPlacerId = null;
    this.lobby.mirrorPlaceColor = null;
    for (const p of this.lobby.players) {
      p.color = assigned[p.id] ?? reqColor;
      p.hasDisc = false;
      p.alive = true;
      p.extracted = false;
    }
    this.broadcast({ type: 'enter_hub', lobby: this.lobby });
    this.cb.onEnterHub(this.lobby);
  }

  public hostRetryReturnSprint(): void {
    if (!this.isHost() || !this.lobby) return;
    for (const p of this.lobby.players) {
      p.alive = true;
      p.extracted = false;
    }
    this.broadcast({ type: 'retry_return_sprint', lobby: this.lobby });
    this.cb.onRetryReturnSprint(this.lobby);
  }

  /** Ask the host to grant a signature solo haunt (mimic order, behind-watcher, or sudden silence) to strictly ONE alive player. */
  public requestDirectorHaunt(kind: DirectorHauntKind = 'behind'): void {
    if (!this.isOnline() || !this.lobby) return;
    if (this.isHost()) {
      this.hostTryGrantDirectorHaunt(this.myId, kind);
    } else {
      this.sendToHost({ type: 'director_haunt_req', peerId: this.myId, kind });
    }
  }

  private hostTryGrantDirectorHaunt(requesterId: string, kind: DirectorHauntKind): void {
    if (!this.isHost() || !this.lobby || this.lobby.activeArea === 'hub') return;
    const now = Date.now();
    if (now < this.nextDirectorHauntAt) return;
    const alive = this.lobby.players.filter((p) => p.alive && !p.extracted);
    if (alive.length === 0) return;

    // Pick strictly ONE player — avoid hitting the same person twice in a row when teammates are alive
    const nonRepeat = alive.length > 1 ? alive.filter((p) => p.id !== this.lastDirectorHauntTarget) : alive;
    const preferred = nonRepeat.find((p) => p.id === requesterId);
    const target = preferred ?? nonRepeat[Math.floor(Math.random() * nonRepeat.length)];

    this.lastDirectorHauntTarget = target.id;
    // Tighter global room cooldown (~1.5–2.4 min) so co-op squads regularly doubt what only one player hears/sees!
    this.nextDirectorHauntAt = now + 95_000 + Math.random() * 50_000;

    if (target.id === this.myId) {
      this.cb.onDirectorHaunt(target.id, kind);
    } else {
      const conn = this.clientConns.get(target.id);
      if (conn && conn.open) {
        conn.send({ type: 'director_haunt', targetId: target.id, kind } satisfies NetMessage);
      }
    }
  }

  public sendCameraFlash(pos: [number, number, number]): void {
    if (!this.isOnline()) return;
    const msg: NetMessage = { type: 'camera_flash', peerId: this.myId, pos };
    if (this.isHost()) {
      this.broadcast(msg);
    } else {
      this.sendToHost(msg);
    }
  }

  public sendRemoteShot(pos: [number, number, number]): void {
    if (!this.isOnline()) return;
    const msg: NetMessage = { type: 'remote_shot', peerId: this.myId, pos };
    if (this.isHost()) {
      this.broadcast(msg);
    } else {
      this.sendToHost(msg);
    }
  }

  public sendCoop(ev: CoopEvent): void {
    if (!this.isOnline()) return;
    if (this.isHost()) this.handleHostCoop(ev);
    else this.sendToHost({ type: 'coop', ev });
  }

  private handleHostCoop(ev: CoopEvent): void {
    if (!this.lobby || this.lobby.activeArea === 'hub') return;
    if (ev.kind === 'revive_req') {
      const { targetId, peerId } = ev;
      const dead = this.lobby.players.find((p) => p.id === targetId);
      const puller = this.lobby.players.find((p) => p.id === peerId);
      if (!dead || dead.alive || !puller?.alive || puller.extracted) return;
      dead.alive = true;
      dead.extracted = false;
      this.broadcastLobbyState();
      ev = { kind: 'revived', targetId: ev.targetId, pos: ev.pos };
    } else if (ev.kind === 'revived') {
      return;
    } else if (ev.kind === 'whisper' || ev.kind === 'lull_knock') {
      const { peerId, targetId } = ev;
      const from = this.lobby.players.find((p) => p.id === peerId);
      const to = this.lobby.players.find((p) => p.id === targetId);
      if (!from || !to?.alive || to.extracted) return;
      // Only the dead whisper. The host gives the knock when nobody dead has taken it.
      if (from.alive && (ev.kind === 'whisper' || peerId !== this.myId)) return;
    }
    this.broadcast({ type: 'coop', ev });
    this.cb.onCoop?.(ev);
  }

  public sendBlueAction(payload: Omit<BlueActionPayload, 'actorId'>): void {
    if (!this.isOnline()) return;
    const full: BlueActionPayload = { ...payload, actorId: this.myId };
    if (this.isHost()) {
      this.handleHostBlueAction(full);
    } else {
      this.sendToHost({ type: 'blue_action', payload: full });
    }
  }

  private handleHostBlueAction(payload: BlueActionPayload): void {
    if (!this.lobby) return;
    if (payload.action === 'player_extracted') {
      const p = this.lobby.players.find((pl) => pl.id === payload.actorId);
      if (p && p.alive && !p.extracted) {
        p.extracted = true;
        this.broadcastLobbyState();
      }
    } else if (payload.action === 'player_killed') {
      this.hostMarkPlayerKilled(payload.actorId);
    }
    this.broadcast({ type: 'blue_action', payload });
    this.cb.onBlueAction(payload);
  }

  public sendGreenAction(payload: Omit<GreenActionPayload, 'actorId'>): void {
    if (!this.isOnline()) return;
    const full: GreenActionPayload = { ...payload, actorId: this.myId };
    if (this.isHost()) {
      this.handleHostGreenAction(full);
    } else {
      this.sendToHost({ type: 'green_action', payload: full });
    }
  }

  private handleHostGreenAction(payload: GreenActionPayload): void {
    if (!this.lobby) return;
    if (payload.action === 'player_extracted') {
      const p = this.lobby.players.find((pl) => pl.id === payload.actorId);
      if (p && p.alive && !p.extracted) {
        p.extracted = true;
        this.broadcastLobbyState();
      }
    } else if (payload.action === 'player_killed') {
      this.hostMarkPlayerKilled(payload.actorId);
    }
    this.broadcast({ type: 'green_action', payload });
    this.cb.onGreenAction(payload);
  }

  public sendVioletAction(payload: Omit<VioletActionPayload, 'actorId'>): void {
    if (!this.isOnline()) return;
    const full: VioletActionPayload = { ...payload, actorId: this.myId };
    if (this.isHost()) {
      this.handleHostVioletAction(full);
    } else {
      this.sendToHost({ type: 'violet_action', payload: full });
    }
  }

  private handleHostVioletAction(payload: VioletActionPayload): void {
    if (!this.lobby) return;
    if (payload.action === 'player_extracted') {
      const p = this.lobby.players.find((pl) => pl.id === payload.actorId);
      if (p && p.alive && !p.extracted) {
        p.extracted = true;
        this.broadcastLobbyState();
      }
    } else if (payload.action === 'player_killed') {
      this.hostMarkPlayerKilled(payload.actorId);
    }
    this.broadcast({ type: 'violet_action', payload });
    this.cb.onVioletAction(payload);
  }

  public hostMarkPlayerKilled(peerId: string): void {
    if (!this.isHost() || !this.lobby) return;
    const p = this.lobby.players.find((pl) => pl.id === peerId);
    if (p && p.alive) {
      p.alive = false;
      this.broadcastLobbyState();
    }
  }

  /** Periodic + event-driven Violet state sync so late joiners and clients converge. */
  public hostBroadcastVioletSnapshot(state: VioletWorldSnapshot): void {
    if (!this.isHost()) return;
    this.broadcast({ type: 'violet_snapshot', state });
  }

  /** Periodic + event-driven Red state sync (where the lobby has got to). */
  public hostBroadcastRedSnapshot(state: RedWorldSnapshot): void {
    if (!this.isHost()) return;
    this.broadcast({ type: 'red_snapshot', state });
  }

  /** Periodic + event-driven Yellow state sync (floor, safe, gun, Auditor, deck). */
  public hostBroadcastYellowSnapshot(state: YellowWorldSnapshot): void {
    if (!this.isHost()) return;
    this.broadcast({ type: 'yellow_snapshot', state });
  }

  /** Host-authoritative Green Unclean sync (shared squad aggro, crawl position, stealth). */
  public hostBroadcastGreenMonsterSync(state: GreenUncleanSyncState): void {
    if (!this.isHost()) return;
    this.broadcast({ type: 'green_monster_sync', state });
  }

  /** Host-authoritative Violet Climax Giant sync (single shared colossus on Vesper Ave). */
  public hostBroadcastVioletClimaxSync(state: VioletClimaxSyncState): void {
    if (!this.isHost()) return;
    this.broadcast({ type: 'violet_climax_sync', state });
  }

  public hostBroadcastGiantEvent(event: GiantSyncEvent): void {
    if (!this.isHost()) return;
    if (event.kind === 'snap_kill' && event.targetId) {
      this.hostMarkPlayerKilled(event.targetId);
    }
    this.broadcast({ type: 'giant_event', event });
  }

  public hostBroadcastGiantPose(pos: [number, number, number], yaw: number, headYaw: number, shotsHit: number): void {
    if (!this.isHost()) return;
    this.broadcast({ type: 'giant_pose', pos, yaw, headYaw, shotsHit });
  }

  public updatePoseTick(dt: number, localPose: PlayerPose): void {
    if (!this.isOnline()) return;
    this.latestPoses.set(this.myId, localPose);
    this.poseBroadcastAccum += dt;
    if (this.poseBroadcastAccum < 0.05) return; // 20 Hz
    this.poseBroadcastAccum = 0;

    if (this.isHost()) {
      const poses = [...this.latestPoses.values()];
      if (poses.length > 0) {
        this.broadcast({ type: 'poses', poses });
      }
    } else {
      this.sendToHost({ type: 'pose', pose: localPose });
    }
  }

  private broadcastLobbyState(): void {
    if (!this.lobby) return;
    this.syncVoiceMesh();
    this.broadcast({ type: 'lobby_state', lobby: this.lobby });
    this.cb.onLobbyUpdated(this.lobby);
  }

  private broadcast(msg: NetMessage): void {
    const safe = wireSafe(msg);
    for (const conn of this.clientConns.values()) {
      if (conn.open) {
        try {
          conn.send(safe);
        } catch (err) {
          this.reportSendError(msg.type, err);
        }
      }
    }
  }

  private sendToHost(msg: NetMessage): void {
    if (this.hostConn && this.hostConn.open) {
      try {
        this.hostConn.send(wireSafe(msg));
      } catch (err) {
        this.reportSendError(msg.type, err);
      }
    }
  }

  /** A closing peer may throw here, but so does a message that cannot be packed: say so once per type. */
  private reportSendError(type: string, err: unknown): void {
    if (this.sendErrorsSeen.has(type)) return;
    this.sendErrorsSeen.add(type);
    console.warn(`[net] could not send ${type}`, err);
  }

  public disconnect(): void {
    this.poseBroadcastAccum = 0;
    this.latestPoses.clear();
    this.heard.clear();

    for (const call of this.voiceCalls.values()) {
      try {
        call.close();
      } catch {
        // ignore
      }
    }
    this.voiceCalls.clear();
    this.voice.disposeAllRemote();

    for (const conn of this.clientConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.clientConns.clear();

    this.pendingHostConnHandler = null;
    for (const timer of this.dialbackTimers.values()) window.clearTimeout(timer);
    this.dialbackTimers.clear();
    for (const conn of this.dialbacks.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.dialbacks.clear();

    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }

    this.role = 'offline';
    this.myId = '';
    this.roomCode = '';
    this.lobby = null;
  }
}
