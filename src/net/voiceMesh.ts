import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import type { LobbySnapshot } from './protocol';

/** A call that has not connected, or has lost its connection, for this long is given up. */
const STALL_MS = 15_000;
/** How long a direct call gets before the host is asked to pass the voice on. */
const RELAY_AFTER_MS = 6_000;
/** How long after its own turn the other side waits before dialling as well. */
const OTHER_TURN_MS = 13_000;
const MAX_BACKOFF_MS = 60_000;

export interface VoiceSink {
  attachRemoteStream(peerId: string, stream: MediaStream): void;
  removeRemoteStream(peerId: string): void;
}

interface Link {
  call: MediaConnection;
  /** PeerJS reports this as soon as the call is answered, whether or not any sound can arrive. */
  stream: MediaStream | null;
  connected: boolean;
  /** Since when it has been without a connection. */
  downAt: number;
  /** False when the call was answered before the microphone was ready. */
  sending: boolean;
}

interface Retry {
  fails: number;
  nextAt: number;
}

/**
 * Who can hear whom. Every pair of players has its own direct call, so two players whose networks refuse each other
 * are deaf to each other while everybody else hears both. The game itself runs through the host, whom everybody can
 * reach, so when a direct call does not connect the host passes the voice on until it does.
 */
export class VoiceMesh {
  public localStream: MediaStream | null = null;

  private peer: Peer | null = null;
  private lobby: LobbySnapshot | null = null;
  private myId = '';
  private direct = new Map<string, Link>();
  private retries = new Map<string, Retry>();
  /** Since when there has been no direct voice from somebody. */
  private deafSince = new Map<string, number>();
  /** Guest: voices the host is passing on, by whose voice it is. */
  private relayIn = new Map<string, Link>();
  /** Host: voices being passed on, by listener and then by speaker. */
  private relayOut = new Map<string, Map<string, { link: Link; source: MediaStream }>>();
  private playing = new Map<string, MediaStream>();
  private asked = false;

  constructor(
    private voice: VoiceSink,
    private askHost: (peerIds: string[]) => void
  ) {}

  public sync(peer: Peer, lobby: LobbySnapshot, myId: string): void {
    this.peer = peer;
    this.lobby = lobby;
    this.myId = myId;
    const here = new Set(lobby.players.map((p) => p.id));
    for (const id of new Set([...this.direct.keys(), ...this.relayIn.keys(), ...this.relayOut.keys(), ...this.retries.keys()])) {
      if (!here.has(id)) this.drop(id);
    }
    const now = Date.now();
    for (const id of here) {
      if (id === myId || this.direct.has(id)) continue;
      let retry = this.retries.get(id);
      if (!retry) {
        // The smaller id calls first
        retry = { fails: 0, nextAt: myId < id ? now : now + OTHER_TURN_MS };
        this.retries.set(id, retry);
      }
      if (now >= retry.nextAt) this.dial(id);
    }
  }

  /** Every couple of seconds: give up on dead calls, dial again, and ask the host for whoever is still missing. */
  public tick(peer: Peer, lobby: LobbySnapshot, myId: string): void {
    const now = Date.now();
    for (const [id, link] of [...this.direct]) if (this.stalled(link, now)) this.directLost(id, link);
    for (const [id, link] of [...this.relayIn]) if (this.stalled(link, now)) this.relayLost(id, link);
    this.sync(peer, lobby, myId);

    if (myId === lobby.hostId) return;
    const missing: string[] = [];
    for (const p of lobby.players) {
      if (p.id === myId || p.id === lobby.hostId) continue;
      if (this.live(this.direct.get(p.id))) {
        this.deafSince.delete(p.id);
        continue;
      }
      const since = this.deafSince.get(p.id) ?? now;
      this.deafSince.set(p.id, since);
      if (now - since >= RELAY_AFTER_MS) missing.push(p.id);
    }
    // Asked again every time, because the host may not have had the voice yet. Once with nobody, to say it is over.
    if (missing.length > 0 || this.asked) this.askHost(missing);
    this.asked = missing.length > 0;
  }

  public setLocalStream(stream: MediaStream | null): void {
    this.localStream = stream;
    if (!stream) return;
    for (const [id, link] of [...this.direct]) if (!link.sending) this.directLost(id, link);
  }

  public receive(call: MediaConnection): void {
    const of = (call.metadata as { relayOf?: unknown } | undefined)?.relayOf;
    if (typeof of === 'string') {
      if (!this.lobby || call.peer !== this.lobby.hostId || of === this.myId) {
        call.close();
        return;
      }
      const old = this.relayIn.get(of);
      const link = this.watch(call, false, () => this.play(of), () => this.relayLost(of, link));
      this.relayIn.set(of, link);
      old?.call.close();
      call.answer();
      return;
    }
    const id = call.peer;
    const old = this.direct.get(id);
    const link = this.watch(call, this.localStream !== null, () => this.directChanged(id, link), () => this.directLost(id, link));
    this.direct.set(id, link);
    old?.call.close();
    call.answer(this.localStream ?? undefined);
  }

