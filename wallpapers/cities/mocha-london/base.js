// base.js: what every part of Mocha Big Ben shares: renderer, time-of-day palette, live weather, the real sky
// (sun, moon, stars from astro.js), lights, environment map, rain and snow, post-processing.
// Taken from Mocha Stonehenge and kept in step with it by hand.
import * as THREE from 'three';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import { EffectComposer } from './lib/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from './lib/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/postprocessing/OutputPass.js';
import { ShaderPass } from './lib/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from './lib/postprocessing/Pass.js';
import * as A from './astro.js';
export { THREE, mergeGeometries, A };

export const Q = new URLSearchParams(location.search);
export const num = (k, d) => (Q.has(k) ? parseFloat(Q.get(k)) : d);
const SPEED = num('speed', 1), TEST = Q.has('t') || SPEED !== 1;
const T0 = Q.has('t') ? Date.parse(Q.get('t')) : Date.now(), R0 = performance.now();
export const now = () => (TEST ? T0 + (performance.now() - R0) * SPEED : Date.now());
const FX = num('fx', 1) > 0, HD = num('hd', 0) > 0;
export const rad = Math.PI / 180;
const C = (h) => new THREE.Color(h);
export const P = {
  crust: C(0x11111b), mantle: C(0x181825), base: C(0x1e1e2e), s0: C(0x313244), s1: C(0x45475a), s2: C(0x585b70),
  o0: C(0x6c7086), o1: C(0x7f849c), o2: C(0x9399b2), sub0: C(0xa6adc8), text: C(0xcdd6f4), lav: C(0xb4befe), blue: C(0x89b4fa),
  sapph: C(0x74c7ec), sky: C(0x89dceb), teal: C(0x94e2d5), green: C(0xa6e3a1), yellow: C(0xf9e2af), peach: C(0xfab387),
  maroon: C(0xeba0ac), red: C(0xf38ba8), mauve: C(0xcba6f7), pink: C(0xf5c2e7), flam: C(0xf2cdcd), rose: C(0xf5e0dc),
};
export const mix = (a, b, t) => a.clone().lerp(b, t);
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const azDir = (az, out = new THREE.Vector3()) => out.set(Math.sin(az * rad), 0, -Math.cos(az * rad));

