// Space weather layer: OVATION aurora particle field + solar wind stream.
// Aurora intensity couples to real Bz (southward IMF brightens the oval).

import * as THREE from 'three';
import { latLonToVec3, subsolarPoint } from '../util/geo.js';
import { valueAt } from '../data/fetcher.js';
import { store } from '../store.js';
import { sceneApi } from '../scene.js';

export function initSpaceWxLayer(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---- aurora point field -----------------------------------------------------
  const auroraUniforms = {
    uScale: { value: 600 },
    uBoost: { value: 1 },
    uAnim: { value: 0 }
  };
  let aurora = null;

  function rebuildAurora() {
    const ov = store.state.data.ovation;
    if (!ov) return;
    if (aurora) {
      group.remove(aurora);
      aurora.geometry.dispose();
    }
    const pts = ov.points;
    const n = pts.length;
    const pos = new Float32Array(n * 3);
    const prob = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set(latLonToVec3(pts[i].lat, pts[i].lon, 1.022), i * 3);
      prob[i] = pts[i].p / 100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aP', new THREE.BufferAttribute(prob, 1));
    aurora = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: auroraUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aP;
        uniform float uScale;
        uniform float uAnim;
        varying float vP;
        varying float vFlick;
        void main() {
          vP = aP;
          vFlick = 0.85 + 0.15 * sin(uAnim * 2.0 + position.x * 37.0 + position.z * 51.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = (2.0 + aP * 7.0) * (uScale / -mv.z) * 0.012;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uBoost;
        varying float vP;
        varying float vFlick;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float fall = smoothstep(1.0, 0.0, d);
          vec3 lowC = vec3(0.18, 1.0, 0.62);
          vec3 midC = vec3(0.85, 1.0, 0.45);
          vec3 hiC  = vec3(1.0, 0.45, 0.3);
          vec3 col = mix(lowC, midC, smoothstep(0.25, 0.55, vP));
          col = mix(col, hiC, smoothstep(0.55, 0.85, vP));
          float a = fall * (0.06 + vP * 0.36) * uBoost * vFlick;
          gl_FragColor = vec4(col * (0.8 + vP), a);
        }`
    }));
    aurora.renderOrder = 6;
    group.add(aurora);
  }

  store.on('data:ovation', rebuildAurora);

  // ---- solar wind particle stream ----------------------------------------------
  const N = 460;
  const wind = {
    impact: new Float32Array(N),   // perpendicular distance from sun-earth axis
    angle: new Float32Array(N),    // azimuth around the axis
    s: new Float32Array(N),        // progress along stream [0,1]
    rate: new Float32Array(N)
  };
  for (let i = 0; i < N; i++) {
    wind.impact[i] = Math.pow(Math.random(), 0.6) * 3.4 + 0.12;
    wind.angle[i] = Math.random() * Math.PI * 2;
    wind.s[i] = Math.random();
    wind.rate[i] = 0.8 + Math.random() * 0.4;
  }
  const windPos = new Float32Array(N * 3);
  const windGeo = new THREE.BufferGeometry();
  windGeo.setAttribute('position', new THREE.BufferAttribute(windPos, 3));
  const windMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0.5 }, uScale: { value: 600 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = 1.8 * (uScale / -mv.z) * 0.012;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        gl_FragColor = vec4(vec3(0.55, 0.85, 1.0), smoothstep(1.0, 0.0, d) * uAlpha);
      }`
  });
  const windPoints = new THREE.Points(windGeo, windMat);
  windPoints.renderOrder = 2;
  windPoints.frustumCulled = false;
  group.add(windPoints);

  const START = 26, END = -7; // along sun axis, world units

  // ---- per-frame ------------------------------------------------------------------
  sceneApi.onFrame((dt) => {
    group.visible = store.state.layers.spacewx;
    if (!group.visible) return;

    auroraUniforms.uAnim.value += dt;
    const scale = sceneApi.renderer.domElement.clientHeight /
      (2 * Math.tan((sceneApi.camera.fov * Math.PI) / 360));
    auroraUniforms.uScale.value = scale;
    windMat.uniforms.uScale.value = scale;

    const t = store.state.timeline.t;
    const pl = valueAt(store.state.data.plasma, t);
    const mg = valueAt(store.state.data.mag, t);
    const speed = pl?.speed ?? 400;
    const density = pl?.density ?? 4;
    const bz = mg?.bz ?? 0;

    // southward Bz (negative) brightens the oval — real coupling, real data
    auroraUniforms.uBoost.value = THREE.MathUtils.clamp(1 - bz / 12, 0.8, 2.1);
    windMat.uniforms.uAlpha.value = THREE.MathUtils.clamp(0.18 + density / 18, 0.18, 0.85);

    const sp = subsolarPoint(t);
    const axis = new THREE.Vector3(...latLonToVec3(sp.lat, sp.lon, 1));
    const perpA = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
    if (perpA.lengthSq() < 0.01) perpA.set(1, 0, 0);
    const perpB = axis.clone().cross(perpA).normalize();

    const visualRate = (speed / 400) * 0.16; // progress per second
    const tmp = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      wind.s[i] += dt * visualRate * wind.rate[i];
      if (wind.s[i] > 1) {
        wind.s[i] -= 1;
        wind.angle[i] = Math.random() * Math.PI * 2;
        wind.impact[i] = Math.pow(Math.random(), 0.6) * 3.4 + 0.12;
      }
      const along = START + (END - START) * wind.s[i];
      // magnetopause deflection: particles with small impact parameter get pushed
      // outward as they pass the planet (|along| small)
      let r = wind.impact[i];
      const near = Math.exp(-(along * along) / 14);
      if (r < 1.9) r = THREE.MathUtils.lerp(r, 1.9 + (r / 1.9) * 1.1, near);
      tmp.copy(axis).multiplyScalar(along)
        .addScaledVector(perpA, Math.cos(wind.angle[i]) * r)
        .addScaledVector(perpB, Math.sin(wind.angle[i]) * r);
      windPos.set([tmp.x, tmp.y, tmp.z], i * 3);
    }
    windGeo.attributes.position.needsUpdate = true;
  });

  return { group };
}
