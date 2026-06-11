import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  solveKepler, helioFromElements, earthHelio, geocentric,
  parseNeoElements, AU_KM
} from '../js/util/orbital.js';
import { sunPosition, norm360, RAD, julianDate } from '../js/util/geo.js';

test('Kepler solver: circular orbit E = M', () => {
  for (const M of [0.1, 1.5, 3.0, 5.5]) {
    assert.ok(Math.abs(solveKepler(M, 0) - M) < 1e-12);
  }
});

test('Kepler solver: high eccentricity converges', () => {
  for (const M of [0.05, 0.8, 2.0, 4.5, 6.1]) {
    for (const e of [0.3, 0.7, 0.97]) {
      const E = solveKepler(M, e);
      const res = E - e * Math.sin(E) - (M % (2 * Math.PI));
      assert.ok(Math.abs(res) < 1e-9, `M=${M} e=${e} residual ${res}`);
    }
  }
});

test('Earth heliocentric radius stays within perihelion/aphelion', () => {
  for (let m = 0; m < 12; m++) {
    const jd = julianDate(Date.parse(`2026-${String(m + 1).padStart(2, '0')}-15T00:00:00Z`));
    const [x, y, z] = earthHelio(jd);
    const r = Math.hypot(x, y, z);
    assert.ok(r > 0.9832 && r < 1.0168, `month ${m + 1}: r=${r}`);
    assert.ok(Math.abs(z) < 0.001, 'Earth stays near ecliptic plane');
  }
});

test('Earth heliocentric longitude consistent with solar geocentric longitude', () => {
  // earthHelio is in the J2000 fixed frame; sunPosition is equinox-of-date.
  // They differ by general precession (~0.013965°/yr since J2000) — correct for it.
  const t = Date.parse('2026-06-10T00:00:00Z');
  const jd = julianDate(t);
  const precession = 0.0139651 * ((jd - 2451545.0) / 365.25);
  const [x, y] = earthHelio(jd);
  const earthLonOfDate = norm360(Math.atan2(y, x) * RAD + precession);
  const sunLon = sunPosition(t).eclLonDeg;
  const diff = Math.abs(norm360(earthLonOfDate - sunLon - 180 + 180) - 180);
  assert.ok(diff < 0.1, `earth(of-date) ${earthLonOfDate} vs sun+180 ${norm360(sunLon + 180)}`);
});

// Real osculating elements captured from NASA NeoWs lookup (asteroid 510190 / 2011 CX7,
// epoch JD 2461200.5 = 2026-06-09). Reported Earth close approach:
// 2026-06-14 13:11 UTC at 16,870,304.958 km (0.11277 AU).
const EL_510190 = parseNeoElements({
  semi_major_axis: '1.299216153710391',
  eccentricity: '.322869490763338',
  inclination: '10.52821758198649',
  ascending_node_longitude: '106.9767619495849',
  perihelion_argument: '194.5187884534169',
  mean_anomaly: '336.6851980394546',
  mean_motion: '.6655519440746707',
  epoch_osculation: '2461200.5'
});

test('parseNeoElements yields numeric elliptic elements', () => {
  assert.ok(EL_510190);
  assert.ok(EL_510190.a > 1 && EL_510190.a < 2);
  assert.ok(EL_510190.e > 0 && EL_510190.e < 1);
});

test('two-body propagation reproduces reported close-approach distance within 5%', () => {
  const tCA = 1781442660000; // 2026-06-14 13:11 UTC
  const { distKm } = geocentric(EL_510190, tCA);
  const reported = 16870304.958;
  const err = Math.abs(distKm - reported) / reported;
  assert.ok(err < 0.05, `computed ${distKm} km vs reported ${reported} km (err ${(err * 100).toFixed(2)}%)`);
});

test('propagated geocentric direction is finite and normalized', () => {
  const g = geocentric(EL_510190, 1781442660000);
  assert.ok(g.raDeg >= 0 && g.raDeg < 360);
  assert.ok(g.decDeg > -90 && g.decDeg < 90);
  assert.ok(g.distAU * AU_KM === g.distKm);
});

test('parseNeoElements rejects hyperbolic/garbage input', () => {
  assert.equal(parseNeoElements({ semi_major_axis: 'x' }), null);
  assert.equal(
    parseNeoElements({
      semi_major_axis: '2', eccentricity: '1.2', inclination: '0',
      ascending_node_longitude: '0', perihelion_argument: '0',
      mean_anomaly: '0', mean_motion: '0.1', epoch_osculation: '2461200.5'
    }),
    null
  );
});

test('helioFromElements: circular 1 AU orbit has period-consistent motion', () => {
  const el = { a: 1, e: 0, iDeg: 0, OmDeg: 0, wDeg: 0, M0Deg: 0, nDegPerDay: 360 / 365.25, epochJD: 2451545 };
  const p0 = helioFromElements(el, 2451545);
  const p180 = helioFromElements(el, 2451545 + 365.25 / 2);
  assert.ok(Math.abs(p0[0] - 1) < 1e-9);
  assert.ok(Math.abs(p180[0] + 1) < 1e-6, 'half period → opposite side');
});
