// Earthquake layer: GPU point field (timeline-filtered in the shader) +
// magnitude-scaled expanding ripple rings.

import * as THREE from 'three';
import { latLonToVec3 } from '../util/geo.js';
import { magColor } from '../util/format.js';
import { store } from '../store.js';
import { sceneApi } from '../scene.js';

const RIPPLE_POOL = 26;

export function initQuakeLayer(scene) {
  const group = new THREE.Group();
  scene.add(group);

  let epochMs = Date.now(); // float-precision base for shader times
  let quakes = [];

  // ---- dots -----------------------------------------------------------------
  const uniforms = {
    uT: { value: 0 },          // seconds since epochMs
    uAnim: { value: 0 },       // wall-clock seconds for pulse
    uScale: { value: 600 }
  };
  let points = null;

  function rebuild() {
    if (points) {
      group.remove(points);
      points.geometry.dispose();
    }
    const n = quakes.length;
    const pos = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const col = new Float32Array(n * 3);
    const time = new Float32Array(n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const q = quakes[i];
      pos.set(latLonToVec3(q.lat, q.lon, 1.004), i * 3);
      mag[i] = q.mag ?? 0.5;
      c.set(magColor(q.mag));
      col.set([c.r, c.g, c.b], i * 3);
      time[i] = (q.time - epochMs) / 1000;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aTime', new THREE.BufferAttribute(time, 1));
    points = new THREE.Points(geo, dotMaterial(uniforms));
    points.renderOrder = 4;
    group.add(points);

    sceneApi.addPickable(points, (hit) => {
      const q = quakes[hit.index];
      if (!q) return null;
      if (q.time > store.state.timeline.t) return null; // not yet visible on timeline
      const p = new THREE.Vector3(...latLonToVec3(q.lat, q.lon, 1.004));
      const d = sceneApi.camera.position.length();
      if (p.normalize().dot(sceneApi.camera.position.clone().normalize()) < 1 / d - 0.02) return null;
      return { type: 'quake', data: q };
    });
  }

  // ---- ripples ----------------------------------------------------------------
  const ripples = [];
  const ringGeo = new THREE.RingGeometry(0.94, 1, 64);
  for (let i = 0; i < RIPPLE_POOL; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
    m.visible = false;
    m.renderOrder = 5;
    group.add(m);
    ripples.push({ mesh: m, life: 0, dur: 1, maxR: 0.1 });
  }

  function spawnRipple(q) {
    const slot = ripples.find((r) => !r.mesh.visible) ??
      ripples.reduce((a, b) => (a.life / a.dur > b.life / b.dur ? a : b));
    const mag = q.mag ?? 1;
    slot.life = 0;
    slot.dur = 1.4 + Math.max(mag, 0) * 0.45;
    slot.maxR = 0.03 + Math.max(mag, 0.5) ** 1.9 * 0.0075;
    slot.mesh.material.color.set(magColor(q.mag));
    const p = new THREE.Vector3(...latLonToVec3(q.lat, q.lon, 1.006));
    slot.mesh.position.copy(p);
    slot.mesh.lookAt(p.clone().multiplyScalar(2));
    slot.mesh.visible = true;
  }

  // ---- replay/live trigger pointer ---------------------------------------------
  let cursor = 0;     // next quake index to fire
  let lastT = store.state.timeline.t;

  function seekCursor(t) {
    let lo = 0, hi = quakes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (quakes[mid].time <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  store.on('data:quakes', () => {
    quakes = store.state.data.quakes;
    epochMs = quakes.length ? quakes[0].time : Date.now();
    rebuild();
    cursor = seekCursor(store.state.timeline.t);
  });

  // ---- per-frame -------------------------------------------------------------
  let anim = 0;
  sceneApi.onFrame((dt) => {
    group.visible = store.state.layers.quakes;
    anim += dt;
    const t = store.state.timeline.t;
    uniforms.uT.value = (t - epochMs) / 1000;
    uniforms.uAnim.value = anim;
    uniforms.uScale.value = sceneApi.renderer.domElement.clientHeight /
      (2 * Math.tan((sceneApi.camera.fov * Math.PI) / 360));

    if (group.visible && quakes.length) {
      if (t < lastT - 1000) {
        cursor = seekCursor(t); // scrubbed backwards: re-seek, no retro ripples
      }
      let fired = 0;
      while (cursor < quakes.length && quakes[cursor].time <= t && fired < 7) {
        // suppress ripple storm on initial load / big jumps: only fire if event
        // is within 90 replay-seconds of the cutoff
        const q = quakes[cursor];
        if (t - q.time < 90_000 * Math.max(store.state.timeline.speed / 1800, 1)) {
          spawnRipple(q);
          fired++;
        }
        cursor++;
      }
    }
    lastT = t;

    for (const r of ripples) {
      if (!r.mesh.visible) continue;
      r.life += dt;
      const k = r.life / r.dur;
      if (k >= 1) { r.mesh.visible = false; continue; }
      const ease = 1 - Math.pow(1 - k, 2.2);
      r.mesh.scale.setScalar(Math.max(r.maxR * ease, 1e-4));
      r.mesh.material.opacity = (1 - k) ** 1.6 * 0.85;
    }
  });

  return { group };
}

function dotMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aMag;
      attribute vec3 aColor;
      attribute float aTime;
      uniform float uT;
      uniform float uAnim;
      uniform float uScale;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vCore;
      void main() {
        vColor = aColor;
        float age = uT - aTime;              // seconds since event at displayed time
        float vis = step(0.0, age) * step(age, 90000.0);
        // newer events brighter; fade floor keeps full 24h visible
        float fresh = exp(-age / 14400.0);
        vAlpha = vis * (0.30 + 0.70 * fresh);
        vCore = fresh;
        float pulse = 1.0 + 0.3 * sin(uAnim * 5.0 + aTime) * smoothstep(7200.0, 0.0, age);
        float size = (1.5 + max(aMag, 0.4) * 1.55) * pulse;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * (uScale / -mv.z) * 0.012;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vCore;
      void main() {
        if (vAlpha <= 0.001) discard;
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float core = smoothstep(0.45, 0.0, d);
        float halo = smoothstep(1.0, 0.35, d) * 0.22;
        vec3 col = vColor * (0.75 + core * (0.55 + 0.5 * vCore));
        gl_FragColor = vec4(col, (core + halo) * vAlpha);
      }`
  });
}
