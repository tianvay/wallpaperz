// city.js: Dresden along the Elbe, from the Yenidze to the Blaues Wunder, built from OpenStreetMap (data © OpenStreetMap
// contributors, ODbL; converted by tools/osm/dresden.py into data/dresden.bin + .json). The frame CITY: origin at the
// Frauenkirche, x east, z south, metres. The old town is mapped in 3D: the Hofkirche, the Schloss with the Hausmannsturm,
// the Zwinger, the Kreuzkirche and the Rathaus come from the map with their parts and roof shapes. Built here by hand:
// the Frauenkirche and its stone dome, the Yenidze, the bridges (Augustusbrücke, Blaues Wunder, Waldschlößchenbrücke and
// the plainer ones), the Rathausmann, the crown of the Kronentor, the Kunstakademie's glass dome with its Fama, the
// Semperoper's panther quadriga, the Fürstenzug, the Goldener Reiter and, in Advent, the Striezelmarkt.
import { THREE, mergeGeometries, P, mix, makeRng, GLSL_NOISE, scene, Q } from './base.js';
import { Reflector } from './lib/Reflector.js';
import { M, boxMat, tex } from './mats.js';
import { PEGEL } from './live.js';

const META = await (await fetch('data/dresden.json')).json();
const BIN = await (await fetch('data/dresden.bin')).arrayBuffer();

export const CITY = new THREE.Group(); scene.add(CITY);
export const live = { lampMats: [], windowMats: [], water: null, routes: null, trams: null, boats: [], market: null };
export const SIGHTS = {};     // anchors for the HUD and the camera: { at: [x, z], h, pts }
export const BRIDGES = {};    // the hand-built bridges: { at, ang, len }
export const STATS = { trees: META.trees.length, buildings: META.buildings || 0,
  roadKm: Math.round(META.routes.reduce((s, r) => s + r.c.reduce((a, p, i) => i ? a + Math.hypot(p[0] - r.c[i - 1][0], p[1] - r.c[i - 1][1]) : 0, 0), 0) / 1000),
  tramKm: Math.round(META.trams.reduce((s, c) => s + c.reduce((a, p, i) => i ? a + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0, 0), 0) / 1000) };
export const WATER0 = META.water;
const LM = META.landmarks || {};

const strip = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };
class Build {
  constructor() { this.by = new Map(); }
  add(mat, g, x = 0, y = 0, z = 0, ry = 0) { g = strip(g); if (ry) g.rotateY(ry); g.translate(x, y, z); (this.by.get(mat) || this.by.set(mat, []).get(mat)).push(g); return g; }
  box(mat, w, h, d, x, y, z, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return this.add(mat, g, x, y, z, ry); }
  cyl(mat, r0, r1, h, x, y, z, seg = 8, ry = 0) { const g = new THREE.CylinderGeometry(r1, r0, h, seg); g.translate(0, h / 2, 0); return this.add(mat, g, x, y, z, ry); }
  lathe(mat, prof, x, y, z, seg = 32) { const g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(Math.max(0.001, r), h)), seg); return this.add(mat, g, x, y, z); }
  done(parent, cast = true) { const out = []; for (const [mat, list] of this.by) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = cast; m.receiveShadow = true; parent.add(m); out.push(m); } return out; }
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function strut(b, mat, a, c, r0, r1 = r0, seg = 6) {
  const d = c.clone().sub(a), len = d.length(), g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  g.translate(0, len / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z);
  b.add(mat, g);
}
function lit(col, k = 1) { const m = new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.4, emissive: col, emissiveIntensity: 0 }); m.userData.k = k; live.windowMats.push(m); return m; }
const cen = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

// ---------------------------------------------------------------------------------------------- materials
// Elbe sandstone: warm grey-yellow, blackened by its patina. The Frauenkirche is a patchwork: the dark stones are the
// old ones salvaged from the ruin, the light ones new (about 45 % of the outer walls are original, Stiftung Frauenkirche).
function sandMat(dark = 0, tile = [3.2, 3.2], color = mix(P.text, P.yellow, 0.22).lerp(P.o1, 0.3)) {
  const m = boxMat({ map: tex('ashlar'), tile, color, bump: 0.03 }), prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    prev(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      { // stones of 1.4 x 0.7 m; the old ones lie in ragged clusters (where the walls of the ruin still stood), not
        // scattered one by one; far off, every stone turns into the mean
        vec3 cell = floor(vBP / vec3(1.4, 0.7, 1.4));
        float hb = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float cl = vn(cell * vec3(0.23, 0.33, 0.23)) + 0.22 * (hb - 0.5);
        vec2 fw = fwidth(vBP.xy + vBP.zy); float aa = 1.0 - smoothstep(0.5, 1.2, max(fw.x, fw.y));
        float old = mix(smoothstep(1.0 - ${dark.toFixed(2)} - 0.15, 1.0 - ${dark.toFixed(2)} + 0.15, cl), step(1.0 - ${dark.toFixed(2)}, cl), aa);
        diffuseColor.rgb *= mix(1.0, 0.5, old * ${dark > 0 ? '1.0' : '0.0'}) * (1.0 + 0.07 * (hb - 0.5) * aa); }`);
  };
  m.customProgramCacheKey = () => 'sand' + dark + tile[0];
  return m;
}
const sand = sandMat(0), sandOld = sandMat(0.4), sandDome = sandMat(0.14, [2.4, 2.4]);
// verdigris: the pale blue-green of old copper (the Hofkirche's onion, the Semperoper's and the Schloss's roofs)
const copper = boxMat({ color: mix(P.teal, P.green, 0.25).lerp(P.text, 0.12), rough: 0.55, metal: 0.05, bump: 0, tile: [1, 1], pat: 'copper', col2: mix(P.teal, P.s1, 0.45).lerp(P.green, 0.15) });
const gold = M.gold, bronze = M.bronze, iron = M.iron;
const plaster = boxMat({ color: mix(P.text, P.rose, 0.2).lerp(P.o2, 0.2), rough: 0.9, bump: 0, pat: 'plaster' });
const STONES = [sand, sandOld, sandDome, plaster];

// ---------------------------------------------------------------------------------------------- the map's meshes
// one material draws them all: each vertex carries an sRGB colour and a kind (ground, road, bank, facade...), and the
// shader paints the kind's pattern from the wall coordinates (metres along the wall, height)
const U = { night: { value: 0 }, facade: { value: tex('ashlar') }, time: { value: 0 } };
const mapMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
mapMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, U);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 ck; attribute vec2 wuv; varying vec4 vCK; varying vec2 vWU; varying vec3 vWp; varying vec3 vWn;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCK = ck; vWU = wuv * 0.125; vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * normal);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vCK; varying vec2 vWU; varying vec3 vWp; varying vec3 vWn; uniform float night, time; uniform sampler2D facade; ${GLSL_NOISE}
      float hash2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float band(float f, float a, float b, float w){ return smoothstep(a - w, a + w, f) * (1.0 - smoothstep(b - w, b + w, f)); }
      float KIND; vec3 EMIT; float ROUGH;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      {
        KIND = floor(vCK.a * 255.0 + 0.5); EMIT = vec3(0.0); ROUGH = 0.85;
        vec3 base = pow(vCK.rgb, vec3(2.2));
        vec2 p = vWp.xz; vec2 q = vWU;
        float n = vn(vec3(p * 0.06, vWp.y * 0.06)), n2 = vn(vec3(p * 0.7, vWp.y * 0.7 + 3.0));
        vec3 col = base * (0.9 + 0.2 * n);
        if (KIND < 0.5) {
          col = base * (0.82 + 0.3 * vn(vec3(p * 0.012, 1.0))) * (0.94 + 0.1 * n2);
        } else if (KIND < 1.5) {               // asphalt (and in the old town cobbles, from afar the same)
          col = base * (0.85 + 0.25 * vn(vec3(p * 0.08, 2.0))) * (0.92 + 0.12 * n2); ROUGH = 0.72;
          EMIT = vec3(1.0, 0.74, 0.45) * night * 0.07 * (0.5 + 0.8 * vn(vec3(p * 0.09, 7.0)));
        } else if (KIND < 2.5) {               // paving: Dresden's squares in granite setts
          vec2 g = p / vec2(0.9, 0.6); vec2 fw = fwidth(g);
          float j = (1.0 - band(fract(g.x), 0.04, 0.96, fw.x) * band(fract(g.y), 0.05, 0.95, fw.y)) * (1.0 - smoothstep(0.3, 0.6, max(fw.x, fw.y)));
          col = base * (0.9 + 0.15 * n2) * (1.0 - 0.18 * j);
          EMIT = vec3(1.0, 0.78, 0.5) * night * 0.05 * (0.4 + 0.8 * vn(vec3(p * 0.12, 9.0)));
        } else if (KIND < 3.5) {               // grass and the Elbwiesen
          col = base * (0.75 + 0.35 * vn(vec3(p * 0.05, 4.0))) * (0.9 + 0.15 * n2); ROUGH = 0.95;
        } else if (KIND < 4.5) {
          col = base * 0.8; ROUGH = 0.12;
        } else if (KIND < 6.5) {               // the quay walls: sandstone courses, dark and wet below the flood marks
          vec2 g = q / vec2(1.4, 0.55); g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5; vec2 fw = fwidth(g);
          float j = (1.0 - band(fract(g.x), 0.03, 0.97, fw.x) * band(fract(g.y), 0.06, 0.94, fw.y)) * (1.0 - smoothstep(0.3, 0.6, max(fw.x, fw.y)));
          float wet = smoothstep(-2.4, -3.4, vWp.y) * (0.75 + 0.25 * vn(vec3(p * 0.3, vWp.y * 2.0)));
          col = base * (0.85 + 0.25 * hash2(floor(g) + 3.0)) * (1.0 - 0.25 * j) * (1.0 - 0.55 * wet);
        } else if (KIND < 9.5) {
          col = base;
        } else if (KIND < 10.5 || (KIND > 14.5 && KIND < 15.5)) {   // windows: flats and offices, or a glass curtain wall
          bool glass = KIND > 14.5;
          vec2 cell = glass ? vec2(1.5, 3.7) : vec2(3.1, 3.2);
          vec2 g = q / cell, f = fract(g), id = floor(g), fw = fwidth(g);
          float aa = clamp(1.6 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
          float wx = glass ? band(f.x, 0.04, 0.96, fw.x) : band(f.x, 0.24, 0.76, fw.x);
          float wy = glass ? band(f.y, 0.06, 0.94, fw.y) : band(f.y, 0.28, 0.82, fw.y);
          float win = mix(glass ? 0.85 : 0.3, wx * wy, aa) * step(0.5, 1.0 - abs(vWn.y)) * step(0.0, id.y);
          float seed = hash2(floor(vWp.xz / 40.0));
          vec2 gc = floor(q / (cell * vec2(2.0, 1.0)));
          float litFar = (0.08 + 0.32 * step(0.55, hash2(gc + seed * 5.0))) * (glass ? 0.6 : 1.0);
          float lit = mix(litFar, step(glass ? 0.55 : 0.62, hash2(id + seed * 17.0)), aa);
          vec3 wcol = glass ? mix(base, vec3(0.05, 0.08, 0.14), 0.55) : base * 0.35;
          col = mix(col, wcol, win * (glass ? 0.8 : 0.9));
          if (glass) ROUGH = mix(0.85, 0.2, win);
          EMIT = mix(vec3(1.0, 0.8, 0.52), vec3(0.75, 0.82, 1.0), step(0.8, hash2(id.yx + seed))) * win * lit * night * (glass ? 0.9 : 0.75);
        } else if (KIND < 11.5) {              // roofs: in the old town red tiles and green copper (the colours come from the map)
          vec2 g = vec2(p.x + p.y, vWp.y) / vec2(0.35, 0.3); vec2 fw = fwidth(g);
          float rib = (1.0 - band(fract(g.y), 0.1, 0.9, fw.y)) * (1.0 - smoothstep(0.3, 0.6, fw.y));
          col = base * (0.85 + 0.3 * vn(vec3(p * 0.15, 5.0))) * (1.0 - 0.15 * rib);
        } else if (KIND < 16.5) {
          col = base * (0.85 + 0.2 * n2);
        } else if (KIND < 17.5) {              // blank walls
          col = base * (0.88 + 0.2 * n);
        } else {                               // the old town's baroque sandstone: pilasters, tall arched windows, soot from above;
          vec3 tx = texture2D(facade, q / vec2(3.2, 3.2), 1.4).rgb;       // floodlit at night
          col = base * mix(vec3(0.85), tx, 0.55) * (0.92 + 0.16 * n) * (1.0 - 0.3 * smoothstep(0.55, 0.85, vn(vec3(p.x * 0.4, vWp.y * 0.05, p.y * 0.4))));
          vec2 g = q / vec2(3.6, 4.2), f = fract(g), id = floor(g), fw = fwidth(g);
          float aa = clamp(1.4 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
          float arch = smoothstep(0.0, 0.08, 0.22 - length((f - vec2(0.5, 0.78)) * vec2(1.0, 1.4)));
          float win = mix(0.22, band(f.x, 0.3, 0.7, fw.x) * band(f.y, 0.16, 0.78, fw.y) + arch, aa) * step(0.5, 1.0 - abs(vWn.y)) * step(0.0, id.y);
          float pil = band(f.x, 0.0, 0.07, fw.x) * aa;
          float lit = mix(0.25, step(0.7, hash2(id + floor(vWp.xz / 30.0))), aa);
          col *= (1.0 - 0.5 * min(win, 1.0)) * (1.0 + 0.12 * pil);
          EMIT = vec3(1.0, 0.8, 0.5) * min(win, 1.0) * lit * night * 0.75;
          EMIT += base * night * 0.36 * (0.55 + 0.45 * smoothstep(28.0, 0.0, vWp.y)) * mix(vec3(0.85), tx, 0.55);
        }
        diffuseColor.rgb = col;
      }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = ROUGH;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += EMIT;');
};
let CITY_MESH;
function layer(name, mat = mapMat) {
  const L = META.layers[name], g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BIN, L.p, L.n * 3), 3));
  g.setAttribute('wuv', new THREE.BufferAttribute(new Int16Array(BIN, L.uv, L.n * 2), 2));
  g.setAttribute('ck', new THREE.BufferAttribute(new Uint8Array(BIN, L.c, L.n * 4), 4, true));
  g.computeVertexNormals(); g.computeBoundingSphere();
  return new THREE.Mesh(g, mat);
}
{
  const ground = layer('ground'); ground.receiveShadow = true; CITY.add(ground);
  const walls = layer('walls'); walls.receiveShadow = true; CITY.add(walls);
  const city = layer('city'); city.castShadow = city.receiveShadow = true; CITY.add(city); CITY_MESH = city;
}
// the height of the map's roofs at a place: figures stand on the buildings as the map has them
const rc = new THREE.Raycaster();
function roofAt(x, z, top = 200) {
  rc.set(new THREE.Vector3(x, top, z), new THREE.Vector3(0, -1, 0));
  const h = rc.intersectObject(CITY_MESH, false)[0];
  return h ? h.point.y : 0;
}

// ---------------------------------------------------------------------------------------------- the Elbe
// a mirror broken up by the current (the Elbe runs west through the city, faster than the Thames: about 1 m/s at a
// middle level) and night lights; the level follows the gauge (live.js)
{
  const shader = {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, deep: { value: mix(P.base, P.teal, 0.08) },
      fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, flow: { value: 1.0 } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main(){ vUv = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 color, deep, fogColor; uniform sampler2D tDiffuse; uniform float time, fogDensity, flow; varying vec4 vUv; varying vec3 vW; ${GLSL_NOISE}
      void main(){
        vec2 p = vW.xz;
        float n1 = vn(vec3(p.x * 0.05 + time * 0.1 * flow, p.y * 0.012, time * 0.1)), n2 = vn(vec3(p.x * 0.3 + time * 0.5 * flow, p.y * 0.08, time * 0.3));
        float n3 = vn(vec3(p * 0.5, time * 0.6));
        vec2 d = vec2(n1 - 0.5, (n2 - 0.5) * 1.6 + (n3 - 0.5) * 0.4) * 0.05;
        vec4 uv = vUv; uv.xy += d * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        vec3 v = normalize(cameraPosition - vW); float fres = 0.25 + 0.7 * pow(1.0 - max(v.y, 0.0), 3.0);
        vec3 c = mix(deep * (0.9 + 0.2 * n1), refl * color, fres);
        float dist = length(cameraPosition - vW); c = mix(c, fogColor, 1.0 - exp(-fogDensity * fogDensity * dist * dist));
        gl_FragColor = vec4(c, 1.0);
      }`,
  };
  const L = META.layers.river, src = new Float32Array(BIN, L.p, L.n * 3), pos = new Float32Array(L.n * 3);
  for (let i = 0; i < L.n; i++) { pos[i * 3] = src[i * 3]; pos[i * 3 + 1] = -src[i * 3 + 2]; pos[i * 3 + 2] = 0; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const water = new Reflector(geo, { shader, color: mix(P.text, P.lav, 0.3), textureWidth: Math.round(innerWidth * 0.5), textureHeight: Math.round(innerHeight * 0.5), clipBias: 0.003, multisample: 0 });
  water.rotation.x = -Math.PI / 2; water.position.y = META.water; CITY.add(water); live.water = water;
}
// the river's middle line (west to east) for the steamers, and the width there
const ELBE = META.elbe;
export function elbeAt(x) {
  let i = 0; while (i < ELBE.length - 2 && ELBE[i + 1][0] < x) i++;
  const a = ELBE[i], b = ELBE[i + 1], u = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0] || 1)));
  return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

