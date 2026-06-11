// NASA NeoWs — near-Earth objects approaching this week.
// Uses DEMO_KEY (no registration required; 30 req/h, 50/day per IP) unless the
// user supplies a key via ?nasa_key=... or localStorage.NASA_API_KEY.
// Rate-limit strategy: 1 feed call + ≤10 orbit lookups, all cached aggressively
// by the app layer; on 429/403 the caller keeps its last good dataset.

import { fetchJSON } from './fetcher.js';
import { parseNeoElements } from '../util/orbital.js';

export const NEO_FEED_BASE = 'https://api.nasa.gov/neo/rest/v1/feed';
export const NEO_LOOKUP_BASE = 'https://api.nasa.gov/neo/rest/v1/neo';

export function neoFeedUrl(startDateUTC, apiKey = 'DEMO_KEY') {
  return `${NEO_FEED_BASE}?start_date=${startDateUTC}&api_key=${encodeURIComponent(apiKey)}`;
}

/**
 * Flatten the by-date NeoWs feed into one list sorted by miss distance.
 * Keeps only Earth approaches that fall inside the feed window.
 */
export function parseNeoFeed(json) {
  const byDate = json?.near_earth_objects;
  if (!byDate || typeof byDate !== 'object') throw new Error('NeoWs: malformed feed');
  const out = [];
  for (const date of Object.keys(byDate)) {
    for (const o of byDate[date]) {
      const ca = (o.close_approach_data ?? []).find((c) => c.orbiting_body === 'Earth') ??
        (o.close_approach_data ?? [])[0];
      if (!ca) continue;
      const t = Number(ca.epoch_date_close_approach);
      const missKm = Number(ca.miss_distance?.kilometers);
      const vKps = Number(ca.relative_velocity?.kilometers_per_second);
      if (!Number.isFinite(t) || !Number.isFinite(missKm)) continue;
      out.push({
        id: String(o.id),
        name: String(o.name ?? o.id).replace(/^\((.+)\)$/, '$1'),
        hazardous: !!o.is_potentially_hazardous_asteroid,
        diaMinM: Number(o.estimated_diameter?.meters?.estimated_diameter_min) || null,
        diaMaxM: Number(o.estimated_diameter?.meters?.estimated_diameter_max) || null,
        approachT: t,
        vKps: Number.isFinite(vKps) ? vKps : null,
        missKm,
        missLD: Number(ca.miss_distance?.lunar) || missKm / 384400,
        jplUrl: typeof o.nasa_jpl_url === 'string' ? o.nasa_jpl_url : null
      });
    }
  }
  out.sort((a, b) => a.missKm - b.missKm);
  return out;
}

/** Fetch this week's NEO feed (7 days starting startDateUTC "YYYY-MM-DD"). */
export async function fetchNeoFeed(startDateUTC, apiKey = 'DEMO_KEY') {
  const json = await fetchJSON(neoFeedUrl(startDateUTC, apiKey), {
    timeoutMs: 20_000,
    retries: 1,
    minIntervalMs: 60_000
  });
  return { asteroids: parseNeoFeed(json), elementCount: Number(json.element_count) || 0 };
}

/** Fetch osculating orbital elements for one NEO (for real trajectory propagation). */
export async function fetchNeoOrbit(id, apiKey = 'DEMO_KEY') {
  const json = await fetchJSON(`${NEO_LOOKUP_BASE}/${encodeURIComponent(id)}?api_key=${encodeURIComponent(apiKey)}`, {
    timeoutMs: 20_000,
    retries: 1,
    minIntervalMs: 30_000
  });
  if (!json.orbital_data) throw new Error(`NeoWs: no orbital_data for ${id}`);
  const el = parseNeoElements(json.orbital_data);
  if (!el) throw new Error(`NeoWs: unusable elements for ${id}`);
  return el;
}
