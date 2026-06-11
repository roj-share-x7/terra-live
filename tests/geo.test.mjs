import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  latLonToVec3, vec3ToLatLon, julianDate, gmstDeg, subsolarPoint,
  sunPosition, normLon, pointInRing, haversineKm
} from '../js/util/geo.js';

test('latLonToVec3 axis conventions', () => {
  const eq0 = latLonToVec3(0, 0, 1);
  assert.ok(Math.abs(eq0[0] - 1) < 1e-12 && Math.abs(eq0[1]) < 1e-12 && Math.abs(eq0[2]) < 1e-12);
  const np = latLonToVec3(90, 123, 1);
  assert.ok(Math.abs(np[1] - 1) < 1e-12);
  const e90 = latLonToVec3(0, 90, 1);
  assert.ok(Math.abs(e90[2] + 1) < 1e-12, '90E maps to -Z');
});

test('latLon ↔ vec3 roundtrip', () => {
  for (const [lat, lon] of [[35.68, 139.69], [-33.87, 151.21], [64.13, -21.9], [-77.85, 166.67]]) {
    const v = latLonToVec3(lat, lon, 2.5);
    const back = vec3ToLatLon(...v);
    assert.ok(Math.abs(back.lat - lat) < 1e-9);
    assert.ok(Math.abs(back.lon - lon) < 1e-9);
    assert.ok(Math.abs(back.r - 2.5) < 1e-9);
  }
});

test('julianDate at Unix epoch', () => {
  assert.equal(julianDate(0), 2440587.5);
});

test('GMST at J2000.0 epoch matches IAU value', () => {
  const j2000ms = (2451545.0 - 2440587.5) * 86400000; // 2000-01-01 12:00 TT≈UT
  const g = gmstDeg(j2000ms);
  assert.ok(Math.abs(g - 280.46061837) < 1e-6, `got ${g}`);
});

test('subsolar declination at 2026 solstice/equinox', () => {
  const solstice = subsolarPoint(Date.parse('2026-06-21T12:00:00Z'));
  assert.ok(Math.abs(solstice.lat - 23.43) < 0.15, `solstice lat ${solstice.lat}`);
  const equinox = subsolarPoint(Date.parse('2026-03-20T15:00:00Z')); // equinox ≈ 14:46 UTC
  assert.ok(Math.abs(equinox.lat) < 0.3, `equinox lat ${equinox.lat}`);
});

test('subsolar longitude ≈ 0 at 12:00 UTC (± equation of time)', () => {
  const s = subsolarPoint(Date.parse('2026-06-10T12:00:00Z'));
  assert.ok(Math.abs(s.lon) < 5, `lon ${s.lon}`);
});

test('sun ecliptic longitude in plausible range for early June', () => {
  const { eclLonDeg } = sunPosition(Date.parse('2026-06-10T00:00:00Z'));
  assert.ok(eclLonDeg > 75 && eclLonDeg < 83, `got ${eclLonDeg}`); // Sun in Gemini ~79°
});

test('normLon wraps to [-180, 180)', () => {
  assert.equal(normLon(190), -170);
  assert.equal(normLon(-190), 170);
  assert.equal(normLon(360), 0);
});

test('pointInRing even-odd', () => {
  const square = [[-10, -10], [10, -10], [10, 10], [-10, 10], [-10, -10]];
  assert.equal(pointInRing(0, 0, square), true);
  assert.equal(pointInRing(20, 0, square), false);
  assert.equal(pointInRing(-9.9, 9.9, square), true);
});

test('haversine Tokyo→Osaka ≈ 400 km', () => {
  const d = haversineKm(35.6762, 139.6503, 34.6937, 135.5023);
  assert.ok(d > 380 && d < 420, `got ${d}`);
});