  /** Host: `to` cannot hear these players directly, and can hear everybody else. */
  public hostRelay(to: string, peerIds: string[]): void {
    if (!this.peer || !this.lobby || this.myId !== this.lobby.hostId) return;
    const wanted = new Set(peerIds.filter((id) => id !== to && id !== this.myId && this.lobby!.players.some((p) => p.id === id)));
    const out = this.relayOut.get(to) ?? new Map<string, { link: Link; source: MediaStream }>();
    this.relayOut.set(to, out);
    const now = Date.now();
    for (const [of, r] of [...out]) {
      const from = this.direct.get(of);
      if (wanted.has(of) && this.live(from) && from.stream === r.source && !this.stalled(r.link, now)) continue;
      out.delete(of);
      r.link.call.close();
    }
    for (const of of wanted) {
      const from = this.direct.get(of);
      if (out.has(of) || !this.live(from)) continue;
      const call = this.peer.call(to, from.stream, { metadata: { relayOf: of } });
      if (!call) continue;
      const link = this.watch(call, true, () => {}, () => {
        if (out.get(of)?.link !== link) return;
        out.delete(of);
        call.close();
      });
      out.set(of, { link, source: from.stream });
    }
  }

  public drop(id: string): void {
    const links = [this.direct.get(id), this.relayIn.get(id)];
    for (const r of this.relayOut.get(id)?.values() ?? []) links.push(r.link);
    for (const out of this.relayOut.values()) {
      links.push(out.get(id)?.link);
      out.delete(id);
    }
    this.direct.delete(id);
    this.relayIn.delete(id);
    this.relayOut.delete(id);
    this.retries.delete(id);
    this.deafSince.delete(id);
    for (const link of links) link?.call.close();
    this.play(id);
  }

  public clear(): void {
    const ids = new Set([...this.direct.keys(), ...this.relayIn.keys(), ...this.relayOut.keys(), ...this.playing.keys()]);
    for (const id of ids) this.drop(id);
    this.retries.clear();
    this.deafSince.clear();
    this.asked = false;
    this.peer = null;
    this.lobby = null;
    this.myId = '';
  }

  private dial(id: string): void {
    if (!this.peer || !this.localStream) return;
    // Nothing comes back while the signalling server is out of reach
    const call = this.peer.call(id, this.localStream);
    if (!call) return;
    const link = this.watch(call, true, () => this.directChanged(id, link), () => this.directLost(id, link));
    this.direct.set(id, link);
  }

  private watch(call: MediaConnection, sending: boolean, changed: () => void, lost: () => void): Link {
    const link: Link = { call, stream: null, connected: false, downAt: Date.now(), sending };
    call.on('stream', (stream) => {
      link.stream = stream;
      changed();
    });
    call.on('iceStateChanged', (state) => {
      if (state === 'connected' || state === 'completed') {
        link.connected = true;
        link.downAt = 0;
        changed();
      } else if (state === 'disconnected') {
        // Often comes back by itself
        link.downAt = Date.now();
      }
    });
    call.on('close', lost);
    call.on('error', lost);
    return link;
  }

  private live(link: Link | undefined): link is Link & { stream: MediaStream } {
    return link !== undefined && link.connected && link.stream !== null;
  }

  private stalled(link: Link, now: number): boolean {
    return link.downAt > 0 && now - link.downAt > STALL_MS;
  }

  private directChanged(id: string, link: Link): void {
    if (this.direct.get(id) !== link) return;
    if (link.connected) this.retries.delete(id);
    this.play(id);
  }

  private directLost(id: string, link: Link): void {
    if (this.direct.get(id) !== link) return;
    this.direct.delete(id);
    const fails = (this.retries.get(id)?.fails ?? 0) + 1;
    // Take turns: some networks only let the call through in one direction
    const myTurn = this.myId < id === (fails % 2 === 0);
    const wait = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** fails);
    this.retries.set(id, { fails, nextAt: Date.now() + wait + (myTurn ? 0 : OTHER_TURN_MS) });
    link.call.close();
    this.play(id);
  }

  private relayLost(id: string, link: Link): void {
    if (this.relayIn.get(id) !== link) return;
    this.relayIn.delete(id);
    link.call.close();
    this.play(id);
  }

  /** The direct call if it works, what the host passes on if not. */
  private play(id: string): void {
    const direct = this.direct.get(id);
    const relay = this.relayIn.get(id);
    const stream = this.live(direct) ? direct.stream : this.live(relay) ? relay.stream : null;
    if (stream === (this.playing.get(id) ?? null)) return;
    if (stream) {
      this.playing.set(id, stream);
      this.voice.attachRemoteStream(id, stream);
    } else {
      this.playing.delete(id);
      this.voice.removeRemoteStream(id);
    }
  }
}
