// ISS tracking via wheretheiss.at (no key; ~1 req/s fair use).
// Position is polled live; the orbit track is sampled via the batched
// /positions endpoint (max 10 timestamps per request).

import { fetchJSON } from './fetcher.js';

export const ISS_NOW_URL = 'https://api.wheretheiss.at/v1/satellites/25544';
export const ISS_POS_BASE = 'https://api.wheretheiss.at/v1/satellites/25544/positions';

export function parseIssNow(j) {
  const lat = Number(j?.latitude), lon = Number(j?.longitude);
  const alt = Number(j?.altitude), vel = Number(j?.velocity), ts = Number(j?.timestamp);
  if (![lat, lon, alt, vel, ts].every(Number.isFinite)) throw new Error('ISS: malformed position');
  return {
    lat, lon,
    altKm: alt,
    velKmh: vel,
    t: ts * 1000,
    visibility: typeof j.visibility === 'string' ? j.visibility : 'unknown',
    footprintKm: Number(j.footprint) || null,
    solarLat: Number(j.solar_lat),
    solarLon: Number(j.solar_lon)
  };
}

export async function fetchIssNow() {
  const j = await fetchJSON(ISS_NOW_URL, { timeoutMs: 10_000, retries: 2, backoffMs: 800, minIntervalMs: 2_000 });
  return parseIssNow(j);
}

/**
 * Sample the ISS orbit around centerTs (ms): `count` points spanning ±spanSec/2.
 * Batches into requests of ≤10 timestamps (API limit).
 */
export async function fetchIssTrack(centerTs, spanSec = 5700, count = 20) {
  const stamps = [];
  for (let i = 0; i < count; i++) {
    stamps.push(Math.round(centerTs / 1000 - spanSec / 2 + (spanSec * i) / (count - 1)));
  }
  const batches = [];
  for (let i = 0; i < stamps.length; i += 10) batches.push(stamps.slice(i, i + 10));

  const results = [];
  for (const b of batches) {
    const j = await fetchJSON(`${ISS_POS_BASE}?timestamps=${b.join(',')}&units=kilometers`, {
      timeoutMs: 10_000,
      retries: 1
    });
    if (!Array.isArray(j)) throw new Error('ISS: malformed track');
    for (const r of j) {
      const lat = Number(r.latitude), lon = Number(r.longitude), alt = Number(r.altitude), ts = Number(r.timestamp);
      if ([lat, lon, alt, ts].every(Number.isFinite)) results.push({ t: ts * 1000, lat, lon, altKm: alt });
    }
  }
  results.sort((a, b) => a.t - b.t);
  return results;
}
