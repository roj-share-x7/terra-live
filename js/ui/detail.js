// Right-hand detail panel — opens on click of any tracked object.

import { store } from '../store.js';
import { utcFull, fixed, thousands, coord, magColor } from '../util/format.js';

export function initDetail(root) {
  function close() {
    store.select(null);
  }

  function render(sel) {
    if (!sel) {
      root.classList.remove('show');
      root.innerHTML = '';
      return;
    }
    const { type, data } = sel;
    let html = '';
    if (type === 'quake') {
      const q = data;
      html = `
        <div class="d-type" style="color:${magColor(q.mag)}">SEISMIC EVENT</div>
        <h3 style="color:${magColor(q.mag)}">${q.mag != null ? 'M ' + q.mag.toFixed(1) : 'M --'}</h3>
        <div class="d-title">${esc(q.place)}</div>
        <div class="d-rows">
          ${row('ORIGIN TIME', utcFull(q.time))}
          ${row('DEPTH', q.depthKm != null ? `${fixed(q.depthKm, 1)} km` : '--')}
          ${row('COORDS', coord(q.lat, q.lon))}
          ${row('TYPE', esc(q.type).toUpperCase())}
          ${q.felt ? row('FELT REPORTS', String(q.felt)) : ''}
          ${q.tsunami ? `<div class="d-flag">⚠ TSUNAMI FLAG SET</div>` : ''}
        </div>
        ${q.url ? `<a class="action" href="${encodeURI(q.url)}" target="_blank" rel="noopener">USGS EVENT PAGE ↗</a>` : ''}`;
    } else if (type === 'neo') {
      const a = data;
      const dt = a.approachT - Date.now();
      const cd = Math.abs(dt) < 86400_000 * 9
        ? `${dt >= 0 ? 'T−' : 'T+'}${fmtCountdown(Math.abs(dt))}`
        : '--';
      html = `
        <div class="d-type" style="color:${a.hazardous ? 'var(--amber)' : 'var(--cyan)'}">NEAR-EARTH OBJECT${a.hazardous ? ' · PHA' : ''}</div>
        <h3>${esc(a.name)}</h3>
        <div class="d-rows">
          ${row('CLOSE APPROACH', utcFull(a.approachT))}
          ${row('COUNTDOWN', cd)}
          ${row('MISS DISTANCE', `${thousands(a.missKm)} km`)}
          ${row('', `= ${fixed(a.missLD, 2)} lunar distances`)}
          ${row('REL VELOCITY', `${fixed(a.vKps, 2)} km/s`)}
          ${row('EST DIAMETER', a.diaMinM ? `${fixed(a.diaMinM, 0)}–${fixed(a.diaMaxM, 0)} m` : '--')}
          ${row('3D TRAJECTORY', store.state.data.neoOrbits.has(a.id) ? 'KEPLERIAN · NeoWs ELEMENTS' : 'PENDING / RATE-LIMITED')}
        </div>
        ${a.jplUrl ? `<a class="action" href="${encodeURI(a.jplUrl)}" target="_blank" rel="noopener">JPL SMALL-BODY DB ↗</a>` : ''}`;
    } else if (type === 'iss') {
      const d = store.state.data.issNow ?? data;
      html = `
        <div class="d-type" style="color:var(--cyan)">CREWED STATION · LIVE</div>
        <h3>ISS — ZARYA</h3>
        <div class="d-rows">
          ${row('NORAD ID', '25544')}
          ${row('ALTITUDE', `${fixed(d.altKm, 2)} km`)}
          ${row('VELOCITY', `${thousands(d.velKmh)} km/h`)}
          ${row('GROUND POS', coord(d.lat, d.lon))}
          ${row('ILLUMINATION', d.visibility.toUpperCase())}
          ${row('FOOTPRINT Ø', `${fixed(d.footprintKm, 0)} km`)}
          ${row('ORBITAL PERIOD', '≈ 92.9 min')}
        </div>`;
    }
    root.innerHTML = `<button class="d-close" aria-label="close">✕</button>${html}`;
    root.querySelector('.d-close').addEventListener('click', close);
    root.classList.add('show');
  }

  store.on('select', render);

  // live refresh while ISS panel open
  store.on('data:iss', () => {
    if (store.state.selection?.type === 'iss') render(store.state.selection);
  });
}

function row(label, value) {
  return `<div class="d-row"><label>${label}</label><span>${value}</span></div>`;
}

function fmtCountdown(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${d ? d + 'd ' : ''}${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
