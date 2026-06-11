// Live integration test — NASA NeoWs (DEMO_KEY unless NASA_API_KEY env is set).
// Kept to exactly 1 feed call + 1 lookup call to respect DEMO_KEY quota (30/h).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchNeoFeed, fetchNeoOrbit, parseNeoFeed } from '../js/data/neo.js';
import { geocentric } from '../js/util/orbital.js';

const KEY = process.env.NASA_API_KEY || 'DEMO_KEY';
const todayUTC = new Date().toISOString().slice(0, 10);

test('NeoWs weekly feed + orbit propagation against real close-approach data', { timeout: 90_000 }, async () => {
  const { asteroids, elementCount } = await fetchNeoFeed(todayUTC, KEY);
  assert.ok(asteroids.length > 0, 'at least one NEO this week');
  assert.ok(elementCount >= asteroids.length * 0.5, `element_count ${elementCount}`);

  const weekStart = Date.parse(`${todayUTC}T00:00:00Z`) - 24 * 3600 * 1000;
  const weekEnd = weekStart + 10 * 24 * 3600 * 1000;
  for (const a of asteroids) {
    assert.ok(a.id && a.name, 'id/name present');
    assert.ok(a.missKm > 0 && a.missKm < 100_000_000, `missKm ${a.missKm}`);
    assert.ok(a.missLD > 0 && a.missLD < 300, `missLD ${a.missLD}`);
    assert.ok(a.approachT > weekStart && a.approachT < weekEnd, `approach in window`);
    if (a.vKps != null) assert.ok(a.vKps > 0.5 && a.vKps < 50, `vKps ${a.vKps}`);
    if (a.diaMaxM != null) assert.ok(a.diaMaxM > 0.5 && a.diaMaxM < 20000);
  }
  // sorted by miss distance (closest first)
  for (let i = 1; i < asteroids.length; i++) {
    assert.ok(asteroids[i].missKm >= asteroids[i - 1].missKm);
  }

  // Pick a non-grazing approach (propagation error is relative; very close passes
  // amplify Earth-ephemeris error) and verify our Kepler pipeline reproduces
  // NASA's reported miss distance.
  const target = asteroids.find((a) => a.missLD > 5) ?? asteroids.at(-1);
  const el = await fetchNeoOrbit(target.id, KEY);
  assert.ok(el.a > 0.3 && el.a < 6, `semi-major axis ${el.a} AU`);

  const { distKm, raDeg, decDeg } = geocentric(el, target.approachT);
  const relErr = Math.abs(distKm - target.missKm) / target.missKm;
  assert.ok(
    relErr < 0.3,
    `${target.name}: propagated ${Math.round(distKm)} km vs NASA ${Math.round(target.missKm)} km (err ${(relErr * 100).toFixed(1)}%)`
  );
  assert.ok(raDeg >= 0 && raDeg < 360 && Math.abs(decDeg) <= 90);
});

test('NeoWs parser rejects malformed payloads', () => {
  assert.throws(() => parseNeoFeed(null));
  assert.throws(() => parseNeoFeed({}));
  assert.deepEqual(parseNeoFeed({ near_earth_objects: {} }), []);
});