// ---------------------------------------------------------------------------------------------- bridges
// Each on its line in the map. The deck rises in a gentle hump over the river (the streets meet it at y = 0).
// Augustusbrücke: Wilhelm Kreis's sandstone bridge of 1907–1910 on the site of the medieval one, nine segmental arches.
// Blaues Wunder (Loschwitzer Brücke, 1893): a stiffened suspension bridge of steel, 141.5 m between its pylons and no
// pier in the river, painted blue. Waldschlößchenbrücke (2013): a steel arch of 148 m that meets the deck in the middle.
// Albertbrücke and Marienbrücke: sandstone arches; the railway bridge beside the Marienbrücke too.
const BRIDGE_ROADS = [];
{
  // painted steel: riveted plates, rust running from the seams
  const rust = mix(P.maroon, P.peach, 0.35).lerp(P.s0, 0.4);
  const steel = boxMat({ color: mix(P.s1, P.o0, 0.5), rough: 0.6, metal: 0.5, bump: 0, tile: [1, 1], pat: 'paint', col2: rust });
  const blue = boxMat({ color: mix(P.blue, P.sky, 0.35).lerp(P.o1, 0.25), rough: 0.5, metal: 0.45, bump: 0, tile: [1, 1], pat: 'paint', col2: rust });
  const white = boxMat({ color: mix(P.text, P.o2, 0.25), rough: 0.45, metal: 0.4, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.peach, 0.3) });
  const road = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.5), roughness: 0.8 });
  const WY = META.water;
  for (const br of META.bridges) {
    const g = new THREE.Group(); g.position.set(br.x, 0, br.z); g.rotation.y = br.ang; CITY.add(g);
    const L = br.len, k = br.k, b = new Build();
    const W = { augustus: 18, blaueswunder: 12, waldschloesschen: 26, albert: 22, marien: 18, rail: 14 }[k] || 16;
    const rise = { augustus: 3.2, blaueswunder: 2.0, waldschloesschen: 2.6, albert: 2.8, marien: 2.6, rail: 0.8 }[k] ?? 2.2;
    const hump = (s) => 0.3 + rise * Math.sin(Math.PI * Math.min(1, Math.max(0, s / L)));
    BRIDGES[k] = { at: [br.x + Math.cos(br.ang) * L / 2, br.z - Math.sin(br.ang) * L / 2], ang: br.ang, len: L, name: br.name };
    if (k !== 'rail') BRIDGE_ROADS.push({ x: br.x, z: br.z, ang: br.ang, len: L, w: W, hump, tram: br.tram });
    // the deck: a strip of quads following the hump
    const N = Math.max(8, Math.round(L / 6)), deck = [], top = [];
    const thick = k === 'blaueswunder' || k === 'waldschloesschen' ? 1.4 : 1.8;
    for (let i = 0; i < N; i++) {
      const s0 = L * i / N, s1 = L * (i + 1) / N, y0 = hump(s0), y1 = hump(s1);
      const seg = new THREE.BoxGeometry(s1 - s0 + 0.05, thick, W); seg.translate((s0 + s1) / 2, -thick / 2, 0);
      const sh = new THREE.Matrix4().set(1, 0, 0, 0, (y1 - y0) / (s1 - s0), 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1); seg.applyMatrix4(sh); seg.translate(0, y0 - (y1 - y0) / (s1 - s0) * s0, 0);
      deck.push(seg);
      const tp = new THREE.BoxGeometry(s1 - s0 + 0.05, 0.06, W - 3); tp.translate((s0 + s1) / 2, 0.03, 0); tp.applyMatrix4(sh); tp.translate(0, y0 - (y1 - y0) / (s1 - s0) * s0, 0);
      top.push(tp);
      for (const sz of [-1, 1]) { const pr = new THREE.BoxGeometry(s1 - s0 + 0.05, 1.1, 0.4); pr.translate((s0 + s1) / 2, 0.55, sz * (W / 2 - 0.2)); pr.applyMatrix4(sh); pr.translate(0, y0 - (y1 - y0) / (s1 - s0) * s0, 0); deck.push(pr); }
    }
    const deckMat = k === 'blaueswunder' ? blue : k === 'waldschloesschen' ? white : k === 'rail' ? steel : sand;
    for (const d of deck) b.add(deckMat, d);
    for (const t of top) b.add(road, t);
    if (['augustus', 'albert', 'marien', 'rail', 'road'].includes(k)) {
      // sandstone arches: segmental, on piers with cutwaters
      const n = { augustus: 9, albert: 7, marien: 8, rail: 8 }[k] || 6, sp = (L - 20) / n;
      for (let i = 0; i <= n; i++) {
        const px = 10 + i * sp;
        b.box(sand, 4.2, hump(px) - thick - (WY - 3), W + 1.5, px, WY - 3, 0);
        for (const sz of [-1, 1]) { const c = new THREE.ConeGeometry(2.6, hump(px) - thick - WY + 3, 4, 1); c.rotateY(Math.PI / 4); c.scale(0.8, 1, 1.15); c.translate(0, (hump(px) - thick - WY + 3) / 2, 0); b.add(sand, c, px, WY - 3, sz * (W / 2 + 1.6)); }
        if (i === n) break;
        const x0 = px + 2.1, x1 = px + sp - 2.1, s = new THREE.Shape(), NN = 20;
        for (let j = 0; j <= NN; j++) { const u = j / NN, xx = x0 + (x1 - x0) * u, yy = WY + 0.4 + (hump(xx) - thick - WY - 1.6) * Math.pow(Math.sin(Math.PI * u), 0.55); j ? s.lineTo(xx, yy) : s.moveTo(xx, yy); }
        s.lineTo(x1, hump(x1) - thick + 0.1); s.lineTo(x0, hump(x0) - thick + 0.1); s.closePath();
        for (const sz of [-1, 1]) { const eg = new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: false, curveSegments: 4 }); eg.translate(0, 0, sz * (W / 2 - 0.6) - 0.6); b.add(sand, eg); }
      }
    }
    if (k === 'blaueswunder') {
      // pylons on the banks, the chains sagging between them and down to the anchorages, the stiffening truss under them
      const mid = L / 2, half = 141.5 / 2, side = 62, pH = 24, sag = 3.5;
      const xs = [mid - half - side, mid - half, mid + half, mid + half + side];
      const chainY = (x) => {
        if (x < xs[1]) return hump(x) + 1.2 + (pH - 1.2) * (x - xs[0]) / side;
        if (x > xs[2]) return hump(x) + 1.2 + (pH - 1.2) * (xs[3] - x) / side;
        const u = (x - xs[1]) / (xs[2] - xs[1]); return hump(x) + sag + (pH - sag) * (2 * u - 1) ** 2;
      };
      for (const px of [xs[1], xs[2]]) for (const sz of [-1, 1]) {
        b.box(blue, 1.6, pH + 2 - (WY - 2), 1.6, px, WY - 2, sz * (W / 2 + 0.4));
        b.box(blue, 1.2, 1.0, W + 1.6, px, hump(px) + pH - 1, 0);
        const cap = new THREE.ConeGeometry(1.3, 2.4, 4); cap.rotateY(Math.PI / 4); cap.translate(px, hump(px) + pH + 3.2, sz * (W / 2 + 0.4)); b.add(blue, cap);
      }
      for (const sz of [-1, 1]) {
        const z = sz * (W / 2 + 0.4);
        for (let x = xs[0]; x < xs[3]; x += 4) {
          const xa = Math.max(xs[0], x), xb = Math.min(xs[3], x + 4);
          if (xa < -40 || xb > L + 40) continue;
          strut(b, blue, V3(xa, chainY(xa), z), V3(xb, chainY(xb), z), 0.35);                 // the chain
          strut(b, blue, V3(xa, hump(xa) + 0.6, z), V3(xb, hump(xb) + 0.6, z), 0.3);          // the bottom chord
          if (Math.round(x / 4) % 2 === 0) strut(b, blue, V3(xa, hump(xa) + 0.6, z), V3(xb, chainY(xb), z), 0.12);   // the lattice
          else strut(b, blue, V3(xa, chainY(xa), z), V3(xb, hump(xb) + 0.6, z), 0.12);
          strut(b, blue, V3(xa, hump(xa) + 0.6, z), V3(xa, chainY(xa), z), 0.1);
        }
      }
      // the piers stand on the banks: a sandstone foot under each pylon
      // (up to the underside of the deck: a foot reaching higher stood across the roadway like a barrier)
      for (const px of [xs[1], xs[2]]) b.box(sand, 5, hump(px) - thick - 0.05 - (WY - 3), W + 5, px, WY - 3, 0);
    }
    if (k === 'waldschloesschen') {
      // the steel arch under the deck, meeting it in the middle; plain piers on the meadows
      const mid = L / 2, sp = 148, a0 = mid - sp / 2;
      for (const sz of [-1, 1]) for (let i = 0; i < 40; i++) {
        const u0 = i / 40, u1 = (i + 1) / 40, x0 = a0 + sp * u0, x1 = a0 + sp * u1;
        const y = (u) => WY + 1 + (hump(a0 + sp * u) - thick - WY - 1) * Math.sin(Math.PI * u) ** 0.6;
        strut(b, white, V3(x0, y(u0), sz * (W / 2 - 2.5)), V3(x1, y(u1), sz * (W / 2 - 2.5)), 0.9);
        if (i % 4 === 2) strut(b, white, V3(x0, y(u0), sz * (W / 2 - 2.5)), V3(x0, hump(x0) - thick, sz * (W / 2 - 2.5)), 0.25);
      }
      for (let x = 12; x < L - 10; x += 36) if (Math.abs(x - mid) > sp / 2 + 6) b.box(white, 2.2, hump(x) - thick - (WY - 3), W - 6, x, WY - 3, 0);
    }
    b.done(g, Math.hypot(br.x, br.z) < 2500);
  }
}

