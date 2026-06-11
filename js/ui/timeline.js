// 24-hour timeline: scrub & replay earthquakes + space weather.
// Sparkline canvas behind the slider shows Kp history + quake event ticks.

import { store } from '../store.js';
import { utcTime, magColor } from '../util/format.js';

const SPEEDS = [600, 1800, 5400]; // replay seconds per real second
const WINDOW = 24 * 3600 * 1000;

export function initTimeline(root) {
  root.innerHTML = `
    <button class="tl-btn" id="tl-live">● LIVE</button>
    <button class="tl-btn" id="tl-play" aria-label="play">▶</button>
    <button class="tl-btn" id="tl-speed">×1800</button>
    <div class="tl-track">
      <canvas id="tl-spark"></canvas>
      <input type="range" id="tl-slider" min="0" max="1000" step="1" value="1000" aria-label="timeline">
      <div class="tl-scale"><span>−24H</span><span>−18H</span><span>−12H</span><span>−6H</span><span>NOW</span></div>
    </div>
    <div class="tl-readout"><span id="tl-time">--:--:--</span><span id="tl-delta">REALTIME</span></div>`;

  const liveBtn = root.querySelector('#tl-live');
  const playBtn = root.querySelector('#tl-play');
  const speedBtn = root.querySelector('#tl-speed');
  const slider = root.querySelector('#tl-slider');
  const spark = root.querySelector('#tl-spark');
  const timeEl = root.querySelector('#tl-time');
  const deltaEl = root.querySelector('#tl-delta');

  const tl = store.state.timeline;
  let speedIdx = 1;

  liveBtn.addEventListener('click', () => {
    tl.live = true;
    tl.playing = false;
    tl.t = Date.now();
  });

  playBtn.addEventListener('click', () => {
    if (tl.live) {
      tl.live = false;
      tl.playing = true;
      tl.t = Date.now() - WINDOW;
    } else {
      tl.playing = !tl.playing;
    }
  });

  speedBtn.addEventListener('click', () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    tl.speed = SPEEDS[speedIdx];
    speedBtn.textContent = `×${tl.speed}`;
  });

  let scrubbing = false;
  slider.addEventListener('pointerdown', () => { scrubbing = true; });
  slider.addEventListener('pointerup', () => { scrubbing = false; });
  slider.addEventListener('input', () => {
    const now = Date.now();
    const k = Number(slider.value) / 1000;
    if (k >= 0.9995) {
      tl.live = true;
      tl.t = now;
    } else {
      tl.live = false;
      tl.t = now - WINDOW + k * WINDOW;
    }
  });

  // ---- sparkline -------------------------------------------------------------
  function drawSpark() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = spark.clientWidth, h = spark.clientHeight;
    if (!w || !h) return;
    if (spark.width !== w * dpr) { spark.width = w * dpr; spark.height = h * dpr; }
    const ctx = spark.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const now = Date.now();
    const t0 = now - WINDOW;
    const x = (t) => ((t - t0) / WINDOW) * w;

    // Kp filled steps
    const kp = store.state.data.kp;
    if (kp.length) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      let started = false;
      for (const d of kp) {
        if (d.t < t0 - 3 * 3600 * 1000) continue;
        const px = Math.max(0, x(d.t));
        const py = h - (Math.min(d.kp, 9) / 9) * (h - 6);
        if (!started) { ctx.lineTo(px, py); started = true; }
        ctx.lineTo(px, py);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = 'rgba(81, 224, 126, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(81, 224, 126, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // quake ticks
    for (const q of store.state.data.quakes) {
      if (q.time < t0 || q.mag == null) continue;
      const m = Math.max(q.mag, 0.5);
      const px = x(q.time);
      ctx.strokeStyle = magColor(q.mag) + (m >= 4.5 ? 'ee' : '88');
      ctx.lineWidth = m >= 5.5 ? 2 : 1;
      const th = 4 + m * 4.2;
      ctx.beginPath();
      ctx.moveTo(px, h);
      ctx.lineTo(px, h - Math.min(th, h - 2));
      ctx.stroke();
    }
  }
  store.on('data:quakes', drawSpark);
  store.on('data:spacewx', drawSpark);
  setInterval(drawSpark, 30_000);
  window.addEventListener('resize', drawSpark);
  requestAnimationFrame(drawSpark);

  // ---- per-frame sync --------------------------------------------------------
  let lastSec = -1;
  return {
    tick() {
      const now = Date.now();
      if (!scrubbing) {
        const k = tl.live ? 1 : Math.min(Math.max((tl.t - (now - WINDOW)) / WINDOW, 0), 1);
        slider.value = String(Math.round(k * 1000));
      }
      playBtn.textContent = tl.playing && !tl.live ? '❚❚' : '▶';
      liveBtn.classList.toggle('on', tl.live);

      const sec = Math.floor(tl.t / 1000);
      if (sec !== lastSec) {
        lastSec = sec;
        timeEl.textContent = utcTime(tl.t);
        if (tl.live) {
          deltaEl.textContent = 'REALTIME';
          deltaEl.classList.remove('replay');
        } else {
          const behind = Math.max(now - tl.t, 0);
          const hh = Math.floor(behind / 3600000);
          const mm = Math.floor((behind % 3600000) / 60000);
          deltaEl.textContent = `T−${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
          deltaEl.classList.add('replay');
        }
      }
    }
  };
}
