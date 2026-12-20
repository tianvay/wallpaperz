// Mocha Stonehenge: the monument as a live, exploded 3D model under the real sky.
// Scale: 1 unit = 1 m. Frame: x = east, y = up, z = south (north is -z); the stone circle's centre is the origin.
// The sun, the moon and the stars stand where they really stand over Stonehenge right now (astro.js, from the system
// clock), so the sun's shadows fall through the trilithons as they do there today. Every couple of minutes the
// monument comes apart layer by layer like an engineering drawing: the HUD (hud.js) names and explains each part.
// URL options: ?t=ISO (test clock start) ?speed=n  ?focus=n (start with that section)  ?wx=clear|cloud|rain|snow|fog|thunder
//   ?cam=x,y,z,lx,ly,lz (fixed camera)  ?fx=0 (no AO/bloom)  ?hd=1 (device pixel ratio)  ?grab (keep the canvas readable)
import * as THREE from 'three';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import { EffectComposer } from './lib/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from './lib/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/postprocessing/OutputPass.js';
import { ShaderPass } from './lib/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from './lib/postprocessing/Pass.js';
import * as A from './astro.js';
import { STONES, LAYERS, AXIS_AZ, R } from './stones.js';
import { SECTIONS } from './sections.js';
import { startHud } from './hud.js';

const Q = new URLSearchParams(location.search);
const num = (k, d) => (Q.has(k) ? parseFloat(Q.get(k)) : d);
const SPEED = num('speed', 1), TEST = Q.has('t') || SPEED !== 1;
const T0 = Q.has('t') ? Date.parse(Q.get('t')) : Date.now(), R0 = performance.now();
export const now = () => (TEST ? T0 + (performance.now() - R0) * SPEED : Date.now());
const FX = num('fx', 1) > 0, HD = num('hd', 0) > 0;
const rad = Math.PI / 180;
const C = (h) => new THREE.Color(h);
export const P = {
  crust: C(0x11111b), mantle: C(0x181825), base: C(0x1e1e2e), s0: C(0x313244), s1: C(0x45475a), s2: C(0x585b70),
  o0: C(0x6c7086), o1: C(0x7f849c), o2: C(0x9399b2), sub0: C(0xa6adc8), text: C(0xcdd6f4), lav: C(0xb4befe), blue: C(0x89b4fa),
  sapph: C(0x74c7ec), sky: C(0x89dceb), teal: C(0x94e2d5), green: C(0xa6e3a1), yellow: C(0xf9e2af), peach: C(0xfab387),
  maroon: C(0xeba0ac), red: C(0xf38ba8), mauve: C(0xcba6f7), pink: C(0xf5c2e7), flam: C(0xf2cdcd), rose: C(0xf5e0dc),
};
const mix = (a, b, t) => a.clone().lerp(b, t);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const azDir = (az, out = new THREE.Vector3()) => out.set(Math.sin(az * rad), 0, -Math.cos(az * rad));

