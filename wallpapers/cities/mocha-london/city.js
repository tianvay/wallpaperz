// city.js: Westminster round the tower, built from OpenStreetMap (data © OpenStreetMap contributors, ODbL; converted by
// tools/osm/westminster.py into data/westminster.bin + .json). Everything lives in the Westminster frame WEST: origin at
// the Elizabeth Tower, turned so the palace's river front (7° east of north) runs along local -z; the river lies to +x.
// The real river edge, streets, pavements, parks, trees and every building with its roof shape come from the map; the
// Palace of Westminster gets buttresses, parapets and pinnacles, and its iconic parts (Victoria Tower, Central Tower), the
// bridges and the London Eye are built here by hand to their real dimensions.
import { THREE, mergeGeometries, P, mix, makeRng, GLSL_NOISE, scene, rad, Q } from './base.js';
import { Reflector } from './lib/Reflector.js';
import { M, boxMat, tex } from './tower.js';

const META = await (await fetch('data/westminster.json')).json();
const BIN = await (await fetch('data/westminster.bin')).arrayBuffer();

export const WEST = new THREE.Group(); WEST.rotation.y = -META.theta * rad; scene.add(WEST);
export const RIVER = { y: META.water - 0.6 };
const BRIDGE_ROADS = [];   // the road decks of the bridges, for the traffic (the map's streets stop at each bridge)
export const live = { lampMats: [], windowMats: [], eye: null, traffic: null, routes: null, boats: [], water: null, flag: null };
export const ZONE = META.whs ? META.whs.pts : null;   // the World Heritage Site's outline (Westminster frame, [x, z])
export const ZONE_HA = META.whs ? META.whs.area / 1e4 : 0;
export const PLACES = {};
export const BISHOPSGATE = {};   // the top part's outline and its storey height, for the HUD's floor outlines   // anchors for the HUD and the camera (Westminster frame)
export const STATS = { trees: META.trees.length, roadKm: Math.round(META.routes.reduce((s, r) => s + r.c.reduce((a, p, i) => i ? a + Math.hypot(p[0] - r.c[i - 1][0], p[1] - r.c[i - 1][1]) : 0, 0), 0) / 1000),
  buildings: META.buildings || 5000 };

const strip = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };
class Build {
  constructor() { this.by = new Map(); }
  add(mat, g, x = 0, y = 0, z = 0, ry = 0) { g = strip(g); if (ry) g.rotateY(ry); g.translate(x, y, z); (this.by.get(mat) || this.by.set(mat, []).get(mat)).push(g); return g; }
  box(mat, w, h, d, x, y, z, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return this.add(mat, g, x, y, z, ry); }
  cyl(mat, r0, r1, h, x, y, z, seg = 8, ry = 0) { const g = new THREE.CylinderGeometry(r1, r0, h, seg); g.translate(0, h / 2, 0); return this.add(mat, g, x, y, z, ry); }
  done(parent, cast = true) { const out = []; for (const [mat, list] of this.by) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = cast; m.receiveShadow = true; parent.add(m); out.push(m); } return out; }
}
// a tube between two points (for struts, legs, rim chords)
function strut(b, mat, a, c, r0, r1 = r0, seg = 6) {
  const d = c.clone().sub(a), len = d.length(), g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  g.translate(0, len / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z);
  b.add(mat, g);
}

// ---------------------------------------------------------------------------------------------- the map's meshes
// one material draws them all: each vertex carries an sRGB colour and a kind (ground, road, granite, facade...), and the
// shader paints the kind's pattern from the wall coordinates (metres along the wall, height)
const U = { night: { value: 0 }, facade: { value: tex('facade') }, time: { value: 0 } };
const mapMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
mapMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, U);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 ck; attribute vec2 wuv; varying vec4 vCK; varying vec2 vWU; varying vec3 vWp; varying vec3 vWn;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCK = ck; vWU = wuv * 0.125; vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * normal);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vCK; varying vec2 vWU; varying vec3 vWp; varying vec3 vWn; uniform float night, time; uniform sampler2D facade; ${GLSL_NOISE}
      float hash2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      // a soft-edged box pulse for anti-aliased patterns: 1 inside [a, b] of the cell, fading over one pixel
      float band(float f, float a, float b, float w){ return smoothstep(a - w, a + w, f) * (1.0 - smoothstep(b - w, b + w, f)); }
      float KIND; vec3 EMIT; float ROUGH;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      {
        KIND = floor(vCK.a * 255.0 + 0.5); EMIT = vec3(0.0); ROUGH = 0.85;
        vec3 base = pow(vCK.rgb, vec3(2.2));
        vec2 p = vWp.xz; vec2 q = vWU;
        float dist = length(vViewPosition);
        float n = vn(vec3(p * 0.06, vWp.y * 0.06)), n2 = vn(vec3(p * 0.7, vWp.y * 0.7 + 3.0));
        vec3 col = base * (0.9 + 0.2 * n);
        if (KIND < 0.5) {                      // ground: worn paving, larger stains
          col = base * (0.82 + 0.3 * vn(vec3(p * 0.012, 1.0))) * (0.94 + 0.1 * n2);
        } else if (KIND < 1.5) {               // asphalt
          col = base * (0.85 + 0.25 * vn(vec3(p * 0.08, 2.0))) * (0.92 + 0.12 * n2); ROUGH = 0.72;
          EMIT = vec3(1.0, 0.74, 0.45) * night * 0.07 * (0.5 + 0.8 * vn(vec3(p * 0.09, 7.0)));   // pools of street light
        } else if (KIND < 2.5) {               // paving slabs
          vec2 g = p / vec2(0.9, 0.6); vec2 fw = fwidth(g);
          float j = (1.0 - band(fract(g.x), 0.04, 0.96, fw.x) * band(fract(g.y), 0.05, 0.95, fw.y)) * (1.0 - smoothstep(0.3, 0.6, max(fw.x, fw.y)));
          col = base * (0.9 + 0.15 * n2) * (1.0 - 0.18 * j);
          EMIT = vec3(1.0, 0.78, 0.5) * night * 0.05 * (0.4 + 0.8 * vn(vec3(p * 0.12, 9.0)));
        } else if (KIND < 3.5) {               // grass: mown stripes in the parks, darker patches
          col = base * (0.75 + 0.35 * vn(vec3(p * 0.05, 4.0))) * (0.9 + 0.15 * n2); ROUGH = 0.95;
        } else if (KIND < 4.5) {               // the park lakes
          col = base * 0.8; ROUGH = 0.12;
        } else if (KIND < 6.5) {               // granite: ashlar courses of the river wall and its parapet
          vec2 g = q / vec2(1.4, 0.55); g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5; vec2 fw = fwidth(g);
          float j = (1.0 - band(fract(g.x), 0.03, 0.97, fw.x) * band(fract(g.y), 0.06, 0.94, fw.y)) * (1.0 - smoothstep(0.3, 0.6, max(fw.x, fw.y)));
          float wet = smoothstep(-4.4, -5.0, vWp.y) * (0.75 + 0.25 * vn(vec3(p * 0.3, vWp.y * 2.0)));   // below the high-water mark
          col = base * (0.85 + 0.25 * hash2(floor(g) + 3.0)) * (1.0 - 0.25 * j) * (1.0 - 0.55 * wet);
        } else if (KIND < 9.5) {
          col = base;
        } else if (KIND < 10.5 || (KIND > 14.5 && KIND < 15.5)) {   // windows: offices and flats, or a glass curtain wall
          bool glass = KIND > 14.5;
          vec2 cell = glass ? vec2(1.5, 3.7) : vec2(3.1, 3.4);
          vec2 g = q / cell, f = fract(g), id = floor(g), fw = fwidth(g);
          float aa = clamp(1.6 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
          float wx = glass ? band(f.x, 0.04, 0.96, fw.x) : band(f.x, 0.22, 0.78, fw.x);
          float wy = glass ? band(f.y, 0.06, 0.94, fw.y) : band(f.y, 0.3, 0.85, fw.y);
          float win = mix(glass ? 0.85 : 0.3, wx * wy, aa) * step(0.5, 1.0 - abs(vWn.y)) * step(0.0, id.y);
          float seed = hash2(floor(vWp.xz / 40.0));
          vec2 gc = floor(q / (cell * vec2(2.0, 1.0)));                       // blocks of rooms: still visible from afar
          float litFar = (0.08 + 0.32 * step(0.55, hash2(gc + seed * 5.0))) * (glass ? 0.6 : 1.0);
          float lit = mix(litFar, step(glass ? 0.55 : 0.62, hash2(id + seed * 17.0)), aa);
          vec3 wcol = glass ? mix(base, vec3(0.05, 0.08, 0.14), 0.55) : base * 0.35;
          col = mix(col, wcol, win * (glass ? 0.8 : 0.9));
          if (glass) ROUGH = mix(0.85, 0.2, win);
          EMIT = mix(vec3(1.0, 0.8, 0.52), vec3(0.75, 0.82, 1.0), step(0.8, hash2(id.yx + seed))) * win * lit * night * (glass ? 0.9 : 0.75);
        } else if (KIND < 11.5) {              // roofs
          col = base * (0.85 + 0.3 * vn(vec3(p * 0.15, 5.0)));
        } else if (KIND < 12.5) {              // the palace's Perpendicular Gothic panelling (the tower's facade, at the palace's scale)
          vec2 uv = q / vec2(12.8, 13.0);
          vec3 tx = texture2D(facade, uv, 1.4).rgb;
          col = base * mix(vec3(0.82), tx, 0.75) * 1.12 * (0.95 + 0.1 * n);
          vec2 g = uv * vec2(10.0, 2.0), f = fract(g), id = floor(g), fw = fwidth(g);
          float aa = clamp(1.4 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
          float win = mix(0.22, band(f.x, 0.3, 0.7, fw.x) * band(f.y, 0.12, 0.62, fw.y), aa) * step(0.5, 1.0 - abs(vWn.y));
          float lit = mix(0.3, step(0.66, hash2(id + floor(vWp.xz / 30.0))), aa);
          col *= 1.0 - 0.45 * win * aa;
          EMIT = vec3(1.0, 0.78, 0.48) * win * lit * night * 0.9;
          // floodlights from below at night, like the tower
          EMIT += base * night * 0.32 * (0.55 + 0.45 * smoothstep(30.0, 0.0, vWp.y)) * mix(vec3(0.82), tx, 0.75);
        } else if (KIND < 13.5) {              // the palace's cast-iron roofs: plates and ribs
          vec2 g = p / vec2(0.7, 1.2); vec2 fw = fwidth(g);
          float rib = (1.0 - band(fract(g.x), 0.1, 0.9, fw.x)) * (1.0 - smoothstep(0.3, 0.6, fw.x));
          col = base * (0.85 + 0.25 * n2) * (1.0 - 0.3 * rib); ROUGH = 0.5;
        } else if (KIND < 14.5) {              // carved stone without windows: pinnacles, parapets, turrets
          vec3 tx = texture2D(facade, q / vec2(6.4, 9.6), 1.6).rgb;
          col = base * mix(vec3(0.85), tx, 0.5) * 1.08 * (0.95 + 0.1 * n);
          EMIT = base * night * 0.3 * (0.6 + 0.4 * smoothstep(30.0, 0.0, vWp.y));
        } else if (KIND < 16.5) {              // pontoons
          col = base * (0.85 + 0.2 * n2);
        } else {                               // blank walls
          col = base * (0.88 + 0.2 * n);
        }
        diffuseColor.rgb = col;
      }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = ROUGH;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += EMIT;');
};
function layer(name, mat = mapMat) {
  const L = META.layers[name];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BIN, L.p, L.n * 3), 3));
  g.setAttribute('wuv', new THREE.BufferAttribute(new Int16Array(BIN, L.uv, L.n * 2), 2));
  g.setAttribute('ck', new THREE.BufferAttribute(new Uint8Array(BIN, L.c, L.n * 4), 4, true));
  g.computeVertexNormals(); g.computeBoundingSphere();
  return new THREE.Mesh(g, mat);
}
{
  const ground = layer('ground'); ground.receiveShadow = true; WEST.add(ground);
  const walls = layer('walls'); walls.receiveShadow = true; WEST.add(walls);
  const city = layer('city'); city.castShadow = city.receiveShadow = true; WEST.add(city);
  const palace = layer('palace'); palace.castShadow = palace.receiveShadow = true; WEST.add(palace);
  const piers = layer('piers'); piers.receiveShadow = true; WEST.add(piers); live.piers = piers;
}

