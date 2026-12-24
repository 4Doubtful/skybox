// Two-layer cache: a small per-isolate memory map plus Cloudflare's Cache API
// (shared within a data centre, and only if the deployment's cache supports it).
// Cached values are plain JSON objects in an envelope so we can serve an expired
// copy as an explicit stale fallback when the caller allows that.

function cacheRequest(key) {
  return new Request(`https://relay-cache.invalid/${encodeURIComponent(key)}`, { method: 'GET' });
}

export function createCache(options = {}) {
  const {
    cacheApi = typeof caches !== 'undefined' && caches.default ? caches.default : null,
    now = Date.now,
    maxEntries = 300,
  } = options;
  const mem = new Map();

  function memSet(key, entry) {
    if (mem.has(key)) mem.delete(key);
    mem.set(key, entry);
    while (mem.size > maxEntries) {
      const oldest = mem.keys().next().value;
      mem.delete(oldest);
    }
  }

  async function getOrFetch(key, { ttlMs, staleMs = 0, producer, waitUntil }) {
    const startedAt = now();
    let staleValue;
    let hasStale = false;

    const local = mem.get(key);
    if (local) {
      if (local.e > startedAt) return { value: local.v, state: 'hit' };
      if (staleMs > 0 && local.e + staleMs > startedAt) {
        staleValue = local.v;
        hasStale = true;
      } else {
        mem.delete(key);
      }
    }

    if (cacheApi) {
      try {
        const hit = await cacheApi.match(cacheRequest(key));
        if (hit) {
          const entry = await hit.json();
          if (entry && typeof entry.e === 'number' && Object.hasOwn(entry, 'v')) {
            if (entry.e > startedAt) {
              memSet(key, entry);
              return { value: entry.v, state: 'hit' };
            }
            if (staleMs > 0 && entry.e + staleMs > startedAt) {
              staleValue = entry.v;
              hasStale = true;
            }
          }
        }
      } catch {
        // Cache API is best effort (it is a no-op on some deployments).
      }
    }

    // Requests never wait on each other: a Worker should not share network work between requests.
    try {
      const value = await producer();
      const entry = { v: value, e: now() + ttlMs };
      memSet(key, entry);
      if (cacheApi) {
        const maxAge = Math.max(1, Math.ceil((ttlMs + staleMs) / 1000));
        const put = cacheApi
          .put(cacheRequest(key), new Response(JSON.stringify(entry), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` },
          }))
          .catch(() => {});
        if (waitUntil) waitUntil(put);
        else await put;
      }
      return { value, state: 'miss' };
    } catch (err) {
      if (hasStale) return { value: staleValue, state: 'stale' };
      throw err;
    }
  }

  return { getOrFetch };
}
