import { UPSTREAM_HOSTS, UPSTREAM_TIMEOUT_MS, USER_AGENT } from './config.js';

export class UpstreamTimeoutError extends Error {
  constructor() {
    super('upstream request timed out');
    this.name = 'UpstreamTimeoutError';
  }
}

export class UpstreamHttpError extends Error {
  constructor(status, retryAfter = null) {
    super(`upstream returned ${status}`);
    this.name = 'UpstreamHttpError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export class UpstreamFormatError extends Error {
  constructor(message = 'upstream returned unexpected data') {
    super(message);
    this.name = 'UpstreamFormatError';
  }
}

function isTimeout(err) {
  return err && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

function parseRetryAfter(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return null;
}

// Fetch text from a fixed allow-listed upstream host only. Never follows
// redirects, always sends the project User-Agent, and always has a timeout.
export async function fetchText(urlString, options = {}) {
  const {
    fetchImpl = fetch,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
    extraHeaders = {},
  } = options;

  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new UpstreamFormatError('bad upstream URL');
  }
  if (url.protocol !== 'https:' || !UPSTREAM_HOSTS.has(url.hostname)) {
    throw new UpstreamFormatError('blocked upstream host');
  }

  const headers = {
    Accept: options.accept || 'application/json',
    'User-Agent': USER_AGENT,
    ...extraHeaders,
  };

  let res;
  try {
    res = await fetchImpl(url.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (isTimeout(err)) throw new UpstreamTimeoutError();
    throw new UpstreamFormatError('upstream connection failed');
  }

  if (!res.ok) {
    const retryAfter = parseRetryAfter(res.headers?.get?.('retry-after'));
    if (res.status === 401 || res.status === 403) {
      const err = new UpstreamHttpError(res.status, retryAfter);
      err.detail = (await res.text().catch(() => '')).slice(0, 300); // says why, for the log only
      throw err;
    }
    try {
      await res.body?.cancel?.();
    } catch {
      // ignore body cleanup errors
    }
    throw new UpstreamHttpError(res.status, retryAfter);
  }

  let text;
  try {
    text = await res.text();
  } catch (err) {
    if (isTimeout(err)) throw new UpstreamTimeoutError();
    throw new UpstreamFormatError('upstream response could not be read');
  }
  if (!text) throw new UpstreamFormatError('upstream response was empty');
  options.onHeaders?.(res.headers);
  return text;
}

export async function fetchJson(urlString, options = {}) {
  const text = await fetchText(urlString, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new UpstreamFormatError('upstream response was not JSON');
  }
}