// ---------------------------------------------------------------------------------------------- the Thames
// a mirror for the reflections, broken up by small waves and the ebb and flow; night lights draw long streaks in it
{
  const shader = {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, deep: { value: P.base.clone() },
      fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, flow: { value: 0.6 } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main(){ vUv = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 color, deep, fogColor; uniform sampler2D tDiffuse; uniform float time, fogDensity, flow; varying vec4 vUv; varying vec3 vW; ${GLSL_NOISE}
      void main(){
        vec2 p = vW.xz;
        float n1 = vn(vec3(p.x * 0.012, p.y * 0.05 - time * 0.08 * flow, time * 0.1)), n2 = vn(vec3(p.x * 0.08, p.y * 0.3 - time * 0.4 * flow, time * 0.3));
        float n3 = vn(vec3(p * 0.5, time * 0.6));
        vec2 d = vec2((n2 - 0.5) * 1.6 + (n3 - 0.5) * 0.4, n1 - 0.5) * 0.05;
        vec4 uv = vUv; uv.xy += d * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        vec3 v = normalize(cameraPosition - vW); float fres = 0.25 + 0.7 * pow(1.0 - max(v.y, 0.0), 3.0);
        vec3 c = mix(deep * (0.9 + 0.2 * n1), refl * color, fres);
        float dist = length(cameraPosition - vW); c = mix(c, fogColor, 1.0 - exp(-fogDensity * fogDensity * dist * dist));
        gl_FragColor = vec4(c, 1.0);
      }`,
  };
  // the river's triangles, laid into the reflector's own xy plane (it mirrors about its local z)
  const L = META.layers.river, src = new Float32Array(BIN, L.p, L.n * 3), pos = new Float32Array(L.n * 3);
  for (let i = 0; i < L.n; i++) { pos[i * 3] = src[i * 3]; pos[i * 3 + 1] = -src[i * 3 + 2]; pos[i * 3 + 2] = 0; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const water = new Reflector(geo, { shader, color: mix(P.text, P.lav, 0.3), textureWidth: Math.round(innerWidth * 0.5), textureHeight: Math.round(innerHeight * 0.5), clipBias: 0.003, multisample: 0 });
  water.rotation.x = -Math.PI / 2; water.position.y = META.water; WEST.add(water); live.water = water;
}

// ---------------------------------------------------------------------------------------------- Westminster Bridge
// Thomas Page's bridge of 1862, Gothic detail by Charles Barry: seven semi-elliptical spans (94½, 104½, 115, 120, 115,
// 104½, 94½ ft) on granite piers with pointed cutwaters, each span carried by fifteen iron ribs; the outer ribs show open
// Gothic spandrels; a cast-iron parapet pierced by trefoils; half-octagonal pilasters over the piers carry the triple
// lamp standards. Painted green, the colour of the Commons benches. 250 m long, 26 m wide. Laid on its line in the map.
const WB = META.westminsterBridge;
export const BRIDGE = { w: 26, L: WB.len + 6 };
const bridgeG = new THREE.Group(); bridgeG.rotation.y = WB.ang;
bridgeG.position.set(WB.x - Math.cos(WB.ang) * 3, 0, WB.z + Math.sin(WB.ang) * 3); WEST.add(bridgeG);
PLACES.bridge = new THREE.Vector3(WB.x + Math.cos(WB.ang) * WB.len / 2, 2, WB.z - Math.sin(WB.ang) * WB.len / 2);
const bridgeGreen = mix(P.green, P.teal, 0.25).lerp(P.s1, 0.45);
{
  const L = BRIDGE.L, W2 = BRIDGE.w / 2, b = new Build();
  const green = boxMat({ color: bridgeGreen, rough: 0.5, metal: 0.4, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.maroon, P.peach, 0.35).lerp(P.s0, 0.4) });
  const granite = boxMat({ map: tex('ashlar'), tile: [3.2, 3.2], color: mix(P.o2, P.text, 0.35).lerp(P.lav, 0.08), bump: 0.02 });
  const WATER = META.water, SPRING = WATER + 0.4, CROWN = -0.35, DECK = 0.28;   // the arches' crown: high enough for a river boat at high water
  const FT = 0.3048, spansFt = [94.5, 104.5, 115, 120, 115, 104.5, 94.5], PIER = 5.2, ABUT = 3;
  const k = (L - 2 * ABUT - 6 * PIER) / (spansFt.reduce((a, s) => a + s, 0) * FT);   // the real proportions, fitted to the river's width here
  const spans = []; let x = ABUT;
  spansFt.forEach((s, i) => { const w = s * FT * k; spans.push({ x0: x, x1: x + w }); x += w + (i < 6 ? PIER : 0); });
  const piersX = [ABUT / 2 - 1, ...spans.slice(0, 6).map((s) => s.x1 + PIER / 2), L - ABUT / 2 + 1];
  BRIDGE.piersX = piersX;
  const ribShape = (x0, x1, deep) => {
    const a = (x1 - x0) / 2, cx = (x0 + x1) / 2, rise = CROWN - SPRING - deep * 0.55, s = new THREE.Shape(), N = 40;
    const inner = [], outer = [];
    for (let i = 0; i <= N; i++) {
      const u = -1 + 2 * i / N, h = rise * Math.sqrt(Math.max(0, 1 - u * u)), d = deep * (0.55 + 0.45 * u * u);
      inner.push([cx + a * u, SPRING + h]); outer.push([cx + a * u, SPRING + h + d]);
    }
    s.moveTo(...inner[0]); for (const p of inner) s.lineTo(...p); for (const p of outer.reverse()) s.lineTo(...p); s.closePath();
    return { s, a, cx, rise };
  };
  for (const sp of spans) {
    for (let r = 0; r < 15; r++) {
      const outerRib = r === 0 || r === 14, z = -W2 + 0.55 + r * (BRIDGE.w - 1.1) / 14;
      const { s } = ribShape(sp.x0, sp.x1, outerRib ? 1.15 : 0.85);
      const g = new THREE.ExtrudeGeometry(s, { depth: outerRib ? 0.5 : 0.3, bevelEnabled: false, curveSegments: 4 }); g.translate(0, 0, z - (outerRib ? 0.25 : 0.15));
      b.add(green, g);
    }
    const { a, cx, rise } = ribShape(sp.x0, sp.x1, 1.15);
    for (const sz of [-1, 1]) {
      const zf = sz * (W2 - 0.55);
      for (let px = sp.x0 + 1.4; px < sp.x1 - 0.6; px += 1.6) {
        const u = (px - cx) / a, top = SPRING + rise * Math.sqrt(Math.max(0, 1 - u * u)) + 1.15 * (0.55 + 0.45 * u * u), hgt = CROWN - 0.15 - top;
        if (hgt < 0.25) continue;
        b.box(green, 0.14, hgt, 0.2, px, top, zf);
        const mid = px + 0.8, um = (mid - cx) / a, topm = SPRING + rise * Math.sqrt(Math.max(0, 1 - um * um)) + 1.15 * (0.55 + 0.45 * um * um), hm = CROWN - 0.15 - topm;
        if (hm > 0.55 && mid < sp.x1 - 0.8) { const rr = Math.min(0.62, hm * 0.42), ring = new THREE.TorusGeometry(rr, 0.065, 4, 18); b.add(green, ring, mid, topm + hm / 2, zf); }
      }
    }
  }
  const cut = new THREE.Shape(), hw = PIER / 2, hl = W2 + 0.6;
  cut.moveTo(-hw, -hl); cut.lineTo(0, -hl - 3.2); cut.lineTo(hw, -hl); cut.lineTo(hw, hl); cut.lineTo(0, hl + 3.2); cut.lineTo(-hw, hl); cut.closePath();
  for (const px of piersX.slice(1, 7)) {
    const pg = new THREE.ExtrudeGeometry(cut, { depth: SPRING + 0.9 - (WATER - 4.6), bevelEnabled: false }); pg.rotateX(-Math.PI / 2); pg.translate(px, WATER - 4.6, 0);
    b.add(granite, pg);
    for (const sz of [-1, 1]) {
      const capG = new THREE.ConeGeometry(hw * 1.06, 1.6, 4, 1); capG.rotateY(Math.PI / 4); capG.scale(1, 1, 1.15); capG.translate(px, SPRING + 0.9 + 0.8, sz * (hl + 1.2));
      b.add(granite, capG);
    }
    b.box(granite, PIER - 0.6, CROWN - SPRING - 0.9, BRIDGE.w - 1.6, px, SPRING + 0.9, 0);
  }
  for (const px of [ABUT / 2, L - ABUT / 2]) b.box(granite, ABUT + 2, DECK - WATER + 4.6, BRIDGE.w + 1.4, px, WATER - 4.6, 0);
  for (const sz of [-1, 1]) {
    b.box(green, L, DECK - CROWN + 0.02, 0.5, L / 2, CROWN, sz * (W2 - 0.3));
    b.box(green, L, 0.16, 0.7, L / 2, CROWN + 0.3, sz * (W2 - 0.25));
    b.box(green, L, 0.2, 0.8, L / 2, DECK - 0.12, sz * (W2 - 0.2));
  }
  b.box(M.dark, L, DECK - CROWN - 0.1, BRIDGE.w - 1.2, L / 2, CROWN + 0.1, 0);
  const asphalt = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.5), roughness: 0.85 });
  const paving = boxMat({ color: mix(P.o1, P.text, 0.25), rough: 0.9, bump: 0 });
  b.box(asphalt, L, 0.04, 16.4, L / 2, DECK, 0);
  for (const sz of [-1, 1]) { b.box(paving, L, 0.18, W2 - 8.2 - 0.25, L / 2, DECK, sz * (8.2 + (W2 - 8.2 - 0.25) / 2)); b.box(paving, L, 0.24, 0.3, L / 2, DECK, sz * 8.2); }
  // the parapet: a cast-iron band pierced by trefoils (a cut-out texture), rails above and below
  {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128); g.globalCompositeOperation = 'destination-out';
    for (const ox of [64, 192]) {
      g.beginPath(); g.rect(ox - 22, 52, 44, 58); g.fill();
      for (const [dx, dy, r] of [[0, 34, 14], [-13, 48, 12], [13, 48, 12]]) { g.beginPath(); g.arc(ox + dx, dy, r, 0, 7); g.fill(); }
      const qx = ox + 64 > 256 ? 0 : ox + 64;
      for (const [dx, dy] of [[0, -9], [0, 9], [-9, 0], [9, 0]]) { g.beginPath(); g.arc(qx + dx, 46 + dy, 7, 0, 7); g.fill(); }
    }
    const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.repeat.set(L / 2.4, 1); t.anisotropy = 8;
    const par = new THREE.MeshStandardMaterial({ color: bridgeGreen, roughness: 0.5, metalness: 0.4, alphaMap: t, alphaTest: 0.5, side: THREE.DoubleSide });
    for (const sz of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.95), par); pl.position.set(L / 2, DECK + 0.18 + 0.475 + 0.12, sz * (W2 - 0.3)); pl.castShadow = true; bridgeG.add(pl);
      b.box(green, L, 0.12, 0.3, L / 2, DECK + 0.18, sz * (W2 - 0.3));
      b.box(green, L, 0.12, 0.34, L / 2, DECK + 0.18 + 1.07, sz * (W2 - 0.3));
    }
  }
  const lampMat = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.text, 0.5), emissive: mix(P.yellow, P.peach, 0.3), emissiveIntensity: 0, roughness: 0.3 });
  live.lampMats.push(lampMat);
  const lantern = (lx, ly, lz) => {
    b.add(lampMat, new THREE.CylinderGeometry(0.3, 0.2, 0.62, 6), lx, ly, lz);
    b.add(green, new THREE.ConeGeometry(0.36, 0.34, 6), lx, ly + 0.48, lz);
    b.add(green, new THREE.SphereGeometry(0.07, 6, 4), lx, ly + 0.7, lz);
  };
  for (const px of piersX) for (const sz of [-1, 1]) {
    const zf = sz * (W2 + 0.15), base = px === piersX[0] || px === piersX[7] ? DECK - 2 : SPRING + 1.7;
    const pil = new THREE.CylinderGeometry(1.05, 1.05, DECK + 1.6 - base, 8, 1, false, 0, Math.PI); pil.rotateY(sz > 0 ? Math.PI / 2 : -Math.PI / 2);
    pil.translate(0, (DECK + 1.6 - base) / 2, 0); b.add(green, pil, px, base, zf - sz * 0.05);
    b.box(green, 2.5, 0.22, 1.5, px, DECK + 1.6, zf - sz * 0.25);
    const post = new THREE.CylinderGeometry(0.12, 0.2, 4.2, 8); post.translate(0, 2.1, 0); b.add(green, post, px, DECK + 1.82, zf - sz * 0.25);
    b.add(green, new THREE.CylinderGeometry(0.34, 0.4, 0.5, 8), px, DECK + 2.07, zf - sz * 0.25);
    b.add(green, new THREE.BoxGeometry(1.9, 0.1, 0.1), px, DECK + 5.4, zf - sz * 0.25);
    for (const dx of [-0.95, 0.95]) lantern(px + dx, DECK + 5.05, zf - sz * 0.25);
    lantern(px, DECK + 6.4, zf - sz * 0.25);
  }
  b.done(bridgeG);
}

// ---------------------------------------------------------------------------------------------- the other bridges
// from Battersea to Tower Bridge, each on its line in the map: Lambeth's five red steel arches, the Hungerford railway
// bridge between the white masts of the Golden Jubilee footbridges, Waterloo's concrete spans, and the rest simply
{
  const b = new Build(), stone = boxMat({ map: tex('ashlar'), tile: [3.2, 3.2], color: mix(P.o1, P.text, 0.3), rough: 0.9, bump: 0.02 });
  const red = boxMat({ color: mix(P.red, P.maroon, 0.4).lerp(P.s1, 0.35), rough: 0.5, metal: 0.3, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.maroon, P.peach, 0.35).lerp(P.s0, 0.4) });
  const white = boxMat({ color: mix(P.text, P.o2, 0.2), rough: 0.4, metal: 0.3, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.peach, 0.3) });
  const steel = boxMat({ color: mix(P.s1, P.o0, 0.5), rough: 0.6, metal: 0.5, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.maroon, P.peach, 0.35).lerp(P.s0, 0.4) });
  const concrete = boxMat({ color: mix(P.o0, P.o2, 0.5), rough: 0.95, bump: 0, tile: [1, 1], pat: 'concrete' });
  const WATER = META.water, done = new Set();
  for (const br of META.bridges) {
    if (br.k === 'westminster' || br.k === 'towerbridge' || br.len < 100 || /Pier/.test(br.name)) continue;
    const key = br.name + Math.round(br.x / 60) + Math.round(br.z / 60); if (done.has(key)) continue; done.add(key);
    const g = new THREE.Group(); g.position.set(br.x, 0, br.z); g.rotation.y = br.ang; WEST.add(g);
    const L = br.len, kind = br.k;
    const W = { lambeth: 18, jubilee: 4.7, rail: 14, waterloo: 25, road: 20 }[kind] || 20;
    const nSpan = { lambeth: 5, jubilee: 6, rail: 9, waterloo: 5, road: 5 }[kind] || 5;
    const mat = kind === 'lambeth' ? red : kind === 'waterloo' ? concrete : kind === 'jubilee' ? white : kind === 'rail' ? steel : stone;
    const deckY = kind === 'jubilee' ? 2.2 : kind === 'rail' ? 1.8 : kind === 'waterloo' ? 1.4 : 0.4, thick = kind === 'waterloo' ? 2.4 : 1.4;
    if (kind !== 'jubilee' && kind !== 'rail') BRIDGE_ROADS.push({ x: br.x, z: br.z, ang: br.ang, len: L, y: deckY, w: W });
    const bb = new Build();
    bb.box(mat, L + 8, thick, W, L / 2, deckY - thick, 0);
    bb.box(M.dark, L + 8, 0.06, W - 1, L / 2, deckY, 0);
    for (const sz of [-1, 1]) bb.box(mat, L + 8, 1.1, 0.35, L / 2, deckY, sz * (W / 2 - 0.2));
    for (let i = 1; i < nSpan; i++) {   // piers
      const px = L * i / nSpan;
      if (kind === 'jubilee') continue;
      bb.box(kind === 'rail' ? stone : mat === red ? stone : mat, 4, deckY - thick - (WATER - 4), W + 2, px, WATER - 4, 0);
      for (const sz of [-1, 1]) { const c = new THREE.ConeGeometry(2.6, 3, 4); c.rotateY(Math.PI / 4); c.scale(0.8, 1, 1.2); bb.add(stone, c, px, WATER + 2, sz * (W / 2 + 1.5)); }
    }
    if (kind === 'lambeth' || kind === 'road') {   // arched ribs on both faces
      for (let i = 0; i < nSpan; i++) {
        const x0 = L * i / nSpan + 2, x1 = L * (i + 1) / nSpan - 2, s = new THREE.Shape(), N = 24, rise = deckY - thick - WATER - 1.2;
        for (let j = 0; j <= N; j++) { const u = j / N, xx = x0 + (x1 - x0) * u; const yy = WATER + 1.2 + rise * Math.sin(Math.PI * u); j ? s.lineTo(xx, yy) : s.moveTo(xx, yy); }
        s.lineTo(x1, deckY - thick); s.lineTo(x0, deckY - thick); s.closePath();
        for (const sz of [-1, 1]) { const eg = new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false, curveSegments: 4 }); eg.translate(0, 0, sz * (W / 2 - 0.4) - 0.3); bb.add(mat, eg); }
      }
    }
    if (kind === 'rail') {   // the lattice girders of the Hungerford bridge
      for (const sz of [-1, 1]) {
        bb.box(steel, L + 8, 0.5, 0.5, L / 2, deckY + 4.2, sz * (W / 2 - 0.3));
        for (let x = 0; x < L; x += 4) strut(bb, steel, new THREE.Vector3(x, deckY, sz * (W / 2 - 0.3)), new THREE.Vector3(x + 4, deckY + 4.3, sz * (W / 2 - 0.3)), 0.15);
      }
    }
    if (kind === 'jubilee') {   // raking white masts with fans of stays
      for (let i = 1; i < 7; i++) {
        const px = L * i / 7, top = new THREE.Vector3(px - 4, 26, (br.z > -680 ? -1 : 1) * 3);
        strut(bb, white, new THREE.Vector3(px, WATER - 2, (br.z > -680 ? -1 : 1) * 3.5), top, 0.45, 0.2);
        for (const dx of [-24, -16, -8, 8, 16, 24]) strut(bb, steel, top, new THREE.Vector3(px + dx, deckY, (br.z > -680 ? 1 : -1) * 2.2), 0.05);
      }
    }
    bb.done(g, Math.hypot(br.x, br.z) < 900);
  }
}

// ---------------------------------------------------------------------------------------------- the embankment lamps
// the "dolphin" lamp standards of the Victoria Embankment: a cast-iron post with a glass globe, every 14 m along the wall
{
  const N = META.lamps.length, post = new THREE.CylinderGeometry(0.1, 0.18, 4, 6); post.translate(0, 2, 0);
  const posts = new THREE.InstancedMesh(post, M.iron, N);
  const globeMat = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.text, 0.5), emissive: mix(P.yellow, P.peach, 0.25), emissiveIntensity: 0 });
  live.lampMats.push(globeMat);
  const globes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 10, 8), globeMat, N);
  const m4 = new THREE.Matrix4();
  META.lamps.forEach(([x, z], i) => { m4.makeTranslation(x, 1.1, z); posts.setMatrixAt(i, m4); m4.makeTranslation(x, 5.35, z); globes.setMatrixAt(i, m4); });
  WEST.add(posts, globes);
}

// ---------------------------------------------------------------------------------------------- trees
// every tree in the map (London's plane trees), and parks filled where none are mapped; the near ones cast shadows
{
  const leaf = new THREE.MeshStandardMaterial({ color: mix(P.green, P.s0, 0.62), roughness: 1, flatShading: true });
  const trunkM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.o0, 0.3), roughness: 1 });
  leaf.onBeforeCompile = (sh) => {   // winter: London's planes stand mostly bare; thin the crowns from December to March
    sh.uniforms.bare = live.bareU = { value: 0 };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float bare;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.11, 0.12), bare * 0.55);');
  };
  const near = [], far = [];
  for (const t of META.trees) (Math.hypot(t[0], t[1]) < 320 ? near : far).push(t);
  const crown1 = new THREE.IcosahedronGeometry(1, 1), crown0 = new THREE.IcosahedronGeometry(1, 0), trunk = new THREE.CylinderGeometry(0.22, 0.32, 1, 5); trunk.translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), rng = makeRng(31);
  for (const [list, crown, cast] of [[near, crown1, true], [far, crown0, false]]) {
    const cr = new THREE.InstancedMesh(crown, leaf, list.length), tr = new THREE.InstancedMesh(trunk, trunkM, list.length);
    list.forEach(([x, z, k], i) => {
      const h = 13 * k, r = 4.6 * k;
      q.setFromAxisAngle(s.set(0, 1, 0), rng() * 6); m4.compose(p.set(x, h * 0.62, z), q, s.set(r, r * 1.15, r)); cr.setMatrixAt(i, m4);
      m4.compose(p.set(x, 0, z), q, s.set(k, h * 0.55, k)); tr.setMatrixAt(i, m4);
    });
    cr.castShadow = tr.castShadow = cast; cr.receiveShadow = true; WEST.add(cr, tr);
  }
}

// ---------------------------------------------------------------------------------------------- the city beyond the map
// blocks with lit windows where the map has none of its tall buildings (never in the river or a park)
const cityU = { night: { value: 0 } };
const cityMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.1 });
cityMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, cityU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN; varying float vSeed;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vSeed = instanceMatrix[3].x * 0.013 + instanceMatrix[3].z * 0.007;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vN; varying float vSeed; uniform float night; ${GLSL_NOISE}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 g = vec2(abs(vN.x) > abs(vN.z) ? vW.z : vW.x, vW.y) / vec2(3.2, 3.4);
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
  const F = META.filler, box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  const inst = new THREE.InstancedMesh(box, cityMat, F.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), rng = makeRng(21);
  F.forEach(([x, z, w, d, h, ry], k) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, h, d)); inst.setMatrixAt(k, m4);
    c.copy(mix(P.s1, P.o0, rng() * 0.6)).lerp(P.peach, rng() * 0.1); inst.setColorAt(k, c);
  });
  inst.receiveShadow = true; WEST.add(inst);
  // the Shard's red beacon (its building comes from the map)
  const red = new THREE.Mesh(new THREE.SphereGeometry(2.5, 8, 6), new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0 }));
  const SH = (META.landmarks || {})['The Shard'];
  if (SH) { red.position.set(SH.x, (SH.h || 306) + 2, SH.z); WEST.add(red); } else { red.position.set(2630, 308, -420); scene.add(red); }
  live.shardLight = red;
  // 22 Bishopsgate, the City's tallest tower (278 m, PLP Architecture, 2020). Its body comes from the map; on floors 58–61
  // a glass skin that follows the real outline 0.3 m out shows Gordon Ramsay's restaurants (Lucky Cat, Restaurant
  // Gordon Ramsay High, the bar and the academy): tall panes, slab edges, warm light inside after dark
  const BG = (META.landmarks || {})['22 Bishopsgate Tower'];
  if (BG && BG.pts) {
    const h = BG.h || 278, fl = h / ((BG.levels || 62) + 1.5), y0 = (BG.shoulder || fl * 57.6) + 0.4, y1 = h - 0.6;   // floors 58–61, above the 260 m shoulder
    PLACES.bishopsgate = new THREE.Vector3(BG.x, fl * 60, BG.z);
    BISHOPSGATE.pts = BG.pts; BISHOPSGATE.outline = BG.outline || BG.pts; BISHOPSGATE.h = h; BISHOPSGATE.fl = fl; BISHOPSGATE.shoulder = BG.shoulder || 0;
    BISHOPSGATE.crown = [y0, y1];   // four storeys up here: 58M, 59, 60, 61 (Time Out: the Ramsay floors)
    // one tile = 6 m wide, two storeys high
    const tile = (lit) => {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512; const g = cv.getContext('2d');
      const rnd = mulberry(lit ? 11 : 12);
      g.fillStyle = lit ? '#000' : '#4a5577'; g.fillRect(0, 0, 512, 512);
      for (let s = 0; s < 2; s++) for (let p = 0; p < 4; p++) {
        const x = p * 128 + 5, y = s * 256 + 22, w = 118, hh = 228;
        if (lit) {
          const on = rnd() < 0.85, warm = 0.55 + 0.45 * rnd();
          if (on) { const gr = g.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, `rgba(255,${190 + 40 * warm | 0},${120 + 60 * warm | 0},0.55)`); gr.addColorStop(1, `rgba(255,${170 + 50 * warm | 0},${100 + 50 * warm | 0},1)`); g.fillStyle = gr; g.fillRect(x, y, w, hh); }
          // tables and people against the light, the odd pendant lamp
          g.fillStyle = 'rgba(0,0,0,0.55)'; for (let k = 0; k < 3; k++) { const px = x + 10 + rnd() * (w - 30); g.fillRect(px, y + hh - 70 + rnd() * 20, 14 + rnd() * 16, 70); }
          g.fillStyle = 'rgba(255,240,200,1)'; for (let k = 0; k < 2; k++) g.fillRect(x + 15 + rnd() * (w - 30), y + 28, 6, 6);
        } else {
          const gr = g.createLinearGradient(x, y, x + w, y + hh); gr.addColorStop(0, '#a3b2d4'); gr.addColorStop(0.5, '#7584ab'); gr.addColorStop(1, '#93a3c8');
          g.fillStyle = gr; g.fillRect(x, y, w, hh);
        }
      }
      if (!lit) { g.fillStyle = '#c9cfe0'; for (let s = 0; s < 2; s++) g.fillRect(0, s * 256, 512, 7); g.fillStyle = '#8b93ad'; for (let p = 0; p <= 4; p++) g.fillRect(p * 128 - 3, 0, 6, 512); }
      const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    const skinMat = new THREE.MeshStandardMaterial({ map: tile(false), emissiveMap: tile(true), emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, roughness: 0.22, metalness: 0.35 });
    live.crown = skinMat;   // lit a little by day too: people at lunch up there
    const pts = BG.pts, n = pts.length, cx = pts.reduce((a, p) => a + p[0], 0) / n, cz = pts.reduce((a, p) => a + p[1], 0) / n;
    const pos = [], uv = [], nor = []; let run = 0;
    const off = (i) => {   // the outline pushed 0.3 m out, along the bisector of its two edges
      const [px, pz] = pts[(i - 1 + n) % n], [x, z] = pts[i], [nx, nz] = pts[(i + 1) % n];
      const e1 = [x - px, z - pz], e2 = [nx - x, nz - z], l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
      let ox = e1[1] / l1 + e2[1] / l2, oz = -e1[0] / l1 - e2[0] / l2; const lo = Math.hypot(ox, oz) || 1; ox /= lo; oz /= lo;
      if (ox * (x - cx) + oz * (z - cz) < 0) { ox = -ox; oz = -oz; }
      return [x + ox * 0.3, z + oz * 0.3];
    };
    const O = pts.map((_, i) => off(i)), V = 2;   // the tile holds two storeys: four in the crown
    for (let i = 0; i < n; i++) {
      const [ax, az] = O[i], [bx, bz] = O[(i + 1) % n], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      let ox = (bz - az) / L, oz = -(bx - ax) / L; if (ox * ((ax + bx) / 2 - cx) + oz * ((az + bz) / 2 - cz) < 0) { ox = -ox; oz = -oz; }
      const u0 = run / 6, u1 = (run + L) / 6; run += L;
      const A = [ax, y0, az], B = [bx, y0, bz], C = [bx, y1, bz], D = [ax, y1, az];
      const flip = (-(bz - az)) * ox + (bx - ax) * oz <= 0;   // wind each quad so it faces out
      const tri = flip ? [[A, u0, 0], [C, u1, V], [B, u1, 0], [A, u0, 0], [D, u0, V], [C, u1, V]] : [[A, u0, 0], [B, u1, 0], [C, u1, V], [A, u0, 0], [C, u1, V], [D, u0, V]];
      for (const [p, u, v] of tri) { pos.push(...p); uv.push(u, v); nor.push(ox, 0, oz); }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); sg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const skin = new THREE.Mesh(sg, skinMat); skin.castShadow = false; WEST.add(skin);
    // a roof terrace rail and the cap of the tower, so the top reads as an edge and not a cut
    const rail = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(O.map(([x, z]) => new THREE.Vector3(x, h + 1.1, z))), new THREE.LineBasicMaterial({ color: mix(P.text, P.peach, 0.3), transparent: true, opacity: 0.8 }));
    WEST.add(rail);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0 }));
    beacon.position.set(cx, h + 2.5, cz); WEST.add(beacon); live.bgBeacon = beacon;
  }
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------------------------------------- Victoria Tower
// the palace's south tower, 98.5 m to the base of its flagstaff (Barry, 1843–1860): a square of about 24 m with octagonal
// turrets at the corners, the Sovereign's Entrance arch at its foot, the tall belfry-like windows of the archive floors
// above, an openwork parapet, a low iron roof, and the flagstaff on top: the Union Flag flies every day since 2010
{
  const V = META.victoriaTower, g = new THREE.Group(); g.position.set(V.x, 0, V.z); WEST.add(g);
  const b = new Build(), S = Math.min(V.w, V.l), H = 77, h2 = S / 2;
  PLACES.victoria = new THREE.Vector3(V.x, 60, V.z);
  b.box(M.stone, S - 1.2, H, S - 1.2, 0, 0, 0);
  for (const y of [15, 33, 52, 74]) b.box(M.ashlar, S - 0.6, 0.8, S - 0.6, 0, y, 0);           // string courses
  // the Sovereign's Entrance: a deep pointed arch on the south and west faces
  const arch = new THREE.Shape(); arch.moveTo(-4, 0); arch.lineTo(-4, 9); arch.quadraticCurveTo(-4, 13.5, 0, 15); arch.quadraticCurveTo(4, 13.5, 4, 9); arch.lineTo(4, 0); arch.closePath();
  const archG = new THREE.ShapeGeometry(arch, 8);
  const mould = new THREE.Shape(); mould.moveTo(-5.2, 0); mould.lineTo(-5.2, 9.2); mould.quadraticCurveTo(-5.2, 14.6, 0, 16.4); mould.quadraticCurveTo(5.2, 14.6, 5.2, 9.2); mould.lineTo(5.2, 0); mould.lineTo(4, 0); mould.lineTo(4, 9); mould.quadraticCurveTo(4, 13.5, 0, 15); mould.quadraticCurveTo(-4, 13.5, -4, 9); mould.lineTo(-4, 0); mould.closePath();
  const mouldG = new THREE.ExtrudeGeometry(mould, { depth: 0.6, bevelEnabled: false, curveSegments: 8 });
  for (const ry of [0, -Math.PI / 2]) {   // +z face (south) and -x face (west)
    const a = archG.clone(); a.translate(0, 0, h2 - 0.6 + 0.04); a.rotateY(ry); b.add(M.dark, a);
    const m = mouldG.clone(); m.translate(0, 0, h2 - 0.6); m.rotateY(ry); b.add(M.ashlar, m);
  }
  // the archive floors' tall windows, three per face in two tiers
  for (let f = 0; f < 4; f++) {
    const ry = f * Math.PI / 2;
    for (const [y0, hh] of [[36, 13], [56, 15]]) for (const dx of [-5.2, 0, 5.2]) {
      const w = new THREE.Shape(); w.moveTo(-1.4, 0); w.lineTo(-1.4, hh - 2.2); w.quadraticCurveTo(-1.4, hh - 0.6, 0, hh); w.quadraticCurveTo(1.4, hh - 0.6, 1.4, hh - 2.2); w.lineTo(1.4, 0); w.closePath();
      const wg = new THREE.ShapeGeometry(w, 6); wg.translate(dx, y0, h2 - 0.6 + 0.05); wg.rotateY(ry); b.add(M.window, wg);
      const mullion = new THREE.BoxGeometry(0.2, hh - 1.6, 0.2); mullion.translate(dx, y0 + (hh - 1.6) / 2, h2 - 0.6 + 0.1); mullion.rotateY(ry); b.add(M.ashlar, mullion);
    }
  }
  // octagonal corner turrets, carried above the parapet and capped with pinnacles
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = sx * (h2 - 1.6), z = sz * (h2 - 1.6);
    b.cyl(M.stone, 2.6, 2.6, 90, x, 0, z, 8);
    b.cyl(M.ashlar, 2.9, 2.9, 1, x, 89.5, z, 8);
    const c = new THREE.ConeGeometry(2.4, 8, 8); c.translate(0, 94.5, 0); b.add(M.stone, c, x, 0, z);
    b.add(M.gold, new THREE.SphereGeometry(0.45, 8, 6), x, 98.8, z);
  }
  // the openwork parapet with small pinnacles between the turrets
  for (let f = 0; f < 4; f++) {
    const ry = f * Math.PI / 2;
    const par = new THREE.BoxGeometry(S - 6, 2.4, 0.7); par.translate(0, H + 1.2, h2 - 0.9); par.rotateY(ry); b.add(M.ashlar, par);
    for (let k = -3; k <= 3; k++) { const pn = new THREE.ConeGeometry(0.45, 3.2, 4); pn.translate(k * 2.6, H + 4, h2 - 0.9); pn.rotateY(ry); b.add(M.ashlar, pn); }
  }
  // the low iron roof and the flagstaff
  const roofG = new THREE.ConeGeometry((S - 3) / Math.SQRT2, 9, 4); roofG.rotateY(Math.PI / 4); roofG.translate(0, H + 4.5, 0); b.add(M.roof, roofG);
  b.cyl(M.iron, 0.55, 0.22, 34, 0, H + 8, 0, 8);
  b.add(M.gold, new THREE.SphereGeometry(0.6, 8, 6), 0, H + 42.4, 0);
  b.done(g);
  // the Union Flag (11 × 5.5 m), waving
  const cv = document.createElement('canvas'); cv.width = 240; cv.height = 120; const x2 = cv.getContext('2d');
  const blue = '#' + mix(P.blue, P.base, 0.55).getHexString(), redC = '#' + mix(P.red, P.maroon, 0.3).getHexString(), whiteC = '#' + P.text.getHexString();
  x2.fillStyle = blue; x2.fillRect(0, 0, 240, 120);
  x2.strokeStyle = whiteC; x2.lineWidth = 24; x2.beginPath(); x2.moveTo(0, 0); x2.lineTo(240, 120); x2.moveTo(240, 0); x2.lineTo(0, 120); x2.stroke();
  x2.strokeStyle = redC; x2.lineWidth = 8; x2.beginPath(); x2.moveTo(0, 0); x2.lineTo(240, 120); x2.moveTo(240, 0); x2.lineTo(0, 120); x2.stroke();
  x2.fillStyle = whiteC; x2.fillRect(100, 0, 40, 120); x2.fillRect(0, 40, 240, 40);
  x2.fillStyle = redC; x2.fillRect(108, 0, 24, 120); x2.fillRect(0, 48, 240, 24);
  const ft = new THREE.CanvasTexture(cv); ft.colorSpace = THREE.SRGBColorSpace;
  const fg = new THREE.PlaneGeometry(11, 5.5, 24, 6); fg.translate(5.5, 0, 0);
  const flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: ft, side: THREE.DoubleSide, roughness: 0.8 }));
  flag.position.set(0.3, H + 38.6, 0); flag.castShadow = true; g.add(flag);
  live.flag = { mesh: flag, base: Float32Array.from(fg.attributes.position.array) };
}

// ---------------------------------------------------------------------------------------------- the Central Tower
// the octagon over the Central Lobby, Barry's ventilation tower: a lantern of tall traceried windows and a stone spire, 91 m
{
  const C = META.centralTower, b = new Build(), R = 8.2, y0 = 24.5;
  PLACES.central = new THREE.Vector3(C.x, 60, C.z);
  b.cyl(M.stone, R, R, 34, C.x, y0, C.z, 8, Math.PI / 8);
  b.cyl(M.ashlar, R + 0.5, R + 0.5, 1.0, C.x, y0 + 34, C.z, 8, Math.PI / 8);
  for (let f = 0; f < 8; f++) {   // a tall window in each face
    const a = f * Math.PI / 4, ap = R * Math.cos(Math.PI / 8) + 0.04;
    const w = new THREE.Shape(); w.moveTo(-1.5, 0); w.lineTo(-1.5, 14); w.quadraticCurveTo(-1.5, 16.4, 0, 17.4); w.quadraticCurveTo(1.5, 16.4, 1.5, 14); w.lineTo(1.5, 0); w.closePath();
    const wg = new THREE.ShapeGeometry(w, 6); wg.translate(0, y0 + 10, ap); wg.rotateY(a); wg.translate(C.x, 0, C.z); b.add(M.window, wg);
    const mu = new THREE.BoxGeometry(0.18, 16, 0.2); mu.translate(0, y0 + 18, ap + 0.06); mu.rotateY(a); mu.translate(C.x, 0, C.z); b.add(M.ashlar, mu);
    // pinnacles at the corners of the octagon
    const ca = a + Math.PI / 8, cx = C.x + Math.sin(ca) * (R + 0.2), cz = C.z + Math.cos(ca) * (R + 0.2);
    b.cyl(M.ashlar, 0.6, 0.6, 6, cx, y0 + 31, cz, 6);
    const pn = new THREE.ConeGeometry(0.7, 6, 6); pn.translate(0, y0 + 40, 0); b.add(M.ashlar, pn, cx, 0, cz);
  }
  // the spire with crockets up its ribs and a gilt finial
  const sp = new THREE.CylinderGeometry(0.25, R * 0.78, 32, 8); sp.rotateY(Math.PI / 8); sp.translate(0, y0 + 35 + 16, 0); b.add(M.stone, sp, C.x, 0, C.z);
  for (let f = 0; f < 8; f++) for (let k = 1; k < 7; k++) {
    const t = k / 7, rr = R * 0.78 * (1 - t) + 0.25 * t, a = f * Math.PI / 4 + Math.PI / 8;
    b.add(M.ashlar, new THREE.ConeGeometry(0.35, 1.0, 4), C.x + Math.sin(a) * rr, y0 + 35 + 32 * t, C.z + Math.cos(a) * rr);
  }
  b.add(M.gold, new THREE.SphereGeometry(0.5, 8, 6), C.x, y0 + 35 + 32.4, C.z);
  b.done(WEST);
}

// ---------------------------------------------------------------------------------------------- shared for the landmarks
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function lancet(w, h) {   // a pointed window, its foot at y = 0
  const s = new THREE.Shape(), r = w / 2;
  s.moveTo(-r, 0); s.lineTo(-r, h - w * 0.75); s.quadraticCurveTo(-r, h - w * 0.15, 0, h); s.quadraticCurveTo(r, h - w * 0.15, r, h - w * 0.75); s.lineTo(r, 0); s.closePath();
  return new THREE.ShapeGeometry(s, 5);
}
// a window on a wall: ry turns its face (0 faces +z, PI faces -z, PI/2 faces +x, -PI/2 faces -x)
function win(b, w, h, x, y, z, ry, mat = M.window) { const g = lancet(w, h); g.rotateY(ry); g.translate(x, y, z); b.add(mat, g); }
// a ridge roof along x from x0 to x1, eaves at y, width w, rise r
function ridgeX(b, mat, x0, x1, w, y, r, z = 0) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, r); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false }); g.rotateY(Math.PI / 2); g.translate(x0, y, z); b.add(mat, g);
}
function ridgeZ(b, mat, z0, z1, w, y, r, x = 0) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, r); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false }); g.translate(x, y, z0); b.add(mat, g);
}
function pinnacle(b, x, y, z, r, h, mat = M.ashlar) { b.cyl(mat, r, r, h * 0.55, x, y, z, 8); const c = new THREE.ConeGeometry(r * 1.05, h * 0.45, 8); c.translate(0, y + h * 0.55 + h * 0.225, 0); b.add(mat, c, x, 0, z); }
function pyramidRoof(b, mat, x, y, z, w, d, h) { const c = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4); c.rotateY(Math.PI / 4); c.scale(w, h, d); c.translate(x, y + h / 2, z); b.add(mat, c); }
// glass towers: floor slabs and lit panes from the world position, so any shape gets them
function towerGlass(col) {
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.22, metalness: 0.55 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.night = cityU.night;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW2; varying vec3 vN2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW2 = (modelMatrix * vec4(position, 1.0)).xyz; vN2 = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW2; varying vec3 vN2; uniform float night;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 g = vec2(abs(vN2.x) > abs(vN2.z) ? vW2.z : vW2.x, vW2.y) / vec2(3.0, 4.2);
        vec2 f = fract(g), id = floor(g), fw = fwidth(g);
        float slab = smoothstep(0.84 - fw.y, 0.84 + fw.y, f.y) * clamp(1.5 - fw.y * 3.0, 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - 0.3 * slab;
        float lit = step(0.5, fract(sin(dot(floor(id / vec2(4.0, 1.0)), vec2(12.9898, 78.233))) * 43758.5453));
        totalEmissiveRadiance += vec3(1.0, 0.84, 0.6) * (1.0 - slab) * lit * night * 0.5 * step(abs(vN2.y), 0.7); }`);
  };
  return m;
}