// ---------------------------------------------------------------------------------------------- trees
// every tree in the map (lindens and planes along the streets, the Großer Garten) and woods on the Loschwitz slopes
{
  const leaf = new THREE.MeshStandardMaterial({ color: mix(P.green, P.s0, 0.62), roughness: 1, flatShading: true });
  const trunkM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.o0, 0.3), roughness: 1 });
  leaf.onBeforeCompile = (sh) => {   // winter: bare crowns from December to March
    sh.uniforms.bare = live.bareU = { value: 0 };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float bare;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.11, 0.12), bare * 0.55);');
  };
  const near = [], far = [];
  for (const t of META.trees) (Math.hypot(t[0], t[1]) < 600 ? near : far).push(t);
  const crown1 = new THREE.IcosahedronGeometry(1, 1), crown0 = new THREE.IcosahedronGeometry(1, 0), trunk = new THREE.CylinderGeometry(0.22, 0.32, 1, 5); trunk.translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), rng = makeRng(31);
  for (const [list, crown, cast] of [[near, crown1, true], [far, crown0, false]]) {
    if (!list.length) continue;
    const cr = new THREE.InstancedMesh(crown, leaf, list.length), tr = new THREE.InstancedMesh(trunk, trunkM, list.length);
    list.forEach(([x, z, k], i) => {
      const h = 13 * k, r = 4.6 * k;
      q.setFromAxisAngle(s.set(0, 1, 0), rng() * 6); m4.compose(p.set(x, h * 0.62, z), q, s.set(r, r * 1.15, r)); cr.setMatrixAt(i, m4);
      m4.compose(p.set(x, 0, z), q, s.set(k, h * 0.55, k)); tr.setMatrixAt(i, m4);
    });
    cr.castShadow = tr.castShadow = cast; cr.receiveShadow = true; CITY.add(cr, tr);
  }
}

