// TERRA LIVE — boot sequence and master loop.

import { initScene, sceneApi } from './scene.js';
import { buildGlobe } from './globe.js';
import { initQuakeLayer } from './layers/earthquakes.js';
import { initSpaceWxLayer } from './layers/spacewx.js';
import { initAsteroidLayer } from './layers/asteroids.js';
import { initIssLayer } from './layers/iss.js';
import { initHud } from './ui/hud.js';
import { initPanels } from './ui/panels.js';
import { initDetail } from './ui/detail.js';
import { initTimeline } from './ui/timeline.js';
import { startFeeds } from './feeds.js';
import { store } from './store.js';

const bootLines = document.getElementById('boot-lines');
const bootEl = document.getElementById('boot');

function bootLog(msg, cls = '') {
  const div = document.createElement('div');
  div.className = `boot-line ${cls}`;
  div.textContent = msg;
  bootLines.appendChild(div);
}

async function main() {
  bootLog('TERRA LIVE v1.0 — EARTH OBSERVATION COMMAND');
  bootLog('initializing WebGL pipeline …');

  const api = initScene(document.getElementById('app'));
  api.emitPick = (sel) => store.select(sel);

  bootLog('loading Natural Earth geometry …');
  const globe = await buildGlobe(api.scene);
  bootLog('globe online ✓', 'ok');

  initQuakeLayer(api.scene);
  initSpaceWxLayer(api.scene);
  initAsteroidLayer(api.scene);
  initIssLayer(api.scene);

  const hud = initHud(document.getElementById('topbar'));
  initPanels(document.getElementById('left-panel'));
  initDetail(document.getElementById('detail-panel'));
  const timeline = initTimeline(document.getElementById('timeline'));

  bootLog('establishing uplinks: USGS · SWPC · NeoWs · WTIA …');
  startFeeds();

  // boot overlay dismissal: first real data or 8 s, whichever first
  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    setTimeout(() => bootEl.classList.add('hide'), 450);
    setTimeout(() => bootEl.remove(), 1600);
  };
  const offQ = store.on('data:quakes', () => {
    bootLog(`seismic feed ✓  ${store.state.data.quakes.length} events / 24 h`, 'ok');
    dismiss();
    offQ();
  });
  setTimeout(dismiss, 8000);

  store.addLog('TERRA LIVE command center online');

  // debug / verification hook
  window.__terra = { store, sceneApi };

  // ---- master clock: timeline progression -----------------------------------
  sceneApi.onFrame((dt) => {
    const tl = store.state.timeline;
    if (tl.live) {
      tl.t = Date.now();
    } else if (tl.playing) {
      tl.t += dt * tl.speed * 1000;
      if (tl.t >= Date.now()) {
        tl.t = Date.now();
        tl.live = true;
        tl.playing = false;
      }
    }
    globe.update(tl.t);
    hud.tick();
    timeline.tick();
  });
}

main().catch((e) => {
  bootLog(`FATAL: ${e?.message ?? e}`, 'err');
  console.error(e);
});