// ---------------------------------------------------------------------------------------------- Tower Bridge
// Horace Jones and John Wolfe Barry, 1886–1894. Two Gothic towers on piers in the river, 65 m high, joined by the high-level
// walkways 42 m above high water; between them the two bascules (61 m) that rise for tall ships; to the banks the
// suspension side spans (82 m), their chains hung from the towers to the shore towers. Blue and white since the 2008–2012
// repaint. Laid on its line in the map. TB.lift (0…1) raises the bascules.
export const TB = { lift: 0 };
{
  const br = META.bridges.filter((b) => b.k === 'towerbridge').sort((a, b) => b.len - a.len)[0];
  if (br) {
    const g = new THREE.Group(); g.position.set(br.x, 0, br.z); g.rotation.y = br.ang; WEST.add(g);
    const L = br.len, mid = L / 2, HW = META.water + 1.2, DECK = HW + 7.6, RW = 18, b = new Build();
    const blue = boxMat({ color: mix(P.sapph, P.blue, 0.45).lerp(P.s1, 0.2), rough: 0.45, metal: 0.4, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.maroon, P.peach, 0.35).lerp(P.s0, 0.4) });
    const white = boxMat({ color: mix(P.text, P.o2, 0.12), rough: 0.6, metal: 0.2, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.peach, 0.3) });
    const granite = boxMat({ map: tex('ashlar'), tile: [3.2, 3.2], color: mix(P.o2, P.text, 0.35), bump: 0.02 });
    const TW = 19, TD = 28, T = [mid - 30.5 - TW / 2, mid + 30.5 + TW / 2], TOP = HW + 50, A = [7, L - 7];
    PLACES.towerbridge = new THREE.Vector3(br.x + Math.cos(br.ang) * mid, 30, br.z - Math.sin(br.ang) * mid);
    const px = Math.sin(br.ang), pz = Math.cos(br.ang);   // across the bridge (downstream side)
    TB.view = Math.atan2(-pz, -px); TB.at = [PLACES.towerbridge.x, PLACES.towerbridge.z]; TB.ang = br.ang;
    // the whole bridge as a box for the HUD's outline: tower to tower and the shore towers, as wide as the main towers
    TB.box = { pts: [[-4, -TD / 2 - 3], [L + 4, -TD / 2 - 3], [L + 4, TD / 2 + 3], [-4, TD / 2 + 3]].map(([u, v]) => [br.x + Math.cos(br.ang) * u + px * v, br.z - Math.sin(br.ang) * u + pz * v]), y0: META.water, y1: TOP + 20 };
    BRIDGE_ROADS.push({ x: br.x, z: br.z, ang: br.ang, len: L, y: DECK, w: RW, gap: [T[0] + TW / 2 - 2, T[1] - TW / 2 + 2], tb: true });
    // the gothic tower: two halves either side of the road, joined above it; corner turrets, a steep roof
    const tower = (cx, w, d, y0, top, tr, big) => {
      for (const sz of [-1, 1]) b.box(M.ashlar, w, top - y0, (d - RW) / 2, cx, y0, sz * (RW / 2 + (d - RW) / 4));
      b.box(M.ashlar, w, top - (DECK + (big ? 11 : 7)), RW, cx, DECK + (big ? 11 : 7), 0);
      for (const y of big ? [DECK + 11, HW + 41, top - 1] : [DECK + 7, top - 1]) b.box(M.ashlar, w + 0.6, 0.8, d + 0.6, cx, y, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = cx + sx * (w / 2 - tr * 0.7), z = sz * (d / 2 - tr * 0.7);
        b.cyl(M.ashlar, tr, tr, top + 4 - y0, x, y0, z, 8);
        const c = new THREE.ConeGeometry(tr * 1.1, big ? 8 : 4, 8); c.translate(0, top + 4 + (big ? 4 : 2), 0); b.add(M.roof, c, x, 0, z);
        b.add(M.gold, new THREE.SphereGeometry(big ? 0.45 : 0.3, 8, 6), x, top + 4 + (big ? 8.2 : 4.2), z);
      }
      pyramidRoof(b, M.roof, cx, top, 0, w - 2 * tr, d - 2 * tr, big ? 13 : 6);
      if (big) { b.cyl(M.iron, 0.3, 0.12, 6, cx, top + 12, 0, 6); b.add(M.gold, new THREE.SphereGeometry(0.4, 8, 6), cx, top + 18.2, 0); }
      // windows in tiers on all four faces
      const tiers = big ? [DECK + 14, DECK + 23, HW + 31, HW + 44] : [DECK + 9];
      for (const y of tiers) {
        for (const dz of [-RW / 2 - 2, 0, RW / 2 + 2]) if (y > DECK + 11 || dz) for (const sx of [-1, 1]) win(b, 2.2, big ? 5.5 : 3.5, cx + sx * (w / 2 + 0.05), y, dz, sx * Math.PI / 2);
        for (const sz of [-1, 1]) for (const dx of [-w / 4, w / 4]) win(b, 2.2, big ? 5.5 : 3.5, cx + dx, y, sz * (d / 2 + 0.05), sz > 0 ? 0 : Math.PI);
      }
      // the road arch through it
      for (const sx of [-1, 1]) { const a = lancet(RW - 1, big ? 13 : 8.5); a.rotateY(sx * Math.PI / 2); a.translate(cx + sx * (w / 2 + 0.08), DECK - 0.5, 0); b.add(M.dark, a); }
    };
    for (const cx of T) {   // the river piers with pointed cutwaters, and the main towers
      b.box(granite, TW + 8, DECK - (HW - 6), TD + 6, cx, HW - 6, 0);
      for (const sz of [-1, 1]) b.box(granite, (TW + 8) / Math.SQRT2, DECK - 1 - (HW - 6), (TW + 8) / Math.SQRT2, cx, HW - 6, sz * (TD / 2 + 3), Math.PI / 4);
      tower(cx, TW, TD, DECK - 1, TOP, 2.6, true);
    }
    for (const cx of A) { b.box(granite, 12, DECK - (HW - 4), RW + 8, cx, HW - 4, 0); tower(cx, 11, RW + 7, DECK - 1, DECK + 15, 1.6, false); }
    // the high-level walkways: two lattice girders, blue, a glass floor since 2014
    const x0 = T[0] + TW / 2, x1 = T[1] - TW / 2, wy = HW + 42, wh = 4.6;
    for (const sz of [-1, 1]) {
      const zc = sz * (TD / 2 - 3.2);
      b.box(blue, x1 - x0, 0.7, 4.2, (x0 + x1) / 2, wy, zc); b.box(blue, x1 - x0, 0.6, 4.2, (x0 + x1) / 2, wy + wh - 0.6, zc);
      for (const fz of [-1, 1]) {
        const z = zc + fz * 2.0;
        for (let x = x0, k = 0; x < x1 - 0.1; x += 3.05, k++) {
          strut(b, blue, V3(x, wy + 0.6, z), V3(Math.min(x1, x + 3.05), wy + wh - 0.6, z), 0.12);
          strut(b, blue, V3(x, wy + wh - 0.6, z), V3(Math.min(x1, x + 3.05), wy + 0.6, z), 0.12);
          strut(b, blue, V3(x, wy + 0.6, z), V3(x, wy + wh - 0.6, z), 0.16);
        }
      }
      const gl = new THREE.BoxGeometry(x1 - x0, wh - 1.4, 3.6); gl.translate((x0 + x1) / 2, wy + wh / 2, zc); b.add(M.window, gl);
    }
    // the side spans: deck, and the chains from the main towers' walkway level to the top of the shore towers
    for (const side of [0, 1]) {
      const xa = side ? T[1] + TW / 2 : A[0] + 5.5, xb = side ? A[1] - 5.5 : T[0] - TW / 2;
      b.box(white, xb - xa, 1.3, RW, (xa + xb) / 2, DECK - 1.3, 0); b.box(M.dark, xb - xa, 0.06, RW - 1.2, (xa + xb) / 2, DECK, 0);
      for (const sz of [-1, 1]) b.box(white, xb - xa, 1.1, 0.35, (xa + xb) / 2, DECK, sz * (RW / 2 - 0.2));
      const pT = V3(side ? T[1] + TW / 2 : T[0] - TW / 2, HW + 41, 0), pA = V3(side ? A[1] - 5.5 : A[0] + 5.5, DECK + 13, 0), c = V3((pT.x + pA.x) / 2, DECK - 24, 0);
      for (const sz of [-1, 1]) {
        const z = sz * (RW / 2 + 1.0), N = 26, P0 = [];
        for (let i = 0; i <= N; i++) { const t = i / N, u = 1 - t; P0.push(V3(u * u * pT.x + 2 * u * t * c.x + t * t * pA.x, Math.max(DECK + 1.4, u * u * pT.y + 2 * u * t * c.y + t * t * pA.y), z)); }
        for (let i = 0; i < N; i++) {
          const a = P0[i], e = P0[i + 1], up = V3(0, 1.5, 0);
          strut(b, blue, a, e, 0.42); strut(b, blue, a.clone().add(up), e.clone().add(up), 0.3);
          strut(b, blue, a, e.clone().add(up), 0.12); strut(b, blue, a.clone().add(up), a, 0.14);
          if (a.y > DECK + 2.5) strut(b, blue, a, V3(a.x, DECK + 0.9, z), 0.1);
        }
      }
    }
    // the approaches on land rise to the shore towers
    for (const [xa, xb] of [[-36, A[0] - 5.5], [A[1] + 5.5, L + 36]]) {
      const len = xb - xa, rise = xa < 0 ? DECK : -DECK, gr = new THREE.BoxGeometry(Math.hypot(len, rise), 1.2, RW);
      gr.translate(0, -0.6, 0); gr.rotateZ(Math.atan2(rise, len)); gr.translate((xa + xb) / 2, DECK / 2, 0); b.add(white, gr);
    }
    b.done(g, true);
    // the bascules: 30.5 m leaves, hinged at the towers, counterweighted inside the piers; they rise up to 86°
    const leafLen = (x1 - x0) / 2, leaves = [];
    for (const side of [0, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(side ? x1 : x0, DECK, 0); pivot.rotation.y = side ? Math.PI : 0; g.add(pivot);
      const hinge = new THREE.Group(); pivot.add(hinge); leaves.push(hinge);
      const lb = new Build();
      lb.box(blue, leafLen - 0.15, 1.8, RW, (leafLen - 0.15) / 2, -1.9, 0); lb.box(M.dark, leafLen - 0.15, 0.06, RW - 1.2, (leafLen - 0.15) / 2, -0.1, 0);
      for (const sz of [-1, 1]) { lb.box(white, leafLen - 0.15, 1.1, 0.35, (leafLen - 0.15) / 2, -0.1, sz * (RW / 2 - 0.2)); lb.box(blue, leafLen - 0.15, 0.5, 0.6, (leafLen - 0.15) / 2, 1.0, sz * (RW / 2 - 0.2)); }
      lb.done(hinge, true);
    }
    TB.leaves = leaves;
  }
}