// ---------------------------------------------------------------------------------------------- the city beyond the map
const cityU = { night: { value: 0 } };
const cityMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.1 });
cityMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, cityU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN; varying float vSeed;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vSeed = instanceMatrix[3].x * 0.013 + instanceMatrix[3].z * 0.007;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vN; varying float vSeed; uniform float night; ${GLSL_NOISE}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 g = vec2(abs(vN.x) > abs(vN.z) ? vW.z : vW.x, vW.y) / vec2(3.2, 3.2);
        vec2 f = fract(g), id = floor(g), fw = fwidth(g);
        float aa = clamp(1.6 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
        float wx = smoothstep(0.25 - fw.x, 0.25 + fw.x, f.x) * (1.0 - smoothstep(0.8 - fw.x, 0.8 + fw.x, f.x));
        float wy = smoothstep(0.3 - fw.y, 0.3 + fw.y, f.y) * (1.0 - smoothstep(0.85 - fw.y, 0.85 + fw.y, f.y));
        float win = mix(0.3, wx * wy, aa) * step(0.5, 1.0 - abs(vN.y));
        float lit = mix(0.38, step(0.62, fract(sin(dot(id + vSeed, vec2(12.9898, 78.233))) * 43758.5453)), aa);
        diffuseColor.rgb *= 1.0 - 0.35 * win;
        totalEmissiveRadiance += mix(vec3(1.0, 0.82, 0.55), vec3(0.75, 0.8, 1.0), step(0.85, fract(id.x * 0.37 + vSeed))) * win * lit * night * 0.75; }`);
};
{
  const F = META.filler, bx = new THREE.BoxGeometry(1, 1, 1); bx.translate(0, 0.5, 0);
  const inst = new THREE.InstancedMesh(bx, cityMat, F.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), rng = makeRng(21);
  F.forEach(([x, z, w, d, h, ry], k) => {
    q.setFromAxisAngle(V3(0, 1, 0), ry); m4.compose(V3(x, 0, z), q, V3(w, h, d)); inst.setMatrixAt(k, m4);
    c.copy(mix(P.s1, P.o0, rng() * 0.6)).lerp(P.peach, rng() * 0.1); inst.setColorAt(k, c);
  });
  inst.receiveShadow = true; CITY.add(inst);
}

// ---------------------------------------------------------------------------------------------- a group on a landmark
function site(name, eastWest = true) {
  const L = LM[name]; if (!L) return null;
  let ax = L.ax || [1, 0], len = L.l, wid = L.w;
  if (eastWest && Math.abs(ax[0]) < Math.abs(ax[1])) { ax = [ax[1], -ax[0]]; [len, wid] = [wid, len]; }
  if (ax[0] < 0) ax = [-ax[0], -ax[1]];
  const g = new THREE.Group(); g.position.set(L.x, 0, L.z); g.rotation.y = Math.atan2(-ax[1], ax[0]); CITY.add(g);
  return { g, len, wid, L };
}
const mark = (id, name, ay, extra = {}) => { const L = LM[name]; if (L) SIGHTS[id] = { at: [L.x, L.z], h: L.h, pts: L.pts, ay, ...extra }; };

// ---------------------------------------------------------------------------------------------- the Frauenkirche
// George Bähr's church of 1726–1743, destroyed in 1945, rebuilt 1994–2005 with its old stones in place (the dark ones).
// Laid out on the map's outline (50.6 x 43.1 m): a square body with chamfered corners, 21.5 m from its middle to each
// face, the choir's apse to the east; the three other faces with a projecting centre (risalit) under a curved gable;
// pilasters, two tiers of tall arched windows, the main cornice at 24 m with a balustrade. On the chamfers the four
// stair towers in three stages with their cupolas (to 42 m). Over it all the "Steinerne Glocke": a bell of sandstone
// that flares out over the roof (with eight dormers), then rises round to the lantern at 57 m: a gallery, a ring of
// paired columns, its own curved helm, a slender stage, the onion and the gilded orb and cross at 91.24 m.
{
  const S = site('Frauenkirche');
  if (S) {
    const { g, len, wid } = S, b = new Build(), win = lit(mix(P.yellow, P.peach, 0.35), 0.8);
    const inner = new THREE.Group(); inner.position.x = -(len - wid) / 2; g.add(inner);
    const H = wid / 2, C = 7.5, TOP = 24, COR = 25.2;
    const oct = (h, c = C) => { const s = new THREE.Shape(); [[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]].forEach(([x, z], i) => (i ? s.lineTo(x, z) : s.moveTo(x, z))); s.closePath(); return s; };
    const extr = (shape, y0, y1) => { const e = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 6 }); e.rotateX(-Math.PI / 2); e.translate(0, y0, 0); return e; };
    // the body, its plinth, the main cornice and the balustrade round the roof
    b.add(sandOld, extr(oct(H), 0, TOP));
    b.add(sand, extr(oct(H + 0.45, C + 0.2), 0, 1.3));
    b.add(sand, extr(oct(H + 0.7, C + 0.3), TOP, COR));
    { const ring = oct(H + 0.3, C + 0.1); ring.holes.push(oct(H - 0.35, C - 0.15)); b.add(sand, extr(ring, COR, COR + 1.1)); }
    // a face: geometry built facing +x with its wall plane at x = H, turned to the face's bearing phi
    const onFace = (mat, geo, phi) => { geo.rotateY(-phi); b.add(mat, geo); };
    const arch = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, 0); return s; };
    const windowAt = (phi, x, u, y, w, h) => {
      const fr = new THREE.ShapeGeometry(arch(w + 0.7, h + 0.45), 6); fr.rotateY(Math.PI / 2); fr.translate(x + 0.08, y - 0.25, u); onFace(sand, fr, phi);
      const gl = new THREE.ShapeGeometry(arch(w, h), 6); gl.rotateY(Math.PI / 2); gl.translate(x + 0.16, y, u); onFace(win, gl, phi);
    };
    const pilaster = (phi, x, u, y0, y1, w = 1.1) => { const p = new THREE.BoxGeometry(0.45, y1 - y0, w); p.translate(x + 0.22, (y0 + y1) / 2, u); onFace(sand, p, phi); };
    for (const phi of [Math.PI, -Math.PI / 2, Math.PI / 2]) {           // west, north, south: the risalit in the middle
      const R = 1.0, RW = 13.5, x = H + R;
      const rb = new THREE.BoxGeometry(R, COR + 0.4, RW); rb.translate(H + R / 2, (COR + 0.4) / 2, 0); onFace(sandOld, rb, phi);
      const gab = new THREE.Shape(); gab.moveTo(-RW / 2 - 0.3, 0); gab.quadraticCurveTo(0, 5.2, RW / 2 + 0.3, 0); gab.closePath();
      const gg = new THREE.ExtrudeGeometry(gab, { depth: R + 0.4, bevelEnabled: false, curveSegments: 10 }); gg.rotateY(Math.PI / 2); gg.translate(H - 0.4, COR + 0.4, 0); onFace(sand, gg, phi);
      for (const u of [-RW / 2, RW / 2]) pilaster(phi, x, u, 1.3, COR);
      for (const u of [-H + C + 0.8, H - C - 0.8]) pilaster(phi, H, u, 1.3, TOP);
      // the portal under the middle window, the windows beside it, the upper tier
      const door = new THREE.ShapeGeometry(arch(3.4, 6.2), 6); door.rotateY(Math.PI / 2); door.translate(x + 0.16, 1.3, 0); onFace(M.dark, door, phi);
      const dfr = new THREE.ShapeGeometry(arch(4.6, 7.0), 6); dfr.rotateY(Math.PI / 2); dfr.translate(x + 0.08, 1.0, 0); onFace(sand, dfr, phi);
      windowAt(phi, x, 0, 10.2, 2.6, 6.5);
      for (const u of [-4.3, 4.3]) { windowAt(phi, x, u, 3.2, 2.3, 7.2); windowAt(phi, x, u, 13.6, 2.2, 6.2); }
      for (const u of [-10.4, 10.4]) { windowAt(phi, H, u, 3.2, 2.3, 7.2); windowAt(phi, H, u, 13.6, 2.2, 6.2); }
      for (const u of [-4.3, 0, 4.3]) windowAt(phi, x, u, 20.6, 1.4, 2.2);   // the small windows of the galleries' top
    }
    // the east: the apse of the choir, half a drum with its windows and a half dome, the face's windows beside it
    {
      const ra = 8.5, xa = H - 1;
      const ap = new THREE.CylinderGeometry(ra, ra, 21, 32, 1, false, 0, Math.PI); ap.translate(xa, 10.5, 0); b.add(sandOld, ap);
      const apc = new THREE.CylinderGeometry(ra + 0.5, ra + 0.5, 1.1, 32, 1, false, 0, Math.PI); apc.translate(xa, 21.5, 0); b.add(sand, apc);
      const apr = new THREE.SphereGeometry(ra + 0.3, 32, 8, Math.PI / 2, Math.PI, 0, Math.PI / 2); apr.scale(1, 0.4, 1); apr.translate(xa, 22, 0); b.add(sandDome, apr);
      for (const a of [0.45, Math.PI / 2, Math.PI - 0.45]) for (const [y, h] of [[3.2, 7.2], [12.6, 6]]) {
        const w = new THREE.ShapeGeometry(arch(2.2, h), 6); w.rotateY(Math.PI / 2); w.translate(0.12, 0, 0); w.rotateY(a - Math.PI / 2); w.translate(xa + Math.sin(a) * ra, y, Math.cos(a) * ra); b.add(win, w);
      }
      for (const u of [-11.6, 11.6]) { windowAt(0, H, u, 3.2, 2.2, 7.2); windowAt(0, H, u, 13.6, 2.1, 6.2); pilaster(0, H, u > 0 ? H - C - 0.8 : -H + C + 0.8, 1.3, TOP); }
    }
    // the stair towers on the chamfers
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = sx * (H - 4.95), z = sz * (H - 4.95);
      b.cyl(sandOld, 4.6, 4.6, COR, x, 0, z, 24);
      b.cyl(sand, 5.0, 5.0, 0.9, x, COR, z, 24);
      b.cyl(sandOld, 4.1, 4.1, 7.0, x, COR + 0.9, z, 24);
      b.cyl(sand, 4.5, 4.5, 0.7, x, COR + 7.9, z, 24);
      b.cyl(sand, 3.3, 3.3, 2.4, x, COR + 8.6, z, 20);
      b.lathe(sandDome, [[3.5, 0], [3.3, 0.8], [2.6, 2.0], [1.5, 2.9], [0.95, 3.2]], x, COR + 11, z, 20);
      b.cyl(sand, 0.9, 0.9, 1.8, x, COR + 14.2, z, 10);
      const capc = new THREE.ConeGeometry(1.05, 0.9, 10); capc.translate(x, COR + 16.45, z); b.add(sandDome, capc);
      const ball = new THREE.SphereGeometry(0.3, 8, 6); ball.translate(x, COR + 17.1, z); b.add(gold, ball);
      for (let k = 0; k < 4; k++) {   // windows on the middle stage, round the outer side
        const a = Math.atan2(sz, sx) + (k - 1.5) * 0.62, w = new THREE.ShapeGeometry(arch(1.2, 3.0), 6);
        w.rotateY(Math.PI / 2); w.translate(0.06, 0, 0); w.rotateY(-a); w.translate(x + Math.cos(a) * 4.1, COR + 2.6, z + Math.sin(a) * 4.1); b.add(win, w);
      }
    }
    // the stone bell: the flare over the roof, the round shoulder, up to the lantern
    const bell = [[20.2, 25.2], [19.0, 26.0], [17.2, 27.2], [15.6, 28.6], [14.4, 30.2], [13.6, 32.2], [13.2, 34.5], [13.05, 37], [12.95, 40], [12.7, 43],
      [12.2, 46], [11.3, 49], [10.0, 51.6], [8.3, 53.8], [6.6, 55.4], [5.9, 56.6]];
    b.add(sandDome, new THREE.LatheGeometry(bell.map(([r, y]) => new THREE.Vector2(r, y)), 64));
    for (let i = 0; i < 8; i++) {   // the dormers on the flare, between the towers
      const a = i * Math.PI / 4 + Math.PI / 8, x = Math.cos(a) * 15.6, z = Math.sin(a) * 15.6;
      const d = new THREE.BoxGeometry(2.6, 2.8, 2.4); d.translate(0, 1.4, 0); d.rotateY(-a); d.translate(x, 28.8, z); b.add(sand, d);
      const dr = new THREE.CylinderGeometry(1.3, 1.3, 2.4, 10, 1, false, 0, Math.PI); dr.rotateZ(Math.PI / 2); dr.rotateY(-a); dr.translate(x, 31.6, z); b.add(sandDome, dr);
      const w = new THREE.ShapeGeometry(arch(1.3, 2.0), 6); w.rotateY(Math.PI / 2); w.translate(1.25, 0, 0); w.rotateY(-a); w.translate(x, 29.2, z); b.add(win, w);
    }
    // the lantern
    b.cyl(sand, 6.3, 6.3, 1.0, 0, 56.6, 0, 32);
    for (let i = 0; i < 32; i++) { const a = i * Math.PI / 16; b.box(sand, 0.22, 0.9, 0.22, Math.cos(a) * 6.0, 57.6, Math.sin(a) * 6.0); }
    b.cyl(sand, 6.1, 6.1, 0.18, 0, 58.5, 0, 32);
    b.cyl(sandOld, 3.5, 3.5, 6.8, 0, 57.6, 0, 24);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      for (const da of [-0.11, 0.11]) b.cyl(sand, 0.36, 0.32, 6.8, Math.cos(a + da) * 4.9, 57.6, Math.sin(a + da) * 4.9, 8);
      const aw = a + Math.PI / 8, w = new THREE.ShapeGeometry(arch(1.5, 4.6), 6); w.rotateY(Math.PI / 2); w.translate(0.06, 0, 0); w.rotateY(-aw); w.translate(Math.cos(aw) * 3.5, 58.6, Math.sin(aw) * 3.5); b.add(win, w);
    }
    b.cyl(sand, 5.6, 5.6, 0.9, 0, 64.4, 0, 32);
    b.lathe(sandDome, [[5.3, 0], [5.0, 0.9], [4.1, 2.2], [3.1, 3.8], [2.6, 5.4], [2.45, 6.7]], 0, 65.3, 0, 32);
    b.cyl(sand, 2.3, 2.1, 6.2, 0, 72, 0, 16);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, w = new THREE.ShapeGeometry(arch(0.8, 2.2), 6); w.rotateY(Math.PI / 2); w.translate(0.05, 0, 0); w.rotateY(-a); w.translate(Math.cos(a) * 2.2, 74.4, Math.sin(a) * 2.2); b.add(win, w); }
    b.cyl(sand, 2.7, 2.7, 0.6, 0, 78.2, 0, 16);
    b.lathe(sandDome, [[2.5, 0], [3.0, 1.1], [2.85, 2.5], [1.8, 3.9], [0.6, 5.0], [0.18, 5.6]], 0, 78.8, 0, 24);
    b.cyl(gold, 0.18, 0.18, 0.9, 0, 84.4, 0, 8);
    const orb = new THREE.SphereGeometry(0.75, 16, 10); orb.translate(0, 85.9, 0); b.add(gold, orb);
    b.box(gold, 0.32, 4.6, 0.32, 0, 86.6, 0); b.box(gold, 2.2, 0.3, 0.3, 0, 89.3, 0);
    b.done(inner);
    mark('frauenkirche', 'Frauenkirche', 70);
  }
}

// ---------------------------------------------------------------------------------------------- the Yenidze
// Martin Hammitzsch's tobacco factory of 1909 for Hugo Zietz, dressed as a mosque: a coloured-glass dome that glows at night and the
// factory chimney as a minaret. The block from the map's outline, the dome over its middle.
{
  const S = site('Yenidze');
  if (S) {
    const { g, len, wid } = S, b = new Build(), H = 24;
    const brickY = boxMat({ map: tex('ashlar'), tile: [1.8, 1.4], color: mix(P.peach, P.text, 0.55).lerp(P.o1, 0.2), bump: 0.02 });
    const glassD = new THREE.MeshStandardMaterial({ color: mix(P.blue, P.teal, 0.4), roughness: 0.2, metalness: 0.4, emissive: mix(P.yellow, P.peach, 0.3), emissiveIntensity: 0 });
    glassD.userData.k = 1.4; live.windowMats.push(glassD);
    const win = lit(mix(P.yellow, P.peach, 0.4), 0.6);
    b.box(brickY, len - 1, H, wid - 1, 0, 0, 0);
    for (let x = -len / 2 + 3; x < len / 2 - 2; x += 3.6) for (let y = 3; y < H - 3; y += 4.2) for (const sz of [-1, 1]) { const w = new THREE.PlaneGeometry(1.5, 2.6); if (sz < 0) w.rotateY(Math.PI); b.add(win, w, x, y + 1.3, sz * (wid / 2 - 0.48)); }
    // battlements and the little corner domes
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { b.cyl(brickY, 2.4, 2.4, H + 5, sx * (len / 2 - 2.5), 0, sz * (wid / 2 - 2.5), 12); b.lathe(copper, [[2.6, 0], [2.8, 1], [2.2, 2.4], [0.9, 3.6], [0.05, 4.6]], sx * (len / 2 - 2.5), H + 5, sz * (wid / 2 - 2.5), 16); }
    for (let x = -len / 2; x < len / 2; x += 2.2) for (const sz of [-1, 1]) b.box(brickY, 1.1, 1.3, 0.6, x + 0.55, H, sz * (wid / 2 - 0.8));
    // the drum and the glass dome (to about 42 m), and the minaret chimney at the east end to 62 m
    b.cyl(brickY, 9.5, 9.5, 6, 0, H, 0, 24);
    b.lathe(glassD, [[9.2, 0], [9.6, 2], [9.0, 5], [7.4, 8.5], [5.0, 11], [2.4, 12.6], [0.6, 13.2], [0.05, 13.5]], 0, H + 6, 0, 32);
    const ribs = new Build(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; strut(ribs, gold, V3(Math.cos(a) * 9.65, H + 6, Math.sin(a) * 9.65), V3(Math.cos(a) * 5.05, H + 17, Math.sin(a) * 5.05), 0.12); strut(ribs, gold, V3(Math.cos(a) * 5.05, H + 17, Math.sin(a) * 5.05), V3(0, H + 19.5, 0), 0.1); } ribs.done(g, false);
    b.box(gold, 0.25, 3, 0.25, 0, H + 19.4, 0);
    const mx_ = len / 2 - 4;
    b.cyl(brickY, 2.8, 2.2, 54, mx_, 0, 0, 16); b.cyl(brickY, 3.2, 3.2, 0.9, mx_, 46, 0, 16); b.cyl(brickY, 1.9, 1.9, 4.5, mx_, 54, 0, 16);
    b.lathe(copper, [[2.0, 0], [2.3, 1], [1.6, 2.4], [0.5, 3.4], [0.05, 4]], mx_, 58.5, 0, 16);
    b.done(g);
    mark('yenidze', 'Yenidze', 50);
  }
}

// ---------------------------------------------------------------------------------------------- figures on the map's buildings
// The Rathausmann (Richard Guhr, 1910): a gilded Hercules of 4.9 m on the Rathaus tower, his hand stretched over the city.
// The Kronentor's crown (the Polish crown on four eagles) over its copper onion. The Kunstakademie's ribbed glass dome,
// the "lemon squeezer", with the Fama on top. The panther quadriga with Dionysus and Ariadne over the Semperoper's portal.
// The Goldener Reiter on the Neustädter Markt: August the Strong, gilded, riding towards Prague.
function figure(b, mat, x, y, z, h, arm = 0) {   // a standing figure, h tall, one arm raised by arm (radians)
  b.cyl(mat, h * 0.09, h * 0.12, h * 0.45, x, y, z, 8);                       // legs and robe
  b.cyl(mat, h * 0.11, h * 0.09, h * 0.3, x, y + h * 0.45, z, 8);             // body
  const hd = new THREE.SphereGeometry(h * 0.07, 8, 6); hd.translate(x, y + h * 0.82, z); b.add(mat, hd);
  const a = new THREE.CylinderGeometry(h * 0.025, h * 0.03, h * 0.38, 6); a.translate(0, h * 0.19, 0); a.rotateZ(-arm); a.translate(x + h * 0.1, y + h * 0.7, z); b.add(mat, a);
}
{
  const b = new Build();
  const RT = LM['Rathausturm'];
  if (RT) { figure(b, gold, RT.x, RT.h, RT.z, 4.9, 2.2); b.cyl(gold, 0.6, 0.6, 0.4, RT.x, RT.h - 0.2, RT.z, 12); mark('rathaus', 'Rathausturm', RT.h - 10, { name: 'Neues Rathaus' }); }
  const KT = LM['Kronentor'];
  if (KT) {
    const y = KT.h;
    b.lathe(copper, [[3.4, 0], [3.9, 1.2], [3.4, 2.8], [2.0, 4.2], [0.8, 5.2], [0.4, 6.2]], KT.x, y, KT.z, 20);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, e = new THREE.ConeGeometry(0.45, 1.6, 4); e.rotateZ(0.6); e.rotateY(-a); e.translate(KT.x + Math.cos(a) * 0.9, y + 6.6, KT.z + Math.sin(a) * 0.9); b.add(gold, e); }
    b.cyl(gold, 1.0, 1.25, 1.2, KT.x, y + 7.2, KT.z, 12); const crown = new THREE.SphereGeometry(1.05, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); crown.translate(KT.x, y + 8.4, KT.z); b.add(gold, crown);
    b.box(gold, 0.2, 1.2, 0.2, KT.x, y + 9.4, KT.z);
  }
  const KA = LM['Kunstakademie'];
  if (KA) {
    const glassK = new THREE.MeshStandardMaterial({ color: mix(P.text, P.blue, 0.3), roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.85 });
    // on the map's own dome part (dresden.py leaves it out): a cylinder to 13 m, the glass dome 14 m on it
    const ZP = LM['Zitronenpresse'], at = ZP ? [ZP.x, ZP.z] : [KA.x + KA.l * 0.35, KA.z];
    const y0 = 13, R = ZP ? Math.min(ZP.l, ZP.w) / 2 : 8.6, N = 12, prof = [];
    for (let i = 0; i <= 10; i++) { const u = i / 10; prof.push([R * (1 - u ** 1.6) * (1 - 0.1 * u), y0 + 14 * u]); }
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r), y)), N * 2);
    const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) { const a = Math.atan2(pos.getZ(i), pos.getX(i)), k = 1 + 0.08 * Math.cos(a * N); pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); }
    g.computeVertexNormals(); b.add(glassK, g, at[0], 0, at[1]);
    if (ZP) b.cyl(sand, R * 1.02, R * 1.02, y0, at[0], 0, at[1], 32);
    for (let i = 0; i < N; i++) { const a = i * Math.PI * 2 / N; for (let j = 0; j < 10; j++) { const [r0, y0_] = prof[j], [r1, y1] = prof[j + 1]; strut(b, iron, V3(at[0] + Math.cos(a) * r0 * 1.085, y0_, at[1] + Math.sin(a) * r0 * 1.085), V3(at[0] + Math.cos(a) * r1 * 1.085, y1, at[1] + Math.sin(a) * r1 * 1.085), 0.1); } }
    figure(b, gold, at[0], y0 + 14, at[1], 3.4, 2.6);
    SIGHTS.bruehl = { at, h: 30, ay: 34, pts: LM['Kunstakademie'].pts };
  }
  const SO = LM['Semperoper'];
  if (SO) {
    // the portal faces the Theaterplatz (east): the outline's easternmost point, set back onto the exedra's roof
    let e = SO.pts[0]; for (const p of SO.pts) if (p[0] > e[0]) e = p;
    // it crowns the portal: the highest roof within the first 25 m behind the front, at that roof's front edge
    const z = e[1] * 0.3 + SO.z * 0.7; let x = e[0] - 9, y = 0, x0 = null;   // (y is the roof under the plinth)
    for (let d = 1; d < 25; d += 0.5) { const h = roofAt(e[0] - d, z); if (h > y + 0.3) { y = h; x0 = e[0] - d; } }
    if (x0 !== null) { x = x0 - 3.2; y = roofAt(x, z); }
    // dark bronze, on a low plinth: the chariot with Dionysus and Ariadne, four panthers in front, standing on their legs
    const qb = boxMat({ color: mix(P.crust, P.teal, 0.22).lerp(P.s0, 0.3), rough: 0.5, metal: 0.4, bump: 0, pat: 'bronze', col2: mix(P.teal, P.green, 0.4).lerp(P.s1, 0.3) });
    b.box(sand, 8.5, 0.8, 5, x + 1.2, y, z); y += 0.8;
    b.box(qb, 2.6, 1.6, 2.6, x - 1, y, z);
    for (let i = 0; i < 4; i++) {
      const zz = z - 1.65 + i * 1.1;
      b.box(qb, 2.4, 0.75, 0.55, x + 2.4, y + 0.75, zz); b.box(qb, 0.55, 0.6, 0.45, x + 3.7, y + 1.2, zz);
      for (const lx of [1.4, 3.3]) b.box(qb, 0.22, 0.75, 0.3, x + lx, y, zz);
    }
    figure(b, qb, x - 1.2, y + 1.6, z - 0.5, 3.0, 1.2); figure(b, qb, x - 1.2, y + 1.6, z + 0.6, 2.8, 0.4);
    mark('semperoper', 'Semperoper', 45);
  }
  // the Goldener Reiter (Neustädter Markt): Vinache's model, driven in copper by Ludwig Wiedemann and fire-gilded,
  // 1732–1736. August the Strong as a Roman Caesar in scale armour, on a lion skin, the marshal's baton held low and
  // forward; the horse rears in a courbette on its lowered, bent hind legs, both forelegs folded, the long tail resting on
  // the slab as a third support. It faces north-east up the Hauptstraße (towards Poland), its back to the bridge.
  // Longuelune's sandstone pedestal (completed by Lipsius in 1884/85): plinth, a body with S-volutes at the corners and
  // the gilt Latin inscriptions on the long sides, the AR cipher under a crown at the rear end, a heavy cornice and the
  // slab; three steps round it, domed bollards on the island. Heights from photos: steps 0.45 m, pedestal 4.1 m,
  // statue 3.2 m. The pedestal's plan and axis from the map (4.65 × 2.77 m, 33°).
  {
    const x = (13.741308 - META.origin[1]) * Math.cos(META.origin[0] * Math.PI / 180) * 111320, z = -(51.058112 - META.origin[0]) * 110540;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = Math.atan2(Math.cos(33 * Math.PI / 180), Math.sin(33 * Math.PI / 180)); CITY.add(g);
    const rb = new Build(), stoneR = sandMat(0.96, [2.2, 2.2]), stepR = sandMat(0.35, [2.2, 2.2]);
    const au = boxMat({ color: mix(P.yellow, P.peach, 0.12).lerp(P.text, 0.15), metal: 0.8, rough: 0.22, bump: 0, pat: 'gilt', col2: mix(P.peach, P.yellow, 0.4).lerp(P.s0, 0.3), emissive: mix(P.yellow, P.peach, 0.3).multiplyScalar(0.12) });
    STONES.push(stoneR, stepR, au);                                   // floodlit at night
    // the platform: three steps
    for (let i = 0; i < 3; i++) rb.box(stepR, 8.5 - i * 0.7, 0.15, 6.5 - i * 0.7, 0, i * 0.15, 0);
    // the pedestal
    const Y0 = 0.45;
    rb.box(stoneR, 4.95, 0.95, 3.05, 0, Y0, 0); rb.box(stoneR, 4.8, 0.12, 2.9, 0, Y0 + 0.95, 0);
    rb.box(stoneR, 4.65, 2.35, 2.77, 0, Y0 + 1.07, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {                   // the corner volutes, an S on each face
      for (const [yy, rr] of [[1.32, 0.2], [3.02, 0.14]]) {                // the scrolls at the foot and the head of each console
        const s = new THREE.CylinderGeometry(rr, rr, 0.34, 14); s.rotateZ(Math.PI / 2); s.rotateY(Math.PI / 4); s.translate(sx * 2.36, Y0 + yy, sz * 1.42); rb.add(stoneR, s);
      }
      rb.box(stoneR, 0.3, 1.5, 0.3, sx * 2.3, Y0 + 1.5, sz * 1.36);
      const mask = new THREE.SphereGeometry(0.17, 10, 8); mask.scale(1, 1.1, 1); mask.translate(sx * 2.36, Y0 + 3.22, sz * 1.42); rb.add(stoneR, mask);   // the lion masks
    }
    rb.box(stoneR, 4.85, 0.15, 2.95, 0, Y0 + 3.42, 0);                      // the cornice, stepping out
    rb.box(stoneR, 5.05, 0.3, 3.15, 0, Y0 + 3.57, 0);
    rb.box(stoneR, 4.4, 0.4, 2.5, 0, Y0 + 3.87, 0);                         // the slab the horse stands on
    for (const sz of [-1, 1]) {                                             // the oval cartouches on the long sides
      const c = new THREE.CylinderGeometry(0.62, 0.62, 0.1, 28); c.rotateX(Math.PI / 2); c.scale(1.45, 1, 1); c.translate(0, Y0 + 2.25, sz * 1.42); rb.add(stoneR, c);
    }
    for (const sx of [-1, 1]) {                                             // the crowned cartouches on the ends
      const c = new THREE.CylinderGeometry(0.5, 0.5, 0.1, 24); c.rotateZ(Math.PI / 2); c.scale(1, 1.25, 1); c.translate(sx * 2.37, Y0 + 2.2, 0); rb.add(stoneR, c);
      const cr = new THREE.CylinderGeometry(0.3, 0.24, 0.22, 12, 1, true); cr.translate(sx * 2.42, Y0 + 2.95, 0); rb.add(au, cr);
      for (let k = 0; k < 5; k++) { const p = new THREE.SphereGeometry(0.05, 6, 4); p.translate(sx * 2.42, Y0 + 3.1, -0.2 + k * 0.1); rb.add(au, p); }
      for (const a of [0.6, 2.5]) { const br = new THREE.TorusGeometry(0.62, 0.035, 5, 16, 1.6); br.rotateY(Math.PI / 2); br.rotateX(a); br.translate(sx * 2.42, Y0 + 2.15, 0); rb.add(au, br); }   // laurel and palm
    }
    // the gilt inscriptions, drawn on canvas
    const insc = (lines, w, h, size) => {
      const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(1024 * h / w); const c = cv.getContext('2d');
      c.fillStyle = '#2a2622'; c.fillRect(0, 0, cv.width, cv.height);
      c.fillStyle = '#e8c46a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${size}px Georgia, serif`;
      lines.forEach((l, i) => c.fillText(l, cv.width / 2, cv.height / 2 + (i - (lines.length - 1) / 2) * size * 1.3));
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.2, emissive: new THREE.Color(1, 0.9, 0.7), emissiveMap: t, emissiveIntensity: 0 });
      m.userData.k = 0.35; live.windowMats.push(m); return m;
    };
    const main = insc(['FRID. AVGVSTVS I.', 'DVX SAXONIAE S.R.I. PRINCEPS', 'ELECTOR ARCHIMARESCHALCVS', 'IDEMQVE REX POLONIAE', 'AVGVSTVS II.'], 1.5, 0.95, 50);
    const donor = insc(['FRID. AVGVSTI II.', 'PATRI ET ANTECESSORI', 'POSVIT', 'A.D. MDCCXXXVI'], 1.5, 0.95, 60);
    const cipher = insc(['AR'], 0.62, 0.8, 380);
    for (const [m, sz] of [[main, 1], [donor, -1]]) {
      const pl = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), m); pl.scale.set(1.5, 0.95, 1); pl.position.set(0, Y0 + 2.25, sz * 1.476); if (sz < 0) pl.rotation.y = Math.PI; g.add(pl);
    }
    { const pl = new THREE.Mesh(new THREE.CircleGeometry(0.4, 28), cipher); pl.scale.set(1, 1.2, 1); pl.position.set(-2.426, Y0 + 2.2, 0); pl.rotation.y = -Math.PI / 2; g.add(pl); }
    // the bollards round the island
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2, bx = Math.cos(a) * 6.4, bz = Math.sin(a) * 5.2;
      rb.cyl(stepR, 0.19, 0.17, 0.7, bx, 0, bz, 10); const d = new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); d.translate(bx, 0.7, bz); rb.add(stepR, d);
    }
    // ---- the statue, on the slab (y = TOP); x forward, z to the horse's left
    const TOP = Y0 + 4.27, P3 = (px, py, pz) => V3(px, TOP + py, pz);
    const ell = (cx, cy, cz, rx, ry, rz, tilt = 0, mat = au) => { const s = new THREE.SphereGeometry(1, 22, 14); s.scale(rx, ry, rz); s.rotateZ(tilt); s.translate(cx, TOP + cy, cz); rb.add(mat, s); };
    const joint = (p, r) => { const s = new THREE.SphereGeometry(r, 10, 8); s.translate(p.x, p.y, p.z); rb.add(au, s); };
    // a limb or a strand through points [x, y, z, r]: tapered segments with a ball at each joint
    const chain = (pts) => { for (let i = 0; i < pts.length; i++) { const p = P3(pts[i][0], pts[i][1], pts[i][2]); if (i) { const q = pts[i - 1]; strut(rb, au, P3(q[0], q[1], q[2]), p, q[3], pts[i][3], 10); } joint(p, pts[i][3]); } };
    // a quadratic curve sampled into a chain, the radius running r0 -> rm -> r1
    const curve = (a, c, e, r0, rm, r1, n = 8, wob = 0) => {
      const pts = []; for (let i = 0; i <= n; i++) { const u = i / n, w = (1 - u) * (1 - u), v = 2 * u * (1 - u), s = u * u;
        const r = u < 0.5 ? r0 + (rm - r0) * u * 2 : rm + (r1 - rm) * (u - 0.5) * 2;
        pts.push([w * a[0] + v * c[0] + s * e[0], w * a[1] + v * c[1] + s * e[1], w * a[2] + v * c[2] + s * e[2] + wob * Math.sin(u * 9), r]); }
      chain(pts);
    };
    const T = 18 * Math.PI / 180;
    // the horse: barrel tilted up to the front, the lowered hindquarters, the deep chest
    ell(0.02, 1.12, 0, 0.98, 0.44, 0.38, T);
    ell(-0.76, 0.93, 0, 0.5, 0.48, 0.42, T * 0.6);
    ell(0.82, 1.38, 0, 0.42, 0.5, 0.37, T * 1.5);
    // the neck, arched and nearly upright, the head tucked in, nose down and forward
    for (let i = 0; i <= 9; i++) {                                             // deep and flat-sided, thinning to the poll
      const u = i / 9, w = (1 - u) * (1 - u), v = 2 * u * (1 - u), q = u * u, r = 0.38 - 0.2 * u;
      ell(w * 0.74 + v * 0.98 + q * 1.28, w * 1.5 + v * 2.36 + q * 2.6, 0, r, r * 1.15, r * 0.66, -0.4 + 0.9 * u);
    }
    chain([[1.3, 2.58, 0, 0.17], [1.42, 2.3, 0, 0.14], [1.52, 2.06, 0, 0.11]]);
    ell(1.38, 2.36, 0, 0.13, 0.26, 0.16, -0.35);                                // cheek and jaw
    for (const sz of [-1, 1]) { const e = new THREE.ConeGeometry(0.05, 0.2, 6); e.rotateZ(-0.35); e.translate(1.3, TOP + 2.76, sz * 0.08); rb.add(au, e); }   // the ears, pricked
    for (let i = 0; i < 9; i++) {                                               // the mane, falling to the right
      const u = i / 8, mx_ = 0.74 + u * 0.5, my = 1.68 + u * 0.92 - u * u * 0.1;
      const m = new THREE.SphereGeometry(1, 10, 8); m.scale(0.13, 0.2, 0.06); m.rotateZ(0.6 - u * 0.5); m.rotateX(0.35 + 0.15 * Math.sin(i * 1.7)); m.translate(mx_ - 0.16, TOP + my + 0.06, -0.17); rb.add(au, m);
    }
    // the forelegs, folded high: the left one higher, its knee level with the chest
    chain([[0.9, 1.2, 0.2, 0.15], [1.36, 1.42, 0.22, 0.1], [1.22, 1.0, 0.22, 0.07], [1.32, 0.93, 0.22, 0.085]]);
    chain([[0.88, 1.1, -0.2, 0.15], [1.32, 1.24, -0.22, 0.1], [1.16, 0.9, -0.22, 0.07], [1.27, 0.84, -0.22, 0.085]]);
    // the hind legs, bent deep under the body, the hooves on the slab
    for (const sz of [-1, 1]) chain([[-0.72, 0.95, sz * 0.24, 0.24], [-0.34, 0.62, sz * 0.26, 0.15], [-0.72, 0.34, sz * 0.26, 0.09], [-0.46, 0.1, sz * 0.26, 0.07], [-0.32, 0.05, sz * 0.26, 0.09]]);
    // the tail, long and wavy, resting on the slab behind
    curve([-1.12, 1.05, 0], [-1.75, 0.8, 0.05], [-1.78, 0.06, 0], 0.12, 0.2, 0.15, 12, 0.06);
    ell(-0.45, 0.62, 0.25, 0.2, 0.26, 0.12, 0.6); ell(-0.45, 0.62, -0.25, 0.2, 0.26, 0.12, 0.6);   // the gaskins
    // the lion skin over the back, its paws hanging down the flanks
    ell(0.12, 1.5, 0, 0.5, 0.08, 0.42, T);
    for (const sz of [-1, 1]) for (const dx of [-0.25, 0.3]) chain([[0.12 + dx, 1.45, sz * 0.4, 0.06], [0.1 + dx, 1.12, sz * 0.43, 0.05]]);
    // the rider: upright, leaning back a little, chin raised
    ell(0.16, 1.82, 0, 0.26, 0.24, 0.3);                                         // hips
    ell(0.12, 2.25, 0, 0.21, 0.45, 0.27, 0.08);                                  // the cuirass
    { const sk = new THREE.CylinderGeometry(0.28, 0.4, 0.34, 16, 1, true); sk.translate(0.17, TOP + 1.78, 0); rb.add(au, sk); }   // the pteruges
    for (const sz of [-1, 1]) { const sp = new THREE.CylinderGeometry(0.1, 0.17, 0.2, 10, 1, true); sp.rotateX(sz * 0.4); sp.translate(0.1, TOP + 2.55, sz * 0.31); rb.add(au, sp); }
    chain([[0.11, 2.62, 0, 0.09], [0.12, 2.78, 0, 0.075]]);                     // the neck
    ell(0.14, 2.9, 0, 0.12, 0.14, 0.11);                                         // the head
    ell(0.26, 2.89, 0, 0.03, 0.05, 0.025);                                       // the nose
    ell(0.08, 2.86, 0, 0.14, 0.2, 0.15);                                         // the curls down to the shoulders
    for (const sz of [-1, 1]) chain([[0.18, 1.74, sz * 0.2, 0.13], [0.5, 1.48, sz * 0.4, 0.1], [0.34, 1.0, sz * 0.42, 0.07], [0.44, 0.94, sz * 0.42, 0.06]]);   // the legs, astride
    // the right arm, low and forward, with the baton; the left at the withers with the reins
    chain([[0.1, 2.58, -0.32, 0.085], [0.2, 2.2, -0.38, 0.07], [0.5, 2.06, -0.3, 0.06]]);
    strut(rb, au, P3(0.3, 2.02, -0.3), P3(0.95, 2.16, -0.3), 0.045, 0.045, 10);
    chain([[0.1, 2.58, 0.32, 0.085], [0.24, 2.2, 0.38, 0.07], [0.62, 2.02, 0.18, 0.06]]);
    for (const sz of [-1, 1]) strut(rb, au, P3(0.62, 2.02, 0.18), P3(1.48, 2.12, sz * 0.12), 0.012, 0.012, 4);
    chain([[0.12, 1.72, 0.32, 0.035], [-0.02, 1.85, 0.34, 0.04]]);              // the sword's hilt (its scabbard is being repaired)
    rb.done(g);
    SIGHTS.reiter = { at: [x, z], h: 8, ay: 8.6, pts: null };
  }
  b.done(CITY);
}
// the old town's buildings outlined in the HUD and seen by the camera, straight from the map
// the Hofkirche's tower (Chiaveri, 1739–1755; 86 m). Measured off the section and plans of the 1904 restoration report
// (Zentralblatt der Bauverwaltung, 11 June 1904): an oval that turns round and then into a square of columns as it
// rises, its stages ever smaller and more open. Over the closed front (to 33 m, a balustrade with statues) an open
// oval bell storey of paired columns (33–48 m), a closed drum with the gilt D.O.M. inscription in a ring of eight
// saints (48–55.5 m), an open stage of slender columns round the spiral stair (55.5–62.5 m), entablature and attic with
// copper urns (to 68.5 m), a bell-shaped base, the copper onion, the needle, the gilt ball and cross. The stone is
// almost black with patina, with light replacement stones; the copper is green.
{
  const tb = new Build(), cx = -259, cz = -199, ang = Math.atan2(-(-180 + 199), -297 + 259);   // long axis along the church
  const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = ang; CITY.add(g);
  const dark = sandMat(0.82), win = lit(mix(P.yellow, P.peach, 0.35), 0.6);
  const oval = (mat, rx, rz, y0, h, seg = 32) => { const c = new THREE.CylinderGeometry(rz, rz, h, seg); c.scale(rx / rz, 1, 1); c.translate(0, y0 + h / 2, 0); tb.add(mat, c); };
  const ringOf = (n, rx, rz, fn, off = 0) => { for (let i = 0; i < n; i++) { const a = off + i * Math.PI * 2 / n; fn(Math.cos(a) * rx, Math.sin(a) * rz, a); } };
  // A: the front's top storey and its platform with the balustrade and statues
  oval(dark, 9, 7.2, 14, 18.3); oval(dark, 9.5, 7.7, 32.3, 1.0);
  ringOf(40, 9.2, 7.4, (x, z) => tb.box(dark, 0.3, 1.1, 0.3, x, 33.3, z)); oval(dark, 9.3, 7.5, 34.4, 0.25);
  ringOf(8, 8.6, 6.9, (x, z) => figure(tb, dark, x, 34.4, z, 3.3, 0.3), Math.PI / 8);
  for (const s of [-1, 1]) { const w = new THREE.PlaneGeometry(3.2, 7); w.translate(0, 0, 0); w.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2); w.translate(s * 9.05, 25, 0); tb.add(win, w); }
  // B: the open bell storey: a core of piers, paired columns round it, the entablature
  oval(dark, 3.8, 3.0, 33.3, 14.7, 16);
  ringOf(8, 6.3, 5.0, (x, z, a) => {
    for (const d of [-0.07, 0.07]) { const xx = Math.cos(a + d) * 6.3, zz = Math.sin(a + d) * 5.0; tb.box(dark, 1.2, 3.2, 1.2, xx, 33.3, zz); tb.cyl(dark, 0.5, 0.42, 9, xx, 36.5, zz, 10); tb.box(dark, 1.1, 0.6, 1.1, xx, 45.5, zz); }
    tb.box(dark, 0.9, 12, 2.2, Math.cos(a) * 5.2, 33.3, Math.sin(a) * 4.1, -a);   // the pier behind them
  }, Math.PI / 8);
  oval(dark, 7.3, 6.0, 46.1, 1.9); oval(dark, 7.6, 6.3, 47.6, 0.6);
  // C: the closed drum with its inscription, on a platform with a balustrade and the eight saints
  ringOf(32, 6.5, 5.3, (x, z) => tb.box(dark, 0.28, 1.0, 0.28, x, 48.2, z)); oval(dark, 6.6, 5.4, 49.2, 0.2);
  tb.cyl(dark, 4.6, 4.5, 7.3, 0, 48.2, 0, 32);
  { const band = new THREE.CylinderGeometry(4.56, 4.56, 0.7, 32, 1, true, -0.9, 1.8); band.translate(0, 53.2, 0); tb.add(gold, band); }
  ringOf(8, 5.6, 5.0, (x, z) => figure(tb, dark, x, 49.4, z, 2.8, 0.25), Math.PI / 8);
  tb.cyl(dark, 4.9, 4.9, 0.6, 0, 55.2, 0, 32);
  // D: the open stage: the spiral stair in its square core, slender columns round it
  tb.cyl(dark, 1.7, 1.7, 6.8, 0, 55.8, 0, 4);
  ringOf(8, 3.0, 3.0, (x, z) => { tb.cyl(dark, 0.26, 0.22, 5.8, x, 55.9, z, 8); tb.box(dark, 0.6, 0.8, 0.6, x, 61.7, z); }, Math.PI / 8);
  // E: the entablature (a square with concave sides), the attic with its oculi and the copper urns
  tb.cyl(dark, 3.6, 4.05, 2.0, 0, 62.5, 0, 8); tb.cyl(dark, 3.2, 3.2, 4.0, 0, 64.5, 0, 8);
  ringOf(4, 2.9, 2.9, (x, z, a) => { const o = new THREE.CircleGeometry(0.5, 12); o.rotateY(Math.PI / 2 - a); o.translate(x * 1.12, 66.6, z * 1.12); tb.add(win, o); }, Math.PI / 8);
  ringOf(4, 3.5, 3.5, (x, z) => tb.lathe(copper, [[0.35, 0], [0.55, 0.6], [0.4, 1.4], [0.5, 1.9], [0.1, 3.0]], x, 67.5, z, 10), Math.PI / 4);
  // the top: the bell-shaped base, the onion with its ribs, the needle, the ball and the cross
  tb.lathe(dark, [[2.75, 0], [2.6, 0.8], [2.35, 2.0], [2.3, 3.5]], 0, 68.5, 0, 24);
  tb.cyl(copper, 2.45, 2.45, 0.35, 0, 71.9, 0, 24);
  tb.lathe(copper, [[2.1, 0], [2.35, 1.0], [2.3, 1.8], [1.8, 3.0], [1.0, 4.2], [0.55, 5.2], [0.5, 5.7]], 0, 72.2, 0, 24);
  // its ribs: a second, eight-sided skin a touch proud of the round one
  tb.lathe(copper, [[2.15, 0], [2.42, 1.0], [2.37, 1.8], [1.86, 3.0], [1.04, 4.2], [0.5, 5.3]], 0, 72.2, 0, 8);
  tb.lathe(copper, [[1.25, 0], [0.7, 0.8], [0.55, 2.4], [0.75, 3.4], [0.5, 4.2], [0.3, 4.7]], 0, 77.7, 0, 16);
  const ball = new THREE.SphereGeometry(0.66, 16, 10); ball.translate(0, 83.1, 0); tb.add(gold, ball);
  tb.box(gold, 0.22, 2.2, 0.22, 0, 83.8, 0); tb.box(gold, 1.0, 0.2, 0.2, 0, 85.1, 0);
  tb.done(g);
}
mark('hofkirche', 'Hofkirche', 75); mark('schloss', 'Hausmannsturm', 85); mark('zwinger', 'Zwinger', 30); mark('kreuzkirche', 'Kreuzkirche', 80);
mark('albertinum', 'Albertinum', 35); mark('japanisch', 'Japanisches Palais', 30); mark('lingner', 'Lingnerschloss', 35); mark('manufaktur', 'Gläserne Manufaktur', 30);
if (LM['Residenzschloss']) SIGHTS.schloss = { ...(SIGHTS.schloss || {}), pts: LM['Residenzschloss'].pts, at: SIGHTS.schloss ? SIGHTS.schloss.at : [LM['Residenzschloss'].x, LM['Residenzschloss'].z], ay: 85 };

