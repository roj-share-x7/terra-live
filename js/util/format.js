// Display formatting helpers (monospace HUD style).

const p2 = (n) => String(n).padStart(2, '0');

/** "2026-06-10" */
export function utcDate(t) {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

/** "04:33:21" */
export function utcTime(t) {
  const d = new Date(t);
  return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
}

/** "06-10 04:33" */
export function utcShort(t) {
  const d = new Date(t);
  return `${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

/** "04:33:21 UTC" full stamp */
export function utcFull(t) {
  return `${utcDate(t)} ${utcTime(t)} UTC`;
}

/** Relative age: "12s", "4m", "3h", "2d" */
export function age(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '--';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h${p2(m % 60)}m`;
  return `${Math.floor(h / 24)}d`;
}

/** Thousands separators: 16870304 → "16,870,304" */
export function thousands(n) {
  if (!Number.isFinite(n)) return '--';
  return Math.round(n).toLocaleString('en-US');
}

export function fixed(n, d = 1) {
  return Number.isFinite(n) ? n.toFixed(d) : '--';
}

/** Signed coordinate: 38.85°N / 122.85°W */
export function coord(lat, lon) {
  const la = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const lo = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
  return `${la} ${lo}`;
}

/** Magnitude → CSS color (shared with WebGL ramp). */
export function magColor(mag) {
  if (!Number.isFinite(mag)) return '#6f8ba3';
  if (mag >= 6) return '#ff4757';
  if (mag >= 5) return '#ff7849';
  if (mag >= 4) return '#ffb454';
  if (mag >= 3) return '#ffd866';
  return '#41d8f0';
}

/** Kp value → NOAA G-scale { label, color }. */
export function kpToG(kp) {
  if (!Number.isFinite(kp)) return { label: '--', color: '#6f8ba3' };
  if (kp >= 9) return { label: 'G5 EXTREME', color: '#ff4757' };
  if (kp >= 8) return { label: 'G4 SEVERE', color: '#ff5e3a' };
  if (kp >= 7) return { label: 'G3 STRONG', color: '#ff7849' };
  if (kp >= 6) return { label: 'G2 MODERATE', color: '#ffb454' };
  if (kp >= 5) return { label: 'G1 MINOR', color: '#ffd866' };
  return { label: 'QUIET', color: '#51e07e' };
}