// ---------------------------------------------------------------------------------------------- Westminster Abbey
// Henry III's church (from 1245), the nave finished 1517, the Lady Chapel of Henry VII (1503–1509), Hawksmoor's west towers
// (68.7 m, 1745). A nave of 31 m with two tiers of flying buttresses, the transepts with the north rose window, the low
// lantern over the crossing, the polygonal east end, the octagonal Chapter House to the south-east. The plan is fitted
// to the outline in the map; the heights are the real ones.
export const ABBEY = {};
{
  const A = (META.landmarks || {})['Westminster Abbey'];
  if (A) {
    let e = A.ax; if (e[0] < 0) e = [-e[0], -e[1]];   // the long axis, pointing east
    let u0 = 1e9, u1 = -1e9; for (const [x, z] of A.pts) { const u = (x - A.x) * e[0] + (z - A.z) * e[1]; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
    const th = Math.atan2(-e[1], e[0]), g = new THREE.Group(); g.position.set(A.x + e[0] * u0, 0, A.z + e[1] * u0); g.rotation.y = th; WEST.add(g);
    const s = (u1 - u0) / 162, X = (v) => v * s, b = new Build();
    const at = (x, z) => [A.x + e[0] * (u0 + X(x)) - e[1] * z, A.z + e[1] * (u0 + X(x)) + e[0] * z];   // abbey plan → Westminster frame (z: south)
    ABBEY.at = at(85, 0); ABBEY.north = Math.atan2(-e[0], e[1]);   // the bearing of its north side (towards Parliament Square)
    ABBEY.view = Math.atan2(-e[0] - e[1] * 0.7, e[1] - e[0] * 0.7);   // north-west: the west towers and the north front
    PLACES.abbey = new THREE.Vector3(ABBEY.at[0], 40, ABBEY.at[1]);
    const NW = 5.8, AW = 11.5, VAULT = 31, AISLE = 16;
    // nave and choir: the high central vessel, the aisles, the clerestory and aisle windows, the lead roofs
    for (const [xa, xb] of [[0, 82], [100, 128]]) {
      b.box(M.ashlar, X(xb - xa), VAULT + 2, NW * 2, X((xa + xb) / 2), 0, 0);
      b.box(M.ashlar, X(xb - xa), 1, NW * 2 + 0.6, X((xa + xb) / 2), VAULT + 2, 0);
      ridgeX(b, M.roof, X(xa), X(xb), NW * 2 + 0.4, VAULT + 3, 8);
      for (const sz of [-1, 1]) {
        b.box(M.ashlar, X(xb - xa - (xa ? 0 : 9)), AISLE, AW - NW, X((xa + xb + (xa ? 0 : 9)) / 2), 0, sz * (NW + AW) / 2);
        // a lean-to roof (rotated, the shape's x becomes -z: so the south one is drawn mirrored)
        const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(-sz * (AW - NW + 0.3), 0); sh.lineTo(0, 4.5); sh.closePath();
        const lg = new THREE.ExtrudeGeometry(sh, { depth: X(xb - xa - (xa ? 0 : 9)), bevelEnabled: false }); lg.rotateY(Math.PI / 2);
        lg.translate(X(xa + (xa ? 0 : 9)), AISLE, sz * NW); b.add(M.roof, lg);
        for (let x = xa + (xa ? 3 : 12); x < xb - 2; x += 6.6) {
          win(b, 2.6, 9, X(x + 3.3), 20.5, sz * (NW + 0.05), sz > 0 ? 0 : Math.PI);
          win(b, 2.2, 7, X(x + 3.3), 4.5, sz * (AW + 0.05), sz > 0 ? 0 : Math.PI);
          // flying buttresses: a pier with a pinnacle, two flyers to the clerestory wall
          const bx = X(x), pz = sz * (AW + 2.2);
          b.box(M.ashlar, 1.6, 23, 2.4, bx, 0, pz); pinnacle(b, bx, 23, pz, 0.7, 6);
          strut(b, M.ashlar, V3(bx, 21.5, pz), V3(bx, 28, sz * NW), 0.45);
          strut(b, M.ashlar, V3(bx, 16.5, pz), V3(bx, 21.5, sz * NW), 0.4);
        }
      }
    }
    // the west front between Hawksmoor's towers: the great west window, the portal
    win(b, 6.5, 15, -0.08, 13, 0, -Math.PI / 2);
    { const p = lancet(4, 7.5); p.rotateY(-Math.PI / 2); p.translate(-0.1, 0, 0); b.add(M.dark, p); }
    for (const sz of [-1, 1]) {   // the west towers, 68.7 m to the pinnacles
      const tz = sz * 8.7, TS = 9.4;
      b.box(M.ashlar, TS, 56, TS, X(4.7), 0, tz);
      for (const y of [16, 33, 44, 56]) b.box(M.ashlar, TS + 0.5, 0.8, TS + 0.5, X(4.7), y, tz);
      for (const [dx, dz, ry] of [[-TS / 2 - 0.05, 0, -Math.PI / 2], [0, sz * (TS / 2 + 0.05), sz > 0 ? 0 : Math.PI], [TS / 2 + 0.05, 0, Math.PI / 2]]) {
        win(b, 2.4, 8, X(4.7) + dx, 46, tz + dz, ry); win(b, 2, 6, X(4.7) + dx, 35, tz + dz, ry);
      }
      if (sz < 0) b.add(M.gold, new THREE.TorusGeometry(1.4, 0.18, 6, 24).rotateX(0), X(4.7), 39.5, tz - TS / 2 - 0.1);   // the one-handed clock (1738)
      for (const cx of [-1, 1]) for (const cz of [-1, 1]) pinnacle(b, X(4.7) + cx * (TS / 2 - 0.8), 56, tz + cz * (TS / 2 - 0.8), 0.9, 12.7);
      for (let k = -1; k <= 1; k++) for (const [dx, dz] of [[k * 2.5, -TS / 2 + 0.3], [k * 2.5, TS / 2 - 0.3], [-TS / 2 + 0.3, k * 2.5], [TS / 2 - 0.3, k * 2.5]]) b.box(M.ashlar, 0.8, 1.6, 0.8, X(4.7) + dx, 56.8, tz + dz);
    }
    // the transepts, the north rose window, the lantern over the crossing
    const tx = X(91), TWD = 18;
    b.box(M.ashlar, TWD, VAULT + 2, 66, tx, 0, -3);
    ridgeZ(b, M.roof, -36, 30, TWD + 0.4, VAULT + 3, 8, tx);
    win(b, 5, 9, tx, 1, -36.08, Math.PI, M.dark);
    { const r = new THREE.CircleGeometry(5, 24); r.rotateY(Math.PI); r.translate(tx, 21, -36.06); b.add(M.window, r);
      const ring = new THREE.TorusGeometry(5.1, 0.35, 6, 32); ring.translate(tx, 21, -36.2); b.add(M.ashlar, ring);
      for (let k = 0; k < 8; k++) { const sp = new THREE.BoxGeometry(0.25, 10, 0.3); sp.rotateZ(k * Math.PI / 8); sp.translate(tx, 21, -36.2); b.add(M.ashlar, sp); } }
    for (const cx of [-1, 1]) for (const zz of [-36, 30]) pinnacle(b, tx + cx * (TWD / 2 - 0.6), 0, zz, 1.4, 44);
    b.box(M.ashlar, 13, 14, 13, tx, VAULT + 2, 0); b.box(M.ashlar, 13.6, 0.8, 13.6, tx, VAULT + 16, 0);
    for (const sx of [-1, 1]) { win(b, 2.2, 7, tx + sx * 6.55, VAULT + 6, -3, sx * Math.PI / 2); win(b, 2.2, 7, tx + sx * 6.55, VAULT + 6, 3, sx * Math.PI / 2);
      win(b, 2.2, 7, tx - 3, VAULT + 6, sx * 6.55, sx > 0 ? 0 : Math.PI); win(b, 2.2, 7, tx + 3, VAULT + 6, sx * 6.55, sx > 0 ? 0 : Math.PI); }
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) pinnacle(b, tx + cx * 6, VAULT + 16, cz * 6, 0.7, 6);
    pyramidRoof(b, M.roof, tx, VAULT + 16.5, 0, 12, 12, 3.5);
    // the east end: Henry III's polygonal apse with its ring of chapels
    b.cyl(M.ashlar, 6.4, 6.4, VAULT + 2, X(128), 0, 0, 8, Math.PI / 8);
    { const c = new THREE.ConeGeometry(6.8, 8, 8); c.rotateY(Math.PI / 8); c.translate(X(128), VAULT + 6, 0); b.add(M.roof, c); }
    b.cyl(M.ashlar, 12.5, 12.5, AISLE, X(125), 0, 0, 10);
    { const c = new THREE.ConeGeometry(13, 4, 10); c.translate(X(125), AISLE + 2, 0); b.add(M.roof, c); }
    // Henry VII's Lady Chapel: lower, with octagonal turrets and ogee caps along its sides
    const lx0 = 137, lx1 = 158;
    b.box(M.ashlar, X(lx1 - lx0), 25, 14, X((lx0 + lx1) / 2), 0, 0); ridgeX(b, M.roof, X(lx0), X(lx1), 14.4, 25, 5);
    for (const sz of [-1, 1]) b.box(M.ashlar, X(lx1 - lx0), 17, 3.5, X((lx0 + lx1) / 2), 0, sz * 8.75);
    b.cyl(M.ashlar, 7.4, 7.4, 25, X(lx1), 0, 0, 8, Math.PI / 8);
    { const c = new THREE.ConeGeometry(7.6, 5, 8); c.rotateY(Math.PI / 8); c.translate(X(lx1), 27.5, 0); b.add(M.roof, c); }
    for (let x = lx0 + 2; x <= lx1; x += 5.2) for (const sz of [-1, 1]) {
      b.cyl(M.ashlar, 0.9, 0.9, 28, X(x), 0, sz * 10.8, 8);
      b.add(M.ashlar, new THREE.SphereGeometry(1.15, 8, 6), X(x), 28.6, sz * 10.8);
      const c = new THREE.ConeGeometry(0.9, 2.6, 8); c.translate(X(x), 30.6, sz * 10.8); b.add(M.ashlar, c);
      if (x < lx1 - 3) { win(b, 3, 10, X(x + 2.6), 10, sz * 10.55, sz > 0 ? 0 : Math.PI); strut(b, M.ashlar, V3(X(x), 22, sz * 10.8), V3(X(x), 24, sz * 7), 0.3); }
    }
    b.done(g, true);
    // the Chapter House (1250–1259): an octagon 18 m across with tall windows, a low roof and flying buttresses all round
    const C = (META.landmarks || {})['Chapter House'];
    if (C) {
      const cb = new Build(), R = 9.3, cg = new THREE.Group(); cg.position.set(C.x, 0, C.z); WEST.add(cg);
      ABBEY.chapter = [C.x, C.z];
      cb.cyl(M.ashlar, R, R, 19, 0, 0, 0, 8, Math.PI / 8);
      { const c = new THREE.ConeGeometry(R * 1.04, 8, 8); c.rotateY(Math.PI / 8); c.translate(0, 23, 0); cb.add(M.roof, c); }
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, ap = R * Math.cos(Math.PI / 8) + 0.05;
        win(cb, 4, 11, Math.sin(a) * ap, 5, Math.cos(a) * ap, a);
        const ca = a + Math.PI / 8, px = Math.sin(ca), pz = Math.cos(ca);
        cb.box(M.ashlar, 1.4, 15, 1.4, px * (R + 5), 0, pz * (R + 5), -ca); pinnacle(cb, px * (R + 5), 15, pz * (R + 5), 0.6, 5);
        strut(cb, M.ashlar, V3(px * (R + 5), 13.5, pz * (R + 5)), V3(px * R, 17.5, pz * R), 0.4);
      }
      cb.done(cg, true);
    }
  }
}