// ---------------------------------------------------------------------------------------------- noise
export function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), u), l(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), u), v),
    l(l(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), u), l(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), u), v), w) * 2 - 1;
}
export const fbm3 = (x, y, z, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; };
export const noise2 = (x, z) => vnoise(x, 0.5, z);
export const fbm2 = (x, z, o = 4) => fbm3(x, 0.37, z, o);
export function makeRng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// GLSL value noise for the materials (object space, so a stone keeps its pattern while it moves)
export const GLSL_NOISE = `
  float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fb(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// ---------------------------------------------------------------------------------------------- renderer
export const renderer = new THREE.WebGLRenderer({ antialias: !FX, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('grab') });
renderer.setPixelRatio(HD ? devicePixelRatio : Math.min(devicePixelRatio, 1));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block';
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 2, 20000);

// ---------------------------------------------------------------------------------------------- time of day
// keyframes by sun elevation (sine of its altitude): Mocha at night, Latte-bright by day
export const KEYS = [
  { e: -1.0, top: mix(P.crust, P.base, 0.5), mid: mix(P.base, P.s0, 0.45), hor: mix(P.s0, P.s1, 0.3), glow: P.s1, disc: P.lav,
    light: P.lav, lightI: 0, hemi: mix(P.lav, P.blue, 0.3), hemiI: 0.42, cloud: mix(P.s0, P.s1, 0.5), fogD: 0.00042, stars: 1, holo: 1 },
  { e: -0.22, top: mix(P.crust, P.base, 0.6), mid: mix(P.base, P.s0, 0.5), hor: mix(P.s0, P.s1, 0.4), glow: P.s1, disc: P.lav,
    light: P.lav, lightI: 0, hemi: mix(P.lav, P.blue, 0.3), hemiI: 0.46, cloud: mix(P.s0, P.s1, 0.6), fogD: 0.00042, stars: 1, holo: 1 },
  { e: -0.08, top: mix(P.base, P.s1, 0.5), mid: mix(P.s1, P.mauve, 0.3), hor: mix(P.mauve, P.maroon, 0.35).lerp(P.s1, 0.45),
    glow: mix(P.maroon, P.peach, 0.4), disc: P.peach, light: P.maroon, lightI: 0, hemi: mix(P.lav, P.mauve, 0.4), hemiI: 0.7,
    cloud: mix(P.mauve, P.s2, 0.45), fogD: 0.0005, stars: 0.5, holo: 0.9 },
  { e: 0.04, top: mix(P.s1, P.o0, 0.4), mid: mix(P.pink, P.mauve, 0.35).lerp(P.o1, 0.2), hor: mix(P.peach, P.pink, 0.35).lerp(P.o2, 0.15),
    glow: mix(P.peach, P.rose, 0.3), disc: mix(P.peach, P.yellow, 0.4), light: mix(P.peach, P.rose, 0.25), lightI: 2.4, hemi: mix(P.lav, P.pink, 0.4), hemiI: 1.25,
    cloud: mix(P.rose, P.peach, 0.35), fogD: 0.00055, stars: 0.06, holo: 0.75 },
  { e: 0.25, top: mix(P.blue, P.lav, 0.5).lerp(P.o1, 0.35), mid: mix(P.lav, P.pink, 0.25).lerp(P.text, 0.25), hor: mix(P.rose, P.text, 0.5).lerp(P.lav, 0.15),
    glow: mix(P.rose, P.text, 0.5), disc: P.yellow, light: mix(P.rose, P.text, 0.45), lightI: 3.0, hemi: mix(P.lav, P.text, 0.4), hemiI: 1.55,
    cloud: P.text, fogD: 0.00045, stars: 0, holo: 0.6 },
  { e: 1.0, top: mix(P.blue, P.sapph, 0.25).lerp(P.lav, 0.25).lerp(P.o1, 0.15), mid: mix(P.lav, P.blue, 0.35).lerp(P.text, 0.35), hor: mix(P.text, P.lav, 0.35),
    glow: P.text, disc: P.yellow, light: mix(P.text, P.rose, 0.3), lightI: 3.2, hemi: mix(P.lav, P.text, 0.5), hemiI: 1.65,
    cloud: P.text, fogD: 0.0004, stars: 0, holo: 0.55 },
];
export const cur = {}; for (const k in KEYS[0]) cur[k] = KEYS[0][k].isColor ? KEYS[0][k].clone() : KEYS[0][k];
function sampleKeys(e) {
  let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
  const a = KEYS[i], b = KEYS[i + 1]; let t = Math.min(1, Math.max(0, (e - a.e) / (b.e - a.e))); t = t * t * (3 - 2 * t);
  for (const k in a) { if (k === 'e') continue; if (a[k].isColor) cur[k].copy(a[k]).lerp(b[k], t); else cur[k] = a[k] + (b[k] - a[k]) * t; }
}

// ---------------------------------------------------------------------------------------------- weather
// The real weather at Stonehenge (wttr.in, Open-Meteo when it fails), every 15 minutes. It sets the cloud cover of the
// sky, dims the sun, thickens the fog, and lets rain or snow fall.
export const WX = { data: null, busy: false, tried: 0 };
const WWO_SNOW = [179, 227, 230, 323, 326, 329, 332, 335, 338, 368, 371], WWO_SLEET = [182, 185, 281, 284, 311, 314, 317, 320, 350, 362, 365, 374, 377];
const wwoKind = (c) => c === 113 ? 'clear' : c === 116 ? 'partly' : (c === 119 || c === 122) ? 'cloud' : [143, 248, 260].includes(c) ? 'fog'
  : [200, 386, 389, 392, 395].includes(c) ? 'thunder' : WWO_SNOW.includes(c) ? 'snow' : WWO_SLEET.includes(c) ? 'sleet' : 'rain';
const WMO = { 0: ['clear', 'Klar'], 1: ['partly', 'Überwiegend klar'], 2: ['partly', 'Teils bewölkt'], 3: ['cloud', 'Bedeckt'], 45: ['fog', 'Nebel'], 48: ['fog', 'Raureifnebel'],
  51: ['rain', 'Leichter Niesel'], 53: ['rain', 'Nieselregen'], 55: ['rain', 'Starker Niesel'], 56: ['sleet', 'Gefrierender Niesel'], 57: ['sleet', 'Gefrierender Niesel'],
  61: ['rain', 'Leichter Regen'], 63: ['rain', 'Regen'], 65: ['rain', 'Starker Regen'], 66: ['sleet', 'Gefrierender Regen'], 67: ['sleet', 'Gefrierender Regen'],
  71: ['snow', 'Leichter Schneefall'], 73: ['snow', 'Schneefall'], 75: ['snow', 'Starker Schneefall'], 77: ['snow', 'Schneegriesel'], 80: ['rain', 'Regenschauer'],
  81: ['rain', 'Regenschauer'], 82: ['rain', 'Heftige Schauer'], 85: ['snow', 'Schneeschauer'], 86: ['snow', 'Schneeschauer'], 95: ['thunder', 'Gewitter'],
  96: ['thunder', 'Gewitter, Hagel'], 99: ['thunder', 'Gewitter, Hagel'] };
const getJSON = (url) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
async function wttr() {
  const c = (await getJSON(`https://wttr.in/${A.LAT},${A.LON}?format=j1&lang=de`)).current_condition[0];
  return { temp: +c.temp_C, feels: +c.FeelsLikeC, kind: wwoKind(+c.weatherCode), hum: +c.humidity, wind: +c.windspeedKmph, dir: +c.winddirDegree,
    cloud: +c.cloudcover, vis: +c.visibility, desc: (c.lang_de && c.lang_de[0] && c.lang_de[0].value) || c.weatherDesc[0].value, src: 'wttr.in' };
}
async function meteo() {
  const c = (await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${A.LAT}&longitude=${A.LON}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,cloud_cover,visibility&timezone=Europe%2FLondon`)).current;
  const [kind, desc] = WMO[c.weather_code] || ['cloud', '–'];
  return { temp: c.temperature_2m, feels: c.apparent_temperature, kind, desc, hum: c.relative_humidity_2m, wind: c.wind_speed_10m, dir: c.wind_direction_10m,
    cloud: c.cloud_cover, vis: (c.visibility ?? 10000) / 1000, src: 'open-meteo' };
}
async function loadWeather() {
  if (WX.busy) return; WX.busy = true;
  for (const f of [wttr, meteo]) { try { const w = await f(); if (isFinite(w.temp)) { w.at = Date.now(); WX.data = w; break; } } catch (e) { /* next source */ } }
  WX.busy = false; WX.tried = Date.now();
}
setInterval(() => { const age = Date.now() - (WX.data ? WX.data.at : 0); if (age > 15 * 6e4 && Date.now() - WX.tried > 3 * 6e4) loadWeather(); }, 6e4);
loadWeather();
export const WX_TEST = Q.get('wx');
export function weatherNow() {   // what the scene shows: kind, cloud cover 0..1, strength
  if (WX_TEST) return { kind: WX_TEST, cover: { clear: 0.05, partly: 0.4, cloud: 0.95, rain: 0.9, snow: 0.9, sleet: 0.9, fog: 0.7, thunder: 1 }[WX_TEST] ?? 0.3, k: 1, wind: 15, dir: 240, vis: WX_TEST === 'fog' ? 0.3 : 10 };
  const w = WX.data; if (!w || Date.now() - w.at > 3 * 36e5) return { kind: 'clear', cover: 0.25, k: 0, wind: 8, dir: 240, vis: 10 };
  const d = (w.desc || '').toLowerCase(), k = /stark|heftig|schwer|heavy/.test(d) ? 1.6 : /leicht|niesel|light|patchy|vereinzelt/.test(d) ? 0.55 : 1;
  return { kind: w.kind, cover: Math.min(1, Math.max(0, (w.cloud ?? 30) / 100)), k, wind: w.wind, dir: w.dir, vis: w.vis ?? 10 };
}

// ---------------------------------------------------------------------------------------------- sky, clouds, sun disc
export const sunDir = new THREE.Vector3(0, 1, 0), moonDir = new THREE.Vector3(0, 1, 0);
const skyU = { sunDir: { value: sunDir }, moonDir: { value: moonDir }, cTop: { value: cur.top }, cMid: { value: cur.mid }, cHor: { value: cur.hor },
  cGlow: { value: cur.glow }, cDisc: { value: cur.disc }, cCloud: { value: cur.cloud }, cover: { value: 0.3 }, time: { value: 0 }, wind: { value: new THREE.Vector2(1, 0) },
  night: { value: 1 }, moonLit: { value: 0.5 } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 64, 32), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
  fragmentShader: `uniform vec3 sunDir, moonDir, cTop, cMid, cHor, cGlow, cDisc, cCloud; uniform float cover, time, night, moonLit; uniform vec2 wind; varying vec3 vDir;
    ${GLSL_NOISE}
    void main(){
      vec3 d = normalize(vDir); float y = d.y;
      vec3 col = mix(cHor, cMid, smoothstep(0.0, 0.28, y));
      col = mix(col, cTop, smoothstep(0.22, 0.95, y));
      col = mix(col, cHor * 0.8, smoothstep(0.0, -0.08, y));
      float s = max(dot(d, sunDir), 0.0), up = smoothstep(-0.2, 0.06, sunDir.y);
      col = mix(col, cGlow, pow(s, 6.0) * 0.65 * up * (1.0 - smoothstep(0.05, 0.6, y)));
      col = mix(col, cDisc, pow(s, 80.0) * 0.7 * up);
      float disc = smoothstep(0.99985, 0.99992, s) * smoothstep(-0.03, 0.0, sunDir.y);
      // clouds: a layer at a fixed height, drifting with the wind
      float cloudA = 0.0;
      if (y > 0.0) {
        vec2 uv = d.xz / (y + 0.06) * 0.9 + wind * time * 0.004;
        float n = fb(vec3(uv * 0.55, time * 0.003)) * 0.7 + fb(vec3(uv * 1.8, 3.0)) * 0.3;
        cloudA = smoothstep(1.0 - cover * 0.95 - 0.12, 1.0 - cover * 0.95 + 0.22, n) * smoothstep(0.0, 0.12, y) * 0.92;
        float m = max(dot(d, moonDir), 0.0);
        vec3 cc = cCloud * (0.75 + 0.35 * n) + cGlow * pow(s, 4.0) * 0.6 * up + vec3(0.6, 0.62, 0.75) * pow(m, 20.0) * moonLit * 0.25 * night;
        col = mix(col, cc, cloudA);
      }
      col += cDisc * disc * 3.0 * (1.0 - cloudA * 0.9);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
}));
sky.renderOrder = -3; scene.add(sky);

