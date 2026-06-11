// USGS real-time earthquake feed (past 24 h, all magnitudes). No API key.
// https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson

import { fetchJSON } from './fetcher.js';

export const USGS_ALL_DAY_URL =
  'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';

/**
 * Parse a USGS GeoJSON FeatureCollection into a clean, time-ascending list.
 * Depth comes from geometry coordinates[2] (the `depth` property is often null).
 */
export function parseQuakes(geojson) {
  if (!geojson || !Array.isArray(geojson.features)) {
    throw new Error('USGS: malformed GeoJSON');
  }
  const out = [];
  for (const f of geojson.features) {
    const p = f.properties ?? {};
    const g = f.geometry?.coordinates;
    if (!g || g.length < 2) continue;
    const lon = Number(g[0]), lat = Number(g[1]);
    const time = Number(p.time);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(time)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    out.push({
      id: String(f.id ?? p.code ?? `${time}_${lat}_${lon}`),
      mag: Number.isFinite(Number(p.mag)) ? Number(p.mag) : null,
      place: typeof p.place === 'string' && p.place ? p.place : 'unknown location',
      time,
      lat,
      lon,
      depthKm: Number.isFinite(Number(g[2])) ? Number(g[2]) : null,
      type: p.type ?? 'earthquake',
      tsunami: p.tsunami === 1,
      felt: Number.isFinite(Number(p.felt)) ? Number(p.felt) : 0,
      url: typeof p.url === 'string' ? p.url : null
    });
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

export async function fetchQuakes() {
  const json = await fetchJSON(USGS_ALL_DAY_URL, { minIntervalMs: 25_000 });
  const quakes = parseQuakes(json);
  return {
    quakes,
    generated: Number(json.metadata?.generated) || Date.now(),
    title: json.metadata?.title ?? 'USGS All Earthquakes, Past Day'
  };
}

/** Summary stats over a quake list (optionally only events ≤ t). */
export function quakeStats(quakes, t = Infinity) {
  let count = 0, maxMag = -Infinity, strong = 0, latest = null;
  for (const q of quakes) {
    if (q.time > t) break; // list is time-ascending
    count++;
    latest = q;
    if (q.mag != null) {
      if (q.mag > maxMag) maxMag = q.mag;
      if (q.mag >= 4.5) strong++;
    }
  }
  return { count, maxMag: maxMag === -Infinity ? null : maxMag, strong, latest };
}