// ---------------------------------------------------------------------------------------------- the Leadenhall Building
// "The Cheesegrater", Rogers Stirk Harbour + Partners with Arup, 2014: 224.5 m, 48 storeys. Its south face leans back at
// 10.62° so that it keeps out of the view of St Paul's from Fleet Street; a steel megaframe braces it, the diagonals
// meeting every seven storeys; the lifts, risers and plant sit in a yellow core on the north side; the lowest seven
// storeys are left open as a public space.
export const LEADENHALL = {};
{
  const Lh = (META.landmarks || {})['The Leadenhall Building'];
  if (Lh) {
    let ax = Lh.ax; if (ax[1] < 0) ax = [-ax[0], -ax[1]];   // the long axis, pointing south
    const g = new THREE.Group(); g.position.set(Lh.x, 0, Lh.z); g.rotation.y = Math.atan2(ax[0], ax[1]); WEST.add(g);
    PLACES.leadenhall = new THREE.Vector3(Lh.x, 120, Lh.z); LEADENHALL.at = [Lh.x, Lh.z]; LEADENHALL.south = Math.atan2(ax[1], ax[0]);
    const H = Lh.h || 224.5, D = Lh.l, Wd = Lh.w, Y0 = 30, CORE = 8, tn = Math.tan(10.62 * rad), b = new Build();
    const zN = -D / 2 + CORE, zs = (y) => D / 2 - y * tn;
    const glass = towerGlass(mix(P.blue, P.s1, 0.55).lerp(P.text, 0.12));
    const frame = boxMat({ color: mix(P.text, P.o1, 0.35), rough: 0.5, metal: 0.5, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.s1, 0.4) });
    const yellow = boxMat({ color: mix(P.yellow, P.peach, 0.2), rough: 0.6, metal: 0.2, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.peach, P.s1, 0.4) });
    const orange = boxMat({ color: mix(P.peach, P.red, 0.25), rough: 0.6, metal: 0.2, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.maroon, P.s1, 0.4) });
    // the glass wedge
    const sh = new THREE.Shape(); sh.moveTo(-zN, Y0); sh.lineTo(-zs(Y0), Y0); sh.lineTo(-zs(H - 4), H - 4); sh.lineTo(-zN, H - 4); sh.closePath();
    const wg = new THREE.ExtrudeGeometry(sh, { depth: Wd - 1, bevelEnabled: false }); wg.rotateY(Math.PI / 2); wg.translate(-(Wd - 1) / 2, 0, 0); b.add(glass, wg);
    // the north core: yellow steel tables, the lift shafts with orange counterweights, plant on top
    b.box(frame, Wd * 0.8, H + 6, CORE, 0, 0, -D / 2 + CORE / 2);
    for (const x of [-Wd * 0.3, -Wd * 0.1, Wd * 0.1, Wd * 0.3]) b.box(yellow, 3.2, H, 1.2, x, 0, -D / 2 - 0.5);
    for (let y = 12; y < H; y += 28) for (const x of [-Wd * 0.2, 0, Wd * 0.2]) b.box(orange, 2.2, 3.5, 1.4, x, y + (x * 7 % 9), -D / 2 - 0.6);
    for (let y = 4.2; y < H; y += 4.2) b.box(yellow, Wd * 0.8 + 0.4, 0.5, 0.6, 0, y, -D / 2 - 0.2);
    // the megaframe: on the east and west faces and across the sloping south face, nodes every seven storeys
    const nk = Math.round((H - Y0) / 29), hk = (H - 4 - Y0) / nk, F = 0.55;
    for (const sx of [-1, 1]) {
      const x = sx * (Wd / 2 - 0.2);
      strut(b, frame, V3(x, 0, zN), V3(x, H - 4, zN), F * 1.4); strut(b, frame, V3(x, 0, zs(0)), V3(x, H - 4, zs(H - 4)), F * 1.4);
      for (let k = 0; k < nk; k++) {
        const ya = Y0 + k * hk, yb = ya + hk;
        strut(b, frame, V3(x, ya, zN), V3(x, ya, zs(ya)), F);
        strut(b, frame, V3(x, ya, zN), V3(x, yb, zs(yb)), F); strut(b, frame, V3(x, ya, zs(ya)), V3(x, yb, zN), F);
      }
      strut(b, frame, V3(x, 0, zN), V3(x, Y0, zs(Y0)), F * 1.2);   // the raking legs over the open base
    }
    for (let k = 0; k <= nk; k++) {
      const y = Y0 + k * hk, z = zs(y) + 0.3;
      strut(b, frame, V3(-Wd / 2, y, z), V3(Wd / 2, y, z), F);
      if (k < nk) for (const [xa, xb] of [[-Wd / 2, 0], [0, Wd / 2]]) {
        const y2 = y + hk, z2 = zs(y2) + 0.3;
        strut(b, frame, V3(xa, y, z), V3((xa + xb) / 2, y2, z2), F * 0.8); strut(b, frame, V3((xa + xb) / 2, y2, z2), V3(xb, y, z), F * 0.8);
      }
    }
    // the public space below: a glass lobby set back, escalators up
    b.box(glass, Wd * 0.55, 9, D * 0.35, 0, 0, zN + D * 0.2);
    b.box(frame, Wd + 0.6, 4, D - CORE - (H - 4) * tn + 0.6, 0, H - 4, zN + (D - CORE - (H - 4) * tn) / 2);
    b.done(g, true);
  }
}

// ---------------------------------------------------------------------------------------------- the City and the South Bank
// Built by hand on their map outlines (the map's own buildings there are left out, westminster.py HAND_LL): St Paul's,
// the Shard, the Gherkin, the Walkie-Talkie, the White Tower, Tate Modern with the Switch House, Shakespeare's Globe
// and the SIS Building at Vauxhall. SIGHTS holds each one's anchor for the HUD and the camera.
export const SIGHTS = {};
const LM = META.landmarks || {};
// a group on a landmark's outline: local x along its long axis (or east–west), pointing east; len along x, wid across
function siteGroup(L, eastWest = false) {
  let ax = L.ax || [1, 0], len = L.l, wid = L.w;
  if (eastWest && Math.abs(ax[0]) < Math.abs(ax[1])) { ax = [ax[1], -ax[0]]; [len, wid] = [wid, len]; }
  if (ax[0] < 0) ax = [-ax[0], -ax[1]];
  const g = new THREE.Group(); g.position.set(L.x, 0, L.z); g.rotation.y = Math.atan2(-ax[1], ax[0]); WEST.add(g);
  return { g, len, wid };
}
const quad = (a, b, c, d) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.computeVertexNormals(); return g; };
const portland = boxMat({ map: tex('ashlar'), tile: [3.5, 3.5], color: mix(P.text, P.yellow, 0.18).lerp(P.o2, 0.15), bump: 0.02 });
const brick = boxMat({ map: tex('ashlar'), tile: [1.6, 1.2], color: mix(P.maroon, P.peach, 0.35).lerp(P.s1, 0.45), rough: 0.95, bump: 0.03 });
const leadM = boxMat({ color: mix(P.o0, P.blue, 0.18), rough: 0.5, metal: 0.5, bump: 0, tile: [1, 1], pat: 'lead', col2: mix(P.text, P.o2, 0.4) });
function lit(col, k = 1) { const m = new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.4, emissive: col, emissiveIntensity: 0 }); m.userData.k = k; live.windowMats.push(m); return m; }

// St Paul's Cathedral: Christopher Wren, 1675–1710. Laid out in real metres (west front at u = 0, the dome over the
// crossing at u = 84) and scaled onto the map's outline. The dome: drum with a ring of 32 columns, the attic, the lead
// dome, the lantern, the golden ball and cross at 111 m.
{
  const L = LM["St Paul's Cathedral"];
  if (L) {
    const { g, len, wid } = siteGroup(L, true), b = new Build(), win2 = lit(mix(P.yellow, P.peach, 0.4), 0.7);
    const inner = new THREE.Group(); inner.position.x = -len / 2; inner.scale.set(len / 158, 1, wid / 75); g.add(inner);
    const U = 84;
    b.box(portland, 56, 30, 37, 14 + 28, 0, 0);                    // the nave
    b.box(portland, 52, 30, 37, 98 + 26, 0, 0);                    // the choir
    b.box(portland, 28, 30, 75, U, 0, 0);                          // the transepts
    b.cyl(portland, 12, 12, 26, 150, 0, 0, 16);                    // the apse
    for (const sz of [-1, 1]) b.cyl(portland, 7, 7, 20, U, 0, sz * 37.5, 12);   // the transept porticoes
    ridgeX(b, leadM, 14, 150, 22, 30, 5); ridgeZ(b, leadM, -37.5, 37.5, 22, 30, 5, U);
    for (let u = 18; u < 148; u += 7) if (Math.abs(u - U) > 16) for (const sz of [-1, 1]) for (const y of [6, 18]) win(b, 2.4, 5.5, u, y, sz * 18.56, sz > 0 ? 0 : Math.PI, win2);
    for (const sz of [-1, 1]) {                                     // the west towers
      const v = sz * 19.5;
      b.box(portland, 12, 40, 12, 8, 0, v);
      b.cyl(portland, 5.2, 5.2, 16, 8, 40, v, 12);
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; b.cyl(portland, 0.45, 0.45, 13, 8 + Math.cos(a) * 5.9, 40.5, v + Math.sin(a) * 5.9, 6); }
      const cap = new THREE.SphereGeometry(5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(1, 1.3, 1); b.add(leadM, cap, 8, 56, v);
      b.cyl(M.gold, 0.6, 0.15, 5, 8, 62, v, 6);
    }
    // the west portico: two storeys of paired columns and a pediment
    for (const y of [0, 14]) for (let k = 0; k < 6; k++) for (const d of [-0.9, 0.9]) b.cyl(portland, 0.7, 0.7, 12.5, 1.5, y, -11 + k * 4.4 + d, 8);
    b.box(portland, 4, 1.5, 28, 1.5, 12.5, 0); b.box(portland, 4, 1.5, 28, 1.5, 26.5, 0);
    { const sh = new THREE.Shape(); sh.moveTo(-14, 0); sh.lineTo(14, 0); sh.lineTo(0, 6); sh.closePath(); const pg = new THREE.ExtrudeGeometry(sh, { depth: 4, bevelEnabled: false }); pg.rotateY(Math.PI / 2); b.add(portland, pg, -0.5, 28, 0); }
    // the dome
    b.cyl(portland, 21, 21, 8, U, 30, 0, 24);
    b.cyl(portland, 16, 16, 20, U, 38, 0, 32);
    for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2; b.cyl(portland, 0.85, 0.85, 16, U + Math.cos(a) * 20, 38, Math.sin(a) * 20, 8); }
    b.cyl(portland, 21.2, 21.2, 2.5, U, 54, 0, 32); b.cyl(portland, 20.6, 20.6, 1.4, U, 56.5, 0, 32);
    b.cyl(portland, 16.5, 16.5, 8, U, 58, 0, 32);
    for (let k = 0; k < 16; k++) { const a = (k + 0.5) / 16 * Math.PI * 2; win(b, 1.6, 3.4, U + Math.cos(a) * 16.55, 60, Math.sin(a) * 16.55, Math.PI / 2 - a, win2); }
    const dome = new THREE.SphereGeometry(17, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 1.35, 1); b.add(leadM, dome, U, 66, 0);
    for (let k = 0; k < 16; k++) {   // the ribs
      const a = k / 16 * Math.PI * 2, pts = [];
      for (let i = 0; i <= 10; i++) { const t = i / 10 * Math.PI / 2; pts.push(new THREE.Vector3(Math.cos(a) * Math.cos(t) * 17.15, Math.sin(t) * 17 * 1.35, Math.sin(a) * Math.cos(t) * 17.15)); }
      b.add(portland, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.25, 4), U, 66, 0);
    }
    b.cyl(portland, 6.5, 6.5, 1.2, U, 88, 0, 16);
    b.cyl(portland, 3.8, 3.4, 10, U, 89, 0, 12);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; b.cyl(portland, 0.35, 0.35, 8, U + Math.cos(a) * 4.4, 89.5, Math.sin(a) * 4.4, 6); }
    const ld = new THREE.SphereGeometry(3.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); ld.scale(1, 1.2, 1); b.add(leadM, ld, U, 99, 0);
    b.cyl(portland, 0.8, 0.5, 2.5, U, 103, 0, 8);
    b.add(M.gold, new THREE.SphereGeometry(1.6, 16, 10), U, 106.6, 0);
    b.box(M.gold, 0.5, 5.2, 0.5, U, 107.8, 0); b.box(M.gold, 0.5, 0.5, 3.2, U, 111, 0);
    b.done(inner);
    SIGHTS.stpauls = { at: [L.x, L.z], y: 60 };
    PLACES.stpauls = new THREE.Vector3(L.x, 70, L.z);
  }
}

