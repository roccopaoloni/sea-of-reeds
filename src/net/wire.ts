/**
 * Values that ease towards zero never arrive: after a few minutes they are denormals, which PeerJS's
 * packer reads back as Infinity and then refuses to send. One such number stops the whole message.
 */
export function wireSafe<T>(v: T): T {
  if (typeof v === 'number') {
    return (Number.isFinite(v) && Math.abs(v) > 1e-6 ? v : 0) as T;
  }
  if (Array.isArray(v)) return v.map(wireSafe) as T;
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = wireSafe(x);
    return out as T;
  }
  return v;
}