// ---------------------------------------------------------------------------------------------- the Fürstenzug
// 102 m of Meissen porcelain on the outer wall of the Langer Gang (Augustusstraße): about 23,000 tiles after Wilhelm
// Walther's sgraffito of 1876, the procession of the house of Wettin on horseback. Painted here on a canvas: tile joints,
// the frieze of riders, a frame and the inscription band.
{
  const LG = LM['Langer Gang'];
  if (LG) {
    // the wall: the longest edge of the outline that faces north
    const pts = LG.pts, n = pts.length; let best = null;
    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n], L = Math.hypot(bx - ax, bz - az); if (L < 40) continue;
      let nx = (bz - az) / L, nz = -(bx - ax) / L; const [cx, cz] = cen(pts); if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      if (nz < -0.5 && (!best || L > best.L)) best = { ax, az, bx, bz, L, nx, nz };
    }
    if (best) {
      const cv = document.createElement('canvas'); cv.width = 4096; cv.height = 512; const c = cv.getContext('2d'), rnd = makeRng(1123);
      c.fillStyle = '#e9e3d6'; c.fillRect(0, 0, 4096, 512);
      c.strokeStyle = '#5a4a3c'; c.lineWidth = 10; c.strokeRect(14, 30, 4068, 400);
      c.fillStyle = '#5a4a3c'; c.fillRect(14, 440, 4068, 50);
      c.fillStyle = '#e9e3d6'; c.font = '600 34px Georgia, serif'; c.textAlign = 'center'; c.fillText('KONRAD · OTTO · ALBRECHT · FRIEDRICH · ERNST · MORITZ · AUGUST · JOHANN GEORG · FRIEDRICH AUGUST · ANTON · JOHANN · ALBERT · GEORG', 2048, 478);
      for (let i = 0; i < 34; i++) {
        const x = 90 + i * 118 + rnd() * 20, y = 400, foot = rnd() < 0.15;
        c.fillStyle = `rgba(70,55,42,${0.8 + rnd() * 0.2})`; c.strokeStyle = c.fillStyle; c.lineWidth = 7;
        if (!foot) {
          c.beginPath(); c.ellipse(x, y - 140, 52, 34, 0, 0, 7); c.fill();                       // the horse's body
          c.beginPath(); c.moveTo(x + 40, y - 160); c.quadraticCurveTo(x + 70, y - 220, x + 84, y - 230); c.lineTo(x + 96, y - 210); c.quadraticCurveTo(x + 70, y - 180, x + 52, y - 140); c.fill();   // neck and head
          for (const dx of [-38, -22, 26, 42]) { c.beginPath(); c.moveTo(x + dx, y - 120); c.lineTo(x + dx + (rnd() - 0.5) * 18, y - 20); c.stroke(); }
          c.beginPath(); c.moveTo(x - 50, y - 150); c.quadraticCurveTo(x - 80, y - 120, x - 70, y - 70); c.stroke();   // the tail
          c.beginPath(); c.ellipse(x - 4, y - 210, 15, 38, 0, 0, 7); c.fill();                   // the rider
          c.beginPath(); c.arc(x - 2, y - 262, 14, 0, 7); c.fill();
          if (rnd() < 0.5) { c.beginPath(); c.moveTo(x + 6, y - 250); c.lineTo(x + 20, y - 330); c.stroke(); }   // a banner or a sword
        } else {
          c.beginPath(); c.ellipse(x, y - 110, 18, 70, 0, 0, 7); c.fill(); c.beginPath(); c.arc(x, y - 196, 16, 0, 7); c.fill();
          c.beginPath(); c.moveTo(x - 10, y - 40); c.lineTo(x - 14, y); c.moveTo(x + 10, y - 40); c.lineTo(x + 14, y); c.stroke();
        }
      }
      c.strokeStyle = 'rgba(90,80,70,0.35)'; c.lineWidth = 1;                                   // the tile joints, 20.5 cm
      for (let x = 0; x < 4096; x += 8.2) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke(); }
      for (let y = 0; y < 512; y += 8.2) { c.beginPath(); c.moveTo(0, y); c.lineTo(4096, y); c.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.05, emissive: new THREE.Color(1, 0.92, 0.8), emissiveMap: t, emissiveIntensity: 0 });
      mat.userData.k = 0.25; live.windowMats.push(mat);
      const Lm = Math.min(102, best.L - 2), ux = (best.bx - best.ax) / best.L, uz = (best.bz - best.az) / best.L, mx_ = (best.ax + best.bx) / 2, mz = (best.az + best.bz) / 2;
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(Lm, 10.2), mat);
      pl.position.set(mx_ + best.nx * 0.25, 1.2 + 5.1, mz + best.nz * 0.25); pl.rotation.y = Math.atan2(best.nx, best.nz);
      // read from west to east along the wall (the procession rides towards the Schloss)
      if (ux < 0) pl.scale.x = -1;
      CITY.add(pl);
      SIGHTS.fuerstenzug = { at: [mx_ + best.nx * 2, mz + best.nz * 2], h: 12, ay: 8, wall: { mx: mx_, mz, nx: best.nx, nz: best.nz, len: Lm, ux, uz } };
    }
  }
}