// the Shard: Renzo Piano, 2012, 310 m. Eight glass shards on a square plan, two to a side, lean in towards a point
// they never reach: the offices end on the 72nd floor (≈ 244 m); above them the shards run on as an open spire of glass
// on a steel frame, part apart and splinter slightly outward, each ending in a sloping edge at its own height (the
// highest at 306 m, the steel mast to 310 m). The spire's panes are plain glass, without the floors' bands.
{
  const L = LM['The Shard'];
  if (L) {
    const { g } = siteGroup(L), b = new Build(), H = L.h || 306, S = Math.min(L.l, L.w) * 0.9, A = H + 22, HS = H - 62;
    const glass = towerGlass(mix(P.s1, P.sky, 0.25).lerp(P.text, 0.22)); glass.side = THREE.DoubleSide;
    const spire = new THREE.MeshStandardMaterial({ color: mix(P.sky, P.text, 0.45).lerp(P.s1, 0.25), roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
    const steel = boxMat({ color: mix(P.s1, P.o1, 0.4), rough: 0.5, metal: 0.7, bump: 0, pat: 'metal' });
    const R0 = S * Math.SQRT1_2, r = (y) => 1 - y / A;
    const core = new THREE.CylinderGeometry(R0 * r(HS), R0, HS, 4, 1); core.rotateY(Math.PI / 4); core.translate(0, HS / 2, 0);
    b.add(glass, core);
    // the shards' tops: highest on the north and east, stepping down round the spire (306, 298, 302, 293 ...)
    const TOPS = [0, 8, 4, 13, 2, 11, 6, 15];
    for (let k = 0; k < 4; k++) {
      const phi = k * Math.PI / 2, nx = Math.cos(phi), nz = Math.sin(phi), tx = -nz, tz = nx;
      for (let j = 0; j < 2; j++) {
        // each shard covers half a side, a little apart from its twin; past the offices it leans out again by ~2 m
        const t0 = j ? 0.5 : -S / 2 + 1.0, t1 = j ? S / 2 - 1.0 : -0.5, n0 = S / 2 + 0.4 + j * 0.8;
        const top = H - TOPS[k * 2 + j], slope = 6 + (k + j) % 3 * 3, P3 = (t, n, y) => [t * tx + n * nx, y, t * tz + n * nz];
        const at = (t, y) => { const f = r(y), out = Math.max(0, y - HS) / (H - HS); return P3(t * (f + out * 0.05), n0 * f + 1.0 + out * out * 2.2, y); };
        b.add(glass, quad(at(t0, 0), at(t1, 0), at(t1, HS), at(t0, HS)));
        // the spire: up to the sloping top edge (the outer corner higher than the inner one)
        const hi0 = j ? top - slope : top, hi1 = j ? top : top - slope;
        b.add(spire, quad(at(t0, HS), at(t1, HS), at(t1, hi1), at(t0, hi0)));
      }
    }
    // the open spire's inner frame (the steel is visible between the shards) and the mast at the very top
    for (let y = HS; y < H - 10; y += 8) { const w = 2 * R0 * r(y) * 0.62; b.box(steel, w, 0.5, 0.5, 0, y, 0); b.box(steel, 0.5, 0.5, w, 0, y, 0); }
    b.cyl(steel, 1.0, 0.25, H + 4 - HS, 0, HS, 0, 6);
    b.done(g);
    SIGHTS.shard = { at: [L.x, L.z], y: 200 };
    PLACES.shard = new THREE.Vector3(L.x, 220, L.z);
  }
}

// 30 St Mary Axe, the Gherkin: Norman Foster, 2004, 180 m. A lathe on the real profile (49 m across at the foot, 56 m
// at the widest), the steel diagrid and the six dark spirals of the light wells drawn by the material.
{
  const L = LM['30 St Mary Axe'];
  if (L) {
    const H = L.h || 180, sc = Math.min(L.l, L.w) / 2 / 24.6, hs = H / 180;
    const prof = [[0, 24.6], [20, 27.4], [45, 28.1], [75, 27.6], [105, 25], [130, 21], [150, 16], [163, 11], [172, 6.5], [178, 2.6], [180.4, 0.2]];
    const geo = new THREE.LatheGeometry(prof.map(([y, rr]) => new THREE.Vector2(rr * sc, y * hs)), 64);
    const mat = new THREE.MeshStandardMaterial({ color: mix(P.blue, P.s1, 0.5).lerp(P.text, 0.15), roughness: 0.25, metalness: 0.55 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.night = cityU.night; sh.uniforms.H = { value: H };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; uniform float night; uniform float H;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float a = atan(vO.z, vO.x) / 6.2831853 + 0.5, y = vO.y / H;
          float sp = fract(a * 6.0 + y * 1.8);
          float band = smoothstep(0.0, 0.03, sp) * (1.0 - smoothstep(0.24, 0.27, sp));
          diffuseColor.rgb *= 1.0 - 0.45 * band;
          vec2 d = vec2(a * 36.0 + y * 24.0, a * 36.0 - y * 24.0), fd = abs(fract(d) - 0.5), w = fwidth(d) * 1.2;
          float line = (1.0 - smoothstep(w.x, w.x * 2.0, 0.5 - fd.x)) + (1.0 - smoothstep(w.y, w.y * 2.0, 0.5 - fd.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.95), clamp(line, 0.0, 1.0) * 0.55);
          float fl = fract(vO.y / 4.2), id = floor(vO.y / 4.2) + floor(a * 40.0) * 7.0;
          float on = step(0.55, fract(sin(id * 12.9898) * 43758.5453)) * step(0.15, fl) * (1.0 - band);
          totalEmissiveRadiance += vec3(1.0, 0.84, 0.6) * on * night * 0.45; }`);
    };
    const m = new THREE.Mesh(geo, mat); m.position.set(L.x, 0, L.z); m.castShadow = m.receiveShadow = true; WEST.add(m);
    SIGHTS.gherkin = { at: [L.x, L.z], y: 100 };
    PLACES.gherkin = new THREE.Vector3(L.x, 110, L.z);
  }
}

// 20 Fenchurch Street, the Walkie-Talkie: Rafael Viñoly, 2014, 160 m. Wider at the top than at the foot: the north and
// south faces lean out as they rise. On top the Sky Garden under its glass vault.
{
  const L = LM['20 Fenchurch Street'];
  if (L) {
    const { g, len, wid } = siteGroup(L, true), b = new Build(), H = (L.h || 160) - 14, a = len * 0.96, d0 = wid * 0.82;
    const d = (y) => d0 * (1 + 0.42 * Math.pow(y / H, 1.7)), aw = (y) => a * 0.86 * (1 + 0.16 * Math.pow(y / H, 1.5));
    const glass = towerGlass(mix(P.s1, P.blue, 0.3).lerp(P.text, 0.18));
    const N = 24;
    for (let i = 0; i < N; i++) {
      const y0 = H * i / N, y1 = H * (i + 1) / N, e0 = d(y0) / 2, e1 = d(y1) / 2, x0 = aw(y0) / 2, x1 = aw(y1) / 2;
      for (const s of [-1, 1]) {
        b.add(glass, quad([-x0, y0, s * e0], [x0, y0, s * e0], [x1, y1, s * e1], [-x1, y1, s * e1]));
        b.add(glass, quad([s * x0, y0, -e0], [s * x0, y0, e0], [s * x1, y1, e1], [s * x1, y1, -e1]));
      }
    }
    glass.side = THREE.DoubleSide;
    const eT = d(H) / 2, aT = aw(H);
    const vault = new THREE.CylinderGeometry(eT, eT, aT, 24, 1, false, 0, Math.PI); vault.rotateZ(Math.PI / 2); vault.rotateX(Math.PI / 2); vault.scale(1, 14 / eT, 1); vault.translate(0, H, 0);
    const sky = towerGlass(mix(P.teal, P.s1, 0.55)); sky.side = THREE.DoubleSide; b.add(sky, vault);
    b.box(leadM, aT + 0.6, 0.8, 2 * eT + 0.6, 0, H - 0.8, 0);
    b.done(g);
    SIGHTS.walkie = { at: [L.x, L.z], y: 100 };
    PLACES.walkie = new THREE.Vector3(L.x, 110, L.z);
  }
}

// the White Tower, the keep of the Tower of London: begun for William the Conqueror about 1078. 36 × 32.5 m, 27 m
// high, three square corner turrets and a round one, their lead caps topped by vanes; the apse of St John's Chapel.
{
  const L = LM['White Tower'];
  if (L) {
    const { g, len, wid } = siteGroup(L, true), b = new Build(), H = 27, W2 = len / 2, D2 = wid / 2, win2 = lit(mix(P.yellow, P.peach, 0.4), 0.6);
    const white = boxMat({ map: tex('ashlar'), tile: [2.6, 2.6], color: mix(P.text, P.o2, 0.12), bump: 0.03 });
    b.box(white, len, H, wid, 0, 0, 0);
    b.cyl(white, 7, 7, H, W2 - 3, 0, D2 - 9, 16);   // the chapel's apse
    for (let x = -W2 + 1; x <= W2 - 1; x += 2.2) for (const sz of [-1, 1]) b.box(white, 1.1, 1.3, 0.7, x, H, sz * (D2 - 0.35));
    for (let z = -D2 + 1; z <= D2 - 1; z += 2.2) for (const sx of [-1, 1]) b.box(white, 0.7, 1.3, 1.1, sx * (W2 - 0.35), H, z);
    const onion = new THREE.LatheGeometry([[0, 0], [3.4, 0], [3.9, 1.2], [3.4, 2.8], [1.8, 4.4], [0.5, 5.8], [0.12, 7]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz], k) => {
      const x = sx * (W2 - 2.5), z = sz * (D2 - 2.5);
      if (k === 1) b.cyl(white, 4.2, 4.2, H + 6, x, 0, z, 16); else b.box(white, 6, H + 6, 6, x, 0, z);
      b.add(leadM, onion.clone(), x, H + 6, z); b.box(M.gold, 0.12, 2.2, 0.12, x, H + 13, z); b.box(M.gold, 1.4, 0.7, 0.06, x + 0.7, H + 14, z);
    });
    for (const y of [7, 14, 20]) for (let k = -2; k <= 2; k++) {
      win(b, 1.4, 2.6, k * len / 6, y, D2 + 0.02, 0, win2); win(b, 1.4, 2.6, k * len / 6, y, -D2 - 0.02, Math.PI, win2);
      win(b, 1.4, 2.6, W2 + 0.02, y, k * wid / 6, Math.PI / 2, win2); win(b, 1.4, 2.6, -W2 - 0.02, y, k * wid / 6, -Math.PI / 2, win2);
    }
    b.done(g);
    SIGHTS.tower = { at: [L.x, L.z], y: 18 };
    PLACES.tower = new THREE.Vector3(L.x, 20, L.z);
  }
}

// Tate Modern: Giles Gilbert Scott's Bankside Power Station (1947–1963), a gallery since 2000. The brick hall, the
// chimney of 99 m in the middle of the river front, the glass light beam along the roof; behind it the Switch House
// (Herzog & de Meuron, 2016), a twisted brick pyramid of 64.5 m.
{
  const L = LM['Tate Modern'];
  if (L) {
    // the map has the whole site as one outline: the power station along the river (north), the Switch House behind it
    const { g, len, wid: site } = siteGroup(L, true), b = new Build(), H = 36, beam = lit(mix(P.yellow, P.text, 0.5), 1.3);
    const wid = Math.min(site * 0.6, 78), zc = -site / 2 + wid / 2;
    b.box(brick, len, H, wid, 0, 0, zc);
    const ch = new THREE.CylinderGeometry(6.2, 8.4, 99, 4, 1); ch.rotateY(Math.PI / 4); ch.translate(0, 49.5, 0); b.add(brick, ch, 0, 0, zc - wid / 2 + 7);
    b.box(beam, 8.2, 2.2, 8.2, 0, 94, zc - wid / 2 + 7);   // the Swiss Light at the chimney's top
    b.box(beam, len * 0.86, 6, wid * 0.36, 0, H, zc);      // the light beam
    for (let x = -len / 2 + 8; x < len / 2 - 6; x += 9) if (Math.abs(x) > 12) b.box(M.window, 2.6, 22, 0.3, x, 8, zc - wid / 2 - 0.1);
    b.done(g);
    if (!LM['Switch House']) {   // its place behind, in the same frame
      const p = new THREE.Vector3(0, 0, site / 2 - (site - wid) / 2).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y);
      LM['Switch House'] = { x: L.x + p.x, z: L.z + p.z, l: (site - wid) * 0.95, w: (site - wid) * 0.95, ax: [Math.cos(g.rotation.y), -Math.sin(g.rotation.y)] };
    }
    SIGHTS.tate = { at: [L.x, L.z], y: 40 };
    PLACES.tate = new THREE.Vector3(L.x, 50, L.z);
  }
  const S = LM['Switch House'];
  if (S) {
    const b = new Build(), H = 64.5, R = Math.min(S.l, S.w) * 0.62, a0 = Math.atan2(S.ax[1], S.ax[0]) + Math.PI / 4;
    const ring = (y, r, a) => [0, 1, 2, 3].map((k) => [S.x + Math.cos(a + k * Math.PI / 2) * r, y, S.z + Math.sin(a + k * Math.PI / 2) * r]);
    const lo = ring(0, R, a0), hi = ring(H, R * 0.5, a0 + 0.35);
    for (let k = 0; k < 4; k++) b.add(brick, quad(lo[k], hi[k], hi[(k + 1) % 4], lo[(k + 1) % 4]));
    const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.Float32BufferAttribute([...hi[0], ...hi[2], ...hi[1], ...hi[0], ...hi[3], ...hi[2]], 3)); top.computeVertexNormals(); b.add(brick, top);
    for (const y of [24, 46]) { const r2 = R * (1 - y / H * 0.5), lw = ring(y, r2 + 0.15, a0 + 0.35 * y / H); for (let k = 0; k < 4; k++) { const p = lw[k], q = lw[(k + 1) % 4]; b.add(lit(mix(P.yellow, P.peach, 0.4)), quad(p, q, [q[0], y + 3, q[2]], [p[0], y + 3, p[2]])); } }
    b.done(WEST);
  }
}

// Shakespeare's Globe: the reconstruction of 1997 near the site of the theatre of 1599. Twenty sides of oak frame and
// lime plaster round an open yard, the first thatched roof allowed in London since the Great Fire; the stage house.
{
  const L = LM["Shakespeare's Globe"];
  if (L) {
    const b = new Build(), R = Math.min(L.l, L.w) / 2 * 0.97, n = 20, H = 10;
    const plaster = boxMat({ color: mix(P.text, P.yellow, 0.25), rough: 0.95, bump: 0, pat: 'plaster' }), oak = boxMat({ color: mix(P.maroon, P.s0, 0.55), rough: 0.9, bump: 0, tile: [1, 1], pat: 'wood' });
    const thatch = boxMat({ color: mix(P.yellow, P.o0, 0.55).lerp(P.peach, 0.1), rough: 1, bump: 0.08, pat: 'thatch' });
    const wall = new THREE.CylinderGeometry(R, R, H, n, 1, true); wall.translate(0, H / 2, 0); b.add(plaster, wall, L.x, 0, L.z);
    const yard = new THREE.CylinderGeometry(R - 3.6, R - 3.6, H, n, 1, true); yard.scale(-1, 1, 1); yard.translate(0, H / 2, 0); b.add(plaster, yard, L.x, 0, L.z);
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; b.box(oak, 0.35, H, 0.35, L.x + Math.cos(a) * R, 0, L.z + Math.sin(a) * R); }
    for (const y of [3.4, 6.8, H - 0.3]) { const r = new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.3, n, 1, true); r.translate(0, y, 0); b.add(oak, r, L.x, 0, L.z); }
    b.add(thatch, new THREE.LatheGeometry([[R + 0.9, H], [R - 1.8, H + 3.2], [R - 4.2, H - 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), n), L.x, 0, L.z);
    const a = Math.atan2(L.ax[1], L.ax[0]), sx = Math.cos(a), sz = Math.sin(a);   // the stage house on the long axis
    b.box(oak, 9, 13, 6, L.x + sx * (R - 5), 0, L.z + sz * (R - 5), -a + Math.PI / 2);
    pyramidRoof(b, thatch, L.x + sx * (R - 5), 13, L.z + sz * (R - 5), 7, 7, 3);
    b.done(WEST);
    SIGHTS.globe = { at: [L.x, L.z], y: 8 };
    PLACES.globe = new THREE.Vector3(L.x, 10, L.z);
  }
}

// the SIS Building at Vauxhall Cross (MI6): Terry Farrell, 1994. Built from the map's 27 parts (their outlines, storeys and
// colours; 3.75 m a storey), terraced down to the river in a ziggurat: river front 1–3 storeys, wings and pavilions 4–5,
// the long bar 6, the green glass blocks 8 and 11, the rear block 9, the twin towers 12. Farrell's precast panels in
// cream with deep square windows; dark green curtain walls with mullions and fins; the two glazed roofs falling away
// from the towers at 45° over the atria. By hand, from photos: the towers' grooves, stepped tops and splayed masts, the
// drum between them crowned by a fan of fins and carried at the front by a single red column, the corner drums of the
// river front, the cream pylons at the ends of the glass blocks and the crenellated parapets of the terraces.
{
  const L = LM['SIS Building'];
  if (L && L.parts) {
    const warm = mix(P.yellow, P.peach, 0.4);
    const cream = boxMat({ color: mix(mix(P.text, P.yellow, 0.5), P.peach, 0.22).lerp(P.o2, 0.12), rough: 0.85, bump: 0, tile: [1, 1], pat: 'precast', col2: mix(P.crust, P.teal, 0.18), emissive: warm });
    const glass = boxMat({ color: mix(P.teal, P.green, 0.35).lerp(P.crust, 0.55), metal: 0.6, rough: 0.15, bump: 0, tile: [1, 1], pat: 'curtain', col2: mix(P.crust, P.green, 0.25), emissive: warm });
    cream.userData.k = 0.8; glass.userData.k = 0.6; live.windowMats.push(cream, glass);
    const red = boxMat({ color: mix(P.red, P.maroon, 0.5).lerp(P.s1, 0.2), rough: 0.5, metal: 0.2, bump: 0 });
    const dark = boxMat({ color: mix(P.crust, P.teal, 0.2), rough: 0.6, bump: 0 });
    const SH = 3.75, bw = new Build();
    // a part: walls from the ground to each corner's height, and its top (flat, or a glazed slope)
    const part = (pts, hAt, wallMat, topMat) => {
      const n = pts.length, cx = pts.reduce((a, p) => a + p[0], 0) / n, cz = pts.reduce((a, p) => a + p[1], 0) / n;
      const pos = [], push = (x, y, z) => pos.push(x, y, z);
      for (let i = 0; i < n; i++) {
        const a = pts[i], c = pts[(i + 1) % n], ha = hAt(a), hc = hAt(c);
        const nx = c[1] - a[1], nz = -(c[0] - a[0]), out = nx * ((a[0] + c[0]) / 2 - cx) + nz * ((a[1] + c[1]) / 2 - cz) > 0;
        const q = out ? [[a, 0], [c, 0], [c, hc], [a, 0], [c, hc], [a, ha]] : [[c, 0], [a, 0], [a, ha], [c, 0], [a, ha], [c, hc]];
        for (const [p, y] of q) push(p[0], y === 0 ? 0 : y, p[1]);
      }
      const walls = new THREE.BufferGeometry(); walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const tp = [], tri = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []);
      for (const t of tri) {
        let [i, j, k] = t; const A = pts[i], Bp = pts[j], C = pts[k];
        if ((Bp[0] - A[0]) * (C[1] - A[1]) - (Bp[1] - A[1]) * (C[0] - A[0]) > 0) [j, k] = [k, j];   // facing up
        for (const v of [i, j, k]) tp.push(pts[v][0], hAt(pts[v]), pts[v][1]);
      }
      const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
      for (const [g, m] of [[walls, wallMat], [top, topMat]]) {
        g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        g.setIndex([...Array(g.attributes.position.count).keys()]); bw.add(m, g);
      }
    };
    const towers = [];
    for (const p of L.parts) {
      const yw = p.lv * SH;
      if (p.roof === 'skillion' && p.dir !== null) {
        const b = p.dir * rad, dx = Math.sin(b), dz = -Math.cos(b), s = p.pts.map((q) => q[0] * dx + q[1] * dz), s0 = Math.min(...s), s1 = Math.max(...s);
        part(p.pts, (q) => yw + (p.rl || 4) * SH * (1 - (q[0] * dx + q[1] * dz - s0) / (s1 - s0)), cream, glass);
      } else part(p.pts, () => yw, p.green ? glass : cream, cream);
      if (p.lv === 12) towers.push(p);
      // the terraces' parapets: small square merlons along the cream edges
      if (!p.green && p.lv <= 9 && p.roof !== 'skillion') for (let i = 0; i < p.pts.length; i++) {
        const a = p.pts[i], c = p.pts[(i + 1) % p.pts.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]), ry = Math.atan2(-(c[1] - a[1]), c[0] - a[0]);
        for (let s = 1; s < len - 0.5; s += 2.2) { const u = s / len; bw.box(cream, 0.6, 0.9, 0.45, a[0] + (c[0] - a[0]) * u, yw, a[1] + (c[1] - a[1]) * u, ry); }
      }
    }
    bw.done(WEST);
    // the frame of the details: origin between the twin towers, u along the river (downstream), v towards the land
    if (towers.length === 2) {
      const cen = (p) => [p.pts.reduce((a, q) => a + q[0], 0) / p.pts.length, p.pts.reduce((a, q) => a + q[1], 0) / p.pts.length];
      let [t0, t1] = towers.map(cen); let ux = t1[0] - t0[0], uz = t1[1] - t0[1]; const ul = Math.hypot(ux, uz); ux /= ul; uz /= ul;
      if (ux < 0) { ux = -ux; uz = -uz; [t0, t1] = [t1, t0]; }
      const o = [(t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2], vx = -uz, vz = ux;
      const G = new THREE.Group(); G.position.set(o[0], 0, o[1]); G.rotation.y = Math.atan2(-uz, ux); WEST.add(G);
      const toL = (q) => [(q[0] - o[0]) * ux + (q[1] - o[1]) * uz, (q[0] - o[0]) * vx + (q[1] - o[1]) * vz];
      const bb = (p) => { const l = p.pts.map(toL); return [Math.min(...l.map((q) => q[0])), Math.max(...l.map((q) => q[0])), Math.min(...l.map((q) => q[1])), Math.max(...l.map((q) => q[1]))]; };
      const b = new Build(), HT = 12 * SH;
      for (const t of towers) {
        const [u0, u1, v0, v1] = bb(t), cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, W = u1 - u0, D = v1 - v0;
        b.box(cream, W - 1.4, 2.0, D - 1.4, cu, HT, cv); b.box(cream, W - 3.0, 1.6, D - 3.0, cu, HT + 2.0, cv);   // the stepped top
        for (const s of [-1, 1]) {
          for (let k = -2; k <= 2; k++) b.box(dark, 0.45, 32, 0.12, cu + k * W / 6, 12, cv + s * (D / 2 + 0.03));     // grooves
          for (let k = -2; k <= 2; k++) b.box(dark, 0.12, 32, 0.45, cu + s * (W / 2 + 0.03), 12, cv + k * D / 6);
          for (let k = -2.5; k <= 2.5; k++) b.box(dark, 0.6, 0.6, 0.1, cu + k * W / 6.5, HT - 1.2, cv + s * (D / 2 + 0.05));   // the parapet's slots
        }
        for (const s of [-1, 1]) for (const sv of [-1, 1]) strut(b, M.steel, V3(cu + s * 0.9, HT + 3.6, cv + sv * 3), V3(cu + s * 2.4, HT + 13, cv + sv * 3.6), 0.12, 0.06, 5);   // the splayed masts
      }
      { const d = new THREE.SphereGeometry(1.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); const [u0, u1, v0] = bb(towers[0]); d.translate((u0 + u1) / 2 - 1.5, HT + 3.6, v0 + 3); b.add(M.steel, d); }
      // the drum between and below the towers, green glass under a crown of radiating cream fins, on one red column
      const DV = -19.5, DR = 5, y0 = 6 * SH, y1 = 9 * SH;
      { const g = new THREE.CylinderGeometry(DR, DR, y1 - y0, 28, 1, false, Math.PI / 2, Math.PI); g.translate(0, (y0 + y1) / 2, DV); b.add(glass, g);
        const cap = new THREE.CylinderGeometry(DR + 0.5, DR + 0.5, 0.7, 28, 1, false, Math.PI / 2, Math.PI); cap.translate(0, y1 + 0.35, DV); b.add(cream, cap);
        const sill = new THREE.CylinderGeometry(DR + 0.3, DR + 0.3, 0.8, 28, 1, false, Math.PI / 2, Math.PI); sill.translate(0, y0 + 0.4, DV); b.add(cream, sill); }
      for (let a = -80; a <= 80; a += 16) { const r = a * rad, dx = Math.sin(r), dv = -Math.cos(r); b.box(cream, 7, 2.6 - Math.abs(a) / 80, 0.5, dx * 3.5, y1 + 0.7, DV + dv * 3.5, Math.PI / 2 - r); }
      { const c = new THREE.CylinderGeometry(0.9, 0.45, SH, 14); c.translate(0, 5 * SH + SH / 2, DV - DR + 1.2); b.add(red, c); }
      // the river front's corner drums
      for (const [cu, cv] of [[-24, -51], [26, -51]]) b.cyl(cream, 3.1, 3.1, 4 * SH, cu, 0, cv, 20);
      // the cream pylons at the ends of the glass blocks
      for (const p of L.parts) if (p.green && p.lv >= 8) {
        const [u0, u1, v0, v1] = bb(p), uo = Math.abs(u0) > Math.abs(u1) ? u0 : u1;
        for (const v of [v0, v1]) b.box(cream, 1.8, p.lv * SH + 3, 1.8, uo, 0, v);
      }
      b.done(G);
    }
    SIGHTS.mi6 = { at: [L.x, L.z], y: 25, pts: L.pts, h: 58 }; PLACES.mi6 = new THREE.Vector3(L.x, 30, L.z);
  } else if (L) { SIGHTS.mi6 = { at: [L.x, L.z], y: 25, pts: L.pts, h: 58 }; PLACES.mi6 = new THREE.Vector3(L.x, 30, L.z); }
}
// the two restaurants by Piccadilly Circus: their buildings stay as the map has them; the HUD outlines them
for (const [id, name] of [['fallow', 'Fallow'], ['kawan', 'Kawan']]) {
  const V = LM[name];
  if (V) { SIGHTS[id] = { at: V.at || [V.x, V.z], y: (V.h || 20) / 2, pts: V.pts, h: V.h || 20 }; PLACES[id] = new THREE.Vector3(V.x, V.h || 20, V.z); }
}

// ---------------------------------------------------------------------------------------------- the London Eye
// Marks Barfield's wheel of 1999/2000: a rim of 120 m (a triangular truss of three chords) held by 64 cable spokes from a
// hub on a 23 m spindle, cantilevered from a single A-frame on the land side and held back by stay cables. 32 capsules
// (numbered 1–33, no 13) of 10 t for 25 people ride outside the rim and turn to stay level. 135 m high, one turn in
// about 30 minutes, without stopping. Laid on its footprint in the map (the wheel runs along the river).
export const EYE = { R: 60, hub: 70, capR: 63.6 };
{
  const E = META.eye, eye = new THREE.Group(); eye.position.set(E.x, EYE.hub, E.z); eye.rotation.y = E.ang; WEST.add(eye);
  const land = Math.sign(Math.sin(E.ang)) || 1;   // the side of the axle towards the land, in the eye's own z
  PLACES.eye = new THREE.Vector3(E.x, EYE.hub, E.z);
  const white = boxMat({ color: mix(P.text, P.o2, 0.25), metal: 0.55, rough: 0.35, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.peach, 0.3) });
  const wheel = new THREE.Group(); eye.add(wheel);
  const wb = new Build(), R = EYE.R, NS = 96;
  const ledMat = new THREE.MeshBasicMaterial({ color: mix(P.mauve, P.pink, 0.4), transparent: true, opacity: 0, fog: true, depthWrite: false });
  // the rim truss: two outer chords and an inner one, laced together
  const chords = [[R, -2.3], [R, 2.3], [R - 3.4, 0]];
  const pt = (r, z, a) => new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
  for (const [r, z] of chords) { const t = new THREE.TorusGeometry(r, 0.45, 6, 192); t.translate(0, 0, z); wb.add(white, t); }
  for (let i = 0; i < NS; i++) {
    const a0 = i / NS * Math.PI * 2, a1 = (i + 1) / NS * Math.PI * 2, am = (a0 + a1) / 2;
    strut(wb, white, pt(R, -2.3, a0), pt(R - 3.4, 0, am), 0.14); strut(wb, white, pt(R - 3.4, 0, am), pt(R, -2.3, a1), 0.14);
    strut(wb, white, pt(R, 2.3, a0), pt(R - 3.4, 0, am), 0.14); strut(wb, white, pt(R - 3.4, 0, am), pt(R, 2.3, a1), 0.14);
    strut(wb, white, pt(R, -2.3, a0), pt(R, 2.3, a0), 0.12);
  }
  // the hub
  const hubG = new THREE.CylinderGeometry(3.2, 3.2, 6, 20); hubG.rotateX(Math.PI / 2); wb.add(white, hubG);
  for (const z of [-5.5, 5.5]) { const fl = new THREE.CylinderGeometry(2.6, 2.6, 0.8, 20); fl.rotateX(Math.PI / 2); fl.translate(0, 0, z); wb.add(white, fl); }
  wb.done(wheel);
  // 64 cable spokes, alternately from the two hub flanges to the far chord (they cross like a bicycle wheel's)
  const sp = [];
  for (let k = 0; k < 64; k++) { const a = k / 64 * Math.PI * 2, s = k % 2 ? 1 : -1; sp.push(Math.cos(a) * 2.4, Math.sin(a) * 2.4, s * 5.5, Math.cos(a) * (R - 3.4), Math.sin(a) * (R - 3.4), -s * 0.4); }
  const spg = new THREE.BufferGeometry(); spg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const spokeMat = new THREE.LineBasicMaterial({ color: mix(P.text, P.o1, 0.3), transparent: true, opacity: 0.6 });
  wheel.add(new THREE.LineSegments(spg, spokeMat));
  // LEDs on the rim and the spokes, lit at night
  for (const [r, z] of chords.slice(0, 2)) { const t = new THREE.Mesh(new THREE.TorusGeometry(r + 0.5, 0.3, 4, 256), ledMat); t.position.z = z; wheel.add(t); }
  const ledSpokes = new THREE.LineSegments(spg, new THREE.LineBasicMaterial({ color: mix(P.mauve, P.pink, 0.4), transparent: true, opacity: 0, depthWrite: false })); wheel.add(ledSpokes);
  // the spindle and the A-frame on the land side, two legs splayed along the river, held back by six stay cables
  const fixed = new Build();
  const spin = new THREE.CylinderGeometry(1.4, 1.4, 23, 16); spin.rotateX(Math.PI / 2); spin.translate(0, 0, land * 4); fixed.add(white, spin);
  const top = new THREE.Vector3(0, 0, land * 14.5);
  for (const sx of [-1, 1]) strut(fixed, white, new THREE.Vector3(sx * 30, -EYE.hub, land * 40), top, 2.0, 1.2, 10);
  strut(fixed, white, new THREE.Vector3(-21, -EYE.hub + 24, land * 32), new THREE.Vector3(21, -EYE.hub + 24, land * 32), 0.9, 0.9, 8);   // a tie between the legs
  fixed.box(M.ashlar, 9, 3, 9, -30, -EYE.hub, land * 40); fixed.box(M.ashlar, 9, 3, 9, 30, -EYE.hub, land * 40);
  // the boarding platform along the river side of the wheel's foot
  fixed.box(new THREE.MeshStandardMaterial({ color: mix(P.o1, P.text, 0.2), roughness: 0.8 }), 70, 1, 12, 0, -EYE.hub + 2.2, -land * 2);
  fixed.done(eye);
  const stays = [];
  for (const sx of [-1, -0.4, 0.4, 1]) stays.push(top.x, top.y, top.z, sx * 22, -EYE.hub, land * 95);
  for (const sx of [-1, 1]) stays.push(top.x, top.y, top.z, sx * 40, -EYE.hub, land * 70);
  const stg = new THREE.BufferGeometry(); stg.setAttribute('position', new THREE.Float32BufferAttribute(stays, 3));
  eye.add(new THREE.LineSegments(stg, new THREE.LineBasicMaterial({ color: mix(P.text, P.o1, 0.4), transparent: true, opacity: 0.5 })));
  // the capsules: glass ovoids, their long axis along the axle, a mounting ring at each end
  const capMat = new THREE.MeshStandardMaterial({ color: mix(P.text, P.sky, 0.3), metalness: 0.3, roughness: 0.12, emissive: mix(P.text, P.lav, 0.4), emissiveIntensity: 0, transparent: true, opacity: 0.82 });
  const capG = new THREE.SphereGeometry(1, 16, 10); capG.scale(2.1, 2.25, 4.3);
  const caps = new THREE.InstancedMesh(capG, capMat, 32); caps.castShadow = true; eye.add(caps);
  const ringG = new THREE.TorusGeometry(2.0, 0.16, 5, 20);
  const rings = new THREE.InstancedMesh(ringG, white, 64); eye.add(rings);
  const floorG = new THREE.BoxGeometry(3.2, 0.25, 7.6); floorG.translate(0, -1.3, 0);
  const floors = new THREE.InstancedMesh(floorG, M.dark, 32); eye.add(floors);
  live.eye = { wheel, caps, rings, floors, ledMat, ledSpokes, capMat, group: eye, land };
}

// ---------------------------------------------------------------------------------------------- traffic
// red double-deckers and black cabs over Westminster Bridge, and on every main street of the map a stream of cars
// (UK: they keep left), with headlights and tail lights at night
const headMat = new THREE.MeshBasicMaterial({ color: mix(P.text, P.yellow, 0.4), transparent: true, opacity: 0, fog: true });
const tailMat = new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0, fog: true });
const busMat = new THREE.MeshStandardMaterial({ color: mix(P.red, P.maroon, 0.3), roughness: 0.45, metalness: 0.2 });
busMat.onBeforeCompile = (sh) => {   // two rows of windows, lit inside at night
  sh.uniforms.night = live.nightU = { value: 0 };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; uniform float night;')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float rowY = vO.y; float w = (step(1.4, rowY) * step(rowY, 2.3) + step(3.0, rowY) * step(rowY, 3.9)) * step(0.4, abs(fract(vO.x * 0.6) - 0.5) * 2.0 + 0.3);
      if (abs(vO.z) > 1.2) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.03, 0.05), w); totalEmissiveRadiance += vec3(1.0, 0.85, 0.6) * w * night * 0.9; }`);
};
const busG = new THREE.BoxGeometry(11, 4.3, 2.5); busG.translate(0, 2.15 + 0.3, 0);
const cabG = new THREE.BoxGeometry(4.6, 1.7, 1.8); cabG.translate(0, 0.85 + 0.3, 0);
const carMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 });
const lightG = new THREE.SphereGeometry(0.22, 6, 4);
{
  const cabMat = new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.3, metalness: 0.6 });
  const NB = 10, NC = 22, buses = new THREE.InstancedMesh(busG, busMat, NB), cabs = new THREE.InstancedMesh(cabG, cabMat, NC);
  buses.castShadow = cabs.castShadow = true; bridgeG.add(buses, cabs);
  const heads = new THREE.InstancedMesh(lightG, headMat, (NB + NC) * 2), tails = new THREE.InstancedMesh(lightG, tailMat, (NB + NC) * 2); bridgeG.add(heads, tails);
  const rng = makeRng(12), cars = [];
  for (let i = 0; i < NB + NC; i++) { const dir = i % 2 ? 1 : -1; cars.push({ bus: i < NB, dir, lane: -dir * (3.2 + (rng() < 0.5 ? 3 : 0)), off: rng(), v: (i < NB ? 7 : 10) + rng() * 4 }); }
  live.traffic = { cars, buses, cabs, heads, tails };
}
{
  const rng = makeRng(44), R = [], cars = [];
  for (const r of META.routes) {
    const c = r.c, cum = [0];
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const L = cum[cum.length - 1]; R.push({ c, cum, L, w: r.w, one: r.one });
    const n = Math.floor(L / (r.k === 'primary' || r.k === 'trunk' ? 26 : 45));
    for (let i = 0; i < n; i++) {
      const dir = r.one ? 1 : (i % 2 ? 1 : -1);
      cars.push({ r: R.length - 1, dir, off: rng() * L, v: 6 + rng() * 6, side: r.one ? (rng() - 0.5) * r.w * 0.5 : r.w * 0.25, bus: r.k === 'primary' && rng() < 0.14 });
    }
  }
  for (const b of BRIDGE_ROADS) {   // over the bridges, 15 m onto the land at either end
    const dx = Math.cos(b.ang), dz = -Math.sin(b.ang), c = [[b.x - dx * 15, b.z - dz * 15], [b.x + dx * (b.len + 15), b.z + dz * (b.len + 15)]], L = b.len + 30;
    R.push({ c, cum: [0, L], L, w: b.w, one: false, y: b.y, gap: b.gap && [b.gap[0] + 15, b.gap[1] + 15] });
    for (let i = 0, n = Math.floor(L / 16); i < n; i++) cars.push({ r: R.length - 1, dir: i % 2 ? 1 : -1, off: rng() * L, v: 6 + rng() * 5, side: b.w * 0.22, bus: rng() < 0.15 });
  }
  const NB = cars.filter((c) => c.bus).length, NC = cars.length - NB;
  const buses = new THREE.InstancedMesh(busG, busMat, Math.max(1, NB)), cabs = new THREE.InstancedMesh(cabG, carMat, Math.max(1, NC));
  const col = new THREE.Color(), tones = [P.crust, P.s0, P.text, P.o1, P.blue, P.maroon, P.s2, P.lav];
  for (let i = 0; i < NC; i++) { col.copy(tones[Math.floor(rng() * tones.length)]).lerp(P.s1, 0.3); cabs.setColorAt(i, col); }
  const heads = new THREE.InstancedMesh(lightG, headMat, cars.length * 2), tails = new THREE.InstancedMesh(lightG, tailMat, cars.length * 2);
  WEST.add(buses, cabs, heads, tails);
  for (const m of [buses, cabs, heads, tails]) m.frustumCulled = false;
  live.routes = { R, cars, buses, cabs, heads, tails };
}