// ---------------------------------------------------------------------------------------------- noise
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), u), l(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), u), v),
    l(l(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), u), l(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), u), v), w) * 2 - 1;
}
const fbm3 = (x, y, z, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; };
const noise2 = (x, z) => vnoise(x, 0.5, z);
const fbm2 = (x, z, o = 4) => fbm3(x, 0.37, z, o);
function makeRng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// GLSL value noise for the materials (object space, so a stone keeps its pattern while it moves)
const GLSL_NOISE = `
  float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fb(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// ---------------------------------------------------------------------------------------------- the landscape
// Salisbury Plain: open chalk downland, gently rolling. Round barrows on the ridges, the henge's ditch and bank, the
// Avenue running off to the north-east along the solstice axis.
const AX = azDir(AXIS_AZ);
const BARROWS = [];
{
  const rng = makeRng(77);
  const groups = [[-140, 900, 7], [600, -200, 6], [-700, -350, 5], [250, 950, 5], [-1200, 200, 4], [1050, 500, 4], [-300, -1100, 4]];   // Normanton Down, King Barrow Ridge, Cursus barrows...
  for (const [gx, gz, n] of groups) for (let i = 0; i < n; i++) BARROWS.push([gx + (rng() - 0.5) * 260, gz + (rng() - 0.5) * 120, 9 + rng() * 9, 1.2 + rng() * 1.6]);
}
export function height(x, z) {
  const r = Math.hypot(x, z);
  let h = 7 * fbm2(x * 0.0011 + 3.1, z * 0.0011 - 1.7, 4) + 1.2 * fbm2(x * 0.006, z * 0.006, 3) + 0.06 * fbm2(x * 0.15, z * 0.15, 2);
  h -= 7 * fbm2(3.1, -1.7, 4) + 1.2 * fbm2(0, 0, 3);                       // the circle's centre at y = 0
  h *= 0.25 + 0.75 * smooth(30, 420, r);                                  // gentler round the monument
  h += 0.0035 * (z) - 0.0018 * x;                                         // the plain falls gently to the south-east... a little
  // henge: ditch outside, bank inside, gaps at the north-east entrance and a small one to the south
  const a = Math.atan2(x, -z) / rad, dA = Math.abs(((a - AXIS_AZ + 540) % 360) - 180), dS = Math.abs(((a - 165 + 540) % 360) - 180);
  const gap = Math.min(smooth(5, 9, dA), smooth(1.5, 3, dS));
  h -= 1.0 * Math.exp(-Math.pow((r - R.ditch) / 2.6, 2)) * gap;
  h += 0.55 * Math.exp(-Math.pow((r - R.bank) / 2.8, 2)) * gap;
  h += 0.18 * Math.exp(-Math.pow((r - R.counterscarp) / 2.2, 2)) * gap;   // the low outer bank
  // the Avenue: two low banks with ditches outside, along the axis
  const along = x * AX.x + z * AX.z, side = x * AX.z - z * AX.x;
  if (along > R.ditch - 6) {
    const k = smooth(R.ditch - 6, R.ditch + 4, along) * (1 - smooth(560, 640, along));
    const s = Math.abs(side);
    h += k * (0.28 * Math.exp(-Math.pow((s - 9.5) / 1.6, 2)) - 0.35 * Math.exp(-Math.pow((s - 12) / 1.2, 2)));
  }
  for (const [bx, bz, br, bh] of BARROWS) { const d = Math.hypot(x - bx, z - bz) / br; if (d < 1.6) h += bh * Math.exp(-d * d * 1.6); }
  return h;
}

// ---------------------------------------------------------------------------------------------- stones
// A stone: a rounded, weathered box. Sarsens are dressed (fairly square, tooled faces), bluestones are smaller pillars,
// the Heel Stone is an undressed boulder. The part below ground (the buried foot) is stained darker; it shows when the
// view comes apart.
function stoneGeometry(s) {
  const { w, h, d } = s, foot = s.bury || 0, H = h + foot;
  const segW = Math.max(3, Math.round(w * 4)), segH = Math.max(4, Math.round(H * 4)), segD = Math.max(2, Math.round(d * 4));
  const g = new THREE.BoxGeometry(w, H, d, segW, segH, segD);
  const p = g.attributes.position, rng = makeRng(s.seed * 9973 + 7);
  const n = s.shape === 'boulder' ? 2.6 : s.shape === 'blue' ? 4.5 : s.shape === 'lintel' ? 7 : 6;   // squareness
  const lump = s.shape === 'boulder' ? 0.22 : s.shape === 'blue' ? 0.05 : 0.07;
  const ox = rng() * 100, oy = rng() * 100, oz = rng() * 100, taper = s.taper ?? (s.shape === 'lintel' ? 0 : 0.12);
  const col = new Float32Array(p.count * 3), base = new THREE.Color(s.color), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = x / (w / 2), v = y / (H / 2), t = z / (d / 2);
    const q = Math.pow(Math.pow(Math.abs(u), n) + Math.pow(Math.abs(v), n * 1.6) + Math.pow(Math.abs(t), n), 1 / n);
    x /= q; y /= Math.pow(q, 0.35); z /= q;
    const yy = y + H / 2 - foot;                                            // height above ground
    const tp = 1 - taper * Math.max(0, yy) / Math.max(1, h);
    x *= tp; z *= tp * (1 - 0.15 * Math.max(0, yy) / Math.max(1, h) * (s.shape === 'boulder' ? 1 : 0));
    // big lumps and smaller dents, along the direction out of the stone's core
    const L = Math.hypot(x, z * 1.3, y * 0.2) || 1;
    const dn = lump * fbm3(x * 0.55 + ox, y * 0.45 + oy, z * 0.55 + oz, 3) + 0.035 * fbm3(x * 2.2 + ox, y * 2.2, z * 2.2 + oz, 3);
    x += x / L * dn; z += z / L * dn;
    if (s.shape === 'lintel') { const k = x / (w / 2); y += (s.curve || 0) * 0; z += (s.curve || 0) * (1 - k * k); }   // lintels follow the circle
    if (s.lean) { x += s.lean[0] * Math.max(0, yy); z += s.lean[1] * Math.max(0, yy); }
    p.setXYZ(i, x, yy, z);
    const dirt = smooth(0.25, -0.6, yy);                                     // buried foot: chalky, earthy, darker
    c.copy(base).multiplyScalar(0.92 + 0.16 * rng()).lerp(P.s0, dirt * 0.55);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // tenons: the knobs on top of the sarsen uprights that held the lintels (they show where a lintel is gone)
  const parts = [g];
  if (s.tenons) for (const tx of s.tenons) {
    const k = new THREE.CylinderGeometry(0.17, 0.22, 0.26, 10); k.translate(tx, h + 0.1, 0);
    const kc = new Float32Array(k.attributes.position.count * 3); for (let i = 0; i < kc.length; i += 3) kc.set([base.r * 0.95, base.g * 0.95, base.b * 0.95], i);
    k.setAttribute('color', new THREE.BufferAttribute(kc, 3)); parts.push(k);
  }
  return mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x)));
}

// stone material: vertex colour + lichen, weathering streaks, pitting; a bump from object-space noise
function stoneMaterial(kind) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  const U = { lichen: { value: kind === 'sarsen' ? 1 : kind === 'blue' ? 0.45 : 0.7 }, focus: { value: 0 }, focusCol: { value: P.mauve.clone() },
    ghostCut: { value: 0 }, time: { value: 0 } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;\nvWN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vObj; varying vec3 vWN; uniform float lichen, focus, time; uniform vec3 focusCol;
      ${GLSL_NOISE}
      float bumpH(vec3 p){ return fb(p * 3.1) * 0.6 + fb(p * 11.0) * 0.3 + vn(p * 38.0) * 0.1; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 p = vObj;
          float up = clamp(vWN.y * 0.5 + 0.5, 0.0, 1.0);
          float li = smoothstep(0.56, 0.72, fb(p * 1.4 + 3.0)) * lichen;                  // grey-green lichen
          float ly = smoothstep(0.62, 0.78, fb(p * 2.3 - 7.0)) * lichen * 0.8;             // yellow crusts
          float streak = fb(vec3(p.x * 4.0, p.y * 0.35, p.z * 4.0));                       // rain streaks run down
          float pit = smoothstep(0.62, 0.8, vn(p * 26.0));
          vec3 c = diffuseColor.rgb;
          c *= 0.86 + 0.3 * fb(p * 0.9);
          c *= mix(1.0, 0.82, smoothstep(0.45, 0.7, streak) * (1.0 - up));
          c = mix(c, c * vec3(0.78, 0.86, 0.8) + vec3(0.03, 0.05, 0.035), li);
          c = mix(c, c * 0.55 + vec3(0.33, 0.31, 0.16), ly * (0.4 + 0.6 * up));
          c *= 1.0 - pit * 0.18;
          diffuseColor.rgb = c; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float hh = bumpH(vObj);
          vec2 dHdxy = vec2(dFdx(hh), dFdy(hh)) * 0.045;
          vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition), R1 = cross(sY, normal), R2 = cross(normal, sX);
          float det = dot(sX, R1); vec3 grad = sign(det) * (dHdxy.x * R1 + dHdxy.y * R2);
          vec3 nb = abs(det) * normal - grad; if (abs(det) > 1e-10 && dot(nb, nb) > 1e-20) normal = normalize(nb); }`)   // degenerate derivatives would give NaN
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += focusCol * focus * (0.2 + 0.1 * sin(time * 2.5)) * (0.4 + 0.6 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0));`);
  };
  m.customProgramCacheKey = () => 'stone';
  return m;
}

// ---------------------------------------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: !FX, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('grab') });
renderer.setPixelRatio(HD ? devicePixelRatio : Math.min(devicePixelRatio, 1));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block';
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.5, 20000);

// ---------------------------------------------------------------------------------------------- time of day
// keyframes by sun elevation (sine of its altitude): Mocha at night, Latte-bright by day
const KEYS = [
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
const cur = {}; for (const k in KEYS[0]) cur[k] = KEYS[0][k].isColor ? KEYS[0][k].clone() : KEYS[0][k];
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
const WX_TEST = Q.get('wx');
function weatherNow() {   // what the scene shows: kind, cloud cover 0..1, strength
  if (WX_TEST) return { kind: WX_TEST, cover: { clear: 0.05, partly: 0.4, cloud: 0.95, rain: 0.9, snow: 0.9, sleet: 0.9, fog: 0.7, thunder: 1 }[WX_TEST] ?? 0.3, k: 1, wind: 15, dir: 240, vis: WX_TEST === 'fog' ? 0.3 : 10 };
  const w = WX.data; if (!w || Date.now() - w.at > 3 * 36e5) return { kind: 'clear', cover: 0.25, k: 0, wind: 8, dir: 240, vis: 10 };
  const d = (w.desc || '').toLowerCase(), k = /stark|heftig|schwer|heavy/.test(d) ? 1.6 : /leicht|niesel|light|patchy|vereinzelt/.test(d) ? 0.55 : 1;
  return { kind: w.kind, cover: Math.min(1, Math.max(0, (w.cloud ?? 30) / 100)), k, wind: w.wind, dir: w.dir, vis: w.vis ?? 10 };
}

// ---------------------------------------------------------------------------------------------- sky, clouds, sun disc
const sunDir = new THREE.Vector3(0, 1, 0), moonDir = new THREE.Vector3(0, 1, 0);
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
const hemi = new THREE.HemisphereLight(cur.hemi.clone(), P.mantle.clone(), 1);
const sunL = new THREE.DirectionalLight(cur.light.clone(), 3);
const moonL = new THREE.DirectionalLight(mix(P.lav, P.blue, 0.4), 0);
scene.add(hemi, sunL, moonL, sunL.target, moonL.target);
for (const Lt of [sunL, moonL]) {
  Lt.castShadow = true; const s = Lt.shadow; s.mapSize.set(4096, 4096); s.radius = 2.5; s.bias = -0.0003; s.normalBias = 0.04;
  Object.assign(s.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 900 }); s.camera.updateProjectionMatrix();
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

// ---------------------------------------------------------------------------------------------- ground
// a grid that is dense round the monument (about 0.5 m) and coarse at the horizon
const grassU = { time: { value: 0 }, wet: { value: 0 }, snow: { value: 0 } };
{
  const N = 420, S = 5000, K = 5.2, g = new THREE.PlaneGeometry(2, 2, N, N); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, warp = (u) => Math.sign(u) * S / 2 * Math.sinh(K * Math.abs(u)) / Math.sinh(K);
  for (let i = 0; i < p.count; i++) { const x = warp(p.getX(i)), z = warp(p.getZ(i)); p.setXYZ(i, x, height(x, z), z); }
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, grassU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform float time, wet, snow; ${GLSL_NOISE}
      uniform vec3 gA, gB, gC, gD, chalk;
      float bh(vec3 p){ return vn(p * 2.4) * 0.6 + vn(p * 9.0) * 0.4; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 p = vW; float r = length(p.xz);
          float n1 = fb(vec3(p.xz * 0.012, 0.0)), n2 = fb(vec3(p.xz * 0.09, 3.0)), n3 = vn(vec3(p.xz * 1.7, 1.0));
          vec3 c = mix(gA, gB, smoothstep(0.35, 0.65, n1));
          c = mix(c, gC, smoothstep(0.55, 0.8, n2) * 0.6);
          c *= 0.88 + 0.22 * n3;
          // worn grass where visitors walked for centuries: paler inside and round the stones
          c = mix(c, gD, smoothstep(26.0, 14.0, r) * 0.35 * (0.6 + 0.4 * n2));
          // mown strips far out on the plain
          float strip = smoothstep(0.4, 0.5, abs(fract(dot(p.xz, vec2(0.6, 0.8)) * 0.012) - 0.5)) * smoothstep(400.0, 900.0, r) * 0.12;
          c *= 1.0 - strip;
          c = mix(c, c * 0.72, wet);
          c = mix(c, vec3(0.86, 0.88, 0.95), snow * smoothstep(0.3, 0.6, n3 * 0.5 + 0.5 - 0.15));
          diffuseColor.rgb = c; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float hh = bh(vW); vec2 dH = vec2(dFdx(hh), dFdy(hh)) * 0.05 * (1.0 - smoothstep(30.0, 120.0, length(vViewPosition)));
          vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition), R1 = cross(sY, normal), R2 = cross(normal, sX);
          float det = dot(sX, R1); vec3 nb = abs(det) * normal - sign(det) * (dH.x * R1 + dH.y * R2); if (abs(det) > 1e-10 && dot(nb, nb) > 1e-20) normal = normalize(nb); }`);
    sh.uniforms.gA = { value: mix(P.green, P.s1, 0.62) }; sh.uniforms.gB = { value: mix(P.green, P.teal, 0.3).lerp(P.s1, 0.55) };
    sh.uniforms.gC = { value: mix(P.yellow, P.green, 0.5).lerp(P.s1, 0.5) }; sh.uniforms.gD = { value: mix(P.yellow, P.o1, 0.55) };
    sh.uniforms.chalk = { value: P.text };
  };
  const ground = new THREE.Mesh(g, m); ground.receiveShadow = true; scene.add(ground);
}