// stars: the bright ones where they really are (rotating with the sidereal time), a faint field, the Milky Way,
// and the lines of a few constellations drawn like a star chart
const starGroup = new THREE.Group(); starGroup.matrixAutoUpdate = false; scene.add(starGroup);
const starU = { amt: { value: 1 }, px: { value: 1 } };
{
  const pos = [], col = [], size = [], rng = makeRng(5), tints = [P.text, P.lav, P.rose, P.blue, P.yellow];
  const add = (ra, dec, s, c) => { pos.push(Math.cos(dec) * Math.cos(ra) * 8000, Math.cos(dec) * Math.sin(ra) * 8000, Math.sin(dec) * 8000); size.push(s); col.push(c.r, c.g, c.b); };
  for (const k in A.STARS) { const [ra, dec, m] = A.STARS[k]; add(ra * 15 * rad, dec * rad, Math.max(2.6, 6.5 - m * 1.3), mix(P.text, k === 'betelgeuse' || k === 'antares' || k === 'aldebaran' ? P.peach : k === 'rigel' || k === 'sirius' || k === 'vega' ? P.blue : P.text, 0.4)); }
  for (let i = 0; i < 4500; i++) { const ra = rng() * 6.283, dec = Math.asin(rng() * 2 - 1), b = rng(); add(ra, dec, 1.3 + b * b * 2.2, tints[(rng() * 5) | 0].clone().multiplyScalar(0.45 + b * 0.6)); }
  // Milky Way: stars crowded towards the galactic plane (galactic north pole at RA 12h51m, Dec +27.1°)
  const gp = new THREE.Vector3(Math.cos(27.13 * rad) * Math.cos(192.86 * rad), Math.cos(27.13 * rad) * Math.sin(192.86 * rad), Math.sin(27.13 * rad));
  const ga = new THREE.Vector3(0, 0, 1).cross(gp).normalize(), gb = gp.clone().cross(ga);
  for (let i = 0; i < 12000; i++) {
    const l = rng() * 6.283, b = (rng() + rng() + rng() - 1.5) * 0.16, v = ga.clone().multiplyScalar(Math.cos(l) * Math.cos(b)).addScaledVector(gb, Math.sin(l) * Math.cos(b)).addScaledVector(gp, Math.sin(b));
    const c = mix(P.lav, P.text, rng()).multiplyScalar(0.22 + 0.32 * rng() * Math.max(0, 1 - Math.abs(b) * 4));
    pos.push(v.x * 8000, v.y * 8000, v.z * 8000); size.push(1.2 + rng() * 1.3); col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `attribute float size; attribute vec3 color; varying vec3 vC; varying float vTw; uniform float px;
      void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w * 0.99999;
        vTw = fract(sin(dot(position.xy, vec2(12.9898, 78.233))) * 43758.5453); gl_PointSize = size * px * 2.2; }`,
    fragmentShader: `uniform float amt; varying vec3 vC; varying float vTw;
      void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q); float a = smoothstep(0.5, 0.0, d); a = a * a * 0.7 + smoothstep(0.2, 0.05, d) * 0.9; gl_FragColor = vec4(vC * a * amt * 1.6, 1.0); }`,
  }));
  pts.frustumCulled = false; pts.renderOrder = -2; starGroup.add(pts);
  const lp = [];
  for (const [a, b] of A.LINES) for (const k of [a, b]) { const [ra, dec] = A.STARS[k]; lp.push(Math.cos(dec * rad) * Math.cos(ra * 15 * rad) * 7990, Math.cos(dec * rad) * Math.sin(ra * 15 * rad) * 7990, Math.sin(dec * rad) * 7990); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: P.lav, transparent: true, opacity: 0.12, depthWrite: false, fog: false }));
  lines.frustumCulled = false; lines.renderOrder = -2; starGroup.add(lines); starGroup.userData.lines = lines;
}
const eqBasis = [[], [], []];
function updateStars(ms) {   // the equatorial frame -> the scene, for the sidereal time now
  const th = A.lst(ms);
  A.horiz(0, 0, th, eqBasis[0]); A.horiz(Math.PI / 2, 0, th, eqBasis[1]); A.horiz(0, Math.PI / 2, th, eqBasis[2]);
  const [a, b, c] = eqBasis;
  starGroup.matrix.set(a[0], b[0], c[0], 0, a[1], b[1], c[1], 0, a[2], b[2], c[2], 0, 0, 0, 0, 1);
  starGroup.matrixWorldNeedsUpdate = true;
}

