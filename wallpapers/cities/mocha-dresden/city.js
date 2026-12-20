// city.js: Dresden along the Elbe, from the Yenidze to the Blaues Wunder, built from OpenStreetMap (data © OpenStreetMap
// contributors, ODbL; converted by tools/osm/dresden.py into data/dresden.bin + .json). The frame CITY: origin at the
// Frauenkirche, x east, z south, metres. The city around comes from the map; every sight the tour shows is built here
// by hand from research and photos: the Frauenkirche and its stone dome, the Hofkirche, the Schloss with the
// Hausmannsturm, the Zwinger with the Kronentor, the Semperoper with its panther quadriga, the Kreuzkirche, the Neues
// Rathaus with the Rathausmann, the Yenidze, the Brühlsche Terrasse with the Kunstakademie and its glass dome, the
// Goldener Reiter, the
// bridges (Augustusbrücke, Blaues Wunder, Waldschlößchenbrücke and the plainer ones) and, in Advent, the Striezelmarkt.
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
function inPoly(x, z, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }

// The Brühlsche Terrasse: the old fortress wall, its top 6.15 m above the Schlossplatz (41 steps of 0.15 m, OSM 20673082).
// The map is flat, so the terrace is a raised deck: its north edge is the wall's mapped top line (OSM 32492747, round the
// Jungfernbastei), its south edge runs inside the buildings that stand on it (Ständehaus, Sekundogenitur, Kunstakademie)
// and along the Albertinum; where the Brühlsche Gasse and the Münzgasse come up from the Neumarkt it drops to the lanes.
const TERR_Y = 6.2;
const TERR_WALL = [[-164.9, -206.6], [-134.4, -199.4], [-114.5, -194.8], [-111.3, -199.6], [-99.1, -197.0], [-70.4, -190.9], [-64.0, -190.8], [-58.7, -185.8],
  [-55.6, -177.0], [-23.9, -172.9], [-8.1, -171.9], [13.6, -168.8], [40.7, -165.3], [61.7, -161.9], [122.8, -154.8], [128.6, -167.4], [125.6, -170.2], [155.6, -169.0],
  [161.1, -167.9], [299.0, -163.6], [304.0, -160.9], [306.5, -154.1], [296.8, -112.7], [284.5, -61.5], [270.7, -55.6], [255.4, -48.2], [279.0, -25.9], [293.9, -11.9], [308.4, 1.8]];
const TERR = [...TERR_WALL, [248.85, -0.69], [243.84, -8.54], [239.01, -12.17], [219.17, -33.43], [222.49, -36.9], [205.99, -47.4], [186.92, -69.45], [174.71, -80.05],
  [168.0, -91.0], [156.5, -104.0], [146.0, -110.0], [110.0, -134.0], [60.0, -141.0], [0.0, -146.5], [-8.6, -150.5],       // inside the Kunstakademie; the Münzgasse
  [-38.4, -153.5], [-60.0, -159.0], [-97.5, -163.8], [-100.4, -162.6],                                                     // inside the Sekundogenitur; the Brühlsche Gasse
  [-112.4, -158.3], [-125.0, -162.5], [-158.0, -170.5], [-166.8, -175.5], [-170.4, -181.1], [-166.2, -200.7]];              // inside the Ständehaus; the stair head
const LIMES = [[-163, -204, -137, -178], [-124, -196, -105, -173]];   // the clipped lime blocks either side of the fountain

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
// the sheets come from a generated photo texture (tex/dd_copper: standing seams and cross seams, streaked patina)
const copper = boxMat({ map: tex('dd_copper'), tile: [2.6, 2.6], color: mix(P.teal, P.green, 0.25).lerp(P.text, 0.2), rough: 0.55, metal: 0.05, bump: 0.025 });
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
        vec3 v = normalize(cameraPosition - vW);
        d *= 1.0 - 0.9 * smoothstep(0.35, 0.85, v.y);   // looking steeply down (the plan view), the waves barely bend the mirror: no shimmering shards of the banks
        vec4 uv = vUv; uv.xy += d * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb; float fres = 0.25 + 0.7 * pow(1.0 - max(v.y, 0.0), 3.0);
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
// The Augustusbrücke, the Waldschlößchenbrücke and the Blaues Wunder are built by hand (below); the Albertbrücke, the
// Marienbrücke and the railway bridge beside it are plainer sandstone arches.
const BRIDGE_ROADS = [];
{
  // painted steel: riveted plates, rust running from the seams
  const rust = mix(P.maroon, P.peach, 0.35).lerp(P.s0, 0.4);
  const steel = boxMat({ color: mix(P.s1, P.o0, 0.5), rough: 0.6, metal: 0.5, bump: 0, tile: [1, 1], pat: 'paint', col2: rust });
  const blue = boxMat({ color: mix(P.blue, P.sky, 0.35).lerp(P.o1, 0.25), rough: 0.5, metal: 0.45, bump: 0, tile: [1, 1], pat: 'paint', col2: rust });
  const white = boxMat({ color: mix(P.text, P.o2, 0.25), rough: 0.45, metal: 0.4, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.peach, 0.3) });
  const road = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.5), roughness: 0.8 });
  const WY = META.water;
  // ---- the three bridges built by hand (research_ddbridges: dewiki, dresden.de, KuK, OSM outlines 192544387, 376265022,
  // 376265021; Commons photos). Each is laid out along its whole mapped length (the crossing plus the land spans), in a
  // frame whose x runs along the axis from the left-bank (or north) end and z across. The deck heights are scaled to the
  // model's low banks (streets at 0, the river at -4): high enough for the arches over the meadows to read.
  const HAND = {};
  const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const brSand = boxMat({ map: tex('br_sand'), tile: [7, 7], color: mix(P.text, P.o1, 0.28).lerp(P.yellow, 0.1), bump: 0.04 });
  const brSandD = boxMat({ map: tex('br_sand'), tile: [5, 5], color: mix(P.text, P.o1, 0.48).lerp(P.s0, 0.08), bump: 0.05 });
  const brConc = boxMat({ map: tex('br_conc'), tile: [6, 6], color: mix(P.text, P.o1, 0.25), rough: 0.85, bump: 0.02 });
  STONES.push(brSand, brSandD, brConc);
  const pave = new THREE.MeshStandardMaterial({ color: mix(P.o1, P.s1, 0.5), roughness: 0.9 });
  const ironM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.35), roughness: 0.55, metalness: 0.5 });
  const lampB = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.text, P.yellow, 0.4), emissiveIntensity: 0, roughness: 0.4 }); live.lampMats.push(lampB);
  // a box from s0 to s1 that follows the deck line yf: its bottom at yf(s) + yOff, h high, w wide (a number or w(s)), at t
  const slab = (b, mat, s0, s1, yf, yOff, h, t, w, step = 4) => {
    const n = Math.max(1, Math.ceil((s1 - s0) / step));
    for (let i = 0; i < n; i++) {
      const a = s0 + (s1 - s0) * i / n, c = s0 + (s1 - s0) * (i + 1) / n, ya = yf(a) + yOff, yc = yf(c) + yOff, k = (yc - ya) / (c - a);
      const g = new THREE.BoxGeometry(c - a + 0.04, h, typeof w === 'function' ? w((a + c) / 2) : w); g.translate((a + c) / 2, h / 2, typeof t === 'function' ? t((a + c) / 2) : t);
      g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, k, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)); g.translate(0, ya - k * a, 0);
      b.add(mat, g);
    }
  };
  // a vertical prism on a plan outline given as [s, t] points, from y0 to y1
  const prismST = (b, mat, pts, y0, y1) => {
    const sh = new THREE.Shape(pts.map(([s, t]) => new THREE.Vector2(s, -t)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); b.add(mat, g);
  };
  // half an ellipse round (cs, ct), bulging to side (+1 / -1 in t); with rin > 0 a ring of that thickness
  const halfEll = (cs, ct, rs, rt, side, rin = 0, N = 18) => {
    const o = [], i = [];
    for (let k = 0; k <= N; k++) { const a = Math.PI * k / N; o.push([cs + rs * Math.cos(a), ct + side * rt * Math.sin(a)]); if (rin) i.push([cs + (rs - rin) * Math.cos(a), ct + side * (rt - rin) * Math.sin(a)]); }
    return rin ? [...o, ...i.reverse()] : o;
  };
  // the frame of a bridge on its whole mapped length; registers it for the traffic, the trams and the tour
  const frame = (br, W, yD, e0 = 0, e1 = 0) => {
    const ca = Math.cos(br.ang), sa = Math.sin(br.ang), pre = br.pre || 0, Lf = br.len + pre + (br.post || 0);
    const ox = br.x - ca * pre, oz = br.z + sa * pre;
    const g = new THREE.Group(); g.position.set(ox, 0, oz); g.rotation.y = br.ang; CITY.add(g);
    const hump = (s) => yD(Math.min(Lf + e1, Math.max(-e0, s)));   // e0 / e1: approach ramps on the street
    BRIDGES[br.k] = { at: [br.x + ca * br.len / 2, br.z - sa * br.len / 2], ang: br.ang, len: br.len, name: br.name };
    BRIDGE_ROADS.push({ x: ox, z: oz, ang: br.ang, len: Lf, w: W, hump, tram: br.tram, ext: Math.max(2, e0, e1) });
    const w0 = pre + 14, w1 = pre + br.len - 14;   // the water: the crossing less the 14 m the converter added on each bank
    const ground = (s) => (s > w0 && s < w1 ? WY : s > w0 - 10 && s < w1 + 10 ? WY * (1 - Math.min(w0 - s, s - w1) / 10) : 0);
    return { g, Lf, pre, ground, w0, w1 };
  };
  // a cast-iron candelabrum, its lanterns lit at night (n = 1 or 2 on a T-arm)
  const candelabrum = (b, s, y, t, h, n) => {
    b.cyl(ironM, 0.26, 0.2, 0.6, s, y, t, 8); b.cyl(ironM, 0.1, 0.07, h, s, y + 0.6, t, 8);
    const top = y + 0.6 + h;
    if (n === 2) { b.box(ironM, 1.6, 0.1, 0.1, s, top - 0.1, t); for (const d of [-0.75, 0.75]) { b.cyl(lampB, 0.17, 0.24, 0.55, s + d, top - 0.65, t, 6); b.add(ironM, new THREE.ConeGeometry(0.3, 0.3, 6).translate(0, top, 0), s + d, 0, t); } }
    else { b.cyl(lampB, 0.2, 0.28, 0.6, s, top, t, 6); b.add(ironM, new THREE.ConeGeometry(0.34, 0.36, 6).translate(0, top + 0.78, 0), s, 0, t); }
  };

  // ---------------------------------------------------------------- the Augustusbrücke
  // Kreis and Klette, 1907–1910: nine segmental arches of rammed concrete faced with Elbe sandstone; arch I over the
  // Terrassenufer, the navigation arch the third from the Altstadt, four over the Neustadt meadows. The piers' cutwaters
  // rise as half-round towers to the parapet and widen the 18 m deck into pulpits (25 m at the main pier), each with the
  // crowned arms; a frieze of block consoles under the cornice, a solid parapet, keystone masks, twin lanterns on T-arms,
  // the tram's two tracks with their catenary; the Pegel Dresden painted on the second pier.
  HAND.augustus = (br) => {
    const Lf0 = br.len + (br.pre || 0) + (br.post || 0);
    const E0 = 14, E1 = 12;   // the ramps start on the Schlossplatz and on the Neustädter Markt, so they meet the streets level
    const yD = (s) => 0.02 + 4.4 * sm((s + E0) / 38) * sm((Lf0 + E1 - s) / 62) + 0.8 * Math.sin(Math.PI * Math.min(1, Math.max(0, s / Lf0)));
    const { g, Lf, ground } = frame(br, 18, yD, E0, E1), b = new Build(), H = 9;
    // the piers (OSM bulges): centre s, pulpit length along the axis, how far the pulpit reaches out
    const PS = [22, 50.4, 93, 139.9, 186, 229, 268.2, 302.4], PL = [0, 7.8, 9.3, 11.5, 9.7, 9.1, 8.3, 6.7], PT = [0, 13.3, 13.8, 16.1, 14.0, 13.5, 12.8, 12.3];
    const thick = PL.map((l) => Math.max(5, l * 0.82));
    const spring = (s) => (ground(s) < -1 ? ground(s) + 1.3 : Math.min(0, ground(s)) - 0.4);
    const top = (s) => yD(s) - 0.95;   // the underside of the cornice
    // the deck: its body, the carriageway with the tram, the pavements
    slab(b, brSand, 0, Lf, yD, -1.3, 1.3, 0, 2 * H - 1.2);
    slab(b, road, -E0, Lf + E1, yD, 0, 0.06, 0, 12.0);
    for (const sd of [-1, 1]) slab(b, pave, -E0, Lf + E1, yD, 0, 0.18, sd * 7.3, 2.6);
    for (const [s0, s1] of [[-E0, 0], [Lf, Lf + E1]]) slab(b, brSand, s0, s1, yD, -1.3, 1.3, 0, 2 * H - 1.2);   // the ramps' bodies
    // the arches: a segmental intrados between the piers' faces, the spandrel walls, the voussoir ring, the vault
    const edges = [0, ...PS.flatMap((p, i) => [p - thick[i] / 2, p + thick[i] / 2]), Lf];
    for (let i = 0; i < edges.length; i += 2) {
      const x0 = edges[i], x1 = edges[i + 1], xm = (x0 + x1) / 2, c = x1 - x0;
      const ys = Math.max(spring(x0 + 1), spring(x1 - 1)), yc = top(xm) - 0.9, f = Math.max(1.2, yc - ys), R = (c * c / 4 + f * f) / (2 * f), cy = yc - R;
      const intr = (x) => cy + Math.sqrt(Math.max(0, R * R - (x - xm) * (x - xm)));
      const N = 28, arc = [], ring = [];
      for (let k = 0; k <= N; k++) { const x = x0 + c * k / N; arc.push([x, intr(x)]); }
      for (let k = N; k >= 0; k--) { const x = x0 + c * k / N, a = Math.atan2(intr(x) - cy, x - xm); ring.push([xm + (R + 1.15) * Math.cos(a), Math.min(top(x) - 0.05, cy + (R + 1.15) * Math.sin(a))]); }
      const face = new THREE.Shape([...arc, [x1, top(x1)], [xm, top(xm)], [x0, top(x0)]].map(([x, y]) => new THREE.Vector2(x, y)));
      const rs = new THREE.Shape([...arc, ...ring].map(([x, y]) => new THREE.Vector2(x, y)));
      for (const sd of [-1, 1]) {
        const fg = new THREE.ExtrudeGeometry(face, { depth: 0.8, bevelEnabled: false }); fg.translate(0, 0, sd > 0 ? H - 0.8 : -H); b.add(brSand, fg);
        const rg = new THREE.ExtrudeGeometry(rs, { depth: 0.16, bevelEnabled: false }); rg.translate(0, 0, sd > 0 ? H : -H - 0.16); b.add(brSandD, rg);
        // the keystone with its mask, set into the console frieze
        b.box(brSand, 1.1, Math.max(0.6, top(xm) - yc + 0.2), 0.5, xm, yc - 0.2, sd * (H + 0.1));
        b.add(brSandD, new THREE.SphereGeometry(0.38, 8, 6).scale(1, 1.25, 0.6), xm, yc + 0.45, sd * (H + 0.35));
      }
      slab(b, brSandD, x0, x1, intr, 0, 0.7, 0, 2 * H - 1.6, 1.2);
    }
    // the piers: the core between the faces, the cutwaters below and the half-round towers of the pulpits above
    PS.forEach((ps, i) => {
      const gy = ground(ps), y0 = Math.min(gy, 0) - 1.0, yt = top(ps), d = thick[i];
      b.box(brSand, d, yt - y0, 2 * H, ps, y0, 0);
      if (!PL[i]) return;
      const rs = PL[i] / 2, rt = PT[i] - H, plinth = gy + (gy < -1 ? 2.2 : 0.8), ledge = (plinth + yt) / 2;
      for (const sd of [-1, 1]) {
        prismST(b, brSandD, halfEll(ps, sd * H, rs + 0.7, rt + 0.7, sd), y0, plinth - 0.8);                  // the stepped plinth
        prismST(b, brSandD, halfEll(ps, sd * H, rs + 0.4, rt + 0.4, sd), plinth - 0.8, plinth);
        prismST(b, brSand, halfEll(ps, sd * H, rs, rt, sd), plinth, yt);                                       // the tower
        prismST(b, brSandD, halfEll(ps, sd * H, rs + 0.3, rt + 0.3, sd), ledge - 0.5, ledge);                  // the drip ledge
        prismST(b, brSand, halfEll(ps, sd * H, rs + 0.45, rt + 0.45, sd), yt, yt + 0.65);                      // the cornice round the pulpit
        prismST(b, brSand, halfEll(ps, sd * H, rs + 0.45, rt + 0.45, sd, 0.5), yD(ps), yD(ps) + 1.1);          // its parapet
        prismST(b, brSandD, halfEll(ps, sd * H, rs + 0.5, rt + 0.5, sd, 0.6), yD(ps) + 1.1, yD(ps) + 1.24);
        prismST(b, pave, halfEll(ps, sd * H, rs, rt, sd), yD(ps) - 0.1, yD(ps) + 0.18);                         // the pulpit's floor
        // the Saxon arms under the crown, carved on the tower's nose
        b.box(brSandD, 1.5, 1.9, 0.3, ps, yt - 3.1, sd * (PT[i] + 0.1));
        b.cyl(brSandD, 0.55, 0.7, 0.55, ps, yt - 1.15, sd * (PT[i] + 0.05), 8);
        for (let k = -2; k <= 2; k++) { const a = Math.PI / 2 + k * 0.32; b.box(brSand, 0.45, 0.55, 0.45, ps + Math.cos(a) * (rs + 0.25), yt - 0.55, sd * (H + Math.sin(a) * (rt + 0.25))); }
        candelabrum(b, ps, yD(ps) + 0.18, sd * (PT[i] - 1.3), 4.2, 2);
      }
    });
    // the cornice with its console frieze and the parapet, between the pulpits
    const runs = []; let s0 = 0;
    PS.forEach((ps, i) => { if (PL[i]) { runs.push([s0, ps - PL[i] / 2]); s0 = ps + PL[i] / 2; } }); runs.push([s0, Lf]);
    for (const [a, c] of runs) for (const sd of [-1, 1]) {
      slab(b, brSand, a, c, top, 0, 0.65, sd * (H + 0.2), 0.9);
      slab(b, brSand, a, c, yD, 0, 1.1, sd * (H - 0.25), 0.5);
      slab(b, brSandD, a, c, yD, 1.1, 0.14, sd * (H - 0.25), 0.62);
      for (let s = a + 0.8; s < c - 0.4; s += 1.25) b.box(brSand, 0.5, 0.75, 0.5, s, top(s) - 0.75, sd * (H + 0.2));
      for (let s = a + 12; s < c - 6; s += 19) candelabrum(b, s, yD(s) + 1.24, sd * (H - 0.25), 3.4, 2);
    }
    // the tram's catenary: masts at the pavement's edge, span wires across, two contact wires
    for (let s = 14; s < Lf - 6; s += 30) {
      for (const sd of [-1, 1]) b.cyl(ironM, 0.14, 0.11, 7.6, s, yD(s), sd * 6.0, 8);
      strut(b, ironM, V3(s, yD(s) + 7.3, -6.0), V3(s, yD(s) + 7.3, 6.0), 0.025, 0.025, 3);
    }
    for (const t of [-1.6, 1.6]) for (let s = 14; s < Lf - 36; s += 30) strut(b, ironM, V3(s, yD(s) + 6.6, t), V3(s + 30, yD(s + 30) + 6.6, t), 0.02, 0.02, 3);
    // the Pegel Dresden: the gauge staff painted on the second pier's downstream tower (zero at 102.70 m NHN)
    {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 512; const c = cv.getContext('2d');
      c.fillStyle = '#f2efe6'; c.fillRect(0, 0, 64, 512); c.fillStyle = '#1d1b22'; c.font = '10px sans-serif';
      for (let k = 0; k < 80; k++) { const y = 512 - k * 6.4; c.fillRect(k % 5 ? 36 : 8, y - 3, k % 5 ? 28 : 56, 3); if (k % 10 === 0) c.fillText(String(k / 10), 10, y - 6); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      const ps = PS[1], gy = ground(ps), h = top(ps) - gy - 1;
      const pl = new THREE.PlaneGeometry(0.7, h); pl.translate(0, gy + h / 2, 0); pl.rotateY(Math.PI);
      b.add(new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }), pl, ps, 0, -(PT[1] + 0.05));
    }
    b.done(g);
  };

  // ---------------------------------------------------------------- the Waldschlößchenbrücke
  // Kolb Ripke / Eisenloffel Sattler, 2013: two freestanding arches of steel box section over the 148 m river field, in
  // vertical planes between the carriageway and the footpaths, eight double hangers of crossed flat bars on each; the
  // forelands' continuous box girders on pairs of V-struts (4 spans north, 5 south), the V repeated as back-struts at the
  // arch feet; abutments of fluted concrete; light grey paint; the handrail's 8,000 LEDs at night; the tunnel's portal at
  // the north end. The deck rises to the river field.
  HAND.waldschloesschen = (br) => {
    const pre = br.pre || 0, Lf0 = br.len + pre + (br.post || 0), sM = pre + br.len / 2;
    const yD = (s) => { const u = s < sM ? (sM - s) / sM : (s - sM) / (Lf0 - sM); return 0.02 + 9.3 * Math.pow(1 - Math.min(1, u) ** 2, 1.5); };   // level where it meets the streets
    const { g, Lf, ground } = frame(br, 24, yD), b = new Build();
    const grey = boxMat({ map: tex('br_steel'), tile: [4, 4], color: mix(P.text, P.o1, 0.22), rough: 0.45, metal: 0.35, bump: 0.01 });
    grey.emissive = mix(P.text, P.sky, 0.3); grey.userData.k = 0.12; live.windowMats.push(grey);
    const led = lit(mix(P.text, P.yellow, 0.35), 1.3);
    const hw = (s) => 12.2 + 2.1 * sm((84 - Math.abs(s - sM)) / 20), AT = 10.9;   // half the width; the arches' plane
    // the deck: the two box girders, the slab, the carriageway, the strips beside it, the footpaths, the railings with
    // their LED handrail
    for (const sd of [-1, 1]) slab(b, grey, 0, Lf, yD, -2.5, 2.1, sd * 5.4, 4.4, 6);
    slab(b, brConc, 0, Lf, yD, -0.45, 0.45, 0, (s) => 2 * hw(s), 6);
    slab(b, road, 0, Lf, yD, 0, 0.06, 0, 13.5, 6);
    for (const sd of [-1, 1]) {
      slab(b, pave, 0, Lf, yD, 0, 0.15, (s) => sd * (6.75 + (hw(s) - 2.35 - 6.75) / 2), (s) => hw(s) - 2.35 - 6.75, 6);
      slab(b, pave, 0, Lf, yD, 0, 0.12, (s) => sd * (hw(s) - 1.18), 2.35, 6);
      slab(b, grey, 0, Lf, yD, 0.95, 0.1, (s) => sd * (hw(s) - 0.08), 0.12, 6);            // the top rail
      slab(b, led, 0, Lf, yD, 1.05, 0.07, (s) => sd * (hw(s) - 0.08), 0.1, 6);             // the LED line in it
      for (const y of [0.35, 0.65]) slab(b, grey, 0, Lf, yD, y, 0.03, (s) => sd * (hw(s) - 0.08), 0.03, 6);
      for (let s = 1; s < Lf; s += 1.6) b.box(grey, 0.06, 1.0, 0.06, s, yD(s), sd * (hw(s) - 0.08));
      slab(b, grey, 0, Lf, yD, -0.55, 0.5, (s) => sd * hw(s), 0.3, 6);                    // the edge beam
    }
    // the arches: a parabola from the abutments on the banks to the crown 10.5 m over the deck
    const half = 74, yS = -2.6, yC = yD(sM) + 10.5, yA = (s) => yS + (yC - yS) * (1 - ((s - sM) / half) ** 2);
    for (const sd of [-1, 1]) {
      const N = 40;
      for (let k = 0; k < N; k++) {
        const s0 = sM - half + 2 * half * k / N, s1 = sM - half + 2 * half * (k + 1) / N, y0 = yA(s0), y1 = yA(s1), u = Math.abs((s0 + s1) / 2 - sM) / half;
        const len = Math.hypot(s1 - s0, y1 - y0), dep = 1.25 + 1.4 * u * u, wid = 1.7 + 0.5 * u * u;
        const bx = new THREE.BoxGeometry(len + 0.08, dep, wid); bx.rotateZ(Math.atan2(y1 - y0, s1 - s0)); bx.translate((s0 + s1) / 2, (y0 + y1) / 2 - dep / 2 + 0.6, sd * AT); b.add(grey, bx);
      }
      // the hangers: eight double ones, two flat bars crossed
      for (let k = 0; k < 8; k++) {
        const s = sM + (k - 3.5) * 13.2, ya = yA(s) - 0.6, yd = yD(s) + 0.1;
        if (ya - yd < 1.2) continue;
        for (const d of [-1, 1]) { const st = V3(s + d * 0.3, ya, sd * AT), en = V3(s - d * 0.3, yd, sd * AT); const bar = new THREE.BoxGeometry(0.06, st.distanceTo(en), 0.32); bar.rotateZ(Math.atan2(en.x - st.x, st.y - en.y)); bar.translate((st.x + en.x) / 2, (st.y + en.y) / 2, sd * AT); b.add(grey, bar); }
      }
      // the back-struts at the arch feet and the fluted concrete abutments
      for (const e of [-1, 1]) {
        const sf = sM + e * half, sb = sf + e * 15;
        strut(b, grey, V3(sf, yS + 0.4, sd * AT), V3(sb, yD(sb) - 2.5, sd * 5.4), 0.75, 0.6, 4);
        b.box(brConc, 9, yS + 0.9 - (WY - 1), 6, sf + e * 1.5, WY - 1, sd * AT);
      }
    }
    // the forelands' V-struts: 3 lines north, 4 south, one V under each girder
    const sA0 = sM - half, sA1 = sM + half, lines = [1, 2, 3].map((k) => sA0 * k / 4).concat([1, 2, 3, 4].map((k) => sA1 + (Lf - sA1) * k / 5));
    for (const sv of lines) {
      const gy = ground(sv), top = yD(sv) - 2.5, h = top - gy; if (h < 1.6) continue;
      const sp = Math.min(9, h * 0.75);
      for (const sd of [-1, 1]) {
        b.box(brConc, 2.6, 1.0, 3.2, sv, gy - 0.6, sd * 5.4);
        for (const e of [-1, 1]) strut(b, grey, V3(sv, gy + 0.3, sd * 5.4), V3(sv + e * sp, top + 0.1, sd * 5.4), 0.55, 0.75, 4);
      }
    }
    // the abutments at both ends; the tunnel portal at the north end, in a grassed slope
    for (const s of [0.5, Lf - 0.5]) b.box(brConc, 3, yD(s) + 1.2, 2 * hw(s) + 1, s, -1, 0);
    {
      b.box(brConc, 2.0, 8.5, 34, -1.0, -0.5, 0);
      b.box(brConc, 2.6, 0.8, 35, -1.0, 8.0, 0);
      for (const t of [-6.8, 6.8]) { const o = new THREE.PlaneGeometry(11.2, 5.6); o.rotateY(Math.PI / 2); o.translate(0.02, 2.8, t); b.add(M.dark, o); }
      const grass = new THREE.MeshStandardMaterial({ color: mix(P.green, P.s0, 0.6), roughness: 1 });
      const wedge = new THREE.Shape([new THREE.Vector2(-2, 0), new THREE.Vector2(-2, 8.6), new THREE.Vector2(-34, 0)]);
      const wg = new THREE.ExtrudeGeometry(wedge, { depth: 44, bevelEnabled: false }); wg.translate(0, 0, -22); b.add(grass, wg);
    }
    b.done(g);
  };

  // ---------------------------------------------------------------- the Blaues Wunder
  // Koepcke and Krüger, 1891–1893: a three-hinged hanging truss of riveted steel, 61.76 + 146.68 + 61.76 m. On each side
  // four triangular truss walls: the top chords run from the pylon heads, sagging like chains, down to the deck at
  // the crown hinge in mid-span and at the anchor chambers on the banks; verticals and double diagonals between them and
  // the deck's stiffening girder. The pylons on their masonry piers: riveted post pairs with a spiral stair in a wire
  // cage, a balcony half-way, the portal girder and a little lookout pavilion with a flagpole on top. The footways on
  // brackets outside the trusses (since 1935). Pale blue-grey paint (original "hellblau"); at night 60 cold-white LED
  // floods and warm bracket lamps.
  HAND.blaueswunder = (br) => {
    const Lf0 = br.len + (br.pre || 0) + (br.post || 0);
    const yD = (s) => 0.02 + 2.45 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s / Lf0))), 1.5);   // level at the ends
    const { g, Lf, ground } = frame(br, 12, yD), b = new Build();
    const blue = boxMat({ map: tex('br_steel'), tile: [3, 3], color: mix(P.sky, P.text, 0.5).lerp(P.blue, 0.12), rough: 0.5, metal: 0.35, bump: 0.01 });
    blue.emissive = mix(P.text, P.sky, 0.35); blue.userData.k = 0.14; live.windowMats.push(blue);
    const wood = new THREE.MeshStandardMaterial({ color: mix(P.o0, P.peach, 0.25), roughness: 0.9 });
    // the pylons from the OSM outline's bulges (s 65.0 and 211.0 of 271.9 m)
    const TP = 6.0, p1 = 65.0 * Lf / 271.9, p2 = 211.0 * Lf / 271.9, PH = 24, a0 = 3, a1 = Lf - 3, m = (p1 + p2) / 2;
    // the top chord's height at s
    const yT = (s) => {
      if (s <= p1) { const v = (s - a0) / (p1 - a0); return yD(s) + 1.4 + (PH - 1.4) * v - 1.3 * Math.sin(Math.PI * v); }
      if (s >= p2) { const v = (a1 - s) / (a1 - p2); return yD(s) + 1.4 + (PH - 1.4) * v - 1.3 * Math.sin(Math.PI * v); }
      const v = s < m ? (s - p1) / (m - p1) : (p2 - s) / (p2 - m); return yD(s) + PH - (PH - 2.5) * v - 2.2 * Math.sin(Math.PI * v);
    };
    // the panel points: verticals about every 4.6 m in each of the four walls
    const pts = [];
    for (const [s0, s1] of [[a0, p1], [p1, m], [m, p2], [p2, a1]]) { const n = Math.round((s1 - s0) / 4.6); for (let k = 0; k <= n; k++) pts.push(s0 + (s1 - s0) * k / n); }
    const P2 = [...new Set(pts.map((s) => Math.round(s * 100) / 100))].sort((x, y) => x - y);
    const near = (s, q) => Math.abs(s - q) < 0.05;
    // the deck, the carriageway, the stiffening girders, the footways outside on their brackets
    slab(b, blue, a0, a1, yD, -1.0, 0.9, 0, 2 * TP, 6);
    slab(b, road, 0, Lf, yD, 0, 0.06, 0, 10.2, 6);
    for (const sd of [-1, 1]) {
      slab(b, blue, a0, a1, yD, -1.1, 1.6, sd * TP, 0.55, 4.6);
      slab(b, wood, a0, a1, yD, -0.05, 0.1, sd * (TP + 1.7), 2.8, 6);
      slab(b, blue, a0, a1, yD, 1.0, 0.07, sd * (TP + 3.1), 0.07, 6);
      for (const s of P2) {
        b.box(blue, 0.06, 1.05, 0.06, s, yD(s), sd * (TP + 3.1));
        strut(b, blue, V3(s, yD(s) - 1.0, sd * TP), V3(s, yD(s) - 0.12, sd * (TP + 3.1)), 0.08, 0.08, 4);
      }
    }
    // the truss walls: top chord, verticals, double diagonals; the crown hinge leaves a gap in mid-span
    for (const sd of [-1, 1]) {
      const z = sd * TP;
      for (let i = 0; i + 1 < P2.length; i++) {
        const s0 = P2[i], s1 = P2[i + 1];
        strut(b, blue, V3(near(s0, m) ? s0 + 0.2 : s0, yT(s0), z), V3(near(s1, m) ? s1 - 0.2 : s1, yT(s1), z), 0.42, 0.42, 4);
        if (yT(s0) - yD(s0) > 2.2 || yT(s1) - yD(s1) > 2.2) {
          strut(b, blue, V3(s0, yD(s0) + 0.5, z), V3(s1, yT(s1), z), 0.11, 0.11, 4);
          strut(b, blue, V3(s0, yT(s0), z), V3(s1, yD(s1) + 0.5, z), 0.11, 0.11, 4);
        }
      }
      for (const s of P2) if (yT(s) - yD(s) > 1.2 && Math.abs(s - p1) > 1 && Math.abs(s - p2) > 1) strut(b, blue, V3(s, yD(s) + 0.5, z), V3(s, yT(s), z), 0.17, 0.17, 4);
    }
    // overhead bracing, where the chords stand high enough over the road
    for (let i = 0; i < P2.length; i++) {
      const s = P2[i], h = yT(s) - yD(s); if (h < 7) continue;
      strut(b, blue, V3(s, yT(s) - 0.3, -TP), V3(s, yT(s) - 0.3, TP), 0.13, 0.13, 4);
      const s1 = P2[i + 1]; if (s1 !== undefined && yT(s1) - yD(s1) >= 7) { strut(b, blue, V3(s, yT(s) - 0.3, -TP), V3(s1, yT(s1) - 0.3, TP), 0.07, 0.07, 4); strut(b, blue, V3(s, yT(s) - 0.3, TP), V3(s1, yT(s1) - 0.3, -TP), 0.07, 0.07, 4); }
    }
    // the stair cages' wire mesh
    const mesh = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); c.strokeStyle = '#fff'; c.lineWidth = 3;
      c.beginPath(); for (let k = -64; k < 128; k += 16) { c.moveTo(k, 0); c.lineTo(k + 64, 64); c.moveTo(k + 64, 0); c.lineTo(k, 64); } c.stroke();
      const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 40);
      return new THREE.MeshStandardMaterial({ color: blue.color, alphaMap: t, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 });
    })();
    // the pylons and their piers
    const oval = (p, rs, rt) => halfEll(p, 0, rs, rt, 1).concat(halfEll(p, 0, rs, rt, -1).reverse());
    for (const [p, land] of [[p1, -1], [p2, 1]]) {
      const yd = yD(p), gy = ground(p);
      prismST(b, brSand, oval(p, 3.6, TP + 3.4), Math.min(gy, 0) - 1.5, yd - 1.6);
      prismST(b, brSandD, oval(p, 4.0, TP + 3.8), yd - 1.6, yd - 1.1);
      for (const sd of [-1, 1]) {
        const z = sd * TP;
        for (const d of [-0.9, 0.9]) b.box(blue, 0.75, PH + 1.2, 0.75, p + d, yd - 1.1, z);
        for (let y = yd + 1; y < yd + PH - 1; y += 2.6) { strut(b, blue, V3(p - 0.9, y, z), V3(p + 0.9, y + 2.6, z), 0.06, 0.06, 4); strut(b, blue, V3(p + 0.9, y, z), V3(p - 0.9, y + 2.6, z), 0.06, 0.06, 4); }
        // the spiral stair in its cage on the land side, the balcony half-way
        const cs = p + land * 2.4, cz = z;
        const cage = new THREE.CylinderGeometry(1.25, 1.25, PH - 0.5, 16, 1, true); cage.translate(cs, yd + (PH - 0.5) / 2, cz); b.add(mesh, cage);
        for (let k = 0; k < 64; k++) { const q0 = k * 0.45, q1 = (k + 1) * 0.45, y0 = yd + k * (PH - 1) / 64, y1 = yd + (k + 1) * (PH - 1) / 64; strut(b, blue, V3(cs + Math.cos(q0) * 0.9, y0, cz + Math.sin(q0) * 0.9), V3(cs + Math.cos(q1) * 0.9, y1, cz + Math.sin(q1) * 0.9), 0.08, 0.08, 3); }
        b.cyl(blue, 2.0, 2.0, 0.15, cs, yd + PH / 2, cz, 16);
        const rr = new THREE.TorusGeometry(2.0, 0.04, 3, 24); rr.rotateX(Math.PI / 2); rr.translate(cs, yd + PH / 2 + 1.0, cz); b.add(blue, rr);
        // the lookout pavilion on the pylon head, its flagpole, a lamp
        b.box(blue, 3.0, 0.2, 3.0, p, yd + PH + 1.2, z);
        const pav = new THREE.BoxGeometry(2.6, 2.3, 2.6); pav.translate(p, yd + PH + 2.55, z); b.add(mesh, pav);
        b.box(blue, 3.2, 0.25, 3.2, p, yd + PH + 3.7, z);
        b.cyl(blue, 0.05, 0.04, 4.5, p, yd + PH + 3.95, z, 6);
        b.box(lampB, 0.35, 0.5, 0.35, p - land * 1.3, yd + PH + 1.4, z);
      }
      // the portal girder joining the heads, its lattice railing
      b.box(blue, 1.6, 1.1, 2 * TP + 1, p, yd + PH + 0.1, 0);
      for (const d of [-0.8, 0.8]) b.add(mesh, new THREE.PlaneGeometry(2 * TP, 1.0).rotateY(Math.PI / 2).translate(p + d, yd + PH + 1.7, 0));
    }
    // the anchor chambers of dressed stone at both ends
    for (const [s0, s1] of [[0, a0 + 8], [a1 - 8, Lf]]) b.box(brSandD, s1 - s0, yD((s0 + s1) / 2) - 0.9 + 2, 2 * TP + 8, (s0 + s1) / 2, -2, 0);
    // the warm bracket lamps inside the trusses and on the footways
    for (let i = 2; i < P2.length - 2; i += 4) for (const sd of [-1, 1]) {
      const s = P2[i]; b.box(blue, 0.06, 0.06, 0.6, s, yD(s) + 4.3, sd * (TP - 0.3));
      b.box(lampB, 0.32, 0.45, 0.32, s, yD(s) + 3.9, sd * (TP - 0.6));
      b.box(lampB, 0.28, 0.4, 0.28, s, yD(s) + 2.7, sd * (TP + 3.1));
      b.cyl(blue, 0.04, 0.04, 1.6, s, yD(s) + 1.1, sd * (TP + 3.1), 4);
    }
    b.done(g);
  };

  for (const br of META.bridges) {
    if (HAND[br.k]) { HAND[br.k](br); continue; }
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
    // the approaches, where the mapped bridge runs on beyond the river (the Waldschlösschenbrücke crosses the meadows on
    // both banks): the deck carried on level with its ends, on slim piers every 24 m
    for (const [s0, s1] of br.k === 'waldschloesschen' ? [[-(br.pre || 0), 0], [L, L + (br.post || 0)]] : []) {   // the other bridges' land arches are their own build
      if (s1 - s0 < 8) continue;
      const len = s1 - s0, mx_ = (s0 + s1) / 2, y = hump(s0 < 0 ? 0 : L);
      b.box(deckMat, len + 0.05, thick, W, mx_, y - thick, 0); b.box(road, len + 0.05, 0.06, W - 3, mx_, y, 0);
      for (const sz of [-1, 1]) b.box(deckMat, len + 0.05, 1.1, 0.4, mx_, y, sz * (W / 2 - 0.2));
      for (let q = s0 + 12; q < s1 - 4; q += 24) b.box(deckMat, 1.4, y - thick + 3, W * 0.55, q, -3, 0);
    }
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
  for (const t of META.trees) {
    if (LIMES.some(([x0, z0, x1, z1]) => t[0] > x0 && t[0] < x1 && t[1] > z0 && t[1] < z1)) continue;   // built as clipped blocks with the terrace
    (Math.hypot(t[0], t[1]) < 600 ? near : far).push(inPoly(t[0], t[1], TERR) ? [t[0], t[1], t[2], TERR_Y] : t);
  }
  live.leaf = leaf;
  const crown1 = new THREE.IcosahedronGeometry(1, 1), crown0 = new THREE.IcosahedronGeometry(1, 0), trunk = new THREE.CylinderGeometry(0.22, 0.32, 1, 5); trunk.translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), rng = makeRng(31);
  for (const [list, crown, cast] of [[near, crown1, true], [far, crown0, false]]) {
    if (!list.length) continue;
    const cr = new THREE.InstancedMesh(crown, leaf, list.length), tr = new THREE.InstancedMesh(trunk, trunkM, list.length);
    list.forEach(([x, z, k, y0 = 0], i) => {
      const h = 13 * k, r = 4.6 * k;
      q.setFromAxisAngle(s.set(0, 1, 0), rng() * 6); m4.compose(p.set(x, y0 + h * 0.62, z), q, s.set(r, r * 1.15, r)); cr.setMatrixAt(i, m4);
      m4.compose(p.set(x, y0, z), q, s.set(k, h * 0.55, k)); tr.setMatrixAt(i, m4);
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

// ---------------------------------------------------------------------------------------------- the Residenzschloss
// The Saxon electors' palace, built by hand on the map's rings (relation 5764): the wings round the Großer and the
// Kleiner Schlosshof under steep roofs of red clay tile with two rows of small dormers; neo-Renaissance stone outside
// (1889–1901). Only the Großer Schlosshof wears the Renaissance sgraffito (white lime scratched down to a blue-grey
// ground, diamond rustication below, figure panels between the windows, the inscription band under the eaves, window
// frames painted green), with its four round stair towers, the Altan before the Hausmannsturm (four storeys of open
// arches, frescoes on the back wall) and the tall wall dormers with their volute gables. The Hausmannsturm in its
// stages (Klengel 1674–76, 100.27 m): square shaft with the red dials, the gallery at 38.6 m, the octagon, the Welsche
// Haube with its oval dormers, the open lantern, the little onion and the needle with the gilt orb and vane. The
// Georgenbau with its show gable and Duke Georg on horseback, the round lantern tower and the corner oriels; the corner
// towers; Peter Kulka's cushion roof of 256 rhombi over the Kleiner Schlosshof (2009); the bridge to the Hofkirche.
{
  const b = new Build(), CW = new THREE.Group(); CITY.add(CW);
  const st = sandMat(0.06), stD = sandMat(0.14, [2.0, 2.0]); STONES.push(st, stD);
  const tile = boxMat({ map: tex('roof'), tile: [2.6, 2.6], color: mix(P.maroon, P.peach, 0.5).lerp(P.o1, 0.12), rough: 0.85, bump: 0.02 });
  const slate = boxMat({ color: mix(P.s1, P.o0, 0.5), rough: 0.7, metal: 0.2, bump: 0, pat: 'lead', col2: mix(P.s0, P.o0, 0.4) });
  const greenF = boxMat({ color: mix(P.green, P.s1, 0.55), rough: 0.6, bump: 0 });
  const glass = boxMat({ color: mix(P.s0, P.blue, 0.2), rough: 0.25, metal: 0.3, bump: 0 });
  const win = lit(mix(P.yellow, P.peach, 0.35), 0.55);
  const E = 18;                                                            // the eaves all round
  const hex = (c) => '#' + c.getHexString();
  const canvasMat = (w, h, draw, k = 0) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }); if (k) { m.emissive = new THREE.Color(1, 0.92, 0.8); m.emissiveMap = t; m.emissiveIntensity = 0; m.userData.k = k; live.windowMats.push(m); } return m; };
  // a wall quad along p0 → p1 from y0 to y1, pushed out along n, its UVs in units of (uw, vh) metres
  const quad = (mat, p0, p1, y0, y1, n, out, uw, vh, u0 = 0) => {
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), g = new THREE.BufferGeometry();
    const ax = p0[0] + n[0] * out, az = p0[1] + n[1] * out, bx = p1[0] + n[0] * out, bz = p1[1] + n[1] * out;
    g.setAttribute('position', new THREE.Float32BufferAttribute([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az], 3));
    const U0 = u0 / uw, U1 = (u0 + L) / uw, V0 = y0 / vh, V1 = y1 / vh;
    g.setAttribute('uv', new THREE.Float32BufferAttribute([U0, V0, U1, V0, U1, V1, U0, V0, U1, V1, U0, V1], 2));
    // wind it so that it faces along n
    const crs = (bx - ax) * n[1] - (bz - az) * n[0];
    if (crs < 0) { const p = g.attributes.position.array; for (let i = 0; i < 18; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
      const u = g.attributes.uv.array; for (let i = 0; i < 12; i += 6) for (let k = 0; k < 2; k++) { const t = u[i + 2 + k]; u[i + 2 + k] = u[i + 4 + k]; u[i + 4 + k] = t; } }
    g.computeVertexNormals(); b.add(mat, g); return L;
  };
  const inside = (p, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) c = !c; } return c; };
  // the edges of a ring with the normal pointing away from `side` (true: out of the ring; false: into it)
  const edges = (ring, out) => ring.map((p, i) => { const q = ring[(i + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); let n = [(q[1] - p[1]) / L, -(q[0] - p[0]) / L];
    const m = [(p[0] + q[0]) / 2 + n[0] * 0.3, (p[1] + q[1]) / 2 + n[1] * 0.3]; if (inside(m, ring) === out) n = [-n[0], -n[1]]; return { p, q, L, n }; });
  const onWall = (mat, geo, x, y, z, nx, nz, out) => { geo.rotateY(Math.atan2(nx, nz)); geo.translate(x + nx * out, y, z + nz * out); b.add(mat, geo); };
  const rect = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath(); return s; };
  const archS = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return s; };
  const hash = (a, c) => { const s = Math.sin(a * 12.9898 + c * 78.233) * 43758.5453; return s - Math.floor(s); };
  // a window: stone surround, the glass (lit in a few), and the frame's cross
  const windowAt = (x, z, n, y, w, h, frame, cross = M.dark, lightP = 0.25, arch = false) => {
    onWall(frame, new THREE.ShapeGeometry(arch ? archS(w + 0.5, h + 0.35) : rect(w + 0.5, h + 0.5), 8), x, y - 0.25, z, n[0], n[1], 0.06);
    onWall(hash(x, z + y) < lightP ? win : glass, new THREE.ShapeGeometry(arch ? archS(w, h) : rect(w, h), 8), x, y, z, n[0], n[1], 0.1);
    const g1 = new THREE.BoxGeometry(0.12, h, 0.06); g1.translate(0, h / 2, 0); onWall(cross, g1, x, y, z, n[0], n[1], 0.13);
    const g2 = new THREE.BoxGeometry(w, 0.12, 0.06); g2.translate(0, h * 0.62, 0); onWall(cross, g2, x, y, z, n[0], n[1], 0.13);
  };

  // ---- the plan (OSM relation 5764): the outer ring and the two courts
  const RING = [[-339.8, -24.7], [-346.3, -29.3], [-340.4, -57.6], [-361.7, -59.9], [-360.4, -71.5], [-384.6, -70.2], [-383.9, -77.2], [-379.5, -76.9], [-374.9, -144.6], [-263.8, -131.9], [-283.7, -61.7], [-288.5, -14.1]];
  const GH = [[-352.7, -118.9], [-356.5, -87.2], [-351.5, -86.2], [-351.8, -82.4], [-299.3, -76.4], [-300.8, -78.4], [-298.2, -81.6], [-294.2, -80.1], [-284.8, -110.5], [-291.6, -113.3], [-289.7, -118.2], [-344.3, -124.3], [-345.0, -119.4], [-347.9, -117.7]];
  const KH = [[-330.0, -69.0], [-310.1, -66.6], [-292.5, -63.4], [-295.5, -45.9], [-319.3, -48.9], [-320.0, -51.0], [-323.0, -51.3], [-322.4, -55.7], [-331.8, -57.2]];
  {
    const sh = new THREE.Shape(RING.map(([x, z]) => new THREE.Vector2(x, z)));
    for (const h of [GH, KH]) sh.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z))));
    const e = new THREE.ExtrudeGeometry(sh, { depth: E, bevelEnabled: false }); e.rotateX(Math.PI / 2); e.translate(0, E, 0); b.add(st, e);
  }
  // ---- outside: plinth, string courses, the main cornice, four storeys of windows in stone surrounds
  for (const { p, q, L, n } of edges(RING, true)) {
    const a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]), mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    b.box(stD, L + 0.6, 1.4, 0.7, mx + n[0] * 0.2, 0, mz + n[1] * 0.2, a);
    for (const y of [5.6, 10.0]) b.box(st, L + 0.4, 0.4, 0.5, mx + n[0] * 0.15, y, mz + n[1] * 0.15, a);
    b.box(st, L + 1.2, 0.9, 1.3, mx + n[0] * 0.4, E - 0.9, mz + n[1] * 0.4, a); b.box(st, L + 0.8, 0.5, 0.9, mx + n[0] * 0.25, E - 1.4, mz + n[1] * 0.25, a);
    const k = Math.floor((L - 2.5) / 3.9); if (k < 1) continue;
    for (let i = 0; i < k; i++) {
      const f = (i + 0.5) / k, x = p[0] + (q[0] - p[0]) * f, z = p[1] + (q[1] - p[1]) * f;
      windowAt(x, z, n, 1.9, 1.5, 2.6, stD, M.dark, 0.08, true);
      windowAt(x, z, n, 6.3, 1.5, 2.9, st, M.dark, 0.3);
      windowAt(x, z, n, 10.7, 1.5, 2.6, st, M.dark, 0.3);
      windowAt(x, z, n, 14.2, 1.3, 1.9, st, M.dark, 0.2);
    }
  }
  // ---- the Großer Schlosshof: sgraffito on every wall, the inscription band, windows with green frames
  {
    const sg = canvasMat(256, 1152, (x, w, h) => {                       // one bay: 4 m wide, 18 m tall
      const ground = hex(mix(P.s1, P.o1, 0.45).lerp(P.blue, 0.08)), lime = hex(mix(P.text, P.yellow, 0.08));
      x.fillStyle = ground; x.fillRect(0, 0, w, h); x.strokeStyle = lime; x.fillStyle = lime;
      const Y = (m) => h - m * 64;                                         // metres up the wall to pixels
      x.lineWidth = 3; for (let d = -h; d < w + h; d += 40) { x.beginPath(); x.moveTo(d, Y(0)); x.lineTo(d + 288, Y(4.5)); x.stroke(); x.beginPath(); x.moveTo(d + 288, Y(0)); x.lineTo(d, Y(4.5)); x.stroke(); }   // diamond rustication
      for (const y of [4.6, 8.9, 13.0]) { x.fillRect(0, Y(y + 0.25), w, 10); for (let i = 0; i < w; i += 22) { x.beginPath(); x.arc(i + 11, Y(y + 0.12), 5, 0, 7); x.fill(); } }   // friezes of rosettes
      for (const [y0, y1] of [[5.0, 8.5], [9.3, 12.6], [13.4, 16.4]]) {     // the figure panels beside the window (the window sits in the middle)
        for (const cx of [26, w - 26]) {
          x.lineWidth = 3; x.strokeRect(cx - 20, Y(y1), 40, (y1 - y0) * 64); x.lineWidth = 2;
          x.beginPath(); x.arc(cx, Y(y1) + 34, 9, 0, 7); x.fill();                                    // a head
          x.beginPath(); x.moveTo(cx - 10, Y(y1) + 46); x.lineTo(cx + 10, Y(y1) + 46); x.lineTo(cx + 14, Y(y0) - 24); x.lineTo(cx - 14, Y(y0) - 24); x.closePath(); x.fill();   // a draped body
          x.beginPath(); x.moveTo(cx + 8, Y(y1) + 52); x.lineTo(cx + 18, Y(y1) + 20); x.stroke();      // an arm with a staff
          x.beginPath(); x.ellipse(cx, Y(y0) - 12, 14, 5, 0, 0, 7); x.stroke();
        }
      }
      x.fillRect(0, Y(16.9), w, 6); x.fillRect(0, Y(18), w, 8);
    });
    const insc = canvasMat(4096, 64, (x, w, h) => {                     // the inscription band under the eaves
      x.fillStyle = hex(mix(P.s1, P.o1, 0.45).lerp(P.blue, 0.08)); x.fillRect(0, 0, w, h); x.fillStyle = hex(mix(P.text, P.yellow, 0.08));
      x.font = '600 40px Georgia, serif'; x.textBaseline = 'middle';
      x.fillText('MAVRITIVS DEI GRATIA DVX SAXONIAE SACRI ROMANI IMPERII ARCHIMARSCHALCVS ET ELECTOR · RECONSTRVCTVS EST MCMLXXXVI · ', 10, 34);
    });
    let u = 0;
    for (const { p, q, L, n } of edges(GH, false)) {
      quad(sg, p, q, 0, 16.9, n, 0.05, 4, 18, 0); quad(insc, p, q, 16.9, 17.6, n, 0.06, 64, 0.7, u); u += L;
      b.box(st, L + 0.8, 0.5, 1.0, (p[0] + q[0]) / 2 + n[0] * 0.3, E - 0.5, (p[1] + q[1]) / 2 + n[1] * 0.3, Math.atan2(-(q[1] - p[1]), q[0] - p[0]));
      const k = Math.floor(L / 4); if (k < 1) continue;
      for (let i = 0; i < k; i++) {
        const f = (i + 0.5) / k, x = p[0] + (q[0] - p[0]) * f, z = p[1] + (q[1] - p[1]) * f;
        if (x > -327 && x < -307 && z < -112) continue;                     // the Altan stands there
        if (i % 4 === 1) { onWall(stD, new THREE.ShapeGeometry(archS(2.6, 3.9), 8), x, 0, z, n[0], n[1], 0.07); onWall(M.dark, new THREE.ShapeGeometry(archS(2.0, 3.5), 8), x, 0, z, n[0], n[1], 0.1); }
        for (const y of [5.4, 9.7, 13.7]) windowAt(x, z, n, y, 1.4, y > 13 ? 2.1 : 2.5, st, greenF, 0.2);
      }
    }
  }
  // the Kleiner Schlosshof's walls, plain stone (inside under the cushion roof)
  for (const { p, q, n } of edges(KH, false)) { const k = Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4); for (let i = 0; i < k; i++) { const f = (i + 0.5) / k; for (const y of [5.4, 9.7, 13.7]) windowAt(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, n, y, 1.4, 2.3, st, M.dark, 0.4); } }

  // ---- the roofs: one per wing, laid between its two long faces (A and B), ridge on the midline, hipped ends;
  // where wings meet they run into each other and their valleys come out by themselves. Two rows of dormers.
  const roof = (A0, A1, B0, B1, top = E + 13, dorm = true) => {
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], m0 = mid(A0, B0), m1 = mid(A1, B1);
    const L = Math.hypot(m1[0] - m0[0], m1[1] - m0[1]), ux = (m1[0] - m0[0]) / L, uz = (m1[1] - m0[1]) / L;
    const hd = Math.min(Math.hypot(A0[0] - B0[0], A0[1] - B0[1]), Math.hypot(A1[0] - B1[0], A1[1] - B1[1])) / 2;
    const H = Math.min(top, E + hd * 1.55), ins = Math.min(hd * 0.9, L * 0.45);
    const R0 = [m0[0] + ux * ins, m0[1] + uz * ins], R1 = [m1[0] - ux * ins, m1[1] - uz * ins];
    const o = 0.6, push = (p, c) => { const dx = p[0] - c[0], dz = p[1] - c[1], l = Math.hypot(dx, dz); return [p[0] + dx / l * o, p[1] + dz / l * o]; };
    const cc = mid(m0, m1), a0 = push(A0, cc), a1 = push(A1, cc), b0 = push(B0, cc), b1 = push(B1, cc), y0 = E - 0.25;
    const V = (p, y) => [p[0], y, p[1]], tris = [];
    const T = (p, q, r) => tris.push(...p, ...q, ...r);
    const P0 = V(a0, y0), P1 = V(a1, y0), Q0 = V(b0, y0), Q1 = V(b1, y0), r0 = V(R0, H), r1 = V(R1, H);
    T(P0, P1, r1); T(P0, r1, r0); T(Q1, Q0, r0); T(Q1, r0, r1); T(Q0, P0, r0); T(P1, Q1, r1);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
    // make every face point upward
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) { const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      if (az * bx - ax * bz < 0) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } }
    g.computeVertexNormals(); b.add(tile, g);
    const cap = new THREE.BufferGeometry(); cap.setAttribute('position', new THREE.Float32BufferAttribute([...P0, ...Q0, ...Q1, ...P0, ...Q1, ...P1], 3)); cap.computeVertexNormals();   // the underside, never seen open
    strut(b, slate, V3(...r0), V3(...r1), 0.18, 0.18, 6);                    // the ridge
    if (!dorm) return;
    for (const [e0, e1] of [[A0, A1], [B1, B0]]) {                          // dormers on both slopes, two rows
      const eL = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]), n = Math.floor((eL - 2 * hd) / 7.6);
      for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
        const f = (i + 0.5 + (row ? 0.5 : 0)) / n; if (row && i === n - 1) continue;
        const ex = e0[0] + (e1[0] - e0[0]) * (hd + f * (eL - 2 * hd)) / eL, ez = e0[1] + (e1[1] - e0[1]) * (hd + f * (eL - 2 * hd)) / eL;
        // project onto the ridge line to find how far up the slope
        const t = ((ex - R0[0]) * (R1[0] - R0[0]) + (ez - R0[1]) * (R1[1] - R0[1])) / Math.max(1e-6, (R1[0] - R0[0]) ** 2 + (R1[1] - R0[1]) ** 2), rx = R0[0] + (R1[0] - R0[0]) * Math.max(0, Math.min(1, t)), rz = R0[1] + (R1[1] - R0[1]) * Math.max(0, Math.min(1, t));
        const k = row ? 0.55 : 0.22, x = ex + (rx - ex) * k, z = ez + (rz - ez) * k, y = y0 + (H - y0) * k, nx = ex - rx, nz = ez - rz, nl = Math.hypot(nx, nz), ang = Math.atan2(nx / nl, nz / nl);
        const s = row ? 0.75 : 1;
        const dg = new THREE.BoxGeometry(1.5 * s, 1.8 * s, 2.6 * s); dg.translate(0, 0.6 * s, -0.4 * s); dg.rotateY(ang); dg.translate(x, y, z); b.add(tile, dg);
        const fr = new THREE.PlaneGeometry(1.0 * s, 1.1 * s); fr.translate(0, 0.75 * s, 0.92 * s); fr.rotateY(ang); fr.translate(x, y, z); b.add(hash(x, z) < 0.15 ? win : glass, fr);
        const rg = new THREE.CylinderGeometry(0.01, 1.25 * s, 1.0 * s, 4, 1); rg.rotateY(Math.PI / 4); rg.scale(0.75, 1, 1.25); rg.translate(0, 2.0 * s, -0.4 * s); rg.rotateY(ang); rg.translate(x, y, z); b.add(tile, rg);
      }
    }
  };
  roof([-374.9, -144.6], [-263.8, -131.9], [-376.5, -121.0], [-267.7, -118.0]);           // north wing (the Elbe side)
  roof([-376.5, -121.0], [-379.5, -76.9], [-352.7, -118.9], [-351.5, -78.0]);             // west wing (the Green Vault)
  roof([-267.7, -118.0], [-280.2, -74.0], [-290.5, -116.0], [-299.3, -76.4]);             // east wing (the Riesensaal)
  roof([-383.0, -84.0], [-281.0, -75.0], [-384.6, -70.2], [-284.0, -62.0]);               // between the courts
  roof([-361.7, -59.9], [-340.4, -57.6], [-360.4, -71.5], [-340.0, -70.5], E + 11, false);
  roof([-343.0, -71.0], [-342.6, -47.0], [-331.0, -69.0], [-334.8, -47.3]);               // west of the Kleiner Hof
  roof([-283.7, -61.7], [-285.8, -41.5], [-295.5, -64.0], [-295.5, -45.9]);               // the gatehouse
  roof([-344.3, -27.0], [-288.5, -14.1], [-343.0, -47.0], [-285.8, -41.5]);               // south wing (Taschenberg)

  // ---- the Hausmannsturm, in its own frame: x along the north wing, z into the courtyard (south)
  const HT = new THREE.Group(); HT.position.set(-316.8, 0, -128.8); HT.rotation.y = -0.1138; CW.add(HT);
  const tb = new Build(), cop = copper;
  {
    const S = 7.1;                                                         // half the shaft
    tb.box(st, 2 * S, 37, 2 * S, 0, 0, 0);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) for (let y = 0; y < 37; y += 1.6) tb.box(stD, (y / 1.6) % 2 ? 1.4 : 0.9, 0.8, (y / 1.6) % 2 ? 0.9 : 1.4, sx * (S - 0.25), y, sz * (S - 0.25));   // the quoins
    const faces = [[0, S, 0, 1], [0, -S, 0, -1], [S, 0, 1, 0], [-S, 0, -1, 0]];
    for (const [fx, fz, nx, nz] of faces) for (const y of [21.5, 25.5]) for (const d of [-2.6, 2.6]) {
      const x = fx + (nz ? d : 0), z = fz + (nx ? d : 0), g0 = new THREE.ShapeGeometry(archS(1.6, 2.6), 8), g1 = new THREE.ShapeGeometry(archS(1.1, 2.2), 8);
      g0.rotateY(Math.atan2(nx, nz)); g0.translate(x + nx * 0.05, y - 0.2, z + nz * 0.05); tb.add(stD, g0); g1.rotateY(Math.atan2(nx, nz)); g1.translate(x + nx * 0.08, y, z + nz * 0.08); tb.add(M.dark, g1);
    }
    // the dials: red with gilt numerals, with hands that keep Dresden's time (live.kkClock)
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d');
    cx.fillStyle = hex(mix(P.red, P.maroon, 0.5).lerp(P.crust, 0.25)); cx.beginPath(); cx.arc(128, 128, 126, 0, 7); cx.fill();
    cx.strokeStyle = cx.fillStyle = hex(P.yellow); cx.lineWidth = 6; cx.beginPath(); cx.arc(128, 128, 120, 0, 7); cx.stroke(); cx.lineWidth = 2; cx.beginPath(); cx.arc(128, 128, 82, 0, 7); cx.stroke();
    cx.font = '600 26px Georgia, serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i * Math.PI / 6; cx.save(); cx.translate(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100); cx.rotate(a); cx.fillText(n, 0, 0); cx.restore(); });
    const dt = new THREE.CanvasTexture(cv); dt.colorSpace = THREE.SRGBColorSpace; dt.anisotropy = 8;
    const dial = new THREE.MeshStandardMaterial({ map: dt, roughness: 0.6, emissive: new THREE.Color(1, 0.85, 0.7), emissiveMap: dt, emissiveIntensity: 0 }); dial.userData.k = 0.45; live.windowMats.push(dial);
    const hands = [];
    for (const [fx, fz, nx, nz] of faces) {
      const ry = Math.atan2(nx, nz), Y = 32.2;
      const ring = new THREE.CircleGeometry(2.45, 32); ring.rotateY(ry); ring.translate(fx + nx * 0.05, Y, fz + nz * 0.05); tb.add(stD, ring);
      const dg = new THREE.CircleGeometry(2.1, 32); dg.rotateY(ry); dg.translate(fx + nx * 0.1, Y, fz + nz * 0.1); HT.add(new THREE.Mesh(dg, dial));
      const hg = new THREE.Group(); hg.position.set(fx + nx * 0.16, Y, fz + nz * 0.16); hg.rotation.y = ry; HT.add(hg);
      const hand = (L, wd) => { const g = new THREE.BoxGeometry(wd, L, 0.05); g.translate(0, L / 2 - 0.2, 0); const m = new THREE.Mesh(g, gold); hg.add(m); return m; };
      hands.push({ h: hand(1.85, 0.2), m: hand(1.2, 0.12) });                // here the hour hand is the big one (the courtyard dial)
    }
    live.kkClock = (live.kkClock || []).concat(hands);
    // the corbelled cornice and the gallery's balustrade at 38.6 m
    tb.box(st, 2 * S + 1.0, 0.8, 2 * S + 1.0, 0, 37.0, 0); tb.box(st, 2 * S + 1.8, 0.8, 2 * S + 1.8, 0, 37.8, 0);
    for (const [fx, fz, nx, nz] of faces) {
      const along = nz ? [1, 0] : [0, 1], L = 2 * S + 1.6;
      tb.box(st, nz ? L : 0.35, 0.18, nz ? 0.35 : L, fx + nx * 0.8, 38.6, fz + nz * 0.8); tb.box(st, nz ? L : 0.4, 0.18, nz ? 0.4 : L, fx + nx * 0.8, 39.6, fz + nz * 0.8);
      for (let k = -L / 2 + 0.3; k < L / 2; k += 0.45) tb.cyl(st, 0.09, 0.12, 0.82, fx + nx * 0.8 + along[0] * k, 38.78, fz + nz * 0.8 + along[1] * k, 6);
    }
    // the octagon: two storeys of arched windows and round ones, pilasters on its corners
    const OR = 5.9, oct = new THREE.CylinderGeometry(OR, OR, 16.4, 8); oct.rotateY(Math.PI / 8); oct.translate(0, 38.6 + 8.2, 0); tb.add(st, oct);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, nx = Math.sin(a), nz = Math.cos(a), ap = OR * Math.cos(Math.PI / 8), x = nx * ap, z = nz * ap;
      for (const [y, h, w] of [[41.0, 4.2, 1.6], [48.6, 3.4, 1.4]]) { const g0 = new THREE.ShapeGeometry(archS(w + 0.5, h + 0.3), 8), g1 = new THREE.ShapeGeometry(archS(w, h), 8);
        g0.rotateY(a); g0.translate(x + nx * 0.05, y - 0.15, z + nz * 0.05); tb.add(stD, g0); g1.rotateY(a); g1.translate(x + nx * 0.08, y, z + nz * 0.08); tb.add(hash(i, y) < 0.3 ? win : M.dark, g1); }
      const oc = new THREE.CircleGeometry(0.55, 16); oc.rotateY(a); oc.translate(x + nx * 0.08, 46.6, z + nz * 0.08); tb.add(M.dark, oc);
      const ca = a + Math.PI / 8; tb.box(stD, 0.7, 16.4, 0.7, Math.sin(ca) * OR, 38.6, Math.cos(ca) * OR, -ca);
    }
    const oc2 = new THREE.CylinderGeometry(OR + 0.6, OR + 0.6, 0.8, 8); oc2.rotateY(Math.PI / 8); oc2.translate(0, 55.0 - 0.4, 0); tb.add(st, oc2);
    // the Welsche Haube: an eight-sided bell, flared at its foot, with four oval dormers
    const haube = new THREE.LatheGeometry([[6.6, 0], [6.3, 0.6], [5.7, 1.8], [5.0, 3.2], [4.0, 5.0], [2.8, 6.6], [2.0, 8.0], [1.75, 9.6]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
    haube.rotateY(Math.PI / 8); haube.translate(0, 55.0, 0); tb.add(cop, haube);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, x = Math.sin(a) * 5.0, z = Math.cos(a) * 5.0;
      const dm = new THREE.BoxGeometry(1.4, 1.7, 1.6); dm.rotateY(a); dm.translate(Math.sin(a) * 4.9, 58.3, Math.cos(a) * 4.9); tb.add(cop, dm);
      const dc = new THREE.CylinderGeometry(0.85, 0.85, 1.6, 12, 1, false, 0, Math.PI); dc.rotateZ(Math.PI / 2); dc.rotateY(a + Math.PI / 2); dc.translate(Math.sin(a) * 4.9, 59.15, Math.cos(a) * 4.9); tb.add(cop, dc);
      const ow = new THREE.CircleGeometry(0.42, 12); ow.scale(0.75, 1.1, 1); ow.rotateY(a); ow.translate(Math.sin(a) * 5.71, 58.7, Math.cos(a) * 5.71); tb.add(M.dark, ow); }
    // the open lantern: eight posts with arches between floor and cornice
    tb.cyl(cop, 2.1, 2.1, 0.5, 0, 64.6, 0, 8);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; tb.box(cop, 0.45, 6.4, 0.45, Math.sin(a) * 1.85, 65.1, Math.cos(a) * 1.85, -a);
      const ar = new THREE.TorusGeometry(0.68, 0.12, 4, 10, Math.PI); ar.rotateY(a + Math.PI / 8 + Math.PI / 2); ar.translate(Math.sin(a + Math.PI / 8) * 1.75, 70.6, Math.cos(a + Math.PI / 8) * 1.75); tb.add(cop, ar); }
    tb.cyl(cop, 2.3, 2.0, 1.0, 0, 71.5, 0, 8);
    tb.lathe(cop, [[2.0, 0], [2.45, 1.4], [2.35, 2.6], [1.5, 4.0], [0.7, 5.2], [0.45, 6.2], [0.6, 7.0], [0.35, 8.0], [0.5, 9.0], [0.25, 10.5], [0.12, 14.5], [0.05, 27.8]], 0, 72.5, 0, 16);   // the onion, the neck and the needle
    const orb = new THREE.SphereGeometry(0.5, 14, 10); orb.translate(0, 94.0, 0); tb.add(gold, orb);
    tb.box(gold, 0.08, 4.5, 0.08, 0, 94.4, 0);
    const vane = new THREE.PlaneGeometry(1.6, 0.9); vane.translate(0.8, 97.6, 0); tb.add(gold, vane);
    // ---- the Altan on the courtyard face: four storeys of open arches, gilt capitals, frescoes behind, figures on top
    const A0 = S, A1 = S + 7.0, W = 9.2;
    const fres = canvasMat(512, 512, (x, w, h) => {
      const cols = [mix(P.red, P.peach, 0.3), mix(P.yellow, P.peach, 0.4), mix(P.blue, P.lav, 0.3), mix(P.green, P.teal, 0.3)].map(hex);
      x.fillStyle = hex(mix(P.peach, P.text, 0.35)); x.fillRect(0, 0, w, h);
      for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) { x.fillStyle = cols[(r + i) % 4]; const y = r * 128 + 20, xx = i * 85 + 8; x.fillRect(xx, y, 70, 90);
        x.fillStyle = hex(mix(P.peach, P.text, 0.5)); x.beginPath(); x.arc(xx + 35, y + 30, 10, 0, 7); x.fill(); x.fillRect(xx + 25, y + 42, 20, 40); }
    }, 0.4);
    { const g = new THREE.PlaneGeometry(2 * W, 20); g.translate(0, 10, A0 + 0.08); tb.add(fres, g); }
    for (let lv = 0; lv < 4; lv++) {
      const y = lv * 5;
      tb.box(st, 2 * W, 0.5, A1 - A0, 0, y + 4.5, (A0 + A1) / 2);                       // the floor above
      for (const x of [-W, -W / 3, W / 3, W]) { tb.box(st, 1.2, 4.5, 1.0, x, y, A1 - 0.5); tb.cyl(st, 0.3, 0.26, 3.2, x, y + 0.6, A1 + 0.15, 12); tb.box(gold, 0.75, 0.4, 0.75, x, y + 3.8, A1 + 0.15); }
      { const fs = new THREE.Shape(); fs.moveTo(-W, 0); fs.lineTo(W, 0); fs.lineTo(W, 4.5); fs.lineTo(-W, 4.5); fs.closePath();
        for (const x of [-W * 2 / 3, 0, W * 2 / 3]) { const h = new THREE.Path(), w = W / 3 - 0.75; h.moveTo(x - w, 0.0); h.lineTo(x + w, 0.0); h.lineTo(x + w, 2.6); h.absarc(x, 2.6, w, 0, Math.PI, false); h.closePath(); fs.holes.push(h); }
        const fg = new THREE.ExtrudeGeometry(fs, { depth: 0.8, bevelEnabled: false }); fg.translate(0, y, A1 - 1.0); tb.add(st, fg);
        for (const sx of [-W, W]) { const sd = new THREE.BoxGeometry(0.8, 4.5, A1 - A0); sd.translate(sx, y + 2.25, (A0 + A1) / 2); tb.add(st, sd); } }
      for (const [x0, x1, z0, z1] of [[-W, W, A1 - 0.2, A1 - 0.2], [-W, -W, A0, A1], [W, W, A0, A1]]) {                   // balustrades
        const L = Math.hypot(x1 - x0, z1 - z0); if (lv === 0) continue;
        tb.box(st, Math.max(0.3, x1 - x0), 0.15, Math.max(0.3, z1 - z0), (x0 + x1) / 2, y + 0.5, (z0 + z1) / 2); tb.box(st, Math.max(0.3, x1 - x0), 0.15, Math.max(0.3, z1 - z0), (x0 + x1) / 2, y + 1.5, (z0 + z1) / 2);
        for (let k = 0.3; k < L; k += 0.42) tb.cyl(st, 0.07, 0.1, 0.85, x0 + (x1 - x0) * k / L, y + 0.65, z0 + (z1 - z0) * k / L, 6);
      }
    }
    for (let i = 0; i < 4; i++) figure(tb, gold, -W + i * W * 2 / 3, 20.0, A1 - 0.4, 1.9, 0.3 + 0.3 * i);
    { const sl = new THREE.BoxGeometry(2 * W + 0.8, 0.3, 7.8); sl.rotateX(0.38); sl.translate(0, 21.8, (A0 + A1) / 2); tb.add(cop, sl); tb.box(st, 2 * W + 0.4, 0.8, 0.9, 0, 20.0, A1 - 0.5); }
    tb.done(HT);
  }
  // ---- the four Wendelsteine in the courtyard's corners: round, in sgraffito, windows climbing with the stair
  for (const [x, z, r, cone] of [[-349.3, -122.3, 3.45, false], [-286.0, -115.2, 3.45, true], [-296.1, -77.4, 3.3, false], [-355.3, -84.2, 3.2, false]]) {
    const sgW = canvasMat(256, 256, (c, w, h) => { c.fillStyle = hex(mix(P.s1, P.o1, 0.45).lerp(P.blue, 0.08)); c.fillRect(0, 0, w, h); c.strokeStyle = hex(mix(P.text, P.yellow, 0.08)); c.lineWidth = 3;
      for (let i = 0; i < 8; i++) { c.strokeRect(i * 32 + 3, 10, 26, 236); c.beginPath(); c.arc(i * 32 + 16, 60, 7, 0, 7); c.stroke(); } });
    const body = new THREE.CylinderGeometry(r, r, 25, 24, 1, true); body.translate(x, 12.5, z); b.add(sgW, body);
    b.cyl(st, r + 0.3, r + 0.3, 0.6, x, 0, z, 24); b.cyl(st, r + 0.35, r + 0.35, 0.6, x, 24.6, z, 24);
    for (let k = 0; k < 9; k++) { const a = k * 0.85 + Math.atan2(-117 - z, -320 - x) - 3.4, y = 1.6 + k * 2.4, nx = Math.cos(a), nz = Math.sin(a);
      const g = new THREE.ShapeGeometry(rect(0.9, 1.6), 4); g.rotateY(Math.atan2(nx, nz)); g.translate(x + nx * (r + 0.05), y, z + nz * (r + 0.05)); b.add(M.dark, g); }
    { const g = new THREE.ShapeGeometry(archS(1.8, 3.0), 8), a = Math.atan2(-100 - z, -320 - x); g.rotateY(Math.atan2(Math.cos(a), Math.sin(a))); g.translate(x + Math.cos(a) * (r + 0.06), 0, z + Math.sin(a) * (r + 0.06)); b.add(M.dark, g); }
    b.cyl(st, r - 0.2, r - 0.2, 3.0, x, 25.2, z, 16);                                        // the lantern storey
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, g = new THREE.ShapeGeometry(archS(1.0, 2.0), 6); g.rotateY(a); g.translate(x + Math.sin(a) * (r - 0.15), 25.6, z + Math.cos(a) * (r - 0.15)); b.add(M.dark, g); }
    if (cone) b.lathe(slate, [[r + 0.4, 0], [r * 0.6, 3], [0.3, 10], [0.05, 12.5]], x, 28.2, z, 16);
    else { b.lathe(slate, [[r + 0.4, 0], [r + 0.2, 1.0], [r * 0.75, 2.6], [r * 0.3, 3.8], [0.35, 4.4], [0.5, 5.0], [0.12, 6.0], [0.04, 8.5]], x, 28.2, z, 16); }
  }
  // ---- the wall dormers of the courtyard: three bays wide, two storeys, a volute gable with obelisks
  for (const [p0, p1, cxz] of [[[-344.3, -124.3], [-289.7, -118.2], -339.5], [[-352.7, -118.9], [-356.5, -87.2], -103.0]]) {
    const dx = p1[0] - p0[0], dz = p1[1] - p0[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const f = Math.abs(dx) > Math.abs(dz) ? (cxz - p0[0]) / dx : (cxz - p0[1]) / dz, mx = p0[0] + dx * f, mz = p0[1] + dz * f;
    let nx = -uz, nz = ux; if (!inside([mx + nx * 2, mz + nz * 2], GH)) { nx = -nx; nz = -nz; }
    const G = new THREE.Group(); G.position.set(mx, 0, mz); G.rotation.y = Math.atan2(nx, nz); CW.add(G);   // local z: into the courtyard, x along the wall
    const gb = new Build(), W = 5.8;
    const s = new THREE.Shape(); s.moveTo(-W, E - 0.6); s.lineTo(W, E - 0.6); s.lineTo(W, 25.2); s.lineTo(W - 1.6, 25.2); s.lineTo(W - 1.6, 28.4); s.lineTo(W - 3.2, 28.4); s.lineTo(W - 3.2, 31.0); s.lineTo(1.2, 31.0); s.lineTo(0, 32.6); s.lineTo(-1.2, 31.0);
    s.lineTo(-W + 3.2, 31.0); s.lineTo(-W + 3.2, 28.4); s.lineTo(-W + 1.6, 28.4); s.lineTo(-W + 1.6, 25.2); s.lineTo(-W, 25.2); s.closePath();
    const sgD = canvasMat(256, 256, (c, w, h) => { c.fillStyle = hex(mix(P.text, P.yellow, 0.08)); c.fillRect(0, 0, w, h); c.strokeStyle = hex(mix(P.s1, P.o1, 0.45)); c.lineWidth = 3;
      for (let i = 0; i < 4; i++) { c.strokeRect(i * 64 + 6, 8, 52, 240); c.beginPath(); c.arc(i * 64 + 32, 50, 12, 0, 7); c.stroke(); } });
    const fg = new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: false }); fg.translate(0, 0, -0.6); gb.add(st, fg);
    const ff = new THREE.ShapeGeometry(s); const uv = ff.attributes.uv, pos = ff.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 4, pos.getY(i) / 4); ff.translate(0, 0, 0.22); gb.add(sgD, ff);
    for (const y of [E + 0.6, 21.8]) for (const x of [-3.4, 0, 3.4]) { const g = new THREE.ShapeGeometry(rect(1.3, 2.2), 4); g.translate(x, y, 0.26); gb.add(hash(x, y) < 0.3 ? win : glass, g); const fr = new THREE.BoxGeometry(1.6, 0.15, 0.2); fr.translate(x, y - 0.1, 0.28); gb.add(greenF, fr); }
    for (const [x, y] of [[-W + 0.2, 25.2], [W - 0.2, 25.2], [-W + 1.8, 28.4], [W - 1.8, 28.4], [-W + 3.4, 31.0], [W - 3.4, 31.0]]) { gb.box(st, 0.5, 0.3, 0.5, x, y, -0.2); gb.cyl(st, 0.22, 0.04, 1.6, x, y + 0.3, -0.2, 4); }
    for (const sx of [-1, 1]) for (const [x, y] of [[W - 0.8, 25.2], [W - 2.4, 28.4]]) { const v = new THREE.TorusGeometry(0.7, 0.2, 5, 10, Math.PI * 1.5); v.translate(sx * x, y + 0.2, -0.2); gb.add(st, v); }
    figure(gb, gold, 0, 32.6, -0.2, 1.4, 0.5);
    { const rs = new THREE.Shape(); rs.moveTo(-W - 0.3, 25.0); rs.lineTo(W + 0.3, 25.0); rs.lineTo(0, 30.6); rs.closePath(); const rg = new THREE.ExtrudeGeometry(rs, { depth: 8, bevelEnabled: false }); rg.translate(0, 0, -8.6); gb.add(tile, rg); }
    gb.done(G);
  }
  // ---- the corner towers on the west front (square, then eight-sided, with a copper lantern), and the south's round ones
  for (const [x, z] of [[-373.5, -140.5], [-381.0, -74.5]]) {
    b.box(st, 7.4, 19, 7.4, x, 0, z, 0.06); b.box(st, 8.0, 0.8, 8.0, x, 18.5, z, 0.06);
    const o = new THREE.CylinderGeometry(3.4, 3.6, 12, 8); o.rotateY(Math.PI / 8); o.translate(x, 25.3, z); b.add(st, o);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, g = new THREE.ShapeGeometry(archS(1.1, 2.6), 6); g.rotateY(a); g.translate(x + Math.sin(a) * 3.2, 24.0, z + Math.cos(a) * 3.2); b.add(M.dark, g); }
    b.cyl(st, 3.9, 3.9, 0.6, x, 31.2, z, 8);
    b.lathe(cop, [[3.6, 0], [3.0, 1.0], [1.6, 2.0], [1.0, 2.6], [1.0, 4.0], [1.6, 4.6], [1.5, 5.6], [0.6, 6.6], [0.08, 9.0]], x, 31.8, z, 8);
  }
  for (const [x, z] of [[-341.6, -29.2], [-292.3, -16.6]]) {
    b.cyl(st, 4.5, 4.5, 26, x, 0, z, 24); b.cyl(st, 4.9, 4.9, 0.8, x, 25.4, z, 24);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; for (const y of [6.3, 10.7, 14.5, 19.5]) { const g = new THREE.ShapeGeometry(rect(1.2, 2.2), 4); g.rotateY(a); g.translate(x + Math.sin(a) * 4.52, y, z + Math.cos(a) * 4.52); b.add(hash(i, y) < 0.25 ? win : glass, g); } }
    b.lathe(cop, [[4.6, 0], [4.3, 1.4], [3.4, 3.2], [1.8, 4.6], [0.9, 5.2], [0.9, 6.2], [0.08, 8.4]], x, 26.2, z, 24);
  }
  // ---- the Kleiner Schlosshof's roof: a shell of 256 rhombic air cushions on a steel lattice, glowing faintly at night
  {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
    c.fillStyle = hex(mix(P.text, P.sky, 0.25)); c.fillRect(0, 0, 256, 256); c.strokeStyle = hex(mix(P.s1, P.o1, 0.4)); c.lineWidth = 5;
    for (let i = -256; i <= 512; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 256, 256); c.stroke(); c.beginPath(); c.moveTo(i, 256); c.lineTo(i + 256, 0); c.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 3);
    const etfe = new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: 0.78, roughness: 0.3, metalness: 0.1, emissive: new THREE.Color(1, 0.95, 0.88), emissiveMap: t, emissiveIntensity: 0 });
    etfe.userData.k = 0.3; live.windowMats.push(etfe);
    // the shell follows the courtyard's own outline: its edge sits on the eaves all round, rising to 5.5 m in the middle
    t.repeat.set(1, 1);
    // the cushion's edge: the courtyard outline pushed 5 m out under the roofs' eaves
    let A2 = 0; KH.forEach(([x, z], i) => { const [x2, z2] = KH[(i + 1) % KH.length]; A2 += x * z2 - x2 * z; });
    const nrm = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); return [Math.sign(A2) * (q[1] - p[1]) / L, -Math.sign(A2) * (q[0] - p[0]) / L]; };
    const RIM = KH.map((p, i) => { const pr = KH[(i + KH.length - 1) % KH.length], nx = KH[(i + 1) % KH.length], n1 = nrm(pr, p), n2 = nrm(p, nx);
      let mx = n1[0] + n2[0], mz = n1[1] + n2[1]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml; const k = Math.min(2, 1 / Math.max(0.5, mx * n1[0] + mz * n1[1])); return [p[0] + mx * 5 * k, p[1] + mz * 5 * k]; });
    const inPoly = (x, z) => { let c = false; for (let i = 0, j = RIM.length - 1; i < RIM.length; j = i++) { const [xi, zi] = RIM[i], [xj, zj] = RIM[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const near = (x, z) => { let bd = 1e9, bp = null; RIM.forEach(([ax, az], i) => { const [bx, bz] = RIM[(i + 1) % RIM.length], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), px = ax + dx * u, pz = az + dz * u, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; bp = [px, pz]; } }); return [bd, bp]; };
    let xa = 1e9, xb = -1e9, za = 1e9, zb = -1e9; for (const [x, z] of RIM) { xa = Math.min(xa, x); xb = Math.max(xb, x); za = Math.min(za, z); zb = Math.max(zb, z); }
    const G = 0.7, X0 = xa - 1, Z0 = za - 1, NX = Math.ceil((xb - xa + 2) / G), NZ = Math.ceil((zb - za + 2) / G), V = [], IN = [];
    // an inflated membrane: the height solves the Laplacian with a constant pressure, zero on the rim (smooth, no ridges)
    const H = new Float32Array((NX + 1) * (NZ + 1)), at = (i, j) => j * (NX + 1) + i;
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) IN.push(inPoly(X0 + i * G, Z0 + j * G));
    for (let it = 0; it < 600; it++) for (let j = 1; j < NZ; j++) for (let i = 1; i < NX; i++) { const k = at(i, j); if (IN[k]) H[k] = (H[k - 1] + H[k + 1] + H[k - NX - 1] + H[k + NX + 1]) / 4 + 0.02; }
    let HM = 0; for (const h of H) HM = Math.max(HM, h);
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { const x = X0 + i * G, z = Z0 + j * G, k = at(i, j), [, p] = near(x, z);
      V.push(IN[k] ? [x, E + 0.25 + 5.5 * H[k] / HM, z] : [p[0], E + 0.25, p[1]]); }
    const pos = [], uv = [], id = (i, j) => j * (NX + 1) + i;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const q = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
      for (const tr of [[0, 2, 1], [0, 3, 2]]) { if (!tr.some((k) => IN[q[k]])) continue; for (const k of tr) { const v = V[q[k]]; pos.push(...v); uv.push(v[0] / 26, v[2] / 26); } } }
    const d = new THREE.BufferGeometry(); d.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); d.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); d.computeVertexNormals();
    const m = new THREE.Mesh(d, etfe); CW.add(m);
    // the steel edge beam round the courtyard
    KH.forEach(([ax, az], i) => { const [bx, bz] = KH[(i + 1) % KH.length], L = Math.hypot(bx - ax, bz - az); b.box(slate, L + 0.3, 0.35, 0.35, (ax + bx) / 2, E - 0.2, (az + bz) / 2, -Math.atan2(bz - az, bx - ax)); });
  }
  // ---- the Georgenbau: the walls, its roofs, the show gable over Schlossplatz with Duke Georg, the gate, the towers
  {
    const GB = [[-255.1, -104.2], [-252.1, -110.7], [-265.4, -116.9], [-261.1, -137.4], [-256.8, -147.7], [-248.1, -145.6], [-234.6, -138.3], [-235.2, -134.3], [-224.7, -127.1], [-231.9, -118.5], [-237.9, -122.2], [-243.1, -111.4], [-246.0, -99.9]];
    const sh = new THREE.Shape(GB.map(([x, z]) => new THREE.Vector2(x, z))); const e = new THREE.ExtrudeGeometry(sh, { depth: 20, bevelEnabled: false }); e.rotateX(Math.PI / 2); e.translate(0, 20, 0); b.add(st, e);
    for (const { p, q, L, n } of edges(GB, true)) {
      const a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]), mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      b.box(stD, L + 0.5, 1.4, 0.7, mx + n[0] * 0.2, 0, mz + n[1] * 0.2, a); b.box(st, L + 1.0, 0.9, 1.2, mx + n[0] * 0.35, 19.1, mz + n[1] * 0.35, a);
      const k = Math.floor((L - 2) / 3.8); for (let i = 0; i < k; i++) { const f = (i + 0.5) / k, x = p[0] + (q[0] - p[0]) * f, z = p[1] + (q[1] - p[1]) * f;
        if (n[1] < -0.8 && Math.abs(x + 245.7) < 12.5) continue; for (const y of [2.2, 6.6, 11.0, 15.2]) windowAt(x, z, n, y, 1.4, y > 15 ? 2.3 : 2.7, st, M.dark, 0.25, y < 3); }
    }
    roof([-265.0, -117.0], [-262.0, -134.0], [-243.5, -110.0], [-240.0, -124.0], 26, false);
    roof([-252.5, -110.5], [-255.1, -104.2], [-243.1, -111.4], [-246.0, -99.9], 25, false);
    roof([-237.9, -122.2], [-224.7, -127.1], [-243.0, -128.0], [-232.0, -133.0], 25, false);
    // the gable block over Schlossplatz: gabled roof running back from the show gable
    const N0 = [-256.8, -147.7], N1 = [-234.6, -138.3], S0 = [-261.8, -133.8], S1 = [-240.7, -124.0];
    const G = new THREE.Group(); G.position.set((N0[0] + N1[0]) / 2, 0, (N0[1] + N1[1]) / 2); G.rotation.y = -Math.atan2(N1[1] - N0[1], N1[0] - N0[0]) + Math.PI; CW.add(G);   // local +z out over Schlossplatz
    G.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), G.rotation.y), 1.0);   // a risalit, a metre proud of the walls
    const gb = new Build(), W = 12.0, D = 15.5;
    gb.box(st, 2 * W, 20, 2.2, 0, 0, -1.1); gb.box(st, 2 * W + 0.8, 0.9, 2.8, 0, 19.1, -1.0);
    const rs = new THREE.Shape(); rs.moveTo(-W - 0.5, 20); rs.lineTo(W + 0.5, 20); rs.lineTo(0, 33); rs.closePath();
    const rr = new THREE.ExtrudeGeometry(rs, { depth: D - 0.8, bevelEnabled: false }); rr.translate(0, 0, -D); gb.add(tile, rr);
    // the show gable, three tiers of volutes and obelisks, Duke Georg on horseback in the middle tier
    const s = new THREE.Shape(); s.moveTo(-W, 19.8); s.lineTo(W, 19.8); s.lineTo(W, 24.8); s.lineTo(W - 3, 24.8); s.lineTo(W - 3, 29.6); s.lineTo(W - 6, 29.6); s.lineTo(W - 6, 34.0); s.lineTo(W - 8.5, 34.0); s.lineTo(0, 38.2);
    s.lineTo(-W + 8.5, 34.0); s.lineTo(-W + 6, 34.0); s.lineTo(-W + 6, 29.6); s.lineTo(-W + 3, 29.6); s.lineTo(-W + 3, 24.8); s.lineTo(-W, 24.8); s.closePath();
    const sg = new THREE.ExtrudeGeometry(s, { depth: 1.0, bevelEnabled: false }); sg.translate(0, 0, -0.6); gb.add(st, sg);
    for (const [y, w] of [[19.6, W + 0.4], [24.6, W - 2.6], [29.4, W - 5.6], [33.8, W - 8.1]]) gb.box(stD, 2 * w, 0.4, 1.4, 0, y, 0.2);
    for (const sx of [-1, 1]) for (const [x, y] of [[W - 1.5, 24.8], [W - 4.5, 29.6], [W - 7.2, 34.0]]) {
      const vs = new THREE.Shape(); vs.moveTo(0, 0); vs.lineTo(1.5, 0); vs.absarc(0, 0, 1.5, 0, Math.PI / 2, false); vs.closePath();
      const v = new THREE.ExtrudeGeometry(vs, { depth: 0.8, bevelEnabled: false }); if (sx < 0) v.scale(-1, 1, 1); v.translate(sx * (x - 1.5), y, -0.2); gb.add(st, v);
      const eye = new THREE.CylinderGeometry(0.35, 0.35, 0.3, 10); eye.rotateX(Math.PI / 2); eye.translate(sx * (x - 0.1), y + 0.35, 0.7); gb.add(stD, eye);
      gb.box(st, 0.6, 0.3, 0.6, sx * (x + 1.4), y, 0.5); gb.cyl(st, 0.26, 0.04, 2.2, sx * (x + 1.4), y + 0.3, 0.5, 4);
    }
    for (const [y, xs] of [[21.0, [-9, -6, -3, 3, 6, 9]], [30.4, [-3.5, 3.5]], [34.8, [0]]]) for (const x of xs) { const g = new THREE.ShapeGeometry(archS(1.2, 2.4), 6); g.translate(x, y, 0.45); gb.add(hash(x, y) < 0.3 ? win : glass, g); }
    { const n = new THREE.ShapeGeometry(archS(3.6, 4.4), 8); n.translate(0, 25.2, 0.43); gb.add(M.dark, n);
      const horse = new THREE.SphereGeometry(1, 12, 8); horse.scale(1.05, 0.48, 0.42); horse.translate(0, 26.9, 0.9); gb.add(stD, horse);
      strut(gb, stD, V3(0.75, 27.0, 0.9), V3(1.25, 27.9, 0.9), 0.3, 0.2, 6);
      for (const x of [-0.7, 0.7]) for (const z of [0.75, 1.05]) gb.cyl(stD, 0.1, 0.1, 1.2, x, 25.4, z, 5);
      const hd = new THREE.SphereGeometry(0.3, 8, 6); hd.scale(1.6, 0.9, 0.8); hd.translate(1.5, 27.85, 0.9); gb.add(stD, hd);
      figure(gb, stD, -0.1, 27.2, 0.9, 1.5, 0.6); }
    // four storeys of windows and the gate with its three arches below
    for (let i = -2; i <= 2; i++) for (const y of [6.6, 11.0, 15.2]) { const g0 = new THREE.ShapeGeometry(rect(1.9, 2.9), 4), g1 = new THREE.ShapeGeometry(rect(1.4, 2.5), 4); g0.translate(i * 4.6, y - 0.2, 0.03); g1.translate(i * 4.6, y, 0.06); gb.add(stD, g0); gb.add(hash(i, y) < 0.3 ? win : glass, g1); }
    for (const [x, w, h] of [[-5.5, 2.6, 4.2], [0, 4.4, 6.0], [5.5, 2.6, 4.2]]) { const g0 = new THREE.ShapeGeometry(archS(w + 1.0, h + 0.5), 8), g1 = new THREE.ShapeGeometry(archS(w, h), 8); g0.translate(x, 0, 0.03); g1.translate(x, 0, 0.06); gb.add(stD, g0); gb.add(M.dark, g1); }
    for (const x of [-2.9, 2.9]) { gb.cyl(stD, 0.35, 0.3, 5.4, x, 0.4, 0.45, 10); }
    gb.done(G);
    // the round lantern tower behind the gable and the two corner oriels
    b.cyl(st, 3.0, 3.0, 28, -248.7, 0, -134.7, 20); b.cyl(st, 3.4, 3.4, 0.6, -248.7, 27.6, -134.7, 20);
    b.lathe(cop, [[3.2, 0], [3.0, 2.0], [2.3, 4.6], [1.2, 6.6], [0.8, 7.4], [0.8, 9.0], [1.0, 9.4], [0.5, 10.6], [0.06, 12.4]], -248.7, 28.2, -134.7, 20);
    for (const [x, z] of [[-255.2, -147.8], [-233.3, -137.5]]) {
      b.lathe(stD, [[0.4, 0], [1.4, 1.2], [2.0, 2.6]], x, 6.4, z, 16); b.cyl(st, 2.0, 2.0, 11.4, x, 9.0, z, 16);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; for (const y of [11.0, 15.0]) { const g = new THREE.ShapeGeometry(rect(0.8, 2.0), 4); g.rotateY(a); g.translate(x + Math.sin(a) * 2.02, y, z + Math.cos(a) * 2.02); b.add(glass, g); } }
      b.lathe(cop, [[2.2, 0], [1.9, 1.0], [1.0, 2.0], [0.35, 2.4], [0.06, 3.6]], x, 20.4, z, 16);
    }
  }
  // ---- the bridge across to the Hofkirche: a gallery on arches
  { const a = Math.atan2(-(-147.5 + 134.0), -304.6 + 302.6);
    b.box(st, 2.8, 3.6, 13.8, -303.6, 3.0, -140.8, Math.atan2(-304.6 + 302.6, -147.5 + 134.0)); b.box(tile, 3.4, 0.5, 14.2, -303.6, 6.6, -140.8, Math.atan2(-304.6 + 302.6, -147.5 + 134.0)); }
  b.done(CW);
  SIGHTS.schloss = { at: [-316.8, -128.8], h: 100, ay: 85, pts: LM['Residenzschloss'] ? LM['Residenzschloss'].pts : null };
}
// ---------------------------------------------------------------------------------------------- the Albertinum
// The old arsenal (1559–63), rebuilt by Carl Adolf Canzler as a museum in Italian High Renaissance forms (1884–89):
// rusticated ground floor, banded piano nobile with tabernacle windows, smooth top floor with paired windows, a deep
// cornice and a low attic; central risalits with pediments and bronze groups (the winged group over the terrace front
// with its inscription, Saxonia toward Tzschirnerplatz, the ruler's fame over Salzgasse); toward the Brühlsche Terrasse
// the tall arched windows of the sculpture hall and the blind upper storey with its friezes and medallions. Red tile
// roofs. Over the courtyard floats Volker Staab's "Arche" (2010): a two-storey depot, 17 m above the court, its top
// level with the ridges, dark on top, set off from the old roofs by narrow glazed joints that glow at night.
// Frame: x along the long side toward the south-east, z across toward Salzgasse (the terrace lies at -z).
{
  const G = new THREE.Group(); G.position.set(194.2, 0, -18.3); G.rotation.y = Math.atan2(-0.7311, 0.6823); CITY.add(G);
  const b = new Build(), st = sandMat(0.07), stD = sandMat(0.18, [2.0, 2.0]); STONES.push(st, stD);
  const tile = boxMat({ map: tex('roof'), tile: [2.6, 2.6], color: mix(P.maroon, P.peach, 0.5).lerp(P.o1, 0.12), rough: 0.85, bump: 0.02 });
  const glass = boxMat({ color: mix(P.s0, P.blue, 0.2), rough: 0.25, metal: 0.3, bump: 0 }), win = lit(mix(P.yellow, P.peach, 0.35), 0.6);
  const bron = M.bronze, E = 20.6, RIDGE = 27.6;
  const OUT = [[-58.5, -27.9], [-48.7, -28.5], [-48.7, -29.6], [-42.2, -29.6], [-42.2, -28.5], [-13.2, -28.5], [-13.2, -33.9], [5.9, -33.9], [5.9, -28.5], [35.0, -28.5], [35.0, -29.6], [41.3, -29.6], [41.3, -28.5], [50.1, -27.9],
    [53.1, -5.5], [54.6, -5.5], [56.0, 5.5], [54.5, 5.5], [57.5, 27.7], [14.2, 27.7], [14.2, 29.3], [-4.1, 29.3], [-4.1, 27.8], [-49.1, 28.1]];
  const CT = [[-40.9, -15.5], [40.0, -15.5], [41.0, 12.5], [-40.0, 12.5]];
  {
    const sh = new THREE.Shape(OUT.map(([x, z]) => new THREE.Vector2(x, z))); sh.holes.push(new THREE.Path(CT.map(([x, z]) => new THREE.Vector2(x, z))));
    const e = new THREE.ExtrudeGeometry(sh, { depth: E, bevelEnabled: false }); e.rotateX(Math.PI / 2); e.translate(0, E, 0); b.add(st, e);
  }
  const ring = OUT, inside = (p) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) c = !c; } return c; };
  const archS = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return s; };
  const rect = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath(); return s; };
  const put = (mat, geo, x, y, z, n, out) => { geo.rotateY(Math.atan2(n[0], n[1])); geo.translate(x + n[0] * out, y, z + n[1] * out); b.add(mat, geo); };
  const hash = (a, c) => { const s = Math.sin(a * 12.9898 + c * 78.233) * 43758.5453; return s - Math.floor(s); };
  // ---- the façades, edge by edge: rustication, banding, three kinds of windows, cornice and attic
  for (let i = 0; i < OUT.length; i++) {
    const p = OUT[i], q = OUT[(i + 1) % OUT.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1) continue;
    let n = [(q[1] - p[1]) / L, -(q[0] - p[0]) / L]; if (inside([(p[0] + q[0]) / 2 + n[0] * 0.3, (p[1] + q[1]) / 2 + n[1] * 0.3])) n = [-n[0], -n[1]];
    const a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]), mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    b.box(stD, L + 0.5, 7.3, 0.5, mx + n[0] * 0.2, 0, mz + n[1] * 0.2, a);
    for (let y = 0.9; y < 7.2; y += 0.9) b.box(st, L + 0.55, 0.12, 0.55, mx + n[0] * 0.21, y, mz + n[1] * 0.21, a);   // the rustication's joints
    for (let y = 7.3; y < 15; y += 1.5) b.box(stD, L + 0.3, 0.75, 0.32, mx + n[0] * 0.1, y, mz + n[1] * 0.1, a);   // the banded piano nobile
    b.box(st, L + 0.6, 0.6, 0.7, mx + n[0] * 0.25, 7.3, mz + n[1] * 0.25, a); b.box(st, L + 0.6, 0.5, 0.7, mx + n[0] * 0.25, 15.0, mz + n[1] * 0.25, a);
    b.box(st, L + 1.6, 1.0, 1.7, mx + n[0] * 0.55, E - 1.0, mz + n[1] * 0.55, a); b.box(stD, L + 1.0, 0.5, 1.1, mx + n[0] * 0.35, E - 1.5, mz + n[1] * 0.35, a);
    b.box(st, L + 0.4, 0.9, 0.6, mx + n[0] * 0.05, E, mz + n[1] * 0.05, a);           // the low attic
    const terrace = n[1] < -0.9, k = Math.floor((L - 1.5) / 5.9); if (k < 1) continue;
    for (let j = 0; j < k; j++) {
      const f = (j + 0.5) / k, x = p[0] + (q[0] - p[0]) * f, z = p[1] + (q[1] - p[1]) * f;
      if (terrace) {                                                          // the sculpture hall: tall arches; above, medallions and reliefs
        put(stD, new THREE.ShapeGeometry(archS(3.2, 6.6), 8), x, 0.6, z, n, 0.5); put(hash(x, z) < 0.5 ? win : glass, new THREE.ShapeGeometry(archS(2.5, 6.0), 8), x, 0.8, z, n, 0.53);
        put(stD, new THREE.CircleGeometry(1.25, 20), x, 11.2, z, n, 0.36); put(bron, new THREE.CircleGeometry(0.95, 20), x, 11.2, z, n, 0.4);
        put(stD, new THREE.ShapeGeometry(rect(4.4, 1.6), 4), x, 15.9, z, n, 0.06);
        for (let r = -1.8; r <= 1.8; r += 0.6) put(st, new THREE.CircleGeometry(0.22, 8), x + r * (q[0] - p[0]) / L, 16.7, z + r * (q[1] - p[1]) / L, n, 0.08);
      } else {
        put(stD, new THREE.ShapeGeometry(archS(2.2, 4.4), 8), x, 1.4, z, n, 0.5); put(hash(x, z) < 0.25 ? win : glass, new THREE.ShapeGeometry(archS(1.6, 3.9), 8), x, 1.6, z, n, 0.53);
        put(st, new THREE.ShapeGeometry(rect(2.8, 4.8), 4), x, 8.6, z, n, 0.35); put(hash(z, x) < 0.35 ? win : glass, new THREE.ShapeGeometry(rect(1.8, 3.9), 4), x, 9.0, z, n, 0.38);
        for (const s of [-1, 1]) { const c = new THREE.CylinderGeometry(0.2, 0.2, 4.4, 8); c.translate(s * 1.25, 2.2, 0); put(st, c, x, 8.8, z, n, 0.5); }
        const tri = new THREE.Shape(); tri.moveTo(-1.7, 0); tri.lineTo(1.7, 0); tri.lineTo(0, 0.9); tri.closePath();
        const pd = new THREE.ExtrudeGeometry(tri, { depth: 0.4, bevelEnabled: false }); put(st, pd, x, 13.5, z, n, 0.3);
        for (const s of [-0.55, 0.55]) { const g = new THREE.ShapeGeometry(rect(0.85, 2.6), 4); g.translate(s, 0, 0); put(hash(x + s, z) < 0.3 ? win : glass, g, x, 16.2, z, n, 0.06); }
      }
    }
  }
  // ---- the risalits: pediments, attics, inscriptions and the bronze groups on top
  const lettering = (text, w, h) => { const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128; const c = cv.getContext('2d');
    c.fillStyle = '#' + mix(P.text, P.yellow, 0.25).lerp(P.o1, 0.25).getHexString(); c.fillRect(0, 0, 1024, 128); c.fillStyle = '#' + mix(P.s0, P.crust, 0.3).getHexString();
    c.font = '600 84px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 512, 68);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const g = new THREE.PlaneGeometry(w, h); return [new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }), g]; };
  const group = (x, y, z, wings) => {                                       // a bronze group: a central figure on a plinth, two beside her
    b.box(st, 3.2, 1.0, 2.0, x, y, z); figure(b, bron, x, y + 1.0, z, 3.6, 0.9); figure(b, bron, x - 1.1, y + 1.0, z + 0.2, 2.4, 0.3); figure(b, bron, x + 1.1, y + 1.0, z + 0.2, 2.4, 1.2);
    if (wings) for (const s of [-1, 1]) { const w = new THREE.PlaneGeometry(1.4, 2.2); w.rotateZ(s * 0.5); w.translate(x + s * 0.8, y + 3.8, z + 0.2); b.add(bron, w); const w2 = w.clone(); w2.rotateY(Math.PI); b.add(bron, w2); }
  };
  // terrace front (-z): pediment, inscription, the winged group
  { const x0 = -13.2, x1 = 5.9, z = -33.9, cx = (x0 + x1) / 2;
    b.box(st, x1 - x0, 4.6, 1.2, cx, E, z + 0.6);
    const tri = new THREE.Shape(); tri.moveTo(x0 - 0.5, 0); tri.lineTo(x1 + 0.5, 0); tri.lineTo(cx, 3.4); tri.closePath(); const pd = new THREE.ExtrudeGeometry(tri, { depth: 1.6, bevelEnabled: false }); pd.translate(0, E + 4.6, z - 0.2); b.add(st, pd);
    const [lm, lg] = lettering('ALBERTINVM', 12, 1.5); lg.rotateY(Math.PI); lg.translate(cx, E + 2.4, z - 0.06); b.add(lm, lg);
    for (const x of [x0 + 0.6, x1 - 0.6]) b.box(stD, 1.0, E + 4.6, 0.6, x, 0, z - 0.3);
    group(cx, E + 8.0, z + 0.6, true); }
  // Salzgasse (+z) and Tzschirnerplatz (+x): attics and their groups
  { const x0 = -4.1, x1 = 14.2, z = 29.3, cx = (x0 + x1) / 2; b.box(st, x1 - x0, 4.0, 1.2, cx, E, z - 0.6); const tri = new THREE.Shape(); tri.moveTo(x0 - 0.4, 0); tri.lineTo(x1 + 0.4, 0); tri.lineTo(cx, 2.8); tri.closePath();
    const pd = new THREE.ExtrudeGeometry(tri, { depth: 1.4, bevelEnabled: false }); pd.translate(0, E + 4.0, z - 1.2); b.add(st, pd); group(cx, E + 6.8, z - 0.6, false); }
  { const x = 55.9, cz = 0; b.box(st, 1.2, 4.0, 11.0, x - 0.6, E, cz); group(x - 0.6, E + 4.0, cz, false); }
  // the Georg-Treu-Platz front (-x): its attic with the cartouche, the lettering, and the two old portals of the arsenal
  { const x = -53.8, cz = 0; b.box(st, 1.2, 4.6, 12.0, x + 0.6, E, cz);
    const [lm, lg] = lettering('ALBERTINVM', 9, 1.2); lg.rotateY(-Math.PI / 2); lg.translate(x - 0.07, E + 2.2, cz); b.add(lm, lg);
    const c = new THREE.SphereGeometry(1, 12, 8); c.scale(0.4, 1.6, 2.0); c.translate(x + 0.2, E + 5.4, cz); b.add(st, c);
    for (const zz of [-19.5, 19.5]) { const xs = -58.5 + (zz + 27.9) * 0.168 - 0.2;
      b.box(stD, 1.0, 7.0, 6.4, xs - 0.2, 0, zz); for (const s of [-1.9, 1.9]) for (let y = 0; y < 6.0; y += 0.8) b.cyl(y % 1.6 ? st : stD, 0.42, 0.42, 0.8, xs - 0.75, y, zz + s, 10);
      const tri = new THREE.Shape(); tri.moveTo(-3.3, 0); tri.lineTo(3.3, 0); tri.lineTo(0, 1.6); tri.closePath(); const pd = new THREE.ExtrudeGeometry(tri, { depth: 1.0, bevelEnabled: false }); pd.rotateY(-Math.PI / 2); pd.translate(xs - 0.2, 7.0, zz); b.add(st, pd);
      const d = new THREE.ShapeGeometry(archS(2.4, 4.4), 8); d.rotateY(-Math.PI / 2); d.translate(xs - 0.75, 0.2, zz); b.add(M.dark, d); } }

  // ---- the roofs: red tile, hipped outside; on the court side they stop short at the glazed joint
  const roof = (A0, A1, B0, B1) => {
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], m0 = mid(A0, B0), m1 = mid(A1, B1), L = Math.hypot(m1[0] - m0[0], m1[1] - m0[1]), ux = (m1[0] - m0[0]) / L, uz = (m1[1] - m0[1]) / L;
    const hd = Math.min(Math.hypot(A0[0] - B0[0], A0[1] - B0[1]), Math.hypot(A1[0] - B1[0], A1[1] - B1[1])) / 2, H = Math.min(RIDGE, E + hd * 1.2), ins = Math.min(hd, L * 0.45);
    const R0 = [m0[0] + ux * ins, m0[1] + uz * ins], R1 = [m1[0] - ux * ins, m1[1] - uz * ins], y0 = E + 0.6, V = (p, y) => [p[0], y, p[1]], t = [];
    const P0 = V(A0, y0), P1 = V(A1, y0), Q0 = V(B0, y0), Q1 = V(B1, y0), r0 = V(R0, H), r1 = V(R1, H);
    for (const tri of [[P0, P1, r1], [P0, r1, r0], [Q1, Q0, r0], [Q1, r0, r1], [Q0, P0, r0], [P1, Q1, r1]]) t.push(...tri[0], ...tri[1], ...tri[2]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(t, 3)); const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) { const ax = p[i + 3] - p[i], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], bz = p[i + 8] - p[i + 2]; if (az * bx - ax * bz < 0) for (let k = 0; k < 3; k++) { const s = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = s; } }
    g.computeVertexNormals(); b.add(tile, g); strut(b, M.dark, V3(...r0), V3(...r1), 0.14, 0.14, 4);
  };
  const J = 2.6;                                                             // the glazed joint between the old roofs and the Arche
  roof([-59.0, -28.6], [50.6, -28.6], [-40.9 - J, -15.5 - J], [40.0 + J, -15.5 - J]);
  roof([-49.6, 28.6], [58.0, 28.2], [-40.0 - J, 12.5 + J], [41.0 + J, 12.5 + J]);
  roof([-59.0, -28.6], [-49.6, 28.6], [-40.9 - J, -15.5 - J], [-40.0 - J, 12.5 + J]);
  roof([50.6, -28.6], [58.0, 28.2], [40.0 + J, -15.5 - J], [41.0 + J, 12.5 + J]);
  {
    const jm = boxMat({ color: mix(P.text, P.sky, 0.3), rough: 0.15, metal: 0.4, bump: 0, emissive: mix(P.yellow, P.text, 0.5) }); jm.userData.k = 0.7; live.windowMats.push(jm);
    const s = new THREE.Shape([[-40.9 - J, -15.5 - J], [40.0 + J, -15.5 - J], [41.0 + J, 12.5 + J], [-40.0 - J, 12.5 + J]].map(([x, z]) => new THREE.Vector2(x, z)));
    s.holes.push(new THREE.Path(CT.map(([x, z]) => new THREE.Vector2(x, z))));
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, E + 0.9, 0); b.add(jm, g);
    for (const [p, q] of [[CT[0], CT[1]], [CT[1], CT[2]], [CT[2], CT[3]], [CT[3], CT[0]]]) {     // the walkway's white railing
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]); for (let k = 0; k <= L; k += 2.5) b.box(M.iron, 0.08, 1.1, 0.08, p[0] + (q[0] - p[0]) * k / L, E + 0.9, p[1] + (q[1] - p[1]) * k / L);
    }
  }
  // ---- the Arche: a dark box over the court; glazed workshop windows to the north, a light rim and railing on top
  {
    const AR = [[-42.8, -14.8], [38.3, -14.9], [41.4, 9.6], [-39.3, 9.1]];
    const side = boxMat({ color: mix(P.s1, P.o0, 0.45), rough: 0.5, metal: 0.4, bump: 0, pat: 'metal', col2: mix(P.s0, P.o0, 0.3) });
    const top = boxMat({ color: mix(P.s0, P.crust, 0.3), rough: 0.7, metal: 0.2, bump: 0, pat: 'concrete', col2: mix(P.s0, P.o0, 0.3) });
    const s = new THREE.Shape(AR.map(([x, z]) => new THREE.Vector2(x, z))); const e = new THREE.ExtrudeGeometry(s, { depth: 26.3 - 17, bevelEnabled: false }); e.rotateX(Math.PI / 2); e.translate(0, 26.3, 0); b.add(side, e);
    const tp = new THREE.ShapeGeometry(s); tp.rotateX(Math.PI / 2); tp.translate(0, 26.33, 0); b.add(top, tp);
    for (let i = 0; i < 4; i++) { const [p, q] = [AR[i], AR[(i + 1) % 4]], L = Math.hypot(q[0] - p[0], q[1] - p[1]), a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
      b.box(M.iron, L, 0.5, 0.6, (p[0] + q[0]) / 2, 26.3, (p[1] + q[1]) / 2, a);                       // the light rim
      for (let k = 0; k <= L; k += 2.0) b.box(M.iron, 0.06, 1.1, 0.06, p[0] + (q[0] - p[0]) * k / L, 26.8, p[1] + (q[1] - p[1]) * k / L); }
    const ww = new THREE.PlaneGeometry(76, 3.5); ww.rotateY(Math.PI); ww.translate(-2.2, 24.0, -14.9); b.add(win, ww);   // the workshops' tall windows, toward the terrace
    for (let k = -36; k <= 34; k += 2.4) b.box(M.iron, 0.12, 3.6, 0.2, k, 22.2, -14.95);
    for (const [x, z, w, d] of [[-25, -3, 6, 4], [-5, -6, 3, 3], [18, 0, 5, 3.5]]) b.box(side, w, 1.6, d, x, 26.33, z);   // plant on the roof
  }
  b.done(G);
  SIGHTS.albertinum = { at: [194.2, -18.3], h: 30, ay: 35, pts: LM['Albertinum'] ? LM['Albertinum'].pts : null };
}
// ---------------------------------------------------------------------------------------------- the Zwinger
// Pöppelmann's and Permoser's festival court (1710–1728), closed to the north-east by Semper's picture gallery
// (1847–1855). In the court's own frame, laid out on the map (relation 4283218): x from the Kronentor to the
// Sempergalerie, z from the Wallpavillon to the Glockenspielpavillon; everything is mirror-symmetric. The one-storey
// arcades with their terrace roofs, balustrades and vases; the Langgalerie with the Kronentor over the moat (gate,
// open belvedere, attic with figures, the copper onion and the gilt Polish crown on four eagles); the four corner
// pavilions with curved mansard roofs; the Wallpavillon with Hercules carrying the globe, the Glockenspielpavillon with
// its 40 Meissen porcelain bells; the Sempergalerie with its triumphal-arch passage and the octagonal copper dome.
{
  const G = new THREE.Group(); G.position.set(-546.3, 0, -125.8); G.rotation.y = Math.atan2(0.5358, 0.8443); CITY.add(G);
  const b = new Build(), st = sandMat(0.1), stD = sandMat(0.22, [2.0, 2.0]); STONES.push(st, stD);
  const glass = boxMat({ color: mix(P.s0, P.blue, 0.2), rough: 0.25, metal: 0.3, bump: 0 }), win = lit(mix(P.yellow, P.peach, 0.35), 0.5);
  const lead = boxMat({ color: mix(P.s1, P.o0, 0.5), rough: 0.7, bump: 0, pat: 'lead' });
  const archS = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return s; };
  const hash = (a, c) => { const s = Math.sin(a * 12.9898 + c * 78.233) * 43758.5453; return s - Math.floor(s); };
  const vase = (x, y, z) => b.lathe(st, [[0.22, 0], [0.32, 0.12], [0.18, 0.3], [0.4, 0.65], [0.3, 0.95], [0.12, 1.05], [0.2, 1.25], [0.02, 1.4]], x, y, z, 10);
  // one bay of an arcade at (x, z), its front facing angle a (local), w wide, d deep: an open arch in front, a wall with a
  // window behind, the terrace roof with its balustrade, a pilaster and a vase or a putto on top
  const H = 7.4;
  const bay = (x, z, a, w = 3.4, d = 9.5, back = true) => {
    const fx = Math.sin(a), fz = Math.cos(a), sx = Math.cos(a), sz = -Math.sin(a);   // front normal and the bay's axis
    const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, H); s.lineTo(-w / 2, H); s.closePath();
    const h = new THREE.Path(), aw = w - 1.1; h.moveTo(-aw / 2, 0); h.lineTo(aw / 2, 0); h.lineTo(aw / 2, 5.6 - aw / 2); h.absarc(0, 5.6 - aw / 2, aw / 2, 0, Math.PI, false); h.closePath(); s.holes.push(h);
    const f = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: false }); f.translate(0, 0, -0.9); f.rotateY(a); f.translate(x, 0, z); b.add(st, f);
    const ks = new THREE.BoxGeometry(0.5, 0.7, 0.3); ks.translate(0, 5.25, 0.1); ks.rotateY(a); ks.translate(x, 0, z); b.add(stD, ks);   // the keystone mask
    const pl = new THREE.BoxGeometry(0.55, H, 0.3); pl.translate(w / 2, H / 2, 0.1); pl.rotateY(a); pl.translate(x, 0, z); b.add(stD, pl);   // the pilaster (a herm under the middle arches)
    if (back) { const bk = new THREE.BoxGeometry(w + 0.02, H, 0.8); bk.translate(0, H / 2, -d + 0.4); bk.rotateY(a); bk.translate(x, 0, z); b.add(st, bk);
      const wg = new THREE.ShapeGeometry(archS(1.6, 3.4), 6); wg.rotateY(a + Math.PI); wg.translate(x - fx * (d + 0.02), 2.4, z - fz * (d + 0.02)); b.add(hash(x, z) < 0.15 ? win : glass, wg); }
    const rf = new THREE.BoxGeometry(w + 0.02, 0.7, d + 0.6); rf.translate(0, H + 0.35, -d / 2 + 0.3); rf.rotateY(a); rf.translate(x, 0, z); b.add(stD, rf);
    for (const o of [0.45, -d + 0.15]) {                                    // balustrades on both edges of the terrace
      const rl = new THREE.BoxGeometry(w + 0.02, 0.18, 0.4); rl.translate(0, H + 1.6, o); rl.rotateY(a); rl.translate(x, 0, z); b.add(st, rl);
      for (let k = -w / 2 + 0.25; k < w / 2; k += 0.42) b.cyl(st, 0.08, 0.11, 0.9, x + sx * k + fx * o, H + 0.7, z + sz * k + fz * o, 6);
    }
    vase(x + sx * w / 2 + fx * 0.45, H + 1.78, z + sz * w / 2 + fz * 0.45);
  };
  const along = (p, q, n, a, d, back = true) => { for (let i = 0; i < n; i++) { const f = (i + 0.5) / n; bay(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, a, Math.hypot(q[0] - p[0], q[1] - p[1]) / n, d, back); } };
  // ---- the Langgalerie (x −68.3 … −58.6), its arches toward the court, the Kronentor in its middle
  for (const s of [-1, 1]) { along([-58.6, s * 5.0], [-58.6, s * 56.0], 15, Math.PI / 2, 9.7, false); }
  for (const s of [-1, 1]) b.box(st, 1.0, H + 0.7, 61.2, -68.0, 0, s * 35.9);   // the back wall over the moat (open for the Kronentor), and its windows
  for (let i = 0; i < 36; i++) { const z = -63 + i * 3.6; if (Math.abs(z) < 5) continue; const g = new THREE.ShapeGeometry(archS(1.5, 3.4), 6); g.rotateY(-Math.PI / 2); g.translate(-68.52, 2.4, z); b.add(glass, g); }
  for (const s of [-1, 1]) b.box(st, 16.0, H + 0.7, 7.0, -60.3, 0, s * 63.0);  // the ends where it meets the pavilions
  // ---- the four Bogengalerien: straight from the corner pavilions, then a quarter circle round to the middle pavilions
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    along([sx * 24.2, sz * 53.5], [sx * 24.2, sz * 86.0], 10, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 9.4);
    for (let i = 0; i < 6; i++) {                                          // the arc: centre (sx 11, sz 86), radius 13.2
      const t = (i + 0.5) / 6 * Math.PI / 2, r = 13.2, cx = sx * 11, cz = sz * 86, x = cx + sx * r * Math.cos(t), z = cz + sz * r * Math.sin(t);
      bay(x, z, Math.atan2(-sx * Math.cos(t), -sz * Math.sin(t)), r * Math.PI / 2 / 6 * 1.02, 9.0);
    }
  }
  // ---- the corner pavilions: two storeys, arcaded below, tall arched windows above, curved mansard roofs
  const mansard = (cx, cz, w, d, y) => {
    const lo = new THREE.CylinderGeometry(Math.SQRT1_2 * 0.78, Math.SQRT1_2, 1, 4, 1); lo.rotateY(Math.PI / 4); lo.scale(w + 1.0, 3.6, d + 1.0); lo.translate(cx, y + 1.8, cz); b.add(copper, lo);
    const up = new THREE.CylinderGeometry(Math.SQRT1_2 * 0.3, Math.SQRT1_2 * 0.78, 1, 4, 1); up.rotateY(Math.PI / 4); up.scale(w + 1.0, 2.4, d + 1.0); up.translate(cx, y + 4.8, cz); b.add(copper, up);
    b.box(st, w + 1.4, 0.7, d + 1.4, cx, y - 0.7, cz);
  };
  const pavilion = (x0, x1, z0, z1, top, front) => {                         // front: +1/−1, which z-side faces the court
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, fz = front > 0 ? z1 : z0, a = front > 0 ? 0 : Math.PI;
    b.box(st, w, 13, d, cx, 0, cz); b.box(stD, w + 0.4, 0.6, d + 0.4, cx, 6.2, cz);
    const n = Math.round(w / 4.2);
    for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * w / n;
      for (const [y, ww, hh] of [[0.3, 2.4, 5.2], [7.2, 1.9, 4.6]]) { const g0 = new THREE.ShapeGeometry(archS(ww + 0.7, hh + 0.35), 8), g1 = new THREE.ShapeGeometry(archS(ww, hh), 8);
        g0.rotateY(a); g0.translate(x, y - 0.15, fz + front * 0.05); b.add(stD, g0); g1.rotateY(a); g1.translate(x, y, fz + front * 0.08); b.add(y > 5 && hash(x, z0) < 0.3 ? win : glass, g1); }
      b.box(stD, 0.5, 12.4, 0.4, x0 + i * w / n, 0.3, fz + front * 0.1); }
    mansard(cx, cz, w, d, top);
    for (let i = 0; i <= 4; i++) figure(b, st, x0 + 1 + i * (w - 2) / 4, 13.0, fz + front * 0.3, 1.9, 0.3 * i);
  };
  pavilion(-59.6, -29.4, -63.5, -52.7, 13.7, 1); pavilion(29.9, 58.9, -63.2, -52.8, 13.7, 1);
  pavilion(-60.5, -30.9, 52.3, 62.9, 13.7, -1); pavilion(30.1, 59.3, 52.9, 63.0, 13.7, -1);
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {                    // the annexes behind them: windows, a cornice, a low lead roof
    b.box(st, 28, 9, 22.5, sx * 46, 0, sz * 74.5); b.box(st, 28.6, 0.6, 23.1, sx * 46, 8.4, sz * 74.5); b.box(lead, 27.4, 1.4, 21.9, sx * 46, 9.0, sz * 74.5);
    for (let i = 0; i < 6; i++) { const z = sz * (65.5 + i * 3.6), g = new THREE.ShapeGeometry(archS(1.5, 3.2), 6); g.rotateY(sx > 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(sx * 60.05, 2.6, z); b.add(glass, g); } }
  // ---- the Wallpavillon and the Glockenspielpavillon: richly carved, five gates, Hercules with the globe on top
  const centre = (z0, z1, front, bells) => {
    const cz = (z0 + z1) / 2, fz = front > 0 ? z1 : z0, a = front > 0 ? 0 : Math.PI;
    b.box(st, 22.5, 14, z1 - z0, 0, 0, cz);
    const bow = new THREE.CylinderGeometry(9, 9, 14, 24, 1, false, -Math.PI / 2, Math.PI); bow.scale(1, 1, 0.35); bow.rotateY(front > 0 ? 0 : Math.PI); bow.translate(0, 7, fz); b.add(st, bow);   // the front curves out toward the court
    for (let i = -2; i <= 2; i++) { const x = i * 3.6, zf = fz + front * 3.15 * Math.sqrt(Math.max(0, 1 - (x / 9) ** 2));
      for (const [y, ww, hh] of [[0.5, 2.4, 5.6], [8.0, 2.0, 4.6]]) { const g0 = new THREE.ShapeGeometry(archS(ww + 0.8, hh + 0.4), 8), g1 = new THREE.ShapeGeometry(archS(ww, hh), 8);
        g0.rotateY(a); g0.translate(x, y - 0.2, zf + front * 0.05); b.add(stD, g0); g1.rotateY(a); g1.translate(x, y, zf + front * 0.09); b.add(y > 5 ? (hash(x, z0) < 0.3 ? win : glass) : M.dark, g1); }
      figure(b, st, x + 1.8, 6.0, zf + front * 0.4, 2.0, 0.2); }
    for (let k = 0; k < 3; k++) b.box(st, 16 - k, 0.18, 1.2, 0, k * 0.18, fz + front * (3.6 + k * 0.4));   // twice three steps
    mansard(0, cz, 22.5, z1 - z0, 14.0);
    // Hercules Saxonicus: the globe on his shoulders
    b.box(st, 2.2, 1.4, 2.2, 0, 20.0, cz); figure(b, st, 0, 21.4, cz, 3.0, 2.6);
    const gl = new THREE.SphereGeometry(1.3, 16, 10); gl.translate(0, 25.2, cz); b.add(gold, gl);
    for (const sx of [-1, 1]) { figure(b, st, sx * 10.4, 14.2, fz, 2.4, 0.9); figure(b, st, sx * 10.4, 14.2, cz, 2.4, 0.4); }   // the four winds at the corners
    if (bells) {                                                             // the 40 bells of Meissen porcelain, in two frames over the middle arch
      const pm = new THREE.MeshStandardMaterial({ color: mix(P.text, P.blue, 0.05), roughness: 0.2, metalness: 0.1 });
      const zb = fz + front * 3.4;
      for (const sx of [-1, 1]) { b.box(gold, 5.6, 0.15, 0.2, sx * 4.6, 10.4, zb); b.box(gold, 5.6, 0.15, 0.2, sx * 4.6, 12.0, zb);
        for (let i = 0; i < 20; i++) { const x = sx * (2.0 + (i % 10) * 0.55), y = i < 10 ? 10.4 : 12.0, r = 0.26 - (i % 10) * 0.012;
          b.lathe(pm, [[0.02, 0], [r, 0.04], [r * 0.8, -0.25], [r * 0.55, -0.45], [0.02, -0.5]].map(([q, h]) => [q, h + 0.5]), x, y - 0.55, zb, 10); } }
    }
  };
  centre(-106.9, -92.1, 1, false); centre(93.7, 112.9, -1, true);
  // ---- the Kronentor (1713/14) over the moat, built from the photos (research_kronentor; heights are photo estimates):
  // the gate storey with free columns on tall pedestals, broken segmental pediments, shell niches and the keystone
  // heads; the open upper hall on a chamfered square of 7 × 6.9 m with bundled pilasters at the corners, an arch on
  // each side, the oculus in its floor, the royal cartouches; the attic with twelve figures; the nearly black copper
  // onion with eight gilt acanthus ribs, the neck, four gilt eagles carrying the gilt Polish crown (24 m to the cross).
  {
    const X = -63.45, xm = -68.9, xc = -58.0;   // the gate's centre, its moat face and its court face (passage along x)
    const kSt = boxMat({ map: tex('kt_sandstone'), tile: [5.5, 5.5], color: mix(P.text, P.yellow, 0.25).lerp(P.o1, 0.12), bump: 0.03 });
    const kCu = boxMat({ map: tex('kt_copper'), tile: [1.4, 1.4], color: mix(P.s1, P.green, 0.3).lerp(P.text, 0.1), rough: 0.45, metal: 0.35, bump: 0.02 });
    const hall = lit(mix(P.yellow, P.peach, 0.4), 0.7), velvet = new THREE.MeshStandardMaterial({ color: mix(P.red, P.maroon, 0.4), roughness: 0.7 });
    STONES.push(kSt);
    const gold = M.gold.clone(); gold.emissive = mix(P.yellow, P.peach, 0.3); gold.emissiveIntensity = 0; gold.userData.k = 0.22; live.windowMats.push(gold);   // the gilding glints in the floodlight
    const xShape = (pts, holes = []) => { const s = new THREE.Shape(); pts.forEach(([u, v], i) => (i ? s.lineTo(u, v) : s.moveTo(u, v))); s.closePath(); for (const h of holes) s.holes.push(h); return s; };
    // a wall W wide and H high with an arch w wide springing at 'spring' cut up from its foot (a U outline: three.js drops holes that touch the edge)
    const archWallS = (W, H, w, spring) => { const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(-w / 2, 0); s.lineTo(-w / 2, spring); s.absarc(0, spring, w / 2, Math.PI, 0, true);
      s.lineTo(w / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, H); s.lineTo(-W / 2, H); s.closePath(); return s; };
    const archHole = (w, spring, y0 = 0) => { const h = new THREE.Path(); h.moveTo(-w / 2, y0); h.lineTo(w / 2, y0); h.lineTo(w / 2, spring); h.absarc(0, spring, w / 2, 0, Math.PI, false); h.closePath(); return h; };
    // the chamfered square, extruded upward from y0 to y1
    const oct = (mat, a, c, y0, y1) => { const s = xShape([[-a + c, -a], [a - c, -a], [a, -a + c], [a, a - c], [a - c, a], [-a + c, a], [-a, a - c], [-a, -a + c]]);
      const e = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }); e.rotateX(-Math.PI / 2); e.translate(X, y0, 0); b.add(mat, e); };
    // ---- the gate storey: the passage (2.8 m wide, arch to 6.35 m) through a block 11 m long and 10.6 m wide
    { const s = archWallS(10.6, 7.0, 2.8, 4.95);
      const e = new THREE.ExtrudeGeometry(s, { depth: xc - xm, bevelEnabled: false, curveSegments: 10 }); e.rotateY(Math.PI / 2); e.translate(xm, 0, 0); b.add(kSt, e);
      const ceil = new THREE.PlaneGeometry(xc - xm - 0.4, 2.6); ceil.rotateX(Math.PI / 2); ceil.translate(X, 6.3, 0); b.add(hall, ceil); }   // the lit passage
    for (const s of [-1, 1]) {
      const fx = s > 0 ? xc : xm, ry = s > 0 ? Math.PI / 2 : -Math.PI / 2, o = (d) => fx + s * d;
      for (const sz of [-1, 1]) {
        b.box(kSt, 1.0, 2.6, 1.6, o(0.5), 0, sz * 2.275); b.box(kSt, 1.0, 2.6, 0.95, o(0.5), 0, sz * 3.5);                  // the pedestals
        b.box(kSt, 1.15, 0.3, 1.75, o(0.55), 2.3, sz * 2.275); b.box(kSt, 1.15, 0.3, 1.1, o(0.55), 2.3, sz * 3.5);
        for (const z of [1.95, 2.6, 3.5]) { b.cyl(kSt, 0.3, 0.26, 3.4, o(0.5), 2.6, sz * z, 14); b.box(kSt, 0.75, 0.45, 0.75, o(0.5), 6.0, sz * z); }   // columns and capitals
        b.box(kSt, 1.4, 0.9, 1.95, o(0.6), 6.45, sz * 2.275); b.box(kSt, 1.4, 0.9, 1.15, o(0.6), 6.45, sz * 3.5);           // the broken entablature
        // the broken segmental pediment over the coupled columns, a reclining figure on it
        const seg = new THREE.TorusGeometry(2.2, 0.24, 6, 10, 0.7); seg.rotateZ(sz > 0 ? Math.PI / 2 - 0.85 : Math.PI / 2 + 0.15); seg.rotateY(ry); seg.translate(o(0.75), 5.75, sz * 1.15); b.add(kSt, seg);
        const lf = new THREE.CapsuleGeometry(0.22, 1.0, 3, 8); lf.rotateX(Math.PI / 2); lf.rotateX(sz * -0.35); lf.translate(o(0.8), 7.75, sz * 2.4); b.add(st, lf);
        b.add(st, new THREE.SphereGeometry(0.16, 8, 6), o(0.8), 8.05, sz * 1.85);
        // a royal sceptre over the single column
        b.cyl(gold, 0.05, 0.05, 1.3, o(0.6), 7.35, sz * 3.5, 6); b.add(gold, new THREE.SphereGeometry(0.13, 8, 6), o(0.6), 8.7, sz * 3.5);
        // the shell niche with its god (moat: Vulcan and Bacchus; court: Ceres and Pomona)
        const nz = sz * 4.6, n = new THREE.ShapeGeometry(archS(1.15, 3.0), 8); n.rotateY(ry); n.translate(o(0.02), 1.3, nz); b.add(M.dark, n);
        const sh = new THREE.SphereGeometry(0.58, 10, 6, 0, Math.PI, 0, Math.PI / 2); sh.rotateX(-Math.PI / 2); sh.rotateY(ry - Math.PI / 2); sh.translate(o(0.0), 3.73, nz); b.add(kSt, sh);
        b.box(kSt, 0.5, 0.3, 1.0, o(0.25), 1.0, nz); figure(b, st, o(0.25), 1.3, nz, 2.1, s * sz * 0.4);
      }
      b.box(kSt, 0.4, 0.55, 10.6, o(0.2), 6.45, 0); b.box(kSt, 0.7, 0.25, 10.8, o(0.35), 7.0, 0);                          // the cornice over the wall
      b.box(kSt, 0.9, 1.0, 0.8, o(0.3), 5.9, 0); b.add(st, new THREE.SphereGeometry(0.33, 10, 8), o(0.75), 6.45, 0);      // keystone with Hercules' head (moat) / a woman's head (court)
      b.box(kSt, 0.3, 1.6, 1.5, o(0.3), 7.0, 0); b.box(gold, 0.12, 0.4, 0.9, o(0.47), 8.15, 0);                           // the small cartouche over it, crowned
    }
    // ---- the open upper hall
    const A = 3.5, C = 1.25, Y0 = 7.6, YE = 12.0;
    oct(kSt, A + 0.2, C + 0.1, 7.0, Y0);                                                    // its floor
    b.cyl(M.dark, 1.5, 1.5, 0.02, X, Y0, 0, 24);                                            // the oculus looking down into the passage
    for (let i = 0; i < 20; i++) { const t = i / 20 * Math.PI * 2; b.cyl(kSt, 0.06, 0.08, 0.75, X + Math.cos(t) * 1.6, Y0, Math.sin(t) * 1.6, 5); }
    { const r = new THREE.TorusGeometry(1.6, 0.07, 4, 28); r.rotateX(Math.PI / 2); r.translate(X, Y0 + 0.8, 0); b.add(kSt, r); }
    for (const [rx, rz, ry] of [[1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2], [0, 1, 0], [0, -1, Math.PI]]) {
      const w = 2 * (A - C), s = archWallS(w, YE - Y0, 3.0, 2.6);
      const e = new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false, curveSegments: 10 }); e.translate(0, 0, -0.6); e.rotateY(ry); e.translate(X + rx * A, Y0, rz * A); b.add(kSt, e);
      const tx = Math.cos(ry), tz = -Math.sin(ry);                                          // along the face
      for (const u of [-1.85, 1.85]) b.box(kSt, 0.4, YE - Y0 - 0.6, 0.5, X + rx * (A + 0.12) + tx * u, Y0, rz * (A + 0.12) + tz * u, ry);   // pilasters beside the arch
      for (let k = -6; k <= 6; k++) b.cyl(kSt, 0.06, 0.08, 0.8, X + rx * (A - 0.3) + tx * k * 0.22, Y0, rz * (A - 0.3) + tz * k * 0.21, 5);   // the balustrade in the arch
      b.box(kSt, 3.0, 0.12, 0.3, X + rx * (A - 0.3), Y0 + 0.8, rz * (A - 0.3), ry);
      const ks = new THREE.BoxGeometry(0.5, 0.7, 0.3); ks.rotateY(ry); ks.translate(X + rx * (A + 0.1), YE - 0.8, rz * (A + 0.1)); b.add(kSt, ks);
    }
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {                          // the corner piers with their bundled pilasters
      const d = A - C / 2, ry = Math.atan2(cx, cz);
      b.box(kSt, C * Math.SQRT2 + 0.3, YE - Y0, 0.9, X + cx * d, Y0, cz * d, ry);
      for (const u of [-0.55, 0, 0.55]) { const ox = Math.sin(ry), oz = Math.cos(ry), tx = Math.cos(ry), tz = -Math.sin(ry);
        b.box(kSt, 0.55, 1.0, 0.55, X + cx * d + ox * 0.5 + tx * u, Y0, cz * d + oz * 0.5 + tz * u, ry);
        b.cyl(kSt, 0.19, 0.17, 2.4, X + cx * d + ox * 0.55 + tx * u, Y0 + 1.0, cz * d + oz * 0.55 + tz * u, 10);
        b.box(kSt, 0.5, 0.45, 0.5, X + cx * d + ox * 0.55 + tx * u, Y0 + 3.4, cz * d + oz * 0.55 + tz * u, ry); }
    }
    { const cg = new THREE.PlaneGeometry(2 * A, 2 * A); cg.rotateX(Math.PI / 2); cg.translate(X, YE - 0.02, 0); b.add(hall, cg); }   // the hall's lit ceiling
    oct(kSt, A + 0.35, C + 0.15, YE, YE + 0.8);                                             // the entablature
    oct(kSt, A + 0.05, C, YE + 0.8, 13.4); oct(kSt, A + 0.3, C + 0.12, 13.4, 13.7);          // the attic and its cornice
    // the royal cartouches with the AR monogram and the crown over the arches toward moat and court; smaller ones at the sides
    for (const s of [-1, 1]) {
      const x = X + s * (A + 0.45); b.box(kSt, 0.5, 2.9, 1.9, x, 12.1, 0); b.box(kSt, 0.4, 0.5, 2.4, x, 12.0, 0);
      b.box(gold, 0.08, 1.0, 1.0, x + s * 0.27, 13.0, 0); const cr = new THREE.CylinderGeometry(0.45, 0.35, 0.45, 10); cr.translate(x, 15.2, 0); b.add(gold, cr);
      b.add(gold, new THREE.SphereGeometry(0.12, 8, 6), x, 15.55, 0);
      b.box(kSt, 1.5, 2.1, 0.5, X, 12.1, s * (A + 0.45)); b.box(gold, 0.8, 0.8, 0.08, X, 12.8, s * (A + 0.72));
    }
    // twelve figures on the attic (seasons, Hercules), vases between them
    const figs = [];
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const t of [-0.45, 0.45]) { const d = A - C / 2 + 0.1, a = Math.atan2(cx, cz); figs.push([X + cx * d + Math.cos(a) * t, cz * d - Math.sin(a) * t]); }
    for (const s of [-1, 1]) for (const u of [-1.6, 1.6]) figs.push([X + u, s * (A - 0.1)]);
    figs.forEach(([x, z], i) => figure(b, st, x, 13.7, z, 1.55, 0.3 + 0.35 * (i % 3)));
    for (const s of [-1, 1]) for (const u of [-1.5, 1.5]) vase(X + s * (A - 0.15), 13.7, u);
    // ---- the drum, the nearly black copper onion with its gilt ribs and shells, the neck, the eagles and the crown
    b.cyl(kSt, 2.55, 2.7, 1.3, X, 13.7, 0, 24); b.cyl(kSt, 2.75, 2.75, 0.25, X, 15.0, 0, 24); b.cyl(gold, 2.62, 2.62, 0.35, X, 15.25, 0, 32);
    const on = [[2.6, 0], [2.78, 0.5], [2.82, 1.1], [2.75, 1.6], [2.45, 2.1], [1.85, 2.55], [1.15, 2.88], [0.7, 3.05], [0.55, 3.15]];
    b.lathe(kCu, on, X, 15.6, 0, 40);
    for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4, ct = Math.cos(t), sn = Math.sin(t);
      for (let i = 1; i < on.length; i++) strut(b, gold, V3(X + ct * (on[i - 1][0] + 0.06), 15.6 + on[i - 1][1], sn * (on[i - 1][0] + 0.06)), V3(X + ct * (on[i][0] + 0.06), 15.6 + on[i][1], sn * (on[i][0] + 0.06)), 0.11 - i * 0.008, 0.11 - i * 0.008, 5);
      const lf = new THREE.ConeGeometry(0.32, 0.9, 5); lf.translate(X + ct * 2.85, 16.15, sn * 2.85); b.add(gold, lf);                 // the acanthus leaf at the rib's foot
      const t2 = t + Math.PI / 8, sh = new THREE.SphereGeometry(0.34, 8, 6, 0, Math.PI); sh.scale(1, 1.2, 0.5); sh.rotateY(Math.PI / 2 - t2); sh.translate(X + Math.cos(t2) * 2.82, 16.85, Math.sin(t2) * 2.82); b.add(gold, sh);   // the gilt shells
    }
    b.cyl(kCu, 0.62, 0.45, 0.8, X, 18.7, 0, 8); b.add(gold, new THREE.SphereGeometry(0.55, 14, 10), X, 19.85, 0); b.cyl(kCu, 0.35, 0.45, 0.6, X, 20.25, 0, 8);
    b.cyl(gold, 1.0, 0.85, 0.2, X, 20.75, 0, 16);
    // four eagles, wings spread and raised, the crown on their wing tips
    const wing = xShape([[0.12, 0], [0.55, 0.15], [0.95, 0.5], [1.0, 0.85], [0.8, 0.72], [0.72, 0.9], [0.55, 0.7], [0.45, 0.82], [0.3, 0.55], [0.1, 0.38]]);
    for (let k = 0; k < 4; k++) { const t = k * Math.PI / 2 + Math.PI / 4, ox = Math.cos(t), oz = Math.sin(t), r = 0.55;
      const bd = new THREE.SphereGeometry(0.2, 8, 6); bd.scale(1, 1.7, 0.9); bd.translate(X + ox * r, 21.25, oz * r); b.add(gold, bd);
      b.add(gold, new THREE.SphereGeometry(0.12, 8, 6), X + ox * (r + 0.08), 21.72, oz * (r + 0.08));
      const bk = new THREE.ConeGeometry(0.05, 0.16, 5); bk.rotateZ(-Math.PI / 2); bk.rotateY(-t); bk.translate(X + ox * (r + 0.24), 21.7, oz * (r + 0.24)); b.add(gold, bk);
      const tl = new THREE.ConeGeometry(0.16, 0.4, 5); tl.rotateX(Math.PI); tl.translate(X + ox * r, 20.95, oz * r); b.add(gold, tl);
      for (const sd of [-1, 1]) { const wg = new THREE.ExtrudeGeometry(wing, { depth: 0.05, bevelEnabled: false }); wg.scale(sd, 1, 1); wg.translate(0, 21.1 - 20.95, -0.025);
        wg.rotateY(Math.PI / 2 - t + sd * 0.25); wg.translate(X + ox * r, 20.95, oz * r); b.add(gold, wg); } }
    b.cyl(gold, 0.72, 0.75, 0.42, X, 21.95, 0, 20);                                         // the crown's band, its jewels, fleurons and arches
    for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4; b.add(k % 2 ? velvet : M.dark, new THREE.SphereGeometry(0.08, 6, 4), X + Math.cos(t) * 0.76, 22.15, Math.sin(t) * 0.76);
      const fl = new THREE.ConeGeometry(0.1, 0.32, 4); fl.translate(X + Math.cos(t + 0.39) * 0.72, 22.53, Math.sin(t + 0.39) * 0.72); b.add(gold, fl); }
    const cap = new THREE.SphereGeometry(0.66, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(1, 1.25, 1); cap.translate(X, 22.37, 0); b.add(gold, cap);
    for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4; let p = V3(X + Math.cos(t) * 0.72, 22.37, Math.sin(t) * 0.72);
      for (let i = 1; i <= 6; i++) { const f = i / 6 * Math.PI / 2, q = V3(X + Math.cos(t) * 0.72 * Math.cos(f), 22.37 + 0.92 * Math.sin(f), Math.sin(t) * 0.72 * Math.cos(f)); strut(b, gold, p, q, 0.05, 0.05, 4); p = q; } }
    b.add(gold, new THREE.SphereGeometry(0.17, 10, 8), X, 23.45, 0); b.box(gold, 0.08, 0.5, 0.08, X, 23.55, 0); b.box(gold, 0.08, 0.08, 0.32, X, 23.85, 0);
    // the Wallgrabenbrücke: a flat timber deck on two braced trestles, a thin dark railing
    const wood = boxMat({ color: mix(P.peach, P.s1, 0.55), rough: 0.9, bump: 0, tile: [1, 1], pat: 'wood' }), x0 = xm - 31;
    b.box(wood, 31, 0.4, 4.4, (xm + x0) / 2, 1.6, 0); b.box(wood, 31, 0.7, 0.4, (xm + x0) / 2, 0.9, -2.0); b.box(wood, 31, 0.7, 0.4, (xm + x0) / 2, 0.9, 2.0);
    for (const sz of [-1, 1]) { b.box(iron, 31, 0.06, 0.06, (xm + x0) / 2, 3.05, sz * 2.1); b.box(iron, 31, 0.04, 0.04, (xm + x0) / 2, 2.5, sz * 2.1);
      for (let x = x0 + 0.5; x < xm; x += 1.55) b.box(iron, 0.05, 1.05, 0.05, x, 2.0, sz * 2.1); }
    for (const x of [x0 + 10.3, x0 + 20.6]) { for (const z of [-1.7, 1.7]) b.box(wood, 0.45, 7.4, 0.45, x, -6.2, z); strut(b, wood, V3(x, -5.5, -1.7), V3(x, 0.8, 1.7), 0.1); strut(b, wood, V3(x, -5.5, 1.7), V3(x, 0.8, -1.7), 0.1); }
  }
  // ---- the Sempergalerie: rusticated arcade below, round-arched windows between half-columns above, an attic; the
  // triumphal arch in its middle, the drum and the low octagonal copper dome with its lantern
  {
    const x0 = 70.0, x1 = 87.4, Hs = 23.8, L = 127.0;
    b.box(st, x1 - x0, Hs, L, (x0 + x1) / 2, 0, 0); b.box(stD, x1 - x0 + 0.4, 9.0, L + 0.4, (x0 + x1) / 2, 0, 0);
    b.box(st, x1 - x0 + 1.4, 1.0, L + 1.4, (x0 + x1) / 2, 9.0, 0); b.box(st, x1 - x0 + 1.6, 1.2, L + 1.6, (x0 + x1) / 2, Hs - 3.2, 0); b.box(stD, x1 - x0 + 0.6, 2.0, L + 0.6, (x0 + x1) / 2, Hs - 2.0, 0);
    b.box(boxMat({ color: mix(P.s1, P.o0, 0.5), rough: 0.7, bump: 0, pat: 'lead' }), x1 - x0 - 1, 1.2, L - 1, (x0 + x1) / 2, Hs - 0.2, 0);
    for (const [fx, a] of [[x0, -Math.PI / 2], [x1, Math.PI / 2]]) for (let i = 0; i < 23; i++) { const z = -L / 2 + (i + 0.5) * L / 23; if (fx === x0 && Math.abs(z) < 9) continue;
      for (const [y, w, h, m] of [[1.2, 2.6, 6.0, M.dark], [11.2, 2.6, 6.8, null]]) { const g0 = new THREE.ShapeGeometry(archS(w + 0.8, h + 0.4), 8), g1 = new THREE.ShapeGeometry(archS(w, h), 8);
        g0.rotateY(a); g0.translate(fx + Math.sin(a) * 0.05, y - 0.2, z); b.add(stD, g0); g1.rotateY(a); g1.translate(fx + Math.sin(a) * 0.09, y, z); b.add(m || (hash(z, fx) < 0.3 ? win : glass), g1); }
      b.cyl(st, 0.42, 0.38, 9.4, fx + Math.sin(a) * 0.3, 10.2, z - L / 46, 10); }
    // the triumphal arch toward the court
    const rx0 = 60.7; b.box(st, x0 - rx0 + 0.5, 21.0, 14.0, (rx0 + x0) / 2, 0, 0);
    for (const [dz, w, h] of [[-4.6, 2.6, 6.4], [0, 4.0, 9.0], [4.6, 2.6, 6.4]]) { const g = new THREE.ShapeGeometry(archS(w, h), 8); g.rotateY(-Math.PI / 2); g.translate(rx0 - 0.05, 0, dz); b.add(M.dark, g); }
    for (const dz of [-6.5, -2.6, 2.6, 6.5]) { b.box(stD, 1.2, 1.2, 1.2, rx0 - 0.6, 0, dz); b.cyl(st, 0.5, 0.44, 13.0, rx0 - 0.6, 1.2, dz, 12); b.box(stD, 1.2, 1.0, 1.2, rx0 - 0.6, 14.2, dz); figure(b, st, rx0 - 0.6, 21.0, dz, 2.4, 0.4); }
    b.box(st, 1.6, 1.4, 14.6, rx0 - 0.2, 15.2, 0); b.box(stD, 1.2, 4.4, 13.6, rx0 + 0.2, 16.6, 0);
    const XD = 78.7;
    b.box(st, 12.5, 4.0, 12.5, XD, 22.0, 0);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, ow = new THREE.CircleGeometry(1.1, 16); ow.rotateY(a); ow.translate(XD + Math.sin(a) * 6.27, 24.0, Math.cos(a) * 6.27); b.add(M.dark, ow); }
    b.lathe(copper, [[6.6, 0], [6.4, 0.9], [5.6, 1.8], [4.2, 2.4], [3.3, 2.5]], XD, 26.0, 0, 8);
    b.cyl(copper, 3.3, 3.3, 1.5, XD, 28.5, 0, 8); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8, w = new THREE.PlaneGeometry(1.0, 1.0); w.rotateY(a); w.translate(XD + Math.sin(a) * 3.1, 29.2, Math.cos(a) * 3.1); b.add(M.dark, w); }
    b.lathe(copper, [[3.4, 0], [2.6, 0.9], [1.0, 1.9], [0.4, 2.3], [0.06, 4.2]], XD, 30.0, 0, 8);
  }
  b.done(G);
  SIGHTS.zwinger = { at: [-546.3, -125.8], h: 30, ay: 30, pts: LM['Zwinger'] ? LM['Zwinger'].pts : null };
}
// ---------------------------------------------------------------------------------------------- the Semperoper
// Gottfried Semper's second opera house (1871–1878, Manfred Semper; rebuilt 1977–1985). Laid out on the map's parts
// (way 242305584 and its building:parts) round the centre of its curved front, which faces the Theaterplatz at a
// bearing of 147°: the foyer ring (R 33 m, ±47°) in two storeys — banded rustication with arched doors below,
// Corinthian columns in pairs round tall arched windows above, balustrade at 17.5 m — between the corner pavilions with
// the poets in their niches; the Exedra in the middle (24 m): the portal under an aedicule, above it the balcony in a
// deep niche under its painted half-dome, and on top the panther quadriga with Dionysus and Ariadne (Johannes Schilling)
// on a round pedestal. Behind: the auditorium's drum with its curved copper roof (27.5 m), the stage house with its
// gables (38.5 m), the side wings, the carriage porches, the rear wing. Goethe and Schiller (Rietschel) flank the portal.
{
  const C = [-444.24, -289.48], g = new THREE.Group();
  g.position.set(C[0], 0, C[1]); g.rotation.y = Math.atan2(-0.8376, 0.5463); CITY.add(g);   // local x: to the square
  const b = new Build(), st = sandMat(0.12), rus = sandMat(0.2, [2.0, 2.0]), win = lit(mix(P.yellow, P.peach, 0.3), 0.7), hole = M.dark,
    door = boxMat({ color: mix(P.peach, P.crust, 0.7), rough: 0.85, bump: 0, tile: [1, 1], pat: 'wood' });
  STONES.push(st, rus);
  const flat = boxMat({ color: mix(P.o0, P.s0, 0.5), rough: 0.8, bump: 0, pat: 'lead', col2: mix(P.o1, P.s1, 0.5) });
  const qb = boxMat({ color: mix(P.crust, P.teal, 0.22).lerp(P.s0, 0.3), rough: 0.5, metal: 0.4, bump: 0, pat: 'bronze', col2: mix(P.teal, P.green, 0.4).lerp(P.s1, 0.3) });
  const R = 33, A = 47 * Math.PI / 180, D2R = Math.PI / 180;
  const sector = (r0, r1, a0, a1, y0, y1, mat, seg = 48) => {   // a slab of the ring between radii r0, r1 and angles a0…a1
    const s = new THREE.Shape(); for (let i = 0; i <= seg; i++) { const a = a0 + (a1 - a0) * i / seg; (i ? s.lineTo.bind(s) : s.moveTo.bind(s))(Math.cos(a) * r1, Math.sin(a) * r1); }
    for (let i = seg; i >= 0; i--) { const a = a0 + (a1 - a0) * i / seg; s.lineTo(Math.cos(a) * r0, Math.sin(a) * r0); }
    const e = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 }); e.rotateX(Math.PI / 2); e.translate(0, y1, 0); b.add(mat, e);
  };
  const arch = (w, h, rise) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - rise); s.absellipse(0, h - rise, w / 2, rise, 0, Math.PI, false); s.lineTo(-w / 2, 0); return s; };
  const onWall = (mat, geo, x, y, z, nx, nz, out = 0.06) => { geo.rotateY(Math.atan2(nx, nz)); geo.translate(x + nx * out, y, z + nz * out); b.add(mat, geo); };
  const opening = (x, z, nx, nz, y, w, h, rise, mat = win, frame = st) => { onWall(frame, new THREE.ShapeGeometry(arch(w + 0.6, h + 0.35, rise + 0.3), 8), x, y - 0.25, z, nx, nz, 0.05); onWall(mat, new THREE.ShapeGeometry(arch(w, h, rise), 8), x, y, z, nx, nz, 0.1); };
  const col = (x, z, y0, y1, r, mat = st) => { b.box(mat, r * 2.8, 0.5, r * 2.8, x, y0, z); b.cyl(mat, r, r * 0.86, y1 - y0 - 1.2, x, y0 + 0.5, z, 12); b.box(mat, r * 2.6, 0.7, r * 2.6, x, y1 - 0.7, z); };
  const balus = (pts, y, h = 0.95) => {   // a balustrade along a polyline: plinth, balusters, rail
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(-(z1 - z0), x1 - x0);
      b.box(st, L + 0.1, 0.18, 0.55, (x0 + x1) / 2, y, (z0 + z1) / 2, a); b.box(st, L + 0.1, 0.16, 0.6, (x0 + x1) / 2, y + h - 0.16, (z0 + z1) / 2, a);
      for (let k = 0.25; k < L; k += 0.42) { const f = k / L; b.cyl(st, 0.1, 0.13, h - 0.34, x0 + (x1 - x0) * f, y + 0.18, z0 + (z1 - z0) * f, 6); }
    }
  };
  const arcPts = (r, a0, a1, n = 40) => { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push([Math.cos(a) * r, Math.sin(a) * r]); } return p; };

  // ---- the foyer ring: rusticated ground floor, cornice, the upper storey, entablature, balustrade
  sector(20, R, -A, A, 0, 9.3, rus); for (let y = 0.75; y < 9; y += 0.75) sector(R - 0.2, R + 0.06, -A, A, y, y + 0.09, st, 64);   // the rustication's joints
  sector(20, R + 0.5, -A, A, 9.3, 10.0, st); sector(20, R - 0.3, -A, A, 10.0, 15.6, st);
  sector(20, R + 0.45, -A, A, 15.6, 16.6, st); sector(20, R - 0.2, -A, A, 16.6, 16.75, flat);
  balus(arcPts(R + 0.1, -A, A), 16.6);
  // the bays: five each side between the Exedra (±9.7°) and the pavilions (±47°)
  const a0 = 9.7 * D2R, bw = (A - a0) / 5;
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) {
    const a = s * (a0 + bw * (k + 0.5)), nx = Math.cos(a), nz = Math.sin(a), x = nx * R, z = nz * R;
    opening(x, z, nx, nz, 0.5, 2.5, 6.2, 1.25, door);                       // the arched doors with their lunettes lit
    onWall(win, new THREE.ShapeGeometry(arch(2.2, 1.15, 1.1), 8), x, 5.4, z, nx, nz, 0.14);
    opening(x - nx * 0.3, z - nz * 0.3, nx, nz, 10.7, 2.2, 4.5, 1.1);        // the tall windows of the foyer
    b.box(st, 2.9, 0.25, 1.1, x + nx * 0.25, 10.0, z + nz * 0.25, -a + Math.PI / 2);   // their little balconies
    for (const e of [-1, 1]) {                                              // the paired Corinthian columns at the bay's edges
      const ae = a + e * bw / 2;
      for (const d of [-0.55, 0.55]) { const aa = ae + d / R; col(Math.cos(aa) * (R + 0.15), Math.sin(aa) * (R + 0.15), 10.0, 15.6, 0.3); }
    }
    b.lathe(st, [[0.32, 0], [0.42, 0.3], [0.3, 0.75], [0.12, 1.05]], Math.cos(a + bw / 2) * (R + 0.1), 17.55, Math.sin(a + bw / 2) * (R + 0.1), 10);   // urns on the balustrade
  }
  // ---- the corner pavilions with the poets' niches, the side faces, and the carriage porches
  for (const s of [-1, 1]) {
    b.box(rus, 29.0, 9.3, 8.2, 8.5, 0, s * 28.5); b.box(st, 29.0, 8.3, 8.2, 8.5, 9.3, s * 28.5);
    b.box(st, 29.6, 1.0, 8.8, 8.5, 15.6, s * 28.5); b.box(st, 29.4, 2.4, 8.6, 8.5, 16.6, s * 28.5); b.box(st, 30.0, 0.5, 9.2, 8.5, 19.0, s * 28.5);
    for (let k = 0; k < 4; k++) figure(b, st, 21.5, 19.5, s * (25.0 + k * 2.4), 2.4, 0.3 * (k % 2));   // figures on the attic
    for (const y of [1.5, 11.0]) {                                          // the niches on the front and their statues
      opening(23.0, s * 28.5, 1, 0, y, 1.9, 4.2, 0.95, hole);
      figure(b, st, 22.85, y + 0.2, s * 28.5, 3.4, y > 5 ? 0.6 : 0.2);
    }
    for (let x = -3.5; x < 21; x += 4.4) for (const [y, h] of [[1.2, 5.2], [10.6, 4.2]]) opening(x, s * 32.6, 0, s, y, 1.8, h, 0.9);   // the side faces
    // the carriage porch: one rusticated storey with its big arch, a terrace with a balustrade on top
    b.box(rus, 25.5, 8.0, 8.5, 6.75, 0, s * 36.75); b.box(st, 26.1, 0.6, 9.1, 6.75, 7.4, s * 36.75);
    opening(19.5, s * 36.75, 1, 0, 0, 5.0, 6.2, 2.5, door);
    for (let x = -3; x < 17; x += 4.4) opening(x, s * 41.0, 0, s, 1.5, 2.0, 4.4, 1.0, hole, rus);
    balus([[19.5, s * 32.6], [19.5, s * 41.0], [-6, s * 41.0]], 8.0);
  }
  // ---- the Exedra: piers with paired columns, the portal under its aedicule, the niche with its half-dome, the attic
  {
    const X0 = 31.5, X1 = 38.6, HW = 5.55, NR = 2.8, NX = 35.4;
    for (const s of [-1, 1]) b.box(st, X1 - X0, 22.4, HW - NR, (X0 + X1) / 2, 0, s * (NR + (HW - NR) / 2));
    b.box(rus, X1 - X0, 9.3, 2 * NR, (X0 + X1) / 2, 0, 0); b.box(st, X1 - X0 + 0.4, 0.7, 2 * HW + 0.6, (X0 + X1) / 2 + 0.2, 9.3, 0);
    b.box(st, X1 - NX, 0.45, 2 * NR, (NX + X1) / 2, 10.0, 0);              // the balcony's floor in the niche
    balus([[X1 + 0.2, -NR], [X1 + 0.2, NR]], 10.0);
    { const w = new THREE.CylinderGeometry(NR, NR, 7.0, 24, 1, true, Math.PI, Math.PI); w.translate(NX, 13.5, 0); b.add(st, w); }   // the niche's curved back wall
    { // the painted half-dome: coffers shrinking toward the crown, gilt ribs, and the round picture of Apollo with the Graces
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const x = cv.getContext('2d');
      const hex = (c) => '#' + c.getHexString();
      x.fillStyle = hex(mix(P.peach, P.yellow, 0.35).lerp(P.o1, 0.3)); x.fillRect(0, 0, 512, 256);
      for (let r = 0; r < 5; r++) {                                         // five rows of coffers from the springing up
        const v0 = 256 - (r + 1) * 36, v1 = v0 + 30, n = 9 - r;
        for (let i = 0; i < n; i++) {
          const u0 = (i + 0.12) * 512 / n, u1 = (i + 0.88) * 512 / n;
          x.fillStyle = hex(mix(P.o1, P.crust, 0.45)); x.fillRect(u0, v0, u1 - u0, v1 - v0);
          x.fillStyle = hex(mix(P.peach, P.text, 0.2).lerp(P.o1, 0.35)); x.fillRect(u0 + 4, v0 + 4, u1 - u0 - 8, v1 - v0 - 8);
          x.fillStyle = hex(P.yellow); x.beginPath(); x.arc((u0 + u1) / 2, (v0 + v1) / 2, 3, 0, 7); x.fill();   // the gilt rosettes
        }
        x.fillStyle = hex(mix(P.yellow, P.peach, 0.3)); x.fillRect(0, v1 + 1, 512, 3);
      }
      x.fillStyle = hex(mix(P.yellow, P.peach, 0.3)); x.fillRect(0, 48, 512, 6);
      const g = x.createLinearGradient(0, 0, 0, 48); g.addColorStop(0, hex(mix(P.blue, P.lav, 0.4))); g.addColorStop(1, hex(mix(P.sky, P.peach, 0.4)));
      x.fillStyle = g; x.fillRect(0, 0, 512, 48);                            // the picture at the crown: sky and the figures
      for (let i = 0; i < 5; i++) { x.fillStyle = hex(i === 2 ? P.yellow : mix(P.peach, P.text, 0.4)); x.beginPath(); x.ellipse(180 + i * 38, 30, 7, 15, 0, 0, 7); x.fill(); }
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
      const pm = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.8, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: 0 });
      pm.userData.k = 0.35; live.windowMats.push(pm);                       // lit at night
      const hd = new THREE.SphereGeometry(NR, 32, 12, -Math.PI / 2, Math.PI, 0, Math.PI / 2); hd.translate(NX, 17.0, 0); b.add(pm, hd); }
    b.box(st, X1 - NX, 2.6, 2 * NR, (NX + X1) / 2 + 0.5, 19.8, 0);           // the arch's spandrel and the entablature over it
    { const ar = new THREE.TorusGeometry(NR + 0.25, 0.28, 6, 24, Math.PI); ar.rotateY(Math.PI / 2); ar.translate(X1 + 0.05, 17.0, 0); b.add(st, ar); }
    b.box(st, X1 - X0 + 0.7, 0.9, 2 * HW + 0.9, (X0 + X1) / 2 + 0.3, 22.2, 0); b.box(st, X1 - X0, 0.9, 2 * HW, (X0 + X1) / 2, 23.1, 0);
    for (const s of [-1, 1]) {
      for (const d of [3.4, 4.75]) { col(X1 + 0.25, s * d, 0.4, 8.9, 0.38); col(X1 + 0.25, s * d, 10.4, 17.0, 0.34); }
      figure(b, st, X1 + 0.3, 17.2, s * 4.1, 2.6, 0.4);                     // the standing figures over the upper columns
      b.box(st, 1.2, 0.9, 1.2, X1 - 0.4, 24.0, s * 4.9); b.lathe(st, [[0.35, 0], [0.28, 0.5], [0.16, 1.2], [0.04, 2.2]], X1 - 0.4, 24.9, s * 4.9, 10);   // the pinnacles
    }
    // the portal: an aedicule with its pediment round the arched door
    opening(X1 + 0.05, 0, 1, 0, 0.4, 3.8, 6.8, 1.9, door);
    const tri = new THREE.Shape(); tri.moveTo(-3.0, 0); tri.lineTo(3.0, 0); tri.lineTo(0, 1.4); tri.closePath();
    const pd = new THREE.ExtrudeGeometry(tri, { depth: 0.8, bevelEnabled: false }); pd.rotateY(Math.PI / 2); pd.translate(X1 + 0.2, 7.9, 0); b.add(st, pd);
    for (let k = 0; k < 4; k++) b.box(st, 1.2, 0.17, 12 - k * 0.6, X1 + 2.2 - k * 0.35, k * 0.17, 0);   // steps
    // ---- the panther quadriga on its round pedestal, facing the square
    const QX = 35.8, QY = 26.0;
    b.cyl(st, 2.3, 2.3, 2.0, QX, 24.0, 0, 24); b.cyl(st, 2.55, 2.55, 0.35, QX, 25.65, 0, 24);
    for (let i = 0; i < 4; i++) {
      const z = -1.35 + i * 0.9, x = QX + 0.9;
      const body = new THREE.SphereGeometry(1, 12, 8); body.scale(1.05, 0.36, 0.3); body.rotateZ(0.22); body.translate(x, QY + 1.05, z); b.add(qb, body);
      const head = new THREE.SphereGeometry(0.24, 10, 8); head.scale(1.3, 1, 0.9); head.translate(x + 1.1, QY + 1.5, z); b.add(qb, head);
      strut(b, qb, V3(x + 0.7, QY + 1.15, z), V3(x + 1.05, QY + 1.45, z), 0.17, 0.13);                       // the neck
      strut(b, qb, V3(x + 0.6, QY + 1.1, z), V3(x + 1.05, QY + 0.55, z - 0.05), 0.07, 0.05);                // a foreleg raised
      strut(b, qb, V3(x + 0.55, QY + 1.0, z + 0.08), V3(x + 0.6, QY, z + 0.08), 0.07, 0.05);                  // a foreleg standing
      for (const dz of [-0.08, 0.08]) strut(b, qb, V3(x - 0.75, QY + 0.85, z + dz), V3(x - 0.65, QY, z + dz), 0.09, 0.05);   // the hind legs
      strut(b, qb, V3(x - 0.95, QY + 0.85, z), V3(x - 1.6, QY + 0.5, z + 0.15), 0.05, 0.03);                // the tail
    }
    // the chariot: its body and wheels, Dionysus with his thyrsus and Ariadne with her veil
    b.box(qb, 1.5, 1.1, 2.4, QX - 1.1, QY + 0.25, 0);
    for (const s of [-1, 1]) { const wh = new THREE.TorusGeometry(0.62, 0.08, 6, 16); wh.translate(QX - 1.1, QY + 0.62, s * 1.3); b.add(qb, wh); }
    figure(b, qb, QX - 1.0, QY + 1.3, -0.45, 2.3, 0.5); strut(b, qb, V3(QX - 0.8, QY + 1.6, -0.75), V3(QX - 0.4, QY + 4.0, -0.8), 0.04, 0.04);
    figure(b, qb, QX - 1.2, QY + 1.3, 0.5, 2.15, 1.2);
    { const veil = new THREE.PlaneGeometry(1.2, 1.4); veil.rotateY(Math.PI / 2); veil.rotateX(0.5); veil.translate(QX - 1.8, QY + 3.0, 0.9); b.add(qb, veil); }
  }
  // ---- Goethe and Schiller on their pedestals beside the portal
  for (const s of [-1, 1]) { b.box(st, 2.0, 2.8, 2.0, 40.2, 0, s * 5.0); b.box(st, 1.6, 1.0, 1.4, 40.2, 2.8, s * 5.0); figure(b, st, 40.2, 2.8, s * 5.0, 2.2, 0.2); }
  // ---- the auditorium's drum: a half ellipse in plan, its windows, the curved copper roof
  {
    const a = 28.5, bz = 19.9, s = new THREE.Shape(); s.moveTo(-5.7, -bz);
    for (let i = 0; i <= 40; i++) { const t = -Math.PI / 2 + Math.PI * i / 40; s.lineTo(a * Math.cos(t), bz * Math.sin(t)); }
    s.lineTo(-5.7, bz); s.closePath();
    const e = new THREE.ExtrudeGeometry(s, { depth: 24.5, bevelEnabled: false, curveSegments: 1 }); e.rotateX(Math.PI / 2); e.translate(0, 24.5, 0); b.add(st, e);
    for (let i = 0; i < 15; i++) {                                         // windows between pilasters on the storey above the ring
      const t = -1.25 + 2.5 * i / 14, x = a * Math.cos(t), z = bz * Math.sin(t), nx0 = Math.cos(t) / a, nz0 = Math.sin(t) / bz, l = Math.hypot(nx0, nz0);
      opening(x, z, nx0 / l, nz0 / l, 18.6, 1.6, 3.6, 0.0001, i % 3 ? win : hole);
      const tp = t + 1.25 / 14; b.box(st, 0.9, 6.0, 0.35, a * Math.cos(tp), 17.6, bz * Math.sin(tp), -Math.atan2(Math.sin(tp) / bz, Math.cos(tp) / a) + Math.PI / 2);
    }
    const cr = new THREE.CylinderGeometry(1, 1, 0.8, 48, 1, false, 0, Math.PI); cr.scale(a + 0.6, 1, bz + 0.6); cr.translate(0, 24.1, 0); b.add(st, cr);
    const rf = new THREE.CylinderGeometry(0.3, 1, 4.5, 48, 1, false, 0, Math.PI); rf.scale(a + 0.4, 1, bz + 0.4); rf.translate(0, 26.75, 0); b.add(copper, rf);
    for (let i = 0; i <= 36; i++) {                                        // the standing seams, and a heavier rib every sixth
      const t = Math.PI * i / 36, sx = Math.sin(t), sz = Math.cos(t), r = i % 6 ? 0.05 : 0.14;
      strut(b, i % 6 ? copper : st, V3((a + 0.45) * sx, 24.55, (bz + 0.45) * sz), V3(0.3 * (a + 0.4) * sx, 29.0, 0.3 * (bz + 0.4) * sz), r, r, 4);
    }
    b.box(copper, 6.0, 4.5, 2 * bz * 0.3 + 0.8, -2.8, 24.5, 0);
    for (let i = 0; i < 12; i++) { const t = -1.3 + 2.6 * i / 11; b.lathe(st, [[0.22, 0], [0.3, 0.25], [0.06, 1.0]], (a + 0.5) * Math.cos(t), 24.5, (bz + 0.5) * Math.sin(t), 8); }   // the little pointed finials
  }
  // ---- the stage house with its gables, griffins and windows; the side wings; the rear wing
  {
    const x0 = -29.8, x1 = -1.6, hw = 16.5, E = 34, RT = 38.5;
    b.box(st, x1 - x0, E, 2 * hw, (x0 + x1) / 2, 0, 0); b.box(st, x1 - x0 + 0.8, 0.9, 2 * hw + 0.8, (x0 + x1) / 2, E - 0.9, 0);
    for (const sz of [-1, 1]) { const sl = new THREE.BoxGeometry(x1 - x0 + 1.2, 0.3, Math.hypot(hw + 0.6, RT - E) + 0.2); sl.rotateX(sz * Math.atan2(RT - E, hw + 0.6)); sl.translate((x0 + x1) / 2, (E + RT) / 2, sz * (hw + 0.6) / 2); b.add(copper, sl); }
    for (const [x, nx] of [[x1, 1], [x0, -1]]) {
      const tri = new THREE.Shape(); tri.moveTo(-hw - 0.4, 0); tri.lineTo(hw + 0.4, 0); tri.lineTo(0, RT - E); tri.closePath();
      const pd = new THREE.ExtrudeGeometry(tri, { depth: 0.9, bevelEnabled: false }); pd.rotateY(Math.PI / 2); pd.translate(x + (nx > 0 ? -0.45 : -0.45), E, 0); b.add(st, pd);
      for (let k = -3; k <= 3; k++) opening(x, k * 4.4, nx, 0, 28.0, 1.5, 3.4, 0.0001, k % 2 ? win : hole);
      for (const s of [-1, 1]) figure(b, qb, x, E, s * (hw - 0.5), 2.4, 0.8); figure(b, qb, x, RT - 0.3, 0, 2.6, 1.0);   // griffins and the apex figure
    }
    for (const s of [-1, 1]) {
      b.box(st, 36, 19, 17, -23, 0, s * 24.5); b.box(st, 36.6, 0.8, 17.6, -23, 18.2, s * 24.5); b.box(flat, 35.4, 0.2, 16.4, -23, 19.0, s * 24.5);
      for (let x = -39; x < -6; x += 4.2) for (const y of [2, 7.6, 13.2]) opening(x, s * 33, 0, s, y, 1.6, 3.6, 0.8, (Math.round(x + y) % 3) ? win : hole);
      balus([[-41, s * 33.2], [-5.5, s * 33.2]], 19.0, 0.85);
      for (let k = 0; k < 4; k++) figure(b, st, -38 + k * 9.5, 19.0, s * 33.0, 2.3, 0.3 * k);   // the cornice figures (Don Juan, Oberon, Faust …)
    }
    b.box(st, 19.7, 25, 33, -39.55, 0, 0); b.box(st, 20.3, 0.9, 33.6, -39.55, 24.1, 0); b.box(flat, 19, 0.2, 32.4, -39.55, 25.0, 0);
    for (let k = -3; k <= 3; k++) for (const y of [3, 9.5, 16]) opening(-49.4, k * 4.4, -1, 0, y, 1.6, 4.0, 0.8, hole);
    { const ar = new THREE.CircleGeometry(2.4, 24); ar.rotateY(-Math.PI / 2); ar.translate(-49.5, 21.0, 0); b.add(gold, ar); }   // the Saxon arms
  }
  // ---- the candelabra in front of the ring, five each side
  {
    const lampM = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.text, P.yellow, 0.3), emissiveIntensity: 0, roughness: 0.4 }); live.lampMats.push(lampM);
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) {
      const a = s * (a0 + bw * (k + 0.5)), x = Math.cos(a) * (R + 4.5), z = Math.sin(a) * (R + 4.5);
      b.box(st, 0.9, 1.0, 0.9, x, 0, z); b.cyl(iron, 0.14, 0.1, 4.0, x, 1.0, z, 8);
      for (let j = 0; j < 4; j++) { const t = j * Math.PI / 2; b.add(lampM, new THREE.SphereGeometry(0.22, 10, 8), x + Math.cos(t) * 0.55, 4.5, z + Math.sin(t) * 0.55); }
      b.add(lampM, new THREE.SphereGeometry(0.25, 10, 8), x, 5.25, z);
    }
  }
  b.done(g);
  SIGHTS.semperoper = { at: [C[0] + 0.5463 * 20, C[1] + 0.8376 * 20], h: 38.5, pts: LM['Semperoper'] ? LM['Semperoper'].pts : null, ay: 45 };
}
// ---------------------------------------------------------------------------------------------- the Kreuzkirche
// The city's main Protestant church on the Altmarkt, home of the Kreuzchor: rebuilt 1764–1792 after the Prussian
// bombardment (Schmidt, Exner, Hölzer), the tower finished in 1788, burnt out in 1945. Laid out on the map's parts
// (OSM way 1087238064 and its 80 building:parts) and the plan in "Die Bauten von Dresden" (1878, 112 x 80 Ellen):
// a hall 63.7 x 40.5 m whose east end is a half ellipse, the tower in the middle of the west front. Walls of Elbe
// sandstone, blackened, with light new stones: giant Corinthian pilasters on a high plinth, lower windows with
// segmental heads, upper ones with basket arches, the main cornice at 17 m with its copper weathering, a windowed
// attic to 24 m, a steep copper roof (hipped to the west, half a cone over the apse) with dormers. Porticos in the
// middle of the long sides: three-quarter columns, a pediment; portals west and east. The tower (92 m) after the
// Hofkirche's: a square stage with paired columns on its cut corners and a big arched opening each side (to 46 m),
// the clock stage with scrolls on its corners and a 3 m dial each side, the platform at 54 m with its iron railing,
// a second stage of paired columns round tall arches, an attic with oculi, a stone cap, the copper finial, the gilt
// orb and cross.
{
  const kb = new Build(), g = new THREE.Group();
  g.position.set(-188.1, 0, 344.0); g.rotation.y = Math.atan2(-0.1232, 0.9924); CITY.add(g);   // local x along the axis to the altar, z to the south
  const wall = sandMat(0.42), trim = sandMat(0.3, [2.2, 2.2]), win = lit(mix(P.yellow, P.peach, 0.35), 0.55), hole = M.dark;
  STONES.push(wall, trim);
  const E = 35, A = 19.5, BV = 19.9, W0 = -5.6, EF = 54.0;
  // the plan grown by off: the long sides straight, the west corners cut, the apse a half ellipse cut flat by the east portal
  const plan = (off) => {
    const a = A + off, bv = BV + off, w = W0 - off, c = 1.6, pts = [[w, -bv + c], [w + c, -bv]];
    for (let i = 0; i <= 32; i++) { const f = -Math.PI / 2 + i * Math.PI / 32; pts.push([Math.min(E + a * Math.cos(f), EF + off), bv * Math.sin(f)]); }
    pts.push([w + c, bv], [w, bv - c]); return pts;
  };
  // a chamfered rectangle (the tower's stages), centred on cu
  const octR = (w, d, c, cu = 0) => [[cu - w / 2 + c, -d / 2], [cu + w / 2 - c, -d / 2], [cu + w / 2, -d / 2 + c], [cu + w / 2, d / 2 - c], [cu + w / 2 - c, d / 2], [cu - w / 2 + c, d / 2], [cu - w / 2, d / 2 - c], [cu - w / 2, -d / 2 + c]];
  const extr = (pts, y0, y1) => {
    const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, -v)));
    const e = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 }); e.rotateX(-Math.PI / 2); e.translate(0, y0, 0); return e;
  };
  const slab = (mat, pts, y0, y1) => kb.add(mat, extr(pts, y0, y1));
  const arch = (w, h, rise) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - rise); s.absellipse(0, h - rise, w / 2, rise, 0, Math.PI, false); s.lineTo(-w / 2, 0); return s; };
  const face = (mat, geo, u, v, nu, nv, y, out) => { geo.rotateY(Math.atan2(nu, nv)); geo.translate(u + nu * out, y, v + nv * out); kb.add(mat, geo); };
  const opening = (u, v, nu, nv, y, w, h, rise, mat = win) => {
    face(trim, new THREE.ShapeGeometry(arch(w + 0.6, h + 0.35, rise + 0.3), 8), u, v, nu, nv, y - 0.25, 0.05);
    face(mat, new THREE.ShapeGeometry(arch(w, h, rise), 8), u, v, nu, nv, y, 0.1);
  };
  const pil = (u, v, nu, nv, y0, y1, w = 1.2, d = 0.5, mat = trim) => kb.box(mat, w, y1 - y0, d, u + nu * d * 0.4, y0, v + nv * d * 0.4, Math.atan2(nu, nv));
  const col = (u, v, y0, y1, r) => { kb.box(trim, r * 2.9, 0.45, r * 2.9, u, y0, v); kb.cyl(trim, r, r * 0.88, y1 - y0 - 1.15, u, y0 + 0.45, v, 12); kb.box(trim, r * 2.6, 0.7, r * 2.6, u, y1 - 0.7, v); };

  // ---- the hall: plinth, walls, the main cornice with its copper slope, the attic and its cornice
  slab(trim, plan(0.45), 0, 2.0); slab(wall, plan(0), 0, 24);
  slab(trim, plan(0.75), 16.9, 17.9); slab(copper, plan(0.95), 17.9, 18.25);
  slab(trim, plan(0.55), 23.2, 24.2); slab(copper, plan(0.7), 24.2, 24.45);
  // the bays: points on the wall and their outward normals, along the long sides and round the apse
  const bays = [];
  for (const s of [-1, 1]) {
    for (const u of [0.15, 8.45, 30.8]) bays.push({ u, v: s * BV, nu: 0, nv: s });
    for (const fd of [74, 45, 23]) { const f = fd * Math.PI / 180, nu = Math.cos(f) / A, nv = s * Math.sin(f) / BV, l = Math.hypot(nu, nv); bays.push({ u: E + A * Math.cos(f), v: s * BV * Math.sin(f), nu: nu / l, nv: nv / l }); }
    for (const u of [-4.0, 4.3, 12.2, 27.0, 34.6]) { pil(u, s * BV, 0, s, 2.0, 16.9); kb.box(trim, 1.7, 0.75, 0.8, u, 16.15, s * (BV + 0.3)); pil(u, s * BV, 0, s, 18.25, 23.2, 1.0, 0.35); }
    for (const fd of [57.5, 32.5, 13.5]) {
      const f = fd * Math.PI / 180, nu = Math.cos(f) / A, nv = s * Math.sin(f) / BV, l = Math.hypot(nu, nv), u = E + A * Math.cos(f), v = s * BV * Math.sin(f);
      pil(u, v, nu / l, nv / l, 2.0, 16.9); pil(u, v, nu / l, nv / l, 18.25, 23.2, 1.0, 0.35);
    }
  }
  for (const { u, v, nu, nv } of bays) {
    opening(u, v, nu, nv, 3.0, 2.3, 4.6, 0.45);      // the lower windows, segmental heads
    opening(u, v, nu, nv, 9.0, 2.3, 6.4, 0.8);       // the upper ones, basket arches
    opening(u, v, nu, nv, 19.3, 1.7, 2.7, 0.85);     // the attic's
  }
  // ---- the porticos on the long sides: a risalit, three-quarter columns, a door and a window, the pediment
  for (const s of [-1, 1]) {
    kb.box(wall, 14.0, 17.9, 2.6, 19.6, 0, s * (BV + 1.2));
    kb.box(trim, 15.6, 0.45, 3.6, 19.6, 0, s * (BV + 1.6));
    kb.box(trim, 15.2, 1.0, 3.3, 19.6, 16.9, s * (BV + 1.55)); kb.box(copper, 15.5, 0.3, 3.6, 19.6, 17.9, s * (BV + 1.6));
    for (const [u, v] of [[13.8, 20.1], [13.9, 22.2], [16.1, 22.2], [23.6, 22.2], [25.8, 20.1], [25.9, 22.2]]) col(u, s * v, 2.0, 16.9, 0.62);
    opening(19.6, s * 22.5, 0, s, 2.0, 3.2, 6.4, 1.6, hole);
    opening(19.6, s * 22.5, 0, s, 9.6, 2.6, 6.0, 1.3);
    for (let k = 0; k < 3; k++) kb.box(trim, 6.5 - k * 0.6, 0.18, 1.2, 19.6, k * 0.18 + 0.0, s * (BV + 3.3 - k * 0.35));   // steps
    const tri = new THREE.Shape(); tri.moveTo(-7.6, 0); tri.lineTo(7.6, 0); tri.lineTo(0, 4.0); tri.closePath();
    const pd = new THREE.ExtrudeGeometry(tri, { depth: 1.6, bevelEnabled: false }); pd.translate(0, 0, -0.8); pd.translate(19.6, 18.25, s * (BV + 2.0)); kb.add(trim, pd);
    for (const sx of [-1, 1]) {   // the raking cornice in copper
      const rk = new THREE.BoxGeometry(8.7, 0.3, 2.0); rk.rotateZ(sx * -Math.atan2(4.0, 7.6)); rk.translate(19.6 + sx * 3.8, 18.25 + 2.1, s * (BV + 2.0)); kb.add(copper, rk);
    }
  }
  // ---- the west front: the tower's projecting base, its portal, columns, the dedication in the frieze
  kb.box(wall, 3.6, 24, 10.0, -7.3, 0, 0); kb.box(trim, 4.4, 2.0, 11.0, -7.4, 0, 0);
  kb.box(trim, 4.4, 1.0, 11.6, -7.5, 16.9, 0); kb.box(copper, 4.7, 0.35, 12.0, -7.6, 17.9, 0);
  for (const [u, v] of [[-8.6, 6.0], [-6.3, 8.0]]) for (const s of [-1, 1]) col(u, s * v, 2.0, 16.9, 0.62);
  opening(-9.1, 0, -1, 0, 2.0, 3.4, 6.8, 1.7, hole); opening(-9.1, 0, -1, 0, 10.0, 2.6, 5.8, 1.3);
  for (let k = 0; k < 3; k++) kb.box(trim, 1.4 - k * 0.3, 0.18, 12 - k * 0.8, -10.0 + k * 0.15, k * 0.18, 0);
  {
    const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 128; const c = cv.getContext('2d');
    c.fillStyle = '#3a342c'; c.fillRect(0, 0, 2048, 128); c.fillStyle = '#e8c46a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '600 64px Georgia, serif';
    c.fillText('AEDES SACRAE CRVCIS SERVAT. CRVCIFIXO DEDIC. A. S. MDCCXC', 1024, 68);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: new THREE.Color(1, 0.9, 0.7), emissiveMap: t, emissiveIntensity: 0 }); m.userData.k = 0.3; live.windowMats.push(m);
    const pl = new THREE.PlaneGeometry(9.6, 0.6); pl.rotateY(-Math.PI / 2); pl.translate(-9.13, 17.0 + 0.5, 0);
    const mesh = new THREE.Mesh(pl, m); g.add(mesh);
  }
  // ---- the east portal on the apse's flat end, and its round steps
  for (const s of [-1, 1]) col(54.3, s * 4.1, 2.0, 16.9, 0.55);
  opening(54.05, 0, 1, 0, 2.0, 3.0, 6.2, 1.5, hole); opening(54.05, 0, 1, 0, 9.4, 2.4, 5.6, 1.2);
  for (let k = 0; k < 8; k++) { const r = 4.6 - k * 0.35, st = new THREE.CylinderGeometry(r, r, 0.18, 20, 1, false, 0, Math.PI); st.translate(54.0, k * 0.18 + 0.09, 0); kb.add(trim, st); }

  // ---- the copper roof: a hip to the west, the ridge, half a cone over the apse; dormers
  {
    const Y0 = 24.45, Y1 = 36, RV = 19.0, U0 = -5.3, R0 = 12.6, pos = [];
    const tri = (a, b, c) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ny = ab[2] * ac[0] - ab[0] * ac[2]; (ny > 0 ? [a, b, c] : [a, c, b]).forEach((p) => pos.push(...p)); };
    tri([U0, Y0, -RV], [U0, Y0, RV], [R0, Y1, 0]);
    for (const s of [-1, 1]) { tri([U0, Y0, s * RV], [E, Y0, s * RV], [E, Y1, 0]); tri([U0, Y0, s * RV], [E, Y1, 0], [R0, Y1, 0]); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.computeVertexNormals(); kb.add(copper, rg);
    const cone = new THREE.ConeGeometry(1, Y1 - Y0, 40, 1, true, 0, Math.PI); cone.scale(A - 0.4, 1, RV); cone.translate(E, Y0 + (Y1 - Y0) / 2, 0); kb.add(copper, cone);
    kb.box(copper, E - R0 + 0.3, 0.35, 0.5, (E + R0) / 2, Y1 - 0.15, 0);   // the ridge
    for (const s of [-1, 1]) for (const u of [9, 19.5, 29.5, 40.7]) {
      kb.box(trim, 2.3, 2.5, 3.0, u, 27.4, s * 10.7);
      const cap = new THREE.BoxGeometry(2.7, 0.2, 3.6); cap.rotateX(s * 0.22); cap.translate(u, 30.0, s * 10.9); kb.add(copper, cap);
      const w = new THREE.PlaneGeometry(1.3, 1.6); w.rotateY(s > 0 ? 0 : Math.PI); w.translate(u, 28.5, s * 12.22); kb.add(win, w);
    }
    kb.box(trim, 3.0, 2.6, 6.4, 45.6, 28.4, 0);
    const rd = new THREE.CylinderGeometry(3.2, 3.2, 3.4, 16, 1, false, 0, Math.PI); rd.rotateZ(Math.PI / 2); rd.translate(45.6, 31.0, 0); kb.add(copper, rd);
    const w = new THREE.PlaneGeometry(2.6, 1.8); w.rotateY(Math.PI / 2); w.translate(47.12, 29.6, 0); kb.add(win, w);
  }

  // ---- the tower
  // the faces of a chamfered stage: [point, normal, half width] for the four sides and the four cut corners
  const sides = (w, d, c, cu = 0) => [[cu + w / 2, 0, 1, 0, d / 2 - c], [cu - w / 2, 0, -1, 0, d / 2 - c], [cu, d / 2, 0, 1, w / 2 - c], [cu, -d / 2, 0, -1, w / 2 - c]];
  const corners = (w, d, c, cu = 0) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [cu + a * (w / 2 - c / 2), b * (d / 2 - c / 2), a / Math.SQRT2, b / Math.SQRT2]);
  // a scroll on a corner: a quarter round from the wall down onto the cornice below, outward along (nu, nv)
  const scroll = (u, v, nu, nv, y, R, r) => {
    for (const t of [-0.45, 0.45]) {
      const tg = new THREE.TorusGeometry(R, r, 6, 10, Math.PI / 2); tg.rotateZ(Math.PI); tg.rotateY(Math.atan2(-nv, nu));
      tg.translate(u + nu * R - nv * t, y + R, v + nv * R + nu * t); kb.add(trim, tg);
      const eye = new THREE.CylinderGeometry(r * 1.3, r * 1.3, 0.25, 10); eye.rotateX(Math.PI / 2); eye.rotateY(Math.atan2(-nv, nu)); eye.translate(u + nu * R - nv * t, y + r * 1.2, v + nv * R + nu * t); kb.add(trim, eye);
    }
  };
  const railing = (pts, y, h = 1.1) => {
    for (let i = 0; i < pts.length; i++) {
      const [u0, v0] = pts[i], [u1, v1] = pts[(i + 1) % pts.length], L = Math.hypot(u1 - u0, v1 - v0), a = Math.atan2(-(v1 - v0), u1 - u0);
      kb.box(iron, L, 0.07, 0.07, (u0 + u1) / 2, y + h, (v0 + v1) / 2, a); kb.box(iron, L, 0.05, 0.05, (u0 + u1) / 2, y + 0.15, (v0 + v1) / 2, a);
      for (let k = 0; k < L; k += 0.45) { const f = k / L; kb.box(iron, 0.04, h, 0.04, u0 + (u1 - u0) * f, y, v0 + (v1 - v0) * f); }
    }
  };
  // A: the square stage (to 46 m): paired three-quarter columns on the cut corners, an arched sound opening each side
  {
    const w = 14.8, d = 15.8, c = 2.4, cu = -0.6;
    slab(wall, octR(w, d, c, cu), 17.9, 44.6); slab(trim, octR(w + 0.6, d + 0.6, c + 0.25, cu), 24.45, 25.6);
    slab(trim, octR(w + 1.2, d + 1.2, c + 0.5, cu), 43.4, 44.6); slab(trim, octR(w + 1.6, d + 1.6, c + 0.66, cu), 44.6, 45.4); slab(copper, octR(w + 1.9, d + 1.9, c + 0.8, cu), 45.4, 45.8);
    for (const [u, v, nu, nv, hw] of sides(w, d, c, cu)) {
      opening(u, v, nu, nv, 31.2, 3.5, 7.2, 1.75, hole);
      kb.box(trim, 4.3, 0.95, 0.55, u + nu * 0.3, 30.25, v + nv * 0.3, Math.atan2(nu, nv));               // the little balustrade at its sill
      for (const t of [-1, 1]) pil(u - nv * t * (hw - 0.9), v + nu * t * (hw - 0.9), nu, nv, 25.6, 43.4, 1.3, 0.45);
      opening(u, v, nu, nv, 26.6, 1.6, 2.6, 0.8);                                                        // a small window under it
    }
    for (const [u, v, nu, nv] of corners(w, d, c, cu)) for (const t of [-0.75, 0.75]) {
      const x = u + nu * 0.25 - nv * t, z = v + nv * 0.25 + nu * t;
      kb.box(trim, 1.6, 2.2, 1.6, x, 25.6, z); kb.cyl(trim, 0.58, 0.5, 14.8, x, 27.8, z, 12); kb.box(trim, 1.45, 0.8, 1.45, x, 42.6, z);
      kb.box(trim, 1.7, 1.2, 1.7, x + nu * 0.15, 43.4, z + nv * 0.15);                                    // the entablature breaking out over it
    }
  }
  // B: the clock stage (46–54.6 m): scrolls on the corners, the dials, the platform and its railing
  {
    const w = 11.0, d = 11.3, c = 1.9;
    slab(wall, octR(w, d, c), 45.8, 53.4); slab(trim, octR(w + 0.5, d + 0.5, c + 0.2), 45.8, 46.6);
    slab(trim, octR(w + 1.0, d + 1.0, c + 0.4), 52.6, 53.4); slab(trim, octR(w + 1.5, d + 1.5, c + 0.6), 53.4, 54.2); slab(copper, octR(w + 1.7, d + 1.7, c + 0.7), 54.2, 54.5);
    for (const [u, v, nu, nv] of corners(w, d, c)) scroll(u, v, nu, nv, 45.8, 1.7, 0.32);
    railing(octR(w + 1.4, d + 1.4, c + 0.55), 54.5);
    // the dials: 3 m across, lit at night; hands that keep the time (live.kkClock)
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d');
    cx.fillStyle = '#e4e8ee'; cx.beginPath(); cx.arc(128, 128, 126, 0, Math.PI * 2); cx.fill();
    cx.strokeStyle = '#2b3346'; cx.lineWidth = 5; cx.beginPath(); cx.arc(128, 128, 118, 0, Math.PI * 2); cx.stroke(); cx.beginPath(); cx.arc(128, 128, 84, 0, Math.PI * 2); cx.lineWidth = 2; cx.stroke();
    cx.fillStyle = '#2b3346'; cx.font = '600 26px Georgia, serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i * Math.PI / 6; cx.save(); cx.translate(128 + Math.sin(a) * 101, 128 - Math.cos(a) * 101); cx.rotate(a); cx.fillText(n, 0, 0); cx.restore(); });
    for (let i = 0; i < 60; i++) { const a = i * Math.PI / 30, r0 = i % 5 ? 112 : 106; cx.beginPath(); cx.moveTo(128 + Math.sin(a) * r0, 128 - Math.cos(a) * r0); cx.lineTo(128 + Math.sin(a) * 117, 128 - Math.cos(a) * 117); cx.lineWidth = i % 5 ? 1.5 : 3; cx.stroke(); }
    const dt = new THREE.CanvasTexture(cv); dt.colorSpace = THREE.SRGBColorSpace; dt.anisotropy = 8;
    const dial = new THREE.MeshStandardMaterial({ map: dt, roughness: 0.6, emissive: new THREE.Color(1, 0.95, 0.85), emissiveMap: dt, emissiveIntensity: 0 }); dial.userData.k = 0.5; live.windowMats.push(dial);
    const hands = [];
    for (const [u, v, nu, nv] of sides(w, d, c)) {
      face(trim, new THREE.CircleGeometry(1.85, 32), u, v, nu, nv, 50.0, 0.06);
      const dg = new THREE.CircleGeometry(1.5, 32); dg.rotateY(Math.atan2(nu, nv)); dg.translate(u + nu * 0.12, 50.0, v + nv * 0.12); g.add(new THREE.Mesh(dg, dial));
      const hg = new THREE.Group(); hg.position.set(u + nu * 0.17, 50.0, v + nv * 0.17); hg.rotation.y = Math.atan2(nu, nv); g.add(hg);
      const hand = (L, wd) => { const b = new THREE.BoxGeometry(wd, L, 0.05); b.translate(0, L / 2 - 0.15, 0); const m = new THREE.Mesh(b, gold); hg.add(m); return m; };
      hands.push({ h: hand(0.95, 0.13), m: hand(1.35, 0.08) });
      for (const t of [-1, 1]) { const cr = new THREE.BoxGeometry(0.9, 0.35, 0.3); cr.translate(t * 1.5, 0, 0); cr.rotateZ(t * 0.6); face(trim, cr, u, v, nu, nv, 50.0 + 1.6, 0.2); }   // the cartouche's ears
    }
    live.kkClock = (live.kkClock || []).concat(hands);
  }
  // C: the upper stage of columns (54.6–67 m): paired columns on the cut corners, tall arches with iron balconies
  {
    const w = 8.4, d = 9.4, c = 1.6, cu = 0.1;
    slab(wall, octR(w, d, c, cu), 54.5, 64.4); slab(trim, octR(w + 0.4, d + 0.4, c + 0.15, cu), 54.5, 55.1);
    for (const [u, v, nu, nv] of sides(w, d, c, cu)) {
      opening(u, v, nu, nv, 56.4, 2.4, 6.4, 1.2, hole);
      kb.box(iron, 2.8, 1.0, 0.06, u + nu * 0.55, 56.4, v + nv * 0.55, Math.atan2(nu, nv)); kb.box(trim, 3.0, 0.2, 0.7, u + nu * 0.3, 56.2, v + nv * 0.3, Math.atan2(nu, nv));
    }
    for (const [u, v, nu, nv] of corners(w, d, c, cu)) for (const t of [-0.55, 0.55]) {
      const x = u + nu * 0.2 - nv * t, z = v + nv * 0.2 + nu * t;
      kb.box(trim, 1.1, 1.0, 1.1, x, 55.1, z); kb.cyl(trim, 0.4, 0.34, 7.5, x, 56.1, z, 10); kb.box(trim, 1.0, 0.8, 1.0, x, 63.6, z);
    }
    slab(trim, octR(w + 0.9, d + 0.6, c + 0.3, cu), 64.4, 65.9); slab(trim, octR(w + 1.6, d + 1.2, c + 0.55, cu), 65.9, 66.8); slab(copper, octR(w + 1.8, d + 1.4, c + 0.65, cu), 66.8, 67.1);
  }
  // D: the attic with an oculus each side and scrolls on its corners, the stone cap, the copper finial, orb and cross
  {
    const w = 7.2, d = 7.8, c = 1.5;
    slab(wall, octR(w, d, c), 67.1, 70.4);
    for (const [u, v, nu, nv] of sides(w, d, c)) { face(trim, new THREE.RingGeometry(0.62, 0.95, 20), u, v, nu, nv, 68.8, 0.05); face(win, new THREE.CircleGeometry(0.62, 20), u, v, nu, nv, 68.8, 0.08); }
    for (const [u, v, nu, nv] of corners(w, d, c)) scroll(u, v, nu, nv, 67.1, 1.1, 0.25);
    slab(trim, octR(w + 0.7, d + 0.7, c + 0.3), 70.4, 71.1);
    const cap = new THREE.LatheGeometry([[3.35, 0], [3.4, 0.5], [3.25, 1.6], [2.9, 3.0], [2.25, 4.6], [1.5, 6.0], [0.9, 7.1], [0.7, 7.9]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
    cap.scale(0.86, 1, 1.03); cap.translate(0, 71.1, 0); kb.add(trim, cap);
    kb.cyl(trim, 0.8, 0.75, 0.45, 0, 79.0, 0, 16);
    kb.lathe(copper, [[0.75, 0], [1.1, 0.6], [1.25, 1.5], [1.1, 2.4], [0.6, 3.2], [0.32, 3.8], [0.42, 4.5], [0.62, 5.2], [0.5, 6.0], [0.2, 6.8], [0.12, 8.6]], 0, 79.45, 0, 20);
    const orb = new THREE.SphereGeometry(0.55, 16, 10); orb.translate(0, 88.5, 0); kb.add(gold, orb);
    kb.box(gold, 0.18, 3.0, 0.18, 0, 88.9, 0); kb.box(gold, 1.3, 0.18, 0.18, 0, 90.8, 0);
  }
  kb.done(g);
  SIGHTS.kreuzkirche = { at: [-188.1, 344.0], h: 92, pts: LM['Kreuzkirche'] ? LM['Kreuzkirche'].pts : null, ay: 80 };
}

// ---------------------------------------------------------------------------------------------- the Yenidze
// Martin Hammitzsch's cigarette factory of 1907–1909 for Hugo Zietz, dressed after the tomb mosque of Emir Khair Bak in
// Cairo (research_yen_str: dewiki, yenidze.eu, statistik-dresden, OSM ways 33719917, 33778686, 225824610, Commons photos).
// On the map's plan, in its own frame (u along the long axis at 33.6° NNE, v at 123.6° ESE): the five storeys of a concrete
// skeleton in cream render, the piers and corners striped salmon-red and white, the windows plain below and Moorish
// pointed arches with salmon frames above, in threes; the mosaic stalactite frieze under the cornice, the white stepped
// crenellation, the green glazed-tile mansard with its dormers; eight slender pinnacles with green-copper spires, the
// little dark onion on its turret at the SSW corner; the entrance on the NNE end. The dome risalit carries the octagonal
// base with its gables, the drum of arched windows, the band "YENIDZE • YENIDZE", the band of red rosettes and the pointed
// onion of glass, 18 m across, its diamond strapwork gilt by day, yellow with sky-blue lattice when it glows from inside
// at night; the gilt crown on top at 62 m. The chimney as a minaret on the ESE face: striped, two stalactite balconies,
// a railed gallery, the white top shaft and the openwork lattice cage with its gilt crescent ring (about 64 m, EST).
{
  const ll = (la, lo) => [(lo - META.origin[1]) * Math.cos(META.origin[0] * Math.PI / 180) * 111320, -(la - META.origin[0]) * 110540];
  const [ox, oz] = ll(51.058967, 13.726718), bear = 33.6 * Math.PI / 180;
  const g = new THREE.Group(); g.position.set(ox, 0, oz); g.rotation.y = Math.atan2(Math.cos(bear), Math.sin(bear)); CITY.add(g);
  const b = new Build(), rng = makeRng(909), hex = (c) => '#' + c.getHexString();
  const cream = boxMat({ map: tex('bt_render'), tile: [6, 6], color: mix(P.text, P.yellow, 0.2), rough: 0.85, bump: 0.01 });
  const whiteS = sandMat(0, [2, 2], mix(P.text, P.yellow, 0.1));
  const salmon = mix(P.peach, P.maroon, 0.38).lerp(P.text, 0.12), creamC = mix(P.text, P.yellow, 0.2);
  const flood = (m, k) => { m.emissive = new THREE.Color(1, 0.88, 0.74); if (m.map) m.emissiveMap = m.map; else m.emissive.multiply(salmon); m.emissiveIntensity = 0; m.userData.k = k; live.windowMats.push(m); return m; };   // the floodlight, like STONES
  const redM = flood(new THREE.MeshStandardMaterial({ color: salmon, roughness: 0.8 }), 0.4);
  const stripes = (rep) => {   // salmon bands 0.35 m over 0.6 m of cream
    const cv = document.createElement('canvas'); cv.width = 8; cv.height = 64; const c = cv.getContext('2d');
    c.fillStyle = hex(creamC); c.fillRect(0, 0, 8, 64); c.fillStyle = hex(salmon); c.fillRect(0, 0, 8, 24);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, rep);
    return flood(new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }), 0.36);
  };
  const pierM = stripes(28 / 0.95);
  const tileM = boxMat({ map: tex('yen_tile'), tile: [2.2, 2.2], color: mix(P.green, P.teal, 0.25).lerp(P.text, 0.35), rough: 0.35, metal: 0.05, bump: 0.02 });
  const mosaic = boxMat({ map: tex('yen_mosaic'), tile: [1.3, 1.3], color: mix(P.text, P.blue, 0.1), rough: 0.4, bump: 0.01 });
  const verd = new THREE.MeshStandardMaterial({ color: mix(P.teal, P.green, 0.3).lerp(P.text, 0.25), roughness: 0.5, metalness: 0.2 });
  const winOn = lit(mix(P.yellow, P.peach, 0.4), 0.7), winOff = lit(mix(P.yellow, P.peach, 0.4), 0.05);
  STONES.push(cream, whiteS);   // (STONES takes boxMat / sandMat materials only)
  // the plan: the main block and the south wing (rebuilt after 1945) with its chamfered SSW end
  const PLAN = [[32.5, -12.4], [32.5, 7.4], [-18, 7.4], [-18, 14.8], [-42.9, 14.8], [-43.7, 10.9], [-39.8, -8.7], [-35.5, -12.4]];
  const prism = (pts, y0, y1, mat) => { const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))); const e = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }); e.rotateX(-Math.PI / 2); e.translate(0, y0, 0); b.add(mat, e); };
  const EAVE = 28.1, RIS = [4, 22], DC = [12.9, -2.5];
  prism(PLAN, 0, EAVE, cream);
  // the dome risalit, standing a little proud on both long faces
  b.box(cream, RIS[1] - RIS[0], EAVE, 21.2, (RIS[0] + RIS[1]) / 2, 0, -2.5);
  // a pointed (Moorish) arch opening w wide, h high, its foot at 0, facing +z
  const ogee = (w, h) => { const s = new THREE.Shape(), r = w / 2, k = h - w * 0.7; s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, k); s.quadraticCurveTo(r, k + w * 0.45, 0, h); s.quadraticCurveTo(-r, k + w * 0.45, -r, k); s.lineTo(-r, 0); return s; };
  const ROWS = [[0.9, 1.0, 'r', 2], [3.3, 2.6, 'r', 2], [7.5, 2.6, 'r', 2], [11.7, 2.6, 'r', 2], [15.8, 2.9, 'a', 3], [20.1, 2.9, 'a', 3], [23.9, 2.3, 'a', 3]];
  // the faces: [a, b, outward offset]; the risalit's own faces replace the main wall's behind them
  const faces = [];
  for (let i = 0; i < PLAN.length; i++) {
    const A = PLAN[i], B = PLAN[(i + 1) % PLAN.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    let nx = (B[1] - A[1]) / L, nz = -(B[0] - A[0]) / L;
    if (inPoly((A[0] + B[0]) / 2 + nx * 0.6, (A[1] + B[1]) / 2 + nz * 0.6, PLAN)) { nx = -nx; nz = -nz; }
    faces.push([A, B, nx, nz, false]);
  }
  faces.push([[RIS[0], -13.1], [RIS[1], -13.1], 0, -1, true], [[RIS[0], 8.1], [RIS[1], 8.1], 0, 1, true]);
  const inRis = (x, z) => x > RIS[0] - 0.5 && x < RIS[1] + 0.5 && (z < -12 || z > 7);
  for (const [A, B, nx, nz, isRisFace] of faces) {
    const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz); if (L < 4) continue;
    const mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
    const ry = Math.atan2(-dz, dx), fy = Math.atan2(nx, nz), n = Math.max(1, Math.round(L / 5.8));
    // the muqarnas frieze, the cornice, the stepped crenellation, a plinth of granite-grey
    b.box(mosaic, L + 0.3, 1.3, 0.5, mx + nx * 0.25, 26.3, mz + nz * 0.25, ry);
    b.box(whiteS, L + 0.8, 0.5, 0.9, mx + nx * 0.4, 27.6, mz + nz * 0.4, ry);
    b.box(redM, L + 0.1, 0.9, 0.4, mx + nx * 0.2, 0, mz + nz * 0.2, ry);
    for (let s = 0.55; s < L - 0.3; s += 1.1) {
      const t = s / L, x = A[0] + dx * t + nx * 0.5, z = A[1] + dz * t + nz * 0.5;
      b.box(whiteS, 0.8, 0.45, 0.3, x, EAVE, z, ry); b.box(whiteS, 0.55, 0.35, 0.3, x, EAVE + 0.45, z, ry); b.box(whiteS, 0.28, 0.3, 0.3, x, EAVE + 0.8, z, ry);
    }
    for (let k = 0; k < n; k++) {
      const tc = (k + 0.5) / n, cx = A[0] + dx * tc, cz = A[1] + dz * tc;
      if (!isRisFace && inRis(cx, cz)) continue;
      const bw = L / n;
      for (const [y, h, kind, cnt] of ROWS) {
        const w = kind === 'a' ? 1.05 : 1.45, gap = kind === 'a' ? 1.45 : 2.0;
        for (let j = 0; j < cnt; j++) {
          const off = (j - (cnt - 1) / 2) * gap, t = tc + off / L, x = A[0] + dx * t + nx * 0.06, z = A[1] + dz * t + nz * 0.06;
          const gl = kind === 'a' ? new THREE.ShapeGeometry(ogee(w, h), 6) : new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
          gl.rotateY(fy); gl.translate(x, y, z); b.add(rng() < 0.45 ? winOn : winOff, gl);
          if (kind === 'a') { const fr = new THREE.ShapeGeometry(ogee(w + 0.45, h + 0.3), 6); fr.translate(0, -0.12, 0); fr.rotateY(fy); fr.translate(x - nx * 0.02, y, z - nz * 0.02); b.add(redM, fr); }
          else b.box(whiteS, w + 0.3, 0.15, 0.2, x, y - 0.15, z, ry);
        }
      }
      // the striped pier at the bay's edge
      { const t = k / n, x = A[0] + dx * t + nx * 0.18, z = A[1] + dz * t + nz * 0.18; b.box(pierM, 1.15, 26.3, 0.4, x, 0, z, ry); }
    }
    const x = B[0] + nx * 0.18, z = B[1] + nz * 0.18; b.box(pierM, 1.15, 26.3, 0.4, x, 0, z, ry);
  }
  // the mansard of green glazed tiles over the main block and the wing, with round-arched white dormers
  const quad = (mat, A, B, C, D, hint) => { const nrm = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A)); const pts = nrm.dot(hint) >= 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C]; const q = new THREE.BufferGeometry().setFromPoints(pts); q.computeVertexNormals(); b.add(mat, q); };
  const mansard = (x0, x1, z0, z1, y0, y1, i0, i1) => {
    const lo = [[x0 + i0, z0 + i0], [x1 - i0, z0 + i0], [x1 - i0, z1 - i0], [x0 + i0, z1 - i0]], hi = [[x0 + i1, z0 + i1], [x1 - i1, z0 + i1], [x1 - i1, z1 - i1], [x0 + i1, z1 - i1]];
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; quad(tileM, V3(lo[k][0], y0, lo[k][1]), V3(lo[j][0], y0, lo[j][1]), V3(hi[j][0], y1, hi[j][1]), V3(hi[k][0], y1, hi[k][1]), V3((lo[k][0] + lo[j][0]) / 2 - (x0 + x1) / 2, 0.5, (lo[k][1] + lo[j][1]) / 2 - (z0 + z1) / 2)); }
    const top = new THREE.PlaneGeometry(x1 - x0 - 2 * i1, z1 - z0 - 2 * i1); top.rotateX(-Math.PI / 2); top.translate((x0 + x1) / 2, y1, (z0 + z1) / 2); b.add(M.roof, top);
  };
  mansard(-18, 32.5, -12.4, 7.4, EAVE + 1.0, EAVE + 4.6, 0.7, 2.9);
  mansard(-41.5, -18, -11.5, 14.8, EAVE + 1.0, EAVE + 4.6, 0.7, 2.9);
  b.box(cream, 50, 1.0, 19.8, 7.25, EAVE, -2.5); b.box(cream, 23.5, 1.0, 26.3, -29.75, EAVE, 1.65);
  for (const [z, sd] of [[-12.4 + 1.8, -1], [7.4 - 1.8, 1]]) for (let x = -15; x < 31; x += 5.8) {
    if (x > RIS[0] - 1 && x < RIS[1] + 1) continue;
    b.box(whiteS, 1.6, 2.2, 1.6, x, EAVE + 1.0, z);
    const d = new THREE.ShapeGeometry(ogee(0.9, 1.6), 5); if (sd < 0) d.rotateY(Math.PI); d.translate(x, EAVE + 1.2, z + sd * 0.81); b.add(rng() < 0.5 ? winOn : winOff, d);
    b.add(whiteS, new THREE.SphereGeometry(0.85, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1), x, EAVE + 3.2, z);
  }
  // the entrance on the NNE end: the striped horseshoe arch, the rosette window, the green tiled surround
  {
    const fx = 32.5, z = 3.6;
    b.box(tileM, 0.3, 9.2, 4.6, fx + 0.15, 0.4, z);
    const door = new THREE.PlaneGeometry(2.4, 3.6); door.rotateY(Math.PI / 2); door.translate(fx + 0.32, 2.2, z); b.add(M.dark, door);
    const ring = new THREE.TorusGeometry(1.6, 0.32, 5, 20, Math.PI * 1.25); ring.rotateZ(-Math.PI * 0.125); ring.rotateY(Math.PI / 2); ring.translate(fx + 0.34, 6.6, z); b.add(pierM, ring);
    const ros = new THREE.CircleGeometry(1.2, 20); ros.rotateY(Math.PI / 2); ros.translate(fx + 0.35, 6.6, z); b.add(winOn, ros);
  }
  // the pinnacles: four on the risalit's corners, two at each end
  const pin = (x, z) => {
    b.cyl(pierM, 0.8, 0.8, EAVE + 1.6, x, 0, z, 8);
    b.cyl(whiteS, 0.85, 1.25, 0.9, x, EAVE + 1.6, z, 8); b.cyl(whiteS, 1.25, 1.25, 0.5, x, EAVE + 2.5, z, 8);
    b.cyl(whiteS, 0.62, 0.62, 2.6, x, EAVE + 3.0, z, 8);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; b.box(M.dark, 0.3, 1.5, 0.05, x + Math.cos(a) * 0.63, EAVE + 3.5, z + Math.sin(a) * 0.63, -a + Math.PI / 2); }
    b.cyl(whiteS, 0.8, 0.8, 0.35, x, EAVE + 5.6, z, 8);
    b.add(verd, new THREE.ConeGeometry(0.7, 5.2, 8).translate(0, 2.6, 0), x, EAVE + 5.95, z);
    b.add(M.gold, new THREE.SphereGeometry(0.2, 8, 6), x, EAVE + 11.2, z);
  };
  for (const [x, z] of [[RIS[0], -13.1], [RIS[1], -13.1], [RIS[0], 8.1], [RIS[1], 8.1], [32.5, -12.4], [32.5, 7.4], [-42.9, 14.8], [-18, 14.8]]) pin(x, z);
  // the little onion on its turret at the SSW end's west corner
  b.cyl(whiteS, 2.4, 2.4, EAVE + 3.2, -38.6, 0, -10.3, 16);
  b.cyl(whiteS, 2.7, 2.7, 0.5, -38.6, EAVE + 3.2, -10.3, 16);
  b.lathe(new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s1, 0.5), roughness: 0.5, metalness: 0.4 }), [[2.3, 0], [2.7, 0.9], [2.4, 2.0], [1.4, 3.1], [0.4, 3.9], [0.05, 4.3]], -38.6, EAVE + 3.7, -10.3, 16);
  b.add(M.gold, new THREE.SphereGeometry(0.2, 8, 6), -38.6, EAVE + 8.2, -10.3);

  // ---- the dome assembly
  const [cx, cz] = DC, B0 = EAVE + 0.3, B1 = 39.3;
  {
    const R8 = 9.5 / Math.cos(Math.PI / 8);
    const base = new THREE.CylinderGeometry(R8, R8, B1 - B0, 8); base.rotateY(Math.PI / 8); base.translate(cx, (B0 + B1) / 2, cz); b.add(cream, base);
    const cap = new THREE.CylinderGeometry(R8 + 0.4, R8 + 0.4, 0.5, 8); cap.rotateY(Math.PI / 8); cap.translate(cx, B1 - 0.25, cz); b.add(whiteS, cap);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, nx = Math.cos(a), nz = Math.sin(a), fy = Math.atan2(nx, nz), px = cx + nx * 9.52, pz = cz + nz * 9.52;
      const gab = new THREE.Shape([new THREE.Vector2(-3.4, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(0, 2.0)]);
      const gg = new THREE.ExtrudeGeometry(gab, { depth: 1.2, bevelEnabled: false }); gg.translate(0, 0, -1.2); gg.rotateY(fy); gg.translate(px, B1 - 0.2, pz); b.add(cream, gg);
      if (k % 2 === 0) for (const o of [-1.3, 0, 1.3]) { const w = new THREE.ShapeGeometry(ogee(0.95, 2.7), 6); w.rotateY(fy); w.translate(px - nz * o, B0 + 3.6, pz + nx * o); b.add(winOn, w); }
      else for (const o of [-1.6, 1.6]) { const oc = new THREE.CircleGeometry(0.45, 12); oc.rotateY(fy); oc.translate(px - nz * o, B1 - 3.0, pz + nx * o); b.add(M.dark, oc); }
      for (let s = -3.6; s <= 3.6; s += 1.2) { const x = px - nz * s, z = pz + nx * s; b.box(whiteS, 0.7, 0.4, 0.3, x, B0, z, -fy + Math.PI / 2); b.box(whiteS, 0.4, 0.3, 0.3, x, B0 + 0.4, z, -fy + Math.PI / 2); }
    }
  }
  const D0 = B1, R = 8.8;
  // the drum and its arched windows
  b.cyl(whiteS, R, R, 2.5, cx, D0, cz, 48);
  const rarch = () => { const s = new THREE.Shape(); s.moveTo(-0.4, 0); s.lineTo(0.4, 0); s.lineTo(0.4, 1.4); s.absarc(0, 1.4, 0.4, 0, Math.PI, false); s.lineTo(-0.4, 0); return s; };
  for (let k = 0; k < 26; k++) { const a = k * Math.PI * 2 / 26, w = new THREE.ShapeGeometry(rarch(), 6); w.rotateY(Math.atan2(Math.cos(a), Math.sin(a))); w.translate(cx + Math.cos(a) * (R + 0.03), D0 + 0.3, cz + Math.sin(a) * (R + 0.03)); b.add(winOn, w); }
  // a band drawn on a canvas, wrapped round the dome, lit from inside at night (k)
  const band = (w, h, draw, k) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: t, emissive: new THREE.Color(1, 1, 1), emissiveMap: t, emissiveIntensity: 0, roughness: 0.3, metalness: 0.1 }); m.userData.k = k; live.windowMats.push(m); return m;
  };
  const letters = band(2048, 128, (c, w, h) => {
    c.fillStyle = '#26232c'; c.fillRect(0, 0, w, h); c.fillStyle = '#efe8da'; c.font = '700 92px Georgia, serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
    for (let k = 0; k < 4; k++) { c.fillText('YENIDZE', (k + 0.42) * w / 4, h * 0.55); c.beginPath(); c.arc((k + 0.92) * w / 4, h * 0.52, 9, 0, 7); c.fill(); }
  }, 0.35);
  const jewels = band(2048, 192, (c, w, h) => {
    c.fillStyle = '#cfd86a'; c.fillRect(0, 0, w, h); c.fillStyle = '#3d8a4a'; for (const y of [8, 70, 122, 178]) c.fillRect(0, y, w, 6);
    for (let k = 0; k < 64; k++) for (const [y, o] of [[40, 0], [150, 0.5]]) { const x = (k + o) * w / 64; c.fillStyle = '#b8243a'; c.beginPath(); c.arc(x, y, 12, 0, 7); c.fill(); c.fillStyle = '#e8b04a'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }
    for (let k = 0; k < 64; k++) { c.fillStyle = '#2f7a40'; c.fillRect(k * w / 64 + 12, 92, 8, 8); }
  }, 0.55);
  const cylBand = (mat, y0, h, r) => { const c = new THREE.CylinderGeometry(r, r, h, 64, 1, true); c.translate(cx, y0 + h / 2, cz); b.add(mat, c); };
  cylBand(letters, D0 + 2.5, 2.2, R + 0.05);
  cylBand(jewels, D0 + 4.7, 3.5, R + 0.1);
  // the onion: dark bronze glass with gilt strapwork by day; yellow with a sky-blue lattice when lit
  const onionTex = (field, line, w2) => {
    const cv = document.createElement('canvas'); cv.width = 1536; cv.height = 768; const c = cv.getContext('2d');
    c.fillStyle = field; c.fillRect(0, 0, 1536, 768); c.strokeStyle = line; c.lineWidth = w2;
    const n = 48, cw = 1536 / n;
    c.beginPath(); for (let k = 0; k <= n; k++) { c.moveTo(k * cw, 0); c.lineTo(k * cw, 768); } c.stroke();
    c.lineWidth = w2 * 0.8; c.beginPath();
    for (let row = 0; row < 12; row++) { const y0 = row * 64; for (let k = 0; k < n; k += 2) { const x = k * cw; c.moveTo(x, y0); c.lineTo(x + cw, y0 + 32); c.lineTo(x + 2 * cw, y0); c.moveTo(x, y0 + 64); c.lineTo(x + cw, y0 + 32); c.lineTo(x + 2 * cw, y0 + 64); } }
    c.stroke();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  };
  const glassM = new THREE.MeshStandardMaterial({ map: onionTex('#2c241f', '#a8874a', 3), emissive: new THREE.Color(1, 1, 1), emissiveMap: onionTex('#f3c64a', '#7fc3e6', 7), emissiveIntensity: 0, roughness: 0.25, metalness: 0.45 });
  glassM.userData.k = 0.6; live.windowMats.push(glassM);
  const O0 = D0 + 8.2;
  b.add(glassM, new THREE.LatheGeometry([[R + 0.1, 0], [R + 0.55, 1.2], [R + 0.45, 3.0], [R - 0.5, 5.0], [R - 2.2, 7.0], [R - 4.4, 8.8], [R - 6.6, 10.2], [R - 8.2, 10.9], [0.05, 11.05]].map(([r, y]) => new THREE.Vector2(r, y)), 64).translate(cx, O0, cz));
  // the gilt crown on the tip, with its green spike
  const F0 = O0 + 10.8;
  b.cyl(M.gold, 0.55, 0.85, 0.7, cx, F0, cz, 12); b.cyl(M.gold, 0.6, 0.6, 1.3, cx, F0 + 0.7, cz, 8);
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; b.box(M.gold, 0.22, 0.35, 0.22, cx + Math.cos(a) * 0.62, F0 + 2.0, cz + Math.sin(a) * 0.62); }
  b.add(verd, new THREE.ConeGeometry(0.22, 1.2, 8).translate(0, 0.6, 0), cx, F0 + 2.0, cz);
  b.add(M.gold, new THREE.SphereGeometry(0.12, 6, 4), cx, F0 + 3.25, cz);

  // ---- the minaret: the factory's chimney
  {
    const mx = 2.2, mz = 10.1;
    const seg = (r0, r1, y0, y1) => { const m = stripes((y1 - y0) / 1.25); b.cyl(m, r0, r1, y1 - y0, mx, y0, mz, 20); };
    b.cyl(redM, 2.3, 2.3, 1.2, mx, 0, mz, 8, Math.PI / 8);
    seg(1.8, 1.75, 1.2, 28.0);
    const parM = new THREE.MeshStandardMaterial({ color: whiteS.color, side: THREE.DoubleSide, roughness: 0.8, emissive: whiteS.color.clone().multiply(new THREE.Color(1, 0.9, 0.78)) });
    parM.userData.k = 0.4; live.windowMats.push(parM);
    const balcony = (y, r) => {   // a stalactite corbel of grey stone carrying a panelled parapet
      b.lathe(whiteS, [[r - 0.9, 0], [r - 0.75, 0.5], [r - 0.45, 0.9], [r - 0.2, 1.4], [r, 1.8]], mx, y, mz, 16);
      for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; b.box(whiteS, 0.4, 0.7, 0.3, mx + Math.cos(a) * (r - 0.45), y + 0.6, mz + Math.sin(a) * (r - 0.45), -a + Math.PI / 2); }
      const par = new THREE.CylinderGeometry(r, r, 1.15, 8, 1, true); par.rotateY(Math.PI / 8); par.translate(mx, y + 2.35, mz); b.add(parM, par);
      b.cyl(whiteS, r, r, 0.12, mx, y + 1.8, mz, 8, Math.PI / 8);
    };
    balcony(28.0, 2.7); seg(1.6, 1.55, 29.8, 40.6);
    balcony(40.6, 2.45); seg(1.5, 1.45, 42.4, 50.5);
    b.cyl(whiteS, 1.75, 1.75, 0.4, mx, 50.5, mz, 20);
    b.cyl(whiteS, 1.85, 1.85, 0.12, mx, 50.9, mz, 20);
    for (let k = 0; k < 20; k++) { const a = k * Math.PI / 10; b.cyl(M.iron, 0.03, 0.03, 1.0, mx + Math.cos(a) * 1.8, 51.0, mz + Math.sin(a) * 1.8, 4); }
    const rail = new THREE.TorusGeometry(1.8, 0.04, 3, 24); rail.rotateX(Math.PI / 2); rail.translate(mx, 52.0, mz); b.add(M.iron, rail);
    b.cyl(whiteS, 1.35, 1.35, 5.6, mx, 51.0, mz, 20);
    b.cyl(whiteS, 1.6, 1.6, 0.5, mx, 56.6, mz, 20);
    // the openwork lattice cage, blue-grey, and the gilt ring on its rod
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); c.strokeStyle = '#fff'; c.lineWidth = 5;
    c.beginPath(); for (let k = -64; k < 128; k += 32) { c.moveTo(k, 0); c.lineTo(k + 64, 64); c.moveTo(k + 64, 0); c.lineTo(k, 64); } c.moveTo(0, 2); c.lineTo(64, 2); c.stroke();
    const lt = new THREE.CanvasTexture(cv); lt.wrapS = lt.wrapT = THREE.RepeatWrapping; lt.repeat.set(8, 2);
    const cage = new THREE.MeshStandardMaterial({ color: mix(P.blue, P.s1, 0.55), alphaMap: lt, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.45, metalness: 0.6, emissive: mix(P.sky, P.text, 0.5) });
    cage.userData.k = 0.25; live.windowMats.push(cage);
    b.add(cage, new THREE.LatheGeometry([[1.3, 0], [1.75, 1.0], [1.65, 2.2], [1.0, 3.3], [0.35, 3.9], [0.05, 4.1]].map(([r, y]) => new THREE.Vector2(r, y)), 20).translate(mx, 57.1, mz));
    b.cyl(M.gold, 0.05, 0.05, 2.4, mx, 61.0, mz, 6);
    const cres = new THREE.TorusGeometry(0.42, 0.07, 6, 18); cres.translate(mx, 63.6, mz); b.add(M.gold, cres);
  }
  b.done(g);
  const at = [ox + Math.sin(bear) * cx + Math.cos(bear) * cz, oz - Math.cos(bear) * cx + Math.sin(bear) * cz];   // the dome's centre in the city
  SIGHTS.yenidze = { at, h: 62, ay: 50, pts: LM['Yenidze'] ? LM['Yenidze'].pts : null };
}

// ---------------------------------------------------------------------------------------------- figures on the map's buildings
// The Rathausmann (Richard Guhr, 1910): a gilded Hercules of 4.9 m on the Rathaus tower, his hand stretched over the city.
// The Kronentor's crown (the Polish crown on four eagles) over its copper onion. The panther quadriga with Dionysus and
// Ariadne over the Semperoper's portal.
// The Goldener Reiter on the Neustädter Markt: August the Strong, gilded, riding towards Prague.
function figure(b, mat, x, y, z, h, arm = 0) {   // a standing figure, h tall, one arm raised by arm (radians)
  b.cyl(mat, h * 0.09, h * 0.12, h * 0.45, x, y, z, 8);                       // legs and robe
  b.cyl(mat, h * 0.11, h * 0.09, h * 0.3, x, y + h * 0.45, z, 8);             // body
  const hd = new THREE.SphereGeometry(h * 0.07, 8, 6); hd.translate(x, y + h * 0.82, z); b.add(mat, hd);
  const a = new THREE.CylinderGeometry(h * 0.025, h * 0.03, h * 0.38, 6); a.translate(0, h * 0.19, 0); a.rotateZ(-arm); a.translate(x + h * 0.1, y + h * 0.7, z); b.add(mat, a);
}
{
  const b = new Build();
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
// the Neues Rathaus (Karl Roth and Edmund Bräter, 1905–1910): four sandstone wings round six courtyards, 130 m along
// the Ring, the main front with the Goldene Pforte on Rathausplatz; high red tile roofs with dormers over a cornice at
// 22 m. The tower (94.2 m, 100.3 with the figure) rises between the courtyards: the dark octagonal shaft with copper-capped
// turrets, a giant order of paired columns, the cornice and the visitors' walk at 68 m with sixteen Virtues, the clock
// stage with four dials of 4 m (Dresden's second-largest clock, its hands keeping the time), two tiers of dark copper
// roof with oculi, the green bell helm, and Richard Guhr's gilded Hercules facing Rathausplatz, his right hand over
// the city. Sources: city of Dresden leaflets (2008, 2010), Wikipedia, OSM rel 5789 and the tower's parts, photos.
{
  const hex = (c) => '#' + c.getHexString();
  const b = new Build(), wall = sandMat(0.4), trim = sandMat(0.28, [2.2, 2.2]), towerS = sandMat(0.85), win = lit(mix(P.yellow, P.peach, 0.35), 0.5), hole = M.dark;
  const tile = boxMat({ map: tex('roof'), tile: [2.6, 2.6], color: mix(P.maroon, P.peach, 0.55).lerp(P.o1, 0.1) });
  STONES.push(wall, trim, towerS);
  const OUT = [[-152.1, 465.0], [-142.9, 403.6], [-131.4, 405.4], [-127.9, 402.9], [-109.7, 353.0], [-77.3, 366.3], [-76.9, 365.3], [-36.3, 384.4], [-36.7, 385.5], [-11.4, 396.7], [8.6, 408.8], [3.5, 418.0], [7.1, 420.1], [-20.4, 469.0], [-24.0, 467.1], [-30.2, 473.3], [-54.1, 470.5], [-55.0, 474.7], [-130.0, 470.1], [-130.6, 466.3]];
  const CTS = [
    [[-137.3, 452.6], [-118.8, 453.6], [-118.6, 450.7], [-114.7, 450.8], [-114.8, 453.8], [-113.4, 453.9], [-111.8, 418.9], [-132.5, 417.8], [-134.1, 427.8], [-128.9, 428.6], [-130.6, 439.9], [-135.3, 439.2]],
    [[-101.3, 450.4], [-80.2, 451.7], [-78.3, 421.0], [-99.4, 419.7]],
    [[-68.2, 457.1], [-44.9, 458.4], [-34.5, 439.6], [-37.7, 437.8], [-41.1, 437.9], [-45.7, 435.3], [-50.1, 432.5], [-52.8, 430.6], [-53.2, 425.0], [-53.4, 422.5], [-57.6, 420.6], [-58.4, 422.3], [-66.3, 422.2]],
    [[-25.5, 423.5], [-16.8, 407.8], [-45.2, 394.2], [-54.6, 414.5], [-50.3, 416.5], [-43.1, 413.7], [-41.4, 412.3], [-39.9, 413.8], [-36.4, 416.4], [-34.3, 417.9], [-31.6, 418.1], [-29.9, 419.7], [-29.4, 421.3]],
    [[-55.7, 389.1], [-73.7, 380.7], [-79.8, 393.8], [-75.4, 395.8], [-76.9, 399.0], [-81.4, 396.9], [-86.9, 409.0], [-65.9, 410.3]],
    [[-84.4, 375.5], [-102.2, 368.3], [-106.5, 378.9], [-101.4, 380.9], [-106.0, 391.8], [-110.3, 390.1], [-117.0, 406.9], [-99.9, 408.3]]];
  const EAVE = 22, LICHT = 1;   // the Lichthof (court 2) has a glass roof
  const shp = (R) => { const s = new THREE.Shape(); R.forEach(([x, z], i) => i ? s.lineTo(x, -z) : s.moveTo(x, -z)); return s; };
  const edges = (R) => { let A = 0; R.forEach(([x, z], i) => { const [x2, z2] = R[(i + 1) % R.length]; A += x * z2 - x2 * z; });
    return R.map(([ax, az], i) => { const [bx, bz] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, bz - az) || 1e-6; return { ax, az, bx, bz, L, nx: Math.sign(A) * (bz - az) / L, nz: -Math.sign(A) * (bx - ax) / L }; }); };
  const arch = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return new THREE.ShapeGeometry(s, 8); };
  const put = (g, x, y, z, nx, nz, off = 0.06) => { g.rotateY(Math.atan2(nx, nz)); g.translate(x + nx * off, y, z + nz * off); return g; };
  { const sh = shp(OUT); for (const c of CTS) sh.holes.push(new THREE.Path(c.map(([x, z]) => new THREE.Vector2(x, -z))));
    const e = new THREE.ExtrudeGeometry(sh, { depth: EAVE, bevelEnabled: false }); e.rotateX(-Math.PI / 2); b.add(wall, e);
    for (const [y0, h, k] of [[0, 4.6, 1.004], [EAVE - 0.9, 0.9, 1.008], [9.4, 0.35, 1.003]]) { const s2 = shp(OUT.map(([x, z]) => [-62 + (x + 62) * k, 420 + (z - 420) * k])); for (const c of CTS) s2.holes.push(new THREE.Path(c.map(([x, z]) => new THREE.Vector2(x, -z))));
      const g = new THREE.ExtrudeGeometry(s2, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); b.add(trim, g); } }
  // the outer fronts: arched ground floor, plain first floor, the piano nobile with segmental pediments, the third floor
  let k = 0;
  for (const e of edges(OUT)) { if (e.L < 3) continue; const n = Math.max(1, Math.round(e.L / 3.8)), d = e.L / n;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) * d / e.L, x = e.ax + (e.bx - e.ax) * t, z = e.az + (e.bz - e.az) * t, w = Math.min(2.0, d - 1.4), m = () => ((k++ * 7) % 5 < 2 ? win : hole);
      b.add(m(), put(arch(w + 0.3, 3.4), x, 0.9, z, e.nx, e.nz));
      b.add(m(), put(new THREE.PlaneGeometry(w, 2.4).translate(0, 1.2, 0), x, 5.8, z, e.nx, e.nz));
      b.add(m(), put(new THREE.PlaneGeometry(w, 3.6).translate(0, 1.8, 0), x, 10.4, z, e.nx, e.nz));
      b.add(trim, put(new THREE.CylinderGeometry(w * 0.75, w * 0.75, 0.4, 12, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.35, 1), x, 14.4, z, e.nx, e.nz, 0.15));
      b.add(m(), put(new THREE.PlaneGeometry(w, 2.6).translate(0, 1.3, 0), x, 16.0, z, e.nx, e.nz)); } }
  // the courtyard fronts: plainer windows in four rows
  for (const c of CTS) for (const e of edges(c)) { if (e.L < 3) continue; const n = Math.max(1, Math.round(e.L / 3.6)), d = e.L / n;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) * d / e.L, x = e.ax + (e.bx - e.ax) * t, z = e.az + (e.bz - e.az) * t;
      for (const y of [1.5, 6.2, 10.9, 15.6]) b.add((k++ * 5) % 7 < 2 ? win : hole, put(new THREE.PlaneGeometry(Math.min(1.8, d - 1.2), 2.8).translate(0, 1.4, 0), x, y, z, -e.nx, -e.nz)); } }
  // ---- the roofs: hipped over every wing, from the eaves to the ridges, as a height field over the plan
  {
    // an exact hipped roof: one plane per wall rising at the same pitch from the eaves (the straight-skeleton roof), cut off
    // at the ridge height; every grid cell is split exactly along the hips, valleys and ridges by clipping the planes
    const S = 1.25, CAP = 8;
    const E2 = [];
    for (const [ri, R] of [OUT, ...CTS].entries()) { let A = 0; R.forEach(([x, z], i) => { const [x2, z2] = R[(i + 1) % R.length]; A += x * z2 - x2 * z; });
      const sg = (A > 0 ? 1 : -1) * (ri ? -1 : 1), es = R.map(([ax, az], i) => { const [bx, bz] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
        return { ax, az, L, ux, uz, nx: -sg * uz, nz: sg * ux }; });   // n points into the building
      const base = E2.length; es.forEach((e, i) => { const nx = es[(i + 1) % es.length], pv = es[(i + es.length - 1) % es.length];
        e.rEnd = nx.ux * e.nx + nx.uz * e.nz < -1e-3; e.rStart = e.ux * pv.nx + e.uz * pv.nz < -1e-3; e.next = base + (i + 1) % es.length; e.prev = base + (i + es.length - 1) % es.length; E2.push(e); }); }
    const dl = (e, x, z) => (x - e.ax) * e.nx + (z - e.az) * e.nz;
    const inPoly = (x, z, R) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const [xi, zi] = R[i], [xj, zj] = R[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const inside = (x, z) => inPoly(x, z, OUT) && !CTS.some((c) => inPoly(x, z, c));
    // beyond a reflex corner a wall's plane runs on only up to the valley, i.e. where it lies above its neighbour's
    const cand = (x, z, out) => { for (let k = 0; k < E2.length; k++) { const e = E2[k], dx = x - e.ax, dz = z - e.az, d = dx * e.nx + dz * e.nz; if (d < -0.01 || d > CAP + 1) continue;
      const t = dx * e.ux + dz * e.uz;
      if (t < -0.3 && !(e.rStart && t > -CAP - 1 && d >= dl(E2[e.prev], x, z))) continue;
      if (t > e.L + 0.3 && !(e.rEnd && t < e.L + CAP + 1 && d >= dl(E2[e.next], x, z))) continue; out.add(k); } };
    const valley = (a, c) => (E2[a].next === c && E2[a].rEnd) || (E2[a].prev === c && E2[a].rStart);
    const plane = (k) => { const e = E2[k]; return [S * e.nx, S * e.nz, EAVE - S * (e.ax * e.nx + e.az * e.nz)]; };   // h = A x + B z + C
    const capP = [0, 0, EAVE + S * CAP];
    const clip = (poly, a, b2, c) => { const o = []; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], fp = a * p[0] + b2 * p[1] + c, fq = a * q[0] + b2 * q[1] + c;
      if (fp >= 0) o.push(p); if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } } return o; };
    const G = 0.5, X0 = -156, Z0 = 350, NX = Math.ceil(168 / G), NZ = Math.ceil(128 / G), pos = [];
    const CC = [], INS = [];
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { const x = X0 + i * G, z = Z0 + j * G, st = new Set(); cand(x, z, st); CC.push(st); INS.push(inside(x, z)); }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const q = [j * (NX + 1) + i, j * (NX + 1) + i + 1, (j + 1) * (NX + 1) + i + 1, (j + 1) * (NX + 1) + i];
      if (!q.some((n) => INS[n])) continue; const ks = new Set(); for (const n of q) for (const k of CC[n]) ks.add(k);
      const K = [...ks], P = K.map(plane); P.push(capP); const x0 = X0 + i * G, z0 = Z0 + j * G;
      const mark = pos.length; let area = 0;
      for (let w = 0; w < P.length; w++) { const [A, B, C] = P[w]; let poly = [[x0, z0], [x0 + G, z0], [x0 + G, z0 + G], [x0, z0 + G]];
        if (w < P.length - 1) poly = clip(poly, A, B, C - EAVE);
        for (let v = 0; v < P.length && poly.length > 2; v++) if (v !== w) { if (w < K.length && v < K.length && valley(K[w], K[v])) poly = clip(poly, A - P[v][0], B - P[v][1], C - P[v][2]); else poly = clip(poly, P[v][0] - A, P[v][1] - B, P[v][2] - C); }
        if (poly.length < 3) continue; const y = (p) => A * p[0] + B * p[1] + C;
        for (let t = 1; t < poly.length - 1; t++) { const a = poly[0], b2 = poly[t], c = poly[t + 1]; if (Math.abs((b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0])) < 1e-6) continue;
          const up = (b2[1] - a[1]) * (c[0] - a[0]) - (b2[0] - a[0]) * (c[1] - a[1]) > 0, [m, n] = up ? [b2, c] : [c, b2];
          pos.push(a[0], y(a), a[1], m[0], y(m), m[1], n[0], y(n), n[1]); area += Math.abs((b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0])) / 2; } }
      // where the planes valid at the four corners disagree inside the cell (rare, at valleys), fall back to the corners' own heights
      if (q.every((n) => INS[n]) && area < G * G * 0.995) { pos.length = mark; const hc = q.map((n, c) => { const x = x0 + (c === 1 || c === 2 ? G : 0), z = z0 + (c >= 2 ? G : 0); let h = EAVE + S * CAP; for (const k of CC[n]) { const [A, B, C] = plane(k); h = Math.min(h, A * x + B * z + C); } return [x, h, z]; });
        pos.push(...hc[0], ...hc[2], ...hc[1], ...hc[0], ...hc[3], ...hc[2]); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); b.add(tile, g);
    // the dormers: a row along every outer front, a little way up the roof
    for (const e of edges(OUT)) { if (e.L < 5) continue; const n = Math.floor(e.L / 3.6);
      for (let i = 1; i < n; i++) { const t = i / n, x = e.ax + (e.bx - e.ax) * t - e.nx * 2.6, z = e.az + (e.bz - e.az) * t - e.nz * 2.6, ry = Math.atan2(e.nx, e.nz);
        b.box(tile, 1.6, 2.0, 1.8, x, EAVE + 2.4, z, ry); b.add((i * 3) % 5 < 2 ? win : hole, put(new THREE.PlaneGeometry(1.0, 1.3).translate(0, 0.65, 0), x + e.nx * 0.9, EAVE + 2.6, z + e.nz * 0.9, e.nx, e.nz, 0.02));
        const cap = new THREE.ConeGeometry(1.25, 0.9, 4); cap.rotateY(Math.PI / 4 + ry); cap.scale(1, 1, 1); cap.translate(x, EAVE + 4.85, z); b.add(tile, cap); } }
    // the Lichthof's glass roof
    { const c = CTS[LICHT], cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
      g.fillStyle = hex(mix(P.sky, P.text, 0.35)); g.fillRect(0, 0, 128, 128); g.strokeStyle = hex(mix(P.s1, P.crust, 0.5)); g.lineWidth = 4;
      for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); } g.lineWidth = 2; for (let i = 0; i <= 128; i += 16) { g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      const glass = new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: 0.8, roughness: 0.25, metalness: 0.3, side: THREE.DoubleSide, emissive: new THREE.Color(1, 0.92, 0.8), emissiveMap: t, emissiveIntensity: 0 }); glass.userData.k = 0.25; live.windowMats.push(glass);
      // a shallow saddle of glass along the court's long axis (its four corners from the mapped court)
      const [p0, p1, p2, p3] = c, Y = EAVE - 0.6, R = 2.2, m01 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], m23 = [(p2[0] + p3[0]) / 2, (p2[1] + p3[1]) / 2];
      const pos = [], uv = [], tri = (a, b, d) => { for (const v of [a, b, d]) { pos.push(...v); uv.push(v[0] / 5 + v[2] / 9, v[1] / 3 + v[2] / 5); } };
      const A = [p0[0], Y, p0[1]], B = [p1[0], Y, p1[1]], C = [p2[0], Y, p2[1]], D = [p3[0], Y, p3[1]], M1 = [m01[0], Y + R, m01[1]], M2 = [m23[0], Y + R, m23[1]];
      tri(A, M1, M2); tri(A, M2, D); tri(M1, B, C); tri(M1, C, M2);
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gg.computeVertexNormals(); CITY.add(new THREE.Mesh(gg, glass)); }
  }
  // ---- the Goldene Pforte on Rathausplatz: four arches closed by gilt grilles, the bronze lions, the arcade on the east front
  { const e = edges(OUT).find((q) => Math.abs(q.ax - 7.1) < 0.2), ry = Math.atan2(e.nx, e.nz);
    for (let i = 0; i < 13; i++) { const t = (i + 0.5) / 13, x = e.ax + (e.bx - e.ax) * t, z = e.az + (e.bz - e.az) * t;
      b.add(hole, put(arch(2.8, 4.6), x, 0.1, z, e.nx, e.nz, 0.1)); b.add(trim, put(new THREE.BoxGeometry(0.8, 17.5, 0.5), x + (e.bx - e.ax) / 26, 4.6, z + (e.bz - e.az) / 26, e.nx, e.nz, 0.25)); }
    const gx = -2, gz = 446;
    for (let i = -1.5; i <= 1.5; i++) { const x = gx + (e.bx - e.ax) / e.L * i * 3.3, z = gz + (e.bz - e.az) / e.L * i * 3.3;
      b.add(gold, put(arch(2.7, 4.8), x, 0.05, z, e.nx, e.nz, 0.35)); }
    for (const [lx, lz] of [[0, 441], [-5, 452]]) { b.box(trim, 1.4, 1.6, 2.6, lx + e.nx * 2.5, 0, lz + e.nz * 2.5, ry);
      const L = new THREE.Group(); L.position.set(lx + e.nx * 2.5, 1.6, lz + e.nz * 2.5); L.rotation.y = ry; CITY.add(L); const lb = new Build();
      const sp = (sx, sy, sz, x, y, z) => { const g = new THREE.SphereGeometry(1, 12, 8); g.scale(sx, sy, sz); g.translate(x, y, z); lb.add(bronze, g); };
      sp(0.45, 0.5, 0.9, 0, 0.55, -0.2); sp(0.55, 0.6, 0.5, 0, 1.15, 0.45); sp(0.3, 0.32, 0.36, 0, 1.6, 0.75); lb.box(bronze, 0.7, 0.9, 0.12, 0, 0.3, 1.0);   // seated, the shield before it
      lb.done(L); } }
  // ---- the tower
  {
    const TX = -43, TZ = 424, ROT = 0.689;
    const oct = (mat, r0, r1, y0, h) => { const c = new THREE.CylinderGeometry(r1, r0, h, 8); c.rotateY(ROT); c.translate(TX, y0 + h / 2, TZ); b.add(mat, c); };
    const face = (k) => { const th = ROT + Math.PI / 8 + k * Math.PI / 4; return [Math.sin(th), Math.cos(th)]; };   // the k-th face's normal
    const corner = (k, r) => { const th = ROT + k * Math.PI / 4; return [TX + Math.sin(th) * r, TZ + Math.cos(th) * r]; };
    const R = (flat) => flat / 2 / Math.cos(Math.PI / 8);
    oct(towerS, R(21), R(21), 0, 51); oct(trim, R(21.6), R(21.6), 50.4, 0.9);
    for (let k = 0; k < 8; k++) { const [nx, nz] = face(k), a = R(21) * Math.cos(Math.PI / 8);
      for (const y of [33, 40, 46]) b.add(hole, put(new THREE.PlaneGeometry(1.2, 2.4).translate(0, 1.2, 0), TX + nx * a, y, TZ + nz * a, nx, nz));
      if (k % 2 === 0) { const [cx, cz] = corner(k, R(21) - 0.6); b.cyl(towerS, 1.4, 1.4, 6, cx, 33, cz, 10); b.lathe(copper, [[1.6, 0], [1.4, 1.0], [0.7, 2.2], [0.15, 3.2]], cx, 39, cz, 10); } }
    // the giant order: an octagon of 17 m with tall windows, paired columns at the corners
    oct(towerS, R(17), R(17), 51.3, 12.7);
    for (let k = 0; k < 8; k++) { const [nx, nz] = face(k), a = R(17) * Math.cos(Math.PI / 8);
      b.add(hole, put(arch(2.4, 8.5), TX + nx * a, 53.0, TZ + nz * a, nx, nz));
      const th = ROT + k * Math.PI / 4; for (const d of [-0.11, 0.11]) { const x = TX + Math.sin(th + d) * (R(17) + 0.7), z = TZ + Math.cos(th + d) * (R(17) + 0.7); b.cyl(towerS, 0.45, 0.4, 11.4, x, 51.6, z, 10); b.box(towerS, 1.0, 0.6, 1.0, x, 63.0, z); } }
    oct(trim, R(20), R(20.4), 63.6, 1.4); oct(towerS, R(19.6), R(19.6), 65.0, 2.2); oct(trim, R(20.4), R(20.6), 67.2, 0.8);
    // the visitors' walk at 68 m: its balustrade and the sixteen Virtues (2.6 m), two at each corner
    for (let k = 0; k < 8; k++) { const [ax, az] = corner(k, R(20) - 0.4), [bx, bz] = corner(k + 1, R(20) - 0.4), L = Math.hypot(bx - ax, bz - az);
      b.box(trim, L, 0.2, 0.4, (ax + bx) / 2, 69.0, (az + bz) / 2, -Math.atan2(bz - az, bx - ax)); for (let t = 0.3; t < L; t += 0.45) b.cyl(trim, 0.07, 0.1, 0.95, ax + (bx - ax) * t / L, 68.0, az + (bz - az) * t / L, 6);
      for (const d of [-0.12, 0.12]) { const th = ROT + k * Math.PI / 4 + d, x = TX + Math.sin(th) * (R(20) - 1.4), z = TZ + Math.cos(th) * (R(20) - 1.4); b.box(trim, 0.8, 0.8, 0.8, x, 68, z); figure(b, trim, x, 68.8, z, 2.6, 0.3); } }
    // the clock stage: 13 m across with columns at its corners, four dials of 4 m on the faces to the Ring, the square, Kreuzstraße and Schulgasse
    oct(towerS, R(13), R(13), 68, 8.5); oct(trim, R(14.2), R(14.6), 76.2, 0.7);
    for (let k = 0; k < 8; k++) { const [cx, cz] = corner(k, R(13) + 0.3); b.cyl(towerS, 0.42, 0.38, 7.6, cx, 68.4, cz, 10); }
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g2 = cv.getContext('2d');
    g2.fillStyle = hex(mix(P.crust, P.blue, 0.18)); g2.beginPath(); g2.arc(128, 128, 126, 0, 7); g2.fill();
    g2.strokeStyle = g2.fillStyle = hex(P.yellow); g2.lineWidth = 7; g2.beginPath(); g2.arc(128, 128, 121, 0, 7); g2.stroke(); g2.lineWidth = 2; g2.beginPath(); g2.arc(128, 128, 78, 0, 7); g2.stroke();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g2.beginPath(); g2.moveTo(128 + Math.sin(a) * 30, 128 - Math.cos(a) * 30); g2.lineTo(128 + Math.sin(a) * 76, 128 - Math.cos(a) * 76); g2.stroke(); }
    g2.font = '600 26px Georgia, serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => { const a = i * Math.PI / 6; g2.save(); g2.translate(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100); g2.rotate(a); g2.fillText(t, 0, 0); g2.restore(); });
    const dt = new THREE.CanvasTexture(cv); dt.colorSpace = THREE.SRGBColorSpace; dt.anisotropy = 8;
    const dial = new THREE.MeshStandardMaterial({ map: dt, roughness: 0.5, emissive: new THREE.Color(1, 0.88, 0.7), emissiveMap: dt, emissiveIntensity: 0 }); dial.userData.k = 0.55; live.windowMats.push(dial);
    const hands = [], DG = new THREE.Group(); CITY.add(DG);
    for (const k of [1, 3, 5, 7]) { const [nx, nz] = face(k), a = R(13) * Math.cos(Math.PI / 8), x = TX + nx * a, z = TZ + nz * a, ry = Math.atan2(nx, nz), Y = 72.6;
      b.add(trim, put(new THREE.TorusGeometry(2.2, 0.25, 6, 32), x, Y, z, nx, nz, 0.1));
      const d = new THREE.CircleGeometry(2.0, 32); d.rotateY(ry); d.translate(x + nx * 0.12, Y, z + nz * 0.12); DG.add(new THREE.Mesh(d, dial));
      const hg = new THREE.Group(); hg.position.set(x + nx * 0.2, Y, z + nz * 0.2); hg.rotation.y = ry; DG.add(hg);
      const hand = (L, wd) => { const g = new THREE.BoxGeometry(wd, L, 0.05); g.translate(0, L / 2 - 0.25, 0); const m = new THREE.Mesh(g, gold); hg.add(m); return m; };
      hands.push({ h: hand(1.4, 0.2), m: hand(2.0, 0.13) }); }
    live.kkClock = (live.kkClock || []).concat(hands);
    // two tiers of dark copper roof with oculi, the green bell helm, the lantern neck and disc
    const darkCu = boxMat({ color: mix(P.s0, P.maroon, 0.25).lerp(P.crust, 0.3), rough: 0.5, metal: 0.4, bump: 0, tile: [1, 1], pat: 'copper', col2: mix(P.s1, P.teal, 0.3) });
    oct(darkCu, R(14.2), R(11.6), 76.9, 3.8); oct(trim, R(11.8), R(11.8), 80.7, 0.4); oct(darkCu, R(11.4), R(9.2), 81.1, 3.9);
    for (let k = 0; k < 8; k++) { const [nx, nz] = face(k), y = k % 2 ? 82.6 : 78.4, a = (k % 2 ? R(10.4) : R(13)) * Math.cos(Math.PI / 8) - 0.2;
      const ox = new THREE.CircleGeometry(0.55, 14); ox.scale(1, 0.8, 1); b.add(win, put(ox, TX + nx * a, y, TZ + nz * a, nx, nz, 0.3)); b.add(darkCu, put(new THREE.TorusGeometry(0.62, 0.12, 6, 16).scale(1, 0.8, 1), TX + nx * a, y, TZ + nz * a, nx, nz, 0.32)); }
    { const hl = new THREE.LatheGeometry([[6.4, 0], [5.6, 1.4], [5.0, 2.8], [3.6, 4.4], [2.7, 5.6], [2.6, 6.4], [1.8, 7.3]].map(([r, y]) => new THREE.Vector2(r, y)), 8); hl.rotateY(ROT + Math.PI / 8); hl.translate(TX, 85, TZ); b.add(copper, hl); }
    oct(copper, 1.6, 1.4, 92.3, 1.4); b.cyl(darkCu, 2.0, 2.0, 0.5, TX, 93.7, TZ, 16);
    // the Rathausmann: Hercules, 5 m of gilt copper, on a hemisphere heaped with fruit, facing Rathausplatz (ESE)
    const gilt = boxMat({ color: mix(P.yellow, P.peach, 0.35), metal: 1, rough: 0.32, bump: 0, pat: 'gilt', col2: mix(P.peach, P.s0, 0.55) }); STONES.push(gilt);   // lit at night
    { const H = new THREE.Group(); H.position.set(TX, 94.2, TZ); H.rotation.y = Math.atan2(Math.sin(118 * Math.PI / 180), Math.cos(118 * Math.PI / 180) * -1); CITY.add(H); const hb = new Build();
      const sp = (sx, sy, sz, x, y, z) => { const g = new THREE.SphereGeometry(1, 14, 10); g.scale(sx, sy, sz); g.translate(x, y, z); hb.add(gilt, g); };
      const he = new THREE.SphereGeometry(1.05, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2); hb.add(gilt, he);
      for (let i = 0; i < 9; i++) { const a = i * 0.7; sp(0.28, 0.24, 0.28, Math.cos(a) * 0.75, 0.55 + (i % 3) * 0.12, Math.sin(a) * 0.75); }   // the fruit
      for (const s of [-1, 1]) hb.add(gilt, new THREE.CylinderGeometry(0.16, 0.2, 2.0, 8).translate(s * 0.26, 2.0, s * 0.1));   // the legs
      hb.add(gilt, new THREE.CylinderGeometry(0.52, 0.36, 1.5, 12).translate(0, 3.6, 0)); sp(0.55, 0.32, 0.38, 0, 4.35, 0);    // body, shoulders
      hb.add(gilt, new THREE.CylinderGeometry(0.4, 0.75, 2.8, 12, 1, true, Math.PI * 0.7, Math.PI * 0.9).translate(0, 3.1, -0.05));   // the lion skin down his back
      sp(0.2, 0.25, 0.22, 0, 4.85, 0.02); hb.add(gilt, new THREE.CylinderGeometry(0.22, 0.2, 0.18, 10).translate(0, 5.08, 0));   // head and crown
      { const a = new THREE.CylinderGeometry(0.09, 0.12, 2.1, 8); a.translate(0, 1.05, 0); a.rotateX(1.2); a.rotateZ(-0.35); a.translate(-0.5, 4.3, 0.05); hb.add(gilt, a); }   // the right arm over the city
      { const a = new THREE.CylinderGeometry(0.09, 0.12, 1.3, 8); a.translate(0, -0.6, 0); a.rotateZ(0.5); a.translate(0.55, 4.3, 0); hb.add(gilt, a);
        const horn = new THREE.ConeGeometry(0.35, 1.5, 10); horn.rotateZ(-0.6); horn.translate(1.0, 3.3, 0.15); hb.add(gilt, horn); sp(0.25, 0.2, 0.25, 1.35, 3.85, 0.15); }   // the cornucopia
      hb.add(gilt, new THREE.CylinderGeometry(0.02, 0.03, 0.5, 4).translate(0, 5.4, 0));   // the lightning rod
      hb.done(H); }
  }
  b.done(CITY);
  SIGHTS.rathaus = { at: [-43, 424], h: 100.3, ay: 90, pts: OUT, name: 'Neues Rathaus' };
}

// the Katholische Hofkirche's body (Chiaveri, 1739–1755): the long nave with rounded ends rising free over the ring
// of the aisles and the processional walk, the four oval chapels on the diagonals, the stair blocks, the sacristy at
// the choir end. Built on the mapped outlines (OSM: the whole footprint, the nave wall with its pilaster rhythm, the
// copper roofs) and Wetzel's section of 1747: the aisles' cornice at 18 m under a balustrade, their copper lean-to up
// to the nave wall; the clerestory with round-arched windows and oculi, the nave's cornice at 35 m, its balustrade and
// a low copper roof to 39.5 m. The 78 saints by Lorenzo Mattielli stand where the list of them puts them: 40 on the
// outer balustrade (3.5 m), 18 on the inner (3 m), the evangelists and doctors in the ground-floor niches.
{
  const b = new Build(), wall = sandMat(0.55), trim = sandMat(0.4, [2.2, 2.2]), win = lit(mix(P.yellow, P.peach, 0.35), 0.6), hole = M.dark;
  STONES.push(wall, trim);
  const FOOT = [-259.7, -169.1, -269.7, -165.1, -271.8, -163.0, -276.1, -162.0, -278.2, -159.9, -279.5, -160.4, -282.9, -157.7, -285.8, -157.3, -288.7, -155.9, -289.2, -154.6, -292.2, -154.2, -295.1, -152.8, -295.5, -151.5, -298.7, -151.1, -308.0, -145.9, -309.6, -148.2, -311.0, -148.3, -315.4, -145.5, -325.1, -148.8, -325.4, -152.7, -326.7, -154.9, -329.3, -156.2, -332.1, -156.1, -336.7, -159.3, -338.6, -164.6, -335.9, -173.7, -337.0, -176.2, -339.7, -178.2, -336.5, -187.5, -330.1, -190.8, -331.1, -193.5, -321.2, -197.6, -319.0, -199.7, -314.8, -200.6, -312.7, -202.7, -308.4, -203.7, -306.5, -205.7, -305.1, -205.3, -302.1, -206.7, -301.7, -208.0, -298.7, -208.4, -295.3, -211.0, -292.4, -211.4, -282.9, -216.8, -281.4, -214.4, -279.7, -214.5, -274.5, -217.5, -264.3, -213.5, -264.3, -211.9, -265.8, -211.8, -264.0, -207.9, -259.3, -207.8, -259.2, -206.1, -256.7, -205.2, -255.6, -206.3, -252.8, -201.9, -252.2, -198.6, -250.6, -198.2, -250.9, -196.2, -252.4, -196.5, -253.6, -194.2, -252.3, -193.3, -255.2, -189.2, -253.6, -186.0, -252.2, -186.7, -250.7, -184.8, -252.4, -181.9, -254.0, -175.1, -260.8, -171.6];
  const NAVE = [-282.7, -198.6, -287.8, -196.5, -288.3, -197.6, -290.6, -196.5, -290.1, -195.5, -294.3, -193.4, -294.8, -194.5, -297.1, -193.4, -296.6, -192.4, -300.8, -190.4, -301.2, -191.3, -303.3, -190.3, -302.9, -189.4, -307.3, -187.2, -307.7, -188.1, -309.8, -187.1, -309.3, -186.1, -313.7, -184.0, -314.1, -184.8, -316.4, -183.7, -315.9, -182.8, -320.5, -180.2, -321.2, -180.9, -323.0, -178.9, -322.2, -178.3, -323.7, -175.7, -324.2, -172.1, -324.9, -172.0, -324.7, -169.6, -323.9, -169.6, -323.3, -167.3, -321.6, -164.9, -322.0, -164.5, -320.1, -162.7, -319.7, -163.2, -317.3, -161.8, -313.6, -161.0, -313.6, -160.4, -311.2, -160.5, -311.3, -161.2, -306.1, -163.0, -305.9, -162.5, -303.6, -163.6, -303.9, -164.2, -299.8, -166.2, -299.5, -165.5, -293.2, -169.2, -292.9, -168.6, -290.6, -169.7, -290.9, -170.4, -286.6, -172.5, -286.2, -171.8, -284.1, -172.8, -284.5, -173.5, -280.0, -175.7, -279.7, -175.0, -277.5, -176.1, -277.8, -176.7, -273.0, -179.3, -272.4, -178.9, -270.6, -180.8, -271.3, -181.3, -270.0, -183.5, -269.5, -187.0, -268.6, -187.0, -268.5, -189.5, -269.6, -189.5, -272.4, -194.9, -271.5, -195.7, -273.6, -197.7, -274.4, -196.8, -276.1, -197.8, -280.1, -198.7, -280.1, -200.0, -282.8, -199.9];
  const RING = [-306.5, -157.9, -311.6, -156.8, -316.8, -157.4, -321.6, -159.7, -325.3, -163.4, -327.6, -168.1, -328.2, -173.2, -327.1, -178.3, -324.1, -183.0, -320.3, -186.1, -285.1, -203.1, -280.2, -204.0, -275.2, -203.3, -270.7, -201.1, -267.2, -197.8, -264.8, -193.2, -263.9, -188.3, -264.7, -183.3, -267.0, -178.9, -270.6, -175.4];
  const O = [-296.5, -179.7], EU = [-0.874, 0.485], EV = [-0.485, -0.874];   // the axis toward the choir, across to the NW side
  const pairs = (A) => { const o = []; for (let i = 0; i < A.length; i += 2) o.push([A[i], A[i + 1]]); return o; };
  const shape = (R, k = 1) => { const s = new THREE.Shape(); R.forEach(([x, z], i) => { const X = O[0] + (x - O[0]) * k, Z = O[1] + (z - O[1]) * k; i ? s.lineTo(X, -Z) : s.moveTo(X, -Z); }); return s; };
  const extr = (mat, R, y0, y1, k = 1) => { const e = new THREE.ExtrudeGeometry(shape(R, k), { depth: y1 - y0, bevelEnabled: false }); e.rotateX(-Math.PI / 2); e.translate(0, y0, 0); b.add(mat, e); };
  const edges = (R) => { let A = 0; R.forEach(([x, z], i) => { const [x2, z2] = R[(i + 1) % R.length]; A += x * z2 - x2 * z; });
    return R.map(([ax, az], i) => { const [bx, bz] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, bz - az) || 1e-6; return { ax, az, bx, bz, L, nx: Math.sign(A) * (bz - az) / L, nz: -Math.sign(A) * (bx - ax) / L }; }); };
  const arch = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return new THREE.ShapeGeometry(s, 8); };
  const put = (g, x, y, z, nx, nz, off = 0.06) => { g.rotateY(Math.atan2(nx, nz)); g.translate(x + nx * off, y, z + nz * off); return g; };
  // resample a ring by the angle round the nave's centre, so two rings can be lofted into a roof
  const byAngle = (R, n) => { const dense = []; R.forEach(([ax, az], i) => { const [bx, bz] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(L / 0.3));
      for (let j = 0; j < k; j++) dense.push([ax + (bx - ax) * j / k, az + (bz - az) * j / k]); });
    const out = []; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2; let best = null, bd = 9;
      for (const p of dense) { const a = Math.atan2(p[1] - O[1], p[0] - O[0]); let d = Math.abs(a - t + Math.PI * 4) % (Math.PI * 2); d = Math.min(d, Math.PI * 2 - d); if (d < bd) { bd = d; best = p; } }
      out.push(best); } return out; };
  const loft = (mat, A, yA, B, yB) => { const pos = []; for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length;
      const a0 = [A[i][0], yA, A[i][1]], a1 = [A[j][0], yA, A[j][1]], b0 = [B[i][0], yB, B[i][1]], b1 = [B[j][0], yB, B[j][1]];
      pos.push(...a0, ...b0, ...a1, ...a1, ...b0, ...b1, ...a0, ...a1, ...b0, ...a1, ...b1, ...b0); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); b.add(mat, g); };
  const F = pairs(FOOT), N = pairs(NAVE), R = pairs(RING);
  // ---- the aisles' ring: plinth, walls, pilasters at every break, tall arched windows and oculi, cornice, balustrade
  extr(wall, F, 0, 17.4); extr(trim, F, 0, 1.4, 1.006); extr(trim, F, 17.4, 18.3, 1.01); extr(copper, F, 18.3, 18.45, 1.0);
  for (const e of edges(F)) {
    b.box(trim, 0.9, 16, 0.5, e.ax + e.nx * 0.2, 1.4, e.az + e.nz * 0.2, Math.atan2(e.nx, e.nz));   // a pilaster at each corner
    if (e.L > 3.2) { const n = Math.max(1, Math.round(e.L / 6.8)); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = e.ax + (e.bx - e.ax) * t, z = e.az + (e.bz - e.az) * t;
      b.add(i % 3 === 1 ? hole : win, put(arch(Math.min(2.6, e.L / n - 1.4), 7.6), x, 3.2, z, e.nx, e.nz));
      const oc = new THREE.CircleGeometry(0.85, 14); oc.scale(0.8, 1, 1); b.add(win, put(oc, x, 13.4, z, e.nx, e.nz));
      b.add(trim, put(new THREE.BoxGeometry(Math.min(3.4, e.L / n - 0.6), 0.35, 0.3), x, 11.0, z, e.nx, e.nz, 0.15)); } }
    // the balustrade: posts and the rail
    const ry = -Math.atan2(e.bz - e.az, e.bx - e.ax), mx = (e.ax + e.bx) / 2 - e.nx * 0.3, mz = (e.az + e.bz) / 2 - e.nz * 0.3;
    b.box(trim, e.L, 0.22, 0.5, mx, 19.4, mz, ry); for (let t = 0.25; t < e.L; t += 0.5) b.cyl(trim, 0.09, 0.12, 0.95, e.ax + (e.bx - e.ax) * t / e.L - e.nx * 0.3, 18.45, e.az + (e.bz - e.az) * t / e.L - e.nz * 0.3, 6);
  }
  // ---- the copper lean-to over the aisles, from their roof line up to the nave wall
  const ringA = byAngle(R, 96), naveA = byAngle(N, 96);
  loft(copper, ringA, 18.45, naveA.map(([x, z]) => [O[0] + (x - O[0]) * 0.985, O[1] + (z - O[1]) * 0.985]), 21.6);
  // ---- the nave: its wall with the pilaster bumps from the map, the clerestory, cornice, balustrade, the low roof
  extr(wall, N, 18.3, 34.3); extr(trim, N, 34.3, 35.2, 1.012); extr(trim, N, 21.4, 22.0, 1.008);
  for (const e of edges(N)) {
    if (e.L > 3.0) { const x = (e.ax + e.bx) / 2, z = (e.az + e.bz) / 2;
      b.add(win, put(arch(Math.min(2.8, e.L - 1.2), 7.2), x, 22.6, z, e.nx, e.nz));
      const oc = new THREE.CircleGeometry(0.9, 16); b.add(win, put(oc, x, 31.4, z, e.nx, e.nz)); }
    const ry = -Math.atan2(e.bz - e.az, e.bx - e.ax), mx = (e.ax + e.bx) / 2 - e.nx * 0.3, mz = (e.az + e.bz) / 2 - e.nz * 0.3;
    b.box(trim, e.L + 0.2, 0.2, 0.45, mx, 36.2, mz, ry); for (let t = 0.25; t < e.L; t += 0.5) b.cyl(trim, 0.08, 0.11, 0.95, e.ax + (e.bx - e.ax) * t / e.L - e.nx * 0.3, 35.25, e.az + (e.bz - e.az) * t / e.L - e.nz * 0.3, 6);
  }
  { // the roof: hipped along the straight sides, round over the ends
    const base = byAngle(N, 96).map(([x, z]) => { const du = (x - O[0]) * EU[0] + (z - O[1]) * EU[1], dv = (x - O[0]) * EV[0] + (z - O[1]) * EV[1]; return [du, dv]; });
    const ring = (s) => base.map(([du, dv]) => { const u2 = Math.sign(du) * Math.max(0, Math.abs(du) - (1 - s) * 12.3) * 0.96, v2 = dv * s * 0.96;
      return [O[0] + EU[0] * u2 + EV[0] * v2, O[1] + EU[1] * u2 + EV[1] * v2]; });
    const S = [[1, 35.25], [0.7, 37.0], [0.4, 38.5], [0.12, 39.4], [0.02, 39.6]];
    for (let i = 0; i < S.length - 1; i++) loft(copper, ring(S[i][0]), S[i][1], ring(S[i + 1][0]), S[i + 1][1]); }
  // ---- Mattielli's saints
  const OUT = [-264.2, -212.8, -265.6, -213.5, -249.6, -184.5, -249.8, -182.3, -271.4, -215.7, -273.7, -215.7, -252.2, -174.9, -253.6, -173.4, -281.6, -215.2, -258.7, -168.2, -286.7, -213.0, -263.4, -165.5, -292.5, -210.4, -269.1, -162.4, -299.1, -207.2, -275.6, -159.5, -305.5, -204.1, -282.1, -156.2, -311.8, -201.1, -288.6, -153.2, -318.7, -197.7, -295.0, -150.0, -324.3, -194.9, -301.3, -147.4, -329.2, -192.4, -306.0, -145.2, -333.7, -186.6, -312.8, -145.2, -335.1, -184.7, -315.1, -144.4, -337.6, -178.0, -337.6, -176.7, -334.2, -170.2, -326.6, -154.7, -322.8, -147.4, -323.6, -148.8, -330.0, -155.3, -336.7, -167.3, -334.3, -157.5, -337.0, -162.2];
  const INN = [-270.5, -194.5, -267.1, -187.4, -279.5, -197.3, -269.9, -179.5, -286.4, -194.3, -276.7, -175.3, -292.8, -190.9, -283.0, -172.3, -299.5, -188.1, -289.8, -168.8, -305.9, -185.0, -296.1, -165.8, -312.4, -182.1, -303.1, -162.7, -318.9, -178.3, -310.4, -159.9, -318.4, -163.0, -322.1, -169.3];
  const GRD = [-250.0, -193.7, -255.6, -203.7, -268.6, -214.8, -250.6, -178.4, -337.0, -181.2, -319.0, -145.4];
  for (let i = 0; i < OUT.length; i += 2) { b.box(trim, 0.9, 0.9, 0.9, OUT[i], 18.45, OUT[i + 1]); figure(b, trim, OUT[i], 19.35, OUT[i + 1], 3.5, (i % 6) * 0.15); }
  for (let i = 0; i < INN.length; i += 2) { b.box(trim, 0.8, 0.9, 0.8, INN[i], 35.25, INN[i + 1]); figure(b, trim, INN[i], 36.15, INN[i + 1], 3.0, (i % 4) * 0.2); }
  for (let i = 0; i < GRD.length; i += 2) figure(b, trim, GRD[i], 1.6, GRD[i + 1], 3.0, 0.2);
  // ---- the main portal under the tower: the semicircular steps, the door, the segmental pediment, the arms
  { const fx = -EU[0], fz = -EU[1], cx = O[0] + EU[0] * -49.3 + EV[0] * -1.5, cz = O[1] + EU[1] * -49.3 + EV[1] * -1.5;
    for (let k = 0; k < 4; k++) { const s = new THREE.CylinderGeometry(5.5 - k * 0.7, 5.5 - k * 0.7, 0.32, 24, 1, false, 0, Math.PI); s.rotateY(Math.atan2(fx, fz) - Math.PI / 2); s.translate(cx, 0.16 + k * 0.32, cz); b.add(trim, s); }
    b.add(hole, put(new THREE.PlaneGeometry(3.0, 5.4).translate(0, 2.7, 0), cx, 1.3, cz, fx, fz, 0.08));
    for (const d of [-1, 1]) b.cyl(trim, 0.45, 0.4, 7.0, cx + EV[0] * d * 2.6 + fx * 0.5, 1.3, cz + EV[1] * d * 2.6 + fz * 0.5, 12);
    const ped = new THREE.CylinderGeometry(3.6, 3.6, 0.8, 16, 1, false, -Math.PI / 2, Math.PI); ped.rotateX(Math.PI / 2); ped.scale(1, 0.35, 1); b.add(trim, put(ped, cx, 8.9, cz, fx, fz, 0.6));
    const arms = new THREE.CircleGeometry(1.4, 20); arms.scale(0.8, 1, 1); b.add(gold, put(arms, cx, 12.2, cz, fx, fz, 0.2)); }
  b.done(CITY);
  SIGHTS.hofkirche = { at: [-296.5, -179.7], h: 86, ay: 75, pts: F };
}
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
  const dark = sandMat(0.82), win = lit(mix(P.yellow, P.peach, 0.35), 0.6); STONES.push(dark);   // floodlit up to the onion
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
mark('japanisch', 'Japanisches Palais', 30); mark('lingner', 'Lingnerschloss', 35); mark('manufaktur', 'Gläserne Manufaktur', 30);
if (LM['Residenzschloss']) SIGHTS.schloss = { ...(SIGHTS.schloss || {}), pts: LM['Residenzschloss'].pts, at: SIGHTS.schloss ? SIGHTS.schloss.at : [LM['Residenzschloss'].x, LM['Residenzschloss'].z], ay: 85 };

// ---------------------------------------------------------------------------------------------- the Brühlsche Terrasse
// Built from research_bruehl (de.wikipedia "Brühlsche Terrasse", "Kunstakademie (Dresden)", "Sekundogenitur (Dresden)",
// OSM ways 32492747, 20673082, relation 5761, 23058986, Commons photos). The deck is TERR (see the top); the fortress
// wall of dark Elbe sandstone stands on the Terrassenufer with its coping and the iron railing of about 1900, the tunnel
// arches of the Brühlsche Gasse and the Münzgasse, cast-iron candelabra along the parapet. The great stair from the
// Schlossplatz (Thormeyer 1814, Nicolai 1863): 41 steps of 0.15 m, 20 m wide, the lower flight spreading wider, Schilling's
// four Times of Day in bronze (1908 casts) on the cheek walls' pedestals. The clipped lime blocks either side of Coudray's
// fountain basin. The Sekundogenitur (Frölich 1897): cream render, white dressings, 15 axes, a curved copper mansard, the
// three-axis centre with its swung gable and the Ionic portal. The Kunstakademie (Lipsius 1887–1894) in two sandstones,
// dark Postaer below and light Cottaer above: the terrace front of 11 axes with arched windows below, studio windows
// above and the artists' names in gold over them, the corner risalits of three storeys with their gilt Eros and
// Phantasos, the centre risalit with its colossal paired Corinthian columns, the attic figures and the crowned
// cartouche; the Kunsthalle's portico of four column pairs with the Saxonia on its gable; and the glass dome, the
// "Zitronenpresse", 17.5 m across, of 24 folded bays between iron ribs, a gilt ball and Henze's Fama (4.8 m, gilt copper,
// the trumpet at her mouth, the wreath held out). Heights not published are taken from the photos (see the md: EST).
{
  const TY = TERR_Y, b = new Build();
  const wallM = boxMat({ map: tex('bt_rustic'), tile: [5.5, 5.5], color: mix(P.text, P.o1, 0.3).lerp(P.yellow, 0.06), bump: 0.04 });
  const paveM = boxMat({ map: tex('ashlar'), tile: [1.1, 1.1], color: mix(P.text, P.o1, 0.35).lerp(P.yellow, 0.05), rough: 0.95, bump: 0.015 });
  const capM = sandMat(0.3, [2.2, 2.2]);
  const kaL = boxMat({ map: tex('dd_ashlar'), tile: [4.2, 4.2], color: mix(P.text, P.yellow, 0.12).lerp(P.o1, 0.18), bump: 0.03 });   // Cottaer
  const kaD = boxMat({ map: tex('bt_rustic'), tile: [3.2, 3.2], color: mix(P.text, P.o1, 0.22).lerp(P.yellow, 0.05), bump: 0.04 }); // Postaer
  const renderM = boxMat({ map: tex('bt_render'), tile: [6, 6], color: mix(P.text, P.yellow, 0.28), rough: 0.9, bump: 0.01 });
  const whiteM = sandMat(0, [2.2, 2.2], mix(P.text, P.yellow, 0.08));
  const roofM = boxMat({ map: tex('roof'), tile: [2.6, 2.6], color: mix(P.s0, P.o1, 0.5), rough: 0.85, metal: 0.05, bump: 0.02 });
  const graniteM = boxMat({ color: mix(P.maroon, P.text, 0.45).lerp(P.peach, 0.15), rough: 0.55, bump: 0, pat: 'metal' });
  const railM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.3), roughness: 0.6, metalness: 0.5 });
  const lampM = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.text, P.yellow, 0.35), emissiveIntensity: 0, roughness: 0.4 }); live.lampMats.push(lampM);
  const winOn = lit(mix(P.yellow, P.peach, 0.4), 0.75), winOff = lit(mix(P.yellow, P.peach, 0.4), 0.06);
  const skyL = lit(mix(P.text, P.sky, 0.4), 0.5);
  const fama = M.gold.clone(); fama.emissive = mix(P.yellow, P.peach, 0.3); fama.emissiveIntensity = 0; fama.userData.k = 0.3; live.windowMats.push(fama);
  STONES.push(capM, kaL, kaD, renderM, whiteM, graniteM);
  const rng = makeRng(77);

  // a quad A B C D (A, B at the foot, D over A), wound to face the hint direction
  const quad = (bb, mat, A, B, C, D, hint) => {
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A));
    const pts = n.dot(hint) >= 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C];
    const g = new THREE.BufferGeometry().setFromPoints(pts); g.computeVertexNormals(); bb.add(mat, g);
  };
  // an arch-headed opening w wide, h high (to the crown), its foot at y = 0, facing +z
  const archShape = (w, h) => { const s = new THREE.Shape(), r = w / 2; s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - r); s.absarc(0, h - r, r, 0, Math.PI, false); s.lineTo(-r, 0); return s; };
  const archG = (w, h) => new THREE.ShapeGeometry(archShape(w, h), 10);
  const out = (g, x, y, z) => { g.rotateY(Math.PI); g.translate(x, y, z); return g; };   // a flat piece turned to face -z (the fronts' outside)
  const ryOf = (dx, dz) => Math.atan2(-dz, dx);   // turns local +x onto (dx, dz)
  const shp = (pts, holes = []) => { const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))); for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z)))); return s; };
  const flat = (pts, y, holes) => { const g = new THREE.ShapeGeometry(shp(pts, holes)); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
  const prism = (pts, y0, y1, holes) => { const s = shp(pts, holes); const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); return g; };

  // ---- the deck and its paving
  b.add(wallM, prism(TERR, 0, TY));
  b.add(paveM, flat(TERR, TY + 0.02));

  // ---- the wall on the Terrassenufer: a battered face, the coping, the railing
  const railTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 192; const c = cv.getContext('2d');
    c.strokeStyle = '#fff'; c.lineWidth = 7; c.beginPath(); c.moveTo(0, 8); c.lineTo(256, 8); c.moveTo(0, 184); c.lineTo(256, 184); c.stroke();
    c.lineWidth = 5; for (let i = 0; i < 8; i++) { c.beginPath(); c.moveTo(i * 32 + 16, 8); c.lineTo(i * 32 + 16, 184); c.stroke(); }
    c.lineWidth = 4; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(i * 64 + 32, 60, 22, 0, Math.PI * 2); c.stroke(); }   // the rings between the bars
    const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
  })();
  const railPlane = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.3), alphaMap: railTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });
  const wallSeg = (a, c) => {
    const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz), mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    let nx = dz / L, nz = -dx / L; if (inPoly(mx + nx, mz + nz, TERR)) { nx = -nx; nz = -nz; }   // outward, away from the deck
    return { dx, dz, L, mx, mz, nx, nz };
  };
  for (let i = 0; i + 1 < TERR_WALL.length; i++) {
    const a = TERR_WALL[i], c = TERR_WALL[i + 1], w = wallSeg(a, c);
    const A = V3(a[0] + w.nx * 0.55, 0, a[1] + w.nz * 0.55), B = V3(c[0] + w.nx * 0.55, 0, c[1] + w.nz * 0.55);
    const C = V3(c[0] + w.nx * 0.12, TY, c[1] + w.nz * 0.12), D = V3(a[0] + w.nx * 0.12, TY, a[1] + w.nz * 0.12);
    quad(b, wallM, A, B, C, D, V3(w.nx, 0, w.nz));
    const ry = ryOf(w.dx, w.dz);
    b.box(capM, w.L + 0.5, 0.45, 1.7, w.mx + w.nx * 0.05, TY - 0.2, w.mz + w.nz * 0.05, ry);              // the coping, overhanging
    b.box(capM, w.L + 0.2, 0.32, 0.5, w.mx - w.nx * 0.35, TY + 0.25, w.mz - w.nz * 0.35, ry);             // the low parapet the railing stands on
    b.box(railM, w.L, 0.07, 0.09, w.mx - w.nx * 0.35, TY + 1.5, w.mz - w.nz * 0.35, ry);                  // the handrail
    const pg = new THREE.PlaneGeometry(w.L, 0.92); const uv = pg.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * w.L / 1.2);
    pg.translate(0, TY + 1.03, 0); b.add(railPlane, pg, w.mx - w.nx * 0.35, 0, w.mz - w.nz * 0.35, ry);
    for (let s = 0; s <= w.L; s += 2.4) { const t = s / w.L; b.box(railM, 0.1, 1.0, 0.1, a[0] + w.dx * t - w.nx * 0.35, TY + 0.55, a[1] + w.dz * t - w.nz * 0.35); }
  }
  // the point on the wall's outer face at x (on the first run that spans it), its outward normal and the turn that faces +z out
  const onWall = (x) => {
    for (let i = 0; i + 1 < TERR_WALL.length; i++) {
      const a = TERR_WALL[i], c = TERR_WALL[i + 1]; if ((a[0] - x) * (c[0] - x) > 0) continue;
      const w = wallSeg(a, c), t = (x - a[0]) / (c[0] - a[0]);
      return { x: a[0] + w.dx * t + w.nx * 0.6, z: a[1] + w.dz * t + w.nz * 0.6, ry: Math.atan2(w.nx, w.nz), w };
    }
  };
  // the tunnel arches: the Brühlsche Gasse (1900) and the Münzgasse (1873) pass under the terrace to the river
  for (const x of [-107.5, -17]) {
    const p = onWall(x); if (!p) continue;
    const g = archG(4.8, 4.9); g.translate(0, 0, 0.02); b.add(M.dark, g, p.x, 0, p.z, p.ry);
    const ring = new THREE.TorusGeometry(2.75, 0.4, 6, 18, Math.PI); ring.scale(1, 1, 0.6); ring.translate(0, 2.5, 0.12); b.add(capM, ring, p.x, 0, p.z, p.ry);
    for (const sx of [-1, 1]) { const j = new THREE.BoxGeometry(0.8, 2.5, 0.35); j.translate(sx * 2.75, 1.25, 0.12); b.add(capM, j, p.x, 0, p.z, p.ry); }
    const ks = new THREE.BoxGeometry(0.7, 1.0, 0.5); ks.translate(0, 5.1, 0.15); b.add(capM, ks, p.x, 0, p.z, p.ry);
  }
  // the candelabra along the parapet, about every 22 m (the map has only a few of them)
  {
    let acc = 11;
    for (let i = 0; i + 1 < TERR_WALL.length; i++) {
      const a = TERR_WALL[i], c = TERR_WALL[i + 1], w = wallSeg(a, c);
      for (; acc < w.L; acc += 22) {
        const t = acc / w.L, x = a[0] + w.dx * t - w.nx * 1.6, z = a[1] + w.dz * t - w.nz * 1.6;
        b.cyl(railM, 0.28, 0.2, 0.7, x, TY, z, 8); b.cyl(railM, 0.1, 0.07, 3.1, x, TY + 0.7, z, 8); b.cyl(railM, 0.16, 0.16, 0.12, x, TY + 3.8, z, 8);
        b.cyl(lampM, 0.2, 0.3, 0.62, x, TY + 3.92, z, 6);
        const cap = new THREE.ConeGeometry(0.36, 0.38, 6); cap.translate(0, TY + 4.73, 0); b.add(railM, cap, x, 0, z);
      }
      acc -= w.L;
    }
  }

  // a flight of steps from a deck edge down to the ground: top centre (x, z), u the downhill direction, width w
  const stepM = sandMat(0.25, [2.0, 2.0]); STONES.push(stepM);
  const flight = (x, z, ux, uz, w, n, rise, run, spread = 0, spreadFrom = n) => {
    const ry = ryOf(ux, uz);
    for (let k = 0; k < n; k++) {
      const h = TY - k * rise, s = (k + 0.5) * run, ww = w + Math.max(0, k - spreadFrom + 1) * spread;
      if (h <= 0.01) break;
      b.box(stepM, run + 0.02, h, ww, x + ux * s, 0, z + uz * s, ry);
    }
  };

  // ---- the great stair from the Schlossplatz
  {
    const T = [-168.3, -190.9], Bt = [-188.9, -195.4], L = Math.hypot(Bt[0] - T[0], Bt[1] - T[1]), ux = (Bt[0] - T[0]) / L, uz = (Bt[1] - T[1]) / L;
    flight(T[0], T[1], ux, uz, 13.4, 41, 0.15, L / 41, 1.4, 33);
    const slope = TY / L, ry = ryOf(ux, uz);
    // the cheek walls between the pedestals: their copings follow the stair
    for (const [top, bot] of [[[-166.9, -198.1], [-183.4, -201.4]], [[-170.2, -183.6], [-186.4, -187.6]]]) {
      const len = Math.hypot(bot[0] - top[0], bot[1] - top[1]), s0 = (top[0] - T[0]) * ux + (top[1] - T[1]) * uz, s1 = s0 + len;
      const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, TY - s1 * slope + 1.1), new THREE.Vector2(0, TY - s0 * slope + 1.1)]);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 1.3, bevelEnabled: false }); g.translate(0, 0, -0.65);
      b.add(kaD, g, top[0], 0, top[1], ryOf(bot[0] - top[0], bot[1] - top[1]));
      for (let k = 0; k <= len; k += 1.8) {   // the iron railing on top
        const t = k / len, x = top[0] + (bot[0] - top[0]) * t, z = top[1] + (bot[1] - top[1]) * t, y = TY - (s0 + k) * slope + 1.1;
        b.box(railM, 0.06, 0.95, 0.06, x, y, z);
      }
      strut(b, railM, V3(top[0], TY - s0 * slope + 2.05, top[1]), V3(bot[0], TY - s1 * slope + 2.05, bot[1]), 0.05, 0.05, 4);
    }
    // the four pedestals and Schilling's Times of Day: Abend and Nacht at the foot, Morgen and Mittag at the head
    for (const [x, z, foot, k] of [[-183.4, -201.4, 1, 0], [-166.9, -198.1, 0, 1], [-186.4, -187.6, 1, 2], [-170.2, -183.6, 0, 3]]) {
      const y0 = foot ? 0 : TY, hP = foot ? 3.4 : 2.2;
      b.box(kaD, 3.0, 0.5, 3.0, x, y0, z, ry); b.box(kaD, 2.5, hP - 0.9, 2.5, x, y0 + 0.5, z, ry); b.box(kaD, 3.0, 0.4, 3.0, x, y0 + hP - 0.4, z, ry);
      const y = y0 + hP, ox = Math.cos(ry), oz = -Math.sin(ry);
      // a group of two or three: a standing figure, one reclining, a child (k varies the arms)
      figure(b, M.bronze, x - ox * 0.5, y, z - oz * 0.5, 2.4, 0.6 + k * 0.5);
      const rec = new THREE.CapsuleGeometry(0.38, 1.6, 4, 8); rec.rotateZ(Math.PI / 2 - 0.25); rec.translate(0.4, y + 0.55, 0.4); b.add(M.bronze, rec, x, 0, z, ry + k);
      figure(b, M.bronze, x + ox * 0.7, y, z + oz * 0.7, 1.2, 1.8 - k * 0.3);
      b.box(M.bronze, 2.1, 0.3, 1.8, x, y, z, ry);
    }
  }
  // the lanes' stairs up from the Neumarkt: the Münzgasse (to the Planetendenkmal) and the Brühlsche Gasse
  flight(-23.5, -152.0, -0.1, 0.995, 12, 41, 0.15, 0.32);
  flight(-106.4, -160.45, 0.337, 0.941, 7.5, 41, 0.15, 0.32);

  // ---- the clipped limes and Coudray's fountain basin (1750; the copy of 1991)
  {
    const leafM = live.leaf || new THREE.MeshStandardMaterial({ color: mix(P.green, P.s0, 0.62), roughness: 1 });
    const trunkM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.o0, 0.3), roughness: 1 });
    for (const [x0, z0, x1, z1] of LIMES) {
      const ts = META.trees.filter((t) => t[0] > x0 && t[0] < x1 && t[1] > z0 && t[1] < z1);
      for (const [x, z] of ts) b.cyl(trunkM, 0.22, 0.16, 3.6, x, TY, z, 6);
      if (!ts.length) continue;
      const xs = ts.map((t) => t[0]), zs = ts.map((t) => t[1]), ax = Math.min(...xs) - 1.6, bx = Math.max(...xs) + 1.6, az = Math.min(...zs) - 1.6, bz = Math.max(...zs) + 1.6;
      // the box-pruned canopy: a flat roof of leaves with ragged sides
      b.box(leafM, bx - ax - 1.0, 1.6, bz - az - 1.0, (ax + bx) / 2, TY + 3.9, (az + bz) / 2);
      for (const [x, z] of ts) { const g = new THREE.IcosahedronGeometry(1.7 + rng() * 0.3, 1); g.scale(1, 0.7, 1); b.add(leafM, g, x, TY + 4.8 + rng() * 0.3, z); }
    }
    const cx = -131.5, cz = -185.0;
    b.box(capM, 11.6, 0.45, 0.4, cx, TY, cz - 5.4); b.box(capM, 11.6, 0.45, 0.4, cx, TY, cz + 5.4);
    b.box(capM, 0.4, 0.45, 11.2, cx - 5.6, TY, cz); b.box(capM, 0.4, 0.45, 11.2, cx + 5.6, TY, cz);
    const wat = new THREE.MeshStandardMaterial({ color: mix(P.blue, P.s0, 0.5), roughness: 0.1, metalness: 0.5 });
    b.box(wat, 10.8, 0.3, 10.4, cx, TY, cz);
    b.cyl(capM, 0.7, 0.5, 1.0, cx, TY, cz, 10); figure(b, M.bronze, cx, TY + 1.0, cz, 1.2, 1.2);
    const jet = new THREE.MeshStandardMaterial({ color: P.text, transparent: true, opacity: 0.55, roughness: 0.2 });
    b.cyl(jet, 0.08, 0.02, 2.6, cx, TY + 1.9, cz, 6);
  }

  // ---- the Sekundogenitur
  {
    const O = [-98.8, -169.2], ex = 0.9933, ez = 0.116, g = new THREE.Group(); g.position.set(O[0], 0, O[1]); g.rotation.y = ryOf(ex, ez); CITY.add(g);
    const sb = new Build(), eave = 16.7, Y1 = TY;
    // local frame: x along the terrace front, the front at z = 0, the building behind it (+z); out is -z
    sb.box(renderM, 43.4, eave, 10.4, 21.7, 0, 5.2);
    sb.box(renderM, 19.2, eave - 1.6, 8.6, 52.6, 0, 9.0);                                         // the narrower east end, set back
    sb.box(renderM, 14.0, eave, 2.2, 26.9, 0, -1.0);                                              // the centre, projecting
    for (const [x0, x1, z0] of [[-0.1, 43.5, -0.05], [19.8, 34.0, -2.15]]) {
      sb.box(whiteM, x1 - x0, 0.6, 0.35, (x0 + x1) / 2, Y1 - 0.1, z0 - 0.1);                     // the plinth band on the terrace
      sb.box(whiteM, x1 - x0, 0.35, 0.4, (x0 + x1) / 2, Y1 + 4.75, z0 - 0.12);                   // the string course
      sb.box(whiteM, x1 - x0 + 0.6, 0.7, 0.9, (x0 + x1) / 2, eave - 0.7, z0 - 0.3);              // the eaves cornice
    }
    sb.box(whiteM, 19.4, 0.7, 0.9, 52.6, eave - 2.3, 4.4);
    for (let i = 0; i < 6; i++) {   // the east end's six axes, behind the front line
      const x = 45.0 + i * 2.9;
      for (const [y, h] of [[Y1 + 1.1, 2.9], [Y1 + 5.2, 2.6]]) {
        sb.add(rng() < 0.5 ? winOn : winOff, out(archG(1.3, h), x, y, 4.66));
        sb.box(whiteM, 1.7, 0.18, 0.2, x, y - 0.18, 4.6);
        const hood = new THREE.TorusGeometry(0.75, 0.1, 4, 10, Math.PI); hood.translate(x, y + h - 0.65, 4.6); sb.add(whiteM, hood);
      }
    }
    // fifteen axes; the centre three are the risalit's
    const axes = []; for (let i = 0; i < 15; i++) axes.push(1.6 + i * 2.87);
    for (const x of axes) {
      const inC = x > 19.8 && x < 34, zf = inC ? -2.2 : -0.05, mid = Math.abs(x - 26.9) < 1;
      for (const [y, h] of [[Y1 + 1.1, 3.1], [Y1 + 5.6, 2.9]]) {
        if (mid && y < Y1 + 2) continue;
        sb.add(rng() < 0.5 ? winOn : winOff, out(archG(1.35, h), x, y, zf - 0.04));
        sb.box(whiteM, 1.75, 0.18, 0.2, x, y - 0.18, zf - 0.1);                                 // the sill
        for (const sx of [-1, 1]) sb.box(whiteM, 0.2, h - 0.5, 0.15, x + sx * 0.78, y, zf - 0.08);
        const hood = new THREE.TorusGeometry(0.78, 0.1, 4, 10, Math.PI); hood.translate(x, y + h - 0.68, zf - 0.1); sb.add(whiteM, hood);
        const rin = new THREE.SphereGeometry(0.25, 6, 4); rin.scale(1.6, 0.8, 0.4); rin.translate(x, y + h + 0.25, zf - 0.1); sb.add(whiteM, rin);   // the rinceau over it
      }
      if (x < 42.5) sb.box(whiteM, 0.42, eave - Y1 - 1.4, 0.18, x + 1.435, Y1 + 0.5, zf - 0.08);   // the pilaster strips
    }
    // the back towards the Augustusbrücke and the Brühlsche Gasse: it stands a floor deeper, on the street, so a rusticated
    // ground floor runs under the two terrace storeys; same axes, plainer dressings, and the east end's back and gable
    const back = (g, x, y, z, ry = 0) => { g.rotateY(ry); g.translate(x, y, z); return g; };   // ShapeGeometry already faces +z
    const facade = (x0, x1, zb, top, rows, nAx, side) => {   // side: +1 the back (+z), or an end wall turned by side
      const L = x1 - x0, sp = L / nAx;
      for (let k = 1; k < 7; k++) sb.box(whiteM, L, 0.12, 0.25, (x0 + x1) / 2, k * 0.78, zb + 0.08);             // the rustication joints
      sb.box(whiteM, L + 0.2, 0.5, 0.4, (x0 + x1) / 2, 5.4, zb + 0.15);                                          // the floor band
      sb.box(whiteM, L + 0.2, 0.35, 0.35, (x0 + x1) / 2, Y1 + 4.75, zb + 0.12);                                  // the string course
      sb.box(whiteM, L + 0.6, 0.7, 0.9, (x0 + x1) / 2, top - 0.7, zb + 0.3);                                     // the eaves cornice
      for (let i = 0; i < nAx; i++) {
        const x = x0 + sp * (i + 0.5);
        rows.forEach(([y, h], r) => {
          const w = r ? 1.3 : 1.2;
          sb.add(r === 0 || rng() < 0.55 ? winOff : winOn, back(r ? archG(w, h) : new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), x, y, zb + 0.04));
          sb.box(whiteM, w + 0.4, 0.18, 0.22, x, y - 0.18, zb + 0.1);
          if (r) for (const sx of [-1, 1]) sb.box(whiteM, 0.2, h - 0.5, 0.15, x + sx * (w / 2 + 0.1), y, zb + 0.08);
          if (r === 2) { const hood = new THREE.TorusGeometry(0.75, 0.1, 4, 10, Math.PI); hood.translate(x, y + h - 0.65, zb + 0.1); sb.add(whiteM, hood); }
          else if (r === 1) sb.box(whiteM, w + 0.5, 0.25, 0.3, x, y + h + 0.05, zb + 0.12);                       // a straight hood
          else sb.box(whiteM, 0.5, 0.55, 0.2, x, y + h - 0.1, zb + 0.1);                                            // the keystone
        });
        if (i) sb.box(whiteM, 0.42, top - 6.4, 0.18, x - sp / 2, 5.65, zb + 0.08);                                // the pilaster strips
      }
    };
    facade(0, 43.0, 10.4, eave, [[1.3, 2.7], [Y1 + 1.1, 3.1], [Y1 + 5.6, 2.9]], 15);
    facade(43.0, 62.2, 13.3, eave - 1.6, [[1.3, 2.6], [Y1 + 1.0, 2.8], [Y1 + 5.0, 2.6]], 6);
    // the two ends: three axes on the west end (over the Gasse), two on the east end
    for (const [xe, z0, z1, top, n, ry] of [[-0.03, 0.6, 10.0, eave, 3, -Math.PI / 2], [62.23, 5.2, 12.9, eave - 1.6, 2, Math.PI / 2]]) {
      const sgn = ry > 0 ? 1 : -1, len = z1 - z0;
      for (let i = 0; i < n; i++) {
        const z = z0 + len * (i + 0.5) / n;
        for (const [y, h] of [[1.3, 2.6], [Y1 + 1.1, 3.0], [Y1 + 5.4, 2.8]]) {
          sb.add(y < 3 ? winOff : rng() < 0.5 ? winOn : winOff, back(y < 3 ? new THREE.PlaneGeometry(1.2, h).translate(0, h / 2, 0) : archG(1.3, h), xe + sgn * 0.02, y, z, ry));
          sb.box(whiteM, 0.22, 0.18, 1.7, xe + sgn * 0.08, y - 0.18, z);
        }
      }
      sb.box(whiteM, 0.35, 0.35, len + 0.6, xe + sgn * 0.12, Y1 + 4.75, (z0 + z1) / 2);
      sb.box(whiteM, 0.5, 0.5, len + 0.6, xe + sgn * 0.15, 5.4, (z0 + z1) / 2);
      sb.box(whiteM, 0.9, 0.7, len + 1.0, xe + sgn * 0.3, top - 0.7, (z0 + z1) / 2);
    }
    // the Ionic portal and the balcony over it
    sb.add(M.dark, out(archG(2.2, 3.7), 26.9, Y1, -2.26));
    for (const sx of [-1, 1]) {
      sb.cyl(whiteM, 0.26, 0.22, 4.0, 26.9 + sx * 1.75, Y1 + 0.3, -2.75, 12);
      const vol = new THREE.CylinderGeometry(0.16, 0.16, 0.7, 10); vol.rotateZ(Math.PI / 2); vol.translate(26.9 + sx * 1.75, Y1 + 4.35, -2.75); sb.add(whiteM, vol);
      sb.box(whiteM, 0.7, 0.3, 0.7, 26.9 + sx * 1.75, Y1, -2.75);
    }
    sb.box(whiteM, 4.6, 0.32, 1.7, 26.9, Y1 + 4.5, -2.85);
    for (let k = 0; k < 11; k++) sb.cyl(whiteM, 0.08, 0.08, 0.75, 24.9 + k * 0.4, Y1 + 4.82, -3.55, 6);
    sb.box(whiteM, 4.4, 0.12, 0.18, 26.9, Y1 + 5.57, -3.55);
    // the mansard, copper: steep below, flatter above, hipped at the ends
    const loft = (bb, mat, rs) => {
      for (let i = 0; i + 1 < rs.length; i++) {
        const [a0, b0, c0, d0, y0] = rs[i], [a1, b1, c1, d1, y1] = rs[i + 1];
        const P0 = [[a0, c0], [b0, c0], [b0, d0], [a0, d0]], P1 = [[a1, c1], [b1, c1], [b1, d1], [a1, d1]];
        const mx = (a0 + b0) / 2, mz = (c0 + d0) / 2;
        for (let k = 0; k < 4; k++) {
          const j = (k + 1) % 4, A = V3(P0[k][0], y0, P0[k][1]), B = V3(P0[j][0], y0, P0[j][1]), C = V3(P1[j][0], y1, P1[j][1]), D = V3(P1[k][0], y1, P1[k][1]);
          quad(bb, mat, A, B, C, D, V3((A.x + B.x) / 2 - mx, 0.3, (A.z + B.z) / 2 - mz));
        }
      }
      const [a, b2, c, d, y] = rs[rs.length - 1]; const top = new THREE.PlaneGeometry(b2 - a, d - c); top.rotateX(-Math.PI / 2); top.translate((a + b2) / 2, y, (c + d) / 2); bb.add(mat, top);
    };
    loft(sb, copper, [[-0.3, 43.7, -0.3, 10.7, eave], [1.3, 42.1, 1.3, 9.1, eave + 3.6], [4.2, 39.2, 4.2, 6.2, eave + 5.2]]);
    loft(sb, copper, [[43.2, 62.0, 4.9, 13.1, eave - 1.6], [44.6, 60.6, 6.3, 11.7, eave + 1.6], [47, 58.2, 8.0, 10.0, eave + 3.0]]);
    // the dormers: oval oculi, every other axis
    for (let i = 0; i < 15; i += 2) {
      const x = axes[i]; if (x > 19.5 && x < 34.2) continue;
      sb.box(renderM, 1.3, 1.7, 1.2, x, eave + 0.5, 0.6);
      const oc = new THREE.CircleGeometry(0.45, 12); oc.scale(0.8, 1.1, 1); sb.add(i % 4 ? winOff : winOn, out(oc, x, eave + 1.3, -0.02));
      const cap = new THREE.CylinderGeometry(0.8, 0.8, 1.3, 12, 1, false, -Math.PI / 2, Math.PI); cap.rotateX(Math.PI / 2); cap.scale(1, 0.55, 1); cap.translate(x, eave + 2.2, 0.6); sb.add(copper, cap);
    }
    // the swung gable over the centre with its cartouche and the urn
    {
      const s = new THREE.Shape(), W = 7.0; s.moveTo(-W, 0); s.bezierCurveTo(-W * 0.6, 0.3, -W * 0.55, 2.6, -W * 0.25, 3.0); s.quadraticCurveTo(0, 4.6, W * 0.25, 3.0);
      s.bezierCurveTo(W * 0.55, 2.6, W * 0.6, 0.3, W, 0); s.lineTo(-W, 0);
      const gg = new THREE.ExtrudeGeometry(s, { depth: 0.7, bevelEnabled: false, curveSegments: 10 }); gg.translate(26.9, eave, -2.4); sb.add(renderM, gg);
      const rim = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: false, curveSegments: 10 }); rim.scale(1.04, 1.04, 1); rim.translate(26.9, eave - 0.05, -2.55); sb.add(whiteM, rim);
      const ct = new THREE.CircleGeometry(1.0, 16); ct.scale(1, 1.25, 1); sb.add(whiteM, out(ct, 26.9, eave + 1.9, -2.62));
      sb.cyl(whiteM, 0.28, 0.4, 0.9, 26.9, eave + 4.25, -2.0, 10); const urn = new THREE.SphereGeometry(0.45, 10, 8); urn.translate(26.9, eave + 5.5, -2.0); sb.add(whiteM, urn);
    }
    sb.done(g);
    // the twelve ball-clipped trees in tubs along the parapet in front of it
    const leafM = live.leaf || new THREE.MeshStandardMaterial({ color: mix(P.green, P.s0, 0.62), roughness: 1 });
    for (let i = 0; i < 12; i++) {
      const x = -97 + i * 2.55, p = onWall(x); if (!p) continue;
      const tx = p.x - p.w.nx * 3.4, tz = p.z - p.w.nz * 3.4;
      b.box(railM, 0.9, 0.8, 0.9, tx, TY, tz); b.cyl(railM, 0.06, 0.06, 1.0, tx, TY + 0.8, tz, 5);
      b.add(leafM, new THREE.IcosahedronGeometry(0.85, 1), tx, TY + 2.4, tz);
    }
  }

  // ---- the monuments
  const yAt = (x, z) => inPoly(x, z, TERR) ? TY : 0;
  {
    // Rietschel (Schilling 1876): a column with the double-life-size bust, three boys round its foot
    const x = -64.3, z = -183.2, y = yAt(x, z);
    b.cyl(capM, 3.3, 3.3, 0.35, x, y, z, 20); b.cyl(kaD, 1.4, 1.5, 1.3, x, y + 0.35, z, 12); b.cyl(kaD, 0.75, 0.8, 2.6, x, y + 1.65, z, 12);
    b.cyl(kaD, 0.95, 0.85, 0.35, x, y + 4.25, z, 12);
    const bust = new THREE.SphereGeometry(0.42, 10, 8); bust.translate(x, y + 5.5, z); b.add(M.bronze, bust);
    b.cyl(M.bronze, 0.75, 0.45, 0.9, x, y + 4.6, z, 10);
    for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.4; figure(b, M.bronze, x + Math.cos(a) * 1.9, y + 0.35, z + Math.sin(a) * 1.9, 1.05, 1.0); }
  }
  {
    // Semper (Schilling 1892) on his pale-red granite pedestal, at the head of the stair to the Georg-Treu-Platz
    const x = 166.5, z = -96.0, y = yAt(x, z);
    b.box(graniteM, 2.2, 0.5, 2.2, x, y, z); b.box(graniteM, 1.6, 1.6, 1.6, x, y + 0.5, z); b.box(graniteM, 1.9, 0.3, 1.9, x, y + 2.1, z);
    figure(b, M.bronze, x, y + 2.4, z, 2.1, 0.3);
  }
  { const y = yAt(-16.4, -165.5); b.add(M.bronze, new THREE.SphereGeometry(0.6, 16, 12), -16.4, y + 0.7, -165.5); b.cyl(capM, 0.5, 0.6, 0.2, -16.4, y, -165.5, 12); }   // the Planetendenkmal
  {
    // the Delphinbrunnen (Knöffel 1749–51), its oval basin
    const x = 192, z = -135, y = yAt(x, z);
    const rim = new THREE.TorusGeometry(6.4, 0.3, 6, 40); rim.rotateX(Math.PI / 2); rim.scale(0.86, 1, 1.15); rim.translate(x, y + 0.35, z); b.add(capM, rim);
    const wg = new THREE.CircleGeometry(6.3, 32); wg.rotateX(-Math.PI / 2); wg.scale(0.86, 1, 1.15); wg.translate(x, y + 0.25, z);
    b.add(new THREE.MeshStandardMaterial({ color: mix(P.blue, P.s0, 0.5), roughness: 0.1, metalness: 0.5 }), wg);
    b.cyl(capM, 0.9, 0.6, 1.4, x, y, z, 12); figure(b, capM, x, y + 1.4, z, 1.4, 1.0);
  }

  // ---- the Kunstakademie
  // the outline from the map (relation 5761, simplified to 0.8 m): the long main block round its courts, and the low
  // Malsaal wing at the west end of the terrace front
  const KA_MAIN = [[79.0, -80.1], [78.2, -82.6], [70.2, -83.1], [69.9, -80.4], [66.2, -79.8], [64.9, -75.1], [59.0, -72.3], [58.6, -70.5], [51.1, -71.5], [51.0, -73.5],
    [46.2, -77.5], [46.1, -82.4], [42.8, -83.9], [43.1, -86.6], [34.9, -88.3], [31.8, -69.9], [30.4, -70.0], [30.3, -68.6], [17.2, -70.5], [16.8, -74.0], [20.5, -91.4],
    [22.1, -91.1], [24.1, -103.9], [19.8, -104.5], [21.2, -113.1], [16.5, -113.5], [19.0, -134.8], [15.7, -140.4], [15.4, -149.5], [15.8, -148.1], [19.0, -147.8],
    [19.8, -150.6], [22.7, -151.3], [23.9, -149.8], [28.8, -149.2], [31.9, -150.1], [33.2, -147.1], [56.2, -144.3], [57.8, -149.2], [61.2, -148.7], [61.0, -147.1],
    [67.6, -146.2], [67.8, -148.0], [71.2, -147.5], [71.7, -142.3], [94.3, -139.4], [96.4, -142.1], [103.8, -139.9], [107.0, -140.9], [107.7, -136.9], [117.0, -135.9],
    [117.6, -137.3], [122.4, -139.1], [126.8, -136.5], [126.6, -131.3], [132.7, -124.7], [134.7, -126.7], [135.8, -125.6], [138.6, -128.3], [142.7, -123.2], [145.2, -124.5],
    [146.5, -123.2], [144.9, -121.7], [148.7, -117.5], [150.3, -119.0], [151.5, -117.8], [150.0, -115.4], [155.0, -110.6], [151.9, -107.8], [153.2, -104.9], [143.2, -95.5],
    [142.3, -96.4], [140.6, -95.3], [135.1, -90.3], [135.7, -89.6], [134.1, -89.5], [129.8, -85.5], [130.4, -84.9], [128.8, -84.7], [122.7, -78.5], [123.8, -77.4],
    [116.5, -70.5], [103.6, -63.5], [91.8, -62.4], [91.6, -60.9], [78.1, -62.6], [76.8, -65.6]];
  const KA_MAL = [[15.7, -140.4], [-9.1, -144.1], [-8.2, -151.2], [-5.5, -152.3], [-5.1, -151.0], [-1.8, -150.5], [-1.1, -151.7], [0.3, -150.2], [13.8, -148.5], [15.4, -149.5]];
  // its two courts (the relation's inner rings 23058995 and 23058996)
  const KA_COURTS = [[[34.6, -133.6], [32.1, -113.4], [32.7, -109.7], [35.0, -106.1], [37.9, -104.1], [40.3, -103.3], [79.8, -98.5], [80.5, -101.3], [82.7, -103.5],
    [85.9, -104.4], [87.3, -104.2], [90.2, -127.0], [79.7, -128.3], [79.1, -124.7], [76.3, -125.1], [76.0, -122.7], [67.4, -123.7], [67.5, -124.4], [55.8, -125.8],
    [55.7, -125.0], [47.2, -125.9], [47.4, -128.4], [44.5, -128.8], [44.9, -132.4]],
    [[111.2, -103.3], [123.2, -114.1], [122.7, -114.6], [114.0, -123.1], [110.2, -124.7], [106.1, -125.1], [103.7, -106.7]]];
  const H = 22.5;
  b.add(kaL, prism(KA_MAIN, 0, H, KA_COURTS)); b.add(roofM, flat(KA_MAIN, H + 0.03, KA_COURTS));
  b.add(kaL, prism(KA_MAL, 0, 14.2)); b.add(roofM, flat(KA_MAL, 14.23));
  // the terrace front's frame: O on the main wall, e along it (7° off east), out = -z locally
  const FO = [33.2, -147.1], FE = [0.992, 0.125];
  const F = new THREE.Group(); F.position.set(FO[0], 0, FO[1]); F.rotation.y = ryOf(FE[0], FE[1]); CITY.add(F);
  const toF = (x, z) => { const dx = x - FO[0], dz = z - FO[1]; return [dx * FE[0] + dz * FE[1], -(dx * FE[1] - dz * FE[0])]; };   // [s, local z]
  // the Kunsthalle's portico face, NE onto the Brühlscher Garten
  const PA = [126.8, -136.5], PB = [155.0, -110.6];
  // every other face: plinth, string courses, three rows of windows, the main cornice and a balustrade band
  for (let i = 0; i < KA_MAIN.length; i++) {
    const [x0, z0] = KA_MAIN[i], [x1, z1] = KA_MAIN[(i + 1) % KA_MAIN.length], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 3.5) continue;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    let nx = dz / L, nz = -dx / L; if (inPoly(mx + nx * 0.5, mz + nz * 0.5, KA_MAIN)) { nx = -nx; nz = -nz; }
    const [fs, fz] = toF(mx, mz);
    if (fz < 7 && fs > -16 && fs < 77 && nz < -0.6) continue;                                        // the terrace front, built below
    const dPA = Math.abs((mx - PA[0]) * 0.677 + (mz - PA[1]) * -0.736); if (dPA < 2.5 && mx > 124 && mx < 157 && nx > 0.4 && nz < -0.4) continue;   // the portico face
    const ry = ryOf(dx, dz), fy = Math.atan2(nx, nz), ox = nx * 0.2, oz = nz * 0.2;
    const lift = inPoly(mx + nx * 2, mz + nz * 2, TERR) ? TY : 0;
    b.box(kaD, L + 0.1, lift + 1.0, 0.5, mx + nx * 0.15, 0, mz + nz * 0.15, ry);
    for (const y of [7.6, 13.6]) if (y > lift + 1) b.box(kaL, L + 0.1, 0.45, 0.5, mx + nx * 0.2, y, mz + nz * 0.2, ry);
    b.box(kaL, L + 0.4, 0.9, 1.0, mx + nx * 0.4, 20.4, mz + nz * 0.4, ry); b.box(kaL, L + 0.2, 0.3, 0.6, mx + nx * 0.25, 21.3, mz + nz * 0.25, ry);
    const n = Math.floor((L - 1.0) / 4.4); if (n < 1) continue;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = x0 + dx * t + nx * 0.06, z = z0 + dz * t + nz * 0.06;
      for (const [y, w, h, ar] of [[2.6, 1.6, 2.6, 0], [8.4, 2.1, 4.2, 1], [14.6, 2.1, 4.0, 0]]) {
        if (y < lift + 1.2) continue;
        const g = ar ? archG(w, h) : new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
        g.rotateY(fy); g.translate(x, y, z); b.add(rng() < 0.45 ? winOn : winOff, g);
        b.box(kaL, w + 0.5, 0.22, 0.35, x + ox, y - 0.22, z + oz, ry);
        b.box(kaL, w + 0.4, 0.3, 0.3, x + ox, y + h + 0.05, z + oz, ry);
      }
      if (k < n - 1) { const t2 = (k + 1) / n; b.box(kaL, 0.7, 20.4 - lift - 1, 0.32, x0 + dx * t2 + ox, lift + 1, z0 + dz * t2 + oz, ry); }
    }
  }
  // the terrace front, in the frame F (s along the front, out = -z): Malsaal, west risalit, the main runs, the centre
  // risalit, the east risalit; storeys: the hall floor TY…13.2 with arched windows, the studios 13.2…20.3, the cornice,
  // the attic balustrade to 22.4; the risalits rise to 25. The gilt names over the studio windows read, east to west
  // (left to right from the terrace): Pheidias, Iktinos, Praxiteles, Polykleitos, Lysippos | Erwin v. Steinbach,
  // Lionardo, Michelangelo, Raffael, Dürer.
  {
    const fb = new Build(), PARTS = [
      { s0: -41.6, s1: -14.2, z: 1.1, top: 14.2, mal: true },
      { s0: -14.2, s1: -1.5, z: -2.6, top: 25.0, ris: 'w', names: ['DUERER'] },
      { s0: -1.5, s1: 23.3, z: 0, top: H, names: ['RAFFAEL', 'MICHELANGELO', 'LIONARDO'] },
      { s0: 23.3, s1: 38.6, z: -5.1, top: 23.6, ctr: true },
      { s0: 38.6, s1: 63.3, z: 0, top: H, names: ['POLYKLEITOS', 'PRAXITELES', 'IKTINOS'] },
      { s0: 63.3, s1: 75.2, z: -3.0, top: 25.0, ris: 'e', names: ['PHEIDIAS'] }];
    const nameMat = (txt) => {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const c = cv.getContext('2d');
      c.fillStyle = '#3a342c'; c.fillRect(0, 0, 512, 96); c.fillStyle = '#e8c46a'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `600 ${txt.length > 12 ? 46 : 58}px Georgia, serif`; c.fillText(txt, 256, 50);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.3, emissive: new THREE.Color(1, 0.9, 0.7), emissiveMap: t, emissiveIntensity: 0 }); m.userData.k = 0.3; live.windowMats.push(m); return m;
    };
    const corinth = (s, z, y0, y1, r) => {   // a Corinthian column: base, shaft, the bell capital with its leaves and abacus
      fb.cyl(kaL, r * 1.35, r * 1.35, 0.35, s, y0, z, 12); fb.cyl(kaL, r, r * 0.88, y1 - y0 - 1.5, s, y0 + 0.35, z, 14);
      fb.cyl(kaL, r * 0.9, r * 1.3, 1.0, s, y1 - 1.15, z, 12); fb.box(kaL, r * 2.9, 0.18, r * 2.9, s, y1 - 0.18, z);
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; const lf = new THREE.SphereGeometry(r * 0.28, 5, 4); lf.scale(1, 1.6, 0.6); lf.translate(s + Math.cos(a) * r * 1.0, y1 - 0.85, z + Math.sin(a) * r * 1.0); fb.add(kaL, lf); }
    };
    const balustrade = (s0, s1, z, y) => {
      fb.box(kaL, s1 - s0, 0.25, 0.7, (s0 + s1) / 2, y, z);
      for (let s = s0 + 0.3; s < s1 - 0.2; s += 0.42) fb.cyl(kaL, 0.11, 0.14, 0.7, s, y + 0.25, z, 6);
      fb.box(kaL, s1 - s0, 0.18, 0.62, (s0 + s1) / 2, y + 0.95, z);
    };
    const win2 = (s, z, name) => {   // one axis: the arched hall window below, the studio window with its name and pediment above
      const fz = z - 0.05;
      fb.add(rng() < 0.5 ? winOn : winOff, out(archG(3.0, 5.4), s, TY + 1.1, fz - 0.02));
      const ring = new THREE.TorusGeometry(1.75, 0.22, 4, 14, Math.PI); ring.translate(s, TY + 1.1 + 3.9, fz - 0.15); fb.add(kaL, ring);
      fb.box(kaL, 0.55, 0.85, 0.45, s, TY + 1.1 + 5.2, fz - 0.2);                                   // the keystone
      for (const sx of [-1, 1]) fb.box(kaL, 0.4, 3.9, 0.3, s + sx * 1.75, TY + 1.1, fz - 0.15);
      fb.add(rng() < 0.4 ? winOn : winOff, out(new THREE.PlaneGeometry(3.2, 5.0), s, 16.5, fz - 0.02));
      // the glazing bars: a mullion and transoms in both windows
      fb.box(kaL, 0.14, 5.0, 0.12, s, 14.0, fz - 0.06); for (const y of [15.6, 17.4]) fb.box(kaL, 3.2, 0.12, 0.12, s, y, fz - 0.06);
      fb.box(kaL, 0.14, 5.0, 0.12, s, TY + 1.1, fz - 0.06); fb.box(kaL, 3.0, 0.14, 0.12, s, TY + 4.0, fz - 0.06);
      fb.box(kaL, 3.8, 0.25, 0.45, s, 13.75, fz - 0.2);
      for (const sx of [-1, 1]) fb.box(kaL, 0.32, 5.1, 0.3, s + sx * 1.76, 13.95, fz - 0.15);
      if (name) fb.add(nameMat(name), out(new THREE.PlaneGeometry(3.6, 0.62), s, 19.45, fz - 0.33));
      const ped = new THREE.Shape([new THREE.Vector2(-2.1, 0), new THREE.Vector2(2.1, 0), new THREE.Vector2(0, 0.85)]);
      const pg = new THREE.ExtrudeGeometry(ped, { depth: 0.45, bevelEnabled: false }); pg.translate(s, 19.8, fz - 0.6); fb.add(kaL, pg);
      fb.box(kaL, 4.3, 0.2, 0.5, s, 19.75, fz - 0.35);
    };
    for (const p of PARTS) {
      const W = p.s1 - p.s0, sc = (p.s0 + p.s1) / 2;
      fb.box(kaL, W, p.top, 6.5, sc, 0, p.z + 3.25);                                                   // the part's block, back into the body
      fb.box(kaD, W + 0.3, TY + 1.0, 0.6, sc, 0, p.z - 0.15);                                          // the Postaer plinth
      if (p.mal) {
        // the Malsaal: one tall storey of arched windows and a balustrade with five putti
        for (let k = 0; k < 7; k++) {
          const s = p.s0 + 2.0 + k * 3.9; fb.add(k % 3 ? winOff : winOn, out(archG(2.4, 5.0), s, TY + 1.4, p.z - 0.07));
          const r = new THREE.TorusGeometry(1.4, 0.18, 4, 12, Math.PI); r.translate(s, TY + 1.4 + 3.8, p.z - 0.2); fb.add(kaL, r);
          if (k) fb.box(kaL, 0.6, 6.4, 0.3, s - 1.95, TY + 1.0, p.z - 0.15);
        }
        fb.box(kaL, W + 0.6, 0.8, 1.0, sc, 13.0, p.z - 0.3); balustrade(p.s0, p.s1, p.z - 0.1, 14.2);
        for (let k = 0; k < 5; k++) figure(fb, kaD, p.s0 + 3 + k * 5.4, 15.2, p.z + 0.1, 1.3, 0.9 + k * 0.3);
        continue;
      }
      fb.box(kaL, W + 0.2, 0.5, 0.55, sc, 13.2, p.z - 0.25);                                           // the string course
      fb.box(kaL, W + 0.9, 1.0, 1.2, sc, 20.3, p.z - 0.5);                                             // the main cornice
      if (p.ris || p.ctr) fb.box(kaL, W + 0.9, 0.6, 1.2, sc, p.top - 0.6, p.z - 0.5);
      if (p.ris) {
        const s = sc; win2(s, p.z, p.names[0]);
        // paired Corinthian columns flanking the axis on pedestals, the attic storey with a round window, the gilt figure
        for (const sx of [-1, 1]) for (const d of [3.5, 4.7]) { fb.box(kaD, 1.3, 1.2, 1.3, s + sx * d, 13.2, p.z - 0.9); corinth(s + sx * d, p.z - 0.9, 14.4, 20.3, 0.42); }
        fb.box(kaL, W - 1.0, 3.4, 0.4, s, 21.3, p.z - 0.2);
        fb.add(winOff, out(new THREE.CircleGeometry(0.9, 16), s, 23.0, p.z - 0.42));
        const ocr = new THREE.TorusGeometry(1.0, 0.2, 4, 16); ocr.translate(s, 23.0, p.z - 0.45); fb.add(kaL, ocr);
        // the head medallions (Homer east, Dante west) and their flanking figures' places
        for (const sx of [-3.0, 3.0]) fb.add(M.bronze, out(new THREE.CircleGeometry(0.7, 14), s + sx, 23.0, p.z - 0.45));
        fb.box(kaL, 3.4, 0.5, 2.2, s, 25.0, p.z + 1.0);                                                   // the figure's pedestal
        figure(fb, fama, s, 25.5, p.z + 1.0, 2.5, p.ris === 'e' ? 2.4 : 1.4);                           // Eros (east), Phantasos (west)
        continue;
      }
      if (p.ctr) {
        // three axes: the portal between the colossal paired columns; the four attic figures, the crowned cartouche
        win2(36.0, p.z, 'LYSIPPOS'); win2(25.9, p.z, 'ERWIN V. STEINBACH');
        const s = 30.95;
        fb.add(M.dark, out(archG(3.6, 6.2), s, TY, p.z - 0.06));
        const band = new THREE.TorusGeometry(2.1, 0.32, 5, 16, Math.PI); band.translate(s, TY + 4.4, p.z - 0.25); fb.add(kaD, band);
        for (const sx of [-1, 1]) fb.box(kaD, 0.6, 4.4, 0.4, s + sx * 2.1, TY, p.z - 0.25);
        fb.add(M.bronze, out(new THREE.CircleGeometry(0.55, 12), s, TY + 6.5, p.z - 0.5));            // the Genius of Art in the keystone
        fb.add(winOn, out(new THREE.PlaneGeometry(3.2, 5.0), s, 16.5, p.z - 0.07));
        for (const c of [23.9, 28.4, 33.5, 38.0]) for (const d of [-0.55, 0.55]) {
          fb.box(kaD, 1.4, 2.6, 1.4, c + d, TY, p.z - 1.0); corinth(c + d, p.z - 1.0, TY + 2.6, 20.3, 0.5);
        }
        fb.box(kaL, W + 1.6, 1.5, 2.2, sc, 20.3, p.z - 0.9);                                             // the entablature over the columns
        fb.box(kaL, W - 0.5, 1.8, 0.9, sc, 21.8, p.z - 0.2);                                             // the attic
        for (const [c, k] of [[23.9, 0.4], [28.4, 1.5], [33.5, 2.2], [38.0, 1.0]]) { fb.box(kaL, 1.4, 0.6, 1.4, c, 21.8, p.z - 1.0); figure(fb, kaD, c, 22.4, p.z - 1.0, 3.0, k); }   // Architektur, Bildhauerei, Malerei, Kupferstecherei
        const ct = new THREE.CircleGeometry(1.1, 16); ct.scale(1, 1.3, 1); fb.add(kaL, out(ct, s, 24.6, p.z - 0.25));
        fb.cyl(M.gold, 0.55, 0.65, 0.55, s, 26.1, p.z - 0.25, 10); fb.add(M.gold, new THREE.SphereGeometry(0.22, 8, 6), s, 26.85, p.z - 0.25);   // the crown
        continue;
      }
      // the plain runs: three axes each, pilasters between, the balustrade on the cornice
      for (let k = 0; k < 3; k++) win2(p.s0 + W * (k + 0.5) / 3, p.z, p.names[k]);
      for (let k = 0; k <= 3; k++) { const s = p.s0 + W * k / 3; fb.box(kaL, 1.0, 7.1, 0.45, s, 13.2, p.z - 0.2); fb.box(kaL, 1.2, 6.9, 0.4, s, TY + 1.0, p.z - 0.15); }
      balustrade(p.s0, p.s1, p.z - 0.2, 21.3);
    }
    // the north studio skylights on the long roof
    for (let k = 0; k < 6; k++) {
      const s0 = -8 + k * 13, sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(4.2, 0), new THREE.Vector2(0, 2.4)]);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 9.5, bevelEnabled: false }); g.rotateY(Math.PI / 2); g.translate(s0, H, 7.0); fb.add(k % 2 ? skyL : winOff, g);
    }
    fb.done(F);
  }
  // the small glass dome over the centre risalit; the round Architektursaal at the east corner
  {
    const [sx, sz] = [63.9, -140.2];
    b.cyl(kaL, 5.6, 5.6, 1.8, sx, H, sz, 8, Math.PI / 8); b.cyl(kaL, 6.0, 6.0, 0.4, sx, H + 1.8, sz, 8, Math.PI / 8);
    const sd = new THREE.SphereGeometry(5.5, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2); sd.scale(1, 0.5, 1); sd.translate(sx, H + 2.2, sz); b.add(skyL, sd);
    const [ax, az] = [121.5, -133.8];
    b.cyl(kaL, 4.6, 4.6, 16.0, ax, 0, az, 20); b.cyl(kaL, 5.0, 5.0, 0.8, ax, 15.6, az, 20);
    const pd = new THREE.SphereGeometry(4.3, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2); pd.scale(1, 0.85, 1); pd.translate(ax, 16.4, az); b.add(copper, pd);
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.3, g = archG(1.4, 3.4); g.rotateY(Math.PI / 2 - a); g.translate(ax + Math.cos(a) * 4.62, TY + 3.0, az + Math.sin(a) * 4.62); b.add(k % 2 ? winOn : winOff, g); }
  }
  // the Kunsthalle's portico: four pairs of Corinthian columns, the pediment and the Saxonia on the gable
  {
    const dx = PB[0] - PA[0], dz = PB[1] - PA[1], L = Math.hypot(dx, dz), G = new THREE.Group();
    G.position.set((PA[0] + PB[0]) / 2 + 0.677 * 0.3, 0, (PA[1] + PB[1]) / 2 - 0.736 * 0.3); G.rotation.y = ryOf(dx, dz); CITY.add(G);
    const pb = new Build(), y0 = TY;
    for (let k = 0; k < 4; k++) pb.box(stepM, 22 - k * 0.6, 0.3, 7.0 - k * 0.6, 0, y0 + k * 0.3, -3.2 + k * 0.3);   // the steps
    pb.box(kaL, 21, 0.4, 5.0, 0, y0 + 1.2, -2.6);
    pb.box(kaL, L, H - TY, 1.0, 0, TY, -0.4);
    for (const c of [-8.4, -2.8, 2.8, 8.4]) for (const d of [-0.6, 0.6]) {
      const s = c + d, r = 0.48;
      pb.cyl(kaL, r * 1.35, r * 1.35, 0.4, s, y0 + 1.6, -4.0, 12); pb.cyl(kaL, r, r * 0.88, 10.6, s, y0 + 2.0, -4.0, 14);
      pb.cyl(kaL, r * 0.9, r * 1.3, 1.0, s, y0 + 12.6, -4.0, 12); pb.box(kaL, r * 2.9, 0.2, r * 2.9, s, y0 + 13.6, -4.0);
    }
    pb.add(M.dark, out(archG(3.4, 6.4), 0, y0 + 1.6, -1.0));
    for (const sx of [-1, 1]) pb.add(winOff, out(archG(2.2, 4.4), sx * 5.6, y0 + 3.0, -0.95));
    pb.box(kaL, 21.2, 1.7, 5.8, 0, y0 + 13.8, -2.6);                                                    // the entablature
    const tri = new THREE.Shape([new THREE.Vector2(-10.8, 0), new THREE.Vector2(10.8, 0), new THREE.Vector2(0, 4.6)]);
    const tg = new THREE.ExtrudeGeometry(tri, { depth: 5.8, bevelEnabled: false }); tg.translate(0, y0 + 15.5, -5.5); pb.add(kaL, tg);
    const ty = new THREE.Shape([new THREE.Vector2(-9.4, 0.35), new THREE.Vector2(9.4, 0.35), new THREE.Vector2(0, 3.95)]);
    pb.add(kaD, out(new THREE.ShapeGeometry(ty), 0, y0 + 15.5, -5.56));                                 // the tympanum, its relief in the darker stone
    for (let k = 0; k < 7; k++) figure(pb, kaD, -5.4 + k * 1.8, y0 + 15.9, -5.6, 1.1 + 0.9 * (1 - Math.abs(k - 3) / 3), 0.6 + k * 0.2);
    pb.box(kaL, 2.2, 1.6, 2.2, 0, y0 + 20.0, -3.2);
    figure(pb, kaD, 0, y0 + 21.6, -3.2, 3.4, 2.8);                                                       // the Saxonia with her spear and shield
    strut(pb, M.iron, V3(0.4, y0 + 21.6, -3.2), V3(0.6, y0 + 26.4, -3.2), 0.05, 0.05, 4);
    const sh = new THREE.CylinderGeometry(0.6, 0.6, 0.12, 14); sh.rotateX(Math.PI / 2); sh.translate(-0.55, y0 + 23.2, -3.55); pb.add(kaD, sh);
    pb.done(G);
  }
  // the Zitronenpresse: the drum on the octagonal hall, 24 folded bays of glass between iron ribs, the collar, the gilt
  // ball and the Fama
  {
    const ZP = LM['Zitronenpresse'], X = ZP ? ZP.x : 96.6, Z = ZP ? ZP.z : -84.3, R = 8.75, D0 = H, D1 = 26.2, Gh = 11.0, NB = 24;
    b.cyl(kaL, R, R, D1 - D0, X, D0, Z, 40); b.cyl(kaL, R + 0.45, R + 0.45, 0.6, X, D1 - 0.6, Z, 40);
    for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, g = new THREE.PlaneGeometry(1.0, 1.4); g.rotateY(Math.PI / 2 - a); g.translate(X + Math.cos(a) * (R + 0.03), D0 + 1.4, Z + Math.sin(a) * (R + 0.03)); b.add(M.dark, g); }
    b.cyl(M.iron, R + 0.1, R - 0.1, 0.5, X, D1, Z, 40);
    const prof = []; for (let i = 0; i <= 14; i++) { const u = i / 14; prof.push([R * 0.98 * Math.pow(Math.cos(u * Math.PI / 2), 0.85), D1 + 0.5 + Gh * Math.pow(Math.sin(u * Math.PI / 2), 1.2)]); }
    const fold = (g) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.045 * Math.abs(Math.sin(a * NB / 2)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals(); return g; };
    const glass = new THREE.MeshStandardMaterial({ color: mix(P.text, P.sky, 0.35), roughness: 0.12, metalness: 0.65, transparent: true, opacity: 0.8, flatShading: true,
      emissive: mix(P.yellow, P.peach, 0.5), emissiveIntensity: 0 }); glass.userData.k = 0.22; live.windowMats.push(glass);
    b.add(glass, fold(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r), y)), NB * 2)), X, 0, Z);
    b.add(M.dark, new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r * 0.93), y - 0.2)), 32), X, 0, Z);
    for (let i = 0; i < NB; i++) {   // the ribs, in the folds' valleys
      const a = i * Math.PI * 2 / NB;
      for (let j = 0; j < 14; j++) { const [r0, y0] = prof[j], [r1, y1] = prof[j + 1]; strut(b, M.iron, V3(X + Math.cos(a) * r0 * 1.005, y0, Z + Math.sin(a) * r0 * 1.005), V3(X + Math.cos(a) * r1 * 1.005, y1, Z + Math.sin(a) * r1 * 1.005), 0.09, 0.09, 4); }
    }
    for (let j = 1; j < 12; j++) { const [r, y] = prof[j]; const ring = new THREE.TorusGeometry(r * 1.02, 0.04, 3, NB * 2); ring.rotateX(Math.PI / 2); ring.translate(X, y, Z); b.add(M.iron, ring); }
    const top = D1 + 0.5 + Gh;
    b.cyl(M.iron, 1.2, 0.85, 1.5, X, top - 0.3, Z, 16); b.cyl(M.iron, 0.95, 0.95, 0.25, X, top + 1.2, Z, 16);
    b.add(M.gold, new THREE.SphereGeometry(0.68, 16, 12), X, top + 2.05, Z);
    // the Fama, 4.8 m: one foot on the ball, the other leg swung back, wings raised, the trumpet at her mouth in the right
    // hand, the wreath held out in the left; she looks out over the Elbe (north, -z)
    const fm = new Build();
    fm.cyl(fama, 0.14, 0.2, 2.0, 0, 0, 0, 8);                                                             // the standing leg and the robe
    const back = new THREE.CylinderGeometry(0.12, 0.16, 1.7, 8); back.translate(0, -0.85, 0); back.rotateX(-0.9); back.translate(0, 1.5, 0.3); fm.add(fama, back);
    const robe = new THREE.ConeGeometry(0.55, 2.2, 10, 1, true); robe.translate(0, 2.1, 0.05); fm.add(fama, robe);
    fm.cyl(fama, 0.34, 0.27, 1.0, 0, 2.6, 0, 10);                                                         // the torso
    fm.add(fama, new THREE.SphereGeometry(0.22, 10, 8), 0, 3.85, -0.02);                                  // the head
    for (const sx of [-1, 1]) {   // the wings
      const w = new THREE.Shape(); w.moveTo(0, 0); w.bezierCurveTo(0.6, 0.3, 1.3, 1.1, 1.5, 2.4); w.bezierCurveTo(1.1, 1.6, 0.8, 1.0, 0.45, 0.55); w.lineTo(0.5, 0.2); w.lineTo(0, 0);
      const wg = new THREE.ExtrudeGeometry(w, { depth: 0.06, bevelEnabled: false }); wg.scale(sx, 1, 1); wg.rotateY(sx * 0.5); wg.translate(sx * 0.15, 3.05, 0.25); fm.add(fama, wg);
    }
    const armR = new THREE.CylinderGeometry(0.06, 0.07, 0.8, 6); armR.translate(0, 0.4, 0); armR.rotateX(-1.2); armR.translate(0.3, 3.45, 0); fm.add(fama, armR);
    const tr = new THREE.CylinderGeometry(0.03, 0.14, 1.5, 8); tr.translate(0, 0.75, 0); tr.rotateX(-1.25); tr.translate(0.1, 3.8, -0.15); fm.add(fama, tr);   // the trumpet
    const armL = new THREE.CylinderGeometry(0.06, 0.07, 1.0, 6); armL.translate(0, 0.5, 0); armL.rotateZ(1.2); armL.translate(-0.3, 3.4, 0); fm.add(fama, armL);
    const wr = new THREE.TorusGeometry(0.3, 0.05, 5, 14); wr.translate(-1.25, 3.85, 0); fm.add(fama, wr);   // the wreath
    const fg = new THREE.Group(); fg.position.set(X, top + 2.7, Z); CITY.add(fg); fm.done(fg);
  }
  SIGHTS.bruehl = { at: [40, -158], h: 30, ay: 34, pts: TERR };
  b.done(CITY);
}

// ---------------------------------------------------------------------------------------------- the Striezelmarkt
// Germany's oldest documented Christmas market (since 1434) on the Altmarkt (research_yen_str: the city's tender for the
// 592nd market 2026, the 2018 site plan, dewiki, Commons photos). 2026: Wed 25 Nov – Thu 24 Dec; the opening day
// 16:30–21:00, then daily 10:00–21:00, Christmas Eve 10:00–14:00 (read from the clock; the dates follow the rule, the
// Wednesday before the first Sunday of Advent). On the square, in a frame along its north edge (Wilsdruffer Straße):
// the wooden huts with red gabled roofs, fir garlands and warm light only, figures, stars and Stollen on their ridges,
// along the edges and in the alleys; the Riesenschwibbogen (13.03 × 5.85 m) over the north entrance; the 23 m Nordmann
// fir with its LED chain and Herrnhut star; the Erzgebirge step pyramid (14.62 m, six tiers, 3 m vane wheel) turning
// while the market is open; the little Ferris wheel in the north-west, the carousels, the stage, the Pflaumentoffel's
// house, the children's corner in the south-east with its railway; strings of bulbs over the alleys.
const ALTMARKT = [(13.73830 - META.origin[1]) * Math.cos(META.origin[0] * Math.PI / 180) * 111320, -(51.04965 - META.origin[0]) * 110540];   // the square's middle
const BERLIN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function marketSeason(ms) {
  const p = Object.fromEntries(BERLIN.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const y = +p.year, dec24 = Date.UTC(y, 11, 24);
  const wd = new Date(dec24).getUTCDay(), adv4 = dec24 - (wd === 0 ? 7 : wd) * 864e5 + (wd === 0 ? 7 * 864e5 : 0);   // the fourth Sunday of Advent
  const open = adv4 - 21 * 864e5 - 4 * 864e5;   // the Wednesday before the first Sunday of Advent (2026: 25 Nov)
  const day = Date.UTC(y, +p.month - 1, +p.day), hm = +p.hour + +p.minute / 60;
  const on = day >= open && day <= dec24;
  const [h0, h1] = day === open ? [16.5, 21] : day === dec24 ? [10, 14] : [10, 21];
  const fmt = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  return { on, now: on && hm >= h0 && hm < h1, hours: on ? `${fmt(h0)}–${fmt(h1)} Uhr` : '', open: new Date(open), close: new Date(dec24), y };
}
{
  const ll = (la, lo) => [(lo - META.origin[1]) * Math.cos(META.origin[0] * Math.PI / 180) * 111320, -(la - META.origin[0]) * 110540];
  // the square (OSM way 9824066) and its frame: origin at the NW corner, x along the north edge, z to the south
  const SQ = [[51.050257, 13.737198], [51.050127, 13.73706], [51.049807, 13.736923], [51.049175, 13.736853], [51.049113, 13.736995], [51.049093, 13.737381],
    [51.049081, 13.737785], [51.049076, 13.738573], [51.049073, 13.738695], [51.050012, 13.738971], [51.050125, 13.738152], [51.050145, 13.738009]].map(([a, o]) => ll(a, o));
  const O = SQ[0], NE = SQ[9], ul = Math.hypot(NE[0] - O[0], NE[1] - O[1]), ux = (NE[0] - O[0]) / ul, uz = (NE[1] - O[1]) / ul;
  const toL = ([x, z]) => [(x - O[0]) * ux + (z - O[1]) * uz, -(x - O[0]) * uz + (z - O[1]) * ux];
  const PL = SQ.map(toL), garage = [toL(ll(51.050071, 13.737991)), toL(ll(51.049403, 13.737878))];
  const g = new THREE.Group(); g.position.set(O[0], 0, O[1]); g.rotation.y = Math.atan2(-uz, ux); CITY.add(g);
  const b = new Build(), rng = makeRng(592);
  const wood = boxMat({ map: tex('st_wood'), tile: [2.2, 2.2], color: mix(P.peach, P.yellow, 0.3).lerp(P.text, 0.25), rough: 0.85, bump: 0.01 });
  const woodD = boxMat({ map: tex('st_wood'), tile: [2.2, 2.2], color: mix(P.peach, P.maroon, 0.35).lerp(P.s1, 0.3), rough: 0.85, bump: 0.01 });
  const shingle = boxMat({ map: tex('st_shingle'), tile: [2.0, 2.0], color: mix(P.maroon, P.red || P.maroon, 0.3).lerp(P.text, 0.18), rough: 0.75, bump: 0.02 });
  const fir = new THREE.MeshStandardMaterial({ color: mix(P.green, P.crust, 0.5), roughness: 1, flatShading: true });
  const red = new THREE.MeshStandardMaterial({ color: mix(P.maroon, P.peach, 0.2), roughness: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: mix(P.text, P.yellow, 0.06), roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.2), roughness: 0.6 });
  // the square is one field of granite setts laid in fans (generated texture): it covers the map's paving strips, the
  // lane along the west side and the footways round the garage stairs
  {
    const sett = boxMat({ map: tex('st_sett'), tile: [3.6, 3.6], color: mix(P.text, P.o2, 0.35), rough: 0.92, bump: 0.02 });
    sett.polygonOffset = true; sett.polygonOffsetFactor = -2; sett.polygonOffsetUnits = -2;
    const sg = new THREE.ShapeGeometry(new THREE.Shape(PL.map(([x, z]) => new THREE.Vector2(x, -z))));
    sg.rotateX(-Math.PI / 2); sg.translate(0, 0.07, 0);
    const sm = new THREE.Mesh(sg, sett); sm.receiveShadow = true; g.add(sm);
  }
  // the market's own lights: on while it is open, a glimmer after closing (updateCity drives them)
  const glows = [], glowM = (col, k) => { const m = new THREE.MeshStandardMaterial({ color: P.crust, emissive: col, emissiveIntensity: 0, roughness: 0.5 }); m.userData.k = k; glows.push(m); return m; };
  const warm = glowM(mix(P.yellow, P.peach, 0.35), 1.3), bulb = glowM(mix(P.yellow, P.text, 0.45), 2.2), flame = glowM(mix(P.yellow, P.peach, 0.2), 2.6);
  const starY = glowM(mix(P.yellow, P.text, 0.3), 1.8), starR = glowM(mix(P.maroon, P.peach, 0.3), 1.8), starW = glowM(mix(P.text, P.yellow, 0.15), 1.8), signW = glowM(P.text, 1.2);
  const inSq = (x, z, m) => inPoly(x, z, PL) && PL.every((p, i) => { const q = PL[(i + 1) % PL.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (L * L))); return Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t) > m; });
  // a Herrnhut star: a core with 25 points (here the icosahedron's twelve and twelve more between)
  const star = (bb, mat, x, y, z, r) => {
    bb.add(mat, new THREE.IcosahedronGeometry(r * 0.45, 0), x, y, z);
    const ico = new THREE.IcosahedronGeometry(1, 1).attributes.position, seen = new Set();
    for (let i = 0; i < ico.count; i++) {
      const v = V3(ico.getX(i), ico.getY(i), ico.getZ(i)).normalize(), key = v.toArray().map((n) => n.toFixed(2)).join(); if (seen.has(key)) continue; seen.add(key);
      const c = new THREE.ConeGeometry(r * 0.16, r * 0.62, 4); c.translate(0, r * 0.62, 0); c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), v)); bb.add(mat, c, x, y, z);
    }
  };
  // a hut: front f wide, d deep, its counter facing local -z, turned by ry, at (x, z)
  const hut = (x, z, ry, f, d) => {
    const hb = new Build(), H = 2.4;
    hb.box(rng() < 0.3 ? woodD : wood, f, H, d, 0, 0, 0);
    hb.box(warm, f - 0.7, 1.25, 0.05, 0, 0.95, -d / 2 - 0.03);                                  // the lit goods behind the counter
    hb.box(wood, f - 0.3, 0.1, 0.55, 0, 0.92, -d / 2 - 0.27);
    const sh = new THREE.Shape([new THREE.Vector2(d / 2 + 0.9, H - 0.05), new THREE.Vector2(-d / 2 - 0.25, H - 0.05), new THREE.Vector2(0.3, H + 1.5)]);
    const rf = new THREE.ExtrudeGeometry(sh, { depth: f + 0.5, bevelEnabled: false }); rf.rotateY(Math.PI / 2); rf.translate(-(f + 0.5) / 2, 0, 0); hb.add(shingle, rf);
    hb.box(fir, f + 0.5, 0.28, 0.32, 0, H - 0.3, -d / 2 - 0.85);                                  // the fir garland along the eaves
    for (let k = 0; k < Math.round(f / 0.7); k++) hb.add(bulb, new THREE.SphereGeometry(0.06, 5, 4), -f / 2 + 0.35 + k * 0.7, H - 0.36, -d / 2 - 1.03);
    hb.box(red, f * 0.55, 0.42, 0.06, 0, H - 0.85, -d / 2 - 0.88);                                // the red signboard
    const top = H + 1.5, r = rng();
    if (r < 0.28) star(hb, [starY, starR, starW][Math.floor(rng() * 3)], 0, top + 0.7, -0.3, 0.55);
    else if (r < 0.45) { figure(hb, red, 0, top - 0.1, -0.3, 1.6, 0.2); hb.cyl(black, 0.16, 0.16, 0.35, 0, top + 1.45, -0.3, 8); }   // a nutcracker
    else if (r < 0.58) { const st = new THREE.CapsuleGeometry(0.4, 1.6, 4, 8); st.rotateZ(Math.PI / 2); st.scale(1, 0.75, 1); st.translate(0, top + 0.25, -0.3); hb.add(white, st); }   // a Stollen
    else if (r < 0.7) { const a = new THREE.TorusGeometry(0.9, 0.09, 4, 12, Math.PI); a.translate(0, top - 0.2, -0.3); hb.add(wood, a); for (let k = 0; k < 5; k++) { const t = Math.PI * (k + 0.5) / 5; hb.cyl(white, 0.04, 0.04, 0.22, Math.cos(t) * 0.9, top - 0.2 + Math.sin(t) * 0.9, -0.3, 5); hb.add(flame, new THREE.SphereGeometry(0.05, 4, 3), Math.cos(t) * 0.9, top + 0.07 + Math.sin(t) * 0.9, -0.3); } }   // a candle arch
    const gg = new THREE.Group(); gg.position.set(x, 0, z); gg.rotation.y = ry; g.add(gg); hb.done(gg);
  };
  // the attractions, kept free of huts: [x, z, radius]
  const FREE = [[65, 4, 9], [69, 41, 8], [91, 28, 8.5], [79, 30, 5.5], [37, 21, 8.5], [43, 31, 4], [60, 68, 7], [15, 66, 6.5], [85, 81, 5], [102, 106, 9], [116, 90, 7], [67, 20, 5],
    ...garage.map(([x, z]) => [x, z, 6])];
  const free = (x, z, m) => FREE.every(([fx, fz, r]) => Math.hypot(x - fx, z - fz) > r + m);
  const segs = [];
  for (const c of [...META.routes.map((r) => r.c), ...META.trams]) for (let i = 1; i < c.length; i++) segs.push([toL(c[i - 1]), toL(c[i])]);
  const clear = (x, z, r) => segs.every(([[ax, az], [bx, bz]]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - ax - dx * t, z - az - dz * t) > r; });
  // the residential lane (OSM 9824079) that runs inside the square's west edge: the huts keep east of it
  const lane = (z) => 13 * (z - 6) / 121;
  const placed = [];
  const tryHut = (x, z, ry, f, d) => {
    if (!inSq(x, z, 3.5) || x < lane(z) + 5 || !free(x, z, 2.5) || !clear(x, z, 6) || placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.9)) return false;
    placed.push([x, z]); hut(x, z, ry, f, d); return true;
  };
  // a continuous row from a to c: huts 3.0–4.2 m wide side by side, their counters facing n (a unit vector)
  const row = (a, c, n) => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]), dx = (c[0] - a[0]) / L, dz = (c[1] - a[1]) / L, ry = Math.atan2(-n[0], -n[1]);
    for (let s = 0; s < L;) { const f = [3.0, 3.6, 4.2][Math.floor(rng() * 3)]; if (s + f > L) break; tryHut(a[0] + dx * (s + f / 2), a[1] + dz * (s + f / 2), ry, f, 2.5); s += f + 0.15; }
  };
  const nrm = (a, c) => { const L = Math.hypot(c[0] - a[0], c[1] - a[1]); return [(c[1] - a[1]) / L, -(c[0] - a[0]) / L]; };
  // after PLAN18 and the photos: rows along all four edges, facing in, and back-to-back double rows that make the alleys
  // between the attractions; the north gate under the Schwibbogen and the walk to the Schreibergasse stay open
  row([6, 7.5], [57, 7.5], [0, 1]); row([75, 7.5], [121, 7.5], [0, 1]);                                       // north, on Wilsdruffer Straße
  row([121.5, 13], [121.5, 98], [-1, 0]);                                                                     // east
  { const a = [lane(12) + 7, 12], c = [lane(114) + 7, 114], n = nrm(c, a); row(a, c, n[0] > 0 ? n : [-n[0], -n[1]]); }   // west
  for (const [a, c] of [[[22, 118.5], [40, 116.2]], [[42, 116], [60, 112.9]], [[74, 110.3], [92, 106.6]]]) { const n = nrm(a, c); row(a, c, n[1] < 0 ? n : [-n[0], -n[1]]); }   // south
  for (const [x0, x1] of [[22, 56], [80, 114]]) { row([x0, 52], [x1, 52], [0, -1]); row([x0, 57.6], [x1, 57.6], [0, 1]); }   // the middle double rows
  row([24, 92], [56, 92], [0, -1]); row([24, 97.6], [56, 97.6], [0, 1]); row([74, 92], [96, 92], [0, -1]);    // the southern double rows
  row([30, 64], [30, 87], [-1, 0]); row([35.6, 64], [35.6, 87], [1, 0]);                                     // west of the stage
  row([100, 64], [100, 84], [-1, 0]); row([105.6, 64], [105.6, 84], [1, 0]);                                 // east of the stage
  // the alleys under the bulb strings
  const ALLEYS = [[[12, 46.5], [118, 46.5]], [[12, 62], [118, 62]], [[24, 86.2], [96, 86.2]], [[24, 103.5], [70, 103.5]], [[24, 62], [24, 112]], [[111, 62], [111, 90]], [[58, 10], [58, 44]], [[76, 10], [76, 44]], [[12, 13], [115, 13]]];
  // a two-storey half-timbered hut with a big star on its gable
  {
    const x = 47, z = 66, hb = new Build();
    hb.box(white, 6, 5.2, 4, 0, 0, 0);
    for (const y of [0.1, 2.6, 5.0]) hb.box(woodD, 6.1, 0.22, 4.1, 0, y, 0);
    for (let k = -3; k <= 3; k += 1.5) hb.box(woodD, 0.2, 5.2, 4.1, k, 0, 0);
    hb.box(warm, 4.6, 1.3, 0.05, 0, 0.95, -2.06);
    const sh = new THREE.Shape([new THREE.Vector2(2.4, 5.1), new THREE.Vector2(-2.4, 5.1), new THREE.Vector2(0, 7.2)]); const rf = new THREE.ExtrudeGeometry(sh, { depth: 6.6, bevelEnabled: false }); rf.rotateY(Math.PI / 2); rf.translate(-3.3, 0, 0); hb.add(shingle, rf);
    star(hb, starR, 0, 7.4, -2.2, 1.0);
    const gg = new THREE.Group(); gg.position.set(x, 0, z); g.add(gg); hb.done(gg);
  }

  // ---- the Riesenschwibbogen over the north entrance, its sign lit white at night
  {
    const cx = garage[0][0], cz = garage[0][1] - 1.5, W = 13.03, H = 5.85, sb = new Build();
    const arcPts = (r0, h0, n = 24) => Array.from({ length: n + 1 }, (_, k) => { const a = Math.PI * k / n; return new THREE.Vector2(Math.cos(a) * r0, Math.sin(a) * h0); });
    const ring = new THREE.Shape([...arcPts(W / 2, H), ...arcPts(W / 2 - 0.75, H - 0.75).reverse()]);
    const rg = new THREE.ExtrudeGeometry(ring, { depth: 0.6, bevelEnabled: false }); rg.translate(0, 0, -0.3); sb.add(wood, rg);
    for (const sx of [-1, 1]) sb.box(woodD, 1.3, 0.5, 1.4, sx * (W / 2 - 0.35), 0, 0);
    for (let k = 0; k < 11; k++) { const a = Math.PI * (k + 0.5) / 11, x = Math.cos(a) * W / 2, y = Math.sin(a) * H; sb.cyl(wood, 0.16, 0.12, 0.12, x, y, 0, 8); sb.cyl(white, 0.09, 0.09, 0.6, x, y + 0.12, 0, 6); sb.add(flame, new THREE.SphereGeometry(0.1, 5, 4).scale(1, 1.6, 1), x, y + 0.85, 0); }
    // the board "Dresdner Striezelmarkt" and the plaque with the market's number
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96; const c = cv.getContext('2d');
    c.fillStyle = '#5a3a26'; c.fillRect(0, 0, 1024, 96); c.fillStyle = '#f4ecdc'; c.font = '600 62px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Dresdner Striezelmarkt', 512, 50);
    const tt = new THREE.CanvasTexture(cv); tt.colorSpace = THREE.SRGBColorSpace;
    const signM = new THREE.MeshStandardMaterial({ map: tt, emissive: new THREE.Color(1, 1, 1), emissiveMap: tt, emissiveIntensity: 0, roughness: 0.6 }); signM.userData.k = 0.7; glows.push(signM);
    for (const sz of [-1, 1]) { const pl = new THREE.PlaneGeometry(8.4, 0.8); if (sz > 0) pl.rotateY(Math.PI); pl.translate(0, 3.6, sz * 0.32); sb.add(signM, pl); }
    sb.box(woodD, 8.6, 0.1, 0.62, 0, 3.15, 0); sb.box(woodD, 8.6, 0.1, 0.62, 0, 4.05, 0);
    sb.box(woodD, 1.1, 0.75, 0.66, 0, H - 0.95, 0);
    // the shelves of Erzgebirge figures low in the arch
    for (const sx of [-1, 1]) { sb.box(woodD, 2.6, 0.08, 0.6, sx * 4.6, 1.2, 0); for (let k = 0; k < 4; k++) figure(sb, k % 2 ? red : black, sx * (3.6 + k * 0.65), 1.28, 0, 0.9, k * 0.4); }
    const gg = new THREE.Group(); gg.position.set(cx, 0, cz); g.add(gg); sb.done(gg);
  }

  // ---- the Christmas tree (23 m Nordmann fir from Pirna-Neundorf, 2,160 m of LED chain, the Herrnhut star) and the crib
  const TR = [69, 41];
  {
    const tb = new Build();
    tb.cyl(woodD, 0.45, 0.55, 3, TR[0], 0, TR[1], 8);
    for (let k = 0; k < 9; k++) { const c = new THREE.ConeGeometry(5.6 - k * 0.6, 4.2, 12); c.translate(TR[0], 3.2 + k * 2.15, TR[1]); tb.add(fir, c); }
    star(tb, starY, TR[0], 23.2, TR[1], 1.1);
    // the Erzgebirge crib under it
    tb.box(woodD, 3.6, 2.6, 2.2, TR[0], 0, TR[1] + 6.5); const cr = new THREE.Shape([new THREE.Vector2(-1.4, 2.5), new THREE.Vector2(1.4, 2.5), new THREE.Vector2(0, 3.6)]); tb.add(shingle, new THREE.ExtrudeGeometry(cr, { depth: 3.8, bevelEnabled: false }).rotateY(Math.PI / 2).translate(TR[0] - 1.9, 0, TR[1] + 6.5));
    for (let k = 0; k < 5; k++) figure(tb, k === 2 ? white : woodD, TR[0] - 1.6 + k * 0.8, 0, TR[1] + 5.0, 1.1 - (k === 2) * 0.4, 0.3);
    tb.done(g);
  }
  const NL = 900, lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 4, 3), new THREE.MeshBasicMaterial({ color: mix(P.yellow, P.text, 0.45), transparent: true, opacity: 0 }), NL);
  {
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < NL; i++) { const k = i / NL, y = 3.4 + k * 19, r = (5.4 - k * 5.0) * (0.92 + rng() * 0.1), a = i * 0.47; m4.makeTranslation(TR[0] + Math.cos(a) * r, y, TR[1] + Math.sin(a) * r); lights.setMatrixAt(i, m4); }
    g.add(lights);
  }

  // ---- the step pyramid: steel foot, six octagonal tiers on turned columns, its figures, candles and the vane wheel
  const pyr = new THREE.Group(); pyr.position.set(91, 0, 28); g.add(pyr);
  const vanes = new THREE.Group(); vanes.position.y = 13.0; pyr.add(vanes);
  {
    const pb = new Build(), oct = (r, y, h) => { const c = new THREE.CylinderGeometry(r, r, h, 8); c.rotateY(Math.PI / 8); c.translate(0, y + h / 2, 0); pb.add(woodD, c); };
    pb.cyl(black, 2.75, 2.75, 0.5, 0, 0, 0, 16);
    const T = [[0.5, 1.85, 4.3], [2.75, 1.75, 3.8], [4.9, 1.7, 3.3], [7.0, 1.6, 2.8], [8.95, 1.5, 2.3], [10.8, 1.4, 1.8]];
    const tones = [red, white, black, wood, woodD];
    T.forEach(([y, h, r], k) => {
      oct(r, y, 0.3); oct(r - 0.3, y + h - 0.05, 0.3);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; pb.cyl(wood, 0.1, 0.12, h - 0.3, Math.cos(a) * (r - 0.25), y + 0.3, Math.sin(a) * (r - 0.25), 8); }
      const nf = Math.max(4, 9 - k), fh = Math.min(1.5, h - 0.45);   // the 43 figures, smaller towards the top
      for (let i = 0; i < nf; i++) { const a = i * Math.PI * 2 / nf + k * 0.3; figure(pb, tones[(i + k) % tones.length], Math.cos(a) * (r * 0.55), y + 0.3, Math.sin(a) * (r * 0.55), fh, 0.4 + (i % 3) * 0.5); }
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8, x = Math.cos(a) * (r + 0.15), z = Math.sin(a) * (r + 0.15); pb.cyl(white, 0.09, 0.09, 0.7, x, y + 0.3, z, 6); pb.add(flame, new THREE.SphereGeometry(0.08, 5, 4).scale(1, 1.7, 1), x, y + 1.08, z); }
    });
    pb.cyl(woodD, 0.25, 0.3, 13.0, 0, 0.5, 0, 10);
    pb.cyl(wood, 1.0, 1.2, 0.8, 0, 12.2, 0, 12);
    pb.done(pyr);
    const vb = new Build();
    for (let i = 0; i < 16; i++) { const v = new THREE.BoxGeometry(1.35, 0.05, 0.42); v.rotateX(0.55); v.translate(0.85, 0, 0); v.rotateY(i * Math.PI / 8); vb.add(woodD, v); }
    vb.cyl(woodD, 0.18, 0.18, 0.5, 0, -0.25, 0, 8);
    star(vb, starW, 0, 1.25, 0, 0.35);
    vb.done(vanes, false);
    // the picket fence round it
    const fb = new Build(); for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24; fb.box(wood, 0.1, 1.0, 0.04, 91 + Math.cos(a) * 6.4, 0, 28 + Math.sin(a) * 6.4, -a + Math.PI / 2); }
    const rail = new THREE.TorusGeometry(6.4, 0.05, 3, 48); rail.rotateX(Math.PI / 2); rail.translate(91, 0.8, 28); fb.add(wood, rail); fb.done(g);
  }

  // ---- the little historic Ferris wheel in the north-west: white, warm bulbs, gondolas under red and white roofs
  const wheel = new THREE.Group(); wheel.position.set(37, 7.0, 21); g.add(wheel);
  const gondolas = [];
  {
    const wb = new Build(), R = 5.6;
    for (const sz of [-1.1, 1.1]) {
      const rim = new THREE.TorusGeometry(R, 0.09, 5, 40); rim.translate(0, 0, sz); wb.add(white, rim);
      for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; strut(wb, white, V3(0, 0, sz), V3(Math.cos(a) * R, Math.sin(a) * R, sz), 0.05, 0.05, 4); }
      for (let k = 0; k < 36; k++) { const a = k * Math.PI / 18; wb.add(bulb, new THREE.SphereGeometry(0.08, 4, 3), Math.cos(a) * (R + 0.12), Math.sin(a) * (R + 0.12), sz); }
    }
    wb.done(wheel);
    const hub = new THREE.CylinderGeometry(0.3, 0.3, 2.6, 10); hub.rotateX(Math.PI / 2); wheel.add(new THREE.Mesh(hub, white));
    const sb = new Build();
    for (const sz of [-1.3, 1.3]) { strut(sb, white, V3(37 - 3.2, 0, 21 + sz), V3(37, 7.0, 21 + sz), 0.12, 0.1, 6); strut(sb, white, V3(37 + 3.2, 0, 21 + sz), V3(37, 7.0, 21 + sz), 0.12, 0.1, 6); }
    sb.box(red, 3.0, 2.2, 2.2, 37, 0, 25.5); sb.done(g);   // the ticket booth
    for (let k = 0; k < 10; k++) {
      const gb = new Build(); gb.box(white, 1.2, 0.9, 1.4, 0, -1.6, 0); gb.box(k % 2 ? red : white, 1.4, 0.12, 1.6, 0, -0.55, 0); gb.cyl(white, 0.03, 0.03, 1.0, 0, -0.6, 0, 4);
      const gg = new THREE.Group(); g.add(gg); gb.done(gg, false); gondolas.push(gg);
    }
  }

  // ---- the carousel, the two-storey carousel, the stage, the Pflaumentoffel's house, the children's corner
  const caro = new THREE.Group(); caro.position.set(79, 0, 30); g.add(caro);
  {
    const stripes = (() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 8; const c = cv.getContext('2d'); for (let k = 0; k < 16; k++) { c.fillStyle = k % 2 ? '#f2ece0' : '#b8323c'; c.fillRect(k * 4, 0, 4, 8); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }); })();
    const carousel = (bb, x, z, r, storeys) => {
      bb.cyl(woodD, r, r, 0.4, x, 0, z, 24);
      for (let s = 0; s < storeys; s++) {
        const y = 0.4 + s * 2.8;
        if (s) bb.cyl(woodD, r * 0.9, r * 0.9, 0.3, x, y - 0.3, z, 24);
        for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; bb.cyl(M.gold, 0.04, 0.04, 2.4, x + Math.cos(a) * r * 0.8, y, z + Math.sin(a) * r * 0.8, 4); bb.box(k % 3 ? white : red, 0.5, 0.7, 1.1, x + Math.cos(a) * r * 0.8, y + 0.5, z + Math.sin(a) * r * 0.8, -a); }
        bb.cyl(bulb, r * 0.82 + 0.05, r * 0.82 + 0.05, 0.08, x, y + 2.35, z, 24);
      }
      const rf = new THREE.ConeGeometry(r + 0.4, 2.0, 24); rf.translate(x, 0.4 + storeys * 2.8 + 0.9, z); bb.add(stripes, rf);
      bb.cyl(white, r + 0.4, r + 0.4, 0.4, x, 0.4 + storeys * 2.8 - 0.2, z, 24);
      star(bb, starY, x, 0.4 + storeys * 2.8 + 2.3, z, 0.4);
    };
    const cb = new Build(); carousel(cb, 0, 0, 4.0, 1); cb.done(caro);
    const eb = new Build(); carousel(eb, 15, 66, 4.6, 2);
    // the stage
    eb.box(woodD, 9, 1.1, 5.5, 60, 0, 68); eb.box(woodD, 9, 3.6, 0.3, 60, 1.1, 70.6); for (const sx of [-4.3, 4.3]) eb.box(woodD, 0.3, 3.6, 0.3, 60 + sx, 1.1, 65.5);
    const sr = new THREE.Shape([new THREE.Vector2(-3.0, 4.6), new THREE.Vector2(3.0, 4.6), new THREE.Vector2(0, 6.2)]); eb.add(shingle, new THREE.ExtrudeGeometry(sr, { depth: 9.6, bevelEnabled: false }).rotateY(Math.PI / 2).translate(55.2, 0, 68));
    // the Pflaumentoffel: the chimney-sweep boy of prunes with his top hat and ladder, on his house
    eb.box(wood, 5, 2.6, 3.4, 85, 0, 81); eb.add(shingle, new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-2.1, 2.55), new THREE.Vector2(2.1, 2.55), new THREE.Vector2(0, 4.0)]), { depth: 5.4, bevelEnabled: false }).rotateY(Math.PI / 2).translate(82.3, 0, 81));
    figure(eb, black, 85, 3.6, 81, 2.4, 0.3); eb.cyl(black, 0.2, 0.2, 0.55, 85, 5.65, 81, 8); eb.cyl(black, 0.32, 0.32, 0.05, 85, 5.65, 81, 8);
    strut(eb, woodD, V3(85.5, 3.8, 81.3), V3(86.1, 6.4, 81.3), 0.04, 0.04, 4); strut(eb, woodD, V3(85.9, 3.8, 81.3), V3(86.5, 6.4, 81.3), 0.04, 0.04, 4);
    // the children's corner: the pink Märchenhaus, the fairy-tale tower, the railway's loop
    const pink = new THREE.MeshStandardMaterial({ color: mix(P.pink || P.peach, P.text, 0.25), roughness: 0.8 });
    eb.box(pink, 6, 3.4, 4.4, 116, 0, 88); eb.add(shingle, new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-2.6, 3.35), new THREE.Vector2(2.6, 3.35), new THREE.Vector2(0, 5.4)]), { depth: 6.4, bevelEnabled: false }).rotateY(Math.PI / 2).translate(112.8, 0, 88));
    eb.box(warm, 4, 1.4, 0.05, 116, 1.0, 85.77);
    eb.cyl(pink, 1.6, 1.6, 7.5, 121, 0, 96, 12); const tc = new THREE.ConeGeometry(2.0, 3.2, 12); tc.translate(121, 9.1, 96); eb.add(shingle, tc);
    eb.box(warm, 0.8, 1.2, 0.05, 121, 4.5, 94.38);
    const loop = new THREE.TorusGeometry(1, 0.06, 3, 48); loop.rotateX(Math.PI / 2); loop.scale(7.0, 1, 4.0); loop.translate(102, 0.06, 106); eb.add(black, loop);
    const loop2 = new THREE.TorusGeometry(1, 0.06, 3, 48); loop2.rotateX(Math.PI / 2); loop2.scale(6.2, 1, 3.2); loop2.translate(102, 0.06, 106); eb.add(black, loop2);
    eb.done(g);
  }
  const train = [];
  for (let k = 0; k < 4; k++) { const tb = new Build(); tb.box(k ? [red, white, red][k - 1] : black, 1.4, 0.8, 0.8, 0, 0.1, 0); if (!k) tb.cyl(black, 0.15, 0.15, 0.6, 0.4, 0.9, 0, 6); const gg = new THREE.Group(); g.add(gg); tb.done(gg, false); train.push(gg); }

  // ---- strings of warm bulbs over the alleys
  {
    const pts = [];
    for (const [a, c] of ALLEYS) {
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      for (let s = 0; s < L; s += 12) {
        const mx = a[0] + (c[0] - a[0]) * (s + 6) / L, mz = a[1] + (c[1] - a[1]) * (s + 6) / L; if (!free(mx, mz, 0) || !inSq(mx, mz, 2)) continue;   // not through the tree or a ride
        const n = 16; for (let k = 0; k <= n; k++) { const t = k / n, ss = Math.min(L, s + 12 * t); pts.push([a[0] + (c[0] - a[0]) * ss / L, 5.0 - 0.9 * Math.sin(Math.PI * t), a[1] + (c[1] - a[1]) * ss / L]); }
      }
    }
    const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 4, 3), bulb, pts.length), m4 = new THREE.Matrix4();
    pts.forEach(([x, y, z], i) => { m4.makeTranslation(x, y, z); inst.setMatrixAt(i, m4); }); g.add(inst);
  }
  b.done(g);
  live.market = { g, pyr, vanes, lights, glows, wheel, gondolas, caro, train };
  const [cxL, czL] = [PL.reduce((s, p) => s + p[0], 0) / PL.length, PL.reduce((s, p) => s + p[1], 0) / PL.length];
  SIGHTS.striezel = { at: [O[0] + cxL * ux - czL * uz, O[1] + cxL * uz + czL * ux], h: 20, ay: 22, pts: SQ };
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
    for (const b of BRIDGE_ROADS) { const dx = Math.cos(b.ang), dz = -Math.sin(b.ang), s = (x - b.x) * dx + (z - b.z) * dz, d = Math.abs(-(x - b.x) * dz + (z - b.z) * dx); if (s > -(b.ext || 2) && s < b.len + (b.ext || 2) && d < b.w / 2) return b.hump(s); }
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
const KK_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
export function updateCity(t, ms, night, fog) {
  cityU.night.value = night; U.night.value = night; U.time.value = t;
  for (const m of STONES) m.userData.U.glow.value = 0.42 * night;   // the floodlit sandstone
  for (const m of live.lampMats) m.emissiveIntensity = 2.2 * night;
  for (const m of live.windowMats) m.emissiveIntensity = 0.9 * night * (m.userData.k || 1);
  if (live.tramNight) live.tramNight.value = night;
  if (live.kkClock) {   // the Kreuzkirche's dials: Dresden's own time from the system clock
    const [hh, mm, ss] = KK_FMT.format(new Date(ms)).split(':').map(Number), mh = (mm + ss / 60) * Math.PI / 30, hr = ((hh % 12) + mm / 60) * Math.PI / 6;
    for (const k of live.kkClock) { k.h.rotation.z = -hr; k.m.rotation.z = -mh; }
  }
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
  if (season.on) {
    const go = season.now;   // the pyramid, the wheel, the carousel and the little railway run while the market is open
    if (go) { MK.pyr.rotation.y = t * 0.25; MK.vanes.rotation.y = t * 0.6; MK.caro.rotation.y = t * 0.45; MK.wheel.rotation.z = t * 0.12; }
    const wa = MK.wheel.rotation.z;
    MK.gondolas.forEach((gd, k) => { const a = wa + k * Math.PI / 5; gd.position.set(37 + Math.cos(a) * 5.6, 7.0 + Math.sin(a) * 5.6, 21); });
    MK.train.forEach((tr, k) => { const f = (go ? t * 0.35 : 0) - k * 0.24; tr.position.set(102 + 6.6 * Math.cos(f), 0.1, 106 + 3.6 * Math.sin(f)); tr.rotation.y = Math.atan2(-3.6 * Math.cos(f), -6.6 * Math.sin(f)); });
    MK.lights.material.opacity = Math.max(0.15, night);
    for (const m of MK.glows) m.emissiveIntensity = (go ? 1 : 0.1) * (m.userData.k || 1) * (0.25 + 0.75 * night);
  }
  return { pegel: PEGEL, water: wy, market: season, steamers: st };
}
