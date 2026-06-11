// Left instrument stack: seismic / space weather / NEO watch / ISS / event log.

import { store } from '../store.js';
import { valueAt } from '../data/fetcher.js';
import { quakeStats } from '../data/usgs.js';
import { geocentric } from '../util/orbital.js';
import { raDecToLatLon } from '../util/geo.js';
import { utcShort, utcTime, fixed, thousands, coord, magColor, kpToG } from '../util/format.js';
import { sceneApi } from '../scene.js';

function section(id, title, layerKey) {
  return `
  <section class="sec" id="sec-${id}">
    <header>
      <i class="sec-dot"></i>
      <h2>${title}</h2>
      ${layerKey ? `<button class="sw" data-layer="${layerKey}" aria-label="toggle ${title}"><i></i></button>` : ''}
    </header>
    <div class="sec-body" id="body-${id}"></div>
  </section>`;
}

export function initPanels(root) {
  root.innerHTML = [
    section('quake', 'SEISMIC MONITOR', 'quakes'),
    section('swx', 'SPACE WEATHER', 'spacewx'),
    section('neo', 'NEO WATCH', 'neo'),
    section('iss', 'ISS TRACKER', 'iss'),
    section('log', 'EVENT LOG', null),
    `<div class="attribution">USGS · NOAA SWPC · NASA NeoWs · WHERETHEISS.AT</div>`
  ].join('');

  // layer switches
  for (const sw of root.querySelectorAll('.sw')) {
    const key = sw.dataset.layer;
    const sync = () => sw.classList.toggle('on', store.state.layers[key]);
    sw.addEventListener('click', () => store.toggleLayer(key));
    store.on('layers', sync);
    sync();
  }

  const bodies = {
    quake: root.querySelector('#body-quake'),
    swx: root.querySelector('#body-swx'),
    neo: root.querySelector('#body-neo'),
    iss: root.querySelector('#body-iss'),
    log: root.querySelector('#body-log')
  };

  bodies.swx.innerHTML = `
    <canvas id="kp-gauge" width="260" height="120"></canvas>
    <div class="metrics" id="swx-metrics"></div>`;
  const gauge = bodies.swx.querySelector('#kp-gauge');
  const swxMetrics = bodies.swx.querySelector('#swx-metrics');

  // ---------------- renderers ----------------
  function renderQuakes() {
    const t = store.state.timeline.t;
    const qs = store.state.data.quakes;
    if (!qs.length) {
      bodies.quake.innerHTML = `<div class="empty">AWAITING USGS FEED…</div>`;
      return;
    }
    const s = quakeStats(qs, t);
    const visible = [];
    for (let i = qs.length - 1; i >= 0; i--) {
      if (qs[i].time <= t) visible.push(qs[i]);
    }
    const top = visible
      .filter((q) => q.mag != null)
      .sort((a, b) => b.mag - a.mag)
      .slice(0, 4);
    bodies.quake.innerHTML = `
      <div class="metrics">
        <div class="metric"><label>EVENTS 24H</label><b>${s.count}</b></div>
        <div class="metric"><label>MAX MAG</label><b style="color:${magColor(s.maxMag)}">${s.maxMag != null ? 'M' + s.maxMag.toFixed(1) : '--'}</b></div>
        <div class="metric"><label>M4.5+</label><b>${s.strong}</b></div>
        <div class="metric"><label>LATEST</label><b>${s.latest ? utcTime(s.latest.time) : '--'}</b></div>
      </div>
      <div class="list">${top.map((q) => `
        <button class="row" data-qid="${q.id}">
          <span class="tag" style="color:${magColor(q.mag)};border-color:${magColor(q.mag)}66">M${q.mag.toFixed(1)}</span>
          <span class="row-main">${esc(q.place)}</span>
          <span class="row-sub">${utcTime(q.time)}</span>
        </button>`).join('')}
      </div>`;
    for (const btn of bodies.quake.querySelectorAll('[data-qid]')) {
      btn.addEventListener('click', () => {
        const q = qs.find((x) => x.id === btn.dataset.qid);
        if (!q) return;
        store.select({ type: 'quake', data: q });
        sceneApi.flyTo(q.lat, q.lon);
      });
    }
  }

  function renderSwx() {
    const t = store.state.timeline.t;
    const { kp, plasma, mag, ovation } = store.state.data;
    const kpNow = valueAt(kp, t)?.kp ?? null;
    const pl = valueAt(plasma, t);
    const mg = valueAt(mag, t);
    drawKpGauge(gauge, kpNow);
    const bz = mg?.bz;
    swxMetrics.innerHTML = `
      <div class="metric"><label>WIND SPEED</label><b>${fixed(pl?.speed, 0)}<small> km/s</small></b></div>
      <div class="metric"><label>DENSITY</label><b>${fixed(pl?.density, 1)}<small> p/cm³</small></b></div>
      <div class="metric"><label>IMF Bz</label><b style="color:${bz != null && bz < -5 ? 'var(--red)' : 'inherit'}">${bz != null && bz > 0 ? '+' : ''}${fixed(bz, 1)}<small> nT</small></b></div>
      <div class="metric"><label>IMF Bt</label><b>${fixed(mg?.bt, 1)}<small> nT</small></b></div>
      <div class="metric wide"><label>AURORA FORECAST</label><b>${ovation ? `OVATION ${utcTime(ovation.forecastTime)}` : '--'}</b></div>`;
  }

  function renderNeo() {
    const { asteroids, neoOrbits } = store.state.data;
    if (!asteroids.length) {
      bodies.neo.innerHTML = `<div class="empty">AWAITING NASA NeoWs…</div>`;
      return;
    }
    const hazard = asteroids.filter((a) => a.hazardous).length;
    const closest = asteroids[0];
    bodies.neo.innerHTML = `
      <div class="metrics">
        <div class="metric"><label>THIS WEEK</label><b>${asteroids.length}</b></div>
        <div class="metric"><label>HAZARDOUS</label><b style="color:${hazard ? 'var(--amber)' : 'inherit'}">${hazard}</b></div>
        <div class="metric wide"><label>CLOSEST PASS</label><b>${fixed(closest.missLD, 2)}<small> LD · ${utcShort(closest.approachT)}</small></b></div>
      </div>
      <div class="list">${asteroids.slice(0, 6).map((a) => `
        <button class="row" data-nid="${a.id}">
          <span class="tag" style="color:${a.hazardous ? 'var(--amber)' : 'var(--cyan)'};border-color:${a.hazardous ? 'var(--amber)' : 'var(--cyan)'}55">${neoOrbits.has(a.id) ? '◆' : '◇'}</span>
          <span class="row-main">${esc(a.name)}</span>
          <span class="row-sub">${fixed(a.missLD, 1)} LD</span>
        </button>`).join('')}
      </div>
      <div class="note">◆ 3D TRAJECTORY · RADIAL SCALE LOG-COMPRESSED</div>`;
    for (const btn of bodies.neo.querySelectorAll('[data-nid]')) {
      btn.addEventListener('click', () => {
        const a = asteroids.find((x) => x.id === btn.dataset.nid);
        if (!a) return;
        store.select({ type: 'neo', data: a });
        const el = neoOrbits.get(a.id);
        if (el) {
          const g = geocentric(el, store.state.timeline.t);
          const { lat, lon } = raDecToLatLon(g.raDeg, g.decDeg, store.state.timeline.t);
          sceneApi.flyTo(lat, lon, Math.max(sceneApi.camera.position.length(), 4.6));
        }
      });
    }
  }

  function renderIss() {
    const d = store.state.data.issNow;
    if (!d) {
      bodies.iss.innerHTML = `<div class="empty">ACQUIRING ISS TELEMETRY…</div>`;
      return;
    }
    bodies.iss.innerHTML = `
      <div class="metrics">
        <div class="metric"><label>ALTITUDE</label><b>${fixed(d.altKm, 1)}<small> km</small></b></div>
        <div class="metric"><label>VELOCITY</label><b>${thousands(d.velKmh)}<small> km/h</small></b></div>
        <div class="metric wide"><label>POSITION <i class="live-dot"></i></label><b>${coord(d.lat, d.lon)}</b></div>
        <div class="metric"><label>SUNLIGHT</label><b>${d.visibility.toUpperCase()}</b></div>
        <div class="metric"><label>FOOTPRINT</label><b>${fixed(d.footprintKm, 0)}<small> km</small></b></div>
      </div>
      <button class="action" id="iss-track">⌖ CENTER ON ISS</button>`;
    bodies.iss.querySelector('#iss-track').addEventListener('click', () => {
      const cur = store.state.data.issNow;
      if (cur) {
        store.select({ type: 'iss', data: cur });
        sceneApi.flyTo(cur.lat, cur.lon);
      }
    });
  }

  function renderLog() {
    const entries = store.state.log.slice(-6).reverse();
    bodies.log.innerHTML = `<div class="loglines">${entries.map((e) =>
      `<div class="logline ${e.cls}"><span>${utcTime(e.t)}</span>${esc(e.msg)}</div>`
    ).join('') || '<div class="empty">--</div>'}</div>`;
  }

  store.on('data:neo', renderNeo);
  store.on('data:neoorbit', renderNeo);
  store.on('data:iss', renderIss);
  store.on('log', renderLog);
  renderQuakes(); renderSwx(); renderNeo(); renderIss(); renderLog();

  // text refresh against the (moving) timeline — 2 Hz is plenty
  setInterval(() => {
    renderQuakes();
    renderSwx();
  }, 500);
}

