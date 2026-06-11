// Renderer / camera / controls / picking / frame loop.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { latLonToVec3 } from './util/geo.js';

const frameCallbacks = [];
const pickables = []; // { object3d, resolve(intersection) → selection|null }

export const sceneApi = {
  scene: null,
  camera: null,
  renderer: null,
  controls: null,
  onFrame(fn) { frameCallbacks.push(fn); },
  addPickable(object3d, resolve) { pickables.push({ object3d, resolve }); },
  flyTo: null
};

export function initScene(container) {
  // container can be 0×0 when the page loads hidden/headless — fall back so the
  // renderer always has a real drawing buffer
  const sizeOf = () => {
    let w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) { w = window.innerWidth || 1280; h = window.innerHeight || 720; }
    if (!w || !h) { w = 1280; h = 720; }
    return [w, h];
  };
  let [W, H] = sizeOf();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H);
  renderer.setClearColor(0x02060d, 1);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, W / H, 0.05, 400);
  camera.position.set(...latLonToVec3(18, 35, 3.6)); // opens on EMEA/Africa daylight side

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.rotateSpeed = 0.45;
  controls.minDistance = 1.45;
  controls.maxDistance = 9.5;
  controls.enablePan = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.22;

  // any user interaction stops the slow idle rotation for a while
  let idleTimer = null;
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
    if (idleTimer) clearTimeout(idleTimer);
  });
  controls.addEventListener('end', () => {
    idleTimer = setTimeout(() => { controls.autoRotate = true; }, 25_000);
  });

  // ---- picking (click / tap with movement threshold) ----------------------
  const ray = new THREE.Raycaster();
  ray.params.Points = { threshold: 0.022 };
  const ndc = new THREE.Vector2();
  let downPos = null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downPos = [e.clientX, e.clientY];
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downPos) return;
    const moved = Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]);
    downPos = null;
    if (moved > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    ray.setFromCamera(ndc, camera);
    let best = null;
    for (const { object3d, resolve } of pickables) {
      if (!object3d.visible || !object3d.parent?.visible) continue;
      const hits = ray.intersectObject(object3d, false);
      for (const h of hits) {
        const sel = resolve(h);
        if (sel && (!best || h.distance < best.dist)) best = { dist: h.distance, sel };
      }
    }
    sceneApi.emitPick?.(best ? best.sel : null);
  });

  // ---- camera fly-to (used by list clicks) --------------------------------
  let fly = null;
  sceneApi.flyTo = (lat, lon, dist = null) => {
    const d = dist ?? camera.position.length();
    const target = new THREE.Vector3(...latLonToVec3(lat, lon, d));
    fly = { from: camera.position.clone(), to: target, t: 0 };
    controls.autoRotate = false;
  };

  // ---- resize --------------------------------------------------------------
  const onResize = () => {
    const [w, h] = sizeOf();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(onResize).observe(container);
  }

  // ---- frame loop -----------------------------------------------------------
  const clock = new THREE.Clock();
  const tick = () => {
    const dt = Math.min(clock.getDelta(), 0.1);
    if (fly) {
      fly.t += dt / 0.9;
      const k = fly.t >= 1 ? 1 : 1 - Math.pow(1 - fly.t, 3);
      const len = THREE.MathUtils.lerp(fly.from.length(), fly.to.length(), k);
      camera.position.copy(fly.from).lerp(fly.to, k).setLength(len);
      if (fly.t >= 1) fly = null;
    }
    controls.update();
    for (const fn of frameCallbacks) fn(dt);
    renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(tick);
  // rAF stops entirely while the tab/window is hidden — keep state and frames
  // advancing at low rate so the view is current the instant it is shown again
  setInterval(() => { if (document.hidden) tick(); }, 250);

  Object.assign(sceneApi, { scene, camera, renderer, controls });
  return sceneApi;
}

/** Is a surface point (unit normal) on the camera-facing hemisphere (beyond horizon)? */
export function facingCamera(pointVec3, camera) {
  const d = camera.position.length();
  const n = pointVec3.clone().normalize();
  const c = camera.position.clone().normalize();
  return n.dot(c) > 1 / d - 0.02;
}
