// NOAA SWPC space-weather feeds. No API key, CORS-enabled.
//  - Planetary Kp: 1-minute estimates (~recent hours) + 3-hour definitive bins (7 days)
//  - Solar wind plasma & IMF from DSCOVR/ACE (1-day products)
//  - OVATION aurora forecast grid (360×181, % probability)

import { fetchJSON } from './fetcher.js';

export const KP_1M_URL = 'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json';
export const KP_3H_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
export const PLASMA_URL = 'https://services.swpc.noaa.gov/products/solar-wind/plasma-1-day.json';
export const MAG_URL = 'https://services.swpc.noaa.gov/products/solar-wind/mag-1-day.json';
export const OVATION_URL = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json';

/** SWPC time tags are UTC without zone suffix ("2026-06-10T04:30:00" or "2026-06-10 04:30:00.000"). */
export function parseSwpcTime(tag) {
  if (typeof tag !== 'string') return NaN;
  let s = tag.trim().replace(' ', 'T');
  if (!/Z$/i.test(s)) s += 'Z';
  return Date.parse(s);
}

/** 1-minute estimated Kp → [{ t, kp }] ascending. */
export function parseKp1m(rows) {
  if (!Array.isArray(rows)) throw new Error('SWPC kp1m: not an array');
  const out = [];
  for (const r of rows) {
    const t = parseSwpcTime(r.time_tag);
    const kp = Number(r.estimated_kp);
    if (Number.isFinite(t) && Number.isFinite(kp)) out.push({ t, kp });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * 3-hour definitive Kp → [{ t, kp }] ascending.
 * SWPC has served this product both as array-of-objects
 * ({time_tag, Kp, ...}) and as array-of-arrays with a header row — accept both.
 */
export function parseKp3h(rows) {
  if (!Array.isArray(rows) || rows.length < 1) throw new Error('SWPC kp3h: malformed');
  const out = [];
  if (Array.isArray(rows[0])) {
    const header = rows[0];
    const iT = header.indexOf('time_tag');
    const iK = header.indexOf('Kp');
    if (iT < 0 || iK < 0) throw new Error('SWPC kp3h: missing columns');
    for (let i = 1; i < rows.length; i++) {
      const t = parseSwpcTime(rows[i][iT]);
      const kp = Number(rows[i][iK]);
      if (Number.isFinite(t) && Number.isFinite(kp)) out.push({ t, kp });
    }
  } else if (rows[0] && typeof rows[0] === 'object') {
    for (const r of rows) {
      const t = parseSwpcTime(r.time_tag);
      const kp = Number(r.Kp ?? r.kp_index ?? r.kp);
      if (Number.isFinite(t) && Number.isFinite(kp)) out.push({ t, kp });
    }
  } else {
    throw new Error('SWPC kp3h: unrecognized shape');
  }
  if (out.length === 0) throw new Error('SWPC kp3h: no rows parsed');
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * Merge 3-hour bins with fine 1-minute estimates into one ascending series.
 * 1-minute data wins where it exists; 3-hour fills the older span.
 */
export function mergeKp(kp3h, kp1m) {
  const fineStart = kp1m.length ? kp1m[0].t : Infinity;
  const merged = kp3h.filter((d) => d.t < fineStart).concat(kp1m);
  merged.sort((a, b) => a.t - b.t);
  return merged;
}

/** Solar wind plasma table → [{ t, density, speed, temp }] ascending (null rows skipped). */
export function parsePlasma(rows) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('SWPC plasma: malformed');
  const h = rows[0];
  const iT = h.indexOf('time_tag'), iD = h.indexOf('density'), iS = h.indexOf('speed'), iTe = h.indexOf('temperature');
  if (iT < 0 || iD < 0 || iS < 0) throw new Error('SWPC plasma: missing columns');
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const t = parseSwpcTime(r[iT]);
    const speed = Number(r[iS]);
    if (!Number.isFinite(t) || !Number.isFinite(speed)) continue;
    out.push({
      t,
      speed,
      density: Number.isFinite(Number(r[iD])) ? Number(r[iD]) : null,
      temp: iTe >= 0 && Number.isFinite(Number(r[iTe])) ? Number(r[iTe]) : null
    });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** IMF magnetometer table → [{ t, bz, bt }] ascending. */
export function parseMag(rows) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('SWPC mag: malformed');
  const h = rows[0];
  const iT = h.indexOf('time_tag'), iBz = h.indexOf('bz_gsm'), iBt = h.indexOf('bt');
  if (iT < 0 || iBz < 0 || iBt < 0) throw new Error('SWPC mag: missing columns');
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const t = parseSwpcTime(r[iT]);
    const bz = Number(r[iBz]), bt = Number(r[iBt]);
    if (!Number.isFinite(t) || !Number.isFinite(bz) || !Number.isFinite(bt)) continue;
    out.push({ t, bz, bt });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * OVATION aurora grid → { obsTime, forecastTime, points: [{ lon, lat, p }] }.
 * Keeps only cells with probability ≥ minP (default 2%) — the rest of the
 * 65,160-cell grid is zero and irrelevant for rendering.
 */
export function parseOvation(json, minP = 2) {
  if (!json || !Array.isArray(json.coordinates)) throw new Error('SWPC ovation: malformed');
  const points = [];
  for (const c of json.coordinates) {
    const lon = Number(c[0]), lat = Number(c[1]), p = Number(c[2]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(p)) continue;
    if (p >= minP) points.push({ lon: lon > 180 ? lon - 360 : lon, lat, p: Math.min(p, 100) });
  }
  return {
    obsTime: Date.parse(json['Observation Time']) || null,
    forecastTime: Date.parse(json['Forecast Time']) || null,
    points
  };
}

export async function fetchKp() {
  const [r1m, r3h] = await Promise.all([
    fetchJSON(KP_1M_URL, { minIntervalMs: 25_000 }),
    fetchJSON(KP_3H_URL, { minIntervalMs: 25_000 })
  ]);
  const kp1m = parseKp1m(r1m);
  const kp3h = parseKp3h(r3h);
  return { series: mergeKp(kp3h, kp1m), kp1m, kp3h };
}

export async function fetchSolarWind() {
  const [pl, mg] = await Promise.all([
    fetchJSON(PLASMA_URL, { minIntervalMs: 25_000 }),
    fetchJSON(MAG_URL, { minIntervalMs: 25_000 })
  ]);
  return { plasma: parsePlasma(pl), mag: parseMag(mg) };
}

export async function fetchOvation() {
  const json = await fetchJSON(OVATION_URL, { timeoutMs: 20_000, minIntervalMs: 60_000 });
  return parseOvation(json);
}
