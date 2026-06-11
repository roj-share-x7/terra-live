// ISS layer: live position (smoothly interpolated along the sampled orbit
// track, corrected by 5-second telemetry fixes) + orbit trail + ground track.

import * as THREE from 'three';
import { latLonToVec3, EARTH_RADIUS_KM } from '../util/geo.js';
import { store } from '../store.js';
import { sceneApi } from '../scene.js';
import { makeGlowTexture } from '../globe.js';

export function initIssLayer(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---- marker ------------------------------------------------------------------
  const marker = new THREE.Group();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('#ffffff', '#8fd8ff'),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9
  }));
  glow.scale.setScalar(0.2);
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeIssIcon(), transparent: true, depthWrite: false, depthTest: false
  }));
  icon.scale.set(0.085, 0.085, 1);
  icon.renderOrder = 11;
  const label = makeTextSprite('ISS', '#cfeeff');
  label.position.set(0, 0.07, 0);
  const hit = new THREE.Mesh(
    new THREE.SphereGeometry(0.08),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  marker.add(glow, icon, label, hit);
  marker.visible = false;
  group.add(marker);

  sceneApi.addPickable(hit, () => {
    const d = store.state.data.issNow;
    return d ? { type: 'iss', data: d } : null;
  });

  // ---- orbit trail + ground track -------------------------------------------------
  let trail = null;
  let groundTrack = null;

  function rebuildTrail() {
    const track = store.state.data.issTrack;
    if (track.length < 4) return;
    if (trail) { group.remove(trail); trail.geometry.dispose(); }
    if (groundTrack) { group.remove(groundTrack); groundTrack.geometry.dispose(); }

    const pos = [];
    const col = [];
    const gpos = [];
    const c = new THREE.Color('#8fd8ff');
    for (let i = 0; i < track.length; i++) {
      const p = track[i];
      pos.push(...latLonToVec3(p.lat, p.lon, 1 + p.altKm / EARTH_RADIUS_KM));
      const k = i / (track.length - 1);
      const w = 0.18 + 0.82 * k; // past faint → future bright
      col.push(c.r * w, c.g * w, c.b * w);
      gpos.push(...latLonToVec3(p.lat, p.lon, 1.003));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    trail = new THREE.Line(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    group.add(trail);

    const ggeo = new THREE.BufferGeometry();
    ggeo.setAttribute('position', new THREE.Float32BufferAttribute(gpos, 3));
    groundTrack = new THREE.Line(ggeo, new THREE.LineBasicMaterial({
      color: 0x8fd8ff, transparent: true, opacity: 0.18, depthWrite: false
    }));
    group.add(groundTrack);
  }
  store.on('data:isstrack', rebuildTrail);

  // ---- smooth position: slerp along track samples, corrected by live fixes --------
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  function trackPositionAt(tMs) {
    const track = store.state.data.issTrack;
    if (track.length < 2) return null;
    if (tMs <= track[0].t || tMs >= track.at(-1).t) return null;
    let lo = 0, hi = track.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (track[mid].t <= tMs) lo = mid;
      else hi = mid;
    }
    const a = track[lo], b = track[hi];
    const k = (tMs - a.t) / (b.t - a.t);
    tmpA.set(...latLonToVec3(a.lat, a.lon, 1));
    tmpB.set(...latLonToVec3(b.lat, b.lon, 1));
    const angle = tmpA.angleTo(tmpB);
    const r = 1 + (a.altKm + (b.altKm - a.altKm) * k) / EARTH_RADIUS_KM;
    if (angle < 1e-6) return tmpA.multiplyScalar(r);
    // spherical interpolation
    const sinT = Math.sin(angle);
    const out = tmpA.clone().multiplyScalar(Math.sin((1 - k) * angle) / sinT)
      .addScaledVector(tmpB, Math.sin(k * angle) / sinT)
      .normalize()
      .multiplyScalar(r);
    return out;
  }

  let correction = new THREE.Vector3(); // small offset between live fix and track model
  store.on('data:iss', () => {
    const d = store.state.data.issNow;
    const model = trackPositionAt(d.t);
    const real = new THREE.Vector3(...latLonToVec3(d.lat, d.lon, 1 + d.altKm / EARTH_RADIUS_KM));
    correction = model ? real.sub(model) : new THREE.Vector3();
    marker.visible = true;
  });

  sceneApi.onFrame(() => {
    group.visible = store.state.layers.iss;
    if (!group.visible || !marker.visible) return;
    const now = Date.now(); // ISS is always tracked live
    const model = trackPositionAt(now);
    if (model) {
      marker.position.copy(model).add(correction);
    } else if (store.state.data.issNow) {
      const d = store.state.data.issNow;
      marker.position.set(...latLonToVec3(d.lat, d.lon, 1 + d.altKm / EARTH_RADIUS_KM));
    }
  });

  return { group };
}

function makeIssIcon() {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d');
  ctx.translate(48, 48);
  ctx.strokeStyle = '#eaf7ff';
  ctx.fillStyle = '#eaf7ff';
  ctx.lineWidth = 5;
  ctx.shadowColor = '#8fd8ff';
  ctx.shadowBlur = 9;
  // solar arrays
  ctx.fillRect(-44, -13, 26, 26);
  ctx.fillRect(18, -13, 26, 26);
  // truss
  ctx.beginPath();
  ctx.moveTo(-18, 0); ctx.lineTo(18, 0);
  ctx.stroke();
  // modules
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTextSprite(text, color) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = '600 30px "IBM Plex Mono", monospace';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 16;
  c.width = w; c.height = 40;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 8, 21);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false
  }));
  sp.scale.set(0.0023 * w, 0.0023 * 40, 1);
  sp.renderOrder = 11;
  return sp;
}
