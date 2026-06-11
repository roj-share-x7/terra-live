// Geodetic / astronomical helpers. Pure functions — usable in browser and Node tests.

export const EARTH_RADIUS_KM = 6371;
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

/**
 * Map latitude/longitude (degrees) onto a Y-up sphere.
 * Convention: lat 0, lon 0 → +X axis. North pole → +Y. lon 90E → −Z.
 * Returns [x, y, z].
 */
export function latLonToVec3(latDeg, lonDeg, r = 1) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const c = Math.cos(lat);
  return [r * c * Math.cos(lon), r * Math.sin(lat), -r * c * Math.sin(lon)];
}

/** Inverse of latLonToVec3. Returns { lat, lon, r } in degrees. */
export function vec3ToLatLon(x, y, z) {
  const r = Math.hypot(x, y, z);
  const lat = Math.asin(y / r) * RAD;
  const lon = Math.atan2(-z, x) * RAD;
  return { lat, lon, r };
}

/** Julian Date from a JS Date / epoch milliseconds. */
export function julianDate(t) {
  const ms = t instanceof Date ? t.getTime() : t;
  return ms / 86400000 + 2440587.5;
}

/** Greenwich Mean Sidereal Time in degrees [0, 360). */
export function gmstDeg(t) {
  const d = julianDate(t) - 2451545.0;
  return norm360(280.46061837 + 360.98564736629 * d);
}

export function norm360(deg) {
  return ((deg % 360) + 360) % 360;
}

/** Normalize longitude to [-180, 180). */
export function normLon(deg) {
  return norm360(deg + 180) - 180;
}

/** Obliquity of the ecliptic (deg), low-precision. */
export function obliquityDeg(t) {
  const T = (julianDate(t) - 2451545.0) / 36525;
  return 23.439291 - 0.0130042 * T;
}

/**
 * Sun geocentric position (low-precision, ~0.01° — Meeus/USNO).
 * Returns { eclLonDeg, raDeg, decDeg }.
 */
export function sunPosition(t) {
  const d = julianDate(t) - 2451545.0;
  const g = norm360(357.529 + 0.98560028 * d) * DEG;     // mean anomaly
  const q = norm360(280.459 + 0.98564736 * d);           // mean longitude
  const L = norm360(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)); // ecliptic lon
  const e = obliquityDeg(t) * DEG;
  const Lr = L * DEG;
  const raDeg = norm360(Math.atan2(Math.cos(e) * Math.sin(Lr), Math.cos(Lr)) * RAD);
  const decDeg = Math.asin(Math.sin(e) * Math.sin(Lr)) * RAD;
  return { eclLonDeg: L, raDeg, decDeg };
}

/**
 * Subsolar point: where the sun is at zenith right now.
 * Returns { lat, lon } in degrees (lon in [-180, 180)).
 */
export function subsolarPoint(t) {
  const { raDeg, decDeg } = sunPosition(t);
  return { lat: decDeg, lon: normLon(raDeg - gmstDeg(t)) };
}

/**
 * Convert an inertial equatorial direction (right ascension / declination, deg)
 * to Earth-fixed lat/lon at time t.
 */
export function raDecToLatLon(raDeg, decDeg, t) {
  return { lat: decDeg, lon: normLon(raDeg - gmstDeg(t)) };
}

/** Great-circle distance between two lat/lon points, km (haversine). */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG, p2 = lat2 * DEG;
  const dp = (lat2 - lat1) * DEG, dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

/**
 * Ray-casting point-in-polygon on a lon/lat ring: ring = [[lon,lat], ...].
 * Even-odd rule; assumes ring does not cross the antimeridian (true for Natural Earth 110m).
 */
export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