// ---------------------------------------------------------------------------------------------- boats
// sightseeing boats and Thames Clippers on the river. Their course runs through the middle of every bridge (the centre
// of its main arch) and keeps right of it, as on the Thames: one lane each way, 18 m out from the middle, drawn in
// to 5.5 m near a bridge so both lanes pass under the main arch. All boats keep one speed and set off at even
// gaps, and a boat turns round only far out in the haze, so two boats never share a stretch of a lane.
export const BOAT_PATH = (() => {
  const base = [[150, 1252], [184, 648], [191, 43], [191, -494], [285, -857], [513, -1072], [849, -1193], [1080, -1232]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const rough = new THREE.CatmullRomCurve3(base), pts = rough.getSpacedPoints(400);
  const at = (v) => { let bi = 0, bd = 1e9; pts.forEach((p, i) => { const d = p.distanceToSquared(v); if (d < bd) { bd = d; bi = i; } }); return { i: bi / 400, d: Math.sqrt(bd) }; };
  // the middle of each bridge that the path runs under: its main arch
  const mids = [], seen = new Set(), rank = (k) => (k === 'rail' ? 3 : k === 'jubilee' ? 1 : 2);
  for (const br of META.bridges) {   // the bridges as city.js builds them (same skips, same de-duplication)
    if (br.len < 100 || /Pier/.test(br.name)) continue;
    const key = br.name + Math.round(br.x / 60) + Math.round(br.z / 60); if (seen.has(key)) continue; seen.add(key);
    const m = new THREE.Vector3(br.x + Math.cos(br.ang) * br.len / 2, 0, br.z - Math.sin(br.ang) * br.len / 2), hit = at(m);
    if (hit.d > 160) continue;
    // bridges side by side (Hungerford between the two Jubilee footbridges): one point, the middle of the one with the narrowest arch
    const near = mids.find((o) => o.m.distanceTo(m) < 90);
    if (!near) mids.push({ m, u: hit.i, r: rank(br.k) });
    else if (rank(br.k) > near.r) Object.assign(near, { m, u: hit.i, r: rank(br.k) });
  }
  // control points: the bridge middles, plus the rough course where it is far from any bridge
  const ctl = base.map((p) => ({ m: p, u: at(p).i })).filter((c) => mids.every((b) => Math.abs(b.u - c.u) * rough.getLength() > 160));
  const all = [...ctl, ...mids].sort((a, b) => a.u - b.u);
  const curve = new THREE.CatmullRomCurve3(all.map((c) => c.m), false, 'centripetal');
  const L = curve.getLength(), bridgeS = mids.map((b) => { let bi = 0, bd = 1e9; for (let i = 0; i <= 600; i++) { const d = curve.getPointAt(i / 600).distanceToSquared(b.m); if (d < bd) { bd = d; bi = i; } } return bi / 600 * L; });
  curve.lane = (s) => { const d = Math.min(...bridgeS.map((b) => Math.abs(b - s))); return 5.5 + 12.5 * THREE.MathUtils.smoothstep(d, 60, 170); };
  return curve;
})();
export const BOAT_SPEED = 5.5;   // m/s, about 11 knots
{
  const winMat = new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.4, emissive: mix(P.yellow, P.peach, 0.45), emissiveIntensity: 0 });
  live.windowMats.push(winMat);
  const types = [[32, 6, 0], [36, 7.5, 1], [28, 5.6, 0], [36, 7.5, 1], [32, 6, 0], [26, 5.4, 0]];
  types.forEach(([len, w, kind], i) => {
    const b = new THREE.Group(), hullM = new THREE.MeshStandardMaterial({ color: kind ? mix(P.blue, P.s1, 0.4) : mix(P.text, P.o1, 0.3), roughness: 0.5 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, len), hullM); hull.position.y = 0.7; b.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(w / 2, 5, 4, 1), hullM); bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.35); bow.position.set(0, 0.7, -len / 2 - 2.2); b.add(bow);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(w - 1, 1.4, len * 0.68), winMat); cabin.position.y = 2.1; b.add(cabin);
    const roofB = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.22, len * 0.7), hullM); roofB.position.y = 2.9; b.add(roofB);   // 2.7 m above the water
    b.traverse((o) => { o.castShadow = true; }); WEST.add(b);
    live.boats.push({ g: b, off: i / types.length, len });
  });
}


