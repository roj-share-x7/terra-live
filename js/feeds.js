// Feed orchestration: schedules every data source, tracks health, falls back
// to the last good dataset (memory + localStorage for the rate-limited NASA
// feed). No placeholders: a failed feed shows as DOWN until real data returns.

import { store } from './store.js';
import { fetchQuakes, quakeStats } from './data/usgs.js';
import { fetchKp, fetchSolarWind, fetchOvation } from './data/swpc.js';
import { fetchNeoFeed, fetchNeoOrbit } from './data/neo.js';
import { fetchIssNow, fetchIssTrack } from './data/iss.js';
import { sleep } from './data/fetcher.js';
import { kpToG } from './util/format.js';

const NEO_3D_COUNT = 10;       // closest N asteroids get real 3D trajectories
const NEO_FEED_TTL = 6 * 3600 * 1000;
const NEO_ORBIT_TTL = 7 * 24 * 3600 * 1000;

function nasaKey() {
  try {
    const p = new URLSearchParams(location.search).get('nasa_key');
    if (p) { localStorage.setItem('NASA_API_KEY', p); return p; }
    return localStorage.getItem('NASA_API_KEY') || 'DEMO_KEY';
  } catch { return 'DEMO_KEY'; }
}

function cacheGet(key, ttl) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    if (Date.now() - t > ttl) return null;
    return v;
  } catch { return null; }
}

function cacheSet(key, v) {
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { /* quota */ }
}

/** Generic scheduler: run task now and every `interval` ms; never overlaps itself. */
function schedule(name, interval, task) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } catch (e) {
      const had = feedHasData(name);
      store.setFeed(name, had ? 'stale' : 'down', String(e?.message ?? e));
      store.addLog(`${name} feed error — ${had ? 'using last good data' : 'retrying'}`, 'warn');
    } finally {
      running = false;
    }
  };
  run();
  setInterval(run, interval);
}

function feedHasData(name) {
  const d = store.state.data;
  switch (name) {
    case 'USGS': return d.quakes.length > 0;
    case 'SWPC': return d.kp.length > 0 || d.plasma.length > 0;
    case 'NEO': return d.asteroids.length > 0;
    case 'ISS': return !!d.issNow;
    default: return false;
  }
}

let prevQuakeMax = 0;
let prevG = 'QUIET';

export function startFeeds() {
  // ---- USGS earthquakes (60 s) -----------------------------------------
  schedule('USGS', 60_000, async () => {
    const { quakes, generated } = await fetchQuakes();
    const prev = store.state.data.quakes;
    store.state.data.quakes = quakes;
    store.state.data.quakesGenerated = generated;
    store.setFeed('USGS', 'ok');
    store.emit('data:quakes');
    // log fresh significant events (live arrivals only)
    if (prev.length && store.state.timeline.live) {
      for (const q of quakes) {
        if (q.time > prevQuakeMax && q.mag != null && q.mag >= 4.5) {
          store.addLog(`M${q.mag.toFixed(1)} — ${q.place}`, 'alert');
        }
      }
    }
    prevQuakeMax = quakes.length ? quakes.at(-1).time : prevQuakeMax;
  });

  // ---- SWPC Kp + solar wind (90 s) --------------------------------------
  schedule('SWPC', 90_000, async () => {
    const [{ series }, { plasma, mag }] = await Promise.all([fetchKp(), fetchSolarWind()]);
    store.state.data.kp = series;
    store.state.data.plasma = plasma;
    store.state.data.mag = mag;
    store.setFeed('SWPC', 'ok');
    store.emit('data:spacewx');
    const kpNow = series.at(-1)?.kp;
    const g = kpToG(kpNow).label;
    if (g !== prevG) {
      store.addLog(`geomagnetic level → ${g} (Kp ${kpNow?.toFixed(1)})`, g === 'QUIET' ? '' : 'warn');
      prevG = g;
    }
  });

  // ---- SWPC OVATION aurora (5 min) --------------------------------------
  schedule('AURORA', 300_000, async () => {
    const ov = await fetchOvation();
    store.state.data.ovation = ov;
    store.setFeed('SWPC', 'ok');
    store.emit('data:ovation');
  });

  // ---- NASA NeoWs ----------------------------------------------------------
  // Runs every 10 min but the 6 h localStorage cache means the API is only hit
  // when stale — so a 429/outage self-heals quickly without hammering DEMO_KEY.
  schedule('NEO', 10 * 60_000, async () => {
    const today = new Date().toISOString().slice(0, 10);
    const cacheKey = `tl_neo_feed_${today}`;
    let asteroids = cacheGet(cacheKey, NEO_FEED_TTL);
    if (!asteroids) {
      const res = await fetchNeoFeed(today, nasaKey());
      asteroids = res.asteroids;
      cacheSet(cacheKey, asteroids);
      store.addLog(`NEO feed — ${asteroids.length} objects this week`, '');
    }
    store.state.data.asteroids = asteroids;
    store.setFeed('NEO', 'ok');
    store.emit('data:neo');
    await loadNeoOrbits(asteroids.slice(0, NEO_3D_COUNT));
    scheduleOrbitRetry();
  });

  // ---- ISS position (5 s) + orbit track (10 min) -------------------------
  schedule('ISS', 5_000, async () => {
    const now = await fetchIssNow();
    store.state.data.issNow = now;
    store.setFeed('ISS', 'ok');
    store.emit('data:iss');
  });

  schedule('ISS-TRACK', 600_000, async () => {
    const track = await fetchIssTrack(Date.now(), 5700, 20);
    if (track.length >= 10) {
      store.state.data.issTrack = track;
      store.emit('data:isstrack');
    }
  });
}

/** DEMO_KEY quota is per-hour: retry missing orbit lookups every 20 minutes. */
let retryTimer = null;
function scheduleOrbitRetry() {
  const targets = store.state.data.asteroids.slice(0, NEO_3D_COUNT);
  const missing = targets.filter((a) => !store.state.data.neoOrbits.has(a.id));
  if (!missing.length || retryTimer) return;
  retryTimer = setTimeout(async () => {
    retryTimer = null;
    await loadNeoOrbits(missing);
    scheduleOrbitRetry();
  }, 20 * 60 * 1000);
}

/** Fetch real orbital elements for the closest asteroids — politely, cached. */
async function loadNeoOrbits(targets) {
  const key = nasaKey();
  for (const a of targets) {
    if (store.state.data.neoOrbits.has(a.id)) continue;
    const cacheKey = `tl_neo_orbit_${a.id}`;
    let el = cacheGet(cacheKey, NEO_ORBIT_TTL);
    if (!el) {
      try {
        el = await fetchNeoOrbit(a.id, key);
        cacheSet(cacheKey, el);
        await sleep(400); // be polite to DEMO_KEY quota
      } catch (e) {
        store.addLog(`orbit lookup ${a.name}: ${e?.status === 429 ? 'rate-limited' : 'failed'}`, 'warn');
        if (e?.status === 429) break; // stop hammering; cached ones still render
        continue;
      }
    }
    store.state.data.neoOrbits.set(a.id, el);
    store.emit('data:neoorbit', a.id);
  }
}
