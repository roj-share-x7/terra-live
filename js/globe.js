// The globe: shader ocean with real day/night terminator, Natural Earth
// coastlines, dot-matrix landmass, graticule, atmosphere glow, sun, stars.

import * as THREE from 'three';
import { latLonToVec3, subsolarPoint, pointInRing, DEG } from './util/geo.js';

const R = 1;

export async function buildGlobe(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---- ocean sphere with day/night shading --------------------------------
  const oceanUniforms = {
    uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    uNight: { value: new THREE.Color('#04101e') },
    uDay: { value: new THREE.Color('#0d3354') },
    uRim: { value: new THREE.Color('#1d5f8a') }
  };
  const ocean = new THREE.Mesh(
    new THREE.SphereGeometry(R, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: oceanUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uNight;
        uniform vec3 uDay;
        uniform vec3 uRim;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 n = normalize(vNormal);
          float sun = dot(n, normalize(uSunDir));
          float day = smoothstep(-0.18, 0.35, sun);
          vec3 col = mix(uNight, uDay, day);
          // dawn/dusk band
          float band = 1.0 - smoothstep(0.0, 0.16, abs(sun + 0.02));
          col += vec3(0.45, 0.22, 0.08) * band * 0.35;
          // view-dependent rim
          vec3 v = normalize(cameraPosition - vWorldPos);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 2.6);
          col += uRim * fres * 0.55;
          gl_FragColor = vec4(col, 1.0);
        }`
    })
  );
  group.add(ocean);

  // ---- Natural Earth geometry ----------------------------------------------
  const res = await fetch('./data/ne_110m_land.json');
  if (!res.ok) throw new Error(`land data HTTP ${res.status}`);
  const land = await res.json();
  const rings = collectRings(land);

  group.add(buildCoastlines(rings));
  group.add(buildLandDots(rings));
  group.add(buildGraticule());

  // ---- atmosphere ------------------------------------------------------------
  const atmoUniforms = { uSunDir: oceanUniforms.uSunDir };
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.13, 64, 48),
    new THREE.ShaderMaterial({
      uniforms: atmoUniforms,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 v = normalize(cameraPosition - vWorldPos);
          float rim = pow(1.0 - abs(dot(normalize(vNormal), v)), 3.0);
          float sunSide = 0.55 + 0.45 * max(dot(normalize(-vNormal), normalize(uSunDir)), 0.0);
          vec3 col = vec3(0.16, 0.5, 0.78) * rim * sunSide;
          gl_FragColor = vec4(col, rim * 0.9);
        }`
    })
  );
  group.add(atmo);

  // ---- sun glow sprite --------------------------------------------------------
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('#fff7e0', '#ffb454'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }));
  sun.scale.setScalar(10);
  scene.add(sun);

  scene.add(buildStars());

  // ---- per-frame update: real solar geometry at displayed time ----------------
  function update(displayMs) {
    const sp = subsolarPoint(displayMs);
    const dir = new THREE.Vector3(...latLonToVec3(sp.lat, sp.lon, 1));
    oceanUniforms.uSunDir.value.copy(dir);
    sun.position.copy(dir).multiplyScalar(60);
  }

  return { group, update };
}

function collectRings(geojson) {
  const rings = [];
  for (const f of geojson.features) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      for (const ring of poly) {
        if (ring.length < 4) continue;
        let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
        for (const [lo, la] of ring) {
          if (lo < minLon) minLon = lo;
          if (lo > maxLon) maxLon = lo;
          if (la < minLat) minLat = la;
          if (la > maxLat) maxLat = la;
        }
        rings.push({ ring, bbox: [minLon, minLat, maxLon, maxLat], outer: true });
      }
    }
  }
  return rings;
}

function buildCoastlines(rings) {
  const verts = [];
  for (const { ring } of rings) {
    for (let i = 1; i < ring.length; i++) {
      verts.push(
        ...latLonToVec3(ring[i - 1][1], ring[i - 1][0], R * 1.0015),
        ...latLonToVec3(ring[i][1], ring[i][0], R * 1.0015)
      );
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: 0x3d88b8, transparent: true, opacity: 0.62
  }));
}

function buildLandDots(rings) {
  const pts = [];
  const latStep = 1.25;
  for (let lat = -89; lat <= 89; lat += latStep) {
    const lonStep = latStep / Math.max(Math.cos(lat * DEG), 0.08);
    const offset = (Math.round(lat / latStep) % 2) * lonStep * 0.5;
    for (let lon = -180 + offset; lon < 180; lon += lonStep) {
      for (const { ring, bbox } of rings) {
        if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
        if (pointInRing(lon, lat, ring)) {
          pts.push(...latLonToVec3(lat, lon, R * 1.001));
          break;
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color('#3a7faf') } },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = 2.4 * (170.0 / -mv.z) / 100.0 + 1.2;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        gl_FragColor = vec4(uColor, smoothstep(0.5, 0.18, d) * 0.85);
      }`
  });
  return new THREE.Points(geo, mat);
}

function buildGraticule() {
  const verts = [];
  const seg = 4;
  for (let lat = -60; lat <= 60; lat += 30) {
    for (let lon = -180; lon < 180; lon += seg) {
      verts.push(...latLonToVec3(lat, lon, R * 1.0008), ...latLonToVec3(lat, lon + seg, R * 1.0008));
    }
  }
  for (let lon = -180; lon < 180; lon += 30) {
    for (let lat = -88; lat < 88; lat += seg) {
      verts.push(...latLonToVec3(lat, lon, R * 1.0008), ...latLonToVec3(lat + seg, lon, R * 1.0008));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: 0x16384f, transparent: true, opacity: 0.5
  }));
}

function buildStars() {
  const N = 2200;
  const pos = new Float32Array(N * 3);
  const size = new Float32Array(N);
  const shade = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(90 + Math.random() * 80);
    pos.set([v.x, v.y, v.z], i * 3);
    size[i] = 0.6 + Math.random() * 1.8;
    shade[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aShade;
      varying float vShade;
      void main() {
        vShade = aShade;
        gl_PointSize = aSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vShade;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        if (length(c) > 0.5) discard;
        vec3 warm = vec3(1.0, 0.92, 0.78);
        vec3 cool = vec3(0.75, 0.86, 1.0);
        gl_FragColor = vec4(mix(cool, warm, vShade), 0.5 + 0.5 * vShade);
      }`
  });
  return new THREE.Points(geo, mat);
}

export function makeGlowTexture(inner = '#ffffff', outer = '#41d8f0') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, outer + 'cc');
  g.addColorStop(0.6, outer + '33');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