// ---------------------------------------------------------------------------------------------- the Striezelmarkt
// Germany's oldest documented Christmas market (since 1434) on the Altmarkt, from the Wednesday before the first Sunday
// of Advent to Christmas Eve: rows of stalls, a Christmas tree and the Erzgebirge step pyramid of 14.62 m, turning with
// its candles. The whole market is only there in its season (checked against the clock every minute).
const ALTMARKT = [(13.73830 - META.origin[1]) * Math.cos(META.origin[0] * Math.PI / 180) * 111320, -(51.04965 - META.origin[0]) * 110540];   // the square's middle
export function marketSeason(ms) {
  const d = new Date(ms + 36e5), y = d.getUTCFullYear(), dec24 = Date.UTC(y, 11, 24);
  const wd = new Date(dec24).getUTCDay(), adv4 = dec24 - (wd === 0 ? 7 : wd) * 864e5 + (wd === 0 ? 7 * 864e5 : 0);   // the fourth Sunday of Advent
  const open = adv4 - 21 * 864e5 - 4 * 864e5;   // the Wednesday before the first Sunday of Advent
  const day = Date.UTC(y, d.getUTCMonth(), d.getUTCDate());
  return { on: day >= open && day <= dec24, open: new Date(open), close: new Date(dec24), y };
}
{
  const g = new THREE.Group(); g.position.set(ALTMARKT[0], 0, ALTMARKT[1]); CITY.add(g);
  const b = new Build(), wood = boxMat({ color: mix(P.peach, P.s1, 0.55), rough: 0.9, bump: 0, tile: [1, 1], pat: 'wood' }), roofM = boxMat({ color: mix(P.maroon, P.s1, 0.45), rough: 0.8, bump: 0 });
  const glow = lit(mix(P.yellow, P.peach, 0.35), 1.4), rng = makeRng(77);
  // no stall on a street or a track: the square's edges are roads, and trams cross its north side
  const segs = [];
  for (const c of [...META.routes.map((r) => r.c), ...META.trams]) for (let i = 1; i < c.length; i++) {
    const [ax, az] = c[i - 1], [bx, bz] = c[i];
    if (Math.min(ax, bx) - 80 < ALTMARKT[0] && Math.max(ax, bx) + 80 > ALTMARKT[0] && Math.min(az, bz) - 80 < ALTMARKT[1] && Math.max(az, bz) + 80 > ALTMARKT[1]) segs.push([ax - ALTMARKT[0], az - ALTMARKT[1], bx - ALTMARKT[0], bz - ALTMARKT[1]]);
  }
  const clear = (x, z, r) => segs.every(([ax, az, bx, bz]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) > r;
  });
  for (let r = -2; r <= 2; r++) for (let i = -4; i <= 4; i++) {
    if (Math.abs(i) <= 1 && Math.abs(r) <= 1) continue;
    const x = i * 9 + (rng() - 0.5), z = r * 16;
    if (!clear(x, z, 7)) continue;
    b.box(wood, 7, 2.6, 3.6, x, 0, z); b.box(glow, 6.4, 1.2, 0.1, x, 1.0, z + 1.85 * (r >= 0 ? -1 : 1));
    const rf = new THREE.CylinderGeometry(0.01, 4.4, 1.8, 4, 1); rf.rotateY(Math.PI / 4); rf.scale(1.15, 1, 0.62); rf.translate(x, 3.5, z); b.add(roofM, rf);
  }
  // the step pyramid: five tiers on a stem, with its figures as lit boxes and the vanes on top
  const pyr = new THREE.Group(); pyr.position.set(0, 0, 0); g.add(pyr);
  const pb = new Build();
  for (let k = 0; k < 5; k++) { const y = 1 + k * 2.6, r = 4.2 - k * 0.6; pb.cyl(wood, r, r, 0.35, 0, y, 0, 16); for (let i = 0; i < 10 - k; i++) { const a = i * Math.PI * 2 / (10 - k); pb.box(glow, 0.5, 1.4, 0.5, Math.cos(a) * (r - 0.6), y + 0.35, Math.sin(a) * (r - 0.6)); } for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; pb.cyl(glow, 0.09, 0.09, 0.8, Math.cos(a) * r, y + 0.35, Math.sin(a) * r, 5); } }
  pb.cyl(wood, 0.35, 0.3, 14.6, 0, 0, 0, 8);
  pb.done(pyr);
  const vanes = new THREE.Group(); vanes.position.y = 14.2; pyr.add(vanes);
  const vb = new Build(); for (let i = 0; i < 8; i++) { const v = new THREE.BoxGeometry(3.2, 0.08, 1.1); v.rotateX(0.5); v.translate(1.9, 0, 0); v.rotateY(i * Math.PI / 4); vb.add(wood, v); } vb.done(vanes, false);
  // the Christmas tree by the Kreuzkirche side
  const tree = new Build(), fir = new THREE.MeshStandardMaterial({ color: mix(P.green, P.crust, 0.55), roughness: 1 });
  for (let k = 0; k < 6; k++) tree.add(fir, (() => { const c = new THREE.ConeGeometry(5.5 - k * 0.8, 6, 10); c.translate(0, 3 + k * 3.2, 0); return c; })(), 24, 0, -12);
  tree.done(g);
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 5, 4), new THREE.MeshBasicMaterial({ color: mix(P.yellow, P.text, 0.4), transparent: true, opacity: 0 }), 260);
  const m4 = new THREE.Matrix4(); for (let i = 0; i < 260; i++) { const k = rng(), y = 1.5 + k * 19, r = (5.5 - k * 4.8) * (0.9 + rng() * 0.12), a = rng() * 7; m4.makeTranslation(24 + Math.cos(a) * r, y, -12 + Math.sin(a) * r); lights.setMatrixAt(i, m4); }
  g.add(lights);
  b.done(g);
  live.market = { g, pyr, vanes, lights };
  SIGHTS.striezel = { at: ALTMARKT, h: 20, ay: 22, pts: [[ALTMARKT[0] - 44, ALTMARKT[1] - 36], [ALTMARKT[0] + 44, ALTMARKT[1] - 36], [ALTMARKT[0] + 44, ALTMARKT[1] + 36], [ALTMARKT[0] - 44, ALTMARKT[1] + 36]] };
}

