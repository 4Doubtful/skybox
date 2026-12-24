// Small helpers for geocode abuse limits. Keys are hashed before they are kept,
// so no IP address sits in memory in readable form.

export async function hashKey(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Sliding-window limiter, per isolate. Cloudflare's Rate Limiting binding is
// the cross-request layer; this also covers local runs and Node tests.
export function createMemoryLimiter(options = {}) {
  const { limit = 10, windowMs = 60_000, now = Date.now, maxKeys = 500 } = options;
  const hits = new Map();

  return function allow(key) {
    const t = now();
    let list = hits.get(key);
    if (!list) {
      list = [];
      hits.set(key, list);
    }
    const cutoff = t - windowMs;
    while (list.length && list[0] <= cutoff) list.shift();
    if (list.length >= limit) {
      // touch the key so it stays recent
      return { ok: false, retryAfter: Math.max(1, Math.ceil((list[0] + windowMs - t) / 1000)) };
    }
    list.push(t);
    if (hits.size > maxKeys) {
      const oldest = hits.keys().next().value;
      if (oldest !== key) hits.delete(oldest);
    }
    return { ok: true, retryAfter: 0 };
  };
}

// Nominatim asks for at most one request per second for the whole application.
// This spaces calls within an isolate (Cloudflare locations are separate).
export function createSpacer(options = {}) {
  const { minGapMs = 1000, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  let nextAt = 0;
  return async function waitTurn() {
    const t = now();
    const start = Math.max(t, nextAt);
    nextAt = start + minGapMs;
    if (start > t) await sleep(start - t);
  };
}