// grass tufts round the monument, swaying in the real wind
const windU = { time: { value: 0 }, wind: { value: new THREE.Vector2(0.3, 0) } };
{
  const blade = new THREE.PlaneGeometry(0.035, 0.2, 1, 3); blade.translate(0, 0.1, 0);
  const parts = []; for (let i = 0; i < 5; i++) { const b = blade.clone(); b.rotateY(i * 1.26); b.rotateZ((i % 2 ? 1 : -1) * 0.18); b.translate((i - 2) * 0.03, 0, ((i * 7) % 5 - 2) * 0.03); parts.push(b); }
  const tuft = mergeGeometries(parts);
  { const nm = tuft.attributes.normal; for (let i = 0; i < nm.count; i++) nm.setXYZ(i, 0, 1, 0); }   // lit like the ground beneath
  const N = 30000, rng = makeRng(31);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, windU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float time; uniform vec2 wind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = (sin(time * 1.7 + ip.x * 0.31 + ip.z * 0.23) * 0.5 + 0.7) * transformed.y * transformed.y * 2.5;
        transformed.xz += wind * sway;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));');
  };
  const inst = new THREE.InstancedMesh(tuft, mat, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
  let k = 0;
  for (let i = 0; i < N * 3 && k < N; i++) {
    const r = 5 + Math.pow(rng(), 1.1) * 55, a = rng() * 6.283, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x * AX.z - z * AX.x) < 4 && x * AX.x + z * AX.z > 0 && r < 30) continue;
    const sc = 0.5 + rng() * 0.6;
    q.setFromAxisAngle(v.set(0, 1, 0), rng() * 6.283); s.set(sc, sc * (0.7 + rng() * 0.6), sc);
    m4.compose(v.set(x, height(x, z) - 0.02, z), q, s); inst.setMatrixAt(k, m4);
    c.copy(mix(P.green, P.s1, 0.5 + rng() * 0.15)).lerp(P.yellow, rng() * 0.35); inst.setColorAt(k, c); k++;
  }
  inst.count = k; scene.add(inst);
}