// ---------------------------------------------------------------------------------------------- traffic and trams
const headMat = new THREE.MeshBasicMaterial({ color: mix(P.text, P.yellow, 0.4), transparent: true, opacity: 0, fog: true });
const tailMat = new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0, fog: true });
const lightG = new THREE.SphereGeometry(0.22, 6, 4);
{
  const carG = new THREE.BoxGeometry(4.5, 1.6, 1.85); carG.translate(0, 0.8 + 0.3, 0);
  const busG = new THREE.BoxGeometry(12, 3.1, 2.55); busG.translate(0, 1.55 + 0.3, 0);
  const carMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 });
  const busMat = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.text, 0.35), roughness: 0.45, metalness: 0.2 });   // DVB buses are yellow too
  const rng = makeRng(44), R = [], cars = [];
  for (const r of META.routes) {
    const c = r.c, cum = [0];
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const L = cum[cum.length - 1]; R.push({ c, cum, L, w: r.w, one: r.one });
    const n = Math.floor(L / (r.k === 'primary' || r.k === 'trunk' ? 30 : 50));
    for (let i = 0; i < n; i++) cars.push({ r: R.length - 1, dir: r.one ? 1 : (i % 2 ? 1 : -1), off: rng() * L, v: 6 + rng() * 6, side: r.one ? (rng() - 0.5) * r.w * 0.5 : r.w * 0.25, bus: r.k === 'primary' && rng() < 0.1 });
  }
  for (const b of BRIDGE_ROADS) {   // over the bridges, onto the land at either end
    const dx = Math.cos(b.ang), dz = -Math.sin(b.ang), c = [[b.x - dx * 15, b.z - dz * 15], [b.x + dx * (b.len + 15), b.z + dz * (b.len + 15)]], L = b.len + 30;
    R.push({ c, cum: [0, L], L, w: b.w, one: false, hump: (s) => b.hump(s - 15) });
    for (let i = 0, n = Math.floor(L / 18); i < n; i++) cars.push({ r: R.length - 1, dir: i % 2 ? 1 : -1, off: rng() * L, v: 6 + rng() * 5, side: b.w * (b.tram ? 0.32 : 0.22), bus: rng() < 0.1 });
  }
  const NB = cars.filter((c) => c.bus).length, NC = cars.length - NB;
  const buses = new THREE.InstancedMesh(busG, busMat, Math.max(1, NB)), cabs = new THREE.InstancedMesh(carG, carMat, Math.max(1, NC));
  const col = new THREE.Color(), tones = [P.crust, P.s0, P.text, P.o1, P.blue, P.maroon, P.s2, P.lav];
  for (let i = 0; i < NC; i++) { col.copy(tones[Math.floor(rng() * tones.length)]).lerp(P.s1, 0.3); cabs.setColorAt(i, col); }
  const heads = new THREE.InstancedMesh(lightG, headMat, cars.length * 2), tails = new THREE.InstancedMesh(lightG, tailMat, cars.length * 2);
  CITY.add(buses, cabs, heads, tails);
  for (const m of [buses, cabs, heads, tails]) m.frustumCulled = false;
  live.routes = { R, cars, buses, cabs, heads, tails };
}
// Dresden's trams: yellow, 30 to 45 m long (NGT D8DD, NGT DX DD), four or five sections that follow the curves. They run
// on every mapped track, one about every 450 m, at 6 m/s; across the bridges the track rises with the deck.
{
  const secG = new THREE.BoxGeometry(8.6, 3.0, 2.4); secG.translate(0, 1.5 + 0.35, 0);
  const tramMat = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.peach, 0.15).lerp(P.text, 0.15), roughness: 0.4, metalness: 0.15 });
  tramMat.onBeforeCompile = (sh) => {   // a band of windows, lit inside at night
    sh.uniforms.night = live.tramNight = { value: 0 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; uniform float night;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float w = step(1.6, vO.y) * step(vO.y, 2.9) * step(0.25, abs(fract(vO.x * 0.55) - 0.5) * 2.0 + 0.1);
        if (abs(vO.z) > 1.1) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.03, 0.05), w); totalEmissiveRadiance += vec3(1.0, 0.9, 0.7) * w * night * 1.1; }`);
  };
  const tracks = [];
  for (const c of META.trams) {
    const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    tracks.push({ c, cum, L: cum[cum.length - 1] });
  }
  // a track crossing a bridge: its height there follows the deck
  for (const t of tracks) t.y = (x, z) => {
    for (const b of BRIDGE_ROADS) { const dx = Math.cos(b.ang), dz = -Math.sin(b.ang), s = (x - b.x) * dx + (z - b.z) * dz, d = Math.abs(-(x - b.x) * dz + (z - b.z) * dx); if (s > -2 && s < b.len + 2 && d < b.w / 2) return b.hump(s); }
    return 0;
  };
  // the track itself: a dark bed with its two rails and the sleepers between them, laid on the ground (or the deck)
  {
    const pos = [], uv = [];
    for (const t of tracks) {
      const c = t.c;
      for (let i = 1; i < c.length; i++) {
        const [ax, az] = c[i - 1], [bx, bz] = c[i], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
        const nx = -(bz - az) / L * 1.3, nz = (bx - ax) / L * 1.3, n = Math.max(1, Math.ceil(L / 6));
        for (let k = 0; k < n; k++) {
          const f0 = k / n, f1 = (k + 1) / n, x0 = ax + (bx - ax) * f0, z0 = az + (bz - az) * f0, x1 = ax + (bx - ax) * f1, z1 = az + (bz - az) * f1;
          const y0 = t.y(x0, z0) + 0.2, y1 = t.y(x1, z1) + 0.2, s0 = t.cum[i - 1] + L * f0, s1 = t.cum[i - 1] + L * f1;
          pos.push(x0 + nx, y0, z0 + nz, x0 - nx, y0, z0 - nz, x1 - nx, y1, z1 - nz, x0 + nx, y0, z0 + nz, x1 - nx, y1, z1 - nz, x1 + nx, y1, z1 + nz);
          uv.push(1, s0, -1, s0, -1, s1, 1, s0, -1, s1, 1, s1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const bed = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.5), roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    bed.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vR;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          { float u = abs(vR.x) * 1.3, fw = fwidth(u) + 0.01;
            float rail = 1.0 - smoothstep(0.035, 0.035 + fw, abs(u - 0.72));
            float sl = step(0.6, fract(vR.y / 0.65)) * step(u, 1.05) * (1.0 - smoothstep(0.6, 1.2, fwidth(vR.y)));
            diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.3 * sl), vec3(0.62, 0.62, 0.68), rail);
            diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(1.05, 1.3, u); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.9, 0.3, 1.0 - smoothstep(0.035, 0.08, abs(abs(vR.x) * 1.3 - 0.72)));');
    };
    const m = new THREE.Mesh(g, bed); m.receiveShadow = true; CITY.add(m);
  }
  const rng = makeRng(9), trams = [];
  tracks.forEach((t, i) => { const n = Math.max(1, Math.round(t.L / 450)); for (let k = 0; k < n; k++) trams.push({ t: i, off: (k + rng() * 0.6) / n * t.L, v: 5 + rng() * 2, sec: rng() < 0.5 ? 5 : 4 }); });
  const NS = trams.reduce((a, x) => a + x.sec, 0);
  const secs = new THREE.InstancedMesh(secG, tramMat, Math.max(1, NS)); secs.castShadow = true; secs.frustumCulled = false; CITY.add(secs);
  const heads = new THREE.InstancedMesh(lightG, headMat, trams.length * 2), tails = new THREE.InstancedMesh(lightG, tailMat, trams.length * 2);
  heads.frustumCulled = tails.frustumCulled = false; CITY.add(heads, tails);
  live.trams = { tracks, trams, secs, heads, tails };
  STATS.trams = trams.length;
}
function along(r, s, out) {   // the point and direction at distance s along a polyline route
  s = Math.min(r.L, Math.max(0, s));
  let lo = 0, hi = r.cum.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (r.cum[mid] <= s) lo = mid; else hi = mid; }
  const a = r.c[lo], b = r.c[hi], seg = r.cum[hi] - r.cum[lo] || 1, u = (s - r.cum[lo]) / seg;
  out[0] = a[0] + (b[0] - a[0]) * u; out[1] = a[1] + (b[1] - a[1]) * u; out[2] = (b[0] - a[0]) / seg; out[3] = (b[1] - a[1]) / seg;
  return out;
}

// ---------------------------------------------------------------------------------------------- the steamers
// The Sächsische Dampfschiffahrt's paddle steamers (the oldest and largest fleet of them in the world) run from spring to
// autumn between the Terrassenufer and the Elbe valley; in winter they lie at their landing stages below the Brühlsche
// Terrasse. White hulls, the paddle boxes on both sides, a tall black funnel.
export function steamerSeason(ms) { const d = new Date(ms + 36e5), m = d.getUTCMonth(), h = d.getUTCHours(); return { season: m >= 3 && m <= 9, running: m >= 3 && m <= 9 && h >= 9 && h < 19 }; }
{
  const hullM = new THREE.MeshStandardMaterial({ color: mix(P.text, P.o2, 0.15), roughness: 0.5 });
  const win = lit(mix(P.yellow, P.peach, 0.45), 0.7);
  for (let i = 0; i < 5; i++) {
    const b = new Build(), len = 52 + (i % 2) * 6, w = 6.6;
    b.box(hullM, w, 1.8, len, 0, 0, 0);
    const bow = new THREE.ConeGeometry(w / 2, 6, 4, 1); bow.rotateX(-Math.PI / 2); bow.rotateZ(Math.PI / 4); bow.scale(1, 0.3, 1); bow.translate(0, 0.9, -len / 2 - 3); b.add(hullM, bow);
    b.box(hullM, w - 0.8, 2.3, len * 0.62, 0, 1.8, 2); b.box(win, w - 0.7, 1.0, len * 0.6, 0, 2.4, 2);
    b.box(hullM, w + 0.2, 0.25, len * 0.68, 0, 4.1, 2);
    for (const sx of [-1, 1]) { const pb = new THREE.CylinderGeometry(3.1, 3.1, 2.0, 16, 1, false, 0, Math.PI); pb.rotateZ(Math.PI / 2); pb.translate(sx * (w / 2 + 1), 1.2, -1); b.add(hullM, pb); }
    b.cyl(M.dark, 0.75, 0.7, 6.5, 0, 4.3, -3, 12);
    const g = new THREE.Group(); b.done(g); CITY.add(g);
    live.boats.push({ g, off: i / 5, len, i });
  }
}

// ---------------------------------------------------------------------------------------------- every frame
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), pt = [0, 0, 0, 0], pt2 = [0, 0, 0, 0];
let seasonAt = -1e15, season = { on: false };
// the water in metres against the gauge: META.water stands for the mean (MW 156 cm, 2010–2020); a flood like 2002's
// (940 cm) would reach the streets, and the river stops just below them
export const MW = 156;
export function waterY(cm) { return cm === null ? META.water : Math.min(-0.6, Math.max(META.water - 1.6, META.water + (cm - MW) / 100)); }
export function updateCity(t, ms, night, fog) {
  cityU.night.value = night; U.night.value = night; U.time.value = t;
  for (const m of STONES) m.userData.U.glow.value = 0.42 * night;   // the floodlit sandstone
  for (const m of live.lampMats) m.emissiveIntensity = 2.2 * night;
  for (const m of live.windowMats) m.emissiveIntensity = 0.9 * night * (m.userData.k || 1);
  if (live.tramNight) live.tramNight.value = night;
  if (live.bareU) { const mo = new Date(ms).getUTCMonth(); live.bareU.value = [1, 1, 0.6, 0.2, 0, 0, 0, 0, 0, 0.2, 0.6, 1][mo]; }
  // traffic in the streets and over the bridges
  const RT = live.routes; let ib = 0, ic = 0, il = 0;
  for (const c of RT.cars) {
    const r = RT.R[c.r], s0 = (c.off + t * c.v) % r.L, s = c.dir > 0 ? s0 : r.L - s0;
    along(r, s, pt); let [x, z, dx, dz] = pt; if (c.dir < 0) { dx = -dx; dz = -dz; }
    x += dz * c.side; z += -dx * c.side;   // keep right
    x -= 0; const y = r.hump ? r.hump(s) : 0;
    q4.setFromAxisAngle(up, Math.atan2(-dz, dx)); m4.compose(v3.set(x, y, z), q4, one);
    if (c.bus) RT.buses.setMatrixAt(ib++, m4); else RT.cabs.setMatrixAt(ic++, m4);
    const half = c.bus ? 6 : 2.2, hy = y + (c.bus ? 1.0 : 0.8);
    for (const sd of [-0.7, 0.7]) { m4.makeTranslation(x + dx * half - dz * sd, hy, z + dz * half + dx * sd); RT.heads.setMatrixAt(il, m4); m4.makeTranslation(x - dx * half - dz * sd, hy, z - dz * half + dx * sd); RT.tails.setMatrixAt(il, m4); il++; }
  }
  RT.buses.instanceMatrix.needsUpdate = RT.cabs.instanceMatrix.needsUpdate = RT.heads.instanceMatrix.needsUpdate = RT.tails.instanceMatrix.needsUpdate = true;
  // the trams: each section placed on the track behind the one before
  const T = live.trams; let is = 0; il = 0;
  for (const tr of T.trams) {
    const k = T.tracks[tr.t], L = k.L, s = (tr.off + t * tr.v) % (2 * L), back = s > L, head = back ? 2 * L - s : s, dir = back ? -1 : 1;
    for (let j = 0; j < tr.sec; j++) {
      const sc = head - dir * (j * 8.9 + 4.3); along(k, sc, pt); let [x, z, dx, dz] = pt; if (dir < 0) { dx = -dx; dz = -dz; }
      x += dz * 1.6; z += -dx * 1.6;
      q4.setFromAxisAngle(up, Math.atan2(-dz, dx)); m4.compose(v3.set(x, k.y(x, z), z), q4, one); T.secs.setMatrixAt(is++, m4);
      if (j === 0 || j === tr.sec - 1) {
        const hx = x + dx * 4.3 * (j === 0 ? 1 : -1), hz = z + dz * 4.3 * (j === 0 ? 1 : -1), y = k.y(x, z) + 1.0;
        m4.makeTranslation(hx, y, hz); (j === 0 ? T.heads : T.tails).setMatrixAt(il + (j === 0 ? 0 : 0), m4);
      }
    }
    il++;
  }
  T.secs.instanceMatrix.needsUpdate = T.heads.instanceMatrix.needsUpdate = T.tails.instanceMatrix.needsUpdate = true;
  headMat.opacity = 0.95 * night; tailMat.opacity = 0.9 * night;
  // the Elbe: its level from the gauge, the steamers on it
  const wy = waterY(PEGEL.cm);
  live.water.position.y += (wy - live.water.position.y) * 0.05;
  const w = live.water.material.uniforms; w.time.value = t; w.fogColor.value.copy(fog.color); w.fogDensity.value = fog.density;
  const st = steamerSeason(ms), X0 = -1900, X1 = 5200, LEN = X1 - X0;
  for (const bt of live.boats) {
    let x, lane, dir;
    if (st.running) {   // up and down the river at about 3 m/s, each in its own stretch of the loop
      const s = ((ms / 1000) * 3 + bt.off * 2 * LEN) % (2 * LEN); dir = s < LEN ? 1 : -1; x = dir > 0 ? X0 + s : X1 - (s - LEN);
      const [zc, wd] = elbeAt(x); lane = zc + dir * wd * 0.18;
      const [za] = elbeAt(x + dir * 10); bt.g.rotation.y = Math.atan2(-(za - zc), dir * 10) + (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    } else {            // moored below the Brühlsche Terrasse, one behind the other along the south bank
      x = -20 + bt.i * 70; const [zc, wd] = elbeAt(x); lane = zc + wd / 2 - 9; dir = 1;
      bt.g.rotation.y = -Math.PI / 2;
    }
    bt.g.position.set(x, live.water.position.y - 0.2, lane);
  }
  // the Striezelmarkt: there in its season, the pyramid turning, the lights at dusk
  if (Math.abs(ms - seasonAt) > 6e4) { season = marketSeason(ms); seasonAt = ms; }
  const MK = live.market; MK.g.visible = season.on;
  if (season.on) { MK.pyr.rotation.y = t * 0.25; MK.vanes.rotation.y = t * 0.6; MK.lights.material.opacity = Math.max(0.15, night); }
  return { pegel: PEGEL, water: wy, market: season, steamers: st };
}
