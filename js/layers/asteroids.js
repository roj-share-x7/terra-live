// Near-Earth asteroid layer: real trajectories propagated from NeoWs osculating
// elements (heliocentric Kepler → geocentric equatorial → Earth-fixed scene via
// GMST). Radial distances are log-compressed for display; directions are real.

import * as THREE from 'three';
import { latLonToVec3, gmstDeg, DEG } from '../util/geo.js';
import { geocentric } from '../util/orbital.js';
import { store } from '../store.js';
import { sceneApi } from '../scene.js';
import { makeGlowTexture } from '../globe.js';

const WINDOW_DAYS = 2.5;   // trajectory drawn ± this around close approach
const SAMPLES = 96;

/** Log-compressed display radius (Earth radius = 1 world unit). */
export function displayRadius(distKm) {
  return 1 + 1.55 * Math.log10(1 + distKm / 25_000);
}

export function initAsteroidLayer(scene) {
  // Inertial frame container: counter-rotated by GMST each frame so the
  // equatorial-inertial trajectories sit correctly over the rotating Earth.
  const inertial = new THREE.Group();
  scene.add(inertial);

  const built = new Map(); // id → { marker, samples, label }
  const glowTex = makeGlowTexture('#ffffff', '#ff8c5a');
  const glowTexSafe = makeGlowTexture('#ffffff', '#41d8f0');

  function buildAsteroid(a, el) {
    if (built.has(a.id)) return;

    const t0 = a.approachT - WINDOW_DAYS * 86400_000;
    const t1 = a.approachT + WINDOW_DAYS * 86400_000;
    const samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      const t = t0 + ((t1 - t0) * i) / (SAMPLES - 1);
      const g = geocentric(el, t);
      // inertial mapping: RA plays the role of longitude (GMST applied on the group)
      const dir = new THREE.Vector3(...latLonToVec3(g.decDeg, g.raDeg, 1));
      samples.push({ t, dir, distKm: g.distKm });
    }

    const color = a.hazardous ? new THREE.Color('#ff7849') : new THREE.Color('#41d8f0');

    // trajectory line — vertex colors fade toward the ends, peak at close approach
    const pos = new Float32Array(SAMPLES * 3);
    const col = new Float32Array(SAMPLES * 3);
    for (let i = 0; i < SAMPLES; i++) {
      const s = samples[i];
      const p = s.dir.clone().multiplyScalar(displayRadius(s.distKm));
      pos.set([p.x, p.y, p.z], i * 3);
      const k = 1 - Math.abs(i / (SAMPLES - 1) - 0.5) * 2; // 0 ends → 1 center
      const w = 0.12 + 0.88 * Math.pow(k, 1.6);
      col.set([color.r * w, color.g * w, color.b * w], i * 3);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
    inertial.add(line);

    // close-approach tick
    const caIdx = samples.reduce((best, s, i) => (s.distKm < samples[best].distKm ? i : best), 0);
    const caPos = samples[caIdx].dir.clone().multiplyScalar(displayRadius(samples[caIdx].distKm));
    const ca = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5
    }));
    ca.scale.setScalar(0.09);
    ca.position.copy(caPos);
    inertial.add(ca);

    // marker (current position) + glow + label
    const marker = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.022),
      new THREE.MeshBasicMaterial({ color })
    );
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: a.hazardous ? glowTex : glowTexSafe,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85
    }));
    glow.scale.setScalar(0.16);
    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(0.09),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.userData.asteroid = a;
    const label = makeLabel(a.name, a.hazardous ? '#ffb454' : '#9adcf0');
    label.position.set(0, 0.085, 0);
    marker.add(body, glow, hit, label);
    inertial.add(marker);

    sceneApi.addPickable(hit, () => ({ type: 'neo', data: a }));

    built.set(a.id, { marker, body, samples, line, ca, label });
  }

  function syncBuilt() {
    const { asteroids, neoOrbits } = store.state.data;
    for (const a of asteroids) {
      const el = neoOrbits.get(a.id);
      if (el) buildAsteroid(a, el);
    }
  }
  store.on('data:neoorbit', syncBuilt);
  store.on('data:neo', syncBuilt);

  // ---- per-frame ---------------------------------------------------------------
  sceneApi.onFrame(() => {
    inertial.visible = store.state.layers.neo;
    if (!inertial.visible) return;
    const t = store.state.timeline.t;
    inertial.rotation.y = -gmstDeg(t) * DEG;

    for (const { marker, body, samples } of built.values()) {
      marker.position.copy(positionAt(samples, t));
      body.rotation.y += 0.01;
      body.rotation.x += 0.004;
    }
  });

  return { group: inertial, displayRadius };
}

function positionAt(samples, t) {
  if (t <= samples[0].t) return scaled(samples[0]);
  if (t >= samples.at(-1).t) return scaled(samples.at(-1));
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo], b = samples[hi];
  const k = (t - a.t) / (b.t - a.t);
  const dir = a.dir.clone().lerp(b.dir, k).normalize();
  const dist = a.distKm + (b.distKm - a.distKm) * k;
  return dir.multiplyScalar(displayRadius(dist));
}

function scaled(s) {
  return s.dir.clone().multiplyScalar(displayRadius(s.distKm));
}

function makeLabel(text, color = '#9adcf0') {
  const short = text.length > 18 ? text.slice(0, 17) + '…' : text;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = '500 26px "IBM Plex Mono", monospace';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(short).width) + 18;
  c.width = w;
  c.height = 38;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 7;
  ctx.textBaseline = 'middle';
  ctx.fillText(short, 9, 20);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0.92
  }));
  sp.scale.set(0.0026 * w, 0.0026 * 38, 1);
  sp.renderOrder = 10;
  return sp;
}