// trees: the beech clumps on King Barrow Ridge to the east and a plantation to the west, dark on the skyline
{
  const rng = makeRng(9), parts = [];
  const clump = (cx, cz, n, spread) => {
    for (let i = 0; i < n; i++) {
      const x = cx + (rng() - 0.5) * spread[0], z = cz + (rng() - 0.5) * spread[1], h = 14 + rng() * 10, r = 5 + rng() * 4;
      const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position;
      for (let j = 0; j < p.count; j++) { const vx = p.getX(j), vy = p.getY(j), vz = p.getZ(j), d = 1 + 0.25 * fbm3(vx * 0.3 + i, vy * 0.3, vz * 0.3); p.setXYZ(j, vx * d, vy * d * 1.15, vz * d); }
      g.translate(x, height(x, z) + h * 0.62, z); parts.push(g.index ? g.toNonIndexed() : g);
      const tr = new THREE.CylinderGeometry(0.35, 0.5, h * 0.6, 6); tr.translate(x, height(x, z) + h * 0.3, z); parts.push(tr.toNonIndexed());
    }
  };
  clump(1000, -150, 46, [60, 700]); clump(-950, 280, 40, [180, 260]); clump(-200, -1300, 20, [300, 90]); clump(1400, 900, 18, [200, 120]);
  const g = mergeGeometries(parts); g.computeVertexNormals();
  const trees = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: mix(P.green, P.s0, 0.7), roughness: 1, flatShading: true }));
  trees.castShadow = false; trees.receiveShadow = true; scene.add(trees);
}

