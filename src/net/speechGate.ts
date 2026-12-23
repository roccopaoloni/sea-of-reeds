/**
 * Decides whether a microphone is carrying a voice, in whatever room it happens to be in.
 *
 * In Violet, speaking can kill you, so a fan, a hot microphone or a key press must not count.
 * It learns the steady level of the room (quick to fall, slow to rise) and only opens well above it,
 * and only when the sound lasts longer than a knock.
 */
export class SpeechGate {
  private floor = 0.004;
  private above = 0;
  private hold = 0;
  private open = false;
  /** How far over a murmur it is right now, 0 to 1. */
  public loudness = 0;

  /** `echoRisk`: someone else's voice is playing, and may be leaking from speakers into this microphone. */
  public update(samples: Uint8Array, dt: number, echoRisk: boolean): boolean {
    let mean = 0;
    for (let i = 0; i < samples.length; i++) mean += samples[i];
    mean /= samples.length;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += ((samples[i] - mean) / 128) ** 2;
    const rms = Math.sqrt(sum / samples.length);

    if (rms < this.floor) this.floor += (rms - this.floor) * Math.min(1, dt * 6);
    else this.floor = Math.min(rms, this.floor * (1 + 0.35 * dt));
    this.floor = Math.min(0.12, Math.max(0.003, this.floor));

    const limit = Math.max(0.014, this.floor * 2.0) * (echoRisk ? 2 : 1);
    const loud = Math.min(1, Math.max(0.05, (rms / limit - 1) / 9));
    this.loudness += (loud - this.loudness) * Math.min(1, dt * (loud > this.loudness ? 9 : 2.5));
    if (rms > limit) {
      this.above += dt;
      if (this.above > 0.12) this.hold = 0.25;
    } else {
      this.above = Math.max(0, this.above - dt * 2);
      this.hold -= dt;
    }
    this.open = this.hold > 0;
    return this.open;
  }

  /** The microphone was closed. Keep what was learned about the room. */
  public close(): void {
    this.above = this.hold = this.loudness = 0;
    this.open = false;
  }
}
