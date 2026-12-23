/**
 * Short pieces of what each teammate has already said this session, so that something else can say them back.
 *
 * Clips live in memory only. They are never written to disk or sent anywhere, they are dropped when the teammate
 * leaves, and the whole thing is off when the player turns off "Voices can be repeated" in Settings.
 */
const KEEP = 8;
const MIN_SEC = 0.55;
const MAX_SEC = 2.8;
const TAIL_SEC = 0.32;
const LEVEL = 0.02;

interface Ear {
  node: ScriptProcessorNode;
  sink: GainNode;
  source: AudioNode;
  live: Float32Array[];
  length: number;
  quiet: number;
  clips: AudioBuffer[];
}

export class VoiceEcho {
  private ears = new Map<string, Ear>();
  public enabled = true;

  public attach(id: string, ctx: AudioContext, source: AudioNode): void {
    this.detach(id);
    if (typeof ctx.createScriptProcessor !== 'function') return;
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain();
    sink.gain.value = 0;
    const ear: Ear = { node, sink, source, live: [], length: 0, quiet: 0, clips: [] };
    node.onaudioprocess = (e) => {
      if (!this.enabled) {
        if (ear.length) this.drop(ear);
        return;
      }
      const block = e.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < block.length; i += 4) sum += block[i] * block[i];
      const loud = Math.sqrt(sum / (block.length / 4)) > LEVEL;
      if (!loud && ear.length === 0) return;
      ear.live.push(block.slice());
      ear.length += block.length;
      ear.quiet = loud ? 0 : ear.quiet + block.length;
      const rate = ctx.sampleRate;
      if (ear.quiet > TAIL_SEC * rate || ear.length > MAX_SEC * rate) this.keep(ear, ctx);
    };
    source.connect(node);
    // A processor that leads nowhere is never run
    node.connect(sink);
    sink.connect(ctx.destination);
    this.ears.set(id, ear);
  }

  private drop(ear: Ear): void {
    ear.live = [];
    ear.length = 0;
    ear.quiet = 0;
  }

  private keep(ear: Ear, ctx: AudioContext): void {
    if (ear.length - ear.quiet >= MIN_SEC * ctx.sampleRate) {
      const buf = ctx.createBuffer(1, ear.length, ctx.sampleRate);
      const out = buf.getChannelData(0);
      let at = 0;
      let peak = 0.05;
      for (const b of ear.live) {
        out.set(b, at);
        at += b.length;
        for (let i = 0; i < b.length; i += 8) peak = Math.max(peak, Math.abs(b[i]));
      }
      const gain = Math.min(4, 0.6 / peak);
      for (let i = 0; i < out.length; i++) out[i] *= gain;
      ear.clips.push(buf);
      if (ear.clips.length > KEEP) ear.clips.splice((Math.random() * (KEEP - 2)) | 0, 1);
    }
    this.drop(ear);
  }

  /** Something one of `ids` has said, never the last thing, which they would remember. */
  public clip(ids: string[]): AudioBuffer | null {
    const pool: AudioBuffer[] = [];
    for (const id of ids) {
      const c = this.ears.get(id)?.clips ?? [];
      pool.push(...(c.length > 2 ? c.slice(0, -1) : c));
    }
    return pool.length ? pool[(Math.random() * pool.length) | 0] : null;
  }

  public detach(id: string): void {
    const ear = this.ears.get(id);
    if (!ear) return;
    ear.node.onaudioprocess = null;
    try {
      ear.source.disconnect(ear.node);
    } catch {
      // the source has already gone
    }
    ear.node.disconnect();
    ear.sink.disconnect();
    this.ears.delete(id);
  }

  public clear(): void {
    for (const ear of this.ears.values()) {
      ear.clips = [];
      this.drop(ear);
    }
  }
}