// ---------------------------------------------------------------------------------------------- the tide
// the Environment Agency's tide gauge at Westminster (station 0006, every 15 minutes, in metres above Ordnance Datum).
// Its readings arrive with some delay, so the level now comes from a fit of the last day's readings to the main lunar
// tide (12 h 25 min) and its first overtide; the water in the scene rises and falls with it (the embankment's top
// stands at about +5.5 m OD, the scene's ground level)
const TIDE = { pts: [], fit: null, at: 0, busy: false, level: null, rising: false, next: null, src: '' };
const W2 = 2 * Math.PI / (12.4206 * 3600e3);
async function loadTide() {
  if (TIDE.busy) return; TIDE.busy = true;
  try {
    const r = await fetch('https://environment.data.gov.uk/flood-monitoring/id/measures/0006-level-tidal_level-i-15_min-mAOD/readings?_sorted&_limit=110');
    const j = await r.json();
    TIDE.pts = j.items.map((i) => [Date.parse(i.dateTime), +i.value]).filter((p) => isFinite(p[1]));
    // least squares for a + b cos + c sin (M2) + d cos 2 + e sin 2 (M4)
    const t0 = TIDE.pts[0][0], A = [], y = [];
    for (const [t, v] of TIDE.pts) { const w = W2 * (t - t0); A.push([1, Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)]); y.push(v); }
    const n = 5, N = [...Array(n)].map(() => Array(n + 1).fill(0));
    A.forEach((row, k) => { for (let i = 0; i < n; i++) { for (let j2 = 0; j2 < n; j2++) N[i][j2] += row[i] * row[j2]; N[i][n] += row[i] * y[k]; } });
    for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(N[k][i]) > Math.abs(N[p][i])) p = k; [N[i], N[p]] = [N[p], N[i]];
      for (let k = 0; k < n; k++) if (k !== i) { const f = N[k][i] / N[i][i]; for (let j2 = i; j2 <= n; j2++) N[k][j2] -= f * N[i][j2]; } }
    TIDE.fit = { t0, c: N.map((row, i) => row[n] / row[i]) };
    TIDE.last = TIDE.pts[0]; TIDE.at = Date.now();
  } catch (e) { TIDE.src = 'keine Verbindung'; }
  TIDE.busy = false;
}
const tideAt = (ms) => { const F = TIDE.fit, w = W2 * (ms - F.t0); return F.c[0] + F.c[1] * Math.cos(w) + F.c[2] * Math.sin(w) + F.c[3] * Math.cos(2 * w) + F.c[4] * Math.sin(2 * w); };
function tideNow(ms) {
  if (!TIDE.fit) return null;
  // the model, shifted so that it meets the latest reading, fading back to the pure model over the following hours
  const [lt, lv] = TIDE.last, off = (lv - tideAt(lt)) * Math.exp(-Math.max(0, ms - lt) / 3 / 36e5);
  const level = tideAt(ms) + off, rising = tideAt(ms + 6e5) > tideAt(ms);
  let next = null;
  for (let s = 6e5; s < 8 * 36e5; s += 6e5) { const a = tideAt(ms + s - 6e5), b = tideAt(ms + s), c = tideAt(ms + s + 6e5); if ((b > a && b >= c) || (b < a && b <= c)) { next = { t: ms + s, high: b > a, v: b }; break; } }
  const curve = (t) => tideAt(t) + (lv - tideAt(lt)) * Math.exp(-Math.max(0, t - lt) / 3 / 36e5);   // the same, for any time
  return { level, rising, next, measured: lt, curve, pts: TIDE.pts };
}
if (!Q.has('notide')) { loadTide(); setInterval(loadTide, 15 * 60e3); }

// ---------------------------------------------------------------------------------------------- the Eye's day
// London Eye opening hours (londoneye.com): usually 10:00–20:30, closed on Christmas Day; it turns only while open
export function eyeDay(ms) {
  const d = new Date(ms), lon = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const v = Object.fromEntries(lon.map((p) => [p.type, p.value]));
  const hm = +v.hour + v.minute / 60 + v.second / 3600, closed = v.month === '12' && v.day === '25';
  const open = 10, close = 20.5, TURN = 0.5;   // hours; one revolution in 30 minutes
  const run = closed ? 0 : Math.max(0, Math.min(hm, close) - open);
  const turns = run / TURN, isOpen = !closed && hm >= open && hm < close;
  // about 3.5 million riders a year: some 9,600 a day; up to 800 per turn (32 × 25)
  const visitors = Math.round(turns * 32 * 14.5);
  const ang = (closed ? 0 : run / TURN) * Math.PI * 2;
  const top = ((Math.round((Math.PI / 2 - ang) / (2 * Math.PI) * 32) % 32) + 32) % 32, nr = top + 1 >= 13 ? top + 2 : top + 1;   // capsules 1–33, no 13
  return { isOpen, closed, turns, visitors, hm, open, close, angle: ang, top: nr };
}

// ---------------------------------------------------------------------------------------------- every frame
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(1e-4, 1e-4, 1e-4), up = new THREE.Vector3(0, 1, 0);
const LED = [P.mauve, P.pink, P.red, P.peach, P.yellow, P.green, P.teal, P.sky, P.blue, P.lav];
export function updateCity(t, ms, night, fog) {
  cityU.night.value = night; U.night.value = night; U.time.value = t;
  for (const m of live.lampMats) m.emissiveIntensity = 2.2 * night;
  for (const m of live.windowMats) m.emissiveIntensity = 0.9 * night * (m.userData.k || 1);
  if (live.crown) live.crown.emissiveIntensity = 0.18 + 0.8 * night;
  if (live.nightU) live.nightU.value = night;
  if (live.bareU) { const mo = new Date(ms).getUTCMonth(); live.bareU.value = [1, 1, 0.6, 0.2, 0, 0, 0, 0, 0, 0.2, 0.6, 1][mo]; }
  // the Eye: turning at its real pace through the opening hours, the capsules hanging level
  const E = live.eye, day = eyeDay(ms), ang = day.angle;
  E.wheel.rotation.z = ang;
  for (let i = 0; i < 32; i++) {
    const a = ang + i / 32 * Math.PI * 2, x = Math.cos(a) * EYE.capR, y = Math.sin(a) * EYE.capR;
    m4.makeTranslation(x, y, 0); E.caps.setMatrixAt(i, m4); E.floors.setMatrixAt(i, m4);
    for (const z of [-4.1, 4.1]) { m4.makeTranslation(x, y, z); E.rings.setMatrixAt(i * 2 + (z > 0 ? 1 : 0), m4); }
  }
  E.caps.instanceMatrix.needsUpdate = E.rings.instanceMatrix.needsUpdate = E.floors.instanceMatrix.needsUpdate = true;
  const hue = (ms / 9e5) % LED.length, c0 = LED[Math.floor(hue)], c1 = LED[(Math.floor(hue) + 1) % LED.length];
  E.ledMat.color.copy(c0).lerp(c1, hue % 1); E.ledSpokes.material.color.copy(E.ledMat.color);
  E.ledMat.opacity = 0.95 * night; E.ledSpokes.material.opacity = 0.5 * night; E.capMat.emissiveIntensity = (day.isOpen ? 0.6 : 0.15) * night;
  // traffic on the bridge
  const T = live.traffic, L = BRIDGE.L + 120;
  let ib = 0, ic = 0, il = 0;
  for (const c of T.cars) {
    const s = ((c.off * L + t * c.v) % L), x = c.dir > 0 ? s - 60 : L - 60 - s;
    q4.setFromAxisAngle(up, c.dir > 0 ? 0 : Math.PI);
    m4.compose(v3.set(x, 0.28, c.lane), q4, one);
    if (c.bus) T.buses.setMatrixAt(ib++, m4); else T.cabs.setMatrixAt(ic++, m4);
    const half = (c.bus ? 5.5 : 2.3) * c.dir, hy = c.bus ? 1.3 : 1.1;
    for (const dz of [-0.7, 0.7]) { m4.makeTranslation(x + half, hy, c.lane + dz); T.heads.setMatrixAt(il, m4); m4.makeTranslation(x - half, hy, c.lane + dz); T.tails.setMatrixAt(il, m4); il++; }
  }
  T.buses.instanceMatrix.needsUpdate = T.cabs.instanceMatrix.needsUpdate = T.heads.instanceMatrix.needsUpdate = T.tails.instanceMatrix.needsUpdate = true;
  // traffic in the streets
  const RT = live.routes; ib = 0; ic = 0; il = 0;
  for (const c of RT.cars) {
    const r = RT.R[c.r], s0 = (c.off + t * c.v) % r.L, s = c.dir > 0 ? s0 : r.L - s0;
    let lo = 0, hi = r.cum.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (r.cum[mid] <= s) lo = mid; else hi = mid; }
    const a = r.c[lo], b = r.c[hi], seg = r.cum[hi] - r.cum[lo] || 1, u = (s - r.cum[lo]) / seg;
    let dx = (b[0] - a[0]) / seg, dz = (b[1] - a[1]) / seg; if (c.dir < 0) { dx = -dx; dz = -dz; }
    const lx = dz, lz = -dx;   // the driver's left
    const x = a[0] + (b[0] - a[0]) * u + lx * c.side, z = a[1] + (b[1] - a[1]) * u + lz * c.side;
    // Tower Bridge open: the cars on the bascules are gone (they wait at the barriers, out of sight)
    const gone = r.gap && TB.lift > 0.01 && s > r.gap[0] && s < r.gap[1], y = r.y || 0;
    q4.setFromAxisAngle(up, Math.atan2(-dz, dx));
    m4.compose(v3.set(x, y, z), q4, gone ? zero : one);
    if (c.bus) RT.buses.setMatrixAt(ib++, m4); else RT.cabs.setMatrixAt(ic++, m4);
    const half = c.bus ? 5.5 : 2.3, hy = y + (c.bus ? 1.0 : 0.8);
    for (const sd of [-0.7, 0.7]) {
      m4.makeTranslation(x + dx * half - dz * sd, hy, z + dz * half + dx * sd); if (gone) m4.scale(zero); RT.heads.setMatrixAt(il, m4);
      m4.makeTranslation(x - dx * half - dz * sd, hy, z - dz * half + dx * sd); if (gone) m4.scale(zero); RT.tails.setMatrixAt(il, m4); il++;
    }
  }
  RT.buses.instanceMatrix.needsUpdate = RT.cabs.instanceMatrix.needsUpdate = RT.heads.instanceMatrix.needsUpdate = RT.tails.instanceMatrix.needsUpdate = true;
  headMat.opacity = 0.95 * night; tailMat.opacity = 0.9 * night;
  // boats along the river: s runs 0..2L, out on the first half, back on the second
  {
    const L = BOAT_PATH.getLength(), run = (ms / 1000 * BOAT_SPEED) % (2 * L);
    for (const bt of live.boats) {
      const s = (run + bt.off * 2 * L) % (2 * L), back = s >= L, sp = back ? 2 * L - s : s, f = sp / L;
      const p = BOAT_PATH.getPointAt(f), tg = BOAT_PATH.getTangentAt(f); if (back) tg.negate();
      const lane = BOAT_PATH.lane(sp);   // keep to the right of the course (the frame's z points south)
      bt.g.position.x = p.x - tg.z * lane; bt.g.position.z = p.z + tg.x * lane;
      bt.g.rotation.y = Math.atan2(-tg.x, -tg.z);
    }
  }
  // the flag
  if (live.flag) {
    const F = live.flag, pos = F.mesh.geometry.attributes.position, B = F.base;
    for (let i = 0; i < pos.count; i++) { const x = B[i * 3], k = x / 11; pos.array[i * 3 + 2] = Math.sin(x * 0.55 - t * 3.2) * 0.9 * k + Math.sin(x * 1.3 - t * 5.1) * 0.25 * k; pos.array[i * 3 + 1] = B[i * 3 + 1] - k * k * 0.6; }
    pos.needsUpdate = true; F.mesh.geometry.computeVertexNormals();
  }
  // the water
  const tide = tideNow(ms), wy = tide ? Math.min(-4.7, Math.max(-6.3, META.water + (tide.level - 1.05) * 0.3)) : META.water;   // the model's bridges are lower than the real ones: the tide's swing is shown at 30 %
  live.water.position.y += (wy - live.water.position.y) * 0.05;
  if (live.piers) live.piers.position.y = live.water.position.y - META.water;
  for (const bt of live.boats) bt.g.position.y = live.water.position.y - 0.3;
  const w = live.water.material.uniforms; w.time.value = t; w.fogColor.value.copy(fog.color); w.fogDensity.value = fog.density;
  live.shardLight.material.opacity = night * (Math.sin(t * 3) > 0.3 ? 1 : 0.15);
  if (live.bgBeacon) live.bgBeacon.material.opacity = night * (Math.sin(t * 2.2) > 0.4 ? 1 : 0.1);
  return { eye: day, tide };
}