// the moon: a sphere lit by the real sun, so its phase and the tilt of its terminator are right
const moonU = { sunDir: { value: sunDir }, glow: { value: 1 } };
const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(70, 48, 24), new THREE.ShaderMaterial({
  uniforms: moonU, fog: false, depthWrite: false, transparent: true,
  vertexShader: `varying vec3 vN, vP; void main(){ vN = normalize(mat3(modelMatrix) * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99998; }`,
  fragmentShader: `uniform vec3 sunDir; uniform float glow; varying vec3 vN, vP; ${GLSL_NOISE}
    void main(){ float l = smoothstep(-0.05, 0.15, dot(normalize(vN), normalize(sunDir)));
      float mar = smoothstep(0.45, 0.65, fb(vP * 0.025 + 4.0));
      vec3 c = mix(vec3(0.96, 0.9, 0.88), vec3(0.62, 0.62, 0.72), mar * 0.8) * (0.9 + 0.2 * vn(vP * 0.3));
      gl_FragColor = vec4(c * (l * 1.5 + 0.035) * glow, glow); }`,
}));
moonMesh.renderOrder = -1; scene.add(moonMesh);
const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,.5)'); gr.addColorStop(0.3, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })(),
  color: P.lav.clone(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
moonHalo.scale.set(900, 900, 1); moonHalo.renderOrder = -1; scene.add(moonHalo);

// ---------------------------------------------------------------------------------------------- lights
export const hemi = new THREE.HemisphereLight(cur.hemi.clone(), P.mantle.clone(), 1);
export const sunL = new THREE.DirectionalLight(cur.light.clone(), 3);
export const moonL = new THREE.DirectionalLight(mix(P.lav, P.blue, 0.4), 0);
scene.add(hemi, sunL, moonL, sunL.target, moonL.target);
for (const Lt of [sunL, moonL]) {
  Lt.castShadow = true; const s = Lt.shadow; s.mapSize.set(4096, 4096); s.radius = 2.5; s.bias = -0.0003; s.normalBias = 0.04;
  Object.assign(s.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 10, far: 1400 }); s.camera.updateProjectionMatrix();
}
scene.fog = new THREE.FogExp2(cur.hor.clone(), cur.fogD);