function drawKpGauge(canvas, kp) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H - 14, R = 84;
  ctx.clearRect(0, 0, W, H);

  const segColors = ['#51e07e', '#51e07e', '#51e07e', '#51e07e', '#86dd6a', '#ffd866', '#ffb454', '#ff7849', '#ff5e3a', '#ff4757'];
  for (let i = 0; i < 9; i++) {
    const a0 = Math.PI + (Math.PI * i) / 9 + 0.012;
    const a1 = Math.PI + (Math.PI * (i + 1)) / 9 - 0.012;
    ctx.beginPath();
    ctx.arc(cx, cy, R, a0, a1);
    ctx.lineWidth = 9;
    ctx.lineCap = 'butt';
    const active = kp != null && kp >= i;
    ctx.strokeStyle = active ? segColors[i] : 'rgba(80,120,150,0.18)';
    ctx.shadowColor = active ? segColors[i] : 'transparent';
    ctx.shadowBlur = active ? 7 : 0;
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // ticks
  ctx.fillStyle = 'rgba(150,190,215,0.5)';
  ctx.font = '10px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  for (const v of [0, 3, 6, 9]) {
    const a = Math.PI + (Math.PI * v) / 9;
    ctx.fillText(String(v), cx + Math.cos(a) * (R + 16), cy + Math.sin(a) * (R + 16) + 3);
  }

  // needle
  if (kp != null) {
    const a = Math.PI + (Math.PI * Math.min(kp, 9)) / 9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (R - 16), cy + Math.sin(a) * (R - 16));
    ctx.lineTo(cx + Math.cos(a) * (R + 7), cy + Math.sin(a) * (R + 7));
    ctx.strokeStyle = '#e8f4ff';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#e8f4ff';
    ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  const g = kpToG(kp);
  ctx.textAlign = 'center';
  ctx.font = '700 26px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#e8f4ff';
  ctx.shadowColor = g.color;
  ctx.shadowBlur = 10;
  ctx.fillText(kp != null ? kp.toFixed(1) : '--', cx, cy - 18);
  ctx.shadowBlur = 0;
  ctx.font = '600 11px "IBM Plex Mono", monospace';
  ctx.fillStyle = g.color;
  ctx.fillText(`Kp INDEX · ${g.label}`, cx, cy + 2);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
