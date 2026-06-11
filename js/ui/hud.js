// Top bar: brand, UTC master clock, mode badge, feed health chips.

import { store } from '../store.js';
import { utcDate, utcTime, age } from '../util/format.js';

const FEEDS = [
  ['USGS', 'USGS'],
  ['SWPC', 'SWPC'],
  ['NEO', 'NEO'],
  ['ISS', 'ISS']
];

export function initHud(root) {
  root.innerHTML = `
    <div class="brand">
      <div class="brand-mark"><span></span></div>
      <div class="brand-text">
        <div class="brand-name">TERRA LIVE</div>
        <div class="brand-sub">EARTH OBSERVATION COMMAND</div>
      </div>
    </div>
    <div class="clock">
      <div class="clock-time" id="clock-time">--:--:--</div>
      <div class="clock-sub"><span id="clock-date">----------</span> UTC · <span id="mode-badge" class="live">LIVE</span></div>
    </div>
    <div class="hud-right">
      <div class="chips" id="feed-chips"></div>
      <button class="menu-btn" id="menu-btn" aria-label="panels">☰</button>
    </div>`;

  const chipsEl = root.querySelector('#feed-chips');
  chipsEl.innerHTML = FEEDS.map(([key, label]) =>
    `<div class="chip" id="chip-${key}" title=""><i></i><span>${label}</span></div>`
  ).join('');

  const timeEl = root.querySelector('#clock-time');
  const dateEl = root.querySelector('#clock-date');
  const modeEl = root.querySelector('#mode-badge');

  function renderChips() {
    for (const [key] of FEEDS) {
      const chip = root.querySelector(`#chip-${key}`);
      const f = store.state.feeds[key];
      const status = f?.status ?? 'wait';
      chip.className = `chip ${status}`;
      chip.title = f
        ? `${key}: ${status.toUpperCase()}${f.t ? ` · updated ${age(Date.now() - f.t)} ago` : ''}${f.note ? ` · ${f.note}` : ''}`
        : `${key}: waiting`;
    }
  }
  store.on('feed', renderChips);
  renderChips();

  // menu button toggles left panel on mobile
  root.querySelector('#menu-btn').addEventListener('click', () => {
    document.body.classList.toggle('panel-open');
  });

  let lastSec = -1;
  return {
    tick() {
      const tl = store.state.timeline;
      const sec = Math.floor(tl.t / 1000);
      if (sec !== lastSec) {
        lastSec = sec;
        timeEl.textContent = utcTime(tl.t);
        dateEl.textContent = utcDate(tl.t);
        if (tl.live) {
          modeEl.textContent = 'LIVE';
          modeEl.className = 'live';
          timeEl.classList.remove('replay');
        } else {
          modeEl.textContent = tl.playing ? 'REPLAY ▶' : 'REPLAY ❚❚';
          modeEl.className = 'replay';
          timeEl.classList.add('replay');
        }
        // refresh chip ages once a second
        renderChips();
      }
    }
  };
}
