// Shared network layer: timeout, retry with backoff, per-URL minimum interval.
// Isomorphic (browser + Node ≥18). No placeholders — on final failure it THROWS;
// callers fall back to their last good (cached) dataset and surface feed status.

export class FeedError extends Error {
  constructor(message, { status = 0, url = '' } = {}) {
    super(message);
    this.name = 'FeedError';
    this.status = status;
    this.url = url;
  }
}

const lastHit = new Map(); // url → ms of last completed request (rate-limit guard)

/**
 * Fetch JSON with timeout + retries.
 * opts: { timeoutMs=12000, retries=2, backoffMs=1500, minIntervalMs=0 }
 * minIntervalMs: if the same URL was fetched more recently, throws FeedError('rate-limited locally')
 * so schedulers can't hammer an endpoint.
 */
export async function fetchJSON(url, opts = {}) {
  const {
    timeoutMs = 12000,
    retries = 2,
    backoffMs = 1500,
    minIntervalMs = 0
  } = opts;

  if (minIntervalMs > 0) {
    const last = lastHit.get(url) ?? 0;
    const now = Date.now();
    if (now - last < minIntervalMs) {
      throw new FeedError(`local rate limit (${Math.ceil((minIntervalMs - (now - last)) / 1000)}s cooldown)`, { url });
    }
  }

  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      await sleep(backoffMs * attempt);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) {
        lastErr = new FeedError(`HTTP ${res.status}`, { status: res.status, url });
        // 4xx (except 429) will not improve on retry
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
        continue;
      }
      const json = await res.json();
      lastHit.set(url, Date.now());
      return json;
    } catch (e) {
      lastErr = e instanceof FeedError ? e : new FeedError(e?.name === 'AbortError' ? `timeout ${timeoutMs}ms` : String(e?.message ?? e), { url });
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new FeedError('unknown fetch failure', { url });
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Binary search: latest entry with .t <= t in a time-ascending series. Returns null if none. */
export function valueAt(series, t) {
  if (!series || series.length === 0) return null;
  let lo = 0, hi = series.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].t <= t) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans >= 0 ? series[ans] : null;
}