// ---------------------------------------------------------------------------------------------- the monument
// Every layer is one mesh (the stones merged), so the whole layer can lift away in the exploded view. Stones that are
// gone today are drawn as a hologram where they stood; fallen ones lie where they lie.
export const layers = {};
const ghostMat = new THREE.MeshBasicMaterial({ color: P.lav, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, fog: false });
const ghostLineMat = new THREE.LineBasicMaterial({ color: P.lav, transparent: true, opacity: 0.55, depthWrite: false, fog: false });
const guideMat = new THREE.LineDashedMaterial({ color: P.lav, transparent: true, opacity: 0, dashSize: 0.5, gapSize: 0.45, depthWrite: false, fog: false });
const footMat = new THREE.LineBasicMaterial({ color: P.teal, transparent: true, opacity: 0, depthWrite: false, fog: false });
for (const L of LAYERS) {
  const group = new THREE.Group(); scene.add(group);
  const real = [], ghosts = [], guides = [], foot = [];
  const mat = stoneMaterial(L.kind);
  for (const s of STONES.filter((x) => x.layer === L.id)) {
    const geo = stoneGeometry(s);
    const placed = (g, pos, rot) => { const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot, 'YXZ')), new THREE.Vector3(1, 1, 1)); return g.clone().applyMatrix4(m); };
    if (s.state !== 'missing') real.push(placed(geo, s.pos, s.rot));
    if (s.state === 'missing' || ((s.state === 'fallen' || s.state === 'stump') && s.home)) {   // its original place, as a blueprint box
      const gp = s.home || { pos: s.pos, rot: s.rot }, d = { ...s, ...(s.ghost || {}) };
      const hg = new THREE.BoxGeometry(d.w, d.shape === 'lintel' ? d.h : (s.ghost && s.ghost.h) || (s.state === 'stump' || s.state === 'fallen' ? Math.max(d.h, s.layer === 'sarsen' ? 4.1 : 1.8) : d.h), d.d);
      hg.translate(0, hg.parameters.height / 2, 0);
      ghosts.push(placed(hg, gp.pos, gp.rot));
    }
    // guide: from the stone's footprint on the ground up to where it floats
    const hp = (s.home || s).pos;
    guides.push(hp[0], height(hp[0], hp[2]) + 0.05, hp[2], hp[0], hp[1] + 0.05, hp[2]);
    const fr = Math.max(s.w, s.d) * 0.6, gy = height(hp[0], hp[2]) + 0.04;
    for (let i = 0; i < 4; i++) { const a0 = i * Math.PI / 2 + (s.home || s).rot[1], a1 = a0 + Math.PI / 2; foot.push(hp[0] + Math.cos(a0) * fr, gy, hp[2] + Math.sin(a0) * fr, hp[0] + Math.cos(a1) * fr, gy, hp[2] + Math.sin(a1) * fr); }
  }
  let mesh = null;
  if (real.length) { mesh = new THREE.Mesh(mergeGeometries(real), mat); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); }
  if (ghosts.length) {
    const gg = mergeGeometries(ghosts);
    const gm = new THREE.Mesh(gg, ghostMat.clone()); gm.renderOrder = 2; group.add(gm);
    const el = new THREE.LineSegments(new THREE.EdgesGeometry(gg, 30), ghostLineMat.clone()); el.renderOrder = 3; group.add(el);
    group.userData.ghost = [gm, el];
  }
  const gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.Float32BufferAttribute(guides, 3));
  const guideLines = new THREE.LineSegments(gl, guideMat.clone()); guideLines.computeLineDistances(); guideLines.renderOrder = 3; scene.add(guideLines);
  const fl = new THREE.BufferGeometry(); fl.setAttribute('position', new THREE.Float32BufferAttribute(foot, 3));
  const footLines = new THREE.LineSegments(fl, footMat.clone()); footLines.renderOrder = 3; scene.add(footLines);
  layers[L.id] = { ...L, group, mesh, mat, guideLines, footLines, lift: 0, focus: 0, guideBase: guides.slice() };
}

