// Two-body orbital mechanics for NEO trajectory rendering.
// Works from NASA NeoWs osculating elements; heliocentric ecliptic J2000 frame.
// Pure functions — usable in browser and Node tests.

import { DEG, RAD, julianDate, norm360 } from './geo.js';

export const AU_KM = 149597870.7;

/** Solve Kepler's equation M = E − e·sinE (radians). Newton–Raphson. */
export function solveKepler(M, e) {
  let m = M % (2 * Math.PI);
  if (m < 0) m += 2 * Math.PI;
  let E = e < 0.8 ? m : Math.PI;
  for (let i = 0; i < 60; i++) {
    const f = E - e * Math.sin(E) - m;
    const fp = 1 - e * Math.cos(E);
    const dE = f / fp;
    E -= dE;
    if (Math.abs(dE) < 1e-12) break;
  }
  return E;
}

/**
 * Heliocentric ecliptic position from Keplerian elements at Julian date jd.
 * el = { a (AU), e, iDeg, OmDeg (asc node), wDeg (arg perihelion),
 *        M0Deg (mean anomaly at epoch), nDegPerDay (mean motion), epochJD }
 * Returns [x, y, z] in AU (ecliptic J2000).
 */
export function helioFromElements(el, jd) {
  const M = norm360(el.M0Deg + el.nDegPerDay * (jd - el.epochJD)) * DEG;
  const E = solveKepler(M, el.e);
  const xv = el.a * (Math.cos(E) - el.e);
  const yv = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);

  const w = el.wDeg * DEG, Om = el.OmDeg * DEG, inc = el.iDeg * DEG;
  const cw = Math.cos(w), sw = Math.sin(w);
  const cO = Math.cos(Om), sO = Math.sin(Om);
  const ci = Math.cos(inc), si = Math.sin(inc);

  // Rotate from perifocal to ecliptic: Rz(Ω)·Rx(i)·Rz(ω)
  const x = (cO * cw - sO * sw * ci) * xv + (-cO * sw - sO * cw * ci) * yv;
  const y = (sO * cw + cO * sw * ci) * xv + (-sO * sw + cO * cw * ci) * yv;
  const z = (sw * si) * xv + (cw * si) * yv;
  return [x, y, z];
}

/**
 * Earth heliocentric position (EMB approximation) from JPL approximate
 * mean elements, valid 1800–2050 AD. Returns [x, y, z] AU, ecliptic J2000.
 */
export function earthHelio(jd) {
  const T = (jd - 2451545.0) / 36525;
  const a = 1.00000261 + 0.00000562 * T;
  const e = 0.01671123 - 0.00004392 * T;
  const iDeg = -0.00001531 - 0.01294668 * T;
  const L = 100.46457166 + 35999.37244981 * T;     // mean longitude
  const lp = 102.93768193 + 0.32327364 * T;        // longitude of perihelion
  const OmDeg = 0;
  return helioFromElements(
    {
      a, e, iDeg, OmDeg,
      wDeg: lp - OmDeg,
      M0Deg: norm360(L - lp),
      nDegPerDay: 0,
      epochJD: jd
    },
    jd
  );
}

/** Ecliptic → equatorial rotation (J2000 mean obliquity). */
export function eclToEq([x, y, z]) {
  const e = 23.43928 * DEG;
  return [x, y * Math.cos(e) - z * Math.sin(e), y * Math.sin(e) + z * Math.cos(e)];
}

/**
 * Geocentric equatorial position of a body at time t (Date or ms).
 * Returns { raDeg, decDeg, distAU, distKm }.
 */
export function geocentric(el, t) {
  const jd = julianDate(t);
  const ast = helioFromElements(el, jd);
  const earth = earthHelio(jd);
  const [x, y, z] = eclToEq([ast[0] - earth[0], ast[1] - earth[1], ast[2] - earth[2]]);
  const distAU = Math.hypot(x, y, z);
  return {
    raDeg: norm360(Math.atan2(y, x) * RAD),
    decDeg: Math.asin(z / distAU) * RAD,
    distAU,
    distKm: distAU * AU_KM
  };
}

/** Parse NeoWs `orbital_data` (string fields) into numeric elements. */
export function parseNeoElements(od) {
  const el = {
    a: Number(od.semi_major_axis),
    e: Number(od.eccentricity),
    iDeg: Number(od.inclination),
    OmDeg: Number(od.ascending_node_longitude),
    wDeg: Number(od.perihelion_argument),
    M0Deg: Number(od.mean_anomaly),
    nDegPerDay: Number(od.mean_motion),
    epochJD: Number(od.epoch_osculation)
  };
  for (const k of Object.keys(el)) {
    if (!Number.isFinite(el[k])) return null;
  }
  if (el.a <= 0 || el.e < 0 || el.e >= 1) return null; // elliptic only
  return el;
}