// sky environment map for the PBR materials, re-baked every 2 s
const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
const envU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, ground: { value: P.mantle.clone() }, sunDir: { value: sunDir }, sunCol: { value: new THREE.Color() } };
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: envU,
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 top, hor, ground, sunDir, sunCol; varying vec3 vDir; void main(){ vec3 d = normalize(vDir);
    vec3 c = d.y > 0.0 ? mix(hor, top, smoothstep(0.0, 0.6, d.y)) : mix(hor, ground, smoothstep(0.0, -0.25, d.y));
    c += sunCol * pow(max(dot(d, normalize(sunDir)), 0.0), 8.0); gl_FragColor = vec4(c, 1.0); }` })));
let envRT = null, envT = -1e9;
function envUpdate(t) {
  if (t - envT < 2) return; envT = t;
  envU.top.value.copy(cur.hemi); envU.hor.value.copy(cur.hemi).lerp(cur.hor, 0.5);
  envU.sunCol.value.copy(cur.light).multiplyScalar(0.5 * smooth(-0.02, 0.08, sunDir.y));
  const rt = pmrem.fromScene(envScene, 0, 0.1, 100); scene.environment = rt.texture; if (envRT) envRT.dispose(); envRT = rt;
}

// ---------------------------------------------------------------------------------------------- weather particles
export const precipU = { cam: { value: new THREE.Vector3() }, time: { value: 0 }, amt: { value: 0 }, snow: { value: 0 }, wind: { value: new THREE.Vector2() }, col: { value: P.text.clone() }, px: { value: 1 } };
{
  const N = 14000, pos = new Float32Array(N * 3), seed = new Float32Array(N), rng = makeRng(3);
  for (let i = 0; i < N; i++) { pos.set([(rng() - 0.5) * 160, rng() * 60, (rng() - 0.5) * 160], i * 3); seed[i] = rng(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), transparent: true, depthWrite: false, fog: true,
    vertexShader: `uniform float time, amt, snow, px; uniform vec2 wind; uniform vec3 cam; attribute float seed; varying float vA; varying float vS;
      #include <fog_pars_vertex>
      void main(){
        float fall = mix(14.0, 1.3, snow) * (0.7 + 0.6 * seed);
        vec3 p = position;
        p.y = mod(p.y - time * fall, 60.0);
        p.xz += wind * (60.0 - p.y) * mix(0.03, 0.12, snow) + vec2(sin(time * 0.7 + seed * 30.0), cos(time * 0.6 + seed * 20.0)) * snow * 0.6;
        p.xz = mod(p.xz - cam.xz + 80.0, 160.0) - 80.0 + cam.xz; p.y += max(cam.y - 30.0, 0.0);
        vA = step(seed, amt); vS = snow;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = mix(11.0, 4.5, snow) * px * clamp(40.0 / -mvPosition.z, 0.4, 3.0);
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform vec3 col; varying float vA; varying float vS;
      #include <fog_pars_fragment>
      void main(){ if (vA < 0.5) discard; vec2 q = gl_PointCoord - 0.5;
        float a = vS > 0.5 ? smoothstep(0.5, 0.1, length(q)) : smoothstep(0.12, 0.0, abs(q.x)) * smoothstep(0.5, 0.2, abs(q.y));
        gl_FragColor = vec4(col, a * mix(0.6, 0.9, vS));
        #include <fog_fragment>
      }`,
  }));
  Object.assign(pts.material.uniforms, precipU);
  pts.frustumCulled = false; pts.renderOrder = 4; scene.add(pts);
}

// ---------------------------------------------------------------------------------------------- post-processing
class SceneAOPass extends Pass {   // screen-space AO for the opaque things, before the transparent ones (as in kit3d.js)
  constructor(scene, camera, { radius = 0.8, intensity = 1.3 } = {}) {
    super(); this.scene = scene; this.camera = camera; this.needsSwap = false; this.hidden = [];
    this.aoRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const vs = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, proj: { value: new THREE.Matrix4() }, invProj: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2() }, radius: { value: radius }, intensity: { value: intensity }, fogD: { value: 0 } },
      vertexShader: vs,
      fragmentShader: `uniform sampler2D tDepth; uniform mat4 proj, invProj; uniform vec2 res; uniform float radius, intensity, fogD; varying vec2 vUv;
        vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 c = invProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return c.xyz / c.w; }
        void main(){
          if (texture2D(tDepth, vUv).x >= 1.0) { gl_FragColor = vec4(1.0, -1e6, 0.0, 1.0); return; }
          vec3 p = viewPos(vUv); vec2 px = 1.0 / res;
          vec3 r = viewPos(vUv + vec2(px.x, 0.0)), l = viewPos(vUv - vec2(px.x, 0.0)), u = viewPos(vUv + vec2(0.0, px.y)), d = viewPos(vUv - vec2(0.0, px.y));
          vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l, dy = abs(u.z - p.z) < abs(p.z - d.z) ? u - p : p - d;
          vec3 cr = cross(dx, dy); if (dot(cr, cr) < 1e-24) { gl_FragColor = vec4(1.0, p.z, 0.0, 1.0); return; }   // degenerate: no NaN
          vec3 n = normalize(cr);
          vec2 ip = mod(floor(gl_FragCoord.xy), 4.0);
          float a0 = mod(ip.x * 4.0 + ip.y * 11.0 + ip.x * ip.y * 2.0, 16.0) / 16.0 * 6.2832;
          vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))), b = cross(n, t);
          float occ = 0.0, rad = radius * clamp(-p.z / 40.0, 0.6, 3.0);
          for (int i = 0; i < 16; i++) {
            float fi = float(i), k = (fi + 0.5) / 16.0, a = a0 + fi * 2.39996;
            float z = sqrt(1.0 - k), rr = sqrt(k), s = mix(0.1, 1.0, k * k);
            vec3 sp = p + (t * cos(a) * rr + b * sin(a) * rr + n * z) * rad * s;
            vec4 c = proj * vec4(sp, 1.0); vec2 suv = c.xy / c.w * 0.5 + 0.5;
            if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
            float sz = viewPos(suv).z;
            occ += step(sp.z + 0.02 * rad, sz) * smoothstep(0.0, 1.0, rad / abs(p.z - sz));
          }
          float dist = length(p), fog = exp(-fogD * fogD * dist * dist);
          gl_FragColor = vec4(1.0 - clamp(occ / 16.0 * intensity * fog, 0.0, 1.0), p.z, 0.0, 1.0);
        }`,
    });
    this.mulMat = new THREE.ShaderMaterial({
      uniforms: { tAO: { value: null }, res: { value: new THREE.Vector2() } },
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, depthTest: false, depthWrite: false, vertexShader: vs,
      fragmentShader: `uniform sampler2D tAO; uniform vec2 res; varying vec2 vUv;
        void main(){ vec2 px = 1.0 / res; float z0 = texture2D(tAO, vUv).y, sum = 0.0, w = 0.0;
          for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) { vec2 s = texture2D(tAO, vUv + (vec2(float(x), float(y)) + 0.5) * px).xy;
            float ww = 1.0 / (1.0 + abs(s.y - z0) * 4.0 / max(abs(z0) * 0.02, 0.05)); sum += s.x * ww; w += ww; }
          gl_FragColor = vec4(vec3(sum / w), 1.0); }`,
    });
    this.quad = new FullScreenQuad(null);
  }
  setSize(w, h) { this.aoRT.setSize(w, h); this.aoMat.uniforms.res.value.set(w, h); this.mulMat.uniforms.res.value.set(w, h); }
  split(transparent) { const H = this.hidden; this.scene.traverse((o) => { const m = o.material; if (!m || !o.visible) return; const tr = Array.isArray(m) ? m.some((x) => x.transparent) : m.transparent; if (tr === transparent) { o.visible = false; H.push(o); } }); }
  restore() { for (const o of this.hidden) o.visible = true; this.hidden.length = 0; }
  render(renderer, writeBuffer, readBuffer) {
    const { scene, camera } = this, auto = renderer.autoClear, sm = renderer.shadowMap.autoUpdate;
    renderer.setRenderTarget(readBuffer);
    this.split(true); renderer.autoClear = false; renderer.clear(); renderer.render(scene, camera); this.restore();
    const u = this.aoMat.uniforms; u.tDepth.value = readBuffer.depthTexture; u.proj.value.copy(camera.projectionMatrix); u.invProj.value.copy(camera.projectionMatrixInverse);
    u.fogD.value = scene.fog ? scene.fog.density : 0;
    this.quad.material = this.aoMat; renderer.setRenderTarget(this.aoRT); renderer.clear(); this.quad.render(renderer);
    this.mulMat.uniforms.tAO.value = this.aoRT.texture; this.quad.material = this.mulMat; renderer.setRenderTarget(readBuffer); this.quad.render(renderer);
    this.split(false); renderer.shadowMap.autoUpdate = false; renderer.render(scene, camera); this.restore();
    renderer.shadowMap.autoUpdate = sm; renderer.autoClear = auto;
  }
}
const pr = renderer.getPixelRatio();
const rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { type: THREE.HalfFloatType, samples: FX ? 4 : 0 });
rt.depthTexture = new THREE.DepthTexture(innerWidth * pr, innerHeight * pr);
export const composer = new EffectComposer(renderer, rt); composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
const aoPass = new SceneAOPass(scene, camera); composer.addPass(aoPass);
// one NaN pixel (a degenerate normal somewhere) is enough for the bloom's blur chain to spread it over the whole
// screen, and the frame comes out black: a flash. Clean the scene image before anything blurs it.
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(min(c.rgb, vec3(60.0)), c.a); }`,
}));
export const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.6, 0.9); if (FX) composer.addPass(bloom);
composer.addPass(new OutputPass());
export const finalPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, flash: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, flash; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; d.x *= 1.3;
      c.rgb *= mix(0.78, 1.0, smoothstep(0.78, 0.22, length(d)));
      c.rgb += vec3(0.55, 0.58, 0.75) * flash;
      c.rgb += (fract(sin(dot(vUv * 1000.0 + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      gl_FragColor = c; }`,
});
composer.addPass(finalPass);

// ---------------------------------------------------------------------------------------------- the sky, every frame
let flash = 0, nextFlash = 0;
export const shadowAt = new THREE.Vector3();   // where the shadows are drawn (300 m round it): the tower, or a sight that asks for them
export function updateSky(t, dt, ms, state) {
  const S = A.sun(ms), M = A.moon(ms);
  sunDir.set(...S.dir).normalize(); moonDir.set(...M.dir).normalize();
  const e = sunDir.y; sampleKeys(e);
  const W = weatherNow(); state.weather = W;
  const overcast = W.cover;
  // clouds dull the light: less direct sun, a greyer sky, a softer world
  const dim = 1 - 0.75 * Math.pow(overcast, 1.5);
  const grey = mix(P.o1, P.s1, smooth(0.1, -0.15, e)), skyGrey = 0.55 * Math.pow(overcast, 1.3);
  cur.top.lerp(grey, skyGrey); cur.mid.lerp(grey, skyGrey); cur.hor.lerp(mix(grey, P.text, 0.15 * smooth(0, 0.3, e)), skyGrey * 0.8);
  skyU.cover.value = overcast; skyU.time.value = t; skyU.night.value = smooth(0.05, -0.15, e); skyU.moonLit.value = M.lit;
  const wd = (W.dir + 180) * rad; skyU.wind.value.set(Math.sin(wd), -Math.cos(wd)).multiplyScalar(0.5 + W.wind / 20);
  scene.fog.color.copy(cur.hor);
  scene.fog.density = cur.fogD * (W.kind === 'fog' ? 9 : 1) * (1 + 2 * Math.max(0, 1 - W.vis / 10)) * (W.kind === 'rain' || W.kind === 'snow' ? 1.8 : 1);
  scene.fog.density *= 1 - 0.85 * Math.min(1, Math.max(0, (camera.position.y - 250) / 750));   // high above the city (the river's plan view) the haze thins
  for (const Lt of [sunL, moonL]) Lt.target.position.copy(shadowAt);
  sunL.position.copy(sunDir).multiplyScalar(400).add(shadowAt); sunL.color.copy(cur.light); sunL.intensity = cur.lightI * smooth(-0.01, 0.06, e) * dim;
  sunL.shadow.radius = 2 + 10 * overcast;
  const moonUp = smooth(-0.02, 0.1, moonDir.y), night = smooth(0.02, -0.15, e);
  moonL.position.copy(moonDir).multiplyScalar(400).add(shadowAt); moonL.intensity = 0.55 * M.lit * moonUp * night * (1 - 0.8 * overcast);
  sunL.castShadow = sunL.intensity > 0.02; moonL.castShadow = !sunL.castShadow && moonL.intensity > 0.02;
  hemi.color.copy(cur.hemi); hemi.intensity = cur.hemiI * 0.6 * (0.8 + 0.25 * overcast * smooth(0, 0.3, e)) + 0.12 * M.lit * moonUp * night;
  envUpdate(t); scene.environmentIntensity = cur.hemiI * 0.25;
  starU.amt.value = 0.5 * cur.stars * (1 - 0.92 * overcast);   // London: city light washes out the faint stars starU.px.value = renderer.getPixelRatio() * innerHeight / 1080;
  starGroup.userData.lines.material.opacity = 0.1 * cur.stars * (1 - overcast);
  updateStars(ms);
  moonMesh.position.copy(moonDir).multiplyScalar(6000); moonHalo.position.copy(moonDir).multiplyScalar(5990);
  moonU.glow.value = smooth(-0.04, 0.02, moonDir.y) * (1 - 0.85 * overcast);
  moonHalo.material.opacity = (0.15 + 0.6 * night) * M.lit * moonU.glow.value;
  bloom.strength = 0.25 + 0.35 * night;

  // weather on the ground
  const rain = W.kind === 'rain' || W.kind === 'sleet' || W.kind === 'thunder', snow = W.kind === 'snow' || W.kind === 'sleet';
  precipU.amt.value = (rain || snow ? Math.min(1, 0.7 * (W.k || 1)) : 0); precipU.snow.value = snow && !rain ? 1 : W.kind === 'sleet' ? 0.5 : 0;
  precipU.cam.value.copy(camera.position); precipU.time.value = t; precipU.px.value = renderer.getPixelRatio() * innerHeight / 1080;
  precipU.wind.value.set(Math.sin(wd), -Math.cos(wd)).multiplyScalar(W.wind / 10);
  precipU.col.value.copy(snow && !rain ? P.text : mix(P.sky, P.text, 0.4)).multiplyScalar(0.4 + 0.6 * smooth(-0.2, 0.2, e));
  if (W.kind === 'thunder' && t > nextFlash) { flash = 1; nextFlash = t + 8 + Math.random() * 20; if (Math.random() < 0.6) setTimeout(() => { flash = 0.8; }, 140); }
  finalPass.uniforms.flash.value = 0.18 * flash; flash *= Math.pow(0.02, dt);
  return { S, M, W, e, night, rain, snow, wd };
}