// chalk discs marking the Aubrey Holes, as they are marked on the ground today
{
  const parts = [];
  for (let i = 0; i < 56; i++) { const a = (i / 56) * 360 + 3.2, v = azDir(a), x = v.x * R.aubrey, z = v.z * R.aubrey; const d = new THREE.CircleGeometry(0.55, 14); d.rotateX(-Math.PI / 2); d.translate(x, height(x, z) + 0.03, z); parts.push(d); }
  const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: mix(P.text, P.rose, 0.2), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true; scene.add(m);
}

// ---------------------------------------------------------------------------------------------- holograms on the ground
// a compass ring round the monument, the solstice axis, and live: where the sun stands, rises and sets today
export const holo = new THREE.Group(); scene.add(holo);
const holoMats = [];
const hmat = (c, o) => { const m = new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false }); m.userData.o = o; holoMats.push(m); return m; };
const onGround = (x, z, lift = 0.12) => new THREE.Vector3(x, height(x, z) + lift, z);
function ringPts(r, n, from = 0, to = 360) { const pts = []; for (let i = 0; i <= n; i++) { const a = from + (to - from) * i / n, v = azDir(a); pts.push(onGround(v.x * r, v.z * r)); } return pts; }
{
  const RC = R.compass;
  holo.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts(RC, 360)), hmat(P.lav, 0.35)));
  holo.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts(RC + 1.2, 360)), hmat(P.lav, 0.14)));
  const ticks = [];
  for (let a = 0; a < 360; a += 2) { const v = azDir(a), l = a % 30 === 0 ? 4 : a % 10 === 0 ? 2.2 : 1; ticks.push(onGround(v.x * RC, v.z * RC), onGround(v.x * (RC - l), v.z * (RC - l))); }
  holo.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), hmat(P.lav, 0.4)));
  // the solstice axis: midsummer sunrise to the north-east, midwinter sunset to the south-west
  const ax = [];
  for (let d = -R.compass; d < 700; d += 3) { const x = AX.x * d, z = AX.z * d; ax.push(onGround(x, z, 0.15), onGround(x + AX.x * 1.8, z + AX.z * 1.8, 0.15)); }
  holo.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ax), hmat(P.peach, 0.55)));
}
// live markers, rebuilt as the sun moves
const sunRay = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), hmat(P.yellow, 0.8)); holo.add(sunRay);
const riseSetMarks = new THREE.LineSegments(new THREE.BufferGeometry(), hmat(P.yellow, 0.45)); holo.add(riseSetMarks);
const moonRay = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), hmat(P.lav, 0.4)); holo.add(moonRay);
let rsDay = -1, riseSet = {};
function updateHoloSun(ms, sunAz, moonAz) {
  const RC = R.compass;
  const v = azDir(sunAz); sunRay.geometry.setFromPoints([onGround(v.x * 3, v.z * 3, 0.2), onGround(v.x * (RC + 12), v.z * (RC + 12), 0.2)]);
  const m = azDir(moonAz); moonRay.geometry.setFromPoints([onGround(m.x * (RC - 6), m.z * (RC - 6), 0.2), onGround(m.x * (RC + 8), m.z * (RC + 8), 0.2)]);
  const day = Math.floor(ms / 864e5);
  if (day !== rsDay) {
    rsDay = day; riseSet = A.riseSet(ms); const pts = [];
    for (const k of ['rise', 'set']) if (riseSet[k]) { const d = azDir(riseSet[k].az); for (let r = RC - 2; r < RC + 30; r += 3) pts.push(onGround(d.x * r, d.z * r, 0.2), onGround(d.x * (r + 1.6), d.z * (r + 1.6), 0.2)); }
    riseSetMarks.geometry.dispose(); riseSetMarks.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }
}

// ---------------------------------------------------------------------------------------------- weather particles
const precipU = { cam: { value: new THREE.Vector3() }, time: { value: 0 }, amt: { value: 0 }, snow: { value: 0 }, wind: { value: new THREE.Vector2() }, col: { value: P.text.clone() }, px: { value: 1 } };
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
const composer = new EffectComposer(renderer, rt); composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
const aoPass = new SceneAOPass(scene, camera); composer.addPass(aoPass);
// one NaN pixel is enough for the bloom's blur chain to spread it over most of the screen, and the frame comes out
// black: a flash. Clean the scene image before anything blurs it.
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(min(c.rgb, vec3(60.0)), c.a); }`,
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.6, 0.9); if (FX) composer.addPass(bloom);
composer.addPass(new OutputPass());
const finalPass = new ShaderPass({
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
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

// ---------------------------------------------------------------------------------------------- the story
// The sections take turns; a section about a layer of stones lifts the monument apart (each layer to its own height),
// a section about the ground lets it settle again. The camera circles slowly and rises when the view opens.
export const FOCUS = 9;
const F0 = num('focus', 0);
export const state = { section: SECTIONS[0], index: 0, ft: 0, explode: 0, sun: null, moon: null, riseSet: () => riseSet, solstice: null, weather: weatherNow(), ms: 0, t: 0 };
const CAM = Q.has('cam') ? Q.get('cam').split(',').map(Number) : null;
let ex = 0, camR = 64, camH = 22, lookY = 3, axisK = 0;
const camOrbit = new THREE.Vector3(), lookOrbit = new THREE.Vector3(), camAxis = new THREE.Vector3(), lookAxis = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------- frame
const FPS = num('fps', 30);
let last = 0, prevT = null, flash = 0, nextFlash = 0;
const tmp = new THREE.Vector3();
function frame(tp, manual) {
  if (!manual) requestAnimationFrame(frame);
  if (tp - last < 1000 / FPS - 2) return; last = tp;
  const t = tp / 1000, dt = prevT === null ? 0 : Math.min(0.1, t - prevT); prevT = t;
  const ms = now();

  // the sky as it is now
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
  sunL.position.copy(sunDir).multiplyScalar(400); sunL.color.copy(cur.light); sunL.intensity = cur.lightI * smooth(-0.01, 0.06, e) * dim;
  sunL.shadow.radius = 2 + 10 * overcast;
  const moonUp = smooth(-0.02, 0.1, moonDir.y), night = smooth(0.02, -0.15, e);
  moonL.position.copy(moonDir).multiplyScalar(400); moonL.intensity = 0.55 * M.lit * moonUp * night * (1 - 0.8 * overcast);
  sunL.castShadow = sunL.intensity > 0.02; moonL.castShadow = !sunL.castShadow && moonL.intensity > 0.02;
  hemi.color.copy(cur.hemi); hemi.intensity = cur.hemiI * 0.6 * (0.8 + 0.25 * overcast * smooth(0, 0.3, e)) + 0.12 * M.lit * moonUp * night;
  envUpdate(t); scene.environmentIntensity = cur.hemiI * 0.25;
  starU.amt.value = cur.stars * (1 - 0.92 * overcast); starU.px.value = renderer.getPixelRatio() * innerHeight / 1080;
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
  grassU.wet.value += ((rain ? 1 : 0) - grassU.wet.value) * dt * 0.05;
  grassU.snow.value += ((snow && W.kind !== 'sleet' ? 1 : 0) - grassU.snow.value) * dt * 0.02;
  windU.time.value = t; windU.wind.value.set(Math.sin(wd), -Math.cos(wd)).multiplyScalar(0.05 + Math.min(W.wind, 60) / 300);
  if (W.kind === 'thunder' && t > nextFlash) { flash = 1; nextFlash = t + 8 + Math.random() * 20; if (Math.random() < 0.6) setTimeout(() => { flash = 0.8; }, 140); }
  finalPass.uniforms.flash.value = 0.18 * flash; flash *= Math.pow(0.02, dt);

  // the story: which section, how far apart
  const n = Math.floor(t / FOCUS), i = (n + F0) % SECTIONS.length, sec = SECTIONS[i];
  state.section = sec; state.index = i; state.ft = t - n * FOCUS;
  // the solstice moment: when the sun stands low near the axis (the weeks round a solstice, at sunrise or sunset),
  // the camera goes onto the axis and looks through the stones into the sun, and the monument stays whole
  const rel = Math.abs(((S.az - AXIS_AZ + 540) % 360) - 180), towardsNE = rel < 90, dAx = towardsNE ? rel : 180 - rel;
  const axisW = CAM ? 0 : smooth(20, 7, dAx) * smooth(-3.5, -1, S.alt) * smooth(9, 4, S.alt);
  axisK += (axisW - axisK) * Math.min(1, dt * 0.25); state.axis = axisK; state.axisNE = towardsNE;
  ex += ((sec.explode && axisK < 0.15 ? 1 : 0) - ex) * Math.min(1, dt * 0.55);
  state.explode = ex;
  const holoK = cur.holo;
  for (const id in layers) {
    const L = layers[id], k = smooth(L.delay, L.delay + 0.55, ex);
    L.lift = L.height * k;
    L.group.position.y = L.lift; L.group.position.x = 0;
    const f = sec.layers && sec.layers.includes(id) ? 1 : 0;
    L.focus += (f - L.focus) * Math.min(1, dt * 3);
    L.mat.userData.U.focus.value = L.focus * (0.6 + 0.4 * holoK); L.mat.userData.U.time.value = t;
    L.guideLines.material.opacity = (0.12 + 0.45 * L.focus) * k * holoK; L.footLines.material.opacity = (0.08 + 0.5 * L.focus) * k * holoK;
    const gp = L.guideLines.geometry.attributes.position;
    for (let j = 0; j < gp.count; j += 2) gp.setY(j + 1, L.guideBase[(j + 1) * 3 + 1] + L.lift);
    gp.needsUpdate = true; L.guideLines.computeLineDistances();
    if (L.group.userData.ghost) { const [gm, el] = L.group.userData.ghost; gm.material.opacity = (0.008 + 0.07 * L.focus) * holoK; el.material.opacity = (0.05 + 0.5 * L.focus) * holoK; }
  }
  for (const m of holoMats) m.opacity = m.userData.o * (0.55 + 0.45 * holoK);
  updateHoloSun(ms, S.az, M.az);

  // camera: a slow circle round the stones; further out and higher when the layers float apart
  const ang = (t / 300) * Math.PI * 2 + 2.2;
  camR = 62 + 40 * ex; camH = 17 + 19 * ex + 2.5 * Math.sin(t * 0.05); lookY = 2.6 + 15 * ex;
  if (CAM) { camera.position.set(CAM[0], CAM[1], CAM[2]); camera.lookAt(CAM[3], CAM[4], CAM[5]); }
  else {
    const cx = Math.cos(ang) * camR, cz = Math.sin(ang) * camR;
    camOrbit.set(cx, Math.max(camH, height(cx, cz) + 3), cz); lookOrbit.set(0, lookY, 0);
    if (axisK > 0.001) {
      const sway = Math.sin(t * 0.07) * 1.2;   // drifting gently across the axis
      if (towardsNE) { camAxis.set(-AX.x * 12 + AX.z * sway, 1.75, -AX.z * 12 - AX.x * sway); lookAxis.set(AX.x * 80, 2.6, AX.z * 80); }
      else { camAxis.set(AX.x * 31 + AX.z * sway, 1.8, AX.z * 31 - AX.x * sway); lookAxis.set(-AX.x * 40, 3.6, -AX.z * 40); }
      const k = axisK * axisK * (3 - 2 * axisK);
      camOrbit.lerp(camAxis, k); lookOrbit.lerp(lookAxis, k);
    }
    camera.position.copy(camOrbit); camera.lookAt(lookOrbit);
  }

  state.sun = S; state.moon = M; state.ms = ms; state.t = t;
  if (!state.solstice || ms > state.solstice.t) state.solstice = A.nextSolstice(ms);
  finalPass.uniforms.time.value = t % 100;
  composer.render();
  hud(t, dt);
}
const hud = startHud({ state, layers, camera, STONES, SECTIONS, FOCUS, WX, height, P, R, AXIS_AZ, azDir });
if (Q.has('grab')) window.__frame = (tp) => { last = -1e9; frame(tp, true); };   // render frames by hand (tests, screenshots)
requestAnimationFrame(frame);
